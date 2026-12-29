import { useState } from "react";
import { useAppState } from "../state/AppState";
import { Card, Row, Segmented, Slider, Toggle } from "../components/ui";
import { PortalConfirmDialog } from "../portal/components/PortalConfirmDialog";

export function PortalPage() {
  const { settings, patchPortal } = useAppState();
  const p = settings.portal;
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="page portal-page">
      <header className="page-head">
        <div>
          <h1>The Portal</h1>
          <p>An immersive, monochrome cosmic scene generated from the music.</p>
        </div>
        <div className="head-badges">
          <span className="head-switch">
            <span>{p.enabled ? "Available" : "Off"}</span>
            <Toggle checked={p.enabled} onChange={(v) => patchPortal({ enabled: v })} label="Enable Portal" />
          </span>
        </div>
      </header>

      <section className="card portal-entry">
        <div className="portal-entry-copy">
          <span className="eyebrow">Full-screen visual mode</span>
          <h2>Step through the Portal</h2>
          <p>
            A black void fills with white stars, dust and constellations. The scene gathers into a spiral as the music builds, breathes with beats,
            and opens into a burst at major section changes. It reads lyric mood and two-speaker dialogue if lyrics are available, without showing
            lyric text.
          </p>
          <div className="portal-feature-row">
            <span>Deep 3D parallax</span>
            <span>Song panel</span>
            <span>Esc / Ctrl+G to exit</span>
          </div>
        </div>
        <div className="portal-entry-action">
          <button
            type="button"
            className="btn portal-enter-btn"
            disabled={!p.enabled}
            onClick={() => setConfirming(true)}
            aria-describedby="portal-entry-note"
          >
            Enter Portal
          </button>
          <p id="portal-entry-note">{p.enabled ? "A confirmation comes first." : "Turn Portal on to use it."}</p>
        </div>
      </section>

      <div className="grid-2">
        <Card title="Essential controls" subtitle="Comfort and motion first. Every change is saved for your next visit.">
          <Row label="Visual intensity" hint="Brightness and presence of the stars, dust and accents.">
            <Slider
              label="Portal visual intensity"
              value={p.intensity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchPortal({ intensity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Motion intensity" hint="How much the camera drifts, zooms and parallaxes.">
            <Slider
              label="Portal motion intensity"
              value={p.motionIntensity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchPortal({ motionIntensity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Motion mode" hint="Auto follows Windows reduced-motion. Full always moves. Gentle removes large pans, zooms and bursts.">
            <Segmented
              value={p.motionMode}
              onChange={(v) => patchPortal({ motionMode: v })}
              options={[
                { value: "auto", label: "Auto" },
                { value: "full", label: "Full" },
                { value: "gentle", label: "Gentle" },
              ]}
            />
          </Row>
          <Row label="Song panel" hint="Show album art, title and the animated progress line at the top of the screen.">
            <Toggle checked={p.showPanel} onChange={(v) => patchPortal({ showPanel: v })} label="Show Portal song panel" />
          </Row>
        </Card>

        <Card title="Advanced scene" subtitle="Fine control for the cosmic field and its musical accents.">
          <Row label="Cosmic density" hint="Number of stars and soft dust clouds.">
            <Slider
              label="Portal cosmic density"
              value={p.density}
              min={0.4}
              max={1.6}
              step={0.05}
              onChange={(v) => patchPortal({ density: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Accent sensitivity" hint="Lower values reserve twinkles for the strongest, most distinct sounds.">
            <Slider
              label="Portal accent sensitivity"
              value={p.accentSensitivity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchPortal({ accentSensitivity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Instrument accents" hint="Occasional small twinkles for clear mid or high transients, never ordinary beats.">
            <Toggle checked={p.instrumentAccents} onChange={(v) => patchPortal({ instrumentAccents: v })} label="Portal instrument accents" />
          </Row>
          <Row label="Lyric effects" hint="Use local or online lyrics only for mood and two-speaker dialogue cues. No lyric text is shown in Portal.">
            <Toggle checked={p.lyricEffects} onChange={(v) => patchPortal({ lyricEffects: v })} label="Portal lyric effects" />
          </Row>
          <Row label="Camera zoom on bursts" hint="Maximum extra zoom when a major section opens. Set to zero for a still lens.">
            <Slider
              label="Portal camera zoom on bursts"
              value={p.cameraZoom}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchPortal({ cameraZoom: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
        </Card>
      </div>

      <Card title="What to expect">
        <p className="card-note">
          Portal is monochrome in this version: generated visuals are white light on pure black. The album art in the song panel keeps its own colour.
          There are no planets or recognizable objects, and ordinary beats do not trigger big flashes. Bursts are reserved for transitions into a
          high-energy section, with a long cooldown. If fullscreen is refused by Windows, the app shows an error and leaves everything unchanged.
        </p>
        <p className="card-note">
          Portal runs independently. While it is open, ambient lighting, the minimal line and lyrics are hidden but not changed. Leaving Portal restores
          whichever of them were on. Playback continues throughout.
        </p>
      </Card>

      {confirming && (
        <PortalConfirmDialog
          onCancel={() => setConfirming(false)}
          onConfirmed={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
