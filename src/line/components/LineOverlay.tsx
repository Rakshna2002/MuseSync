import { useCallback, useEffect, useRef, useState } from "react";
import { api, safeListen } from "../../shared/api";
import type { StageKind, StageMode } from "../../shared/types";
import { MinimalLineRenderer, type LineFrameState } from "../renderer/minimalLineRenderer";
import { resolveLinePalette } from "../color";
import { stageAccentFor } from "../stage";
import { resizeLineCanvas } from "../canvas";
import { resolveReducedMotion } from "../motion";
import { useAppState } from "../../state/AppState";
import { StageBackdrop, StageScene } from "./StageScene";

export function lineFrameState(
  settings: ReturnType<typeof useAppState>["settings"],
  accent: string,
  reducedMotion: boolean,
  enabledOverride?: boolean,
  stageKind: StageMode = null,
  artworkAvailable = false,
): LineFrameState {
  const l = settings.line;
  // A fullscreen stage always uses the cover accent when real artwork exists,
  // even if the desktop Line is set to a custom colour. Without artwork it uses
  // the configured Line colour instead of inventing an album colour.
  const accentSource = stageKind ? stageAccentFor(artworkAvailable, accent, l) : accent;
  const palette = resolveLinePalette(accentSource, stageKind ? "auto" : l.colorMode, l.customColor);
  return {
    enabled: enabledOverride ?? l.enabled,
    paused: settings.general.paused,
    audioEnabled: settings.audio.enabled,
    reducedMotion,
    intensity: l.intensity,
    thickness: l.thickness,
    glowRadius: l.glowRadius,
    speed: l.speed,
    reach: l.reach,
    sensitivity: l.sensitivity,
    reactivity: l.reactivity,
    direction: l.direction,
    palette,
  };
}

interface LineOverlayProps {
  /** Direct preview route (#/stage/black or #/stage/colour). Native windows leave this undefined. */
  initialStage?: StageKind | null;
}

/**
 * Full-screen transparent overlay window that draws the liquid Line. When a
 * fullscreen stage is active, the same renderer keeps running above the stage
 * backdrop while the artwork, tracker and metadata are layered over it.
 */
export function LineOverlay({ initialStage = null }: LineOverlayProps) {
  const { settings, accent, artworkUrl } = useAppState();
  const [stage, setStage] = useState<StageMode>(initialStage);
  const [stageError, setStageError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef(settings);
  const accentRef = useRef(accent);
  const artworkRef = useRef(artworkUrl);
  const stageRef = useRef<StageMode>(stage);
  settingsRef.current = settings;
  accentRef.current = accent;
  artworkRef.current = artworkUrl;
  stageRef.current = stage;

  // Native stage lifecycle: the Rust host emits line-stage with the stage kind
  // on entry and null on exit. get_line_stage covers a window that was created
  // while a stage was already active.
  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];
    void safeListen<StageKind | null>("line-stage", (payload) => {
      if (!alive) return;
      if (payload === "black" || payload === "colour") {
        setStage(payload);
        setStageError("");
      } else if (payload === null) {
        setStage(null);
        setStageError("");
      }
    }).then((u) => unlisteners.push(u));
    if (!initialStage) {
      void api.getLineStage().then((kind) => {
        if (!alive) return;
        if (kind === "black" || kind === "colour") setStage(kind);
      });
    }
    return () => {
      alive = false;
      for (const u of unlisteners) u();
    };
  }, [initialStage]);

  const handleExit = useCallback(() => {
    if (initialStage) {
      // Browser preview has no native window host. Return to the normal app.
      window.location.href = `${window.location.pathname}${window.location.search}`;
      return;
    }
    void api
      .exitStage()
      .then(() => {
        setStage(null);
        setStageError("");
      })
      .catch((err) => {
        setStageError(err instanceof Error ? err.message : String(err));
      });
  }, [initialStage]);

  // The × close control quits the whole app, not only the stage. Exit stage
  // stays the separate route back to the desktop overlays.
  const handleQuit = useCallback(async () => {
    if (initialStage) {
      const message = "Close MuseSync is available only in the desktop app.";
      setStageError(message);
      throw new Error(message);
    }
    try {
      await api.quitApp();
    } catch (err) {
      setStageError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }, [initialStage]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const renderer = new MinimalLineRenderer();
    let raf = 0;
    let lastResize = 0;
    let dirty = true;
    let fit = { scaleX: 1, scaleY: 1 };
    let cssW = 1;
    let cssH = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      fit = resizeLineCanvas(canvas, cssW, cssH, 1920);
      dirty = false;
    };

    const onResize = () => {
      dirty = true;
    };
    window.addEventListener("resize", onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      ro.observe(canvas);
    }

    // Read the media query every frame so OS reduced-motion changes apply at once.
    const motionQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

    resize();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const s = settingsRef.current;
      if (dirty || now - lastResize > 1000) {
        lastResize = now;
        resize();
      }
      const systemReduced = motionQuery?.matches ?? false;
      const reduced = resolveReducedMotion(s.line.motion, systemReduced);
      const activeStage = stageRef.current;
      const state = lineFrameState(
        s,
        accentRef.current,
        reduced,
        activeStage ? true : undefined,
        activeStage,
        !!artworkRef.current,
      );

      renderer.update(now, state);
      ctx.setTransform(fit.scaleX, 0, 0, fit.scaleY, 0, 0);
      if (renderer.getVisibility() <= 0.002) {
        ctx.clearRect(0, 0, cssW, cssH);
        return;
      }
      renderer.draw(ctx, cssW, cssH, state);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      renderer.dispose();
    };
  }, []);

  return (
    <div className={`line-host ${stage ? `line-host-stage line-host-${stage}` : ""}`}>
      {stage && <StageBackdrop kind={stage} />}
      <canvas ref={canvasRef} className="line-canvas" aria-hidden="true" />
      {stage && <StageScene kind={stage} onExit={handleExit} onQuit={handleQuit} error={stageError} />}
    </div>
  );
}
