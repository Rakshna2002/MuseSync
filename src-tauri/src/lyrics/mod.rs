use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const USER_AGENT: &str = "MuseSync/0.1.0 (Windows desktop app; local music companion)";

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResponse {
    /// "lrclib", "cache", or "none".
    pub source: String,
    pub synced: Option<String>,
    pub plain: Option<String>,
    pub instrumental: bool,
    pub message: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct LrclibItem {
    track_name: Option<String>,
    artist_name: Option<String>,
    album_name: Option<String>,
    duration: Option<f64>,
    instrumental: Option<bool>,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn fnv1a(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

fn cache_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_cache_dir().ok().map(|d| d.join("lyrics"))
}

fn cache_file(app: &AppHandle, key: &str) -> Option<PathBuf> {
    cache_dir(app).map(|d| d.join(format!("{:016x}.json", fnv1a(key))))
}

fn http_get_json(url: &str) -> Result<serde_json::Value, String> {
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .build()
        .new_agent();
    let mut resp = agent
        .get(url)
        .header("User-Agent", USER_AGENT)
        .header("Accept", "application/json")
        .call()
        .map_err(|e| e.to_string())?;
    resp.body_mut().read_json::<serde_json::Value>().map_err(|e| e.to_string())
}

fn score(item: &LrclibItem, title: &str, artist: &str, album: &str, duration_ms: Option<i64>) -> i32 {
    let mut s = 0;
    let norm = |v: &str| v.trim().to_lowercase();
    let title_m = item.track_name.as_deref().map(|t| norm(t) == norm(title)).unwrap_or(false);
    let artist_m = item.artist_name.as_deref().map(|a| norm(a) == norm(artist)).unwrap_or(false);
    let contains_artist = item
        .artist_name
        .as_deref()
        .map(|a| norm(a).contains(&norm(artist)) || norm(artist).contains(&norm(a)))
        .unwrap_or(false);
    if title_m {
        s += 40;
    }
    if artist_m {
        s += 30;
    } else if contains_artist {
        s += 15;
    }
    if let (Some(a), Some(b)) = (item.album_name.as_deref(), Some(album).filter(|a| !a.is_empty())) {
        if norm(a) == norm(b) {
            s += 10;
        }
    }
    if item.synced_lyrics.as_deref().map(|t| !t.trim().is_empty()).unwrap_or(false) {
        s += 25;
    } else if item.plain_lyrics.as_deref().map(|t| !t.trim().is_empty()).unwrap_or(false) {
        s += 5;
    }
    if let (Some(target), Some(d)) = (duration_ms, item.duration) {
        let diff = (d - target as f64 / 1000.0).abs();
        if diff <= 2.0 {
            s += 30;
        } else if diff <= 5.0 {
            s += 10;
        } else if diff > 15.0 {
            s -= 15;
        }
    }
    if item.instrumental.unwrap_or(false) {
        s += 5;
    }
    s
}

fn best_item(items: &[LrclibItem], title: &str, artist: &str, album: &str, duration_ms: Option<i64>) -> Option<LrclibItem> {
    let mut best: Option<(&LrclibItem, i32)> = None;
    for it in items {
        let has_text = it
            .synced_lyrics
            .as_deref()
            .map(|t| !t.trim().is_empty())
            .unwrap_or(false)
            || it
                .plain_lyrics
                .as_deref()
                .map(|t| !t.trim().is_empty())
                .unwrap_or(false)
            || it.instrumental.unwrap_or(false);
        if !has_text {
            continue;
        }
        let sc = score(it, title, artist, album, duration_ms);
        if best.map(|(_, b)| sc > b).unwrap_or(true) {
            best = Some((it, sc));
        }
    }
    best.map(|(i, _)| i.clone()).filter(|i| {
        // Require at least a plausible match when there is lyric text.
        let t = i.track_name.as_deref().unwrap_or("").to_lowercase();
        let title_l = title.to_lowercase();
        let a = i.artist_name.as_deref().unwrap_or("").to_lowercase();
        let artist_l = artist.to_lowercase();
        title_l.contains(&t)
            || t.contains(&title_l)
            || artist_l.contains(&a)
            || a.contains(&artist_l)
            || a.is_empty()
            || artist.is_empty()
            || title.is_empty()
    })
}

fn item_to_response(item: &LrclibItem, source: &str) -> LyricsResponse {
    let synced = item
        .synced_lyrics
        .clone()
        .filter(|s| !s.trim().is_empty());
    let plain = item.plain_lyrics.clone().filter(|s| !s.trim().is_empty());
    let instrumental = item.instrumental.unwrap_or(false);
    let message = if instrumental {
        "Instrumental track".into()
    } else if synced.is_some() || plain.is_some() {
        format!("Lyrics from {source}")
    } else {
        "No lyrics available".into()
    };
    LyricsResponse {
        source: source.into(),
        synced,
        plain,
        instrumental,
        message,
    }
}

pub fn lookup(
    app: &AppHandle,
    title: &str,
    artist: &str,
    album: &str,
    duration_ms: Option<i64>,
    cache_enabled: bool,
) -> LyricsResponse {
    let title = title.trim();
    let artist = artist.trim();
    if title.is_empty() {
        return LyricsResponse {
            source: "none".into(),
            message: "No track information yet".into(),
            ..Default::default()
        };
    }
    let key = format!(
        "{}\n{}\n{}\n{}",
        artist.to_lowercase(),
        title.to_lowercase(),
        album.to_lowercase(),
        duration_ms.map(|d| (d / 1000).to_string()).unwrap_or_default()
    );

    if cache_enabled {
        if let Some(path) = cache_file(app, &key) {
            if let Ok(text) = fs::read_to_string(&path) {
                if let Ok(mut cached) = serde_json::from_str::<LyricsResponse>(&text) {
                    if cached.synced.is_some() || cached.plain.is_some() || cached.instrumental {
                        cached.source = "cache".into();
                        cached.message = "Lyrics from local cache".into();
                        return cached;
                    }
                }
            }
        }
    }

    // Search first (forgiving), then fall back to the exact /get endpoint.
    let mut url = format!(
        "https://lrclib.net/api/search?track_name={}&artist_name={}",
        urlencode(title),
        urlencode(artist)
    );
    if !album.trim().is_empty() {
        url.push_str(&format!("&album_name={}", urlencode(album.trim())));
    }
    let mut items: Vec<LrclibItem> = Vec::new();
    let mut last_err = String::new();
    match http_get_json(&url) {
        Ok(v) => {
            if let Some(arr) = v.as_array() {
                for it in arr {
                    if let Ok(parsed) = serde_json::from_value::<LrclibItem>(it.clone()) {
                        items.push(parsed);
                    }
                }
            }
        }
        Err(e) => last_err = e,
    }
    if let Some(best) = best_item(&items, title, artist, album, duration_ms) {
        let resp = item_to_response(&best, "lrclib");
        if resp.synced.is_some() || resp.plain.is_some() || resp.instrumental {
            if cache_enabled {
                if let Some(path) = cache_file(app, &key) {
                    if let Some(dir) = path.parent() {
                        let _ = fs::create_dir_all(dir);
                    }
                    if let Ok(text) = serde_json::to_string(&resp) {
                        let _ = fs::write(&path, text);
                    }
                }
            }
            return resp;
        }
    }

    if let Some(dur) = duration_ms.filter(|d| *d > 0) {
        let secs = (dur as f64 / 1000.0).round() as i64;
        let get_url = format!(
            "https://lrclib.net/api/get?track_name={}&artist_name={}&duration={}",
            urlencode(title),
            urlencode(artist),
            secs
        );
        match http_get_json(&get_url) {
            Ok(v) => {
                if let Ok(item) = serde_json::from_value::<LrclibItem>(v) {
                    let resp = item_to_response(&item, "lrclib");
                    if resp.synced.is_some() || resp.plain.is_some() || resp.instrumental {
                        return resp;
                    }
                }
            }
            Err(e) => last_err = e,
        }
    }

    LyricsResponse {
        source: "none".into(),
        message: if last_err.is_empty() {
            "No lyrics found for this track".into()
        } else {
            format!("Lyrics unavailable ({last_err})")
        },
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(title: &str, artist: &str, dur: f64, synced: Option<&str>) -> LrclibItem {
        LrclibItem {
            track_name: Some(title.into()),
            artist_name: Some(artist.into()),
            album_name: None,
            duration: Some(dur),
            instrumental: Some(false),
            plain_lyrics: None,
            synced_lyrics: synced.map(|s| s.into()),
        }
    }

    #[test]
    fn picks_exact_synced_match() {
        let items = vec![
            item("Song (Remix)", "Other", 200.0, Some("[00:01.00]x")),
            item("Song", "Artist", 180.0, Some("[00:01.00]hello")),
            item("Song", "Artist", 120.0, None),
        ];
        let best = best_item(&items, "Song", "Artist", "", Some(181_000)).unwrap();
        assert_eq!(best.duration, Some(180.0));
        assert!(best.synced_lyrics.is_some());
    }

    #[test]
    fn skips_items_without_text() {
        let items = vec![item("Song", "Artist", 180.0, None)];
        assert!(best_item(&items, "Song", "Artist", "", None).is_none());
    }

    #[test]
    fn urlencode_escapes() {
        assert_eq!(urlencode("a b&c"), "a%20b%26c");
    }
}
