# MuseSync Architecture

MuseSync is a local-first Windows desktop app built with Tauri 2 (Rust backend) and React + TypeScript (UI).
One Rust process owns audio capture, audio analysis, media-session metadata, artwork palette extraction, lyrics lookup, settings and the overlay windows.
The UI runs in five WebView2 windows that share the same React bundle:

| Window label | URL hash            | Purpose                                             |
| ------------ | ------------------- | --------------------------------------------------- |
| `main`       | (none)              | Control panel: Home, Ambient, Line, Lyrics, Portal, Settings |
| `ambient`    | `#/overlay/ambient` | Transparent, click-through lighting overlay         |
| `line`       | `#/overlay/line`    | Transparent, click-through liquid Line overlay; also hosts Black Stage and Colour Stage fullscreen |
| `lyrics`     | `#/overlay/lyrics`  | Transparent, click-through lyrics / scene overlay   |
| `portal`     | `#/portal`          | Separate full-screen monochrome Portal window       |

## Engines and shared timeline

Three independent desktop visual engines share the playback clock and musical event stream. Portal is a fourth, separate full-screen mode:

- **Light Engine** (`ambient/`) – reads audio features, artwork colours, bar events and section events. It never reads lyric state.
- **Line** (`line/`) – owns one liquid-ribbon renderer used by the desktop overlay and both fullscreen stages. It reads the album accent or stage cover swatches, audio features and beat events. It never reads lyric state or ambient settings. Ambient and Line never run as desktop edge visuals at the same time: AppState, Rust sanitize and the tray toggles enforce that one edge visual rule.
- **Lyric Engine** (`lyrics/`) – reads lyric timing, lyric text analysis, the playback clock, audio levels and section state. It never reads ambient or line settings.
- **Portal** (`portal/`) – owns its separate full-screen window, renderer, camera and settings. It reads audio features, beat/section events, the playback clock and lyric mood/dialogue cues, but never displays lyric text. While Portal is open, Rust hides the three overlay windows; their settings are untouched and are re-applied on exit.

Each window owns its own event bus and music director. There is no cross-window render dependency: toggling one engine cannot reset or restart another. The Windows tray menu can toggle the ambient light, the line and the lyrics without opening the main window.

| Event       | Produced by                       | Main consumers                                              |
| ----------- | --------------------------------- | ----------------------------------------------------------- |
| `beat`      | `shared/musicDirector.ts`         | Light Engine envelopes; Line beat pulses and short split strand; Portal beat envelope |
| `bar`       | `shared/musicDirector.ts`         | Adaptive light sweep                                        |
| `section`   | `shared/musicDirector.ts`         | Light balance; narrative scenes; Portal formation targets and burst arbitration |
| `lyricLine` | `lyrics/components/LyricsView.tsx`| Lyrics window; shared bus for scene modules                 |

`musicDirector.ts` estimates tempo from beat intervals, counts 4-beat bars, and tracks a slow energy curve to label sustained passages as `calm`, `groove` or `peak` with hysteresis (no rapid flapping). Pausing freezes the director and drops beats that arrived while paused, so resuming never fires a backlog.

## Data flow

```text
Windows audio engine
   │  WASAPI loopback (default render device, shared mode, event driven)
   ▼
audio/capture.rs  ──20 ms mono chunks──▶  audio/mod.rs (analysis thread, ~30 fps)
                                               │  rustfft → 6 bands, RMS, peak, beat, centroid
                                               ▼
                                        Tauri event "audio-frame"
                                               │
            ┌──────────────────────────────────┴───────────────────────────────┐
            ▼                                                                  ▼
  shared/audioBus.ts (mutable, no React renders)                    main window meters
            │
            ├──▶ shared/musicDirector.ts ──▶ shared/eventBus.ts
            │        (beat / bar / section)          │
            │                                         ├──▶ ambient overlay (AmbientRenderer, Canvas 2D, rAF)
            │                                         ├──▶ line overlay (MinimalLineRenderer, Canvas 2D, rAF)
            │                                         ├──▶ lyric overlay (NarrativeRenderer + LyricsView)
            │                                         └──▶ portal window (PortalRenderer, Canvas 2D projection, rAF)
            │
            └──▶ ambient / line overlays and Portal read audio features directly

Windows GSMTC (Global System Media Transport Controls)
   ▼
media/mod.rs (poll 500 ms, emit only on change)
   ├─ event "music-session"  (title, artist, album, isPlaying, duration, artwork path)
   ├─ event "playback-tick"  (position, duration, isPlaying, 2 Hz)
   └─ event "artwork-updated" (palette, Line accent, two stage swatches + data URL)
                                   │
                                   ▼
                     lyrics/useLyrics.ts (React hook, both windows)
                       ├─ local LRC link in settings → read_lrc_file
                       └─ lookup_lyrics command → lyrics/mod.rs → LRCLIB + cache
                                   │
                                   ▼
               lyrics/parser/lrc.ts → syncEngine.ts
                                   │
                                   ├─▶ semantics.ts (mood, motif, speakers; memoised per lyric set)
                                   └─▶ LyricsView.tsx (rAF DOM updates) + NarrativeRenderer.ts (Canvas 2D)

shared/playback.ts (playback clock) ──▶ LyricsView (line/word sync) + Portal lyric cue / progress + Home progress
```

## Engine lifecycles

- **Initialize**: each overlay loads settings and palette, starts its canvas, and subscribes to bus events. The Light Engine, Line and Lyric Engine start faded out and ease in if enabled. Portal is a hidden full-screen window until entered; its renderer is built on first mount and resets per track.
- **Update**: each engine reads its refs and the shared buses inside its own `requestAnimationFrame` loop. React re-renders only on active-line changes or settings changes. Portal draws a deterministic seed from the track key so the same track gives the same field.
- **Pause**: the Light Engine freezes its audio smoothing, phase and envelopes while still allowing the fade envelope to finish. The Line drops pending beats, lets pulse/split/energy settle, stops head travel and keeps only a very slow drift, waves and the fade envelope. The Lyric Engine freezes line, word and scene state. Portal freezes its scene clock and drops pending beats/sections. `musicDirector` ignores beats while paused.
- **Toggle off / on**: engine state is never reset on a toggle. A disabled engine eases its output to zero; a re-enabled engine eases back in and recomputes the current lyric line from the playback clock, so it resumes mid-song. A faded-out engine clears its canvas and draws nothing.
- **Seek**: the active lyric line, word state and narrative scene are pure functions of the current clock time. Portal detects a large position jump and resets its scene for the new point in the track. The line is continuous and does not depend on song position, so a seek does not make it jump.
- **Teardown**: rAF loops, resize listeners and renderer event subscriptions are removed on unmount. When Portal closes, Rust returns the portal window from fullscreen and re-applies the ambient, line and lyrics overlays from the saved settings. When a Line stage exits, Rust sends a null stage event to the line window, leaves fullscreen, re-applies the desktop overlays from unchanged settings and restores the main window only if it was visible before entry. The stage's **×** close button calls `quit_app`; the OS close action on the stage window (for example Alt+F4) is handled by the same quit path and exits the app completely.
- **Stages**: Black Stage and Colour Stage reuse the same line window and renderer, so the head position, velocity, pulse and span continue through entry and exit. The React stage layer draws the cached cover-derived background behind the Line canvas and the card, tracker, metadata and Exit button above it. `line.motion` (Auto/Full/Gentle) is the reduced-motion policy for both desktop Line and stages.

## Rust modules (`src-tauri/src`)

| Module | Responsibility |
| ------ | -------------- |
| `audio/capture.rs` | WASAPI loopback capture of the default output device. Handles float32/int16/int24/int32 mix formats, downmixes to mono, re-attaches when the default device changes, retries every 2 s on errors. |
| `audio/analysis.rs` | Hann window, 4096-point FFT (`rustfft`), six frequency bands with adaptive normalisation, RMS, level (dB mapped), peak, spectral centroid, bass-based beat detection, activity hysteresis. |
| `audio/mod.rs` | Analysis thread: receives chunks, emits `audio-frame` at ~30 fps (10 fps when silent). Keeps the loopback off the UI thread. |
| `media/mod.rs` | GSMTC session manager: picks the playing session, reads title/artist/album/status/timeline/artwork, emits typed events, updates the shared `MusicSession`. |
| `visual/color.rs` | Album-art palette extraction: hue buckets weighted by saturation/value pick a dominant hue and a second hue at least 40° away; falls back to violet/teal/pink. Also extracts the Line accent with deterministic k-means (k = 4) on non-extreme pixels, returning a luminous neutral from opaque monochrome art and default violet only for transparent/unusable art. `stage_palette_from_image` returns two swatches for Colour Stage (dominant cover hue + a distinct or analogous second cover hue, neutral pair for monochrome art, empty for unusable art). |
| `lyrics/mod.rs` | LRCLIB search (`/api/search`), exact fallback (`/api/get`), scoring by title/artist/album/duration/synced presence, file cache in the app cache dir. |
| `settings/mod.rs` | Versioned JSON settings (version 5) with defaults, clamping, corruption recovery (bad file renamed to `settings.corrupt.json`). Includes Line `reach` and legacy segment fields, edge visual exclusivity (ambient wins if an old file enabled both), Portal controls, lyric presentation mode, art influence and high-contrast fields. |
| `windows/mod.rs` | Monitor enumeration, overlay placement/size on the chosen display, click-through and always-on-top control, tray icon and menu. Overlay windows stay alive so each engine can fade independently; disabled engines always ignore mouse input. Handles Portal entry/exit. Also owns Line stage lifecycle (`StageSession` with kind and prior main-window visibility): enters fullscreen on the line window on the main window's monitor at interactive pointer state, hides the main window and other overlays without changing settings, emits `line-stage`, and restores overlays/main visibility on exit. Re-asserts topmost window order on entry and at a low rate while the stage is active so the Windows taskbar cannot cover the bottom ribbon edge. Tray toggles enforce edge exclusivity. |
| `commands/mod.rs` | Typed Tauri commands used by the UI (`get_settings`, `save_settings`, `lookup_lyrics`, `pick_lrc_file`, `read_lrc_file`, `list_displays`, `enter_portal`, `exit_portal`, `enter_stage`, `exit_stage`, `get_line_stage`, …). |
| `lib.rs` | App setup, shared `AppState` (settings, session, audio status, stage session), single-instance plugin and `request_quit` (shared full-exit helper with a 2 s watchdog). Closing the main window or an active Line stage window quits the whole app; the Portal window close only leaves Portal; overlay windows ignore close requests. |

## Frontend modules (`src`)

| Path | Responsibility |
| ---- | -------------- |
| `shared/audioBus.ts` | Mutable audio state fed by `audio-frame` events. Read by rAF loops, so audio frames never trigger React renders. |
| `shared/eventBus.ts` | Typed, lightweight musical event bus (`beat`, `bar`, `section`, `lyricLine`) and section types. |
| `shared/musicDirector.ts` | Tempo estimator, section tracker and once-per-window rAF director. Emits beat/bar/section events; supports pause, track-change reset and live state readouts. |
| `shared/playback.ts` | Playback clock: media position + local extrapolation, internal-clock fallback. |
| `shared/color.ts` | Colour helpers: hex/RGB/HSL conversion, palette sampling, HSL palette blending (art influence), contrast helpers. |
| `ambient/renderer/ambientRenderer.ts` | Canvas renderer for four themes: Adaptive, Aurora, Spectrum, Pulse. Smooth feature envelopes, beat/bar/section subscription, treble sparkles, deterministic particles, engine fade envelope. |
| `ambient/renderer/audioPalette.ts` | Audio-derived colour palette used when art influence is low or artwork is missing. |
| `ambient/components/AmbientOverlay.tsx` | Overlay loop: updates the renderer even while disabled for fades, computes the artwork/audio palette mix, keeps drawing skipped when faded out. |
| `line/color.ts` | Hex validation, WCAG contrast correction (4.5:1 on the dark overlay), auto/custom palette resolution and complementary glow colour. |
| `line/renderer/minimalLineRenderer.ts` | Liquid Line Canvas 2D engine: rounded perimeter with 144 samples, smooth quadratic outer/inner paths, taper envelope, travelling waves and local crest, layered halo/body/highlight, clamped 53.5–79% span, signed smoothed velocity, ~0.38 s pulse and ~0.48 s split strand, ~0.9 s impact brake to 35% pace without reversal, eased colour, reduced-motion and pause handling. |
| `line/stage.ts` | Stage colour and layout helpers: cover accent selection even when desktop Line is custom, honest fallback swatches from the configured colour, deep white-text-safe stage palette, cached Colour Stage CSS keyed by stage size and swatches, 55%/600 px/39% artwork sizing and metadata clearance. |
| `line/components/LineOverlay.tsx`, `LinePreview.tsx` | Overlay loop and in-app preview sharing the renderer and settings. LineOverlay also listens for `line-stage`/`get_line_stage`, hosts StageBackdrop and StageScene above the shared canvas, and keeps desktop click-through. |
| `line/components/StageScene.tsx` | Stage backdrop, layered album-art card or AuraSync placeholder, rAF playback tracker with real/placeholder times, lower-left title/artist with ellipsis, Exit stage button, separate × close button that quits the app, and Esc / plain Ctrl / Ctrl+G exit handling. |
| `line/components/StageConfirmDialog.tsx` | Accessible stage confirmation dialog naming the chosen stage, Cancel focused by default, focus trap and Escape to cancel; calls `enter_stage` (direct preview hash route in the browser). |
| `portal/signals.ts` | Deterministic track seed, spectral flux, onset tracker, burst/accent policy, camera pose, 3D-to-screen projection and seek-jump detection. |
| `portal/semantics.ts` | Maps existing lyric scene plans to Portal cues (dialogue split, speaker, mood, valence, motif) without displaying text. |
| `portal/renderer/portalRenderer.ts` | Monochrome Portal Canvas 2D engine: far backdrop stars, 1,500 depth-projected stars, dust, constellation lines, orbit rings, spiral/cluster formations, bursts, sparks, camera drift, adaptive quality and reduced-motion handling. |
| `portal/components/PortalView.tsx`, `PortalSongPanel.tsx`, `PortalConfirmDialog.tsx` | Full-screen Portal view and loop, accessible top-centre song panel with animated progress line, and entry confirmation dialog. |
| `lyrics/parser/lrc.ts` | LRC + Enhanced LRC parser: multiple time tags, `<mm:ss.xx>` word tags, `[offset:]`, UTF-8/BOM, unicode, unsynced detection. |
| `lyrics/synchronisation/syncEngine.ts` | Pure sync functions: active line lookup (binary search), line progress, word state, karaoke fraction. No fabricated word timings. |
| `lyrics/narrative/semantics.ts` | Deterministic local lyric analysis: sentiment/valence, motif lexicon, explicit and quoted speaker detection, dialogue flag, one-line motif carry-over. Whole-song pass. |
| `lyrics/narrative/narrativeRenderer.ts` | Procedural Canvas 2D scene stage: sentiment/art palette, backdrop, dust, dialogue speakers, eleven motif drawings, scene crossfades, beat and section response. |
| `lyrics/components/LyricsView.tsx` | Shared renderer for overlay and in-app preview. One rAF loop updates word classes, engine fade, narrative canvas and emits `lyricLine`; React re-renders only on active-line changes. |
| `state/AppState.tsx` | React context: settings, session, palette, Line accent, stage swatches, artwork, displays, audio status; debounced save; enforces edge visual exclusivity in `patchAmbient`/`patchLine`/`setEdgeVisual`; syncs paused state into the music director. |
| `hooks/useMusicDirector.ts` | Low-rate readout of tempo, bar and section for control panels. |
| `pages/*` | Home (6 valid Stage combinations + live analysis), Ambient, Line (edge visual, stages, colour, audio/motion, shape, light, overlay), Lyrics (preview + presentation), Portal, Settings. |

## Design decisions

See `docs/decisions.md`.
