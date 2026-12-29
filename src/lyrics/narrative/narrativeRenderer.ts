import { audioBus } from "../../shared/audioBus";
import { blendPalettes, hslToRgb, mixRgb, rgba, type Rgb } from "../../shared/color";
import type { SectionLevel } from "../../shared/eventBus";
import type { LyricsMode } from "../../shared/types";
import type { LyricMotif, LyricScenePlan } from "./semantics";

export interface NarrativeDrawOptions {
  plan: LyricScenePlan | null;
  mode: LyricsMode;
  palette: string[];
  artInfluence: number;
  strength: number;
  sectionLevel: SectionLevel;
  /** True while the visualisation is paused; the scene freezes. */
  paused: boolean;
}

interface Env {
  time: number;
  phase: number;
  level: number;
  bass: number;
  treble: number;
  beat: number;
  section: SectionLevel;
  sim: number;
}

const TAU = Math.PI * 2;
const DARK: Rgb = { r: 7, g: 8, b: 16 };

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function parsePalette(hexes: string[]): Rgb[] {
  const parsed = hexes
    .slice(0, 3)
    .map((h) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
      if (!m) return null;
      const n = parseInt(m[1], 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } as Rgb;
    })
    .filter((c): c is Rgb => c !== null);
  if (parsed.length >= 2) return parsed;
  return [
    { r: 124, g: 92, b: 255 },
    { r: 25, g: 227, b: 192 },
    { r: 255, g: 95, b: 162 },
  ];
}

/** Colours that express the line's sentiment before album art is blended in. */
export function feelingPalette(valence: number): Rgb[] {
  if (valence >= 0.12) {
    const v = clamp(valence, 0, 1);
    return [hslToRgb(38 - 14 * v, 0.78, 0.62), hslToRgb(346 - 10 * v, 0.72, 0.64), hslToRgb(54, 0.72, 0.58)];
  }
  if (valence <= -0.12) {
    const v = clamp(-valence, 0, 1);
    return [hslToRgb(224 + 24 * v, 0.52, 0.42), hslToRgb(266, 0.46, 0.46), hslToRgb(196, 0.42, 0.44)];
  }
  return [hslToRgb(258, 0.56, 0.56), hslToRgb(190, 0.55, 0.54), hslToRgb(322, 0.5, 0.56)];
}

/** Album influence 1 = cover palette, 0 = sentiment-derived palette. */
export function narrativePalette(plan: LyricScenePlan, album: Rgb[], artInfluence: number): Rgb[] {
  const feeling = feelingPalette(plan.valence);
  const base = blendPalettes(album, feeling, clamp(artInfluence, 0, 1));
  // Sad lines are deeper and darker; happy lines lift a little.
  return base.map((c) => mixRgb(c, DARK, plan.valence < 0 ? 0.18 : 0.04));
}

/**
 * Procedural narrative stage drawn behind the lyrics. It only uses shapes that
 * match the line's detected motif, sentiment palette and speakers, so imagery
 * stays grounded in the lyric text.
 */
export class NarrativeRenderer {
  private lastT = 0;
  private time = 0;
  private phase = 0;
  private level = 0;
  private bass = 0;
  private treble = 0;
  private beat = 0;
  private lastBeatCount = 0;
  private lastPlanIndex = -1;
  private currentPlan: LyricScenePlan | null = null;
  private previousPlan: LyricScenePlan | null = null;
  private transition = 1;

  resetScene(): void {
    this.lastPlanIndex = -1;
    this.currentPlan = null;
    this.previousPlan = null;
    this.transition = 1;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, now: number, o: NarrativeDrawOptions): void {
    const dt = this.lastT === 0 ? 0 : clamp((now - this.lastT) / 1000, 0, 0.1);
    this.lastT = now;

    const beatDelta = audioBus.beatCount - this.lastBeatCount;
    this.lastBeatCount = audioBus.beatCount;
    if (!o.paused) {
      this.time += dt;
      this.phase += dt * (0.35 + 0.65 * o.strength);
      this.level += (audioBus.level - this.level) * Math.min(1, dt * 6);
      this.bass += (audioBus.bass - this.bass) * Math.min(1, dt * 9);
      this.treble += (audioBus.treble - this.treble) * Math.min(1, dt * 9);
      this.beat *= Math.exp(-dt / 0.24);
      if (beatDelta > 0) this.beat = Math.min(1, 0.75 + 0.12 * Math.min(3, beatDelta));
    }

    const plan = o.plan;
    ctx.clearRect(0, 0, w, h);
    if (!plan || o.mode === "readable" || w < 2 || h < 2) return;

    if (plan.index !== this.lastPlanIndex) {
      this.previousPlan = this.currentPlan;
      this.currentPlan = plan;
      this.lastPlanIndex = plan.index;
      this.transition = this.previousPlan ? 0 : 1;
      // A beat accent on the first line of a new scene feels like a cut.
      this.beat = Math.max(this.beat, 0.35);
    }
    if (this.currentPlan) this.currentPlan = plan;
    if (!o.paused && this.transition < 1) {
      this.transition = Math.min(1, this.transition + dt / (0.5 + 0.35 * (1 - o.strength)));
    }
    const k = this.transition;
    const album = parsePalette(o.palette);

    if (this.previousPlan && k < 1) {
      this.drawPlan(ctx, this.previousPlan, w, h, o, album, (1 - k) * 0.95, 0);
    }
    this.drawPlan(ctx, plan, w, h, o, album, k, 1);
  }

  private env(o: NarrativeDrawOptions, sim: number, sectionOffset: number): Env {
    return {
      time: this.time + sectionOffset * 0.7,
      phase: this.phase + sectionOffset * 1.3,
      level: this.level,
      bass: this.bass,
      treble: this.treble,
      beat: this.beat,
      section: o.sectionLevel,
      sim,
    };
  }

  private drawPlan(ctx: CanvasRenderingContext2D, plan: LyricScenePlan, w: number, h: number, o: NarrativeDrawOptions, album: Rgb[], alpha: number, sectionOffset: number): void {
    if (alpha <= 0.004) return;
    const pal = narrativePalette(plan, album, o.artInfluence);
    const env = this.env(o, Math.min(w, h), sectionOffset);
    const cinematic = o.mode === "narrative" ? 1 : 0.52;
    ctx.save();
    ctx.globalAlpha = clamp(alpha * cinematic, 0, 1);
    this.drawBackdrop(ctx, w, h, pal, plan, env);
    this.drawDust(ctx, w, h, pal, env);
    if (plan.motif !== "none") {
      this.drawMotif(ctx, plan.motif, w, h, pal, env, plan.motifStrength);
    } else {
      this.drawAbstract(ctx, w, h, pal, env);
    }
    if (plan.dialogue && plan.speakerIndex >= 0) {
      this.drawSpeakers(ctx, w, h, pal, plan, env, o.mode === "narrative");
    }
    ctx.restore();
  }

  // --------------------------------------------------------------- Backdrop

  private drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], plan: LyricScenePlan, env: Env): void {
    const depth = 0.7 + 0.15 * env.section + 0.12 * env.level;
    const top = mixRgb(DARK, pal[0], 0.1 + 0.06 * depth);
    const bottom = mixRgb(DARK, pal[0], 0.36 + 0.12 * env.level + (plan.valence < 0 ? -0.06 : 0.05));
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgba(top, 0.9 * depth));
    g.addColorStop(0.52, rgba(mixRgb(top, bottom, 0.5), 0.84 * depth));
    g.addColorStop(1, rgba(bottom, 0.94 * depth));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Slow, large colour fields: warmer and lighter for positive lines.
    const spots: Array<[number, number, number, number]> = [
      [0.24 + 0.08 * Math.sin(env.phase * 0.3), 0.34, 0.52, 0],
      [0.76, 0.42 + 0.08 * Math.cos(env.phase * 0.24), 0.44, 1],
      [0.5 + 0.15 * Math.sin(env.phase * 0.18 + 1), 0.72, 0.5, 2],
    ];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const [fx, fy, fr, idx] of spots) {
      const cx = fx * w;
      const cy = fy * h;
      const radius = fr * Math.max(w, h) * (0.8 + 0.16 * env.bass + 0.08 * env.level);
      const col = pal[idx % pal.length];
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      glow.addColorStop(0, rgba(col, 0.2 + 0.16 * env.level + 0.07 * env.section));
      glow.addColorStop(0.55, rgba(col, 0.08 + 0.05 * env.bass));
      glow.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  private drawDust(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const n = 34;
    for (let i = 0; i < n; i++) {
      const speed = 0.2 + hash(i + 7) * 0.5;
      const x = (((hash(i + 1) + env.time * 0.006 * speed) % 1) + 1) % 1 * w;
      const y = (((hash(i + 21) - env.time * 0.012 * speed) % 1) + 1) % 1 * h;
      const r = (0.8 + 2.0 * hash(i + 44)) * (env.sim / 800) * (0.8 + 0.5 * env.treble);
      const a = (0.1 + 0.2 * hash(i + 67) + 0.3 * env.treble) * (0.55 + 0.25 * env.section);
      ctx.fillStyle = rgba(pal[i % pal.length], clamp(a, 0, 0.6));
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.5, r), 0, TAU);
      ctx.fill();
    }
  }

  // ---------------------------------------------------------------- Speakers

  private drawSpeakers(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], plan: LyricScenePlan, env: Env, strong: boolean): void {
    const sim = env.sim;
    const r = clamp(sim * 0.052, 20, 58);
    const y = h * 0.56;
    const xs = [w * 0.16, w * 0.84];
    for (let side = 0; side < 2; side++) {
      const active = plan.speakerIndex === side;
      const col = pal[side % pal.length];
      const cx = xs[side];
      const pulse = active ? 1 + 0.05 * Math.sin(env.phase * 5) + 0.08 * env.bass : 1;
      const bodyAlpha = active ? 0.92 : 0.38;
      const rr = r * pulse;

      // Halo behind the active speaker.
      if (active) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const halo = ctx.createRadialGradient(cx, y, rr * 0.3, cx, y, rr * (2.6 + 0.5 * env.beat));
        halo.addColorStop(0, rgba(col, 0.35 + 0.18 * env.beat));
        halo.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(cx - rr * 4, y - rr * 4, rr * 8, rr * 8);
        ctx.restore();
      }

      // Head and shoulders: two distinct, abstract voices.
      ctx.fillStyle = rgba(mixRgb(col, DARK, active ? 0.12 : 0.48), bodyAlpha);
      ctx.beginPath();
      ctx.arc(cx, y - rr * 0.35, rr * 0.58, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, y + rr * 0.98, rr * 1.18, rr * 0.88, 0, Math.PI, TAU);
      ctx.fill();

      if (active) {
        // Ripples move toward the centre, showing who is speaking.
        const dir = side === 0 ? 1 : -1;
        ctx.strokeStyle = rgba(col, 0.42);
        ctx.lineWidth = Math.max(1.4, sim * 0.0035);
        for (let i = 0; i < 3; i++) {
          const p = ((env.phase * 0.35 + i / 3) % 1 + 1) % 1;
          const rad = rr * (1.45 + p * 1.15);
          ctx.globalAlpha = (1 - p) * (0.55 + 0.3 * env.beat) * (strong ? 1 : 0.7);
          ctx.beginPath();
          const a0 = side === 0 ? -0.52 : Math.PI - 0.52;
          const a1 = side === 0 ? 0.52 : Math.PI + 0.52;
          ctx.arc(cx + dir * rr * 0.2, y - rr * 0.35, rad, a0, a1);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  // ------------------------------------------------------------------ Motifs

  private drawMotif(ctx: CanvasRenderingContext2D, motif: LyricMotif, w: number, h: number, pal: Rgb[], env: Env, strength: number): void {
    ctx.save();
    ctx.globalAlpha *= 0.55 + 0.45 * strength;
    switch (motif) {
      case "love":
        this.motifLove(ctx, w, h, pal, env);
        break;
      case "storm":
        this.motifStorm(ctx, w, h, pal, env);
        break;
      case "haunted":
        this.motifHaunted(ctx, w, h, pal, env);
        break;
      case "battle":
        this.motifBattle(ctx, w, h, pal, env);
        break;
      case "rain":
        this.motifRain(ctx, w, h, pal, env);
        break;
      case "night":
        this.motifNight(ctx, w, h, pal, env);
        break;
      case "fire":
        this.motifFire(ctx, w, h, pal, env);
        break;
      case "ocean":
        this.motifOcean(ctx, w, h, pal, env);
        break;
      case "city":
        this.motifCity(ctx, w, h, pal, env);
        break;
      case "flight":
        this.motifFlight(ctx, w, h, pal, env);
        break;
      case "celebration":
        this.motifCelebration(ctx, w, h, pal, env);
        break;
      default:
        this.drawAbstract(ctx, w, h, pal, env);
    }
    ctx.restore();
  }

  private heartPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.9);
    ctx.bezierCurveTo(cx - s * 1.25, cy + s * 0.1, cx - s * 1.0, cy - s * 0.95, cx, cy - s * 0.32);
    ctx.bezierCurveTo(cx + s * 1.0, cy - s * 0.95, cx + s * 1.25, cy + s * 0.1, cx, cy + s * 0.9);
    ctx.closePath();
  }

  private motifLove(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    const hearts: Array<[number, number, number, number]> = [
      [0.3, 0.36, 0.085, 0],
      [0.68, 0.3, 0.06, 1],
      [0.5, 0.52, 0.045, 2],
    ];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const [fx, fy, fs, ci] of hearts) {
      const cx = w * (fx + 0.02 * Math.sin(env.phase * 0.6 + ci));
      const cy = h * (fy + 0.025 * Math.sin(env.phase * 0.8 + ci * 2));
      const size = sim * fs * (1 + 0.12 * env.bass + 0.08 * Math.sin(env.phase * 2 + ci));
      const col = pal[ci % pal.length];
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 2.6);
      halo.addColorStop(0, rgba(col, 0.22 + 0.14 * env.level));
      halo.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(cx - size * 3, cy - size * 3, size * 6, size * 6);
      ctx.fillStyle = rgba(mixRgb(col, { r: 255, g: 255, b: 255 }, 0.18), 0.8);
      this.heartPath(ctx, cx, cy, size);
      ctx.fill();
    }
    ctx.restore();
  }

  private motifStorm(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    const dark = mixRgb(DARK, pal[1], 0.32);
    const cx = w * (0.5 + 0.05 * Math.sin(env.phase * 0.3));
    const cy = h * 0.28;
    // Cloud bank.
    ctx.fillStyle = rgba(dark, 0.85);
    for (let i = 0; i < 6; i++) {
      const bx = cx + (i - 2.5) * sim * 0.1;
      const by = cy + Math.sin(i * 1.7) * sim * 0.028;
      const br = sim * (0.075 + 0.03 * hash(i + 3));
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fill();
    }
    // Lightning flashes on treble / beat energy.
    const flash = clamp(0.25 + 0.75 * env.beat + 0.5 * env.treble, 0, 1);
    ctx.strokeStyle = rgba(mixRgb(pal[2], { r: 255, g: 255, b: 255 }, 0.55), 0.35 + 0.65 * flash);
    ctx.lineWidth = Math.max(2, sim * 0.007);
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx + sim * 0.04, cy + sim * 0.05);
    ctx.lineTo(cx - sim * 0.03, cy + sim * 0.15);
    ctx.lineTo(cx + sim * 0.02, cy + sim * 0.16);
    ctx.lineTo(cx - sim * 0.05, cy + sim * 0.27);
    ctx.stroke();
    // Rain streaks.
    ctx.strokeStyle = rgba(pal[1], 0.28);
    ctx.lineWidth = Math.max(1, sim * 0.0025);
    for (let i = 0; i < 38; i++) {
      const x = hash(i + 5) * w;
      const y = ((hash(i + 33) + env.time * (0.22 + hash(i + 9) * 0.16)) % 1) * h * 0.66;
      const len = sim * (0.025 + 0.03 * hash(i + 11));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.28, y + len);
      ctx.stroke();
    }
  }

  private motifHaunted(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    // Moon.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const mx = w * 0.74;
    const my = h * 0.23;
    const glow = ctx.createRadialGradient(mx, my, 0, mx, my, sim * 0.2);
    glow.addColorStop(0, rgba(pal[1], 0.32));
    glow.addColorStop(1, rgba(pal[1], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(mx - sim * 0.24, my - sim * 0.24, sim * 0.48, sim * 0.48);
    ctx.fillStyle = rgba(mixRgb(pal[1], { r: 255, g: 255, b: 255 }, 0.45), 0.78);
    ctx.beginPath();
    ctx.arc(mx, my, sim * 0.045, 0, TAU);
    ctx.fill();
    ctx.restore();

    const houseW = sim * 0.3;
    const houseH = sim * 0.2;
    const hx = w * 0.3;
    const hy = h * 0.52;
    ctx.fillStyle = rgba(mixRgb(DARK, pal[0], 0.2), 0.94);
    // Body and roof.
    ctx.fillRect(hx - houseW / 2, hy, houseW, houseH);
    ctx.beginPath();
    ctx.moveTo(hx - houseW * 0.62, hy + 2);
    ctx.lineTo(hx, hy - houseH * 0.72);
    ctx.lineTo(hx + houseW * 0.62, hy + 2);
    ctx.closePath();
    ctx.fill();
    // Chimney.
    ctx.fillRect(hx + houseW * 0.24, hy - houseH * 0.62, houseW * 0.12, houseH * 0.36);
    // Flickering windows.
    const flicker = 0.45 + 0.55 * Math.abs(Math.sin(env.time * (5.2 + env.treble * 5) + 0.5));
    const windowColor = mixRgb(pal[2], { r: 255, g: 206, b: 120 }, 0.65);
    ctx.fillStyle = rgba(windowColor, (0.35 + 0.65 * flicker) * (0.7 + 0.3 * env.beat));
    const ww = houseW * 0.14;
    const wh = houseH * 0.24;
    const winY = hy + houseH * 0.22;
    for (const wx of [hx - houseW * 0.28, hx + houseW * 0.14]) {
      ctx.fillRect(wx, winY, ww, wh);
    }
    // Door.
    ctx.fillStyle = rgba(mixRgb(DARK, pal[0], 0.08), 0.96);
    ctx.fillRect(hx - houseW * 0.07, hy + houseH * 0.58, houseW * 0.14, houseH * 0.42);
  }

  private motifBattle(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    const cx = w * 0.5;
    const cy = h * 0.4;
    const lean = Math.sin(env.phase * 1.8) * sim * 0.02;
    for (let side = 0; side < 2; side++) {
      const dir = side === 0 ? 1 : -1;
      const bx = cx + dir * sim * (0.22 - 0.03 * env.bass);
      const col = pal[side % pal.length];
      // Angular fighter silhouette.
      ctx.fillStyle = rgba(mixRgb(DARK, col, 0.35), 0.9);
      ctx.beginPath();
      ctx.moveTo(bx - dir * sim * 0.035, cy + sim * 0.16);
      ctx.lineTo(bx + dir * (sim * 0.02 + lean), cy - sim * 0.06);
      ctx.lineTo(bx + dir * sim * 0.08, cy - sim * 0.1);
      ctx.lineTo(bx + dir * sim * 0.03, cy + sim * 0.02);
      ctx.lineTo(bx + dir * sim * 0.08, cy + sim * 0.16);
      ctx.closePath();
      ctx.fill();
      // Head.
      ctx.beginPath();
      ctx.arc(bx + dir * (sim * 0.035 + lean), cy - sim * 0.13, sim * 0.032, 0, TAU);
      ctx.fill();
      // Blade.
      ctx.strokeStyle = rgba(mixRgb(col, { r: 255, g: 255, b: 255 }, 0.4), 0.75);
      ctx.lineWidth = Math.max(2, sim * 0.007);
      ctx.beginPath();
      ctx.moveTo(bx + dir * sim * 0.06, cy - sim * 0.03);
      ctx.lineTo(cx + dir * sim * (0.03 - 0.025 * Math.sin(env.phase * 2.2)), cy - sim * 0.17);
      ctx.stroke();
    }
    // Clash flash on the beat.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const flash = 0.2 + 0.8 * env.beat;
    const g = ctx.createRadialGradient(cx, cy - sim * 0.12, 0, cx, cy - sim * 0.12, sim * (0.08 + 0.06 * env.beat));
    g.addColorStop(0, rgba(mixRgb(pal[2], { r: 255, g: 255, b: 255 }, 0.5), 0.7 * flash));
    g.addColorStop(1, rgba(pal[2], 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - sim * 0.2, cy - sim * 0.32, sim * 0.4, sim * 0.4);
    ctx.strokeStyle = rgba({ r: 255, g: 245, b: 220 }, 0.55 * flash);
    ctx.lineWidth = Math.max(1.5, sim * 0.004);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + env.phase;
      const r0 = sim * (0.035 + 0.03 * env.beat);
      const r1 = sim * (0.085 + 0.06 * env.beat);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy - sim * 0.12 + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy - sim * 0.12 + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  private motifRain(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    ctx.strokeStyle = rgba(pal[1], 0.3 + 0.2 * env.level);
    ctx.lineWidth = Math.max(1, sim * 0.0028);
    for (let i = 0; i < 64; i++) {
      const x = hash(i + 2) * w;
      const speed = 0.3 + hash(i + 8) * 0.35;
      const y = (((hash(i + 37) + env.time * speed) % 1) * (h * 0.7));
      const len = sim * (0.035 + 0.05 * hash(i + 13));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.25, y + len);
      ctx.stroke();
    }
    // Puddle ripples.
    ctx.strokeStyle = rgba(pal[2], 0.25);
    for (let i = 0; i < 5; i++) {
      const cx = w * (0.14 + 0.18 * i);
      const cy = h * (0.56 + 0.035 * (i % 2));
      const p = ((env.phase * 0.22 + hash(i + 3)) % 1 + 1) % 1;
      ctx.globalAlpha = (1 - p) * 0.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, sim * (0.02 + 0.07 * p), sim * (0.005 + 0.018 * p), 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private motifNight(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    // Stars breathe and twinkle.
    for (let i = 0; i < 58; i++) {
      const x = hash(i + 4) * w;
      const y = hash(i + 28) * h * 0.7;
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(env.phase * (0.9 + hash(i + 7) * 1.6) + i));
      const size = sim * (0.0025 + 0.004 * hash(i + 18));
      ctx.fillStyle = rgba(mixRgb(pal[1], { r: 255, g: 255, b: 255 }, 0.55), (0.3 + 0.55 * tw) * (0.7 + 0.3 * env.section / 2));
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
    }
    // Moon and halo.
    const mx = w * 0.7;
    const my = h * 0.26;
    const mr = sim * 0.075 * (1 + 0.035 * env.bass);
    const halo = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.4);
    halo.addColorStop(0, rgba(pal[0], 0.32));
    halo.addColorStop(1, rgba(pal[0], 0));
    ctx.fillStyle = halo;
    ctx.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
    ctx.fillStyle = rgba(mixRgb(pal[0], { r: 255, g: 250, b: 235 }, 0.6), 0.9);
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Soft horizon.
    const g = ctx.createLinearGradient(0, h * 0.5, 0, h * 0.7);
    g.addColorStop(0, rgba(pal[2], 0));
    g.addColorStop(1, rgba(pal[2], 0.22));
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.5, w, h * 0.2);
  }

  private motifFire(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const baseY = h * 0.58;
    for (let i = 0; i < 5; i++) {
      const cx = w * (0.3 + i * 0.1);
      const height = sim * (0.14 + 0.07 * hash(i + 3)) * (0.75 + 0.35 * env.bass + 0.15 * env.section);
      const sway = Math.sin(env.phase * (2 + i * 0.3) + i) * sim * 0.028;
      const width = sim * (0.05 + 0.025 * hash(i + 9));
      const col = i % 2 === 0 ? pal[2] : pal[0];
      ctx.fillStyle = rgba(col, 0.42 + 0.18 * env.beat);
      ctx.beginPath();
      ctx.moveTo(cx - width, baseY);
      ctx.quadraticCurveTo(cx - width * 0.9, baseY - height * 0.45, cx + sway, baseY - height);
      ctx.quadraticCurveTo(cx + width * 0.9, baseY - height * 0.45, cx + width, baseY);
      ctx.closePath();
      ctx.fill();
      const glow = ctx.createRadialGradient(cx, baseY - height * 0.3, 0, cx, baseY - height * 0.3, height * 1.1);
      glow.addColorStop(0, rgba(col, 0.26));
      glow.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(cx - height * 1.2, baseY - height * 1.4, height * 2.4, height * 1.8);
    }
    ctx.restore();
  }

  private motifOcean(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    // Low sun/moon and reflection.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const sx = w * 0.68;
    const sy = h * 0.28;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, sim * 0.2);
    glow.addColorStop(0, rgba(pal[0], 0.4));
    glow.addColorStop(1, rgba(pal[0], 0));
    ctx.fillStyle = glow;
    ctx.fillRect(sx - sim * 0.24, sy - sim * 0.24, sim * 0.48, sim * 0.48);
    ctx.restore();

    const baseY = h * 0.42;
    const waves: Array<[number, number, number]> = [
      [0.0, 0.035, 0.0],
      [0.05, 0.03, 0.055],
      [0.1, 0.025, 0.08],
    ];
    waves.forEach(([offset, amp, alpha], idx) => {
      const col = pal[(idx + 1) % pal.length];
      ctx.fillStyle = rgba(mixRgb(col, DARK, 0.25), alpha + 0.35);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += Math.max(8, w / 64)) {
        const y = baseY + offset * h + Math.sin(x / sim * 11 + env.phase * (1 + idx * 0.35) + idx * 1.7) * sim * (amp + 0.02 * env.bass);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    });
  }

  private motifCity(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    const baseY = h * 0.59;
    const count = 11;
    const bw = w / count;
    for (let i = 0; i < count; i++) {
      const bh = sim * (0.1 + 0.26 * hash(i + 5));
      const bx = i * bw + bw * 0.08;
      const bwid = bw * 0.84;
      const col = pal[i % pal.length];
      ctx.fillStyle = rgba(mixRgb(DARK, col, 0.2), 0.86);
      ctx.fillRect(bx, baseY - bh, bwid, bh);
      // Lit windows.
      const cols = Math.max(2, Math.floor(bwid / (sim * 0.032)));
      const rows = Math.max(2, Math.floor(bh / (sim * 0.04)));
      const ww = bwid / cols;
      const wh = bh / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lit = hash(i * 37 + r * 11 + c * 5) > 0.48;
          if (!lit) continue;
          const flicker = 0.6 + 0.4 * Math.sin(env.phase * (0.6 + hash(i + r + c) * 1.4) + i + r);
          ctx.fillStyle = rgba(mixRgb(pal[2], { r: 255, g: 225, b: 160 }, 0.5), 0.4 + 0.4 * flicker);
          ctx.fillRect(bx + c * ww + ww * 0.24, baseY - bh + r * wh + wh * 0.24, ww * 0.5, wh * 0.5);
        }
      }
    }
    // Neon horizon line.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = rgba(pal[1], 0.18 + 0.12 * env.bass);
    ctx.fillRect(0, baseY - 2, w, 4);
    ctx.restore();
  }

  private motifFlight(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    // Soft cloud bands.
    ctx.fillStyle = rgba(pal[1], 0.14);
    for (const [fx, fy, s] of [[0.22, 0.26, 0.11], [0.76, 0.34, 0.14], [0.52, 0.62, 0.09]] as Array<[number, number, number]>) {
      for (let j = 0; j < 3; j++) {
        ctx.beginPath();
        ctx.ellipse(w * fx + (j - 1) * sim * s * 0.9, h * fy, sim * s, sim * s * 0.42, 0, 0, TAU);
        ctx.fill();
      }
    }
    // Birds glide across the sky; wing beats follow the treble.
    for (let i = 0; i < 7; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const p = ((env.time * (0.018 + 0.008 * hash(i + 3)) * dir + hash(i + 17)) % 1 + 1) % 1;
      const x = p * (w + 100) - 50;
      const y = h * (0.2 + 0.32 * hash(i + 29)) + Math.sin(env.phase * 0.8 + i) * sim * 0.025;
      const size = sim * (0.026 + 0.02 * hash(i + 41));
      const flap = Math.sin(env.phase * (3 + hash(i + 5) * 2) + i * 1.4) * (0.4 + 0.35 * env.treble);
      ctx.strokeStyle = rgba(mixRgb(pal[0], { r: 255, g: 255, b: 255 }, 0.28), 0.62);
      ctx.lineWidth = Math.max(1.5, sim * 0.004);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - size, y - size * flap);
      ctx.quadraticCurveTo(x - size * 0.35, y - size * (0.25 + flap), x, y);
      ctx.quadraticCurveTo(x + size * 0.35, y - size * (0.25 + flap), x + size, y - size * flap);
      ctx.stroke();
    }
  }

  private motifCelebration(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    // Beat bloom.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const cx = w * 0.5;
    const cy = h * 0.35;
    const r = sim * (0.12 + 0.18 * (1 - env.beat));
    ctx.strokeStyle = rgba(pal[1], 0.3 * env.beat);
    ctx.lineWidth = Math.max(2, sim * 0.006);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
    // Falling confetti.
    const colors = [pal[0], pal[1], pal[2], { r: 255, g: 214, b: 120 }];
    for (let i = 0; i < 64; i++) {
      const speed = 0.06 + hash(i + 6) * 0.1;
      const x = ((hash(i + 1) + Math.sin(env.phase * (0.5 + hash(i + 2)) + i) * 0.05 + 1) % 1) * w;
      const y = ((hash(i + 24) + env.time * speed) % 1) * h * 0.72;
      const size = sim * (0.008 + 0.012 * hash(i + 40));
      const col = colors[i % colors.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(env.phase * (0.7 + hash(i + 9) * 1.5) + i);
      ctx.fillStyle = rgba(col, 0.55 + 0.35 * hash(i + 52));
      ctx.fillRect(-size, -size * 0.45, size * 2, size * 0.9);
      ctx.restore();
    }
  }

  private drawAbstract(ctx: CanvasRenderingContext2D, w: number, h: number, pal: Rgb[], env: Env): void {
    const sim = env.sim;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 3; i++) {
      const angle = env.phase * (0.24 + i * 0.07) + (i / 3) * TAU;
      const cx = w * (0.5 + 0.27 * Math.cos(angle));
      const cy = h * (0.42 + 0.22 * Math.sin(angle * 1.1));
      const rad = sim * (0.16 + 0.05 * i + 0.05 * env.bass);
      const col = pal[i % pal.length];
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, rgba(col, 0.26 + 0.12 * env.level));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    // A slow orbital arc gives even neutral lines a sense of motion.
    ctx.strokeStyle = rgba(pal[1], 0.26 + 0.12 * env.treble);
    ctx.lineWidth = Math.max(1.5, sim * 0.004);
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.44, sim * 0.34, sim * 0.15, -0.22, env.phase * 0.35, env.phase * 0.35 + Math.PI * 1.1);
    ctx.stroke();
    ctx.restore();
  }
}
