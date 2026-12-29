import { audioBus } from "../../shared/audioBus";
import { musicEvents, type SectionLevel } from "../../shared/eventBus";
import { rgba, type Rgb } from "../../shared/color";
import type { PortalCue } from "../semantics";
import { OnsetTracker, PortalEventPolicy, hashSeed, mulberry32, portalCameraPose, projectPoint, spectralFlux } from "../signals";

const TAU = Math.PI * 2;
const STAR_CAPACITY = 1500;
const DUST_CAPACITY = 90;
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

interface Star {
  baseX: number;
  baseY: number;
  baseZ: number;
  spiralX: number;
  spiralY: number;
  spiralZ: number;
  clusterX: number;
  clusterY: number;
  clusterZ: number;
  side: -1 | 1;
  size: number;
  phase: number;
  speed: number;
  baseAlpha: number;
  appear: number;
  /** Some stars stay in the wide field while the main field gathers. */
  morph: number;
  anchor: boolean;
  anchorIndex: number;
}

interface BackdropStar {
  x: number;
  y: number;
  size: number;
  alpha: number;
  phase: number;
  speed: number;
  parallax: number;
  drift: number;
}

interface Dust {
  baseX: number;
  baseY: number;
  baseZ: number;
  size: number;
  alpha: number;
  phase: number;
  appear: number;
}

interface AnchorPair {
  a: number;
  b: number;
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
}

export interface PortalFrameOptions {
  paused: boolean;
  reducedMotion: boolean;
  intensity: number;
  motionIntensity: number;
  density: number;
  accentSensitivity: number;
  instrumentAccents: boolean;
  cameraZoom: number;
  cue: PortalCue | null;
  ending: boolean;
}

/**
 * Monochrome cosmic scene for Portal. It uses its own 3D projection and a
 * Canvas 2D additive renderer, so it stays dependency-free while keeping real
 * depth, parallax, camera drift and a few thousand luminous points.
 *
 * The scene never draws planets or recognizable objects. All generated visuals
 * are white light on a black field; the album artwork only appears in the HTML
 * song panel.
 */
export class PortalRenderer {
  private rng = mulberry32(1);
  private seed = 1;
  private stars: Star[] = [];
  private backdrop: BackdropStar[] = [];
  private dust: Dust[] = [];
  private anchors: Star[] = [];
  private anchorPairs: AnchorPair[] = [];
  private bursts: BurstParticle[] = [];
  private sparks: Spark[] = [];
  private glowSprite: HTMLCanvasElement | null = null;
  private dustSprite: HTMLCanvasElement | null = null;

  private lastNow = 0;
  private time = 0;
  private presence = 0;
  private energy = 0;
  private beatEnv = 0;
  private beatQueued = 0;
  private burstPulse = 0;
  private formation = 0.4;
  private split = 0;
  private section: SectionLevel = 1;
  private pendingSections: Array<{ level: SectionLevel; energy: number }> = [];
  private prevBands = new Array(6).fill(0);
  private onsetTracker = new OnsetTracker();
  private eventPolicy = new PortalEventPolicy();
  private lastSpeaker: string | null = null;
  private lastDialogueAt = -Infinity;
  private lastCueKey = "";
  private quality = 1;
  private slowFrames = 0;
  private fastFrames = 0;
  private unsubBeat: (() => void) | null = null;
  private unsubSection: (() => void) | null = null;

  constructor() {
    this.build(1);
    this.unsubBeat = musicEvents.on("beat", () => {
      this.beatQueued = Math.min(3, this.beatQueued + 1);
    });
    this.unsubSection = musicEvents.on("section", (event) => {
      this.pendingSections.push({ level: event.level, energy: event.energy });
      if (this.pendingSections.length > 6) this.pendingSections.shift();
    });
  }

  /** Rebuild the field for a track. The same track always gets the same field. */
  reset(trackKeyText: string): void {
    this.seed = hashSeed(trackKeyText || "muse-portal");
    this.build(1);
    this.time = 0;
    this.lastNow = 0;
    this.presence = 0;
    this.energy = 0.1;
    this.beatEnv = 0;
    this.beatQueued = 0;
    this.burstPulse = 0;
    this.formation = 0.4;
    this.split = 0;
    this.section = 1;
    this.pendingSections = [];
    this.prevBands.fill(0);
    this.onsetTracker.reset();
    this.eventPolicy.reset();
    this.lastSpeaker = null;
    this.lastDialogueAt = -Infinity;
    this.lastCueKey = "";
    this.bursts = [];
    this.sparks = [];
    this.quality = 1;
  }

  private build(_unused: number): void {
    this.rng = mulberry32(this.seed);
    this.stars = [];
    this.anchors = [];
    this.anchorPairs = [];
    this.dust = [];
    this.bursts = [];
    this.backdrop = [];

    // A far field at near-infinity fills the whole frame with quiet depth and
    // parallaxes slightly against the camera. It is separate from the gathering
    // star cluster so the screen never becomes an empty black box.
    for (let i = 0; i < 460; i++) {
      this.backdrop.push({
        x: this.rng(),
        y: this.rng(),
        size: 0.55 + Math.pow(this.rng(), 2) * 1.8,
        alpha: 0.2 + this.rng() * 0.55,
        phase: this.rng() * TAU,
        speed: 0.3 + this.rng() * 1.2,
        parallax: 0.25 + this.rng() * 0.75,
        drift: 0.4 + this.rng() * 2.4,
      });
    }

    for (let i = 0; i < STAR_CAPACITY; i++) {
      const r = this.rng;
      const baseX = (r() * 2 - 1) * 3.4;
      const baseY = (r() * 2 - 1) * 2.25;
      const baseZ = 0.7 + Math.pow(r(), 0.7) * 6.4;

      const t = r();
      const arm = i % 2 === 0 ? 0 : Math.PI;
      const angle = t * TAU * 2.4 + arm;
      const radius = 0.18 + Math.sqrt(t) * 2.25;
      const spiralX = Math.cos(angle) * radius;
      const spiralY = Math.sin(angle) * radius * 0.58;
      const spiralZ = 0.9 + Math.pow(r(), 0.8) * 5.3;

      const side: -1 | 1 = r() < 0.5 ? -1 : 1;
      const clusterX = side * (0.42 + r() * 1.15);
      const clusterY = (r() * 2 - 1) * 0.72;
      const clusterZ = 0.9 + r() * 4.2;
      const morphRoll = r();
      const morph = morphRoll < 0.22 ? 0.2 : morphRoll < 0.38 ? 0.55 : 1;

      const anchor = i % 57 === 0;
      const star: Star = {
        baseX,
        baseY,
        baseZ,
        spiralX,
        spiralY,
        spiralZ,
        clusterX,
        clusterY,
        clusterZ,
        side,
        size: anchor ? 4.2 + r() * 2.4 : 0.7 + Math.pow(r(), 2.2) * 2.4,
        phase: r() * TAU,
        speed: 0.4 + r() * 1.8,
        baseAlpha: anchor ? 0.92 + r() * 0.08 : 0.4 + r() * 0.55,
        appear: r(),
        morph,
        anchor,
        anchorIndex: -1,
      };
      if (anchor) {
        star.anchorIndex = this.anchors.length;
        this.anchors.push(star);
      }
      this.stars.push(star);
    }

    // Build a constellation by walking the anchors in angle order.
    const byAngle = [...this.anchors].sort((a, b) => Math.atan2(a.baseY, a.baseX) - Math.atan2(b.baseY, b.baseX));
    for (let i = 0; i < byAngle.length; i++) {
      const a = byAngle[i];
      const b = byAngle[(i + 1) % byAngle.length];
      if (a.anchorIndex >= 0 && b.anchorIndex >= 0) {
        this.anchorPairs.push({ a: a.anchorIndex, b: b.anchorIndex });
      }
    }
    this.anchorPairs = this.anchorPairs.slice(0, 32);

    const dustCount = DUST_CAPACITY;
    for (let i = 0; i < dustCount; i++) {
      this.dust.push({
        baseX: (this.rng() * 2 - 1) * 2.2,
        baseY: (this.rng() * 2 - 1) * 1.4,
        baseZ: 0.9 + this.rng() * 5.1,
        size: 0.45 + this.rng() * 1.9,
        alpha: 0.045 + this.rng() * 0.075,
        phase: this.rng() * TAU,
        appear: this.rng(),
      });
    }
  }

  private makeSprites(): void {
    if (this.glowSprite || typeof document === "undefined") return;
    const make = (size: number, stops: Array<[number, string]>): HTMLCanvasElement => {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      if (g) {
        const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (const [at, color] of stops) grad.addColorStop(at, color);
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
      }
      return c;
    };
    this.glowSprite = make(128, [
      [0, "rgba(255,255,255,1)"],
      [0.1, "rgba(255,255,255,0.95)"],
      [0.32, "rgba(255,255,255,0.36)"],
      [0.65, "rgba(255,255,255,0.08)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.dustSprite = make(256, [
      [0, "rgba(255,255,255,0.42)"],
      [0.25, "rgba(255,255,255,0.18)"],
      [0.6, "rgba(255,255,255,0.05)"],
      [1, "rgba(255,255,255,0)"],
    ]);
  }

  private updateAudio(dt: number, now: number, opts: PortalFrameOptions): void {
    const active = audioBus.active;
    const raw = active ? clamp(0.4 * audioBus.level + 0.42 * audioBus.bass + 0.16 * audioBus.treble + 0.04, 0, 1) : 0;
    this.energy += (raw - this.energy) * (1 - Math.exp(-dt * 3.6));
    this.beatEnv *= Math.exp(-dt / 0.28);
    this.burstPulse *= Math.exp(-dt / 0.9);

    if (this.beatQueued > 0) {
      this.beatEnv = Math.min(1, this.beatEnv + 0.28 * Math.min(2, this.beatQueued));
      this.beatQueued = 0;
    }

    const nextBands = Array.from(audioBus.bands);
    const flux = spectralFlux(this.prevBands, nextBands);
    this.prevBands = nextBands;
    const onset = this.onsetTracker.push(flux, now);
    if (onset && active && opts.instrumentAccents) {
      if (this.eventPolicy.canAccent(now, opts.accentSensitivity, opts.reducedMotion)) {
        this.spawnAccent(opts);
      }
    }

    // Section transitions drive the large movements; ordinary beats only add a
    // small brightness breath and never trigger a burst.
    while (this.pendingSections.length > 0) {
      const next = this.pendingSections.shift()!;
      const previous = this.section;
      this.section = next.level;
      if (this.eventPolicy.canBurst(previous, next.level, Math.max(this.energy, next.energy), now, opts.reducedMotion)) {
        this.spawnBurst();
        this.burstPulse = 1;
      }
    }

    const sectionTarget = this.section === 0 ? 0.12 : this.section === 2 ? 0.9 : 0.5;
    const valence = opts.cue?.valence ?? 0;
    const target = clamp(sectionTarget * 0.76 + this.energy * 0.26 + valence * 0.08, 0, 1);
    const k = 1 - Math.exp(-dt * (opts.reducedMotion ? 0.8 : 1.35));
    this.formation += (target - this.formation) * k;

    const splitTarget = opts.cue?.dialogue ? opts.cue.split : 0;
    this.split += (splitTarget - this.split) * (1 - Math.exp(-dt * 1.6));

    const cueKey = opts.cue ? `${opts.cue.lineIndex}:${opts.cue.speaker ?? "-"}:${opts.cue.motif}` : "none";
    if (cueKey !== this.lastCueKey) {
      if (opts.cue?.dialogue && opts.cue.speaker && this.lastSpeaker && opts.cue.speaker !== this.lastSpeaker && !opts.reducedMotion) {
        if (now - this.lastDialogueAt > 700) {
          this.spawnDialogueRipple(opts.cue.split);
          this.lastDialogueAt = now;
        }
      }
      this.lastSpeaker = opts.cue?.speaker ?? null;
      this.lastCueKey = cueKey;
    }

    this.updateParticles(dt);
  }

  private updateParticles(dt: number): void {
    for (const p of this.bursts) {
      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.life -= dt;
    }
    this.bursts = this.bursts.filter((p) => p.life > 0);
    if (this.bursts.length > 360) this.bursts.splice(0, this.bursts.length - 360);

    for (const p of this.sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.life -= dt;
    }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    if (this.sparks.length > 120) this.sparks.splice(0, this.sparks.length - 120);
  }

  private spawnBurst(): void {
    const count = 220;
    for (let i = 0; i < count; i++) {
      const angle = this.rng() * TAU;
      const up = (this.rng() * 2 - 1) * 0.7;
      const speed = 0.55 + this.rng() * 1.75;
      const x = (this.rng() * 2 - 1) * 0.16;
      const y = (this.rng() * 2 - 1) * 0.12;
      const z = 2.0 + this.rng() * 1.7;
      this.bursts.push({
        x,
        y,
        z,
        px: x,
        py: y,
        pz: z,
        vx: Math.cos(angle) * speed,
        vy: (Math.sin(angle) * 0.72 + up * 0.5) * speed,
        vz: (this.rng() * 2 - 1) * 0.35,
        life: 1.2 + this.rng() * 1.5,
        maxLife: 2.7,
      });
    }
  }

  private spawnAccent(options: PortalFrameOptions): void {
    const side = options.cue?.dialogue && options.cue.split !== 0 ? options.cue.split : this.rng() < 0.5 ? -1 : 1;
    const cx = side * (1.0 + this.rng() * 0.7);
    const cy = (this.rng() * 2 - 1) * 0.8;
    const cz = 1.6 + this.rng() * 2.5;
    for (let i = 0; i < 14; i++) {
      const angle = this.rng() * TAU;
      this.sparks.push({
        x: cx + Math.cos(angle) * 0.1,
        y: cy + Math.sin(angle) * 0.1,
        z: cz,
        vx: Math.cos(angle) * (0.12 + this.rng() * 0.18),
        vy: Math.sin(angle) * (0.1 + this.rng() * 0.16),
        vz: (this.rng() * 2 - 1) * 0.1,
        life: 0.5 + this.rng() * 0.8,
        maxLife: 1.3,
        size: 0.7 + this.rng() * 1.5,
      });
    }
  }

  private spawnDialogueRipple(side: -1 | 0 | 1): void {
    const x = (side === 0 ? (this.rng() < 0.5 ? -1 : 1) : side) * (0.8 + this.rng() * 0.4);
    for (let i = 0; i < 20; i++) {
      const angle = this.rng() * TAU;
      const radius = this.rng() * 0.3;
      this.sparks.push({
        x: x + Math.cos(angle) * radius,
        y: Math.sin(angle) * radius * 0.7,
        z: 1.8 + this.rng() * 1.4,
        vx: Math.cos(angle) * (0.12 + this.rng() * 0.2),
        vy: Math.sin(angle) * (0.08 + this.rng() * 0.15),
        vz: 0,
        life: 0.65 + this.rng() * 0.6,
        maxLife: 1.25,
        size: 0.6 + this.rng() * 1.1,
      });
    }
  }

  frame(ctx: CanvasRenderingContext2D, width: number, height: number, now: number, opts: PortalFrameOptions): void {
    this.makeSprites();
    const rawDt = this.lastNow === 0 ? 0 : clamp((now - this.lastNow) / 1000, 0, 0.2);
    this.lastNow = now;
    const dt = Math.min(0.1, rawDt);

    if (rawDt > 0.001 && rawDt < 0.08) {
      if (rawDt > 0.026) this.slowFrames += 1;
      else this.fastFrames += 1;
      if (this.slowFrames > 90) {
        this.quality = Math.max(0.65, this.quality - 0.08);
        this.slowFrames = 0;
      }
      if (this.fastFrames > 180) {
        this.quality = Math.min(1, this.quality + 0.04);
        this.fastFrames = 0;
      }
    }

    this.presence += (1 - this.presence) * (1 - Math.exp(-rawDt / 0.9));
    if (this.presence > 0.999) this.presence = 1;

    if (opts.paused) {
      this.beatQueued = 0;
      this.pendingSections = [];
    } else {
      this.time += dt;
      this.updateAudio(dt, now, opts);
    }

    this.draw(ctx, width, height, opts);
  }

  private draw(ctx: CanvasRenderingContext2D, width: number, height: number, opts: PortalFrameOptions): void {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);
    if (this.presence <= 0.005 || width < 2 || height < 2) return;
    if (!this.glowSprite || !this.dustSprite) return;

    const motion = opts.reducedMotion ? 0.08 : clamp(opts.motionIntensity, 0, 1) * (0.55 + this.energy * 0.45);
    const pose = portalCameraPose(this.time, motion, this.energy);
    const camera = {
      yaw: pose.yaw,
      pitch: pose.pitch,
      zoom: pose.zoom * (1 + this.burstPulse * opts.cameraZoom * 0.14),
      driftX: pose.driftX,
      driftY: pose.driftY,
    };
    const reveal = this.presence;
    const brightnessCap = (0.35 + 0.65 * clamp(opts.intensity, 0, 1)) * reveal * (opts.ending ? 0.45 : 1);
    const drawCount = Math.min(this.stars.length, Math.round((560 + 930 * clamp(opts.density, 0.4, 1.6)) * this.quality));
    const spin = this.time * 0.055;
    const spinCos = Math.cos(spin);
    const spinSin = Math.sin(spin);
    const formation = smoothstep(this.formation);
    const splitAmount = Math.abs(this.split);
    const activeSplit = this.split > 0.08 ? 1 : this.split < -0.08 ? -1 : 0;

    ctx.globalCompositeOperation = "lighter";

    // A faint central nebula, made from a soft white sprite. It is not a planet:
    // it is a diffuse cloud with no edge or surface.
    const centerGlow = Math.max(width, height) * (0.55 + this.energy * 0.12);
    ctx.globalAlpha = clamp((0.095 + this.energy * 0.13) * brightnessCap, 0, 1);
    ctx.drawImage(this.dustSprite, width / 2 - centerGlow / 2, height / 2 - centerGlow / 2, centerGlow, centerGlow);
    if (this.burstPulse > 0.01) {
      const burstGlow = Math.max(width, height) * (0.6 + opts.cameraZoom * 0.2);
      ctx.globalAlpha = clamp(this.burstPulse * 0.24 * brightnessCap, 0, 1);
      ctx.drawImage(this.dustSprite, width / 2 - burstGlow / 2, height / 2 - burstGlow / 2, burstGlow, burstGlow);
    }
    ctx.globalAlpha = 1;

    this.drawBackdrop(ctx, width, height, camera, brightnessCap);
    this.drawRings(ctx, width, height, camera, brightnessCap);
    this.drawDust(ctx, width, height, camera, brightnessCap, opts, spinCos, spinSin, formation);
    this.drawStars(
      ctx,
      width,
      height,
      camera,
      brightnessCap,
      opts,
      drawCount,
      spinCos,
      spinSin,
      formation,
      splitAmount,
      activeSplit,
    );
    this.drawBursts(ctx, width, height, camera, brightnessCap, opts.reducedMotion);
    this.drawSparks(ctx, width, height, camera, brightnessCap, opts.reducedMotion);

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
  ): void {
    const count = Math.round(this.backdrop.length * this.quality);
    for (let i = 0; i < count; i++) {
      const s = this.backdrop[i];
      const twinkle = 0.7 + 0.3 * Math.sin(s.phase + this.time * s.speed);
      const px = s.x * width + Math.sin(this.time * 0.004 + s.phase) * 6 + s.drift * (this.time % 600) * 0.12 +
        camera.yaw * width * 0.07 * s.parallax - camera.driftX * width * 0.035 * s.parallax;
      const py = s.y * height + camera.pitch * height * 0.1 * s.parallax - camera.driftY * height * 0.04 * s.parallax;
      if (px < -4 || py < -4 || px > width + 4 || py > height + 4) continue;
      const alpha = s.alpha * brightness * twinkle * (0.55 + this.energy * 0.4);
      if (alpha <= 0.004) continue;
      ctx.fillStyle = rgba(WHITE, clamp(alpha, 0, 1));
      const size = Math.max(0.6, s.size * (0.9 + this.energy * 0.3));
      ctx.fillRect(px, py, size, size);
    }
  }

  private drawRings(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
  ): void {
    const rings = [
      { radius: 1.45, tilt: 0.32, z: 3.4, speed: 0.022, alpha: 0.18 },
      { radius: 0.78, tilt: -0.46, z: 2.4, speed: -0.034, alpha: 0.14 },
    ];
    ctx.lineWidth = 1;
    for (const ring of rings) {
      const alpha = ring.alpha * brightness * (0.65 + this.energy * 0.7);
      if (alpha <= 0.002) continue;
      ctx.strokeStyle = rgba(WHITE, alpha);
      ctx.beginPath();
      const steps = 72;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * TAU + this.time * ring.speed;
        const x = Math.cos(a) * ring.radius;
        const y = Math.sin(a) * ring.radius * ring.tilt;
        const z = ring.z + Math.sin(a) * ring.radius * 0.22;
        const p = projectPoint(x, y, z, width, height, camera);
        if (!p.visible) continue;
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }

  private drawDust(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
    opts: PortalFrameOptions,
    spinCos: number,
    spinSin: number,
    formation: number,
  ): void {
    if (!this.dustSprite) return;
    const count = Math.round(this.dust.length * clamp(opts.density, 0.4, 1.6) * this.quality);
    for (let i = 0; i < count; i++) {
      const d = this.dust[i];
      if (!d) continue;
      const appear = clamp(this.presence * 2.2 - d.appear * 0.9, 0, 1);
      if (appear <= 0.01) continue;
      // The dust drifts with the same slow orbital motion as the stars.
      const rx = d.baseX * spinCos - d.baseY * spinSin;
      const ry = d.baseX * spinSin + d.baseY * spinCos;
      const x = d.baseX + (rx - d.baseX) * formation * 0.35;
      const y = d.baseY + (ry - d.baseY) * formation * 0.35;
      const p = projectPoint(x, y, d.baseZ, width, height, camera);
      if (!p.visible) continue;
      const size = clamp(d.size * p.scale * 1.1, 16, 520);
      const alpha = d.alpha * brightness * appear * (0.55 + this.energy * 0.8);
      if (alpha <= 0.002) continue;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(this.dustSprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  private drawStars(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
    opts: PortalFrameOptions,
    drawCount: number,
    spinCos: number,
    spinSin: number,
    formation: number,
    splitAmount: number,
    activeSplit: -1 | 0 | 1,
  ): void {
    if (!this.glowSprite) return;
    const anchorScreens: Array<{ x: number; y: number; alpha: number } | null> = new Array(this.anchors.length).fill(null);
    const speakerBoost = opts.cue?.dialogue ? 1.16 : 1;
    const white = WHITE;

    for (let i = 0; i < drawCount; i++) {
      const star = this.stars[i];
      const spinX = star.spiralX * spinCos - star.spiralY * spinSin;
      const spinY = star.spiralX * spinSin + star.spiralY * spinCos;
      const morph = formation * star.morph;
      let x = star.baseX + (spinX - star.baseX) * morph * 0.9;
      let y = star.baseY + (spinY - star.baseY) * morph * 0.9;
      let z = star.baseZ + (star.spiralZ - star.baseZ) * morph * 0.8;

      if (splitAmount > 0.01) {
        const w = splitAmount * 0.58 * (0.35 + star.morph * 0.65);
        x += (star.clusterX - x) * w;
        y += (star.clusterY - y) * w;
        z += (star.clusterZ - z) * w;
      }

      // A burst pushes the field outward from the centre before it settles.
      const push = this.burstPulse * 0.32;
      x *= 1 + push;
      y *= 1 + push;
      if (opts.cue?.motif === "ocean" || opts.cue?.motif === "rain") {
        y += Math.sin(star.baseX * 2.2 + this.time * 0.6) * formation * 0.075;
      } else if (opts.cue?.motif === "storm" || opts.cue?.motif === "battle") {
        x += Math.sin(star.baseZ * 2.1 + this.time * 0.9) * formation * 0.04;
      }

      const p = projectPoint(x, y, z, width, height, camera);
      if (!p.visible || p.x < -40 || p.y < -40 || p.x > width + 40 || p.y > height + 40) continue;

      const twinkle = 0.72 + 0.28 * Math.sin(star.phase + this.time * star.speed);
      const fog = clamp(1.4 - p.depth * 0.13, 0.35, 1);
      const reveal = clamp(this.presence * 1.9 - star.appear * 0.85, 0, 1);
      let alpha = star.baseAlpha * (0.35 + this.energy * 0.75) * twinkle * fog * reveal * brightness;
      if (star.anchor) alpha *= 1.45;
      if (activeSplit !== 0 && star.side === activeSplit) alpha *= speakerBoost;
      alpha = clamp(alpha, 0, 1);
      if (alpha <= 0.006) continue;

      const size = clamp(star.size * p.scale * 0.0045, 0.6, 17);
      if (star.anchor || size > 1.05) {
        const glowSize = size * (star.anchor ? 8.5 : 4.8);
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.glowSprite, p.x - glowSize / 2, p.y - glowSize / 2, glowSize, glowSize);
        ctx.globalAlpha = 1;
        const coreSize = Math.max(0.7, size * 0.42);
        ctx.fillStyle = rgba(white, clamp(alpha * 1.6, 0, 1));
        ctx.fillRect(p.x - coreSize / 2, p.y - coreSize / 2, coreSize, coreSize);
      } else {
        ctx.fillStyle = rgba(white, alpha);
        ctx.fillRect(p.x, p.y, Math.max(0.6, size), Math.max(0.6, size));
      }

      if (star.anchor && star.anchorIndex >= 0) {
        anchorScreens[star.anchorIndex] = { x: p.x, y: p.y, alpha: clamp(alpha * 1.4, 0, 1) };
      }
    }

    // Constellations: thin white links between the brightest anchors.
    const lineAlpha = clamp((0.1 + this.energy * 0.24 + this.beatEnv * 0.1) * brightness, 0, 0.8);
    if (lineAlpha > 0.004) {
      ctx.strokeStyle = rgba(WHITE, lineAlpha);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const pair of this.anchorPairs) {
        const a = anchorScreens[pair.a];
        const b = anchorScreens[pair.b];
        if (!a || !b) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }

    // During a detected two-voice exchange, the two clusters are joined by a
    // faint, flickering link. This is the only semantic "character" in v1.
    if (opts.cue?.dialogue && splitAmount > 0.12) {
      let left: { x: number; y: number } | null = null;
      let right: { x: number; y: number } | null = null;
      for (const a of anchorScreens) {
        if (!a) continue;
        if (!left || a.x < left.x) left = a;
        if (!right || a.x > right.x) right = a;
      }
      if (left && right) {
        const alpha = clamp(splitAmount * (0.08 + this.beatEnv * 0.16 + this.energy * 0.1) * brightness, 0, 0.6);
        if (alpha > 0.004) {
          ctx.setLineDash([3 + Math.sin(this.time * 2) * 2, 9]);
          ctx.strokeStyle = rgba(WHITE, alpha);
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(left.x, left.y);
          ctx.lineTo(right.x, right.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
  }

  private drawBursts(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
    reduced: boolean,
  ): void {
    if (reduced) return;
    for (const p of this.bursts) {
      const head = projectPoint(p.x, p.y, p.z, width, height, camera);
      const tail = projectPoint(p.px, p.py, p.pz, width, height, camera);
      if (!head.visible || !tail.visible) continue;
      const a = clamp((p.life / p.maxLife) * 0.82 * brightness, 0, 1);
      ctx.strokeStyle = rgba(WHITE, a);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
    }
  }

  private drawSparks(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    camera: { yaw: number; pitch: number; zoom: number; driftX: number; driftY: number },
    brightness: number,
    reduced: boolean,
  ): void {
    for (const p of this.sparks) {
      const pos = projectPoint(p.x, p.y, p.z, width, height, camera);
      if (!pos.visible) continue;
      const alpha = clamp((p.life / p.maxLife) * 0.5 * brightness, 0, 1);
      if (alpha <= 0.004) continue;
      const size = clamp(p.size * pos.scale * 0.003, 0.6, 7);
      if (!reduced && this.glowSprite) {
        const g = size * 4;
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.glowSprite, pos.x - g / 2, pos.y - g / 2, g, g);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = rgba(WHITE, alpha);
        ctx.fillRect(pos.x, pos.y, Math.max(0.7, size), Math.max(0.7, size));
      }
    }
  }

  dispose(): void {
    this.unsubBeat?.();
    this.unsubSection?.();
    this.unsubBeat = null;
    this.unsubSection = null;
    this.bursts = [];
    this.sparks = [];
  }
}
