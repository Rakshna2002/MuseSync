import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LINE_ACCENT,
  LINE_BACKGROUND,
  LINE_MIN_CONTRAST,
  contrastHint,
  ensureContrast,
  normalizeHex,
  resolveLinePalette,
} from "../../src/line/color";
import {
  LINE_IMPACT_BRAKE_SECONDS,
  LINE_IMPACT_PACE,
  LINE_PATH_SAMPLES,
  LINE_PULSE_TAU,
  LINE_SPLIT_TAU,
  MAX_LINE_SPAN,
  MIN_LINE_SPAN,
  MinimalLineRenderer,
  buildFrameGeometry,
  framePerimeter,
  frameRadius,
  inwardNormalAt,
  lineInset,
  mod,
  pointOnFrame,
  ribbonSpanTarget,
  taperAt,
  type LineFrameState,
} from "../../src/line/renderer/minimalLineRenderer";
import {
  buildStageBackgroundCss,
  clearStageBackgroundCache,
  fallbackStageSwatches,
  normalizeStageSwatch,
  stageAccentFor,
  stageArtSize,
  stageLayout,
  stageSwatchesFor,
} from "../../src/line/stage";
import { resolveReducedMotion } from "../../src/line/motion";
import { contrastRatio, hexToRgb, rgbToHsl, toHex } from "../../src/shared/color";
import { defaultSettings, type LineColorMode } from "../../src/shared/types";
import { audioBus } from "../../src/shared/audioBus";
import { musicEvents } from "../../src/shared/eventBus";

function emitBeat(time: number) {
  musicEvents.emit({ type: "beat", time, beatIndex: 0, barIndex: 0, beatInBar: 0, bpm: 120 });
}

function resetBus() {
  audioBus.active = false;
  audioBus.level = 0;
  audioBus.bass = 0;
  audioBus.treble = 0;
  audioBus.centroid = 0;
  audioBus.beatPulse = 0;
  audioBus.lastBeatAt = 0;
  for (let i = 0; i < audioBus.bands.length; i++) audioBus.bands[i] = 0;
}

const palette = resolveLinePalette("#30c890", "auto", "#7c5cff");

function baseState(overrides: Partial<LineFrameState> = {}): LineFrameState {
  return {
    enabled: true,
    paused: false,
    audioEnabled: true,
    reducedMotion: false,
    intensity: 0.8,
    thickness: 3,
    glowRadius: 20,
    speed: 0.45,
    reach: 0.5,
    sensitivity: 0.7,
    reactivity: true,
    direction: "cw",
    palette,
    ...overrides,
  };
}

/** Step a renderer from 0 to ms at ~60 fps. */
function warm(r: MinimalLineRenderer, state: LineFrameState, ms: number): number {
  let last = 0;
  for (let t = 0; t <= ms; t += 16) {
    r.update(t, state);
    last = t;
  }
  return last;
}

function setSteadyAudio(level: number, bass: number) {
  resetBus();
  audioBus.active = true;
  audioBus.level = level;
  audioBus.bass = bass;
}

beforeEach(() => {
  resetBus();
  clearStageBackgroundCache();
});

afterEach(() => {
  resetBus();
});

describe("Line colour pipeline", () => {
  it("normalises valid hex values and rejects bad input", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("ff8800")).toBe("#ff8800");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("")).toBeNull();
    expect(normalizeHex(undefined)).toBeNull();
  });

  it("brightens dark colours until they meet 4.5:1 on the dark overlay", () => {
    for (const hex of ["#000000", "#141414", "#2a0505", "#081040", "#3b2b00"]) {
      const result = ensureContrast(hexToRgb(hex));
      expect(result.ratio, hex).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
      expect(contrastRatio(result.color, LINE_BACKGROUND), hex).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
      expect(result.adjusted, hex).toBe(true);
      expect(result.color.r + result.color.g + result.color.b, hex).toBeLessThan(740);
    }
  });

  it("keeps hue and raises lightness for dark saturated colours", () => {
    const red = ensureContrast(hexToRgb("#7a1010"));
    const before = rgbToHsl(hexToRgb("#7a1010"));
    const after = rgbToHsl(red.color);
    expect(red.ratio).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
    expect(after.l).toBeGreaterThan(before.l);
    expect(Math.abs(after.h - before.h)).toBeLessThan(2);
    expect(after.s).toBeGreaterThan(0.45);
  });

  it("leaves a colour that already passes unchanged", () => {
    const bright = hexToRgb("#ffcc66");
    const result = ensureContrast(bright);
    expect(result.adjusted).toBe(false);
    expect(result.color).toEqual(bright);
    expect(result.ratio).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
  });

  it("auto mode uses the album accent and falls back to violet", () => {
    const auto = resolveLinePalette("#30c890", "auto", "#ff0000");
    expect(auto.source).toBe("auto");
    expect(auto.rawHex).toBe("#30c890");
    expect(auto.hex).not.toBe("#ff0000");
    expect(auto.contrast).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
    const fallback = resolveLinePalette("not-a-colour", "auto", "#ff0000");
    expect(fallback.rawHex).toBe(DEFAULT_LINE_ACCENT);
    const missing = resolveLinePalette(null, "auto", "#ff0000");
    expect(missing.rawHex).toBe(DEFAULT_LINE_ACCENT);
  });

  it("custom mode uses the manual pick and reports adjustment", () => {
    const custom = resolveLinePalette("#30c890", "custom", "#200030");
    expect(custom.source).toBe("custom");
    expect(custom.rawHex).toBe("#200030");
    expect(custom.adjusted).toBe(true);
    expect(custom.contrast).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
    expect(contrastHint(custom)).toContain("Brightened");
    const back = resolveLinePalette("#30c890", "auto", "#200030");
    expect(back.rawHex).toBe("#30c890");
    expect(back.source).toBe("auto");
  });

  it("handles near-black, near-white and mid-tone covers", () => {
    for (const accent of ["#050505", "#fafafa", "#7b7b7b", "#ffd0e0"]) {
      const p = resolveLinePalette(accent, "auto", "#7c5cff");
      expect(p.contrast, accent).toBeGreaterThanOrEqual(LINE_MIN_CONTRAST);
      expect(p.hex.startsWith("#")).toBe(true);
    }
  });

  it("adds a complementary secondary glow at low mix without changing the core", () => {
    const p = resolveLinePalette("#d23a3a", "auto", "#7c5cff");
    const coreHue = rgbToHsl(p.core).h;
    const compHue = rgbToHsl(p.complement).h;
    const delta = Math.abs((((compHue - coreHue + 540) % 360) - 180));
    expect(delta).toBeGreaterThan(130);
    expect(p.glow.r).toBeGreaterThanOrEqual(p.glow.b);
    expect(p.core).toEqual(ensureContrast(hexToRgb("#d23a3a")).color);
  });
});

describe("liquid perimeter geometry", () => {
  it("uses a rounded perimeter with an inset attached near the screen edge", () => {
    expect(framePerimeter(1000, 600, 20, 0)).toBeCloseTo(2 * (960 + 560), 5);
    const rounded = framePerimeter(1000, 600, 20, 20);
    expect(rounded).toBeCloseTo(2 * (960 - 40) + 2 * (560 - 40) + Math.PI * 40, 4);
    expect(frameRadius(1000, 600, 20)).toBeGreaterThan(16);
    expect(frameRadius(1000, 600, 20)).toBeLessThanOrEqual(38);
    expect(lineInset(3)).toBeGreaterThanOrEqual(4);
    expect(lineInset(10)).toBeLessThanOrEqual(12);
    expect(LINE_PATH_SAMPLES).toBe(144);
  });

  it("maps perimeter positions clockwise around the rounded frame", () => {
    const g = buildFrameGeometry(600, 400, 20, 20);
    const P = g.perimeter;
    expect(P).toBeCloseTo(framePerimeter(600, 400, 20, 20), 5);
    expect(pointOnFrame(g, 0)).toEqual({ x: 40, y: 20 });
    expect(pointOnFrame(g, g.straightW)).toEqual({ x: 560, y: 20 });
    // Rounded corner stays inside the frame bounds.
    const corner = pointOnFrame(g, g.straightW + g.arc / 2);
    expect(corner.x).toBeGreaterThan(540);
    expect(corner.x).toBeLessThanOrEqual(580);
    expect(corner.y).toBeGreaterThan(20);
    expect(corner.y).toBeLessThan(40);
    // Wrapping is the same physical point.
    expect(pointOnFrame(g, P + 10)).toEqual(pointOnFrame(g, 10));
    expect(pointOnFrame(g, -10)).toEqual(pointOnFrame(g, P - 10));
    expect(mod(-1, 1)).toBeCloseTo(0, 12);
  });

  it("points the inward normal into the screen on every side", () => {
    const g = buildFrameGeometry(600, 400, 20, 20);
    const top = inwardNormalAt(g, g.straightW / 2);
    expect(top.x).toBeCloseTo(0, 2);
    expect(top.y).toBeCloseTo(1, 2);
    const right = inwardNormalAt(g, g.straightW + g.arc + g.straightH / 2);
    expect(right.x).toBeCloseTo(-1, 2);
    expect(right.y).toBeCloseTo(0, 2);
    const bottom = inwardNormalAt(g, g.straightW * 2 + g.arc * 2 + g.straightH / 2);
    expect(bottom.x).toBeCloseTo(0, 2);
    expect(bottom.y).toBeCloseTo(-1, 2);
    const left = inwardNormalAt(g, g.straightW * 2 + g.arc * 3 + (g.straightH * 3) / 2);
    expect(left.x).toBeCloseTo(1, 2);
    expect(left.y).toBeCloseTo(0, 2);
  });

  it("tapers at head and tail and is broadest in the middle", () => {
    expect(taperAt(0)).toBe(0);
    expect(taperAt(1)).toBe(0);
    expect(taperAt(0.5)).toBeCloseTo(1, 5);
    expect(taperAt(0.2)).toBeGreaterThan(0);
    expect(taperAt(0.2)).toBeLessThan(1);
    expect(taperAt(0.8)).toBeCloseTo(taperAt(0.2), 5);
    expect(taperAt(0.08)).toBeLessThan(taperAt(0.25));
  });

  it("keeps the span above half the perimeter and clamps it to 53.5–79%", () => {
    expect(MIN_LINE_SPAN).toBeCloseTo(0.535, 5);
    expect(MAX_LINE_SPAN).toBeCloseTo(0.79, 5);
    expect(ribbonSpanTarget(0, 0, 0, 0)).toBeCloseTo(MIN_LINE_SPAN, 5);
    expect(ribbonSpanTarget(0.5, 0, 0, 0)).toBeGreaterThan(0.5);
    expect(ribbonSpanTarget(0.5, 0, 0, 0)).toBeGreaterThan(MIN_LINE_SPAN);
    expect(ribbonSpanTarget(1, 1, 1, 1)).toBeLessThanOrEqual(MAX_LINE_SPAN);
    expect(ribbonSpanTarget(1, 1, 1, 1)).toBeGreaterThan(ribbonSpanTarget(0.5, 0, 0, 0));
    expect(ribbonSpanTarget(5, 2, 2, 2)).toBeCloseTo(MAX_LINE_SPAN, 5);
    // The two-corner minimum always stays above half the perimeter.
    for (const reach of [0, 0.25, 0.5, 0.75, 1]) {
      for (const e of [0, 0.5, 1]) {
        const span = ribbonSpanTarget(reach, e, 0, 0);
        expect(span).toBeGreaterThan(0.5);
        expect(span).toBeLessThanOrEqual(MAX_LINE_SPAN);
      }
    }
  });
});

describe("liquid Line engine state and motion", () => {
  it("fades in and out independently, and clears when toggled off", () => {
    const r = new MinimalLineRenderer();
    r.update(0, baseState());
    for (let t = 16; t <= 800; t += 16) r.update(t, baseState());
    expect(r.getVisibility()).toBeGreaterThan(0.95);
    for (let t = 816; t <= 1800; t += 16) r.update(t, baseState({ enabled: false }));
    expect(r.getVisibility()).toBe(0);
    for (let t = 1816; t <= 2600; t += 16) r.update(t, baseState());
    expect(r.getVisibility()).toBeGreaterThan(0.95);
    r.dispose();
  });

  it("resolves motion preference with the manual override", () => {
    expect(resolveReducedMotion("auto", true)).toBe(true);
    expect(resolveReducedMotion("auto", false)).toBe(false);
    expect(resolveReducedMotion("full", true)).toBe(false);
    expect(resolveReducedMotion("gentle", false)).toBe(true);
  });

  it("ships with fifth-version defaults and the new reach control", () => {
    const l = defaultSettings.line;
    expect(defaultSettings.version).toBe(5);
    expect(l.enabled).toBe(false);
    expect(l.colorMode).toBe("auto");
    expect(l.customColor).toBe("#7c5cff");
    expect(l.reactivity).toBe(true);
    expect(l.reach).toBe(0.5);
    expect(l.direction).toBe("cw");
    expect(l.motion).toBe("auto");
    expect(l.thickness).toBeGreaterThanOrEqual(2);
    expect(l.thickness).toBeLessThanOrEqual(5);
    // Legacy fields remain for settings-file compatibility.
    expect(l.segments).toBeGreaterThanOrEqual(1);
    expect("enabled" in defaultSettings.ambient).toBe(true);
    expect("enabled" in defaultSettings.lyrics).toBe(true);
    expect(defaultSettings.ambient.enabled).toBe(false);
    expect(defaultSettings.lyrics.enabled).toBe(false);
  });

  it("starts near the two-corner minimum and lengthens with reach, energy, beats and impacts", () => {
    const r = new MinimalLineRenderer();
    const st = baseState();
    warm(r, st, 1200);
    const quietSpan = r.getSpan();
    expect(quietSpan).toBeGreaterThanOrEqual(MIN_LINE_SPAN);
    expect(quietSpan).toBeGreaterThan(0.5);
    expect(quietSpan).toBeLessThan(0.65);
    // More reach lengthens the quiet body without breaking the clamp.
    const r2 = new MinimalLineRenderer();
    warm(r2, baseState({ reach: 1 }), 1600);
    expect(r2.getSpan()).toBeGreaterThan(quietSpan + 0.02);
    expect(r2.getSpan()).toBeLessThanOrEqual(MAX_LINE_SPAN);
    // Loud audio lengthens the body, beats extend it further, then it eases back.
    setSteadyAudio(0.85, 0.8);
    const r3 = new MinimalLineRenderer();
    let last = warm(r3, baseState(), 2200);
    const loudSpan = r3.getSpan();
    expect(loudSpan).toBeGreaterThan(quietSpan + 0.03);
    expect(loudSpan).toBeLessThanOrEqual(MAX_LINE_SPAN);
    emitBeat(last);
    r3.update(last + 16, baseState());
    r3.update(last + 32, baseState());
    // Span eases, so check that the target is higher after the beat.
    expect(ribbonSpanTarget(0.5, 0.8, r3.getPulse(), r3.getImpact())).toBeGreaterThan(ribbonSpanTarget(0.5, 0.8, 0, 0));
    r.dispose();
    r2.dispose();
    r3.dispose();
  });

  it("wraps around the perimeter without a visible jump in either direction", () => {
    setSteadyAudio(0.9, 0.85);
    for (const direction of ["cw", "ccw"] as const) {
      const r = new MinimalLineRenderer();
      const st = baseState({ direction, speed: 1 });
      let prev = 0;
      let travelled = 0;
      for (let t = 0; t <= 14000; t += 16) {
        r.update(t, st);
        const head = r.getHeadPosition();
        if (t > 0) {
          const forward = direction === "cw" ? mod(head - prev, 1) : mod(prev - head, 1);
          expect(forward, `${direction} at ${t}`).toBeGreaterThanOrEqual(-1e-9);
          expect(forward, `${direction} at ${t}`).toBeLessThan(0.02);
          travelled += forward;
        }
        prev = head;
      }
      expect(travelled, direction).toBeGreaterThan(0.9);
      expect(direction === "cw" ? r.getVelocity() > 0 : r.getVelocity() < 0, direction).toBe(true);
      r.dispose();
      resetBus();
      setSteadyAudio(0.9, 0.85);
    }
  });

  it("changes travel direction smoothly when the user changes direction", () => {
    setSteadyAudio(0.3, 0.2);
    const r = new MinimalLineRenderer();
    warm(r, baseState({ direction: "cw" }), 800);
    expect(r.getVelocity()).toBeGreaterThan(0);
    let t = 800;
    for (let i = 0; i < 80; i++) {
      t += 16;
      r.update(t, baseState({ direction: "ccw" }));
    }
    expect(r.getVelocity()).toBeLessThan(0);
    r.dispose();
  });

  it("fires one pulse per beat and decays pulse and split with their time constants", () => {
    setSteadyAudio(0.55, 0.5);
    const r = new MinimalLineRenderer();
    const st = baseState();
    // Let the initial impact brake end and its pulse/split fade out.
    const last = warm(r, st, 3200);
    expect(r.getPulse()).toBeLessThan(0.01);
    expect(r.getSplit()).toBeLessThan(0.02);
    emitBeat(last);
    r.update(last + 16, st);
    const pulse0 = r.getPulse();
    const split0 = r.getSplit();
    expect(pulse0).toBeGreaterThan(0.35);
    expect(split0).toBeGreaterThan(0.15);
    expect(pulse0).toBeLessThanOrEqual(1);
    expect(split0).toBeLessThanOrEqual(1);
    // No new beats: one onset must not re-trigger every frame.
    let t = last + 16;
    for (let i = 0; i < 24; i++) {
      t += 16;
      r.update(t, st);
    }
    const pulse1 = r.getPulse();
    const split1 = r.getSplit();
    expect(pulse1).toBeLessThan(pulse0);
    expect(split1).toBeLessThan(split0);
    const pulseRatio = pulse1 / pulse0;
    const splitRatio = split1 / split0;
    const expectedPulse = Math.exp(-0.384 / LINE_PULSE_TAU);
    const expectedSplit = Math.exp(-0.384 / LINE_SPLIT_TAU);
    expect(pulseRatio).toBeGreaterThan(expectedPulse * 0.75);
    expect(pulseRatio).toBeLessThan(expectedPulse * 1.25);
    expect(splitRatio).toBeGreaterThan(expectedSplit * 0.72);
    expect(splitRatio).toBeLessThan(expectedSplit * 1.28);
    // Further decay keeps approaching zero.
    for (let i = 0; i < 60; i++) {
      t += 16;
      r.update(t, st);
    }
    expect(r.getPulse()).toBeLessThan(0.02);
    expect(r.getSplit()).toBeLessThan(0.03);
    r.dispose();
  });

  it("brakes a strong impact to about 35% target pace, then resumes without reversing", () => {
    setSteadyAudio(0.55, 0.5);
    const r = new MinimalLineRenderer();
    const st = baseState();
    // Let the startup transient brake finish before measuring.
    let t = warm(r, st, 2200);
    const vBefore = r.getVelocity();
    expect(vBefore).toBeGreaterThan(0);
    expect(r.isBraking()).toBe(false);
    const headBefore = r.getHeadPosition();

    // Sudden strong bass/loudness rise triggers an impact.
    audioBus.level = 0.92;
    audioBus.bass = 0.95;
    t += 16;
    r.update(t, st);
    expect(r.isBraking()).toBe(true);
    expect(r.getImpact()).toBeGreaterThan(0.4);
    expect(r.getSplit()).toBeGreaterThan(0.3);

    let minVelocity = r.getVelocity();
    let maxForwardStep = 0;
    let prevHead = headBefore;
    // Keep sound steady for the brake window and the recovery.
    for (let i = 0; i < 20; i++) {
      t += 16;
      r.update(t, st);
      minVelocity = Math.min(minVelocity, r.getVelocity());
      const step = mod(r.getHeadPosition() - prevHead, 1);
      maxForwardStep = Math.max(maxForwardStep, step);
      prevHead = r.getHeadPosition();
      expect(step).toBeGreaterThanOrEqual(0);
    }
    // Around 0.32 s into the brake, pace is near 35% and velocity is still forward.
    expect(r.getBrake()).toBeGreaterThan(0.75);
    expect(r.getVelocity()).toBeGreaterThan(0);
    expect(r.getVelocity()).toBeLessThan(vBefore * 0.75);
    expect(r.getVelocity()).toBeGreaterThan(vBefore * 0.25);
    expect(maxForwardStep).toBeLessThan(0.02);
    expect(minVelocity).toBeGreaterThan(0);

    // After the ~0.9 s brake ends the pace recovers smoothly, still forward.
    let vDuringBrake = r.getVelocity();
    for (let i = 0; i < 66; i++) {
      t += 16;
      r.update(t, st);
      expect(r.getVelocity()).toBeGreaterThan(0);
      expect(mod(r.getHeadPosition() - prevHead, 1)).toBeGreaterThanOrEqual(0);
      prevHead = r.getHeadPosition();
      if (i < 35) vDuringBrake = Math.min(vDuringBrake, r.getVelocity());
    }
    expect(LINE_IMPACT_BRAKE_SECONDS).toBeCloseTo(0.9, 2);
    expect(LINE_IMPACT_PACE).toBeCloseTo(0.35, 2);
    expect(r.isBraking()).toBe(false);
    expect(r.getBrake()).toBeLessThan(0.35);
    expect(r.getVelocity()).toBeGreaterThan(vDuringBrake * 1.3);
    expect(r.getVelocity()).toBeGreaterThan(0);
    r.dispose();
  });

  it("suppresses splits, beat pulses and speed under reduced motion", () => {
    setSteadyAudio(0.6, 0.55);
    const normal = new MinimalLineRenderer();
    const gentle = new MinimalLineRenderer();
    let last = warm(normal, baseState(), 2600);
    warm(gentle, baseState({ reducedMotion: true }), 2600);
    expect(normal.getVelocity()).toBeGreaterThan(gentle.getVelocity() * 2);
    emitBeat(last);
    last += 16;
    normal.update(last, baseState());
    gentle.update(last, baseState({ reducedMotion: true }));
    expect(normal.getPulse()).toBeGreaterThan(0.3);
    expect(normal.getSplit()).toBeGreaterThan(0.15);
    expect(gentle.getPulse()).toBeLessThan(0.02);
    expect(gentle.getSplit()).toBeLessThan(0.02);
    // Gentle motion still moves forward, just much slower.
    expect(gentle.getVelocity()).toBeGreaterThan(0);
    normal.dispose();
    gentle.dispose();
  });

  it("ignores audio and beats when audio reactivity is off", () => {
    setSteadyAudio(0.7, 0.6);
    const reactive = new MinimalLineRenderer();
    const steady = new MinimalLineRenderer();
    let last = warm(reactive, baseState(), 2200);
    warm(steady, baseState({ reactivity: false }), 2200);
    expect(reactive.getVelocity()).toBeGreaterThan(steady.getVelocity() * 1.25);
    emitBeat(last);
    last += 16;
    reactive.update(last, baseState());
    steady.update(last, baseState({ reactivity: false }));
    expect(reactive.getPulse()).toBeGreaterThan(0.3);
    expect(steady.getPulse()).toBeLessThan(0.001);
    expect(steady.getSplit()).toBeLessThan(0.001);
    reactive.dispose();
    steady.dispose();
  });

  it("keeps flowing slowly with no audio and pauses beats while paused", () => {
    const r = new MinimalLineRenderer();
    let last = warm(r, baseState(), 1200);
    const vIdle = r.getVelocity();
    expect(vIdle).toBeGreaterThan(0);
    expect(r.getSpan()).toBeGreaterThan(0.5);
    emitBeat(last);
    last += 16;
    r.update(last, baseState({ paused: true }));
    expect(r.getPulse()).toBeLessThan(0.01);
    const pausedHead = r.getHeadPosition();
    for (let i = 0; i < 30; i++) {
      last += 16;
      r.update(last, baseState({ paused: true }));
    }
    expect(r.getVelocity()).toBeGreaterThan(0);
    expect(r.getVelocity()).toBeLessThan(vIdle * 0.65);
    expect(r.getHeadPosition()).toBeCloseTo(pausedHead, 6);
    r.dispose();
  });

  it("eases the core colour toward a new cover accent instead of snapping", () => {
    const green = resolveLinePalette("#30c890", "auto", "#7c5cff");
    const red = resolveLinePalette("#e03535", "auto", "#7c5cff");
    const r = new MinimalLineRenderer();
    let t = warm(r, baseState({ palette: green }), 1600);
    const before = r.getCoreColorHex();
    expect(before).toBe(green.hex);
    t += 16;
    r.update(t, baseState({ palette: red }));
    const mid = r.getCoreColorHex();
    expect(mid).not.toBe(green.hex);
    expect(mid).not.toBe(red.hex);
    for (let i = 0; i < 200; i++) {
      t += 16;
      r.update(t, baseState({ palette: red }));
    }
    expect(r.getCoreColorHex()).toBe(red.hex);
    r.dispose();
  });
});

describe("stage colour and layout helpers", () => {
  const customLine = { colorMode: "custom" as LineColorMode, customColor: "#ff7a00" };

  it("uses the cover accent on stage even when desktop Line is custom", () => {
    expect(stageAccentFor(true, "#30c890", customLine)).toBe("#30c890");
    expect(stageAccentFor(false, "#30c890", customLine)).toBe("#ff7a00");
    expect(stageAccentFor(false, null, { colorMode: "auto", customColor: "#ff7a00" })).toBe(DEFAULT_LINE_ACCENT);
    expect(stageAccentFor(true, "zzz", customLine, "#123456")).toBe("#123456");
  });

  it("honestly separates cover swatches from configured-colour fallbacks", () => {
    const fromCover = stageSwatchesFor(true, ["#d23a3a", "#3b7cff"], "#ff7a00");
    expect(fromCover.fromCover).toBe(true);
    expect(fromCover.swatches).toEqual(["#d23a3a", "#3b7cff"]);
    const withoutArt = stageSwatchesFor(false, ["#d23a3a", "#3b7cff"], "#ff7a00");
    expect(withoutArt.fromCover).toBe(false);
    expect(withoutArt.swatches[0]).not.toBe("#d23a3a");
    expect(withoutArt.swatches).toHaveLength(2);
    const autoNoArt = stageSwatchesFor(true, [], "#1aa79b");
    expect(autoNoArt.fromCover).toBe(false);
    expect(autoNoArt.swatches).toEqual(fallbackStageSwatches("#1aa79b"));
  });

  it("keeps cover hue or neutral character while making white text readable", () => {
    const covers: Array<{ hex: string; hueRange?: [number, number]; neutral?: boolean }> = [
      { hex: "#d23a3a", hueRange: [340, 20] },
      { hex: "#e0b030", hueRange: [28, 65] },
      { hex: "#1aa79b", hueRange: [160, 190] },
      { hex: "#2b5fd9", hueRange: [205, 235] },
      { hex: "#9a9a9a", neutral: true },
      { hex: "#555555", neutral: true },
    ];
    for (const c of covers) {
      const out = normalizeStageSwatch(c.hex, "primary");
      const hsl = rgbToHsl(out);
      expect(contrastRatio(out, { r: 255, g: 255, b: 255 }), c.hex).toBeGreaterThanOrEqual(4.5);
      if (c.neutral) {
        expect(hsl.s, c.hex).toBeLessThan(0.02);
        expect(hsl.l, c.hex).toBeGreaterThan(0.2);
      } else {
        const sourceHsl = rgbToHsl(hexToRgb(c.hex));
        const diff = Math.abs((((hsl.h - sourceHsl.h + 540) % 360) - 180));
        expect(diff, c.hex).toBeLessThan(4);
        expect(hsl.s, c.hex).toBeGreaterThan(0.45);
      }
      const second = normalizeStageSwatch(c.hex, "secondary");
      expect(contrastRatio(second, { r: 255, g: 255, b: 255 }), `${c.hex} second`).toBeGreaterThanOrEqual(4.5);
    }
    // A fallback derived from a neutral accent stays neutral.
    const neutralFallback = fallbackStageSwatches("#b0b0b0");
    expect(rgbToHsl(hexToRgb(neutralFallback[0])).s).toBeLessThan(0.02);
    expect(rgbToHsl(hexToRgb(neutralFallback[1])).s).toBeLessThan(0.02);
  });

  it("gives different Colour Stage backgrounds for red, gold, teal, blue and grey covers", () => {
    const pairs: Array<[string, string]> = [
      ["#d23a3a", "#f0a03c"],
      ["#e0b030", "#c0642a"],
      ["#1aa79b", "#2b5fd9"],
      ["#2b5fd9", "#1aa79b"],
      ["#9a9a9a", "#6a6a6a"],
    ];
    const backgrounds = new Set<string>();
    for (const pair of pairs) {
      const css = buildStageBackgroundCss("colour", true, pair, "#ff7a00", 1920, 1080);
      expect(css).toContain("radial-gradient");
      expect(css).toContain("linear-gradient");
      backgrounds.add(css);
      // Cached: identical inputs return the same value.
      expect(buildStageBackgroundCss("colour", true, pair, "#ff7a00", 1920, 1080)).toBe(css);
    }
    expect(backgrounds.size).toBe(pairs.length);
    // Neutral grey cover must not pull in the fallback brand violet.
    const grey = buildStageBackgroundCss("colour", true, ["#9a9a9a", "#6a6a6a"], "#ff7a00", 1920, 1080);
    expect(grey.toLowerCase()).not.toContain("#7c5cff");
    expect(grey.toLowerCase()).not.toContain("#ff7a00");
    // Black Stage is always true black and does not build a colour field.
    expect(buildStageBackgroundCss("black", true, ["#d23a3a", "#3b7cff"], "#ff7a00", 1920, 1080)).toBe("#000000");
    // Changing the cover or size rebuilds the cached key.
    const changed = buildStageBackgroundCss("colour", true, ["#1aa79b", "#2b5fd9"], "#ff7a00", 1280, 720);
    expect(changed).not.toBe(buildStageBackgroundCss("colour", true, ["#d23a3a", "#f0a03c"], "#ff7a00", 1920, 1080));
  });

  it("sizes the artwork card within the 55% height, 600 px and 39% width caps", () => {
    expect(stageArtSize(1440, 1000)).toBe(550);
    expect(stageArtSize(1920, 1080)).toBe(594);
    expect(stageArtSize(3000, 1400)).toBe(600);
    expect(stageArtSize(1000, 1000)).toBe(390);
    expect(stageArtSize(1366, 768)).toBe(422);
    // Short displays scale down to leave room for tracker and metadata.
    expect(stageArtSize(1366, 360)).toBeLessThan(0.55 * 360);
    expect(stageArtSize(800, 400)).toBeLessThanOrEqual(400 - 190);
    expect(stageArtSize(320, 240)).toBeGreaterThanOrEqual(96);
  });

  it("places metadata clear of the ribbon and the centred artwork", () => {
    const line = { thickness: 3, glowRadius: 20 };
    for (const [w, h] of [
      [1440, 1000],
      [1920, 1080],
      [1366, 768],
      [1280, 720],
    ] as const) {
      const { artSize, edgeInset, metaWidth } = stageLayout(w, h, line);
      const artLeft = (w - artSize) / 2;
      expect(edgeInset).toBeGreaterThanOrEqual(54);
      expect(metaWidth).toBeGreaterThan(120);
      expect(edgeInset + metaWidth).toBeLessThanOrEqual(artLeft - 8);
    }
    const thick = stageLayout(1440, 1000, { thickness: 9, glowRadius: 60 });
    const thin = stageLayout(1440, 1000, { thickness: 2, glowRadius: 8 });
    expect(thick.edgeInset).toBeGreaterThan(thin.edgeInset);
    expect(thick.metaWidth).toBeLessThan(thin.metaWidth);
    expect(toHex(normalizeStageSwatch("#9a9a9a", "primary"))).not.toBe("#7c5cff");
  });
});
