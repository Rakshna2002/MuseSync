import { useAppState } from "../state/AppState";
import { AudioMeter, BandBars } from "../hooks/useAudioMeter";
import { formatDuration, useAudioActive, usePlaybackPosition } from "../hooks/useAudioActive";
import { useMusicDirector } from "../hooks/useMusicDirector";
import { Badge, Card, Row, Segmented, Slider, Toggle } from "../components/ui";
import type { PageId } from "../components/Sidebar";
import type { LyricsMode } from "../shared/types";

// Ambient and Line share the display edge, so only valid combinations appear.
const enginePresets: Array<{ id: string; label: string; hint: string; lights: boolean; lyrics: boolean; line: boolean }> = [
  { id: "ambient-lyrics", label: "Ambient + lyrics", hint: "Lights + words", lights: true, lyrics: true, line: false },
  { id: "line-lyrics", label: "Line + lyrics", hint: "Liquid edge + words", lights: false, lyrics: true, line: true },
  { id: "ambient", label: "Ambient only", hint: "Ambient light", lights: true, lyrics: false, line: false },
  { id: "line", label: "Line only", hint: "Liquid edge", lights: false, lyrics: false, line: true },
  { id: "lyrics", label: "Lyrics only", hint: "Text + scenes", lights: false, lyrics: true, line: false },
  { id: "off", label: "All off", hint: "Nothing shown", lights: false, lyrics: false, line: false },
];

const modeNotes: Record<LyricsMode, string> = {
  readable: "Clear text, slow transitions",
  blend: "Text over light scenes",
  narrative: "Full scene + kinetic text",
};

const sectionLabels: Record<string, string> = {
  calm: "Calm section",
  groove: "Groove section",
  peak: "Peak section",
};

export function HomePage({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { settings, session, artworkUrl, palette, audioStatus, update, patchAmbient, patchLyrics, patchLine, patchGeneral } = useAppState();
  const audioActive = useAudioActive();
  const { positionMs, durationMs, isPlaying } = usePlaybackPosition();
  const music = useMusicDirector();
  const hasTrack = !!session.title;
  const pct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;
  const lightsOn = settings.ambient.enabled;
  const lyricsOn = settings.lyrics.enabled;
  const lineOn = settings.line.enabled;

  const applyPreset = (lights: boolean, lyrics: boolean, line: boolean) => {
    update((s) => ({
      ...s,
      ambient: { ...s.ambient, enabled: lights },
      lyrics: { ...s.lyrics, enabled: lyrics },
      line: { ...s.line, enabled: line },
    }));
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Home</h1>
          <p>What is playing now, and what MuseSync is showing.</p>
        </div>
        <div className="head-badges">
          <Badge tone={audioActive ? "on" : "neutral"}>
            <span className={`dot ${audioActive ? "live" : ""}`} />
            {audioActive ? "Audio active" : "Silent"}
          </Badge>
          <Badge tone={audioStatus.running ? "on" : audioStatus.error ? "error" : "neutral"}>
            {audioStatus.running ? "Capture running" : audioStatus.error ? "Capture error" : "Capture idle"}
          </Badge>
        </div>
      </header>

      <section className="hero card">
        <div className="hero-art" data-empty={artworkUrl ? "0" : "1"}>
          {artworkUrl ? <img src={artworkUrl} alt="Album artwork" /> : <span aria-hidden="true">♪</span>}
        </div>
        <div className="hero-info">
          <span className="eyebrow">{hasTrack ? (session.isPlaying ? "Now playing" : "Paused") : "No media session"}</span>
          <h2 className="hero-title">{session.title ?? "Play music to begin"}</h2>
          <p className="hero-artist">{session.artist ?? (hasTrack ? "Unknown artist" : "Spotify, a browser or any app that exposes Windows media controls.")}</p>
          {session.album && <p className="hero-album">{session.album}</p>}
          <div className="progress">
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="progress-times">
              <span>{formatDuration(positionMs)}</span>
              <span>{durationMs > 0 ? formatDuration(durationMs) : "--:--"}</span>
            </div>
          </div>
          <div className="hero-palette" title="Colours from the album artwork">
            {palette.map((c, i) => (
              <span key={i} className="swatch" style={{ background: c }} />
            ))}
            <small>Album palette</small>
          </div>
        </div>
        <div className="hero-meter">
          <AudioMeter height={72} />
          <span className="meter-label">System audio level</span>
        </div>
      </section>

      <div className="grid-2">
        <Card title="Stage" subtitle="Choose a valid combination of ambient light, Line and lyrics. Ambient and Line never draw on the edge together.">
          <div className="stage-presets" role="group" aria-label="Engine combination">
            {enginePresets.map((p) => {
              const active = lightsOn === p.lights && lyricsOn === p.lyrics && lineOn === p.line;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`stage-preset ${active ? "active" : ""}`}
                  aria-pressed={active}
                  onClick={() => applyPreset(p.lights, p.lyrics, p.line)}
                >
                  <strong>{p.label}</strong>
                  <small>{p.hint}</small>
                </button>
              );
            })}
          </div>

          <Row label="Lights" hint={`${settings.ambient.theme} · strength ${Math.round(settings.ambient.intensity * 100)}%`}>
            <div className="inline-controls">
              <Slider
                label="Lights strength"
                value={settings.ambient.intensity}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => patchAmbient({ intensity: v })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
              <Toggle checked={lightsOn} onChange={(v) => patchAmbient({ enabled: v })} label="Ambient lighting" />
            </div>
          </Row>
          <Row
            label="Line"
            hint={`${settings.line.colorMode === "auto" ? "album colour" : "custom colour"} · intensity ${Math.round(settings.line.intensity * 100)}% · liquid ribbon`}
          >
            <div className="inline-controls">
              <Slider
                label="Line intensity"
                value={settings.line.intensity}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => patchLine({ intensity: v })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
              <Toggle checked={lineOn} onChange={(v) => patchLine({ enabled: v })} label="Line" />
            </div>
          </Row>
          <Row label="Lyrics" hint={`${settings.lyrics.style} · ${modeNotes[settings.lyrics.mode].toLowerCase()}`}>
            <div className="inline-controls">
              <Slider
                label="Lyrics strength"
                value={settings.lyrics.animation}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => patchLyrics({ animation: v })}
                format={(v) => `${Math.round(v * 100)}%`}
              />
              <Toggle checked={lyricsOn} onChange={(v) => patchLyrics({ enabled: v })} label="Lyrics" />
            </div>
          </Row>
          <Row label="Lyrics presentation" hint={modeNotes[settings.lyrics.mode]}>
            <Segmented
              value={settings.lyrics.mode}
              onChange={(v) => patchLyrics({ mode: v })}
              options={[
                { value: "readable", label: "Readable" },
                { value: "blend", label: "Blend" },
                { value: "narrative", label: "Narrative" },
              ]}
            />
          </Row>
          <Row label="Pause visualisation" hint="Freezes all three overlays without stopping playback or analysis.">
            <Toggle checked={settings.general.paused} onChange={(v) => patchGeneral({ paused: v })} label="Pause visualisation" />
          </Row>
          <div className="quick-links">
            <button type="button" className="btn" onClick={() => onNavigate("portal")}>
              Open Portal
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("ambient")}>
              Ambient controls
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("line")}>
              Line controls
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("lyrics")}>
              Lyrics controls
            </button>
          </div>
        </Card>

        <Card title="Live analysis" subtitle="Six bands, beat grid, tempo and section cues from the system audio.">
          <BandBars />
          <p className="card-note">
            {audioStatus.running
              ? `${audioStatus.backend} · ${audioStatus.device ?? "default output"} · ${audioStatus.sampleRate} Hz`
              : audioStatus.error
                ? `Capture error: ${audioStatus.error}`
                : "Starting audio capture…"}
          </p>
          <p className="card-note">
            {music.active
              ? `${music.bpm ? `≈ ${music.bpm} BPM` : "Detecting tempo…"} · bar ${music.barIndex + 1} · ${sectionLabels[music.sectionName]}`
              : "Tempo and section cues appear when sound is detected."}
          </p>
        </Card>
      </div>

      <Card title="Visualisation state" subtitle="What the overlays are showing right now.">
        <div className="state-grid">
          <div className="state-tile" data-on={lightsOn}>
            <span className="state-kicker">Lights</span>
            <strong>{lightsOn ? "On" : "Off"}</strong>
            <small>
              {settings.ambient.theme} · {settings.ambient.colorMode === "auto" ? `album art ${Math.round(settings.ambient.artInfluence * 100)}%` : "manual colours"}
            </small>
          </div>
          <div className="state-tile" data-on={lineOn}>
            <span className="state-kicker">Line</span>
            <strong>{lineOn ? "On" : "Off"}</strong>
            <small>
              {settings.line.colorMode === "auto" ? "album colour" : "custom colour"} · reach {Math.round(settings.line.reach * 100)}% ·{" "}
              {settings.line.direction === "cw" ? "clockwise" : "counter-clockwise"}
            </small>
          </div>
          <div className="state-tile" data-on={lyricsOn}>
            <span className="state-kicker">Lyrics</span>
            <strong>{lyricsOn ? "On" : "Off"}</strong>
            <small>
              {settings.lyrics.mode} · {settings.lyrics.style} · {settings.lyrics.onlineLookup ? "online + local" : "local only"}
            </small>
          </div>
          <div className="state-tile" data-on={!settings.general.paused}>
            <span className="state-kicker">Visualisation</span>
            <strong>{settings.general.paused ? "Paused" : isPlaying || audioActive ? "Live" : "Idle"}</strong>
            <small>
              {audioActive
                ? `Reacting to system audio${music.bpm ? ` · ${music.bpm} BPM` : ""} · ${sectionLabels[music.sectionName]}`
                : "Waiting for sound"}
            </small>
          </div>
        </div>
      </Card>
    </div>
  );
}
