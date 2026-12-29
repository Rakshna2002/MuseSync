import { describe, expect, it } from "vitest";
import { EventBus, musicEvents, type MusicEvent } from "../../src/shared/eventBus";
import { SectionTracker, TempoEstimator, foldBpm, sectionName } from "../../src/shared/musicDirector";
import { blendPalettes, contrastRatio, hexToRgb } from "../../src/shared/color";
import { defaultSettings } from "../../src/shared/types";

describe("event bus", () => {
  it("delivers events to subscribers of the matching type only", () => {
    const bus = new EventBus();
    const beats: number[] = [];
    const sections: number[] = [];
    bus.on("beat", (e) => beats.push(e.beatIndex));
    bus.on("section", (e) => sections.push(e.level));
    bus.emit({ type: "beat", time: 10, beatIndex: 3, barIndex: 1, beatInBar: 3, bpm: 120 });
    bus.emit({ type: "section", time: 20, level: 2, name: "peak", previous: 1, energy: 0.8 });
    expect(beats).toEqual([3]);
    expect(sections).toEqual([2]);
  });

  it("unsubscribes cleanly and isolates listener errors", () => {
    const bus = new EventBus();
    const seen: MusicEvent[] = [];
    const off = bus.on("bar", (e) => seen.push(e));
    bus.emit({ type: "bar", time: 1, barIndex: 0, bpm: null });
    off();
    bus.emit({ type: "bar", time: 2, barIndex: 1, bpm: null });
    expect(seen).toHaveLength(1);

    bus.on("beat", () => {
      throw new Error("listener failed");
    });
    const ok: number[] = [];
    bus.on("beat", (e) => ok.push(e.beatIndex));
    expect(() => bus.emit({ type: "beat", time: 3, beatIndex: 7, barIndex: 1, beatInBar: 3, bpm: 120 })).not.toThrow();
    expect(ok).toEqual([7]);
  });

  it("exports a shared bus", () => {
    let count = 0;
    const off = musicEvents.on("lyricLine", () => {
      count += 1;
    });
    musicEvents.emit({ type: "lyricLine", time: 5, index: 0, playbackMs: 1000, text: "hello" });
    off();
    expect(count).toBe(1);
  });
});

describe("tempo estimation", () => {
  it("folds extreme tempos into 70..180 BPM", () => {
    expect(foldBpm(40)).toBe(80);
    expect(foldBpm(200)).toBe(100);
    expect(foldBpm(120)).toBe(120);
    expect(foldBpm(0)).toBe(0);
  });

  it("estimates BPM from evenly spaced beats", () => {
    const tempo = new TempoEstimator();
    expect(tempo.pushBeat(0)).toBeNull();
    expect(tempo.pushBeat(500)).toBeNull();
    expect(tempo.pushBeat(1000)).toBe(120);
    expect(tempo.pushBeat(1500)).toBe(120);
    expect(tempo.pushBeat(2000)).toBe(120);
  });

  it("ignores an implausible gap and resets", () => {
    const tempo = new TempoEstimator();
    tempo.pushBeat(0);
    tempo.pushBeat(500);
    tempo.pushBeat(1000);
    // A 3 s gap is outside the accepted interval range, so tempo stays stable.
    tempo.pushBeat(4000);
    expect(tempo.pushBeat(4500)).toBe(120);
    tempo.reset();
    expect(tempo.pushBeat(0)).toBeNull();
  });
});

describe("section tracker", () => {
  const run = (tracker: SectionTracker, from: number, to: number, energy: number, startAt: number) => {
    let last = { changed: false, level: null as number | null, energy: 0 };
    for (let t = from; t <= to; t += 200) {
      const r = tracker.push(energy, t + startAt);
      if (r.level !== null) last = { changed: r.changed, level: r.level, energy: r.energy };
    }
    return last;
  };

  it("classifies quiet, steady and loud passages", () => {
    const quiet = new SectionTracker();
    expect(run(quiet, 0, 2000, 0.2, 0).level).toBe(0);
    const steady = new SectionTracker();
    expect(run(steady, 0, 2000, 0.52, 0).level).toBe(1);
    const loud = new SectionTracker();
    expect(run(loud, 0, 2000, 0.85, 0).level).toBe(2);
    expect(sectionName(0)).toBe("calm");
    expect(sectionName(1)).toBe("groove");
    expect(sectionName(2)).toBe("peak");
  });

  it("reports a sustained energy lift and then a drop", () => {
    const tracker = new SectionTracker();
    run(tracker, 0, 8000, 0.22, 0);
    // Move into a louder, chorus-like passage. The first frames smooth the energy.
    let switchedToPeak = false;
    for (let t = 0; t < 8000; t += 200) {
      const r = tracker.push(0.82, 9000 + t);
      if (r.changed && r.level === 2) {
        switchedToPeak = true;
        break;
      }
    }
    expect(switchedToPeak).toBe(true);
    let switchedToCalm = false;
    for (let t = 0; t < 12000; t += 200) {
      const r = tracker.push(0.2, 20000 + t);
      if (r.changed && r.level === 0) {
        switchedToCalm = true;
        break;
      }
    }
    expect(switchedToCalm).toBe(true);
  });

  it("does not switch on one short spike", () => {
    const tracker = new SectionTracker();
    run(tracker, 0, 8000, 0.24, 0);
    const r = tracker.push(0.95, 8200);
    expect(r.changed).toBe(false);
    expect(r.level).toBe(0);
  });
});

describe("palette and contrast helpers", () => {
  it("blendPalettes returns audio palette at 0 and art palette at 1", () => {
    const art = [{ r: 255, g: 0, b: 0 }, { r: 255, g: 0, b: 0 }, { r: 255, g: 0, b: 0 }];
    const audio = [{ r: 0, g: 0, b: 255 }, { r: 0, g: 0, b: 255 }, { r: 0, g: 0, b: 255 }];
    expect(blendPalettes(art, audio, 0)[0]).toEqual({ r: 0, g: 0, b: 255 });
    expect(blendPalettes(art, audio, 1)[0]).toEqual({ r: 255, g: 0, b: 0 });
    // Hue-path blending keeps a red/blue mix vivid (magenta) instead of muddy,
    // and easing keeps the upper slider range closer to the cover colour.
    const mid = blendPalettes(art, audio, 0.5)[0];
    expect(mid.r).toBeGreaterThan(240);
    expect(mid.g).toBeLessThan(10);
    expect(mid.b).toBeGreaterThan(150);
    const mostlyArt = blendPalettes(art, audio, 0.85)[0];
    expect(mostlyArt.r).toBeGreaterThan(240);
    expect(mostlyArt.b).toBeLessThan(80);
  });

  it("default lyric colours are readable on a dark text panel", () => {
    const white = hexToRgb(defaultSettings.lyrics.highlightColor);
    const panel = { r: 0, g: 0, b: 0 };
    expect(contrastRatio(white, panel)).toBeGreaterThan(7);
  });

  it("new settings defaults exist for both engines", () => {
    expect(defaultSettings.ambient.theme).toBe("adaptive");
    expect(defaultSettings.ambient.artInfluence).toBeGreaterThan(0);
    expect(defaultSettings.lyrics.mode).toBe("readable");
    expect(defaultSettings.lyrics.highContrast).toBe(false);
    expect(defaultSettings.line.enabled).toBe(false);
    expect(defaultSettings.line.colorMode).toBe("auto");
    expect(defaultSettings.version).toBe(5);
  });
});
