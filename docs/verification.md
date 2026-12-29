# Verification Record — 2026-12-29

## Main-window close fix (later pass, current release files)

The earlier pass made the stage × button and Alt+F4 exit the app, but closing the **main window** still hid it to the tray. The MuseSync process stayed alive in the background with no visible UI. In this pass, closing the main window (title-bar ×, Alt+F4 or any other close request on the main window) quits MuseSync completely. All full exits now call one Rust helper, `request_quit`: it sets `QUITTING`, calls `app.exit(0)` to stop the event loop, remove the tray icon and end the process, and starts a 2 s watchdog that force-exits the process if the event loop does not stop. **Hide window** in the tray menu and **Start minimised** are the only paths that keep MuseSync running in the background. Closing the Portal window still only leaves Portal and returns to the main window. The Settings page and README now describe this behaviour.

### Automated checks (later pass)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `npm run typecheck` | exit 0, no errors |
| Frontend unit tests | `npm test` | 7 files, 109 tests passed |
| Frontend production build | `npm run build` (run by Tauri before build) | exit 0, 72 modules; CSS `index-D9zO9tfy.css` (41.78 kB), JS `index-Div3omJG.js` (385.95 kB) |
| Rust unit tests | `cargo test --lib` (in `src-tauri`) | 26 tests passed |
| Release build + NSIS bundling | `npm run tauri build` | exit 0; `musesync.exe` rebuilt, installer 5.71 MiB |
| Release packaging | `node scripts/package.mjs` | exit 0; installer and portable zip refreshed in `release/` |

Final release artifacts (packaged 2026-12-29, later pass):

| File | Size | SHA-256 |
| --- | --- | --- |
| `release/MuseSync-Setup-x64.exe` | 5,988,052 bytes (5.71 MiB) | `009a5088008274df168f76e03b8ff8623d64827ddc9fec487c862301d5ae10dd` |
| `release/MuseSync-Portable-x64.zip` | 5,391,620 bytes (5.14 MiB) | `b9feb32157563b70a3276669df82ecf844053284228244c293d47641d3f04039` |

### Live native run (fixed release executable)

Environment: Windows 11, primary display 1920×1080 at 125% scaling, speakers `Speakers (Realtek(R) Audio)`, Spotify playing real tracks. Each test launched the newly built `src-tauri/target/release/musesync.exe`.

| Check | Observation |
| --- | --- |
| Reproduce the old bug | With the previous release (PID 28216), a close request on the visible `MuseSync` main window left the process running. The main window became hidden and only the three transparent `Tauri App` overlay windows stayed in the window list. |
| Main window close (fixed release) | Fresh launch (PID 8060). The visible `MuseSync` window received `WM_CLOSE`, the message Windows sends when the title-bar × is clicked. The log recorded `[app] quit requested`; within 2.5 s `Get-Process musesync` reported `COUNT=0` and every MuseSync window (main, overlays, tray helper) was gone. A second launch showed the same result: the log recorded `[app] quit requested` and the process exited. |
| Black Stage × (fixed release) | UI run on PID 18784: Home → Line page → **Enter Black Stage** → confirmation dialog → **Enter Black Stage**. The stage window was fullscreen at 0,0–1920×1080 and showed the real “Risk” / Gracie Abrams artwork, title and artist, the `0:49 / 3:11` tracker, **Exit stage** and the separate round **×**. Clicking the × through its “Close MuseSync and exit the app” button logged `[app] quit requested`; `Get-Process musesync` reported `COUNT=0` within 2 s and no MuseSync windows remained. Saved settings stayed unchanged (ambient off, Line off, lyrics on). |
| Quit watchdog | Not triggered in these tests: the log showed no watchdog line, so `app.exit(0)` ended the process directly. The watchdog is only a fallback. |

### Not checked in this pass

- The main-window close was sent as `WM_CLOSE` (the same close request as the title-bar ×), not with a physical mouse click. The stage × was clicked through its accessibility button by name.
- Tray **Exit MuseSync** and **Hide window** were not clicked in this pass. Exit calls the same `request_quit` helper as the tested paths; the Hide window code did not change.
- Colour Stage, Esc / plain Ctrl / Ctrl+G / Exit stage return paths, multi-monitor placement and the installer/uninstaller flow were not repeated; their code did not change. Earlier results are in the next section, whose artifacts are superseded by the files above.

## Native stage close + live verification (history, superseded artifacts)

This pass adds a separate **×** close button to both fullscreen stages that quits MuseSync completely. It also fixes two issues found during the native run: the Windows taskbar could sit above the borderless fullscreen stage, and the main window could load default toggles before Rust managed settings. The release executable was run with real Spotify playback on this machine.

### Automated checks (final build)

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `npm run typecheck` | exit 0, no errors |
| Frontend unit tests | `npm test` | 7 files, 109 tests passed |
| Frontend production build | `npm run build` | exit 0, 72 modules; CSS `index-D9zO9tfy.css` (41.78 kB), JS `index-Bp6WVAMC.js` (385.84 kB) |
| Rust unit tests | `cargo test --lib` (in `src-tauri`) | 26 tests passed |
| Release build + NSIS bundling | `npm run tauri build` | exit 0; `musesync.exe` rebuilt, installer 5.71 MiB |
| Release packaging | `node scripts/package.mjs` | exit 0; installer and portable zip refreshed in `release/` |

Final release artifacts (packaged 2026-12-29):

| File | Size | SHA-256 |
| --- | --- | --- |
| `release/MuseSync-Setup-x64.exe` | 5,984,320 bytes (5.71 MiB) | `6f5eb5b22372221225a33c828417c3c7b7a003b211bacc897aac46c606f9013b` |
| `release/MuseSync-Portable-x64.zip` | 5,379,801 bytes (5.13 MiB) | `b992c12b583232ed2ee37f2aae38c710ac168a4c11a012d00b26bf56ec1ee19f` |

### Live native run (release executable, real Spotify playback)

Environment: Windows 11, primary display 1920×1080 at 125% scaling, speakers `Speakers (Realtek(R) Audio)`. Spotify was playing real tracks. The log showed `GSMTC session manager ready`, `loopback capture started on 'Speakers (Realtek(R) Audio)' (48000 Hz, 2 ch, 32-bit)`, `activity: on`, and real track titles. The old MuseSync process was not running at the start of this pass; each launch used the newly built `src-tauri/target/release/musesync.exe`.

| Check | Observation |
| --- | --- |
| Real audio, metadata and artwork | Live log and Home showed audio active with a moving level and band bars, real titles/artists/albums, real cover images, and a changing palette and Line accent. Tracks seen included JAŸ-Z “Empire State Of Mind”, Olivia Rodrigo “Lover”/“u + me = <3”, Olivia Dean “Lady Lady” (monochrome cover), Taylor Swift “Lover”, Hozier “Too Sweet”, Gracie Abrams “Hit the Wall”, Vanessa Carlton “A Thousand Miles” and Olivia Dean “Man I Need (Live)”. |
| Confirmation dialog | Both Enter Black Stage and Enter Colour Stage opened a native dialog naming the stage, stating that the main window and other overlays hide, listing Esc / Ctrl / Ctrl+G / Exit stage to return, and explaining the separate × and window close behaviour. Cancel closed it without entering or changing the stage. (Focus on Cancel, Tab trap and Escape cancel were checked in the browser preview.) |
| Native fullscreen — Black Stage | The line window became the only visible MuseSync window at bounds 0,0–1920,1080; main, ambient and lyrics windows were hidden. After the topmost fix the taskbar stayed hidden and the bottom ribbon edge covered the full display. The stage showed true black outside the card, ribbon and controls, the real cover card with three offset layers, real progress (for example 1:47 / 3:35 and 0:28 / 3:57), lower-left title/artist with ellipsis for long names, and no equalizer row. |
| Native fullscreen — Colour Stage | Same fullscreen bounds and hidden overlays/taskbar. Background field changed with the real cover: magenta/violet for “Lover”, warm grey-brown for “Too Sweet”, olive/brown for “A Thousand Miles”, plum/rose for “Man I Need (Live)”, and a neutral grey field for the monochrome “Lady Lady” cover. White title/artist and tracker text stayed readable; long title “Man I Need (Live) – Spotify...” truncated with ellipsis. |
| Esc | Pressing Escape in Black Stage returned to the main window and restored the saved ambient overlay; the Line page still showed Edge visual Ambient and 5 MuseSync windows were on screen again. |
| Plain Ctrl | Pressing Control alone in Black Stage returned to the main window and restored the ambient overlay and saved ambient setting. |
| Ctrl+G | Pressing Ctrl+G in Colour Stage returned to the main window and restored the ambient overlay and saved ambient setting. |
| Exit stage button | Clicking Exit stage in Black Stage returned to the main window and restored the ambient overlay without changing settings. |
| Separate × close button | Both stages showed a round × button at the top right, separate from Exit stage. Clicking it closed the stage, all overlay/main windows and the tray icon: `Get-Process musesync` reported NOT RUNNING, the window list reported 0 MuseSync windows, and the desktop was restored. Settings stayed ambient=True, line=False, lyrics=False. |
| Window close ends the app | Pressing Alt+F4 on the active Colour Stage window took the same quit path: `Get-Process musesync` reported NOT RUNNING, 0 MuseSync windows remained, and the desktop was restored. |
| Taskbar coverage fix | Before the fix the taskbar was drawn above the bottom of the borderless fullscreen stage on some entries. `windows/mod.rs` now calls Win32 SetWindowPos(HWND_TOPMOST) on entry and every 500 ms while a stage is active; after the fix no taskbar was visible in either stage on repeated entries. |
| Startup settings fix | Before the fix the main window sometimes showed all engines off (defaults) while the saved ambient overlay was already active, because `get_settings` could run before Rust managed AppState. `api.getSettings` now retries briefly; after the fix a fresh launch showed Ambient only active and Lights on, matching the saved settings. |

### Not checked in this native pass

- Only the primary 1920×1080 display at 125% scaling was used. Multi-monitor placement, other scaling factors and fullscreen refusal paths were not tested.
- Windows reduced-motion toggling inside the stages, live frame rate and CPU/GPU cost were not measured.
- The LRC picker, online lyric lookup and installer/uninstaller flow were not repeated; their code did not change.
- The synthetic motion harness was not rerun after the final window and settings edits. The final renderer itself was not changed in this pass, and the Line ribbon was observed moving on the real stages and desktop preview.

## Previous AuraSync Line + stages pass (history)

This pass rebuilds Line as one connected, tapered liquid ribbon and adds the fullscreen Black Stage and Colour Stage presentations, with settings version 5. Ambient and Line are now mutually exclusive desktop edge visuals. The colour system adds a luminous neutral accent for opaque monochrome covers and two cover swatches for Colour Stage. This pass builds on the earlier Minimalistic Line + Portal pass recorded below.

### Automated checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `npm run typecheck` | exit 0, no errors |
| Frontend unit tests | `npm test` | 7 files, 109 tests passed |
| Frontend production build | `npm run build` | exit 0, 72 modules; CSS `index-BKFg8m2a.css` (41.09 kB), JS `index-BQSZc4kA.js` (385.02 kB) |
| Rust unit tests | `cargo test --lib` (in `src-tauri`) | 26 tests passed |
| Release build + NSIS bundling | `CARGO_TARGET_DIR=<temp> npm run tauri build` | exit 0; `musesync.exe` (15,268,864 bytes), installer 5.70 MiB |
| Release packaging | `MUSESYNC_TARGET_DIR=<temp> node scripts/package.mjs` | exit 0; installer and portable zip refreshed in `release/` |

The release build used a temporary Cargo target folder (`%TEMP%\musesync-aurasync-target`) because the previously built `src-tauri/target/release/musesync.exe` process is still running and Windows locks a running executable. The running instance and source tree were left untouched.

Final release artifacts (packaged 2026-12-26):

| File | Size | SHA-256 |
| --- | --- | --- |
| `release/MuseSync-Setup-x64.exe` | 5,975,427 bytes (5.70 MiB) | `c00a4f37fcf9a61a946635ba700368fb514e505e0bfa15b81b86a4d723bf64ed` |
| `release/MuseSync-Portable-x64.zip` | 5,370,175 bytes (5.12 MiB); archive contains `MuseSync-Portable/MuseSync.exe`, `README.txt`, `resources/version.txt` | `b42ee1b9269157fdc6b4ed1a941e4031e7602d5b4275d6235c3cc49fda88bf98` |

Unit test coverage added or changed in this pass:

- `tests/line/line.test.ts` (31 tests) — hex validation and 4.5:1 contrast brightening, auto/custom resolution, neutral monochrome accent, cover-derived stage swatches with white-text contrast at or above 4.5:1 and distinct fields for five cover families, fallback palette from the configured Line colour, stage accent priority over custom desktop colour, stage layout caps, span clamp, direction and wrap continuity, smooth velocity, beat pulse and split decay, strong-impact brake, reduced-motion policy, audio reactivity off and pause. Physics checks call the renderer's pure helpers/constants because Canvas and Path2D are unavailable in the Node test environment.
- `tests/engine/music.test.ts` and `tests/portal/portal.test.ts` — settings version updated to 5.
- Rust tests now cover the neutral accent, stage palette swatches, transparent/unusable artwork handling, `reach` defaults and clamping, settings version 5, ambient/Line exclusivity and stage/settings helpers.

### Development preview checks (browser, no audio device)

These checks used the Vite dev server at `http://127.0.0.1:1420/` in a browser preview at 1440×1000 CSS px (125% scaling). Synthetic audio, beat and impact values were injected in-page through the real `audioBus`/`musicEvents` modules with temporary harnesses that were removed afterwards; no harness code remains in the project. The preview browser pauses animation frames in background tabs, so motion was checked by stepping the real renderer synchronously rather than from screenshots alone.

| Observation | Result |
| --- | --- |
| Line page controls | Rendered with Edge visual Off / Ambient / Line, Colour mode Auto / Custom, Choose custom colour, Direction, Extra reach beyond two corners, Thickness, Glow, Speed, Intensity, Audio reactive, Audio sensitivity, Motion, Enter Black Stage and Enter Colour Stage. Legacy segment length, active segments and corner-style controls are absent. |
| Line preview and custom colour | The in-app preview canvas drew the tapered liquid body. Opening the colour picker and choosing a colour switched desktop Line to Custom. |
| Stage confirmation dialog | Clicking Enter Black Stage opened a labelled dialog naming that stage, explaining Esc / Ctrl / Ctrl+G / Exit stage to return and that closing the window exits the app. Cancel had initial focus. Escape cancelled, closed the dialog and changed nothing. |
| Colour Stage composition | Opening the Colour Stage preview route showed the cover-derived fallback gradient, the AuraSync placeholder card with three offset layers, the tracker with `--:--` placeholders, “System audio / Waiting for track details”, Exit stage at the top right and no equalizer row. At 1440×1000 the art measured 550×550, metadata width 370 at x=61, tracker width 462 at x=489. |
| Black Stage composition | The stage root had class `line-stage-black`, the backdrop computed to `rgb(0, 0, 0)`, and canvas centre/right pixels were transparent `rgba(0, 0, 0, 0)`, so the stage remained truly black outside the ribbon and controls. Composition and fallbacks matched Colour Stage. |
| Stage exit paths | Escape, Ctrl+G, a dispatched plain Control keydown and a real click on Exit stage each returned to the base app URL. The Exit button click first failed until pointer events were enabled for the stage layer; the retest passed. |
| Five-cover Colour Stage helper check | Five synthetic cover swatch pairs (Red, Gold, Teal, Blue, Grey) produced distinct Colour Stage background CSS; white text contrast helpers stayed at or above 4.5:1 and the grey cover produced a neutral grey field. |
| Liquid renderer harness | The real renderer was stepped with synthetic audio. Quiet span was about 0.591 of the perimeter with velocity about 0.044; loud span about 0.653 with velocity about 0.075. A strong impact raised the pulse peak to about 0.999 and braked minimum velocity to about 0.0292 (about 39% of the loud pace) without reversing. A beat gave pulse about 0.507 and split about 0.307–0.342. A pixel scanline confirmed the split strand peels out from the body and rejoins. The final body was inspected in cropped screenshots as one tapered C-shaped ribbon with rounded corners and a hue-tinted halo. |
| Console | No app errors were logged. Console output held only Vite HMR/debug messages and one Canvas2D `willReadFrequently` warning caused by the harness `getImageData` call. |

Some renderer constants were tuned after the harness measurements above (wave amplitude, halo tint and split peel width, and a larger beat split impulse). The final edits were covered by typecheck, unit tests and production/release builds; the synthetic harness was not re-run after those last constant changes. The split peel formula itself was checked with a scanline after the change.

### Not checked in this pass

- The release executable was not launched as the active app; the old MuseSync process is still running and the app is single-instance. Native fullscreen stage entry/exit, hiding and restoring the main window, ambient/line/lyrics overlays and taskbar interactions were therefore not exercised in Tauri.
- Real WASAPI playback inside either stage, real Windows media-session artwork and metadata, real cover-derived stage backgrounds and colour transitions with album changes, and playback-position tracking with a live player were not exercised. Stage data paths were checked with the fallback state, helper tests and synthetic swatches only.
- Closing the fullscreen stage through the OS close action or app Exit and confirming that the process terminates was not tested live. The Rust close handler is implemented and unit-checked at the helper level only. The stage is borderless, so there is no drawn title-bar ×; the OS close action and Exit command are the native exit routes.
- Windows reduced-motion toggling inside the stages, multi-monitor placement, fullscreen refusal paths, sustained frame rate and CPU/GPU cost were not measured.
- Final aesthetic judgement of the stages with several real covers and songs was not made; only synthetic cover swatches and placeholder screens were viewed.

## Previous Minimalistic Line + Portal pass (history)

That pass added the independent Minimalistic Line overlay and the separate full-screen monochrome Portal visualizer, with settings version 4 and the new window/tray handling. It built on the earlier refinement pass (Adaptive light, shared beat/bar/section events, Narrative scenes).

### Automated checks

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `npm run typecheck` | exit 0, no errors |
| Frontend unit tests | `npm test` | 7 files, 95 tests passed |
| Frontend production build | `npm run build` | exit 0, 69 modules; CSS `index-DkhHsABu.css`, JS `index-gedgRUf9.js` in the release build |
| Rust unit tests | `cargo test --lib` (in `src-tauri`) | 22 tests passed |
| Frontend dev preview | `npm run dev -- --host 127.0.0.1 --port 1420` | Vite ready, app opened in the preview browser |
| Release build + NSIS bundling | `CARGO_TARGET_DIR=<temp> npm run tauri build` | exit 0; `musesync.exe`; `MuseSync_0.1.0_x64-setup.exe` (5.69 MiB) |
| Release packaging | `MUSESYNC_TARGET_DIR=<temp> node scripts/package.mjs` | exit 0; installer and portable zip refreshed in `release/` |

The release build used a temporary Cargo target folder because the previously built `src-tauri/target/release/musesync.exe` was still running (process id 5388) and Windows locks a running executable. The source tree and the running instance were left untouched.

Artifacts from that pass (superseded):

| File | Size | SHA-256 |
| --- | --- | --- |
| `release/MuseSync-Setup-x64.exe` | 5,969,004 bytes (5.69 MiB) | `914c2a9ff3f06372a75eedc04aeb94fd03b6d58e47702a9fc59fdba956de4760` |
| `release/MuseSync-Portable-x64.zip` | 5,362,041 bytes (5.11 MiB); archive contains `MuseSync-Portable/MuseSync.exe`, `README.txt`, `resources/version.txt` | `e99248229a780006fc5b0bc27a3397db1db7176a2a001325cd4616cb9cfaa085` |

Unit test coverage added in this pass:

- `tests/line/line.test.ts` (17 tests) — hex validation, 4.5:1 contrast brightening while keeping hue, auto/custom resolution and reset, complementary glow, frame geometry, corner gaps, head/tail direction, multi-segment wrap, independent fade, reduced-motion resolution and engine defaults.
- `tests/portal/portal.test.ts` (12 tests) — stable seed, spectral flux, onset tracker with refractory gap, burst/accent policy and cooldowns, reduced motion, camera drift, projection, seek-jump detection, lyric cue mapping (dialogue, speaker, mood, motif) and settings defaults.
- Existing tests were updated for settings version 4 and the third engine; `tests/engine/music.test.ts` (12), `tests/lyrics/semantics.test.ts` (10), `tests/lyrics/color.test.ts` (8), `tests/lyrics/lrc.test.ts` (23) and `tests/lyrics/sync.test.ts` (13) all pass. Rust tests include k-means accent selection, extreme-pixel filtering, grayscale fallback and dark-colour hue retention.

### Development preview checks (browser, no audio device)

These checks used the Vite dev server. Line and Portal scene frames were checked with temporary in-page harnesses that imported the real renderer modules; no harness code was added to the project. The preview browser pauses animation frames in background tabs, so the live Portal route is a still frame there and motion was checked through direct frame stepping.

| Observation | Result |
| --- | --- |
| Line page layout and controls | At 1440×1000 the page renders the preview, Colour, Audio reactivity, Line style, Shape and motion and Overlay window cards. Values shown: Auto (album art), intensity 80%, sensitivity 70%, thickness 3.0 px, glow 20 px, active segments 2, segment length 16%, speed 45%, Motion Auto, Clockwise, Rounded, display Primary. |
| Line preview and custom colour | The live preview canvas draws the purple segmented frame with open corner gaps. Earlier in development, picking custom `#2a0505` showed `#E62A2A` at 4.5:1 and Reset to Auto returned to `#7C5CFF`; the final contrast test showed `#b03030` corrected to `#ce4c4c` at 4.53:1. |
| Line on a bright desktop | The final renderer was stepped for 150 frames over a pale gradient panel at 1360×620 CSS px with custom red and a beat event. The line drew with its new dark seating edge and was visible as a red frame instead of washing out; visibility reached 1. |
| Portal page | Portal nav item, Enable Portal switch, Step through the Portal card, Enter Portal button, Essential controls (intensity 80%, motion intensity 60%, Motion mode Auto, song panel on), Advanced scene (density 100%, accent sensitivity 50%, instrument accents on, lyric effects on, camera zoom 65%) and What to expect card all render. |
| Portal confirmation dialog | Clicking Enter Portal opens a labelled dialog with focus on Cancel and buttons Cancel / Enter Portal. It explains the monochrome scene, suspended overlays, Esc/Ctrl+G exit, uninterrupted playback and reduced-motion limits. Escape closes it without entering. |
| Portal entry route and song panel | Loading `/?preview=portal2#/portal` renders `.portal-canvas` (1800×1250 backing for 1440×1000 CSS at 125% scaling), the top-centre song panel with progressbar labelled “Playback progress”, the Exit button labelled “Exit Portal (Escape or Control G)”, and the Esc/Ctrl+G hint. No exit error was shown. |
| Portal renderer harness | The real `PortalRenderer` was stepped for 220 frames at 1440×1000 with synthetic audio, a two-speaker lyric cue and a peak section event at frame 200. The screenshot showed a full-screen star field, bright constellation anchors with connecting lines, orbit rings, diffuse dust, and a burst of 220 outward streaks with a central bloom; `burstPulse` was 0.71 and the scene contained about 524k lit pixels out of 2.25M. Before the boost pass the scene was too dim and clustered; star spread, backdrop field, glow and burst energy were increased. |
| Portal burst trigger | The first harness showed no burst because the policy used only smoothed audio energy and ignored the section event's energy. The renderer now uses `max(smoothedEnergy, sectionEventEnergy)`; the rerun produced 220 burst particles. |
| Portal exit shortcut | On the browser route, pressing Escape returned to the main app at `/` after the exit handler ran. Console logs showed no errors from the Portal view or renderers. |

### Not checked in this pass

- The release executable was not launched as the active app; the old MuseSync process is still running and the app is single-instance. Native fullscreen entry/exit, hiding and restoring ambient/line/lyrics, Alt+F4, fullscreen refusal and focus return were therefore not exercised in Tauri.
- Real WASAPI playback inside Portal, real album artwork in the song panel, playback continuity across Portal enter/exit, and seek restart with a live player were not exercised. The seek-jump helper is unit tested; the Portal route integration is implemented but only the still DOM was checked in the browser.
- Live frame rate, CPU/GPU load and the adaptive quality path were not measured over sustained playback. The harness stepped frames synchronously; it is not a performance benchmark.
- Windows reduced-motion toggling, multi-monitor placement, 125%/150% DPI beyond the preview, and the installer/uninstaller flow were not repeated for this build.
- The LRC picker and online lyrics network lookup were not re-exercised; their code did not change.

## Earlier refinement pass (history)

Before this pass, the app added the Adaptive light theme, audio/art palette blending, shared beat/bar/section events, engine fades and resume, Readable / Blend / Narrative lyric presentation, local lyric semantics, procedural narrative scenes and high-contrast text. Those checks recorded 5 test files / 66 tests, 18 Rust tests, a 55-module build and preview checks for Home, Ambient, Lyrics, Narrative motifs, `LyricsView` demo LRC and the Adaptive renderer. Its release artifacts were superseded by the files listed above.

## Baseline record (earlier build, 2026-12-26)

The following checks were run on the build machine (Windows 11, 1920×1080, 125% scaling, speakers "Speakers (AB13X USB Audio)") against the earlier baseline build. They describe the base features only, not the Line, Portal or refinement changes above.

### Automated tests

| Check | Command | Result |
| --- | --- | --- |
| TypeScript typecheck | `npx tsc --noEmit` | exit 0, no errors |
| Frontend unit tests | `npx vitest run` | 3 files, 44 tests passed |
| Rust unit tests | `cargo test --lib` (in `src-tauri`) | 18 tests passed |
| Frontend production build | `npm run build` | built, 49 modules |
| Release build + NSIS bundling | `npx tauri build` | `musesync.exe`, `MuseSync_0.1.0_x64-setup.exe` (5.62 MiB) |

### Runtime checks (earlier release build, real system audio)

The test ran with a real media session playing on the machine (Spotify) and the earlier release executable.

| Observation | Evidence |
| --- | --- |
| App launches and starts capture | Log: `[app] MuseSync 0.1.0 starting`, `[media] GSMTC session manager ready`, `[audio] loopback capture started on 'Speakers (AB13X USB Audio)' (48000 Hz, 2 ch, 32-bit)` |
| System audio is captured and analysed | Log: `[audio] activity: on (level 0.32)`; Home page showed live level meter and six band bars moving |
| Pausing/silence changes the activity state | Log: `[audio] activity: off (level 0.00)` between tracks, then `on` again |
| GSMTC metadata and artwork | Home page showed title, artist, album, artwork and a 3-colour album palette for each track; `artwork/current.png` written |
| Device change handling | Log: `capture stopped: Default output changed to 'Speakers (AB13X USB Audio)'` then automatic restart on the new device |
| Online lyrics lookup | LRCLIB results cached for several tracks (synced lyrics); the Lyrics page showed "Synced lyrics (cache)" |
| Ambient overlay | Desktop screenshot showed Aurora and Pulse themes drawn over the desktop in album-art colours, reacting to playback, with the main window still clickable underneath (click-through) |
| Lyrics overlay | Desktop screenshot showed the current lyric line at the bottom centre of the screen while the music played; separate overlay window listed at 1920×1080 |
| Both engines together | Screenshot: ambient light rings around the screen edges plus lyrics line at the bottom, both active at the same time |
| Overlay windows are separate and click-through | Window list: `Tauri App` 1920×1080 at (0,0) alongside the main `MuseSync` window; UI input continued to work |
| Settings persist across restarts | Multiple restarts kept the chosen theme, sliders and toggles (read back from `%APPDATA%\com.musesync.app\settings.json`) |
| Corrupt settings handling | A malformed settings file was renamed to `settings.corrupt.json` and defaults were used (logged) |

### Packaging checks (earlier build)

| Check | Result |
| --- | --- |
| NSIS silent install to a temporary folder | exit 0, `musesync.exe` + `uninstall.exe` installed, uninstall registry entry created, Start Menu and desktop shortcuts created |
| Silent uninstall | exit 0, install folder removed, uninstall registry entry removed, desktop shortcut removed |
| Portable zip extraction | extracted with `tar.exe -xf`; `MuseSync.exe`, `README.txt`, `resources/` present |
| Portable launch from a temp folder | launched from `%TEMP%\musesync-portable-test\MuseSync-Portable\MuseSync.exe`; GSMTC metadata and audio capture worked (log) |
