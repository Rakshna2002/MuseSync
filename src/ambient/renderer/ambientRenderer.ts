import { rgba, samplePalette, type Rgb } from "../../shared/color";
import { audioBus } from "../../shared/audioBus";
import { musicEvents, type SectionLevel } from "../../shared/eventBus";
import type { AmbientTheme } from "../../shared/types";

export interface AmbientVisualOptions {
  theme: AmbientTheme;
  colors: Rgb[];
  brightness: number;
  thickness: number; // CSS pixels
  opacity: number;
  intensity: number; // 0..1
  scale: number; // canvas px per CSS px
}

interface Ring {
  born: number;
  colorIndex: number;
}

const TAU = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Deterministic pseudo-random value for a particle seed. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Canvas renderer for the ambient edge-lighting themes.
 * Runs at display refresh rate and reads the shared audio bus, so it never
 * causes React re-renders. It also subscribes to the shared event bus for
 * bar and section cues.
 */
export class AmbientRenderer {
  private phase = 0;
  private time = 0;
  private lastT = 0;
  private level = 0;
  private bands = new Float32Array(6);
  private bass = 0;
  private treble = 0;
  private centroid = 0;
  private lastBeatCount = 0;
  private beatEnv = 0;
  private barEnv = 0;
  private sectionLevel: SectionLevel = 1;
  private sectionEnv = 1;
  private rings: Ring[] = [];
  private ringSeq = 0;
  private active = false;
  private visibility = 0;
  private idleRingAt = 0;
  private unsubscribers: Array<() => void> = [];

  constructor() {
    this.unsubscribers.push(
      musicEvents.on("section", (e) => {
        this.sectionLevel = e.level;
        this.sectionEnv = 1;
      }),
      musicEvents.on("bar", () => {
        this.barEnv = 1;
      }),
    );
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
  }

  /**
   * Advances smoothing, the fade envelope and the render clock.
   * Toggling the engine off fades "visibility" to zero; toggling it back on
   * fades in at the current audio state without resetting the effect.
   */
  update(now: number, paused: boolean, audioEnabled: boolean, enabled: boolean): void {
    const rawDt = this.lastT === 0 ? 0 : (now - this.lastT) / 1000;
    const dt = clamp(rawDt, 0, 0.1);
    this.lastT = now;

    // Ease the engine in/out of composition. Driven by wall time so that a fade
    // can finish even when visualisation is paused.
    const visTarget = enabled ? 1 : 0;
    const tau = enabled ? 0.3 : 0.45;
    this.visibility += (visTarget - this.visibility) * (1 - Math.exp(-dt / tau));
    if (Math.abs(visTarget - this.visibility) < 0.002) this.visibility = visTarget;

    if (!paused) {
      // Audio features, phase and envelopes freeze while paused. Only the
      // engine fade envelope above keeps moving, so toggling off still fades.
      const targetLevel = audioEnabled ? audioBus.level : 0;
      this.level += (targetLevel - this.level) * Math.min(1, dt * 7);
      for (let i = 0; i < 6; i++) {
        const target = audioEnabled ? (audioBus.bands[i] ?? 0) : 0;
        this.bands[i] += (target - this.bands[i]) * Math.min(1, dt * 10);
      }
      this.bass += ((audioEnabled ? audioBus.bass : 0) - this.bass) * Math.min(1, dt * 11);
      this.treble += ((audioEnabled ? audioBus.treble : 0) - this.treble) * Math.min(1, dt * 11);
      this.centroid += ((audioEnabled ? audioBus.centroid : 0) - this.centroid) * Math.min(1, dt * 5);
      this.active = audioBus.active && audioEnabled;
      this.time += dt;
      this.phase += dt * 0.55;
      this.beatEnv *= Math.exp(-dt / 0.24);
      this.barEnv *= Math.exp(-dt / 0.4);
      this.sectionEnv += (1 - this.sectionEnv) * Math.min(1, dt * 1.8);
    }

    // Beat triggers. Skip accumulated beats while paused or faded out so that
    // re-enabling never fires a backlog of rings.
    if (!enabled || paused || !audioEnabled) {
      this.lastBeatCount = audioBus.beatCount;
    } else if (audioBus.beatCount !== this.lastBeatCount) {
      const newBeats = Math.min(2, Math.max(1, audioBus.beatCount - this.lastBeatCount));
      this.lastBeatCount = audioBus.beatCount;
      this.beatEnv = Math.min(1, this.beatEnv + 0.85);
      for (let i = 0; i < newBeats; i++) {
        this.rings.push({ born: this.time - (newBeats - 1 - i) * 0.05, colorIndex: this.ringSeq++ % 3 });
      }
    }
    while (this.rings.length > 10) this.rings.shift();

    // A slow idle ring keeps the Pulse theme alive during quiet passages.
    if (enabled && !paused && this.rings.length === 0 && this.time - this.idleRingAt > 1.8) {
      this.idleRingAt = this.time;
      this.rings.push({ born: this.time, colorIndex: this.ringSeq++ % 3 });
    }
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, o: AmbientVisualOptions): void {
    ctx.clearRect(0, 0, w, h);
    if (w < 2 || h < 2 || this.visibility <= 0.002) return;

    const fallback: Rgb = { r: 124, g: 92, b: 255 };
    let palette = o.colors.length >= 2 ? o.colors : [...o.colors, fallback];
    palette = palette.length >= 2 ? palette : [fallback, { r: 25, g: 227, b: 192 }];

    const sectionBoost = 0.86 + 0.08 * this.sectionLevel + 0.08 * this.sectionEnv;
    const energy = clamp((0.24 + 0.76 * this.level) * (0.48 + 0.52 * o.intensity) * sectionBoost * (this.active ? 1 : 0.72), 0, 1.4);
    const bright = o.brightness * o.opacity * this.visibility;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    if (o.theme === "spectrum") this.drawSpectrum(ctx, w, h, palette, o, bright, energy);
    else if (o.theme === "pulse") this.drawPulse(ctx, w, h, palette, o, bright, energy);
    else if (o.theme === "aurora") {
      this.drawAurora(ctx, w, h, palette, o, bright, energy);
      this.drawSparkles(ctx, w, h, palette, o, bright, energy);
    } else {
      this.drawAdaptive(ctx, w, h, palette, o, bright, energy);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- Adaptive

  /**
   * Continuous, song-specific mode. Blends drifting blooms, frequency weighted
   * edge light, bar ripples and treble sparkles. Sections change the balance
   * gradually instead of switching a fixed preset.
   */
  private drawAdaptive(ctx: CanvasRenderingContext2D, w: number, h: number, palette: Rgb[], o: AmbientVisualOptions, bright: number, energy: number): void {
    const thick = o.thickness * o.scale;
    const deep = clamp(energy, 0, 1.2);

    // 1. Slow blooms whose position follows spectral brightness.
    const bloomCount = 4;
    for (let i = 0; i < bloomCount; i++) {
      const col = samplePalette(palette, i / (bloomCount - 1));
      const ang = this.phase * (0.1 + 0.16 * o.intensity) + (i / bloomCount) * TAU;
      const cx = w * (0.5 + 0.4 * Math.cos(ang) + 0.08 * (this.centroid - 0.5) * (i % 2 === 0 ? 1 : -1));
      const cy = h * (0.5 + 0.38 * Math.sin(ang * 0.9 + i));
      const radius = Math.max(w, h) * (0.26 + 0.1 * this.bass + 0.06 * this.sectionEnv + 0.035 * Math.sin(this.phase * 1.2 + i));
      // Keep the wash light so the centre stays calm and the rim light reads.
      const alpha = (0.055 + 0.15 * deep + 0.045 * this.sectionEnv) * bright;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      g.addColorStop(0, rgba(col, alpha));
      g.addColorStop(0.45, rgba(col, alpha * 0.5));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Edge glow: low frequencies widen it, bars add a gentle sweep.
    const pulse = 1 + 0.16 * this.beatEnv + 0.22 * this.bass + 0.08 * Math.sin(this.phase * 2);
    const edgeRadius = Math.max(thick * 2.2, 40) * pulse * (0.92 + 0.13 * this.sectionEnv);
    const edgeAlpha = (0.2 + 0.48 * deep + 0.12 * this.sectionEnv) * bright;
    const edges: Array<[number, number, number]> = [
      [w / 2, -edgeRadius * 0.35, 0],
      [w / 2, h + edgeRadius * 0.35, 1],
      [-edgeRadius * 0.35, h / 2, 2],
      [w + edgeRadius * 0.35, h / 2, 0.5],
    ];
    for (const [cx, cy, p] of edges) {
      const col = samplePalette(palette, p + 0.12 * Math.sin(this.phase * 0.3));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, edgeRadius * 2.15);
      g.addColorStop(0, rgba(col, edgeAlpha));
      g.addColorStop(0.35, rgba(col, edgeAlpha * 0.55));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. Frequency bars layered softly. They become clearer in higher sections.
    ctx.save();
    ctx.globalAlpha = clamp(0.12 + 0.1 * this.sectionLevel + 0.22 * this.barEnv, 0, 0.5);
    this.drawSpectrum(ctx, w, h, palette, o, bright, energy * 0.9, true);
    ctx.restore();

    // 4. Beat halos ripple inward from the edges. In calm sections they are faint.
    ctx.save();
    ctx.globalAlpha = clamp(0.14 + 0.16 * this.sectionLevel + 0.22 * this.beatEnv, 0, 0.56);
    this.drawPulse(ctx, w, h, palette, o, bright, energy, true);
    ctx.restore();

    // 5. Treble sparkles sit in the foreground.
    this.drawSparkles(ctx, w, h, palette, o, bright, energy);
  }

  // ---------------------------------------------------------------- Aurora
  private drawAurora(ctx: CanvasRenderingContext2D, w: number, h: number, palette: Rgb[], o: AmbientVisualOptions, bright: number, energy: number): void {
    const thick = o.thickness * o.scale;
    const maxDim = Math.max(w, h);
    const drift = this.phase * (0.12 + 0.22 * o.intensity);

    // Soft colour blobs that travel slowly around the screen.
    for (let i = 0; i < 3; i++) {
      const col = samplePalette(palette, i / 2);
      const ang = drift + (i / 3) * TAU;
      const cx = w * (0.5 + 0.4 * Math.cos(ang));
      const cy = h * (0.5 + 0.4 * Math.sin(ang));
      const radius = maxDim * (0.42 + 0.16 * this.bass + 0.05 * Math.sin(this.phase * 1.3 + i));
      const alpha = (0.16 + 0.34 * energy) * bright;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      g.addColorStop(0, rgba(col, alpha));
      g.addColorStop(0.45, rgba(col, alpha * 0.55));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // Edge-hugging glow that follows the beat.
    const pulse = 1 + 0.12 * this.beatEnv + 0.2 * this.bass;
    const edgeRadius = Math.max(thick * 2.4, 40) * pulse;
    const edgeAlpha = (0.22 + 0.5 * energy) * bright;
    const edges: Array<[number, number]> = [
      [w / 2, -edgeRadius * 0.35],
      [w / 2, h + edgeRadius * 0.35],
      [-edgeRadius * 0.35, h / 2],
      [w + edgeRadius * 0.35, h / 2],
    ];
    edges.forEach(([cx, cy], idx) => {
      const col = samplePalette(palette, idx / 3);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, edgeRadius * 2.1);
      g.addColorStop(0, rgba(col, edgeAlpha));
      g.addColorStop(0.35, rgba(col, edgeAlpha * 0.55));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });

    // Corner accents.
    const corners: Array<[number, number, number]> = [
      [0, 0, 0],
      [w, 0, 1],
      [w, h, 2],
      [0, h, 1],
    ];
    for (const [cx, cy, ci] of corners) {
      const col = samplePalette(palette, ci / 2);
      const r = thick * (1.9 + 0.5 * this.treble);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, rgba(col, (0.2 + 0.35 * energy) * bright));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  // ------------------------------------------------------------ Sparkles
  private drawSparkles(ctx: CanvasRenderingContext2D, w: number, h: number, palette: Rgb[], o: AmbientVisualOptions, bright: number, energy: number): void {
    const count = 26;
    const boost = (0.22 + 0.9 * this.treble) * (0.3 + 0.7 * o.intensity) * bright;
    if (boost <= 0.01) return;
    for (let i = 0; i < count; i++) {
      const sx = hash(i + 1);
      const sy = hash(i + 19);
      const speed = 0.35 + hash(i + 41) * 0.8;
      const twinkle = 0.45 + 0.55 * Math.sin(this.phase * (2 + speed) + i * 2.1);
      const x = (((sx + this.time * 0.012 * speed * (i % 2 === 0 ? 1 : -1)) % 1) + 1) % 1 * w;
      const y = (((sy - this.time * 0.009 * speed) % 1) + 1) % 1 * h;
      const radius = (0.7 + 2.1 * hash(i + 73)) * (0.65 + 0.65 * o.scale) * (0.8 + 0.4 * this.treble);
      const alpha = clamp(boost * twinkle * (0.4 + 0.6 * hash(i + 97)) * (0.6 + 0.4 * energy), 0, 0.85);
      const col = samplePalette(palette, hash(i + 131));
      ctx.fillStyle = rgba(col, alpha);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
    }
  }

  // ---------------------------------------------------------------- Spectrum
  private drawSpectrum(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: Rgb[],
    o: AmbientVisualOptions,
    bright: number,
    energy: number,
    soft = false,
  ): void {
    const thick = o.thickness * o.scale;
    const bars = soft ? 36 : 48;
    const shade = (f: number, alpha: number): string => rgba(samplePalette(palette, f), alpha);
    const bandAt = (f: number): number => {
      const pos = Math.max(0, Math.min(1, f)) * 5;
      const i0 = Math.floor(pos);
      const i1 = Math.min(5, i0 + 1);
      const k = pos - i0;
      const a = this.bands[i0] ?? 0;
      const b = this.bands[i1] ?? 0;
      return a + (b - a) * k;
    };
    const valueAt = (i: number, n: number): number => {
      // Bass at the centre of each edge, treble at the ends.
      const dist = Math.abs(i / (n - 1) - 0.5) * 2; // 0 centre .. 1 ends
      const f = Math.pow(dist, 0.9);
      const v = bandAt(f);
      const shimmer = 0.9 + 0.1 * Math.sin(this.phase * 4 + i * 1.9);
      return Math.min(1, v * shimmer * (0.75 + 0.35 * energy));
    };

    // Horizontal edges (top and bottom).
    const bwX = w / bars;
    for (let i = 0; i < bars; i++) {
      const v = valueAt(i, bars);
      const len = Math.max(1, thick * (0.2 + 1.3 * v) * (soft ? 0.85 : 1));
      const f = Math.pow(Math.abs(i / (bars - 1) - 0.5) * 2, 0.9);
      const alpha = (0.32 + 0.6 * v) * bright * clamp(energy, 0.15, 1.2);
      let g = ctx.createLinearGradient(0, h, 0, h - len);
      g.addColorStop(0, shade(f, alpha));
      g.addColorStop(1, shade(f, 0));
      ctx.fillStyle = g;
      ctx.fillRect(i * bwX, h - len, bwX + 0.6, len);
      g = ctx.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, shade(f, alpha));
      g.addColorStop(1, shade(f, 0));
      ctx.fillStyle = g;
      ctx.fillRect(i * bwX, 0, bwX + 0.6, len);
    }

    // Vertical edges (left and right).
    const bwY = h / bars;
    for (let i = 0; i < bars; i++) {
      const v = valueAt(i, bars);
      const len = Math.max(1, thick * (0.2 + 1.3 * v) * (soft ? 0.85 : 1));
      const f = Math.pow(Math.abs(i / (bars - 1) - 0.5) * 2, 0.9);
      const alpha = (0.32 + 0.6 * v) * bright * clamp(energy, 0.15, 1.2);
      let g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, shade(f, alpha));
      g.addColorStop(1, shade(f, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, i * bwY, len, bwY + 0.6);
      g = ctx.createLinearGradient(w, 0, w - len, 0);
      g.addColorStop(0, shade(f, alpha));
      g.addColorStop(1, shade(f, 0));
      ctx.fillStyle = g;
      ctx.fillRect(w - len, i * bwY, len, bwY + 0.6);
    }

    // Soft bloom line on the edges so the frame reads as one continuous glow.
    const glowAlpha = (0.2 + 0.35 * this.bass) * bright * clamp(energy, 0.15, 1.2);
    const edge = Math.max(2, thick * 0.08);
    ctx.fillStyle = rgba(samplePalette(palette, 0.5), glowAlpha);
    ctx.fillRect(0, 0, w, edge);
    ctx.fillRect(0, h - edge, w, edge);
    ctx.fillRect(0, 0, edge, h);
    ctx.fillRect(w - edge, 0, edge, h);
  }

  // ---------------------------------------------------------------- Pulse
  private drawPulse(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    palette: Rgb[],
    o: AmbientVisualOptions,
    bright: number,
    energy: number,
    soft = false,
  ): void {
    const thick = o.thickness * o.scale;
    const life = 1500 - 800 * o.intensity;
    const survivors: Ring[] = [];
    for (const ring of this.rings) {
      const age = this.time - ring.born;
      const p = age / life;
      if (p < 0 || p >= 1.25) continue;
      survivors.push(ring);
      if (p < 0) continue;
      const q = Math.min(1, p);
      const inset = q * thick * (soft ? 1.3 : 2.2);
      const fade = Math.pow(1 - q, 2.2);
      const col = palette[ring.colorIndex % palette.length];
      const alpha = Math.max(0, fade * (0.35 + 0.75 * energy) * bright * (soft ? 0.55 : 1));
      const lineW = Math.max(1.2, thick * 0.11 * (1 - q * 0.65));
      ctx.strokeStyle = rgba(col, alpha);
      ctx.lineWidth = lineW;
      ctx.shadowBlur = thick * (soft ? 0.25 : 0.55) * (1 - q * 0.5);
      ctx.shadowColor = rgba(col, Math.min(1, alpha * 1.2));
      const r = Math.min(w, h) * 0.04;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(inset, inset, Math.max(0, w - inset * 2), Math.max(0, h - inset * 2), r + inset * 0.12);
      } else {
        ctx.rect(inset, inset, Math.max(0, w - inset * 2), Math.max(0, h - inset * 2));
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
    this.rings = survivors;

    // Continuous edge gradient whose brightness follows bass and treble.
    const baseAlpha = (0.14 + 0.42 * this.bass + 0.1 * this.beatEnv) * bright * (0.4 + 0.6 * clamp(energy, 0.15, 1.2));
    const c1 = samplePalette(palette, (Math.sin(this.phase * 0.6) + 1) / 2);
    const c2 = samplePalette(palette, (Math.cos(this.phase * 0.45 + 1) + 1) / 2);
    const edgeLen = Math.max(24, thick * 1.5);
    const edges: Array<() => CanvasGradient> = [
      () => {
        const g = ctx.createLinearGradient(0, 0, 0, edgeLen);
        g.addColorStop(0, rgba(c1, baseAlpha));
        g.addColorStop(1, rgba(c1, 0));
        return g;
      },
      () => {
        const g = ctx.createLinearGradient(0, h, 0, h - edgeLen);
        g.addColorStop(0, rgba(c2, baseAlpha));
        g.addColorStop(1, rgba(c2, 0));
        return g;
      },
      () => {
        const g = ctx.createLinearGradient(0, 0, edgeLen, 0);
        g.addColorStop(0, rgba(c2, baseAlpha));
        g.addColorStop(1, rgba(c2, 0));
        return g;
      },
      () => {
        const g = ctx.createLinearGradient(w, 0, w - edgeLen, 0);
        g.addColorStop(0, rgba(c1, baseAlpha));
        g.addColorStop(1, rgba(c1, 0));
        return g;
      },
    ];
    for (const make of edges) {
      ctx.fillStyle = make();
      ctx.fillRect(0, 0, w, h);
    }
  }

  /** Current fade envelope, 0..1. */
  getVisibility(): number {
    return this.visibility;
  }

  /** Current visual level, exposed for diagnostics and palette selection. */
  getLevel(): number {
    return this.level;
  }

  /** Smoothed spectral centroid, exposed for audio-derived palette selection. */
  getCentroid(): number {
    return this.centroid;
  }
}
