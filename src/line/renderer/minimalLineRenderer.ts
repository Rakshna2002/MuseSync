import { audioBus } from "../../shared/audioBus";
import { musicEvents } from "../../shared/eventBus";
import { mixRgb, rgba, toHex, type Rgb } from "../../shared/color";
import type { LineDirection } from "../../shared/types";
import type { LinePalette } from "../color";

const TAU = Math.PI * 2;

/** Current implementation constants. Tune by eye without changing the design. */
export const MIN_LINE_SPAN = 0.535;
export const MAX_LINE_SPAN = 0.79;
export const LINE_PATH_SAMPLES = 144;
export const LINE_PULSE_TAU = 0.38;
export const LINE_SPLIT_TAU = 0.48;
export const LINE_IMPACT_BRAKE_SECONDS = 0.9;
export const LINE_IMPACT_PACE = 0.35;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function mod(value: number, m: number): number {
  if (m <= 0) return 0;
  return ((value % m) + m) % m;
}

export interface Point {
  x: number;
  y: number;
}

export interface FrameGeometry {
  w: number;
  h: number;
  inset: number;
  radius: number;
  frameW: number;
  frameH: number;
  straightW: number;
  straightH: number;
  arc: number;
  perimeter: number;
}

/** Distance from the screen edge. The outer ribbon edge sits next to the display edge. */
export function lineInset(baseThickness: number): number {
  return clamp(4 + baseThickness * 0.35, 4, 12);
}

/** Corner radius for the always-rounded liquid perimeter. */
export function frameRadius(w: number, h: number, inset: number): number {
  const fw = Math.max(1, w - inset * 2);
  const fh = Math.max(1, h - inset * 2);
  return Math.min(38, Math.max(16, Math.min(fw, fh) * 0.055));
}

/** Perimeter of a rounded rectangle frame. */
export function framePerimeter(w: number, h: number, inset: number, radius: number): number {
  const W = Math.max(1, w - inset * 2);
  const H = Math.max(1, h - inset * 2);
  const r = clamp(radius, 0, Math.min(W, H) * 0.45);
  return 2 * (W - 2 * r) + 2 * (H - 2 * r) + TAU * r;
}

/**
 * Build frame geometry with a clockwise arc-length coordinate starting at the
 * end of the top-left rounded corner on the top edge.
 */
export function buildFrameGeometry(w: number, h: number, inset: number, radius: number): FrameGeometry {
  const safeInset = clamp(inset, 0, Math.min(w, h) * 0.35);
  const frameW = Math.max(1, w - safeInset * 2);
  const frameH = Math.max(1, h - safeInset * 2);
  const r = clamp(radius, 0, Math.min(frameW, frameH) * 0.45);
  const straightW = Math.max(0, frameW - 2 * r);
  const straightH = Math.max(0, frameH - 2 * r);
  const arc = (Math.PI * r) / 2;
  const perimeter = 2 * straightW + 2 * straightH + 4 * arc;
  return { w, h, inset: safeInset, radius: r, frameW, frameH, straightW, straightH, arc, perimeter };
}

/** Point on the rounded perimeter at clockwise arc-length s. */
export function pointOnFrame(g: FrameGeometry, s: number): Point {
  const P = g.perimeter;
  let d = mod(s, P);
  const x0 = g.inset;
  const y0 = g.inset;
  const x1 = x0 + g.frameW;
  const y1 = y0 + g.frameH;
  const r = g.radius;

  if (d <= g.straightW) return { x: x0 + r + d, y: y0 };
  d -= g.straightW;

  if (r > 0 && d <= g.arc) {
    const a = -Math.PI / 2 + d / r;
    return { x: x1 - r + Math.cos(a) * r, y: y0 + r + Math.sin(a) * r };
  }
  d -= g.arc;

  if (d <= g.straightH) return { x: x1, y: y0 + r + d };
  d -= g.straightH;

  if (r > 0 && d <= g.arc) {
    const a = d / r;
    return { x: x1 - r + Math.cos(a) * r, y: y1 - r + Math.sin(a) * r };
  }
  d -= g.arc;

  if (d <= g.straightW) return { x: x1 - r - d, y: y1 };
  d -= g.straightW;

  if (r > 0 && d <= g.arc) {
    const a = Math.PI / 2 + d / r;
    return { x: x0 + r + Math.cos(a) * r, y: y1 - r + Math.sin(a) * r };
  }
  d -= g.arc;

  if (d <= g.straightH) return { x: x0, y: y1 - r - d };
  d -= g.straightH;

  if (r > 0 && d <= g.arc) {
    const a = Math.PI + d / r;
    return { x: x0 + r + Math.cos(a) * r, y: y0 + r + Math.sin(a) * r };
  }
  return { x: x0 + r, y: y0 };
}

/**
 * Unit inward normal for the clockwise geometric perimeter. The normal does not
 * depend on the user's travel direction, so the ribbon always attaches to the
 * same display edge.
 */
export function inwardNormalAt(g: FrameGeometry, s: number): Point {
  const eps = Math.max(0.3, g.perimeter / 5000);
  const a = pointOnFrame(g, s - eps);
  const b = pointOnFrame(g, s + eps);
  const tx = b.x - a.x;
  const ty = b.y - a.y;
  const len = Math.hypot(tx, ty) || 1;
  return { x: -ty / len, y: tx / len };
}

/** Target ribbon span as a fraction of the perimeter, clamped to 53.5–79%. */
export function ribbonSpanTarget(reach: number, energy: number, beat: number, impact: number): number {
  const extra = clamp(reach, 0, 1) * 0.095;
  return clamp(
    MIN_LINE_SPAN + extra + clamp(energy, 0, 1) * 0.085 + clamp(beat, 0, 1) * 0.035 + clamp(impact, 0, 1) * 0.04,
    MIN_LINE_SPAN,
    MAX_LINE_SPAN,
  );
}

/** Pointed taper at both tail (u=0) and head (u=1), broadest in the middle. */
export function taperAt(u: number): number {
  const x = clamp(u, 0, 1);
  if (x <= 0 || x >= 1) return 0;
  return Math.pow(Math.max(0, Math.sin(Math.PI * x)), 0.72);
}

export interface LineFrameState {
  enabled: boolean;
  paused: boolean;
  audioEnabled: boolean;
  reducedMotion: boolean;
  intensity: number;
  thickness: number;
  glowRadius: number;
  speed: number;
  reach: number;
  reactivity: boolean;
  sensitivity: number;
  direction: LineDirection;
  palette: LinePalette;
}

interface RibbonSample {
  outer: Point;
  normal: Point;
  width: number;
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Closed smooth path through boundary points using quadratic curves between
 * edge midpoints, so no sharp corners appear along the liquid body.
 */
export function smoothClosedPath(points: Point[]): Path2D {
  const path = new Path2D();
  const n = points.length;
  if (n < 3) return path;
  const first = midpoint(points[n - 1], points[0]);
  path.moveTo(first.x, first.y);
  for (let i = 0; i < n; i++) {
    const cur = points[i];
    const next = points[(i + 1) % n];
    const mid = midpoint(cur, next);
    path.quadraticCurveTo(cur.x, cur.y, mid.x, mid.y);
  }
  path.closePath();
  return path;
}

function ribbonPath(outer: Point[], inner: Point[]): Path2D {
  // Outer skin from head to tail, then the inner skin back from tail to head.
  return smoothClosedPath([...outer, ...inner.slice().reverse()]);
}

/**
 * Liquid Line renderer. One connected tapered ribbon travels along the rounded
 * screen perimeter. It owns its phase, span, spring-smoothed velocity, beat
 * pulse, short split strand and impact brake. It only draws the ribbon; the
 * stage artwork, tracker and text live in React overlays above this canvas.
 */
export class MinimalLineRenderer {
  private visibility = 0;
  private lastNow = 0;
  private dt = 0;
  private time = 0;
  private headPos = 0.162;
  private velocity = 0;
  private span = MIN_LINE_SPAN;
  private energy = 0;
  private beatEnv = 0;
  private splitEnv = 0;
  private impactEnv = 0;
  private brake = 0;
  private brakeTimer = 0;
  private pendingBeats = 0;
  private bassSlow = 0;
  private levelSlow = 0;
  private lastImpactAt = -10000;
  private coreColor: Rgb | null = null;
  private glowColor: Rgb | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor() {
    this.unsubscribe = musicEvents.on("beat", () => {
      this.pendingBeats = Math.min(3, this.pendingBeats + 1);
    });
  }

  getVisibility(): number {
    return this.visibility;
  }

  /** Normalized perimeter position of the head, 0..1. */
  getHeadPosition(): number {
    return this.headPos;
  }

  /** Normalized perimeter velocity (tours per second, signed by direction). */
  getVelocity(): number {
    return this.velocity;
  }

  /** Current span as a fraction of the perimeter (0.535..0.79). */
  getSpan(): number {
    return this.span;
  }

  getPulse(): number {
    return this.beatEnv;
  }

  getSplit(): number {
    return this.splitEnv;
  }

  getImpact(): number {
    return this.impactEnv;
  }

  /** 0 = no brake, 1 = full brake (target pace reduced to 35%). */
  getBrake(): number {
    return this.brake;
  }

  /** Current eased core colour as hex (useful for diagnostics and tests). */
  getCoreColorHex(): string | null {
    return this.coreColor ? toHex(this.coreColor) : null;
  }

  isBraking(): boolean {
    return this.brakeTimer > 0;
  }

  update(now: number, s: LineFrameState): void {
    const rawDt = this.lastNow === 0 ? 0 : clamp((now - this.lastNow) / 1000, 0, 0.25);
    this.lastNow = now;
    this.dt = clamp(rawDt, 0, 0.1);

    // Fade even while paused or disabled, so switching the engine always clears.
    const target = s.enabled ? 1 : 0;
    const tau = s.enabled ? 0.22 : 0.15;
    this.visibility += (target - this.visibility) * (1 - Math.exp(-rawDt / tau));
    if (this.visibility < 0.002) this.visibility = 0;
    if (this.visibility > 0.998) this.visibility = 1;

    // Colour eases across track changes and between custom/cover accents.
    const ck = 1 - Math.exp(-Math.max(this.dt, 0.001) * 4.5);
    const curCore = this.coreColor;
    const curGlow = this.glowColor;
    if (!curCore || !curGlow) {
      this.coreColor = { ...s.palette.core };
      this.glowColor = { ...s.palette.glow };
    } else {
      this.coreColor = mixRgb(curCore, s.palette.core, ck);
      this.glowColor = mixRgb(curGlow, s.palette.glow, ck);
    }

    const activeAudio = s.enabled && s.audioEnabled && s.reactivity && audioBus.active && !s.paused;
    const driven = activeAudio && !s.reducedMotion;
    const sensible = s.sensitivity;

    // Smoothed energy: quiet/off gives a slight resting body, sound energy
    // lengthens and widens the ribbon gradually.
    const rawEnergy = activeAudio ? clamp(0.5 * audioBus.level + 0.5 * audioBus.bass, 0, 1) : 0;
    const energyTarget = s.reactivity ? rawEnergy : s.enabled ? 0.14 : 0;
    this.energy += (energyTarget - this.energy) * (1 - Math.exp(-this.dt * 3.1));

    // Strong impact: a clear rise in bass/loudness above the slow baseline.
    // A generous cooldown keeps one onset from firing pulses every paint frame.
    const bass = activeAudio ? audioBus.bass : 0;
    const level = activeAudio ? audioBus.level : 0;
    const impactRise = activeAudio ? (bass - this.bassSlow) * 0.68 + (level - this.levelSlow) * 0.32 : 0;
    this.bassSlow += (bass - this.bassSlow) * (1 - Math.exp(-this.dt * 1.7));
    this.levelSlow += (level - this.levelSlow) * (1 - Math.exp(-this.dt * 1.7));
    if (
      driven &&
      s.enabled &&
      now - this.lastImpactAt > 520 &&
      impactRise > 0.2 &&
      (bass > 0.55 || level > 0.5)
    ) {
      this.triggerImpact(now);
    }

    // Beat events are discrete onsets from the shared director. One event gives
    // one quick pulse and a small branch; repeated frames never re-trigger it.
    const beats = this.pendingBeats;
    this.pendingBeats = 0;
    if (!s.enabled || s.paused || !activeAudio || s.reducedMotion) {
      if (!s.enabled || !activeAudio) {
        // No backlog after pausing, switching audio response off or disabling.
      }
    } else if (beats > 0) {
      const sens = 0.45 + sensible * 0.85;
      this.beatEnv = Math.min(1, this.beatEnv + 0.62 * sens * Math.min(2, beats));
      this.splitEnv = Math.min(1, this.splitEnv + 0.38 * sens * Math.min(2, beats));
    }

    // Decay: pulse ~0.38 s, split ~0.48 s. Reduced motion has no split or beat.
    this.beatEnv *= Math.exp(-this.dt / LINE_PULSE_TAU);
    this.splitEnv *= Math.exp(-this.dt / LINE_SPLIT_TAU);
    this.impactEnv *= Math.exp(-this.dt / 0.62);
    if (s.reducedMotion || !s.enabled) {
      this.beatEnv *= Math.exp(-this.dt / 0.16);
      this.splitEnv *= Math.exp(-this.dt / 0.16);
    }
    if (!driven) {
      this.splitEnv *= Math.exp(-this.dt / 0.2);
    }

    // Brake: hold target pace at 35% for about 0.9 s, then ease back up.
    this.brakeTimer = Math.max(0, this.brakeTimer - this.dt);
    const brakeTarget = this.brakeTimer > 0 ? 1 : 0;
    const brakeTau = brakeTarget > 0 ? 0.1 : 0.32;
    this.brake += (brakeTarget - this.brake) * (1 - Math.exp(-this.dt / brakeTau));

    this.time += this.dt;

    // Length changes ease toward their target. The head trajectory stays
    // continuous; only the tail moves as the span grows or shrinks.
    const reactiveGain = s.reactivity ? 1 : 0.3;
    const spanTarget = ribbonSpanTarget(
      s.reach,
      this.energy * reactiveGain,
      s.reducedMotion ? 0 : this.beatEnv * reactiveGain,
      s.reducedMotion ? 0 : this.impactEnv * reactiveGain,
    );
    this.span += (spanTarget - this.span) * (1 - Math.exp(-this.dt / 0.72));

    // Velocity is signed by the user's direction and always eases. A strong
    // impact only scales its magnitude; it never flips direction.
    const dir = s.direction === "ccw" ? -1 : 1;
    const speedSetting = clamp(s.speed, 0, 1);
    let tours: number;
    if (s.paused) {
      tours = 0.008;
    } else if (activeAudio) {
      tours = (0.028 + speedSetting * 0.085) * (0.52 + this.energy * 0.85) * (1 + 0.14 * this.beatEnv);
    } else {
      tours = 0.022 + speedSetting * 0.048;
    }
    if (s.reducedMotion) tours *= 0.22;
    const pace = 1 - (1 - LINE_IMPACT_PACE) * this.brake;
    const targetVelocity = dir * tours * pace;
    const velTau = 0.24;
    this.velocity += (targetVelocity - this.velocity) * (1 - Math.exp(-this.dt / velTau));
    if (!s.paused) {
      this.headPos = mod(this.headPos + this.velocity * this.dt, 1);
    }
  }

  private triggerImpact(now: number): void {
    this.beatEnv = Math.min(1, this.beatEnv + 0.55);
    this.impactEnv = Math.min(1, this.impactEnv + 0.95);
    this.splitEnv = Math.min(1, this.splitEnv + 0.85);
    this.brakeTimer = LINE_IMPACT_BRAKE_SECONDS;
    this.lastImpactAt = now;
  }

  private buildSamples(
    g: FrameGeometry,
    headS: number,
    dir: number,
    spanPx: number,
    peakWidth: number,
    speedSetting: number,
    count: number,
  ): RibbonSample[] {
    const samples: RibbonSample[] = [];
    const crestPos = 0.14 + 0.72 * (0.5 + 0.5 * Math.sin(this.time * 0.31 - 0.7));
    for (let i = 0; i < count; i++) {
      const u = count <= 1 ? 0 : i / (count - 1);
      const sCoord = headS - dir * u * spanPx;
      const outer = pointOnFrame(g, sCoord);
      const normal = inwardNormalAt(g, sCoord);
      const taper = taperAt(u);
      const wave = 0.5 + 0.5 * Math.sin(u * TAU * 1.75 + this.time * (0.5 + speedSetting * 0.55) + 0.9);
      const crest = Math.exp(-Math.pow((u - crestPos) / 0.12, 2));
      const swell =
        (0.13 * this.energy + 0.17 * this.beatEnv + 0.25 * this.impactEnv) * crest + 0.05 * this.beatEnv;
      const waveFactor = 0.56 + 0.44 * wave;
      const width = peakWidth * taper * Math.min(1.42, waveFactor + swell);
      samples.push({ outer, normal, width: Math.max(0, width) });
    }
    return samples;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, s: LineFrameState): void {
    ctx.clearRect(0, 0, w, h);
    if (w <= 2 || h <= 2 || this.visibility <= 0.002) return;
    if (!this.coreColor || !this.glowColor) return;

    const thickness = clamp(s.thickness, 1, 10);
    const intensity = clamp(s.intensity, 0, 1);
    const glowSlider = clamp(s.glowRadius, 0, 64);
    const inset = lineInset(thickness);
    const radius = frameRadius(w, h, inset);
    const g = buildFrameGeometry(w, h, inset, radius);
    const P = g.perimeter;
    if (P <= 4) return;

    const resolutionScale = clamp(Math.min(w, h) / 820, 0.55, 1.35);
    const peakWidth = (16 + thickness * 6) * resolutionScale * (0.78 + 0.22 * intensity);
    const glowR = glowSlider * intensity * resolutionScale * (1 + 0.28 * this.beatEnv + 0.18 * this.impactEnv);
    const opacity = this.visibility * (0.07 + 0.93 * intensity);
    const alpha = clamp(opacity * (0.82 + 0.14 * this.beatEnv + 0.12 * this.impactEnv), 0, 1);

    const headS = this.headPos * P;
    const spanPx = this.span * P;
    const dir = s.direction === "ccw" ? -1 : 1;
    const samples = this.buildSamples(g, headS, dir, spanPx, peakWidth, clamp(s.speed, 0, 1), LINE_PATH_SAMPLES);

    const outer: Point[] = [];
    const haloInner: Point[] = [];
    const inner: Point[] = [];
    const hiOuter: Point[] = [];
    const hiInner: Point[] = [];
    for (const sample of samples) {
      outer.push(sample.outer);
      haloInner.push({
        x: sample.outer.x + sample.normal.x * (sample.width * 1.7 + glowR * 0.24),
        y: sample.outer.y + sample.normal.y * (sample.width * 1.7 + glowR * 0.24),
      });
      inner.push({
        x: sample.outer.x + sample.normal.x * sample.width,
        y: sample.outer.y + sample.normal.y * sample.width,
      });
      hiOuter.push({
        x: sample.outer.x + sample.normal.x * sample.width * 0.26,
        y: sample.outer.y + sample.normal.y * sample.width * 0.26,
      });
      hiInner.push({
        x: sample.outer.x + sample.normal.x * sample.width * 0.74,
        y: sample.outer.y + sample.normal.y * sample.width * 0.74,
      });
    }

    const haloPath = ribbonPath(outer, haloInner);
    const mainPath = ribbonPath(outer, inner);
    const highlightPath = ribbonPath(hiOuter, hiInner);

    const core = this.coreColor;
    const glow = this.glowColor;
    const lightCore = mixRgb(core, { r: 255, g: 255, b: 255 }, 0.42);
    const hotCore = mixRgb(core, { r: 255, g: 255, b: 255 }, 0.68);

    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Optional short inner strand that peels from the same body on beats and
    // strong impacts, then merges back within about half a second.
    const split = s.reducedMotion ? 0 : clamp(this.splitEnv, 0, 1);
    if (split > 0.025) {
      const branchOuter: Point[] = [];
      const branchInner: Point[] = [];
      const branchHiOuter: Point[] = [];
      const branchHiInner: Point[] = [];
      const branchSamples = 64;
      for (let i = 0; i < branchSamples; i++) {
        const v = i / (branchSamples - 1);
        const u = 0.34 + v * 0.42;
        const idx = Math.min(samples.length - 2, Math.max(0, u * (samples.length - 1)));
        const i0 = Math.floor(idx);
        const k = idx - i0;
        const a = samples[i0];
        const b = samples[i0 + 1];
        const outerP = {
          x: a.outer.x + (b.outer.x - a.outer.x) * k,
          y: a.outer.y + (b.outer.y - a.outer.y) * k,
        };
        const n = inwardNormalAt(g, headS - dir * u * spanPx);
        const localW = a.width + (b.width - a.width) * k;
        const env = Math.pow(Math.max(0, Math.sin(Math.PI * v)), 0.9);
        // The strand starts merged at the inner body edge and peels inward by
        // an amount that grows with split and the strand envelope. At the ends
        // of the section the envelope closes it back into the main body.
        const outside = split * env * (localW * 0.9 + 14 * resolutionScale);
        const base = localW * 0.92 + outside;
        const bw = Math.max(0, localW * 0.32 * env * (0.35 + 0.65 * split));
        branchOuter.push({ x: outerP.x + n.x * base, y: outerP.y + n.y * base });
        branchInner.push({ x: outerP.x + n.x * (base + bw), y: outerP.y + n.y * (base + bw) });
        branchHiOuter.push({ x: outerP.x + n.x * (base + bw * 0.28), y: outerP.y + n.y * (base + bw * 0.28) });
        branchHiInner.push({ x: outerP.x + n.x * (base + bw * 0.76), y: outerP.y + n.y * (base + bw * 0.76) });
      }
      const branchPath = ribbonPath(branchOuter, branchInner);
      const branchHiPath = ribbonPath(branchHiOuter, branchHiInner);
      const branchAlpha = clamp(alpha * Math.min(1, 0.55 + split * 0.55), 0, 1);
      ctx.fillStyle = rgba(core, branchAlpha);
      ctx.fill(branchPath);
      ctx.fillStyle = rgba(lightCore, clamp(branchAlpha * 0.5, 0, 1));
      ctx.fill(branchHiPath);
    }

    // 1. Translucent outer halo in the same album hue. Shadow blur softens
    // the boundary, keeping the ribbon's colour identity intact.
    if (glowR > 0.4) {
      ctx.save();
      ctx.shadowColor = rgba(glow, clamp(alpha * 0.92, 0, 1));
      ctx.shadowBlur = glowR;
      ctx.fillStyle = rgba(glow, clamp(alpha * 0.2, 0, 1));
      ctx.fill(haloPath);
      ctx.restore();
      ctx.fillStyle = rgba(glow, clamp(alpha * 0.12, 0, 1));
      ctx.fill(haloPath);
    }

    // 2. Saturated main body in the album hue.
    ctx.fillStyle = rgba(core, alpha);
    ctx.fill(mainPath);

    // 3. Brighter inner layer of the same hue. It sits inside the body near the
    // inner boundary and gives the sheet of colour a liquid, dimensional feel.
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = rgba(lightCore, clamp(alpha * (0.32 + 0.22 * this.beatEnv + 0.18 * this.impactEnv), 0, 1));
    ctx.fill(highlightPath);
    ctx.fillStyle = rgba(hotCore, clamp(alpha * (0.08 + 0.16 * this.beatEnv + 0.12 * this.impactEnv), 0, 1));
    ctx.fill(highlightPath);

    ctx.restore();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}

