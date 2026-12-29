pub mod analysis;
pub mod capture;

use analysis::{Analyzer, AudioFrame};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioStatus {
    pub running: bool,
    pub device: Option<String>,
    pub sample_rate: u32,
    pub error: Option<String>,
    pub backend: String,
}

impl Default for AudioStatus {
    fn default() -> Self {
        Self {
            running: false,
            device: None,
            sample_rate: 0,
            error: None,
            backend: "WASAPI loopback".into(),
        }
    }
}

static ACTIVE: AtomicBool = AtomicBool::new(false);

/// True when the loopback stream carries audible sound.
pub fn is_active() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn spawn(app: AppHandle) {
    let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(32);
    capture::spawn(app.clone(), tx);

    let _ = thread::Builder::new()
        .name("musesync-analysis".into())
        .spawn(move || {
            let mut analyzer: Option<Analyzer> = None;
            let mut rate_now: u32 = 0;
            let mut last_emit = Instant::now() - Duration::from_secs(1);
            let mut last_active = false;
            loop {
                let got = match rx.recv_timeout(Duration::from_millis(60)) {
                    Ok(chunk) => {
                        let rate = capture::current_sample_rate();
                        if rate > 0 {
                            if analyzer.is_none() || rate_now != rate {
                                analyzer = Some(Analyzer::new(rate));
                                rate_now = rate;
                            }
                            if let Some(a) = analyzer.as_mut() {
                                a.push(&chunk);
                            }
                        }
                        true
                    }
                    Err(RecvTimeoutError::Timeout) => false,
                    Err(RecvTimeoutError::Disconnected) => break,
                };
                let _ = got;
                let interval = if ACTIVE.load(Ordering::Relaxed) { 33 } else { 100 };
                if last_emit.elapsed() < Duration::from_millis(interval) {
                    continue;
                }
                let frame: AudioFrame = match analyzer.as_mut() {
                    Some(a) => {
                        let mut f = a.analyze();
                        f.ts = now_ms();
                        f
                    }
                    None => {
                        let mut f = AudioFrame::default();
                        f.ts = now_ms();
                        f
                    }
                };
                if frame.active != last_active {
                    last_active = frame.active;
                    ACTIVE.store(frame.active, Ordering::Relaxed);
                    crate::diag::log(&format!(
                        "[audio] activity: {} (level {:.2})",
                        if frame.active { "on" } else { "off" },
                        frame.level
                    ));
                }
                let _ = app.emit("audio-frame", &frame);
                last_emit = Instant::now();
            }
        });
}
