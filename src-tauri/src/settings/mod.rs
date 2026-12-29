use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub const SETTINGS_VERSION: u32 = 5;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct AmbientSettings {
    pub enabled: bool,
    pub theme: String,
    pub color_mode: String,
    pub manual_color_1: String,
    pub manual_color_2: String,
    pub brightness: f64,
    pub thickness: f64,
    pub opacity: f64,
    pub intensity: f64,
    pub art_influence: f64,
    pub display: Option<String>,
    pub always_on_top: bool,
    pub click_through: bool,
}

impl Default for AmbientSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            theme: "adaptive".into(),
            color_mode: "auto".into(),
            manual_color_1: "#7c5cff".into(),
            manual_color_2: "#19e3c0".into(),
            brightness: 0.85,
            thickness: 140.0,
            opacity: 0.9,
            intensity: 0.7,
            art_influence: 0.65,
            display: None,
            always_on_top: true,
            click_through: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct LyricsSettings {
    pub enabled: bool,
    pub online_lookup: bool,
    pub style: String,
    pub mode: String,
    pub art_influence: f64,
    pub high_contrast: bool,
    pub font_size: f64,
    pub font_family: String,
    pub alignment: String,
    pub position: String,
    pub opacity: f64,
    pub animation: f64,
    pub text_color: String,
    pub highlight_color: String,
    pub always_on_top: bool,
    pub click_through: bool,
    pub offset_ms: f64,
    pub display: Option<String>,
    pub show_next_line: bool,
}

impl Default for LyricsSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            online_lookup: true,
            style: "kinetic".into(),
            mode: "readable".into(),
            art_influence: 0.65,
            high_contrast: false,
            font_size: 44.0,
            font_family: "Segoe UI".into(),
            alignment: "center".into(),
            position: "bottom".into(),
            opacity: 0.96,
            animation: 0.7,
            text_color: "#e8e8ee".into(),
            highlight_color: "#ffffff".into(),
            always_on_top: true,
            click_through: true,
            offset_ms: 0.0,
            display: None,
            show_next_line: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct LineSettings {
    pub enabled: bool,
    pub color_mode: String,
    pub custom_color: String,
    pub intensity: f64,
    pub thickness: f64,
    pub glow_radius: f64,
    pub speed: f64,
    /// Extra ribbon reach beyond the two-corner minimum, 0..1.
    pub reach: f64,
    pub segments: u32,
    pub segment_length: f64,
    pub reactivity: bool,
    pub sensitivity: f64,
    pub direction: String,
    pub corner_style: String,
    pub motion: String,
    pub display: Option<String>,
    pub always_on_top: bool,
    pub click_through: bool,
}

impl Default for LineSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            color_mode: "auto".into(),
            custom_color: "#7c5cff".into(),
            intensity: 0.8,
            thickness: 3.0,
            glow_radius: 20.0,
            speed: 0.45,
            reach: 0.5,
            segments: 2,
            segment_length: 0.16,
            reactivity: true,
            sensitivity: 0.7,
            direction: "cw".into(),
            corner_style: "rounded".into(),
            motion: "auto".into(),
            display: None,
            always_on_top: true,
            click_through: true,
        }
    }
}

fn valid_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.chars().skip(1).all(|c| c.is_ascii_hexdigit())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct PortalSettings {
    pub enabled: bool,
    pub intensity: f64,
    pub motion_intensity: f64,
    pub motion_mode: String,
    pub density: f64,
    pub accent_sensitivity: f64,
    pub instrument_accents: bool,
    pub lyric_effects: bool,
    pub camera_zoom: f64,
    pub show_panel: bool,
}

impl Default for PortalSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            intensity: 0.8,
            motion_intensity: 0.6,
            motion_mode: "auto".into(),
            density: 1.0,
            accent_sensitivity: 0.5,
            instrument_accents: true,
            lyric_effects: true,
            camera_zoom: 0.65,
            show_panel: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct AudioSettings {
    pub enabled: bool,
}

impl Default for AudioSettings {
    fn default() -> Self {
        Self { enabled: true }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct GeneralSettings {
    pub start_minimized: bool,
    pub paused: bool,
    pub cache_lyrics: bool,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        Self {
            start_minimized: false,
            paused: false,
            cache_lyrics: true,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub version: u32,
    pub ambient: AmbientSettings,
    pub lyrics: LyricsSettings,
    pub line: LineSettings,
    pub portal: PortalSettings,
    pub audio: AudioSettings,
    pub general: GeneralSettings,
    /// Local LRC associations: track key ("artist|title" lowercased) -> file path.
    pub lrc_associations: HashMap<String, String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: SETTINGS_VERSION,
            ambient: AmbientSettings::default(),
            lyrics: LyricsSettings::default(),
            line: LineSettings::default(),
            portal: PortalSettings::default(),
            audio: AudioSettings::default(),
            general: GeneralSettings::default(),
            lrc_associations: HashMap::new(),
        }
    }
}

impl Settings {
    /// Clamp numeric fields into safe ranges after loading or saving.
    pub fn sanitize(&mut self) {
        self.version = SETTINGS_VERSION;
        self.ambient.brightness = self.ambient.brightness.clamp(0.05, 1.0);
        self.ambient.thickness = self.ambient.thickness.clamp(20.0, 400.0);
        self.ambient.opacity = self.ambient.opacity.clamp(0.05, 1.0);
        self.ambient.intensity = self.ambient.intensity.clamp(0.0, 1.0);
        self.ambient.art_influence = self.ambient.art_influence.clamp(0.0, 1.0);
        if !["adaptive", "aurora", "spectrum", "pulse"].contains(&self.ambient.theme.as_str()) {
            self.ambient.theme = "adaptive".into();
        }
        if !["auto", "manual"].contains(&self.ambient.color_mode.as_str()) {
            self.ambient.color_mode = "auto".into();
        }
        self.lyrics.font_size = self.lyrics.font_size.clamp(18.0, 120.0);
        self.lyrics.opacity = self.lyrics.opacity.clamp(0.1, 1.0);
        self.lyrics.animation = self.lyrics.animation.clamp(0.0, 1.0);
        self.lyrics.offset_ms = self.lyrics.offset_ms.clamp(-15000.0, 15000.0);
        if !["kinetic", "minimal", "karaoke"].contains(&self.lyrics.style.as_str()) {
            self.lyrics.style = "kinetic".into();
        }
        if !["readable", "blend", "narrative"].contains(&self.lyrics.mode.as_str()) {
            self.lyrics.mode = "readable".into();
        }
        self.lyrics.art_influence = self.lyrics.art_influence.clamp(0.0, 1.0);
        if !["top", "center", "bottom"].contains(&self.lyrics.position.as_str()) {
            self.lyrics.position = "bottom".into();
        }
        if !["left", "center", "right"].contains(&self.lyrics.alignment.as_str()) {
            self.lyrics.alignment = "center".into();
        }
        self.line.intensity = self.line.intensity.clamp(0.0, 1.0);
        self.line.thickness = self.line.thickness.clamp(1.0, 10.0);
        self.line.glow_radius = self.line.glow_radius.clamp(0.0, 64.0);
        self.line.speed = self.line.speed.clamp(0.0, 1.0);
        self.line.reach = self.line.reach.clamp(0.0, 1.0);
        self.line.segments = self.line.segments.clamp(1, 4);
        self.line.segment_length = self.line.segment_length.clamp(0.04, 0.35);
        self.line.sensitivity = self.line.sensitivity.clamp(0.0, 1.0);
        if !["auto", "custom"].contains(&self.line.color_mode.as_str()) {
            self.line.color_mode = "auto".into();
        }
        if !valid_hex_color(&self.line.custom_color) {
            self.line.custom_color = "#7c5cff".into();
        }
        if !["cw", "ccw"].contains(&self.line.direction.as_str()) {
            self.line.direction = "cw".into();
        }
        if !["rounded", "square"].contains(&self.line.corner_style.as_str()) {
            self.line.corner_style = "rounded".into();
        }
        if !["auto", "full", "gentle"].contains(&self.line.motion.as_str()) {
            self.line.motion = "auto".into();
        }
        // Only one desktop edge visual may run at a time. If an older settings
        // file had both enabled, keep the ambient light and switch the line off.
        if self.ambient.enabled && self.line.enabled {
            self.line.enabled = false;
        }
        self.portal.intensity = self.portal.intensity.clamp(0.0, 1.0);
        self.portal.motion_intensity = self.portal.motion_intensity.clamp(0.0, 1.0);
        self.portal.density = self.portal.density.clamp(0.4, 1.6);
        self.portal.accent_sensitivity = self.portal.accent_sensitivity.clamp(0.0, 1.0);
        self.portal.camera_zoom = self.portal.camera_zoom.clamp(0.0, 1.0);
        if !["auto", "full", "gentle"].contains(&self.portal.motion_mode.as_str()) {
            self.portal.motion_mode = "auto".into();
        }
    }
}

pub fn settings_path(app: &AppHandle) -> PathBuf {
    app.path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("settings.json")
}

pub fn parse(text: &str) -> Settings {
    match serde_json::from_str::<Settings>(text) {
        Ok(mut s) => {
            s.sanitize();
            s
        }
        Err(_) => Settings::default(),
    }
}

pub fn load(app: &AppHandle) -> Settings {
    let path = settings_path(app);
    let text = match fs::read_to_string(&path) {
        Ok(t) => t,
        Err(_) => return Settings::default(),
    };
    match serde_json::from_str::<Settings>(&text) {
        Ok(mut s) => {
            s.sanitize();
            s
        }
        Err(e) => {
            // Keep the broken file for diagnosis, then fall back to defaults.
            crate::diag::log(&format!("[settings] settings file is corrupt ({e}); using defaults"));
            let _ = fs::rename(&path, path.with_extension("corrupt.json"));
            Settings::default()
        }
    }
}

pub fn save(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_valid() {
        let s = Settings::default();
        assert_eq!(s.version, SETTINGS_VERSION);
        assert_eq!(s.ambient.theme, "adaptive");
        assert_eq!(s.ambient.art_influence, 0.65);
        assert_eq!(s.lyrics.mode, "readable");
        assert!(!s.lyrics.high_contrast);
        assert!(s.lyrics.online_lookup);
        assert!(!s.line.enabled);
        assert_eq!(s.line.color_mode, "auto");
        assert_eq!(s.line.thickness, 3.0);
        assert_eq!(s.line.reach, 0.5);
        assert_eq!(s.line.segments, 2);
        assert!(s.line.reactivity);
        assert!(s.portal.enabled);
        assert_eq!(s.portal.motion_mode, "auto");
        assert_eq!(s.portal.density, 1.0);
        assert!(s.portal.show_panel);
    }

    #[test]
    fn partial_json_fills_defaults() {
        let s = parse(r#"{"ambient":{"theme":"pulse"}}"#);
        assert_eq!(s.ambient.theme, "pulse");
        assert_eq!(s.lyrics.style, "kinetic");
        assert_eq!(s.ambient.thickness, 140.0);
        assert_eq!(s.line.glow_radius, 20.0);
        assert_eq!(s.line.motion, "auto");
    }

    #[test]
    fn corrupt_json_falls_back_to_defaults() {
        let s = parse("{ not json !!");
        assert_eq!(s.ambient.theme, "adaptive");
        assert_eq!(s.version, SETTINGS_VERSION);
    }

    #[test]
    fn invalid_values_are_clamped() {
        let mut s = Settings::default();
        s.ambient.brightness = 99.0;
        s.ambient.theme = "nope".into();
        s.ambient.art_influence = -4.0;
        s.lyrics.font_size = 2.0;
        s.lyrics.mode = "nope".into();
        s.lyrics.art_influence = 3.0;
        s.line.thickness = 99.0;
        s.line.reach = 9.0;
        s.line.glow_radius = -5.0;
        s.line.segments = 0;
        s.line.segment_length = 2.0;
        s.line.color_mode = "nope".into();
        s.line.custom_color = "red".into();
        s.line.direction = "up".into();
        s.line.corner_style = "bevel".into();
        s.line.motion = "warp".into();
        s.portal.intensity = 2.0;
        s.portal.motion_intensity = -1.0;
        s.portal.density = 9.0;
        s.portal.accent_sensitivity = -0.5;
        s.portal.camera_zoom = 3.0;
        s.portal.motion_mode = "warp".into();
        s.sanitize();
        assert_eq!(s.ambient.brightness, 1.0);
        assert_eq!(s.ambient.theme, "adaptive");
        assert_eq!(s.ambient.art_influence, 0.0);
        assert_eq!(s.lyrics.font_size, 18.0);
        assert_eq!(s.lyrics.mode, "readable");
        assert_eq!(s.lyrics.art_influence, 1.0);
        assert_eq!(s.line.thickness, 10.0);
        assert_eq!(s.line.reach, 1.0);
        assert_eq!(s.line.glow_radius, 0.0);
        assert_eq!(s.line.segments, 1);
        assert_eq!(s.line.segment_length, 0.35);
        assert_eq!(s.line.color_mode, "auto");
        assert_eq!(s.line.custom_color, "#7c5cff");
        assert_eq!(s.line.direction, "cw");
        assert_eq!(s.line.corner_style, "rounded");
        assert_eq!(s.line.motion, "auto");
        assert_eq!(s.portal.intensity, 1.0);
        assert_eq!(s.portal.motion_intensity, 0.0);
        assert_eq!(s.portal.density, 1.6);
        assert_eq!(s.portal.accent_sensitivity, 0.0);
        assert_eq!(s.portal.camera_zoom, 1.0);
        assert_eq!(s.portal.motion_mode, "auto");
    }

    #[test]
    fn round_trip() {
        let mut s = Settings::default();
        s.ambient.enabled = true;
        s.lyrics.offset_ms = 250.0;
        s.lyrics.mode = "narrative".into();
        s.ambient.art_influence = 0.2;
        s.line.color_mode = "custom".into();
        s.line.custom_color = "#ff8800".into();
        s.line.segments = 3;
        s.line.direction = "ccw".into();
        s.line.corner_style = "square".into();
        s.line.motion = "gentle".into();
        s.portal.enabled = false;
        s.portal.motion_mode = "gentle".into();
        s.portal.lyric_effects = false;
        s.portal.density = 0.7;
        s.lrc_associations.insert("a|b".into(), "C:/x.lrc".into());
        let text = serde_json::to_string(&s).unwrap();
        let back = parse(&text);
        assert!(back.ambient.enabled);
        assert_eq!(back.lyrics.offset_ms, 250.0);
        assert_eq!(back.lyrics.mode, "narrative");
        assert_eq!(back.ambient.art_influence, 0.2);
        assert!(!back.line.enabled);
        assert_eq!(back.line.color_mode, "custom");
        assert_eq!(back.line.custom_color, "#ff8800");
        assert_eq!(back.line.segments, 3);
        assert_eq!(back.line.direction, "ccw");
        assert_eq!(back.line.corner_style, "square");
        assert_eq!(back.line.motion, "gentle");
        assert!(!back.portal.enabled);
        assert_eq!(back.portal.motion_mode, "gentle");
        assert!(!back.portal.lyric_effects);
        assert_eq!(back.portal.density, 0.7);
        assert_eq!(back.lrc_associations.get("a|b").unwrap(), "C:/x.lrc");
    }

    #[test]
    fn only_one_edge_visual_is_enabled() {
        let mut s = Settings::default();
        s.ambient.enabled = true;
        s.line.enabled = true;
        s.sanitize();
        assert!(s.ambient.enabled);
        assert!(!s.line.enabled);

        s.ambient.enabled = false;
        s.line.enabled = true;
        s.sanitize();
        assert!(!s.ambient.enabled);
        assert!(s.line.enabled);
    }
}
