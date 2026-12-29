//! Small diagnostic logger. Writes state changes to the app log folder.
//! Audio samples and lyric text are never logged.
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

static LOG_PATH: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn init(app: &AppHandle) {
    if let Ok(dir) = app.path().app_log_dir() {
        if std::fs::create_dir_all(&dir).is_ok() {
            let path = dir.join("musesync.log");
            if let Ok(meta) = std::fs::metadata(&path) {
                if meta.len() > 1_000_000 {
                    let _ = std::fs::rename(&path, dir.join("musesync.old.log"));
                }
            }
            if let Ok(mut guard) = LOG_PATH.lock() {
                *guard = Some(path);
            }
        }
    }
}

pub fn log(msg: &str) {
    eprintln!("{msg}");
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let line = format!("[{secs}] {msg}\n");
    if let Ok(guard) = LOG_PATH.lock() {
        if let Some(path) = guard.as_ref() {
            if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
                let _ = file.write_all(line.as_bytes());
            }
        }
    }
}
