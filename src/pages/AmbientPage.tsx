import { useAppState } from "../state/AppState";
import { Card, ColorField, Row, Segmented, Select, Slider, Toggle } from "../components/ui";
import type { AmbientTheme } from "../shared/types";

const themes: { id: AmbientTheme; name: string; desc: string }[] = [
  { id: "adaptive", name: "Adaptive", desc: "Blooms, edge light and sparkles that evolve with energy, beats and sections." },
  { id: "aurora", name: "Aurora", desc: "Slow drifting gradients with a soft edge glow." },
  { id: "spectrum", name: "Spectrum", desc: "Frequency bars along every edge, bass in the middle, treble at the ends." },
  { id: "pulse", name: "Pulse", desc: "Light rings that expand inward from the edges on beats." },
];

export function AmbientPage() {
  const { settings, displays, palette, patchAmbient, refreshDisplays } = useAppState();
  const a = settings.ambient;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Ambient lighting</h1>
          <p>Adaptive screen-edge light that follows the music and the cover art.</p>
        </div>
        <div className="head-badges">
          <span className="head-switch">
            <span>{a.enabled ? "On" : "Off"}</span>
            <Toggle checked={a.enabled} onChange={(v) => patchAmbient({ enabled: v })} label="Enable ambient lighting" />
          </span>
        </div>
      </header>

      <Card title="Theme" subtitle="Pick how captured audio, the cover and musical sections become light. Each theme fades smoothly when toggled.">
        <div className="theme-grid four">
          {themes.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`theme-card ${a.theme === t.id ? "active" : ""}`}
              aria-pressed={a.theme === t.id}
              onClick={() => patchAmbient({ theme: t.id })}
            >
              <div className={`theme-preview theme-${t.id}`} aria-hidden="true" />
              <strong>{t.name}</strong>
              <small>{t.desc}</small>
            </button>
          ))}
        </div>
      </Card>

      <div className="grid-2">
        <Card title="Colour" subtitle="Album artwork colours update automatically on each track.">
          <Row label="Colour mode">
            <Segmented
              value={a.colorMode}
              onChange={(v) => patchAmbient({ colorMode: v })}
              options={[
                { value: "auto", label: "Album art + audio" },
                { value: "manual", label: "Manual" },
              ]}
            />
          </Row>
          {a.colorMode === "manual" ? (
            <>
              <Row label="Primary colour">
                <ColorField value={a.manualColor1} onChange={(v) => patchAmbient({ manualColor1: v })} />
              </Row>
              <Row label="Secondary colour">
                <ColorField value={a.manualColor2} onChange={(v) => patchAmbient({ manualColor2: v })} />
              </Row>
              <p className="card-note">Manual colours replace the adaptive palette. Album art influence is used in album-art mode.</p>
            </>
          ) : (
            <>
              <Row label="Album art influence" hint="100% follows the cover palette. 0% uses colour derived only from the audio signal.">
                <Slider
                  label="Lights album art influence"
                  value={a.artInfluence}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(v) => patchAmbient({ artInfluence: v })}
                  format={(v) => `${Math.round(v * 100)}%`}
                />
              </Row>
              <div className="palette-row">
                {palette.map((c, i) => (
                  <span key={i} className="swatch large" style={{ background: c }} title={c} />
                ))}
                <small>
                  {palette.length >= 2 ? "Cover palette" : "Default palette"} extracted from the current artwork. The engine blends it with an
                  audio-derived palette using the slider above.
                </small>
              </div>
            </>
          )}
        </Card>

        <Card title="Look">
          <Row label="Strength" hint="From a subtle glow to dramatic motion and modulation.">
            <Slider
              label="Lights strength"
              value={a.intensity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchAmbient({ intensity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Brightness">
            <Slider value={a.brightness} min={0.05} max={1} step={0.01} onChange={(v) => patchAmbient({ brightness: v })} format={(v) => `${Math.round(v * 100)}%`} />
          </Row>
          <Row label="Edge thickness" hint="Size of the glow band.">
            <Slider value={a.thickness} min={20} max={400} step={1} onChange={(v) => patchAmbient({ thickness: v })} format={(v) => `${Math.round(v)} px`} />
          </Row>
          <Row label="Overlay opacity">
            <Slider value={a.opacity} min={0.05} max={1} step={0.01} onChange={(v) => patchAmbient({ opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
          </Row>
        </Card>
      </div>

      <Card title="Overlay window">
        <Row label="Display" hint="The overlay covers this monitor.">
          <div className="inline-controls">
            <Select
              value={a.display ?? "auto"}
              onChange={(v) => patchAmbient({ display: v === "auto" ? null : v })}
              options={[{ value: "auto", label: "Primary display" }, ...displays.map((d) => ({ value: d.id, label: `${d.name} (${d.width}×${d.height})` }))]}
            />
            <button type="button" className="btn ghost" onClick={refreshDisplays}>
              Refresh
            </button>
          </div>
        </Row>
        <Row label="Always on top" hint="Keep the light above other windows.">
          <Toggle checked={a.alwaysOnTop} onChange={(v) => patchAmbient({ alwaysOnTop: v })} label="Always on top" />
        </Row>
        <Row label="Click-through" hint="Lets mouse clicks reach the desktop. Turn off only if you need to move the overlay.">
          <Toggle checked={a.clickThrough} onChange={(v) => patchAmbient({ clickThrough: v })} label="Click-through" />
        </Row>
        {!a.clickThrough && <p className="warn-note">Click-through is off. With always-on-top on, the overlay can block mouse input. Use the tray menu to disable it.</p>}
        <p className="card-note">
          Tip: the tray menu can toggle ambient lighting at any time. A disabled overlay is fully transparent and does not block input. Fullscreen games are
          not detected automatically.
        </p>
      </Card>
    </div>
  );
}
