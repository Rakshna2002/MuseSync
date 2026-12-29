# MuseSync

**MuseSync is a Windows desktop music companion.** It turns the music that is already playing on your computer into light, motion and words: an ambient edge glow, one liquid ribbon, synced lyrics with animated scenes, and a monochrome full-screen cosmic mode called **The Portal**.

MuseSync is built with [Tauri 2](https://tauri.app) (Rust backend) and [React](https://react.dev) + TypeScript (UI). It reads the system audio output (WASAPI loopback), never the microphone. All analysis and drawing run on your computer.

- **Local first.** No account, no API key, no image generator.
- **One shared clock.** Every visual engine follows the same song position, beats, bars and sections.
- **Independent engines.** Use one engine, or any combination, without restarting the song.

---

## Table of contents

1. [Features](#features)
2. [Requirements](#requirements)
3. [Install (for users)](#install-for-users)
4. [Quick start](#quick-start)
5. [Using MuseSync](#using-musesync)
6. [Privacy and network use](#privacy-and-network-use)
7. [Build from source (for developers)](#build-from-source-for-developers)
8. [Run in development mode](#run-in-development-mode)
9. [Create a release build](#create-a-release-build)
10. [Run the tests](#run-the-tests)
11. [Project layout](#project-layout)
12. [Troubleshooting](#troubleshooting)
13. [Known limitations](#known-limitations)
14. [Third-party software and data](#third-party-software-and-data)
15. [Contributing](#contributing)
16. [License](#license)
17. [Summary](#summary)

---

## Features

### 1. Adaptive ambient lighting

A transparent, click-through overlay that turns the edges of the screen into light.

- **Adaptive** (default) blends drifting colour blooms, edge glow, soft frequency bars, beat halos and treble sparkles. Layers get stronger in high-energy sections and calmer in quiet ones.
- Other themes: **Aurora**, **Spectrum** and **Pulse**.
- Colours can follow the album artwork, the audio, or two colours that you pick. **Album art influence** sets the mix between cover colours and audio colours.

### 2. Floating lyrics with narrative scenes

A transparent, click-through overlay with synchronised lyrics.

- **Readable** – clear, high-contrast text on a dark backing.
- **Blend** – readable text over a soft lyric-driven scene.
- **Narrative** – kinetic text inside an animated scene. Mood sets the colour, keywords pick a motif (love, storm, rain, night, fire, ocean, city, flight, celebration, haunted house, battle), and `Name:` labels or quoted lines become two speaking figures.
- Typography styles: **Kinetic**, **Minimal**, **Karaoke** (word highlighting only when the file has real word timings).
- Sources: **LRCLIB** online lookup, or a local `.lrc` file that you link to a track. Standard and Enhanced LRC are supported.

### 3. Line, Black Stage and Colour Stage

**Line** is one connected, tapered liquid ribbon that travels around the screen edge. It always covers at least two adjacent corners and never closes into a full frame. It widens, stretches, speeds up and brakes with the music. Strong beats can open a short second strand that merges back into the body.

The same ribbon also runs in two full-screen presentations:

- **Black Stage** – true black background.
- **Colour Stage** – a broad two-colour field taken from the current album cover.

Both stages show a layered album-art card, a thin display-only playback tracker, cover-derived edge light, the title and artist at the lower left, an **Exit stage** button and a separate **×** close button.

### 4. The Portal

A separate full-screen mode, not a desktop overlay. The screen fills with a monochrome cosmic scene: stars, dust, constellation lines, spiral formations and rare section bursts. It reads audio energy, beats, sections and lyric mood, but shows no lyric text. A confirmation dialog comes first. A top-centre song panel shows the artwork, title, artist and progress. **Esc**, **Ctrl+G** or the **Exit** button leaves.

### 5. Tray control and saved settings

MuseSync lives in the system tray. The tray menu can show the window, hide it, toggle each engine, pause visualisation and exit. All settings are saved to a versioned JSON file.

> Ambient lighting and Line both draw on the screen edge, so only one desktop edge visual runs at a time. Lyrics are independent, and any stage can be entered whatever the edge visual is.

---

## Requirements

### To run MuseSync

| Item | Detail |
| --- | --- |
| Operating system | Windows 10 version 2004 or newer, or Windows 11, 64-bit |
| Runtime | Microsoft Edge WebView2 Runtime. Windows 11 has it. The installer can download it if it is missing. |
| Audio | Any app that plays audio: Spotify, a browser, Windows Media Player, and so on |
| Rights | No administrator rights are needed. The installer installs for the current user. |

### To build MuseSync from source

| Item | Version or detail |
| --- | --- |
| Node.js | 20 or newer (includes npm) |
| Rust | Stable toolchain with the MSVC target, installed with [rustup](https://rustup.rs) |
| Visual Studio Build Tools | **Desktop development with C++** workload, plus the Windows 10 or 11 SDK |
| WebView2 | Needed to run the built app. Windows 11 already has it. |
| NSIS | Only for the installer. The Tauri bundler downloads it when it is missing. |

---

## Install (for users)

### Option A – Installer (recommended)

1. Open the [**Releases**](https://github.com/Rakshna2002/MuseSync/releases) page of this repository.
2. Download `MuseSync-Setup-x64.exe` from the newest release.
3. Run the file. The installer:
   - installs for the current user, so no administrator prompt,
   - creates Start Menu and desktop shortcuts,
   - registers an uninstaller in **Settings → Apps**.
4. Start **MuseSync**. It opens its main window and adds a tray icon.

> **Windows SmartScreen:** the installer is not code-signed, so Windows can show "Windows protected your PC". Choose **More info → Run anyway**. This warning appears because the file has no paid signing certificate, not because of a virus. You can also build the app yourself from source (see below).

### Option B – Portable folder

1. Download `MuseSync-Portable-x64.zip` from the [**Releases**](https://github.com/Rakshna2002/MuseSync/releases) page.
2. Extract the zip.
3. Open the `MuseSync-Portable` folder and run `MuseSync.exe`.
4. Keep all files in the folder together.

The portable folder does not include the WebView2 runtime. Install it from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/) if the app does not start.

Settings are stored in `%APPDATA%\com.musesync.app`, so the installer and the portable version share the same preferences.

### Uninstall

- Installer version: **Settings → Apps → Installed apps → MuseSync → Uninstall**.
- Portable version: delete the folder, then delete `%APPDATA%\com.musesync.app` if you also want to remove your settings and lyric cache.

---

## Quick start

1. Play a song in Spotify, a browser or any other player.
2. Open MuseSync. The **Home** page shows the track, artist, artwork and live audio level.
3. On **Home → Stage**, choose a preset:
   - Ambient + lyrics
   - Line + lyrics
   - Ambient only
   - Line only
   - Lyrics only
   - All off
4. Adjust the **Lights**, **Line** and **Lyrics** strength sliders to taste.
5. Open the **Ambient**, **Line**, **Lyrics**, **Portal** or **Settings** page for the full controls.

If nothing reacts, check that sound is playing on the default Windows output device and look at the audio status on the **Settings** page.

---

## Using MuseSync

### Home

- Shows the current track, artist, artwork, playback state and live audio level.
- **Stage** offers the six valid combinations above, the three strength sliders and the lyric presentation mode.
- **Pause visualisation** freezes the overlays without stopping the music.
- **Live analysis** shows the six frequency bands, the estimated tempo, the bar count and the detected section (calm, groove or peak).

### Ambient page

- Turn ambient lighting on or off and pick a theme: **Adaptive**, **Aurora**, **Spectrum** or **Pulse**.
- **Colour mode**: album art + audio, or manual with two colours. **Album art influence** sets the mix.
- Controls: strength, brightness, edge thickness, opacity, display, always-on-top, click-through.
- Turning lighting off fades it out. Turning it on fades it back in at the current point in the song.

### Line page

- **Edge visual**: Off, Ambient or Line. Only one desktop edge visual can be on.
- **Colour mode**: **Auto (cover accent)** or **Custom**. Auto picks a vivid colour from the current cover. Monochrome covers give a bright neutral. Custom opens a colour picker. Dark colours are lifted so they stay readable on the dark overlay.
- **Direction** (clockwise or counterclockwise), **Extra reach beyond two corners**, **Thickness**, **Glow**, **Speed** and **Intensity** shape the ribbon. Its span stays between about 53.5% and 79% of the perimeter.
- **Audio reactive** and **Audio sensitivity** control the response to the default playback device. Quiet or paused audio gives a short, narrow, slow body. Energy makes it longer and faster. Beats add a pulse and a short strand. Strong impacts slow it to about 35% of normal speed for about 0.9 s, without reversing direction.
- **Motion** (Auto, Full, Gentle) is the reduced-motion policy. Auto follows the Windows reduced-motion setting. Gentle slows travel and removes splits and impact accents.
- **Enter Black Stage** and **Enter Colour Stage** open a confirmation dialog first. The stage uses the cover accent when artwork exists. It opens full screen on the display that holds the main window, hides the main window and the overlays, and keeps the ribbon moving.
- To leave a stage: **Esc**, plain **Ctrl**, **Ctrl+G** or **Exit stage**. The saved overlays and the main window come back unchanged.
- The **×** button, the OS close action (for example Alt+F4) or **Exit MuseSync** ends the whole app, including the tray icon.

### Lyrics page

- Turn lyrics on and choose a presentation mode: **Readable**, **Blend** or **Narrative**.
- Choose a source: **Online** (LRCLIB) or **Local LRC** with **Choose LRC…**. The link is saved for that track.
- Controls: typography style, font, size, position, alignment, colours, opacity, timing offset in ±100 ms steps, display, always-on-top, click-through.
- **Strength** sets fade, glow and motion. **Album art influence** sets how much the scene follows the cover. **High contrast** adds a stronger dark backing.

### Portal page

- Turn Portal mode on, then choose **Enter Portal**. A confirmation dialog explains what will happen.
- Essential controls: visual intensity, motion intensity, motion mode (Auto, Full, Gentle) and the song panel switch.
- Advanced controls: cosmic density, accent sensitivity, instrument accents, lyric effects and camera zoom on bursts.
- These settings are saved for the next visit.
- **Esc**, **Ctrl+G** or the **Exit** control leaves. The overlays return exactly as they were, and playback does not stop.

### Tray menu

Right-click the tray icon for: **Show MuseSync**, **Hide window**, **Toggle ambient lighting**, **Toggle Line**, **Toggle lyrics**, **Pause visualisation**, **Exit MuseSync**. A left click opens the main window.

Closing the main window exits MuseSync fully. Use **Hide window** or the **Start minimised** setting to keep it running in the background.

### Overlay behaviour

- All overlays are click-through by default. They never take keyboard focus and never block mouse input.
- Turn **Click-through** off only when you need an overlay window to receive clicks.
- Full-screen games are not detected automatically. Turn the overlays off from the tray before you start a game.
- Portal is a normal focused window while it is open. It is not click-through, and it does not block input when it is closed.

---

## Privacy and network use

- **Audio:** MuseSync captures the system audio **output** with WASAPI loopback. It never uses the microphone.
- **Local processing:** beat detection, tempo, sections, lyric analysis, colour extraction and all drawing run on your computer.
- **Network:** the only outbound requests are:
  - a lyric lookup to the public **LRCLIB** API (`/api/search` and `/api/get`) when **Online** lyrics are on, and
  - the WebView2 runtime download, done by the installer only when the runtime is missing.
- **What is sent to LRCLIB:** only the track title, artist, album and duration. Lyrics are cached locally in the app cache folder.
- **No telemetry, no account, no analytics.**

---

## Build from source (for developers)

Follow these steps on a fresh Windows machine.

### 1. Install the tools

```powershell
# 1. Node.js 20 or newer
winget install OpenJS.NodeJS.LTS

# 2. Rust (stable, MSVC toolchain)
winget install Rustlang.Rustup

# 3. Visual Studio Build Tools with the C++ workload and Windows SDK
winget install Microsoft.VisualStudio.2022.BuildTools
```

In the Visual Studio Installer, select **Desktop development with C++**. Make sure a **Windows 10 or 11 SDK** is selected on the right side.

Open a **new** terminal after the installs so the `PATH` is current. Then check:

```powershell
node --version    # v20 or newer
npm --version
rustup show       # default host must include msvc
```

If Rust was installed before the build tools, run:

```powershell
rustup default stable-msvc
```

### 2. Get the code

```powershell
git clone https://github.com/Rakshna2002/MuseSync.git
cd MuseSync
npm install
```

`npm install` downloads the frontend dependencies and the Tauri CLI. The first Rust build downloads the Rust crates and can take several minutes.

### 3. Build the desktop app

```powershell
npm run tauri build
```

This command:

1. runs the frontend type check and build,
2. compiles the Rust backend in release mode,
3. builds the NSIS installer.

Outputs:

| File | Meaning |
| --- | --- |
| `src-tauri/target/release/musesync.exe` | Release executable |
| `src-tauri/target/release/bundle/nsis/MuseSync_0.1.0_x64-setup.exe` | Installer |
| `src-tauri/target/release/bundle/nsis/MuseSync_0.1.0_x64-portable.zip` | Portable zip |

To copy these into the `release/` folder with simple names, run:

```powershell
node scripts/package.mjs
```

Result: `release/MuseSync-Setup-x64.exe` and `release/MuseSync-Portable-x64.zip`.

### 4. Run the built app

```powershell
.\src-tauri\target\release\musesync.exe
```

or run `release/MuseSync-Setup-x64.exe` after packaging.

### 5. Run the frontend on its own (optional)

```powershell
npm run dev
```

This opens the UI in a browser at `http://127.0.0.1:1420`. Audio capture, tray, overlays and window control are **not** available in a plain browser. Use them only in the Tauri build.

---

## Run in development mode

```powershell
npm run tauri dev
```

This starts Vite and the Tauri app together, with hot reload for the UI. Rust changes trigger a rebuild.

The browser has a few preview routes for UI work without real audio:

- `/?preview=portal2#/portal` – Portal renderer preview
- the overlay hash routes – `#/overlay/ambient`, `#/overlay/line`, `#/overlay/lyrics`

---

## Create a release build

1. Raise `version` in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Run `npm run build` to check the type check and the bundle.
3. Run `npm test` and `cd src-tauri; cargo test`.
4. Run `npm run tauri build`.
5. Run `node scripts/package.mjs`.
6. Create a new GitHub Release with the tag `v<version>` and attach:
   - `release/MuseSync-Setup-x64.exe`
   - `release/MuseSync-Portable-x64.zip`

Do not commit the installers to Git. Attach them to the release instead.

---

## Run the tests

```powershell
npm run typecheck     # TypeScript type check
npm test              # 109 unit tests in 7 files (Vitest)
cd src-tauri
cargo test --lib      # 26 Rust unit tests
```

The tests cover the LRC parser, lyric sync, audio analysis, colour and palette maths, settings, lyric matching, the event bus, tempo and section tracking, lyric semantics, Line geometry and motion, stage layout, and Portal signals and policy.

There are **no** automated GUI end-to-end tests. The install flow, real system audio, overlays, full-screen stages and Portal are manual checks. See `docs/verification.md` for the checks that were done and the build checksums.

---

## Project layout

```text
MuseSync/
├─ src/                     React + TypeScript frontend
│  ├─ ambient/              Ambient light engine and renderer
│  ├─ line/                 Line renderer, desktop overlay, stages
│  ├─ lyrics/               LRC parser, sync engine, scenes, overlay
│  ├─ portal/               Portal signals, renderer and components
│  ├─ pages/                Home, Ambient, Line, Lyrics, Portal, Settings
│  ├─ shared/               Audio bus, event bus, music director, playback clock, colours
│  └─ state/                App state and settings store
├─ src-tauri/               Rust backend
│  ├─ src/audio/            WASAPI loopback capture and FFT analysis
│  ├─ src/media/            Windows media session (title, artist, artwork, position)
│  ├─ src/visual/           Album-art palette extraction
│  ├─ src/lyrics/           LRCLIB lookup and cache
│  ├─ src/settings/         Versioned JSON settings
│  ├─ src/windows/          Overlay windows, tray, stages, Portal
│  └─ src/commands/         Typed commands used by the UI
├─ tests/                   Vitest unit tests
├─ docs/                    Architecture, decisions, limitations, verification
├─ scripts/                 Release packaging helper
└─ release/                 Local build output (ignored by Git)
```

More detail: [`docs/architecture.md`](docs/architecture.md). Design choices: [`docs/decisions.md`](docs/decisions.md).

---

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| Nothing reacts to the music | Check that sound plays on the **default** Windows output device. On **Settings**, check the audio capture status. Apps that use exclusive-mode audio can block loopback capture. |
| Overlays are not visible | Check the engine toggle, the strength slider and the chosen **Display**. A full-screen game or video can cover them. Use the tray to turn them off for games. |
| No lyrics | Online lookup needs a Windows media session with title and artist, plus an internet connection. A local LRC file always wins when one is linked. |
| Lyrics are out of sync | Use the ±100 ms timing offset on the **Lyrics** page. Some players report position coarsely. |
| "Windows protected your PC" | The installer is not code-signed. Choose **More info → Run anyway**, or build from source. |
| App does not start after the portable extract | Install the **WebView2 Runtime** from Microsoft. Keep all files in the folder together. |
| `link.exe not found` or `msvc target not found` during the build | Install the Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK, then run `rustup default stable-msvc` and open a new terminal. |
| `npm run tauri build` fails while downloading NSIS | The bundler needs internet the first time. Run it again on a working connection, or use `npm run tauri build -- --no-bundle` for only the exe. |
| Black screen in a stage or Portal | Press **Esc** to exit, then try again. Check the log at `%LOCALAPPDATA%\com.musesync.app\logs\musesync.log`. |
| I want a full reset | Delete `%APPDATA%\com.musesync.app\settings.json`, or use **Reset settings** on the Settings page. |

Log file: `%LOCALAPPDATA%\com.musesync.app\logs\musesync.log`
Settings file: `%APPDATA%\com.musesync.app\settings.json`

---

## Known limitations

- **No full-screen game detection.** Turn overlays off from the tray for games.
- **One display per engine.** Each engine can target a different monitor, but one engine cannot run on several monitors at once.
- **Timing offset is global**, not per track. Local LRC links are per track.
- **No forced alignment.** Word highlighting needs real word timestamps. MuseSync never invents word timings.
- **Tempo, bars and sections are live estimates.** They are not a full song analysis. "Calm", "groove" and "peak" are not literal verse or chorus labels.
- **Narrative scenes use a fixed English keyword list.** Irony, slang and other languages fall back to neutral scenes.
- **Portal is Canvas 2D**, not WebGL or Three.js. Its 3D scene is a custom projection. Its structure detection is live and heuristic.
- **The installer is not code-signed**, so SmartScreen can warn on first run.
- **No launch at Windows login.** "Start minimised" is available.
- **Line motion and Portal cost were not benchmarked** on low-end machines.

The full list, with the reason for each gap, is in [`docs/known-limitations.md`](docs/known-limitations.md).

---

## Third-party software and data

| Item | Use | Licence |
| --- | --- | --- |
| [Tauri 2](https://tauri.app) | Desktop shell and window management | MIT / Apache-2.0 |
| [React](https://react.dev) + [Vite](https://vite.dev) + TypeScript | User interface | MIT |
| [rustfft](https://crates.io/crates/rustfft) | FFT for audio analysis | MIT / Apache-2.0 |
| [wasapi](https://crates.io/crates/wasapi) | Windows audio loopback | MIT |
| [windows](https://crates.io/crates/windows) | Windows media session API | MIT / Apache-2.0 |
| [image](https://crates.io/crates/image) | Album-art decoding | MIT / Apache-2.0 |
| [ureq](https://crates.io/crates/ureq) | HTTPS requests to LRCLIB | MIT / Apache-2.0 |
| [LRCLIB](https://lrclib.net) | Public synced-lyrics lookup | Lyrics belong to their rights holders |

MuseSync does not download, record or redistribute audio. It analyses the audio your computer already plays. Lyrics from LRCLIB remain the property of their rights holders and are only cached locally for playback. MuseSync is not affiliated with Spotify, Apple, Lumn or Verci.

---

## Contributing

1. Open an issue that describes the bug or the idea.
2. Fork the repository and make a small, focused branch.
3. Run `npm run typecheck`, `npm test` and `cargo test --lib` before you open a pull request.
4. Keep the style of the existing code. Do not add a new dependency when the project already has a way to do the job.

---

## License

No open-source licence is included yet. The code is published for reference and personal use. Contact the author before you reuse it in another project, and add a licence file before you redistribute it.

---

## Summary

**What it is:** MuseSync is a Windows desktop app that reacts to the music already playing on your computer. It gives you four visuals: adaptive edge lighting, synced lyrics with animated scenes, one liquid ribbon with two full-screen stages, and a monochrome cosmic Portal.

**How it works:** a Rust backend captures the system audio output, analyses it and reads the Windows media session. A React frontend draws every visual in its own transparent window on one shared playback clock.

**To use it:** download `MuseSync-Setup-x64.exe` from the Releases page and run it. No administrator rights are needed. Play a song in any player. Use the tray icon to switch engines on and off.

**To build it:** install Node.js 20+, Rust with the MSVC toolchain, and the Visual Studio Build Tools with the C++ workload and Windows SDK. Then run `npm install`, `npm run tauri build` and `node scripts/package.mjs`.

**Privacy:** system output audio only, no microphone, no account, no telemetry. The only network call is an optional lyric lookup to LRCLIB.

**Limits:** no code signing, no full-screen game detection, heuristic music analysis, Canvas 2D Portal, and manual GUI checks only.
