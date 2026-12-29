use std::collections::VecDeque;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::SyncSender;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use wasapi::{initialize_mta, DeviceEnumerator, Direction, SampleType, StreamMode, WasapiError};

use crate::audio::AudioStatus;
use crate::AppState;

static SAMPLE_RATE: AtomicU32 = AtomicU32::new(0);

pub fn current_sample_rate() -> u32 {
    SAMPLE_RATE.load(Ordering::Relaxed)
}

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn spawn(app: AppHandle, tx: SyncSender<Vec<f32>>) {
    let _ = thread::Builder::new()
        .name("musesync-capture".into())
        .spawn(move || {
            let _ = initialize_mta();
            loop {
                match capture_loop(&app, &tx) {
                    Ok(()) => {}
                    Err(e) => {
                        crate::diag::log(&format!("[audio] capture stopped: {e}"));
                        SAMPLE_RATE.store(0, Ordering::Relaxed);
                        let status = AudioStatus {
                            running: false,
                            device: None,
                            sample_rate: 0,
                            error: Some(e),
                            backend: "WASAPI loopback".into(),
                        };
                        if let Some(state) = app.try_state::<AppState>() {
                            if let Ok(mut s) = state.audio_status.lock() {
                                *s = status.clone();
                            }
                        }
                        let _ = app.emit("audio-status", &status);
                    }
                }
                thread::sleep(Duration::from_millis(2000));
            }
        });
}

fn pop_i24(deque: &mut VecDeque<u8>) -> f32 {
    let b0 = deque.pop_front().unwrap_or(0) as i32;
    let b1 = deque.pop_front().unwrap_or(0) as i32;
    let b2 = deque.pop_front().unwrap_or(0) as i32;
    let mut v = b0 | (b1 << 8) | (b2 << 16);
    if v & 0x0080_0000 != 0 {
        v |= !0x00ff_ffff;
    }
    v as f32 / 8_388_608.0
}

fn pop_f32(deque: &mut VecDeque<u8>) -> f32 {
    let b = [
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
    ];
    f32::from_le_bytes(b)
}

fn pop_i32(deque: &mut VecDeque<u8>) -> f32 {
    let b = [
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
    ];
    i32::from_le_bytes(b) as f32 / 2_147_483_648.0
}

fn pop_i16(deque: &mut VecDeque<u8>) -> f32 {
    let b = [
        deque.pop_front().unwrap_or(0),
        deque.pop_front().unwrap_or(0),
    ];
    i16::from_le_bytes(b) as f32 / 32_768.0
}

fn capture_loop(app: &AppHandle, tx: &SyncSender<Vec<f32>>) -> Result<(), String> {
    let enumerator = DeviceEnumerator::new().map_err(err_str)?;
    let device = enumerator
        .get_default_device(Direction::Render)
        .map_err(|e| format!("No render device: {}", err_str(e)))?;
    let device_name = device
        .get_friendlyname()
        .unwrap_or_else(|_| "Default output".to_string());
    let mut client = device.get_iaudioclient().map_err(err_str)?;
    let format = client.get_mixformat().map_err(err_str)?;
    let sample_rate = format.get_samplespersec();
    let channels = format.get_nchannels() as usize;
    let bits = format.get_bitspersample() as usize;
    let subtype = format.get_subformat().map_err(err_str)?;
    if channels == 0 || sample_rate == 0 {
        return Err("Invalid device mix format".into());
    }
    let supported = matches!(
        (subtype, bits),
        (SampleType::Float, 32) | (SampleType::Int, 16) | (SampleType::Int, 24) | (SampleType::Int, 32)
    );
    if !supported {
        return Err(format!(
            "Unsupported device format: {:?} {}-bit",
            subtype, bits
        ));
    }

    let (default_period, _min_period) = client.get_device_period().map_err(err_str)?;
    let mode = StreamMode::EventsShared {
        autoconvert: false,
        buffer_duration_hns: default_period.max(10_000),
    };
    // Loopback capture: a render device opened in capture direction.
    client
        .initialize_client(&format, Direction::Capture, mode, None)
        .map_err(|e| format!("Cannot start loopback capture: {}", err_str(e)))?;
    let event_handle = client.set_get_eventhandle().map_err(err_str)?;
    let capture = client.get_audiocaptureclient().map_err(err_str)?;
    client.start_stream().map_err(err_str)?;

    SAMPLE_RATE.store(sample_rate, Ordering::Relaxed);
    let status = AudioStatus {
        running: true,
        device: Some(device_name.clone()),
        sample_rate,
        error: None,
        backend: "WASAPI loopback".into(),
    };
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut s) = state.audio_status.lock() {
            *s = status.clone();
        }
    }
    let _ = app.emit("audio-status", &status);
    crate::diag::log(&format!(
        "[audio] loopback capture started on '{}' ({} Hz, {} ch, {}-bit)",
        device_name, sample_rate, channels, bits
    ));

    let bytes_per_frame = channels * bits / 8;
    let mut deque: VecDeque<u8> = VecDeque::with_capacity(bytes_per_frame * sample_rate as usize);
    let chunk_frames = (sample_rate as usize / 50).max(256); // ~20 ms of audio
    let mut mono: Vec<f32> = Vec::with_capacity(chunk_frames * 2);
    let mut timeouts = 0u32;

    let result = (|| -> Result<(), String> {
        loop {
            match event_handle.wait_for_event(1000) {
                Ok(()) => timeouts = 0,
                Err(WasapiError::EventTimeout) => {
                    // Loopback sends no data while the system is silent. Check now and then
                    // whether the default device changed, so we can re-attach.
                    timeouts += 1;
                    if timeouts >= 4 {
                        timeouts = 0;
                        let current = DeviceEnumerator::new()
                            .and_then(|e| e.get_default_device(Direction::Render))
                            .and_then(|d| d.get_friendlyname())
                            .unwrap_or_default();
                        if !current.is_empty() && current != device_name {
                            return Err(format!("Default output changed to '{current}'"));
                        }
                    }
                    continue;
                }
                Err(e) => return Err(format!("Capture event error: {}", err_str(e))),
            }

            loop {
                match capture.get_next_packet_size().map_err(err_str)? {
                    Some(n) if n > 0 => {}
                    _ => break,
                }
                capture
                    .read_from_device_to_deque(&mut deque)
                    .map_err(|e| format!("Read error: {}", err_str(e)))?;
            }

            while deque.len() >= bytes_per_frame {
                let mut acc = 0.0f32;
                for _ in 0..channels {
                    let v = match (subtype, bits) {
                        (SampleType::Float, _) => pop_f32(&mut deque),
                        (SampleType::Int, 16) => pop_i16(&mut deque),
                        (SampleType::Int, 24) => pop_i24(&mut deque),
                        _ => pop_i32(&mut deque),
                    };
                    acc += v;
                }
                mono.push(if acc.is_finite() { acc / channels as f32 } else { 0.0 });
                if mono.len() >= chunk_frames {
                    let chunk = std::mem::replace(&mut mono, Vec::with_capacity(chunk_frames * 2));
                    // Drop data instead of blocking if the analysis thread falls behind.
                    let _ = tx.try_send(chunk);
                }
            }
        }
    })();

    let _ = client.stop_stream();
    result
}
