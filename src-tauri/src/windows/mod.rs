use crate::settings::{self, Settings};
use crate::AppState;
use serde::Serialize;

/// Active fullscreen Line stage. Keeping the line overlay window as the stage
/// host lets the ribbon continue from the same motion state instead of
/// restarting from a new position.
#[derive(Clone, Debug)]
pub struct StageSession {
    pub kind: String,
    pub main_was_visible: bool,
}
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub primary: bool,
}

fn monitor_id(m: &Monitor, index: usize) -> String {
    m.name()
        .cloned()
        .unwrap_or_else(|| format!("display-{index}"))
}

pub fn displays(app: &AppHandle) -> Vec<DisplayInfo> {
    let primary_pos = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| (*m.position(), *m.size()));
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let primary = primary_pos
                .map(|(p, s)| p == *m.position() && s == *m.size())
                .unwrap_or(i == 0);
            DisplayInfo {
                id: monitor_id(m, i),
                name: m
                    .name()
                    .cloned()
                    .unwrap_or_else(|| format!("Display {}", i + 1)),
                width: m.size().width,
                height: m.size().height,
                x: m.position().x,
                y: m.position().y,
                scale_factor: m.scale_factor(),
                primary,
            }
        })
        .collect()
}

fn pick_monitor(app: &AppHandle, wanted: Option<&str>) -> Option<Monitor> {
    let monitors = app.available_monitors().unwrap_or_default();
    if let Some(id) = wanted {
        for (i, m) in monitors.iter().enumerate() {
            if monitor_id(m, i) == id {
                return Some(m.clone());
            }
        }
    }
    if let Ok(Some(p)) = app.primary_monitor() {
        return Some(p);
    }
    monitors.into_iter().next()
}

fn place(win: &WebviewWindow, monitor: &Monitor) {
    let pos = monitor.position();
    let size = monitor.size();
    let _ = win.set_position(PhysicalPosition::new(pos.x, pos.y));
    let _ = win.set_size(PhysicalSize::new(size.width, size.height));
}

fn sync_overlay(
    app: &AppHandle,
    label: &str,
    monitor: Option<Monitor>,
    enabled: bool,
    always_on_top: bool,
    click_through: bool,
) {
    let Some(win) = app.get_webview_window(label) else {
        return;
    };
    if let Some(m) = monitor.as_ref() {
        place(&win, m);
    }
    let _ = win.set_always_on_top(always_on_top);
    let _ = win.set_skip_taskbar(true);
    // Overlay windows stay alive and shown so each engine can fade its own
    // content in and out smoothly. A disabled engine draws nothing and always
    // passes mouse input through, even when click-through is off.
    let _ = win.set_ignore_cursor_events(if enabled { click_through } else { true });
    let _ = win.show();
}

/// Show/hide and position the overlays to match the current settings.
pub fn apply_overlays(app: &AppHandle, s: &Settings) {
    // A saved setting or tray toggle must not place overlays over an active
    // stage. Settings are still stored and applied when the stage exits.
    if stage_is_active(app) {
        return;
    }
    let ambient_mon = pick_monitor(app, s.ambient.display.as_deref());
    sync_overlay(
        app,
        "ambient",
        ambient_mon,
        s.ambient.enabled,
        s.ambient.always_on_top,
        s.ambient.click_through,
    );
    let line_mon = pick_monitor(app, s.line.display.as_deref());
    sync_overlay(
        app,
        "line",
        line_mon,
        s.line.enabled,
        s.line.always_on_top,
        s.line.click_through,
    );
    let lyrics_mon = pick_monitor(app, s.lyrics.display.as_deref());
    sync_overlay(
        app,
        "lyrics",
        lyrics_mon,
        s.lyrics.enabled,
        s.lyrics.always_on_top,
        s.lyrics.click_through,
    );
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Re-assert topmost order after fullscreen and foreground changes. Windows can
/// leave the taskbar above a borderless fullscreen window even when it is the
/// foreground window. SetWindowPos(HWND_TOPMOST) moves the stage above the
/// taskbar so the whole display, including the bottom ribbon edge, is covered.
#[cfg(windows)]
fn place_stage_topmost(win: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };
    if let Ok(raw) = win.hwnd() {
        // Tauri and this crate can resolve different `windows` versions, so
        // rebuild the handle from the shared raw pointer.
        let hwnd = windows::Win32::Foundation::HWND(raw.0);
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(windows))]
fn place_stage_topmost(_win: &WebviewWindow) {}

#[cfg(windows)]
fn focus_stage(win: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
    if let Ok(raw) = win.hwnd() {
        let hwnd = windows::Win32::Foundation::HWND(raw.0);
        unsafe {
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(not(windows))]
fn focus_stage(_win: &WebviewWindow) {}

fn raise_stage(win: &WebviewWindow) {
    place_stage_topmost(win);
    focus_stage(win);
}

/// The Windows taskbar is topmost too and can re-order itself above a
/// borderless fullscreen window after entry. Re-assert the stage's topmost
/// position at a low rate while that stage is active. This does not activate
/// or move the window and stops as soon as the stage exits.
fn keep_stage_on_top(app: &AppHandle) {
    let handle = app.clone();
    let _ = std::thread::Builder::new()
        .name("musesync-stage-topmost".into())
        .spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            if !stage_is_active(&handle) {
                return;
            }
            if let Some(win) = handle.get_webview_window("line") {
                place_stage_topmost(&win);
            }
        });
}

/// Enter the fullscreen Line stage using the line overlay window as the host.
/// The main window and the other overlays are hidden without changing settings.
pub fn enter_stage(app: &AppHandle, kind: String) -> Result<(), String> {
    if !matches!(kind.as_str(), "black" | "colour") {
        return Err("Unknown stage.".into());
    }
    let line = app
        .get_webview_window("line")
        .ok_or_else(|| "Stage window is not available.".to_string())?;
    if stage_is_active(app) {
        return Err("A stage is already open.".into());
    }
    let main = app.get_webview_window("main");
    let main_was_visible = main
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let monitor = main
        .as_ref()
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    if let Some(m) = monitor.as_ref() {
        place(&line, m);
    }

    line.set_fullscreen(true)
        .map_err(|e| format!("Cannot enter fullscreen: {e}"))?;
    if let Err(e) = line.show() {
        let _ = line.set_fullscreen(false);
        return Err(format!("Cannot show stage: {e}"));
    }
    let _ = line.set_always_on_top(true);
    let _ = line.set_skip_taskbar(true);
    let _ = line.set_ignore_cursor_events(false);

    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.stage.lock() {
            *guard = Some(StageSession {
                kind: kind.clone(),
                main_was_visible,
            });
        }
    }

    if let Err(e) = app.emit_to("line", "line-stage", Some(kind.clone())) {
        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(mut guard) = state.stage.lock() {
                *guard = None;
            }
        }
        let _ = line.set_ignore_cursor_events(true);
        let _ = line.set_fullscreen(false);
        let _ = apply_after_stage(app);
        if main_was_visible {
            show_main(app);
        }
        return Err(format!("Cannot start stage: {e}"));
    }

    for label in ["ambient", "lyrics"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
    if let Some(w) = main.as_ref() {
        let _ = w.hide();
    }
    let _ = line.set_focus();
    raise_stage(&line);
    keep_stage_on_top(app);
    Ok(())
}

fn apply_after_stage(app: &AppHandle) -> Result<(), String> {
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.settings.lock() {
            apply_overlays(app, &guard);
        }
    }
    Ok(())
}

/// Leave the stage and restore the saved desktop overlays and main window.
pub fn exit_stage(app: &AppHandle) -> Result<(), String> {
    let session = app
        .try_state::<AppState>()
        .and_then(|s| s.stage.lock().ok().and_then(|mut g| g.take()));
    let Some(session) = session else {
        return Ok(());
    };
    let _ = app.emit_to("line", "line-stage", None::<String>);
    if let Some(line) = app.get_webview_window("line") {
        let _ = line.set_fullscreen(false);
        let _ = line.set_ignore_cursor_events(true);
    }
    apply_after_stage(app)?;
    if session.main_was_visible {
        show_main(app);
    }
    Ok(())
}

/// Current stage kind, if a stage is open. Used by diagnostics and preview sync.
pub fn stage_kind(app: &AppHandle) -> Option<String> {
    app.try_state::<AppState>()
        .and_then(|s| s.stage.lock().ok().and_then(|g| g.as_ref().map(|v| v.kind.clone())))
}

pub fn stage_is_active(app: &AppHandle) -> bool {
    stage_kind(app).is_some()
}

/// Enter the immersive Portal window. Other visual overlays are hidden while
/// Portal is active, but their settings are left unchanged so they can return
/// exactly as they were when Portal exits.
pub fn enter_portal(app: &AppHandle) -> Result<(), String> {
    let enabled = app
        .try_state::<AppState>()
        .and_then(|s| s.settings.lock().ok().map(|g| g.portal.enabled))
        .unwrap_or(false);
    if !enabled {
        return Err("Portal is switched off. Turn it on in Portal settings.".into());
    }
    let portal = app
        .get_webview_window("portal")
        .ok_or_else(|| "Portal window is not available.".to_string())?;

    // Use the monitor that holds the main window; fall back to the primary one.
    let monitor = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    if let Some(m) = monitor.as_ref() {
        place(&portal, m);
    }

    portal
        .set_fullscreen(true)
        .map_err(|e| format!("Cannot enter fullscreen: {e}"))?;
    if let Err(e) = portal.show() {
        let _ = portal.set_fullscreen(false);
        return Err(format!("Cannot show Portal: {e}"));
    }
    for label in ["ambient", "line", "lyrics"] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
    let _ = portal.set_always_on_top(true);
    let _ = portal.set_ignore_cursor_events(false);
    let _ = portal.set_focus();
    Ok(())
}

/// Leave Portal, restore the other overlays from their saved settings and
/// return focus to the main window. Playback is not touched.
pub fn exit_portal(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("portal") {
        let _ = w.hide();
        let _ = w.set_fullscreen(false);
    }
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(guard) = state.settings.lock() {
            apply_overlays(app, &guard);
        }
    }
    show_main(app);
    Ok(())
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show MuseSync", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide window", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let ambient = MenuItem::with_id(app, "toggle-ambient", "Toggle ambient lighting", true, None::<&str>)?;
    let line = MenuItem::with_id(app, "toggle-line", "Toggle Line", true, None::<&str>)?;
    let lyrics = MenuItem::with_id(app, "toggle-lyrics", "Toggle lyrics", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "toggle-pause", "Pause visualisation", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Exit MuseSync", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &sep1, &ambient, &line, &lyrics, &pause, &sep2, &quit])?;

    let mut builder = TrayIconBuilder::with_id("musesync-tray")
        .tooltip("MuseSync")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "hide" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            "toggle-ambient" | "toggle-line" | "toggle-lyrics" | "toggle-pause" => {
                let state = app.try_state::<AppState>();
                if let Some(state) = state {
                    let updated = {
                        let mut guard = match state.settings.lock() {
                            Ok(g) => g,
                            Err(_) => return,
                        };
                        match event.id().as_ref() {
                            "toggle-ambient" => {
                                let next = !guard.ambient.enabled;
                                guard.ambient.enabled = next;
                                if next {
                                    guard.line.enabled = false;
                                }
                            }
                            "toggle-line" => {
                                let next = !guard.line.enabled;
                                guard.line.enabled = next;
                                if next {
                                    guard.ambient.enabled = false;
                                }
                            }
                            "toggle-lyrics" => guard.lyrics.enabled = !guard.lyrics.enabled,
                            _ => guard.general.paused = !guard.general.paused,
                        }
                        guard.sanitize();
                        guard.clone()
                    };
                    let _ = settings::save(app, &updated);
                    apply_overlays(app, &updated);
                    let _ = app.emit("settings-updated", &updated);
                }
            }
            "quit" => crate::request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
