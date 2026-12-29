import type { SectionLevel } from "../shared/eventBus";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Deterministic 32-bit seed from a track key. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Positive spectral change across the six analysis bands. This is a compact
 * spectral-flux proxy for note/instrument onsets; it does not count falling
 * energy as an onset.
 */
export function spectralFlux(previous: ArrayLike<number>, next: ArrayLike<number>): number {
  const n = Math.min(previous.length, next.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const rise = Math.max(0, (next[i] ?? 0) - (previous[i] ?? 0));
    sum += rise * (i >= 3 ? 1.25 : 0.8);
  }
  return sum / n;
}

/**
 * Detects an onset when flux rises clearly above its slow baseline. A short
 * refractory gap prevents one transient from producing a burst of accents.
 */
export class OnsetTracker {
  private baseline = 0.012;
  private lastAt = -Infinity;

  push(flux: number, now: number): boolean {
    const value = Math.max(0, flux);
    this.baseline = this.baseline * 0.94 + value * 0.06;
    const threshold = Math.max(0.04, this.baseline * 1.55 + 0.024);
    const hit = value > threshold && value > 0.055 && now - this.lastAt > 300;
    if (hit) this.lastAt = now;
    return hit;
  }

  reset(): void {
    this.baseline = 0.012;
    this.lastAt = -Infinity;
  }
}

/**
 * Event arbitration for Portal. Big bursts are reserved for a transition into a
 * high-energy section, with a long cooldown. Small instrument accents are more
 * frequent but still gated, so ordinary beats never trigger them.
 */
export class PortalEventPolicy {
  private lastBurstAt = -Infinity;
  private lastAccentAt = -Infinity;

  canBurst(previous: SectionLevel | null, next: SectionLevel, energy: number, now: number, reducedMotion: boolean): boolean {
    if (reducedMotion) return false;
    if (next !== 2 || previous === 2) return false;
    if (energy < 0.48) return false;
    if (now - this.lastBurstAt < 4200) return false;
    this.lastBurstAt = now;
    return true;
  }

  canAccent(now: number, sensitivity: number, reducedMotion: boolean): boolean {
    if (reducedMotion) return false;
    const cooldown = 3300 - 1800 * clamp(sensitivity, 0, 1);
    if (now - this.lastAccentAt < cooldown) return false;
    this.lastAccentAt = now;
    return true;
  }

  reset(): void {
    this.lastBurstAt = -Infinity;
    this.lastAccentAt = -Infinity;
  }
}

export interface PortalCameraPose {
  yaw: number;
  pitch: number;
  zoom: number;
  driftX: number;
  driftY: number;
}

/** Slow cinematic camera drift, scaled by the motion setting and energy. */
export function portalCameraPose(timeSec: number, motion: number, energy: number): PortalCameraPose {
  const m = clamp(motion, 0, 1);
  const t = timeSec;
  return {
    yaw: Math.sin(t * 0.055) * 0.14 * m + Math.sin(t * 0.021) * 0.06 * m,
    pitch: Math.cos(t * 0.043) * 0.08 * m,
    zoom: 1 + Math.sin(t * 0.029) * 0.025 * m + clamp(energy, 0, 1) * 0.012 * m,
    driftX: Math.sin(t * 0.037) * 0.08 * m,
    driftY: Math.cos(t * 0.031) * 0.06 * m,
  };
}

export interface PortalProjection {
  x: number;
  y: number;
  depth: number;
  scale: number;
  visible: boolean;
}

/** Perspective projection of a 3D point into CSS pixels. */
export function projectPoint(
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  camera: Pick<PortalCameraPose, "yaw" | "pitch" | "zoom" | "driftX" | "driftY">,
): PortalProjection {
  const dx = x - camera.driftX;
  const dy = y - camera.driftY;
  const dz = z;
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const rx = dx * cy - dz * sy;
  const rz0 = dx * sy + dz * cy;
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const ry = dy * cp - rz0 * sp;
  const rz = dy * sp + rz0 * cp;
  if (rz < 0.25) {
    return { x: 0, y: 0, depth: rz, scale: 0, visible: false };
  }
  const focal = 1.15 * camera.zoom;
  const scale = (focal * (height / 2)) / rz;
  return {
    x: width / 2 + rx * scale,
    y: height / 2 - ry * scale,
    depth: rz,
    scale,
    visible: true,
  };
}

/**
 * True when the playback position jumps well beyond normal frame-to-frame
 * progress. Portal treats this as a user seek or a loop and starts the scene
 * fresh at the new point in the song.
 */
export function isSeekJump(previousMs: number, nextMs: number): boolean {
  if (!Number.isFinite(previousMs) || !Number.isFinite(nextMs)) return false;
  if (previousMs < 0 || nextMs < 0) return false;
  const delta = nextMs - previousMs;
  return delta > 2500 || delta < -1500;
}

/** Small deterministic PRNG used for the cosmic field. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
