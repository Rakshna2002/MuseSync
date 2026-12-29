use crate::lyrics::{self, LyricsResponse};
use crate::media::MusicSession;
use crate::settings::{self, Settings};
use crate::windows::{self, DisplayInfo};
use crate::audio::AudioStatus;
use crate::AppState;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state
        .settings
        .lock()
        .map(|s| s.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn save_settings(app: AppHandle, state: State<'_, AppState>, mut settings: Settings) -> Result<Settings, String> {
    settings.sanitize();
    settings::save(&app, &settings)?;
    if let Ok(mut guard) = state.settings.lock() {
        *guard = settings.clone();
    }
    windows::apply_overlays(&app, &settings);
    let _ = app.emit("settings-updated", &settings);
    Ok(settings)
}

#[tauri::command]
pub fn get_music_session(state: State<'_, AppState>) -> MusicSession {
    let mut session = state.session.lock().map(|s| s.clone()).unwrap_or_default();
    session.audio_active = crate::audio::is_active();
    session
}

#[tauri::command]
pub fn get_audio_status(state: State<'_, AppState>) -> AudioStatus {
    state.audio_status.lock().map(|s| s.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn list_displays(app: AppHandle) -> Vec<DisplayInfo> {
    windows::displays(&app)
}

#[tauri::command]
pub async fn pick_lrc_file(app: AppHandle) -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .add_filter("LRC lyrics", &["lrc", "LRC"])
        .pick_file(move |path| {
            let _ = tx.send(path);
        });
    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .ok()
        .flatten();
    picked.and_then(|p| p.into_path().ok().map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn read_lrc_file(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Cannot read file: {e}"))?;
    // Strip UTF-8 BOM if present.
    let bytes = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &bytes[3..]
    } else {
        &bytes[..]
    };
    Ok(String::from_utf8_lossy(bytes).to_string())
}

#[tauri::command]
pub async fn lookup_lyrics(
    app: AppHandle,
    title: String,
    artist: String,
    album: String,
    duration_ms: Option<i64>,
    cache: bool,
) -> LyricsResponse {
    tauri::async_runtime::spawn_blocking(move || {
        lyrics::lookup(&app, &title, &artist, &album, duration_ms, cache)
    })
    .await
    .unwrap_or_else(|e| LyricsResponse {
        source: "none".into(),
        message: format!("Lyrics lookup failed: {e}"),
        ..Default::default()
    })
}

#[tauri::command]
pub fn enter_portal(app: AppHandle) -> Result<(), String> {
    windows::enter_portal(&app)
}

#[tauri::command]
pub fn exit_portal(app: AppHandle) -> Result<(), String> {
    windows::exit_portal(&app)
}

#[tauri::command]
pub fn enter_stage(app: AppHandle, kind: String) -> Result<(), String> {
    windows::enter_stage(&app, kind)
}

#[tauri::command]
pub fn exit_stage(app: AppHandle) -> Result<(), String> {
    windows::exit_stage(&app)
}

#[tauri::command]
pub fn get_line_stage(app: AppHandle) -> Option<String> {
    windows::stage_kind(&app)
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    crate::request_quit(&app);
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}
