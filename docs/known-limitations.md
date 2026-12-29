# Known Limitations and Investigation Notes

## Investigation of reference products (Part 2)

REA was not installed on this machine (`rea` was not found; no REA MCP server or desktop inspection bridge was configured). The investigation used public product pages only and took about 5 minutes. No proprietary code, assets or internals were inspected.

### Lumn (trylumn.xyz) – findings

| Finding | Class | Evidence |
| --- | --- | --- |
| Edge rim lighting in album-cover colours, or a manually picked palette | Confirmed observation | Public site: "The light around the edge takes the cover's colours, or any color you pick"; settings list shows "Gradient 2 Colors", "Override album color", "Primary 60% / Secondary 40%" |
| Animation can follow the beat or hold still | Confirmed observation | "React to every beat, or hold one steady idle glow" |
| Controls for thickness, glow, display, notch compatibility | Confirmed observation | Settings list on the public site |
| On Windows it lights up while music plays in any app shown in Windows media controls | Confirmed observation | Microsoft Store description: "lights up while music plays in an app that shows in Windows' media controls, like Spotify, Apple Music or Media Player" |
| System audio is analysed on-device to detect the beat | Confirmed observation | Terms of Service: "uses your computer's system audio solely to detect the beat" |
| Rendering uses gradients behind the content with heavy blur; colour extraction from cover art; beat detection from low-band energy | Reasonable technical hypothesis | Public claims plus common rendering practice; not observable from outside |
| Exact smoothing constants, per-display setup, GPU technique | Unknown | Not observable without inspecting the binary |

### Verci (verci.xyz) – findings

| Finding | Class | Evidence |
| --- | --- | --- |
| Windows version floats lyrics over the desktop in a see-through layer that never takes a click | Confirmed observation | Public site and blog: "see-through layer that never takes a click" |
| Runs from the system tray on Windows; shows on chosen displays | Confirmed observation | Public site: "Lives in the system tray"; blog: "choose which screens show lyrics" |
| Word-by-word highlighting when the song has word timing, line-level otherwise | Confirmed observation | Blog: "lights each word at its moment whenever the song has that timing" |
| Font, size and colour are configurable; colours can come from the album cover | Confirmed observation | Public site: "change the font, size and colours, or let the album cover choose" |
| Timing can be shifted in 0.1 s steps | Confirmed observation | Blog: "shift it in steps of a tenth of a second" |
| Style set (Kinetic type, Motion scenes, Native Design, etc.) | Confirmed observation | Public site style list (10 styles on Windows, 13–19 on Mac) |
| Lyrics come from an online timed-lyrics source using word timestamps (LRC-style) | Reasonable technical hypothesis | Public description of word timing availability (~9 in 10 tracks) |
| Exact provider, style rendering code, window flags | Unknown | Not observable without inspecting the binary |

### MuseSync's independent implementation

MuseSync implements all of the above as original code: canvas edge lighting from album-art palette extraction, an audio-derived palette and WASAPI loopback analysis; and a DOM/CSS lyrics overlay with a pure sync engine, LRC parser, LRCLIB lookup and three typography styles (Kinetic / Minimal / Karaoke). The refinement pass adds a continuous Adaptive light theme, live beat/bar/section cues on a shared event bus, engine fade/resume, Readable/Blend/Narrative lyric presentation, local lyric mood/motif/speaker analysis, procedural narrative scenes, album-art influence for both engines and a high-contrast text option. An earlier pass added the independent Minimalistic Line overlay and the separate full-screen monochrome Portal visualizer. The current pass rebuilds Line as one connected liquid ribbon and adds the fullscreen Black Stage and Colour Stage presentations, with settings version 5.

## Known limitations

1. **No fullscreen-app detection.** Overlays do not hide themselves automatically for exclusive-fullscreen games or video. Use the tray menu or the Stage presets to switch them off.
2. **One display per engine.** Each engine can target a different monitor, but the same engine cannot run on several monitors at once.
3. **Lyrics timing offset is global, not per track.** It is saved in settings. Local LRC file links are per track.
4. **No forced alignment or DTW.** MuseSync does not align a plain transcript to audio. Word highlighting needs word timestamps (`<mm:ss.xx>` in Enhanced LRC). LRCLIB "synced" lyrics are usually line-level, so those use line-by-line modes; Karaoke style falls back to a smooth line sweep. MuseSync never invents word timings.
5. **Online lookup needs a Windows media session** that exposes title/artist (Spotify, browsers, Windows Media Player usually do). Without it, MuseSync still visualises audio and can use local LRC files linked while metadata was available.
6. **Media-session position is polled** every 500 ms and extrapolated. Some players report position only coarsely; the manual offset and internal-clock fallback cover most drift.
7. **Tempo, bar and section cues are live heuristics.** BPM is estimated from beat intervals and folded into 70–180; bars assume 4/4; sections need a sustained energy shift before they switch (`calm` / `groove` / `peak`). The system does not pre-analyse the whole song, so quiet bridges, false beats or long gradual builds can be labelled differently from a human chart. In particular, section labels are not literal "verse" or "chorus" detection.
8. **Narrative understanding is local and lexicon based, not machine learning.** Mood comes from a fixed word list with simple negation handling, and motifs come from a fixed keyword list (love, storm, haunted, battle, rain, night, fire, ocean, city, flight, celebration). Irony, slang, languages other than English keywords and unusual metaphors fall back to neutral/abstract scenes instead of inventing unrelated imagery.
9. **Conversation detection needs explicit cues.** Two speakers are recognised from `Name:` / `[Name]` / `(Name)` labels or quoted lines. MuseSync does not perform audio source separation or voice diarisation, so unlabelled conversational lyrics are shown as ordinary lines.
10. **Scenes are procedural drawings, not generated pictures.** Each motif is drawn by code and responds to beat, level and section. There is no image-generation model, no external image search and no character animation beyond the two speaker figures and background motifs.
11. **Album art influences palette, not extracted textures or geometry.** The cover palette (blended by the Art influence slider) drives colours and some density; MuseSync does not classify the cover's shapes or reproduce its composition.
12. **Overlay windows stay alive while switched off.** They are transparent and click-through, but they are not destroyed. Do not expect them to disappear from the window hierarchy.
13. **Exclusive-mode audio apps** can bypass WASAPI loopback in shared mode and may not be captured. No microphone fallback is used by design.
14. **Launch at Windows login** is not implemented. "Start minimised" (to tray) is available.
15. **Code signing.** The installer and exe are not signed, so Windows SmartScreen can show a warning on first run.
16. **Portable zip needs WebView2.** The portable folder does not embed the WebView2 runtime; Windows 11 already has it. The NSIS installer embeds the WebView2 bootstrapper.
17. **Pause freezes visuals.** The Pause visualisation setting holds the light phase, smoothing, lyric line and scene still. Playback and audio analysis continue.
18. **No automated GUI end-to-end tests.** Unit tests cover the parser, sync engine, analysis, palette, settings, lyrics matching, event bus, tempo/section trackers, lyric semantics, liquid Line geometry/motion/colour/contrast, stage colour/layout helpers and Portal signals/policy/semantics. Rendering was checked with a development preview harness and synthetic audio; the full desktop install flow with real system audio and the native fullscreen stages are manual checks.
19. **Line colour extraction is heuristic.** It uses deterministic k-means in RGB on a small downsample, not a perceptual colour space. Opaque monochrome covers produce a luminous neutral from their brightness; transparent or unusable art falls back to the configured Line colour (brand violet in Auto mode). The overlay contrast target is measured against the dark reference, not the actual wallpaper, so a bright desktop background can still reduce visibility. Colour Stage deepens cover swatches for white-text contrast, but final aesthetic judgement needs real covers on a real display.
20. **Line dynamics are audio-based, not lyric-based.** Beats come from the shared beat detector; impacts are a bass/loudness rise above a slow baseline with a 520 ms cooldown, not a full musical structure model. The ribbon does not separate vocals, identify instruments or read `lyricLine` events. A loud, sustained passage can cause one brake at its onset; repeated impacts require a fresh rise after the cooldown.
21. **Portal is Canvas 2D, not WebGL.** Its 3D scene is a custom perspective projection with painter-style drawing, not GPU shaders or Three.js. The main field has 1,500 stars at full density plus a 460-star far backdrop and 90 dust clouds; density scales with the slider and detail quality drops if frame times stay slow. There is no separate low-end no-canvas mode.
22. **Portal structure detection is live and heuristic.** Bursts are reserved for transitions into a sustained high-energy section with a 4.2 s cooldown; they do not identify literal verses, choruses or instrument solos. The camera follows a slow procedural drift, not a pre-analysed song map. Section bursts require enough energy reported by the live section tracker or smoothed audio.
23. **Portal semantic cues are limited to the local lyric analysis.** It reads explicit `Name:` labels, quoted speaker alternation and the same English keyword lexicon as the Narrative lyric mode. It does not show lyric text, perform speaker diarisation or use a language model. Without lyrics or semantic cues it still runs from audio alone.
24. **Portal has no in-window settings panel.** Its controls are on the main window's Portal page and are saved before entry; inside Portal only the song panel and Exit control are shown. Settings cannot be changed during the fullscreen visit without leaving it. The confirmation dialog lists what will happen.
25. **Portal uses one monitor.** The full-screen window is placed on the monitor that contains the main window (falling back to the primary monitor). It does not span multiple displays or follow the mouse across monitors.
26. **Fullscreen refusal and multi-monitor Portal behaviour are platform checks.** The frontend shows the Rust error if opening or fullscreening Portal fails, but this path has not been exercised on every Windows display setup.
27. **Native Line stages were live-tested on one machine and one display.** On 2026-12-29 the release build was run with Spotify playback: both stages fullscreened on the 1920×1080 primary display, showed real artwork and progress, returned with Esc, plain Ctrl, Ctrl+G and Exit stage while restoring overlays, and exited the process from the × button and Alt+F4. Multi-monitor placement, fullscreen refusal paths, other display scaling setups and other players remain manual checks.
28. **Stage artwork and playback data depend on the media session.** If the player exposes no title/artist, the stage shows System audio; if it exposes no artwork, the stage shows the AuraSync placeholder and uses the configured Line colour. Position and duration are shown only when the player supplies them; otherwise the tracker shows placeholder times and is never seekable.
29. **Fullscreen Line stage uses one monitor.** It opens on the monitor that contains the main window, falling back to the primary monitor, and does not span multiple displays. It is a desktop scene, not a Windows lock-screen replacement.
30. **Colour Stage caches by size and swatches.** The CSS gradient is cached with the stage kind, rounded viewport size and source swatches; the artwork uses a normal cached image element. Changing covers or resizing rebuilds the entry. The palette itself is heuristic and derived from a small cover thumbnail, so a complex cover may not contribute every visible colour.
31. **Line motion is frame-rate smoothed but not benchmarked.** The renderer uses 144 samples with quadratic fills and a shadow-blur halo; live GPU/CPU cost on low-end machines and sustained 60 fps were not measured.
