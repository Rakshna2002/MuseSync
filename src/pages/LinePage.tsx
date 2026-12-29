import { useState } from "react";
import { useAppState } from "../state/AppState";
import { Badge, Card, ColorField, Row, Segmented, Select, Slider, Toggle } from "../components/ui";
import { LinePreview } from "../line/components/LinePreview";
import { StageConfirmDialog } from "../line/components/StageConfirmDialog";
import { contrastHint, normalizeHex, resolveLinePalette } from "../line/color";
import type { EdgeVisual, StageKind } from "../shared/types";

export function LinePage() {
  const { settings, accent, displays, patchLine, setEdgeVisual, refreshDisplays } = useAppState();
  const l = settings.line;
  const palette = resolveLinePalette(accent, l.colorMode, l.customColor);
  const edgeVisual: EdgeVisual = l.enabled ? "line" : settings.ambient.enabled ? "ambient" : "off";
  const [confirming, setConfirming] = useState<StageKind | null>(null);
  const customValue = normalizeHex(l.customColor) ?? "#7c5cff";

  return (
    <div className="page line-page">
      <header className="page-head">
        <div>
          <h1>Line</h1>
          <p>One continuous liquid ribbon that follows the screen edge. It works as a click-through desktop overlay or as a fullscreen Black or Colour Stage.</p>
        </div>
        <div className="head-badges">
          <Badge tone={l.enabled ? "on" : "neutral"}>
            {l.enabled ? "Desktop Line on" : settings.ambient.enabled ? "Ambient edge on" : "Edge off"}
          </Badge>
        </div>
      </header>

      <Card
        title="Preview"
        subtitle="A small preview of the desktop Line. It follows the same settings and reacts to system audio."
        className="line-preview-card"
      >
        <LinePreview />
      </Card>

      <div className="grid-2">
        <Card title="Edge visual" subtitle="Choose what is drawn on the desktop screen edge. Only one edge visual can run at a time.">
          <Row
            label="Edge visual"
            hint={
              edgeVisual === "line"
                ? "Line is drawn on the desktop edge as a transparent, click-through overlay."
                : edgeVisual === "ambient"
                  ? "Ambient light is using the screen edge. Choosing Line switches the ambient overlay off."
                  : "No desktop edge visual is drawn. Stage buttons below still work."
            }
          >
            <Segmented
              value={edgeVisual}
              onChange={(v) => setEdgeVisual(v)}
              options={[
                { value: "off", label: "Off" },
                { value: "ambient", label: "Ambient" },
                { value: "line", label: "Line" },
              ]}
            />
          </Row>
          <p className="card-note">
            Off fades the ribbon out and leaves the edge clear. Enabling Line switches ambient lighting off, and enabling ambient lighting switches
            Line off, so the two never draw at the same time. Lyrics are independent of the edge visual.
          </p>
        </Card>

        <Card title="Fullscreen stages" subtitle="Black Stage and Colour Stage reuse the same Line motion, audio response and current track.">
          <div className="stage-entry-actions">
            <button type="button" className="btn stage-entry-btn stage-entry-black" onClick={() => setConfirming("black")}>
              <span className="stage-entry-swatch stage-entry-swatch-black" aria-hidden="true" />
              <span>
                <strong>Enter Black Stage</strong>
                <small>True black fullscreen with the Line edge, artwork and tracker</small>
              </span>
            </button>
            <button type="button" className="btn stage-entry-btn stage-entry-colour" onClick={() => setConfirming("colour")}>
              <span className="stage-entry-swatch stage-entry-swatch-colour" aria-hidden="true" />
              <span>
                <strong>Enter Colour Stage</strong>
                <small>Cover-colour fullscreen with the same Line edge, artwork and tracker</small>
              </span>
            </button>
          </div>
          <p className="card-note">
            A stage can be entered whether the desktop edge visual is Off, Ambient or Line. The stage always uses the cover accent when artwork is
            available, even if desktop Line uses a custom colour. Without artwork it uses your configured Line colour. Each stage asks for
            confirmation first.
          </p>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Colour" subtitle="Auto takes a vivid swatch from the album cover. Custom keeps your chosen colour for the desktop Line.">
          <Row
            label="Colour mode"
            hint={
              l.colorMode === "auto"
                ? "Auto picks a vivid colour actually present in the current cover. Monochrome covers give a luminous neutral."
                : "Custom keeps your chosen colour for every song on the desktop Line."
            }
          >
            <Segmented
              value={l.colorMode}
              onChange={(v) => patchLine({ colorMode: v })}
              options={[
                { value: "auto", label: "Auto (cover accent)" },
                { value: "custom", label: "Custom" },
              ]}
            />
          </Row>
          <Row
            label="Choose custom colour"
            hint="Opens the colour picker. Picking a colour switches the desktop Line to Custom. Reset to Auto returns to the cover accent; your pick is kept for later."
          >
            <div className="inline-controls">
              <ColorField value={customValue} onChange={(v) => patchLine({ customColor: v, colorMode: "custom" })} label="Choose custom colour" />
              {l.colorMode === "custom" && (
                <button type="button" className="btn ghost" onClick={() => patchLine({ colorMode: "auto" })}>
                  Reset to Auto
                </button>
              )}
            </div>
          </Row>
          <div className="line-color-readout">
            <div className="line-swatch-pair">
              <span className="line-swatch" style={{ background: palette.rawHex }} title={`Source ${palette.rawHex}`} />
              <span className="line-swatch-arrow" aria-hidden="true">
                →
              </span>
              <span
                className="line-swatch line-swatch-glow"
                style={{ background: palette.hex, boxShadow: `0 0 20px ${palette.hex}` }}
                title={`Line colour ${palette.hex}`}
              />
            </div>
            <div className="line-color-text">
              <strong>{palette.hex.toUpperCase()}</strong>
              <small>{contrastHint(palette)}</small>
            </div>
          </div>
          <p className="card-note">
            Auto uses k-means colour clustering on the cover and favours saturated, visible swatches while keeping their hue. Dark or muted picks are
            lifted to meet a 4.5:1 contrast target against the dark overlay, so the ribbon stays visible. Monochrome covers give a luminous neutral
            instead of an unrelated colour. When no usable artwork exists, the Line uses the configured Line colour. Cover changes ease from the old
            accent to the new one instead of flashing.
          </p>
        </Card>

        <Card title="Audio" subtitle="The ribbon reacts to the default Windows playback device through local WASAPI loopback.">
          <Row label="Audio reactive" hint="Off: the ribbon keeps flowing, but beats, swells and impact brakes do not react to sound.">
            <Toggle checked={l.reactivity} onChange={(v) => patchLine({ reactivity: v })} label="Audio reactive" />
          </Row>
          <Row
            label="Audio sensitivity"
            hint={
              l.reactivity
                ? "Scales how strongly beats and impacts swell the ribbon and open the short inner strand."
                : "Turn on Audio reactive to use this."
            }
          >
            <Slider
              label="Audio sensitivity"
              value={l.sensitivity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchLine({ sensitivity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row
            label="Motion"
            hint="Auto follows the Windows reduced-motion setting. Gentle slows travel and suppresses beat splits and impact accents on both the desktop Line and the stages. Full always animates."
          >
            <Segmented
              value={l.motion}
              onChange={(v) => patchLine({ motion: v })}
              options={[
                { value: "auto", label: "Auto" },
                { value: "full", label: "Full" },
                { value: "gentle", label: "Gentle" },
              ]}
            />
          </Row>
          <p className="card-note">
            Quiet or paused audio gives a shorter body near the two-corner minimum, narrow swells and a very slow drift. Energy lengthens and widens
            the body and quickens travel. Beats add a short pulse and a small strand that rejoins. Strong impacts brake forward movement for about
            0.9 seconds to roughly 35% pace, then ease back up. Impacts never reverse the ribbon or jump it to the opposite side.
          </p>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Shape and motion" subtitle="The ribbon is one connected, tapered liquid body attached to the display edge.">
          <Row label="Direction" hint="Direction stays fixed until you change it here. Impacts only slow the forward pace.">
            <Segmented
              value={l.direction}
              onChange={(v) => patchLine({ direction: v })}
              options={[
                { value: "cw", label: "Clockwise" },
                { value: "ccw", label: "Counterclockwise" },
              ]}
            />
          </Row>
          <Row label="Extra reach beyond two corners" hint="Adds reach on top of the two-corner minimum. The ribbon always spans more than half the perimeter, up to about 79%.">
            <Slider
              label="Extra reach beyond two corners"
              value={l.reach}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchLine({ reach: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <Row label="Thickness" hint="Base width of the liquid body. Beats add a brief swell on top.">
            <Slider
              label="Thickness"
              value={l.thickness}
              min={1}
              max={10}
              step={0.5}
              onChange={(v) => patchLine({ thickness: v })}
              format={(v) => `${v.toFixed(1)} px`}
            />
          </Row>
          <Row label="Speed" hint="Forward travel pace around the perimeter.">
            <Slider
              label="Speed"
              value={l.speed}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchLine({ speed: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
        </Card>

        <Card title="Light and intensity" subtitle="Layered fills: a translucent halo, a saturated main body and a brighter inner layer of the same hue.">
          <Row label="Glow" hint="Size of the soft outer halo and bloom.">
            <Slider
              label="Glow"
              value={l.glowRadius}
              min={0}
              max={64}
              step={1}
              onChange={(v) => patchLine({ glowRadius: v })}
              format={(v) => `${Math.round(v)} px`}
            />
          </Row>
          <Row label="Intensity" hint="Overall brightness and presence of the ribbon and its halo.">
            <Slider
              label="Intensity"
              value={l.intensity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchLine({ intensity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Row>
          <p className="card-note">
            The outer skin stays flush with the screen edge, including around rounded corners. The inner skin travels in soft waves, with a local
            crest and tapers at the head and tail. The body is never a closed rectangle, four fixed bars, detached balls or evenly spaced copies.
          </p>
        </Card>
      </div>

      <Card title="Desktop overlay window">
        <Row label="Display" hint="The desktop Line overlay covers this monitor.">
          <div className="inline-controls">
            <Select
              value={l.display ?? "auto"}
              onChange={(v) => patchLine({ display: v === "auto" ? null : v })}
              options={[{ value: "auto", label: "Primary display" }, ...displays.map((d) => ({ value: d.id, label: `${d.name} (${d.width}×${d.height})` }))]}
            />
            <button type="button" className="btn ghost" onClick={refreshDisplays}>
              Refresh
            </button>
          </div>
        </Row>
        <Row label="Always on top" hint="Keep the desktop Line above other windows.">
          <Toggle checked={l.alwaysOnTop} onChange={(v) => patchLine({ alwaysOnTop: v })} label="Line always on top" />
        </Row>
        <Row label="Click-through" hint="Lets mouse clicks reach Windows, tabs and the taskbar. The stage is always clickable while it is open.">
          <Toggle checked={l.clickThrough} onChange={(v) => patchLine({ clickThrough: v })} label="Line click-through" />
        </Row>
        {!l.clickThrough && !l.enabled && (
          <p className="card-note">The desktop Line is off, so the overlay stays fully transparent and does not block input.</p>
        )}
        {!l.clickThrough && l.enabled && (
          <p className="warn-note">Click-through is off. With always-on-top on, the desktop Line overlay can block mouse input. Turn click-through back on or switch the edge visual off.</p>
        )}
        <p className="card-note">
          Entering a stage does not change these settings, your chosen edge visual, lyric visibility or saved colour preferences. Leaving the stage
          restores the desktop overlays and main window exactly as they were.
        </p>
      </Card>

      {confirming && (
        <StageConfirmDialog
          kind={confirming}
          onCancel={() => setConfirming(null)}
          onConfirmed={() => setConfirming(null)}
        />
      )}
    </div>
  );
}
