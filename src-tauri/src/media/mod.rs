use crate::audio;
use crate::settings::Settings;
use crate::visual::color;
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::{DataReader, InputStreamOptions};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MusicSession {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub is_playing: bool,
    pub position_ms: Option<i64>,
    pub duration_ms: Option<i64>,
    pub artwork_path: Option<String>,
    pub audio_active: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackTick {
    pub position_ms: Option<i64>,
    pub duration_ms: Option<i64>,
    pub is_playing: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkUpdate {
    pub track_key: String,
    pub data_url: Option<String>,
    pub palette: Vec<String>,
    /// Dominant accent colour from k-means clustering, used by the Line.
    pub accent: String,
    /// Two cover swatches for the Colour Stage background (empty when no art).
    pub stage_palette: Vec<String>,
}

fn non_empty(s: String) -> Option<String> {
    let t = s.trim().to_string();
    if t.is_empty() {
        None
    } else {
        Some(t)
    }
}

fn pick_session(mgr: &SessionManager) -> Option<GlobalSystemMediaTransportControlsSession> {
    if let Ok(sessions) = mgr.GetSessions() {
        if let Ok(n) = sessions.Size() {
            // Prefer the session that is actually playing.
            for i in 0..n {
                if let Ok(s) = sessions.GetAt(i) {
                    if let Ok(info) = s.GetPlaybackInfo() {
                        if info.PlaybackStatus().map(|p| p == PlaybackStatus::Playing).unwrap_or(false) {
                            return Some(s);
                        }
                    }
                }
            }
        }
    }
    mgr.GetCurrentSession().ok()
}

fn read_thumbnail(session: &GlobalSystemMediaTransportControlsSession) -> Option<Vec<u8>> {
    let props = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let thumb = props.Thumbnail().ok()?;
    let stream = thumb.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 16 * 1024 * 1024 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    reader.SetInputStreamOptions(InputStreamOptions::None).ok()?;
    let loaded = reader.LoadAsync(size).ok()?.get().ok()?;
    let mut buf = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut buf).ok()?;
    Some(buf)
}

/// Returns the palette, dominant accent, stage swatches, PNG data URL, and saved file path for raw artwork bytes.
fn process_artwork(app: &AppHandle, bytes: &[u8]) -> (Vec<String>, String, Vec<String>, Option<String>, Option<String>) {
    let fallback = color::default_palette();
    let img = match image::load_from_memory(bytes) {
        Ok(i) => i,
        Err(e) => {
            crate::diag::log(&format!("[media] artwork decode failed: {e}"));
            return (fallback, color::default_accent(), Vec::new(), None, None);
        }
    };
    let small = img.thumbnail(96, 96);
    let palette = color::palette_from_image(&small);
    let accent = color::dominant_accent_from_image(&small);
    let stage_palette = color::stage_palette_from_image(&small);

    let mut png = Cursor::new(Vec::new());
    let mut data_url = None;
    let mut saved_path = None;
    if small.write_to(&mut png, image::ImageFormat::Png).is_ok() {
        let data = png.into_inner();
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &data);
        data_url = Some(format!("data:image/png;base64,{encoded}"));
        if let Ok(dir) = app.path().app_cache_dir() {
            let dir = dir.join("artwork");
            let _ = std::fs::create_dir_all(&dir);
            let path = dir.join("current.png");
            if std::fs::write(&path, &data).is_ok() {
                saved_path = Some(path.to_string_lossy().to_string());
            }
        }
    }
    (palette, accent, stage_palette, data_url, saved_path)
}

pub fn spawn(app: AppHandle) {
    let _ = thread::Builder::new()
        .name("musesync-media".into())
        .spawn(move || {
            let mut manager: Option<SessionManager> = None;
            let mut last_track_key = String::new();
            let mut last_playing = false;
            let mut last_art_key = String::new();
            let mut error_logged = false;

            loop {
                if manager.is_none() {
                    match SessionManager::RequestAsync().and_then(|op| op.get()) {
                        Ok(m) => {
                            crate::diag::log("[media] GSMTC session manager ready");
                            manager = Some(m);
                            error_logged = false;
                        }
                        Err(e) => {
                            if !error_logged {
                                crate::diag::log(&format!("[media] GSMTC unavailable: {e}"));
                                error_logged = true;
                            }
                            thread::sleep(Duration::from_millis(2000));
                            continue;
                        }
                    }
                }
                let mgr = manager.as_ref().unwrap();
                let session = pick_session(mgr);

                let mut session_struct = MusicSession {
                    audio_active: audio::is_active(),
                    ..Default::default()
                };
                let mut tick = PlaybackTick {
                    position_ms: None,
                    duration_ms: None,
                    is_playing: false,
                };
                let mut track_key_now = String::new();

                if let Some(s) = session.as_ref() {
                    let props = s.TryGetMediaPropertiesAsync().ok().and_then(|op| op.get().ok());
                    let (title, artist, album) = match props.as_ref() {
                        Some(p) => (
                            p.Title().ok().and_then(|h| non_empty(h.to_string_lossy())),
                            p.Artist().ok().and_then(|h| non_empty(h.to_string_lossy())),
                            p.AlbumTitle().ok().and_then(|h| non_empty(h.to_string_lossy())),
                        ),
                        None => (None, None, None),
                    };
                    let is_playing = s
                        .GetPlaybackInfo()
                        .ok()
                        .and_then(|i| i.PlaybackStatus().ok())
                        .map(|p| p == PlaybackStatus::Playing)
                        .unwrap_or(false);
                    let (position_ms, duration_ms) = match s.GetTimelineProperties() {
                        Ok(t) => {
                            let start = t.StartTime().map(|v| v.Duration).unwrap_or(0);
                            let end = t.EndTime().map(|v| v.Duration).unwrap_or(0);
                            let pos = t.Position().map(|v| v.Duration).unwrap_or(0);
                            let pos_ms = ((pos - start) / 10_000).max(0);
                            let dur_ms = ((end - start) / 10_000).max(0);
                            (
                                Some(pos_ms),
                                if dur_ms > 0 { Some(dur_ms) } else { None },
                            )
                        }
                        Err(_) => (None, None),
                    };

                    let key = format!(
                        "{}|{}",
                        artist.clone().unwrap_or_default().to_lowercase(),
                        title.clone().unwrap_or_default().to_lowercase()
                    );

                    track_key_now = key.clone();
                    session_struct = MusicSession {
                        title: title.clone(),
                        artist: artist.clone(),
                        album: album.clone(),
                        is_playing,
                        position_ms,
                        duration_ms,
                        artwork_path: None,
                        audio_active: audio::is_active(),
                    };
                    tick = PlaybackTick {
                        position_ms,
                        duration_ms,
                        is_playing,
                    };

                    // New track: fetch artwork and emit palette.
                    if key != last_art_key && !key.trim_matches('|').is_empty() {
                        last_art_key = key.clone();
                        let (palette, accent, stage_palette, data_url, path) = match read_thumbnail(s) {
                            Some(bytes) => process_artwork(&app, &bytes),
                            None => (color::default_palette(), color::default_accent(), Vec::new(), None, None),
                        };
                        session_struct.artwork_path = path;
                        let _ = app.emit(
                            "artwork-updated",
                            &ArtworkUpdate {
                                track_key: key.clone(),
                                data_url,
                                palette: palette.clone(),
                                accent,
                                stage_palette,
                            },
                        );
                    }
                } else if !last_track_key.is_empty() {
                    last_art_key.clear();
                }

                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut st) = state.session.lock() {
                        *st = session_struct.clone();
                    }
                }

                // Emit only when the track or play state changes.
                let playing_now = session_struct.is_playing;
                if track_key_now != last_track_key || playing_now != last_playing {
                    last_track_key = track_key_now.clone();
                    last_playing = playing_now;
                    let _ = app.emit("music-session", &session_struct);
                    if playing_now && session_struct.title.is_some() {
                        crate::diag::log(&format!(
                            "[media] playing: {} - {}",
                            session_struct.artist.clone().unwrap_or_default(),
                            session_struct.title.clone().unwrap_or_default()
                        ));
                    }
                }
                let _ = app.emit("playback-tick", &tick);
                thread::sleep(Duration::from_millis(500));
            }
        });
}

/// Get current settings (used by tests / other helpers).
#[allow(dead_code)]
pub fn read_settings(app: &AppHandle) -> Settings {
    app.try_state::<AppState>()
        .and_then(|s| s.settings.lock().ok().map(|g| g.clone()))
        .unwrap_or_default()
}
