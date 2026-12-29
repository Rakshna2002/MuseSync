import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useAppState } from "../../state/AppState";
import { buildStageBackgroundCss, normalizeStageSwatch, stageAccentFor, stageLayout, stageSwatchesFor } from "../stage";
import { resolveLinePalette } from "../color";
import { clock, positionNow } from "../../shared/playback";
import { toHex } from "../../shared/color";
import type { StageKind } from "../../shared/types";
import { formatDuration } from "../../hooks/useAudioActive";

function useViewport(): { width: number; height: number } {
  const [size, setSize] = useState(() => ({
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
    height: typeof window === "undefined" ? 720 : window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    onResize();
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

/**
 * Cached cover-derived backdrop. It sits behind the Line canvas, so the ribbon
 * stays above the Colour Stage field while the card, tracker and text sit above
 * the ribbon. Black Stage always resolves to true black.
 */
export function StageBackdrop({ kind }: { kind: StageKind }) {
  const { settings, accent, stageSwatches, artworkUrl } = useAppState();
  const { width, height } = useViewport();
  const artworkAvailable = !!artworkUrl;
  const resolvedAccent = stageAccentFor(artworkAvailable, accent, settings.line);
  const background = buildStageBackgroundCss(kind, artworkAvailable, stageSwatches, resolvedAccent, width, height);
  return (
    <div
      className={`line-stage-backdrop ${kind === "black" ? "is-black" : "is-colour"}`}
      style={{ background }}
      aria-hidden="true"
    />
  );
}

interface StageSceneProps {
  kind: StageKind;
  onExit: () => void;
  /** Close the whole app (not just the stage). Rejects when closing fails. */
  onQuit: () => Promise<void>;
  error?: string;
}

/**
 * UI layer of the fullscreen stage: layered artwork card, progress tracker,
 * track information and exit affordance. The edge ribbon is drawn by the shared
 * Line canvas underneath; this layer never draws equalizer bars.
 */
export function StageScene({ kind, onExit, onQuit, error = "" }: StageSceneProps) {
  const { settings, session, accent, stageSwatches, artworkUrl } = useAppState();
  const [quitting, setQuitting] = useState(false);
  const { width, height } = useViewport();
  const l = settings.line;
  const { artSize, edgeInset, metaWidth } = stageLayout(width, height, l);
  const artworkAvailable = !!artworkUrl;
  const resolvedAccent = stageAccentFor(artworkAvailable, accent, l);
  const { swatches } = stageSwatchesFor(artworkAvailable, stageSwatches, resolvedAccent);
  const primary = normalizeStageSwatch(swatches[0], "primary");
  const secondary = normalizeStageSwatch(swatches[1], "secondary");
  const tintA = toHex(primary);
  const tintB = toHex(secondary);
  const accentHex = resolveLinePalette(resolvedAccent, "auto", l.customColor).hex;

  const fillRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const totalRef = useRef<HTMLSpanElement>(null);

  const title = session.title?.trim() || "System audio";
  const artist = session.artist?.trim() || (session.title ? "Unknown artist" : "Waiting for track details");

  const handleQuit = () => {
    if (quitting) return;
    setQuitting(true);
    onQuit().catch(() => setQuitting(false));
  };

  // Keyboard exit: Esc, plain Ctrl, and Ctrl+G all return to the desktop.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onExit();
        return;
      }
      if (event.key === "Control" && !event.altKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        onExit();
        return;
      }
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === "g") {
        event.preventDefault();
        onExit();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onExit]);

  // Progress tracker follows real media position at display rate. Without a
  // media position or duration it stays at the base with placeholder times.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const fill = fillRef.current;
      if (!fill) return;
      const duration = clock.durationMs;
      const known = clock.hasMediaPosition && Number.isFinite(duration) && duration > 0;
      if (known) {
        const position = Math.max(0, Math.min(duration, positionNow()));
        fill.style.transform = `scaleX(${(position / duration).toFixed(4)})`;
        if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(position);
        if (totalRef.current) totalRef.current.textContent = formatDuration(duration);
      } else {
        fill.style.transform = "scaleX(0)";
        if (elapsedRef.current) elapsedRef.current.textContent = "--:--";
        if (totalRef.current) totalRef.current.textContent = "--:--";
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      className={`line-stage line-stage-${kind}`}
      style={
        {
          "--stage-art": `${artSize}px`,
          "--stage-edge": `${edgeInset}px`,
          "--stage-meta-w": `${metaWidth}px`,
          "--stage-accent": accentHex,
          "--stage-swatch-a": tintA,
          "--stage-swatch-b": tintB,
        } as CSSProperties
      }
    >
      <div className="line-stage-main">
        <div className="stage-art-wrap" style={{ width: artSize, height: artSize }}>
          <div className="stage-art-layer stage-art-layer-3" aria-hidden="true" />
          <div className="stage-art-layer stage-art-layer-2" aria-hidden="true" />
          <div className="stage-art-layer stage-art-layer-1" aria-hidden="true" />
          <div className="stage-art-card">
            {artworkUrl ? (
              <img src={artworkUrl} alt={session.album ? `Album artwork: ${session.album}` : "Album artwork"} draggable={false} />
            ) : (
              <div className="stage-art-placeholder" role="img" aria-label="AuraSync artwork placeholder">
                <span className="stage-placeholder-mark" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <strong>AuraSync</strong>
                <small>No album artwork</small>
              </div>
            )}
          </div>
        </div>

        <div className="stage-tracker" aria-label="Playback progress">
          <div className="stage-tracker-rail">
            <div ref={fillRef} className="stage-tracker-fill" />
          </div>
          <div className="stage-tracker-times">
            <span ref={elapsedRef}>--:--</span>
            <span ref={totalRef}>--:--</span>
          </div>
        </div>
      </div>

      <div className="stage-meta">
        <strong className="stage-title" title={title}>
          {title}
        </strong>
        <span className="stage-artist" title={artist}>
          {artist}
        </span>
      </div>

      <div className="stage-controls">
        <button
          type="button"
          className="stage-exit"
          onClick={onExit}
          title="Exit stage (Esc, Ctrl or Ctrl+G)"
          aria-label="Exit stage"
        >
          <span>Exit stage</span>
          <kbd>Esc</kbd>
        </button>
        <button
          type="button"
          className="stage-close"
          onClick={handleQuit}
          disabled={quitting}
          title="Close MuseSync and exit the app"
          aria-label="Close MuseSync and exit the app"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>

      {error && (
        <p className="stage-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
