import { useEffect, useRef } from "react";
import { audioBus } from "../shared/audioBus";

/** Live level meter driven by the audio bus without React re-renders. */
export function AudioMeter({ bars = 32, height = 44 }: { bars?: number; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const values = useRef<number[]>(new Array(bars).fill(0));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = canvas.clientWidth || 320;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(height * dpr);
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const arr = values.current;
      arr.shift();
      arr.push(audioBus.level);
      const bw = w / bars;
      for (let i = 0; i < bars; i++) {
        const v = arr[arr.length - 1 - ((i * 3) % bars)] * (0.55 + 0.45 * Math.sin((i / bars) * Math.PI));
        const bh = Math.max(2 * dpr, v * h);
        const x = i * bw;
        const y = (h - bh) / 2;
        const grad = ctx.createLinearGradient(0, y, 0, y + bh);
        grad.addColorStop(0, "rgba(124,92,255,0.95)");
        grad.addColorStop(1, "rgba(25,227,192,0.95)");
        ctx.fillStyle = grad;
        ctx.globalAlpha = 0.25 + 0.75 * v;
        const r = Math.min(bw * 0.35, 3 * dpr);
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x + bw * 0.15, y, bw * 0.7, bh, r);
        else ctx.rect(x + bw * 0.15, y, bw * 0.7, bh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bars, height]);

  return <canvas ref={canvasRef} className="audio-meter" style={{ height }} />;
}

/** Live spectrum bars (6 frequency bands) for the Home page. */
export function BandBars() {
  const refs = useRef<Array<HTMLDivElement | null>>([]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      for (let i = 0; i < 6; i++) {
        const el = refs.current[i];
        if (el) el.style.transform = `scaleY(${Math.max(0.04, audioBus.bands[i] ?? 0).toFixed(3)})`;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const names = ["Sub", "Bass", "Low-mid", "Mid", "High-mid", "Treble"];
  return (
    <div className="band-bars">
      {names.map((n, i) => (
        <div className="band" key={n}>
          <div className="band-track">
            <div className="band-fill" ref={(el) => { refs.current[i] = el; }} />
          </div>
          <span>{n}</span>
        </div>
      ))}
    </div>
  );
}
