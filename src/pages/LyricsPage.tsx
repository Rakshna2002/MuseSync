import { useAppState } from "../state/AppState";
import { api } from "../shared/api";
import { trackKey, type LyricsMode } from "../shared/types";
import { useLyrics } from "../lyrics/useLyrics";
import { LyricsView } from "../lyrics/components/LyricsView";
import { Card, ColorField, Row, Segmented, Select, Slider, Toggle } from "../components/ui";

const fonts = ["Segoe UI", "Georgia", "Consolas", "Arial", "Trebuchet MS", "Verdana", "Impact"];

const modeDescriptions: Record<LyricsMode, string> = {
  readable: "Plain, high-legibility lyric text with slow transitions and a dark backing for easy reading.",
  blend: "Readable lyric text over a lighter layer of lyric-driven scenery.",
  narrative: "Kinetic typography inside a full animated scene driven by mood, lyric motifs and speakers.",
};

export function LyricsPage() {
  const { settings, session, palette, displays, patchLyrics, update, refreshDisplays } = useAppState();
  const l = settings.lyrics;
  const key = trackKey(session);
  const hasTrack = !!session.title;
  const localPath = hasTrack ? settings.lrcAssociations[key] : undefined;
  const state = useLyrics({ title: session.title, artist: session.artist, album: session.album, durationMs: session.durationMs }, settings);

  const chooseLrc = async () => {
    if (!hasTrack) return;
    const path = await api.pickLrcFile();
    if (!path) return;
    update((s) => ({ ...s, lrcAssociations: { ...s.lrcAssociations, [key]: path } }));
  };
  const clearLrc = () => {
    update((s) => {
      const next = { ...s.lrcAssociations };
      delete next[key];
      return { ...s, lrcAssociations: next };
    });
  };
  const nudge = (delta: number) => patchLyrics({ offsetMs: Math.max(-15000, Math.min(15000, l.offsetMs + delta)) });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Lyrics</h1>
          <p>Floating, synchronised lyrics that can stay plain or become a narrative scene.</p>
        </div>
        <div className="head-badges">
          <span className="head-switch">
            <span>{l.enabled ? "On" : "Off"}</span>
            <Toggle checked={l.enabled} onChange={(v) => patchLyrics({ enabled: v })} label="Enable lyrics" />
          </span>
        </div>
      </header>

      <Card title="Preview" subtitle={hasTrack ? `${session.artist ?? "Unknown artist"} — ${session.title}` : "No track from the media session yet."}>
        <div className="lyrics-preview" data-mode={l.mode}>
          <LyricsView state={state} settings={settings} palette={palette} preview />
        </div>
      </Card>

      <Card title="Presentation" subtitle={modeDescriptions[l.mode]}>
        <Row label="Mode" hint="Readable = clear text. Blend = text + light imagery. Narrative = full scene + stylised text.">
          <Segmented
            value={l.mode}
            onChange={(v) => patchLyrics({ mode: v })}
            options={[
              { value: "readable", label: "Readable" },
              { value: "blend", label: "Blend" },
              { value: "narrative", label: "Narrative" },
            ]}
          />
        </Row>
        <Row label="Strength" hint="From subtle fades to dramatic motion, glow and scene response.">
          <Slider
            label="Lyrics strength"
            value={l.animation}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patchLyrics({ animation: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
        </Row>
        <Row label="Album art influence" hint="On narrative scenes: 100% follows the cover palette, 0% uses colours derived from the lyric's mood.">
          <Slider
            label="Lyrics album art influence"
            value={l.artInfluence}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => patchLyrics({ artInfluence: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
        </Row>
        <Row label="High contrast" hint="Adds a strong dark backing behind lyric text so it stays readable over bright scenes.">
          <Toggle checked={l.highContrast} onChange={(v) => patchLyrics({ highContrast: v })} label="High contrast lyrics" />
        </Row>
        <p className="card-note">
          Scenes come from local lyric analysis: line mood sets the colour tone, keywords pick motifs (for example love, storm, a haunted house or a
          battle), and explicit “Name:” labels or quoted lines become two speaking figures. Lines with no motif use neutral abstract shapes. Both modes
          stay on the same playback clock.
        </p>
      </Card>

      <div className="grid-2">
        <Card title="Lyrics source" subtitle="Local LRC files always win over online results for the same track.">
          <Row label="Online lookup" hint="Search LRCLIB when no local file is linked.">
            <Toggle checked={l.onlineLookup} onChange={(v) => patchLyrics({ onlineLookup: v })} label="Online lookup" />
          </Row>
          <Row label="Local LRC file" hint={localPath ? localPath : hasTrack ? "No local file linked to this track." : "Play a track first."}>
            <div className="inline-controls">
              <button type="button" className="btn" onClick={() => void chooseLrc()} disabled={!hasTrack}>
                Choose LRC…
              </button>
              {localPath && (
                <button type="button" className="btn ghost" onClick={clearLrc}>
                  Clear link
                </button>
              )}
            </div>
          </Row>
          <p className="card-note" data-status={state.status}>
            {state.message || "—"}
          </p>
          {Object.keys(settings.lrcAssociations).length > 0 && (
            <div className="assoc-list">
              <small>Linked tracks</small>
              {Object.entries(settings.lrcAssociations).map(([k, p]) => (
                <div key={k} className="assoc-item">
                  <span title={p}>{k.replace("|", " — ")}</span>
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() =>
                      update((s) => {
                        const next = { ...s.lrcAssociations };
                        delete next[k];
                        return { ...s, lrcAssociations: next };
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Timing" subtitle="Line timing is used when no word timestamps exist. Toggling lyrics off and on resumes at the current line.">
          <Row label="Timing offset" hint="Positive values show lyrics earlier.">
            <div className="offset-wrap">
              <Slider value={l.offsetMs} min={-3000} max={3000} step={10} onChange={(v) => patchLyrics({ offsetMs: v })} format={(v) => `${v > 0 ? "+" : ""}${Math.round(v)} ms`} />
              <div className="btn-row">
                <button type="button" className="btn tiny" onClick={() => nudge(-100)}>
                  −100
                </button>
                <button type="button" className="btn tiny" onClick={() => nudge(100)}>
                  +100
                </button>
                <button type="button" className="btn tiny ghost" onClick={() => patchLyrics({ offsetMs: 0 })}>
                  Reset
                </button>
              </div>
            </div>
          </Row>
          <Row label="Show next line" hint="Visible in Kinetic, Minimal and Karaoke.">
            <Toggle checked={l.showNextLine} onChange={(v) => patchLyrics({ showNextLine: v })} label="Show next line" />
          </Row>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Typography">
          <Row label="Style" hint="Word highlighting uses real word timestamps; otherwise it sweeps smoothly across the line.">
            <Segmented
              value={l.style}
              onChange={(v) => patchLyrics({ style: v })}
              options={[
                { value: "kinetic", label: "Kinetic" },
                { value: "minimal", label: "Minimal" },
                { value: "karaoke", label: "Karaoke" },
              ]}
            />
          </Row>
          <Row label="Font">
            <Select value={l.fontFamily} onChange={(v) => patchLyrics({ fontFamily: v })} options={fonts.map((f) => ({ value: f, label: f }))} />
          </Row>
          <Row label="Font size">
            <Slider value={l.fontSize} min={18} max={120} step={1} onChange={(v) => patchLyrics({ fontSize: v })} format={(v) => `${Math.round(v)} px`} />
          </Row>
          <Row label="Overlay opacity">
            <Slider value={l.opacity} min={0.1} max={1} step={0.01} onChange={(v) => patchLyrics({ opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
          </Row>
        </Card>

        <Card title="Layout and colour">
          <Row label="Position">
            <Segmented
              value={l.position}
              onChange={(v) => patchLyrics({ position: v })}
              options={[
                { value: "top", label: "Top" },
                { value: "center", label: "Center" },
                { value: "bottom", label: "Bottom" },
              ]}
            />
          </Row>
          <Row label="Alignment">
            <Segmented
              value={l.alignment}
              onChange={(v) => patchLyrics({ alignment: v })}
              options={[
                { value: "left", label: "Left" },
                { value: "center", label: "Center" },
                { value: "right", label: "Right" },
              ]}
            />
          </Row>
          <Row label="Text colour">
            <ColorField value={l.textColor} onChange={(v) => patchLyrics({ textColor: v })} />
          </Row>
          <Row label="Highlight colour">
            <ColorField value={l.highlightColor} onChange={(v) => patchLyrics({ highlightColor: v })} />
          </Row>
          <Row label="Display">
            <div className="inline-controls">
              <Select
                value={l.display ?? "auto"}
                onChange={(v) => patchLyrics({ display: v === "auto" ? null : v })}
                options={[{ value: "auto", label: "Primary display" }, ...displays.map((d) => ({ value: d.id, label: `${d.name} (${d.width}×${d.height})` }))]}
              />
              <button type="button" className="btn ghost" onClick={refreshDisplays}>
                Refresh
              </button>
            </div>
          </Row>
          <Row label="Always on top">
            <Toggle checked={l.alwaysOnTop} onChange={(v) => patchLyrics({ alwaysOnTop: v })} label="Always on top" />
          </Row>
          <Row label="Click-through" hint="Keep on so the overlay never blocks clicks.">
            <Toggle checked={l.clickThrough} onChange={(v) => patchLyrics({ clickThrough: v })} label="Click-through" />
          </Row>
          {!l.clickThrough && <p className="warn-note">Click-through is off. The lyrics overlay can block mouse input. Use the tray menu to disable lyrics.</p>}
        </Card>
      </div>
    </div>
  );
}
