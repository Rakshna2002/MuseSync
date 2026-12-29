import { useEffect, useRef } from "react";
import { AmbientRenderer } from "../renderer/ambientRenderer";
import { audioDerivedPalette } from "../renderer/audioPalette";
import { useAppState } from "../../state/AppState";
import { blendPalettes, hexToRgb } from "../../shared/color";
import { DEFAULT_PALETTE } from "../../shared/types";

/** Full-screen transparent overlay window that draws the edge lighting. */
export function AmbientOverlay() {
  const { settings, palette } = useAppState();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef(settings);
  const paletteRef = useRef(palette);
  settingsRef.current = settings;
  paletteRef.current = palette;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const renderer = new AmbientRenderer();
    let raf = 0;
    let lastResize = 0;
    let lastNow = 0;
    let visualClock = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const scale = Math.min(1, 1280 / Math.max(cssW, 1));
      const nw = Math.max(2, Math.round(cssW * scale));
      const nh = Math.max(2, Math.round(cssH * scale));
      if (canvas.width !== nw || canvas.height !== nh) {
        canvas.width = nw;
        canvas.height = nh;
      }
      return scale;
    };

    let scale = resize();
    const onResize = () => {
      scale = resize();
    };
    window.addEventListener("resize", onResize);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = lastNow === 0 ? 0 : Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;

      const s = settingsRef.current;
      if (now - lastResize > 1000) {
        lastResize = now;
        scale = resize();
      }
      const paused = s.general.paused;
      if (!paused) visualClock += dt;
      const enabled = s.ambient.enabled;

      // Update even while disabled so the engine can fade out smoothly and keep
      // its smoothing state ready for a clean fade-in when it is enabled again.
      renderer.update(now, paused, s.audio.enabled, enabled);
      if (renderer.getVisibility() <= 0.002) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      const album = (paletteRef.current.length >= 2 ? paletteRef.current : DEFAULT_PALETTE).map(hexToRgb);
      let colors = album;
      if (s.ambient.colorMode === "manual") {
        const c1 = hexToRgb(s.ambient.manualColor1);
        const c2 = hexToRgb(s.ambient.manualColor2);
        colors = [c1, c2, c2];
      } else {
        // Blend the album palette with a palette derived from the audio signal.
        // At 100% the art palette wins; at 0% the lights follow the audio only.
        const fromAudio = audioDerivedPalette(visualClock * 1000, renderer.getCentroid(), renderer.getLevel());
        colors = blendPalettes(album, fromAudio, s.ambient.artInfluence);
      }

      renderer.draw(ctx, canvas.width, canvas.height, {
        theme: s.ambient.theme,
        colors,
        brightness: s.ambient.brightness,
        thickness: s.ambient.thickness,
        opacity: s.ambient.opacity,
        intensity: s.ambient.intensity,
        scale,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} className="ambient-canvas" aria-hidden="true" />;
}
