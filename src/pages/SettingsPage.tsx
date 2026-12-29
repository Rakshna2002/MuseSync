import { useAppState } from "../state/AppState";
import { Badge, Card, Row, Toggle } from "../components/ui";

export function SettingsPage() {
  const { settings, audioStatus, displays, patchGeneral, patchAudio, refreshDisplays, resetSettings, update } = useAppState();
  const g = settings.general;

  const reset = () => {
    if (window.confirm("Reset all MuseSync settings to defaults? Local LRC file links will be removed.")) resetSettings();
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Audio, overlays, cache and application behaviour.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card title="Startup">
          <Row label="Start minimised" hint="Launch to the tray. Open the window from the tray icon.">
            <Toggle checked={g.startMinimized} onChange={(v) => patchGeneral({ startMinimized: v })} label="Start minimised" />
          </Row>
          <Row label="Single instance" hint="A second launch focuses the running app.">
            <Badge tone="on">Always on</Badge>
          </Row>
          <p className="card-note">Closing the main window exits MuseSync completely. To keep it running in the background, use “Hide window” in the tray menu (or turn on “Start minimised”). “Exit MuseSync” in the tray menu also stops the app fully.</p>
        </Card>

        <Card title="Audio input">
          <Row label="Use system audio" hint="WASAPI loopback of the default output device. No microphone is used.">
            <Toggle checked={settings.audio.enabled} onChange={(v) => patchAudio({ enabled: v })} label="Use system audio" />
          </Row>
          <Row label="Capture status">
            <Badge tone={audioStatus.running ? "on" : audioStatus.error ? "error" : "neutral"}>
              {audioStatus.running ? "Running" : audioStatus.error ? "Error" : "Idle"}
            </Badge>
          </Row>
          <div className="kv">
            <span>Backend</span>
            <strong>{audioStatus.backend}</strong>
          </div>
          <div className="kv">
            <span>Device</span>
            <strong>{audioStatus.device ?? "—"}</strong>
          </div>
          <div className="kv">
            <span>Sample rate</span>
            <strong>{audioStatus.sampleRate ? `${audioStatus.sampleRate} Hz` : "—"}</strong>
          </div>
          {audioStatus.error && <p className="warn-note">Capture error: {audioStatus.error}. MuseSync retries automatically every 2 seconds.</p>}
          <Row label="Pause visualisation" hint="Freeze all three overlays without stopping audio analysis.">
            <Toggle checked={g.paused} onChange={(v) => patchGeneral({ paused: v })} label="Pause visualisation" />
          </Row>
        </Card>
      </div>

      <Card title="Overlay behaviour">
        <Row label="Ambient overlay" hint="Fades out to fully transparent when switched off.">
          <Badge tone={settings.ambient.enabled ? "on" : "neutral"}>{settings.ambient.enabled ? "Active" : "Faded out"}</Badge>
        </Row>
        <Row label="Minimalistic line overlay" hint="Fades out to fully transparent when switched off.">
          <Badge tone={settings.line.enabled ? "on" : "neutral"}>{settings.line.enabled ? "Active" : "Faded out"}</Badge>
        </Row>
        <Row label="Lyrics overlay" hint="Fades out to fully transparent when switched off.">
          <Badge tone={settings.lyrics.enabled ? "on" : "neutral"}>{settings.lyrics.enabled ? "Active" : "Faded out"}</Badge>
        </Row>
        <p className="card-note">
          Each engine has its own transparent overlay window so it can fade in and out without touching the other engines. The line, light and lyric
          overlays stay click-through by default, and a switched-off engine never takes mouse input. Portal is a separate full-screen window; while it is
          open, the three overlays are hidden without changing their settings and return when you exit. Fullscreen applications are not detected;
          switch the engines off from the tray for games or exclusive fullscreen video.
        </p>
      </Card>

      <div className="grid-2">
        <Card title="Displays">
          <div className="display-list">
            {displays.length === 0 && <p className="card-note">No display information available.</p>}
            {displays.map((d) => (
              <div key={d.id} className="display-item">
                <strong>{d.name}</strong>
                <span>
                  {d.width}×{d.height} @ {Math.round(d.scaleFactor * 100)}%{d.primary ? " · primary" : ""}
                </span>
              </div>
            ))}
          </div>
          <button type="button" className="btn ghost" onClick={refreshDisplays}>
            Refresh displays
          </button>
        </Card>

        <Card title="Cache">
          <Row label="Cache online lyrics" hint="Stores found lyrics per track in the app cache folder. No lyrics are redistributed.">
            <Toggle checked={g.cacheLyrics} onChange={(v) => patchGeneral({ cacheLyrics: v })} label="Cache online lyrics" />
          </Row>
          <Row label="Clear local LRC links" hint={`${Object.keys(settings.lrcAssociations).length} linked track(s).`}>
            <button
              type="button"
              className="btn ghost"
              disabled={Object.keys(settings.lrcAssociations).length === 0}
              onClick={() => update((s) => ({ ...s, lrcAssociations: {} }))}
            >
              Clear links
            </button>
          </Row>
        </Card>
      </div>

      <Card title="About">
        <div className="about-grid">
          <div>
            <strong>MuseSync 0.1.0</strong>
            <p>Local desktop companion with adaptive audio-reactive screen-edge lighting, a glowing segmented perimeter line, synchronised floating lyrics with optional narrative scenes, and an immersive monochrome Portal visualiser.</p>
          </div>
          <div>
            <p className="card-note">
              Audio stays on this computer. MuseSync sends no audio to any server. Online lyrics come from LRCLIB when enabled. MuseSync is not
              affiliated with Spotify, Lumn or Verci.
            </p>
            <button type="button" className="btn danger" onClick={reset}>
              Reset all settings
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}
