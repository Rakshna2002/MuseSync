import { describe, expect, it } from "vitest";
import {
  OnsetTracker,
  PortalEventPolicy,
  hashSeed,
  isSeekJump,
  portalCameraPose,
  projectPoint,
  spectralFlux,
} from "../../src/portal/signals";
import { portalCueFromPlan } from "../../src/portal/semantics";
import { analyzeLyrics } from "../../src/lyrics/narrative/semantics";
import { defaultSettings } from "../../src/shared/types";

describe("portal analysis signals", () => {
  it("makes a stable track seed and changes it for another track", () => {
    expect(hashSeed("artist|song")).toBe(hashSeed("artist|song"));
    expect(hashSeed("artist|song")).not.toBe(hashSeed("artist|other"));
    expect(Number.isInteger(hashSeed(""))).toBe(true);
  });

  it("counts only positive spectral change", () => {
    expect(spectralFlux([0.1, 0.1, 0.1, 0.1, 0.1, 0.1], [0.1, 0.1, 0.1, 0.1, 0.1, 0.1])).toBe(0);
    expect(spectralFlux([0.1, 0.1, 0.1, 0.1, 0.1, 0.1], [0.5, 0.1, 0.1, 0.1, 0.1, 0.1])).toBeGreaterThan(0);
    expect(spectralFlux([0.8, 0.8, 0.8, 0.8, 0.8, 0.8], [0.1, 0.1, 0.1, 0.1, 0.1, 0.1])).toBe(0);
    // High bands are weighted more than low bands for instrument accents.
    const low = spectralFlux([0, 0, 0, 0, 0, 0], [0.4, 0, 0, 0, 0, 0]);
    const high = spectralFlux([0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0.4]);
    expect(high).toBeGreaterThan(low);
  });

  it("detects a clear onset and applies a refractory gap", () => {
    const tracker = new OnsetTracker();
    for (let i = 0; i < 20; i++) expect(tracker.push(0.02 + i * 0.0001, i * 16)).toBe(false);
    expect(tracker.push(0.6, 340)).toBe(true);
    expect(tracker.push(0.6, 440)).toBe(false);
    // After the refractory period a new, equally strong onset is allowed.
    expect(tracker.push(0.7, 760)).toBe(true);
    tracker.reset();
    expect(tracker.push(0.7, 800)).toBe(true);
  });

  it("reserves bursts for a transition into a high-energy section", () => {
    const policy = new PortalEventPolicy();
    expect(policy.canBurst(0, 2, 0.8, 1000, false)).toBe(true);
    // A second peak immediately afterwards is swallowed by the cooldown.
    expect(policy.canBurst(1, 2, 0.8, 2000, false)).toBe(false);
    // Entering a calm or groove section is never a burst.
    expect(policy.canBurst(2, 1, 0.9, 9000, false)).toBe(false);
    expect(policy.canBurst(0, 1, 0.9, 9000, false)).toBe(false);
    // Reduced motion and low energy suppress the burst.
    expect(policy.canBurst(1, 2, 0.8, 9000, true)).toBe(false);
    expect(policy.canBurst(1, 2, 0.2, 9000, false)).toBe(false);
    // After the long cooldown another genuine peak transition can burst.
    expect(policy.canBurst(1, 2, 0.8, 12000, false)).toBe(true);
  });

  it("gates small accents and disables them with reduced motion", () => {
    const policy = new PortalEventPolicy();
    expect(policy.canAccent(1000, 1, false)).toBe(true);
    expect(policy.canAccent(1500, 1, false)).toBe(false);
    expect(policy.canAccent(4400, 0, false)).toBe(true);
    expect(policy.canAccent(9000, 1, true)).toBe(false);
  });

  it("keeps camera drift slow and smaller with low motion", () => {
    const still = portalCameraPose(11.5, 0, 0.8);
    expect(still.yaw).toBe(0);
    expect(still.pitch).toBe(0);
    expect(still.driftX).toBe(0);
    expect(still.driftY).toBe(0);
    expect(still.zoom).toBe(1);
    const calm = portalCameraPose(11.5, 0.08, 0.8);
    const full = portalCameraPose(11.5, 1, 0.8);
    expect(Math.abs(full.yaw)).toBeGreaterThan(Math.abs(calm.yaw) * 4);
    expect(Math.abs(full.driftX)).toBeGreaterThan(Math.abs(calm.driftX) * 4);
  });

  it("treats a large forward or backward jump as a seek", () => {
    expect(isSeekJump(10000, 10120)).toBe(false);
    expect(isSeekJump(10000, 12400)).toBe(false);
    expect(isSeekJump(10000, 14000)).toBe(true);
    expect(isSeekJump(14000, 3000)).toBe(true);
    expect(isSeekJump(-1, 8000)).toBe(false);
    expect(isSeekJump(1000, Number.NaN)).toBe(false);
  });

  it("projects the scene centre to the centre of the screen", () => {
    const p = projectPoint(0, 0, 3, 1200, 800, { yaw: 0, pitch: 0, zoom: 1, driftX: 0, driftY: 0 });
    expect(p.visible).toBe(true);
    expect(p.x).toBeCloseTo(600, 5);
    expect(p.y).toBeCloseTo(400, 5);
    expect(p.depth).toBeCloseTo(3, 5);
    const right = projectPoint(0.5, 0, 3, 1200, 800, { yaw: 0, pitch: 0, zoom: 1, driftX: 0, driftY: 0 });
    const up = projectPoint(0, 0.5, 3, 1200, 800, { yaw: 0, pitch: 0, zoom: 1, driftX: 0, driftY: 0 });
    expect(right.x).toBeGreaterThan(p.x);
    expect(up.y).toBeLessThan(p.y);
    expect(projectPoint(0, 0, 0.1, 1200, 800, { yaw: 0, pitch: 0, zoom: 1, driftX: 0, driftY: 0 }).visible).toBe(false);
  });
});

describe("portal lyric semantics adapter", () => {
  it("maps dialogue labels to two alternating clusters", () => {
    const plans = analyzeLyrics(["Alice: I still love you", "Bob: we will fight the storm", "Alice: stay with me", "Bob: I must go"]);
    const a = portalCueFromPlan(plans[0]);
    const b = portalCueFromPlan(plans[1]);
    expect(a).not.toBeNull();
    expect(a!.dialogue).toBe(true);
    expect(a!.split).toBe(-1);
    expect(a!.speaker).toBe("Alice");
    expect(a!.motif).toBe("love");
    expect(b).not.toBeNull();
    expect(b!.dialogue).toBe(true);
    expect(b!.split).toBe(1);
    expect(b!.speaker).toBe("Bob");
    expect(b!.motif).toBe("storm");
    expect(portalCueFromPlan(plans[2])!.split).toBe(-1);
  });

  it("uses shared space for normal lines and returns null without lyrics", () => {
    const plans = analyzeLyrics(["a quiet ordinary line", "another ordinary line"]);
    const cue = portalCueFromPlan(plans[0]);
    expect(cue).not.toBeNull();
    expect(cue!.dialogue).toBe(false);
    expect(cue!.split).toBe(0);
    expect(cue!.mood).toBe("neutral");
    expect(portalCueFromPlan(null)).toBeNull();
    expect(portalCueFromPlan(undefined)).toBeNull();
  });

  it("shows mood and motif from the local lexicon", () => {
    const plans = analyzeLyrics(["we celebrate in golden light", "a haunted house in the dark"]);
    expect(portalCueFromPlan(plans[0])!.mood).toBe("uplifting");
    expect(portalCueFromPlan(plans[0])!.motif).toBe("celebration");
    expect(portalCueFromPlan(plans[1])!.mood).toBe("dark");
    expect(portalCueFromPlan(plans[1])!.motif).toBe("haunted");
  });
});

describe("portal settings", () => {
  it("has independent defaults and a fifth settings version", () => {
    expect(defaultSettings.version).toBe(5);
    const p = defaultSettings.portal;
    expect(p.enabled).toBe(true);
    expect(p.intensity).toBeGreaterThan(0);
    expect(p.motionMode).toBe("auto");
    expect(p.instrumentAccents).toBe(true);
    expect(p.lyricEffects).toBe(true);
    expect(p.showPanel).toBe(true);
    expect(p.density).toBeGreaterThan(0.4);
    expect(p.density).toBeLessThan(1.6);
    // Portal defaults do not alter the other engines.
    expect(defaultSettings.ambient.enabled).toBe(false);
    expect(defaultSettings.line.enabled).toBe(false);
    expect(defaultSettings.lyrics.enabled).toBe(false);
  });
});
