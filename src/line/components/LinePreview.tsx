import { useEffect, useRef } from "react";
import { MinimalLineRenderer } from "../renderer/minimalLineRenderer";
import { resizeLineCanvas } from "../canvas";
import { resolveReducedMotion } from "../motion";
import { useAppState } from "../../state/AppState";
import { lineFrameState } from "./LineOverlay";

/**
 * In-app preview of the liquid Line. It uses the same renderer and settings as
 * the desktop overlay, with enabled forced on so the controls can be adjusted
 * before switching the overlay on.
 */
export function LinePreview() {
  const { settings, accent } = useAppState();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef(settings);
  const accentRef = useRef(accent);
  settingsRef.current = settings;
  accentRef.current = accent;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const renderer = new MinimalLineRenderer();
    let raf = 0;
    let dirty = true;
    let fit = { scaleX: 1, scaleY: 1 };
    let cssW = 1;
    let cssH = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      fit = resizeLineCanvas(canvas, cssW, cssH, 1600);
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
    const motionQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    resize();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (dirty) resize();
      const s = settingsRef.current;
      const reduced = resolveReducedMotion(s.line.motion, motionQuery?.matches ?? false);
      const state = lineFrameState(s, accentRef.current, reduced, true);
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
    <div className="line-preview">
      <canvas ref={canvasRef} className="line-canvas" aria-hidden="true" />
    </div>
  );
}
