pub mod audio;
pub mod commands;
pub mod diag;
pub mod lyrics;
pub mod media;
pub mod settings;
pub mod visual;
pub mod windows;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::Manager;

pub static QUITTING: AtomicBool = AtomicBool::new(false);

/// Quit MuseSync completely: stop the event loop, remove the tray icon and end
/// the process. Used by the main-window close button, the stage × button, the
/// stage window close action and the tray Exit item. Safe to call repeatedly.
pub fn request_quit(app: &tauri::AppHandle) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    diag::log("[app] quit requested");
    app.exit(0);
    // app.exit normally stops the event loop and the process at once. If the
    // loop does not stop, a watchdog ends the process so no hidden MuseSync
    // can stay running in the background.
    let _ = std::thread::Builder::new()
        .name("musesync-quit-watchdog".into())
        .spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(2000));
            diag::log("[app] quit watchdog: forcing process exit");
            std::process::exit(0);
        });
}

pub struct AppState {
    pub settings: Mutex<settings::Settings>,
    pub session: Mutex<media::MusicSession>,
    pub audio_status: Mutex<audio::AudioStatus>,
    pub stage: Mutex<Option<windows::StageSession>>,
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::get_music_session,
            commands::get_audio_status,
            commands::list_displays,
            commands::pick_lrc_file,
            commands::read_lrc_file,
            commands::lookup_lyrics,
            commands::enter_portal,
            commands::exit_portal,
            commands::enter_stage,
            commands::exit_stage,
            commands::get_line_stage,
            commands::quit_app,
            commands::show_main_window,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            diag::init(&handle);
            diag::log(&format!("[app] MuseSync {} starting", env!("CARGO_PKG_VERSION")));
            let loaded = settings::load(&handle);
            app.manage(AppState {
                settings: Mutex::new(loaded.clone()),
                session: Mutex::new(media::MusicSession::default()),
                audio_status: Mutex::new(audio::AudioStatus::default()),
                stage: Mutex::new(None),
            });
            if let Err(e) = windows::setup_tray(&handle) {
                diag::log(&format!("[tray] failed to create tray icon: {e}"));
            }
            windows::apply_overlays(&handle, &loaded);
            if loaded.general.start_minimized {
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            audio::spawn(handle.clone());
            media::spawn(handle.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if QUITTING.load(Ordering::SeqCst) {
                    return;
                }
                let label = window.label();
                if label == "portal" {
                    // Alt+F4 or another close request leaves Portal safely.
                    api.prevent_close();
                    let _ = windows::exit_portal(window.app_handle());
                } else if label == "main" {
                    // Closing the main window closes MuseSync completely. The tray
                    // "Hide window" item keeps it running in the background.
                    api.prevent_close();
                    request_quit(window.app_handle());
                } else if label == "line" && windows::stage_is_active(window.app_handle()) {
                    // Closing the fullscreen stage window (for example Alt+F4 or
                    // the OS close action) exits the whole app, including the
                    // tray icon and all visuals. The Exit stage button returns.
                    api.prevent_close();
                    request_quit(window.app_handle());
                } else {
                    // Overlay windows stay alive and are shown or hidden by settings.
                    api.prevent_close();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running MuseSync");

    let _ = ();
}
