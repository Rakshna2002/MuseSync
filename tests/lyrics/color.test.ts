import { describe, expect, it } from "vitest";
import { hexToRgb, mixRgb, rgba, samplePalette, toHex } from "../../src/shared/color";
import { defaultSettings, trackKey } from "../../src/shared/types";
import { applyTick, clock, positionNow, resetClock } from "../../src/shared/playback";

describe("colour helpers", () => {
  it("parses hex values", () => {
    expect(hexToRgb("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
    expect(hexToRgb("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(hexToRgb("zzzzzz")).toEqual({ r: 255, g: 255, b: 255 });
    expect(hexToRgb("#abc")).toEqual({ r: 170, g: 187, b: 204 });
  });
  it("mixes and formats", () => {
    const m = mixRgb({ r: 0, g: 0, b: 0 }, { r: 100, g: 200, b: 255 }, 0.5);
    expect(toHex(m)).toBe("#326480");
    expect(rgba({ r: 10, g: 20, b: 30 }, 2)).toBe("rgba(10, 20, 30, 1.000)");
  });
  it("samples a palette across ends", () => {
    const pal = [
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 0, b: 0 },
      { r: 255, g: 255, b: 255 },
    ];
    expect(samplePalette(pal, 0)).toEqual(pal[0]);
    expect(samplePalette(pal, 0.5)).toEqual(pal[1]);
    expect(samplePalette(pal, 1)).toEqual(pal[2]);
    expect(samplePalette(pal, 0.25)).toEqual({ r: 127.5, g: 0, b: 0 });
  });
});

describe("settings defaults (frontend mirror)", () => {
  it("has all three ambient themes available and sane defaults", () => {
    expect(defaultSettings.ambient.theme).toBe("adaptive");
    expect(defaultSettings.lyrics.style).toBe("kinetic");
    expect(defaultSettings.lyrics.enabled).toBe(false);
    expect(defaultSettings.ambient.enabled).toBe(false);
  });
  it("builds a stable track key", () => {
    expect(trackKey({ artist: " Artist ", title: "Song" })).toBe("artist|song");
    expect(trackKey({ artist: null, title: null })).toBe("|");
  });
});

describe("playback clock", () => {
  it("tracks media position and extrapolates while playing", () => {
    resetClock();
    applyTick({ positionMs: 10000, isPlaying: true, durationMs: 200000 });
    const p1 = positionNow();
    expect(p1).toBeGreaterThanOrEqual(10000);
    expect(p1).toBeLessThan(10300);
    expect(clock.durationMs).toBe(200000);
    // Extrapolation grows over real time.
    const t0 = performance.now();
    while (performance.now() - t0 < 60) {
      /* wait ~60 ms */
    }
    expect(positionNow()).toBeGreaterThan(p1 + 30);
  });

  it("does not advance when paused", () => {
    applyTick({ positionMs: 20000, isPlaying: false });
    const p = positionNow();
    const t0 = performance.now();
    while (performance.now() - t0 < 40) {
      /* wait */
    }
    expect(positionNow()).toBe(p);
  });

  it("uses an internal clock when no media position exists", () => {
    resetClock();
    applyTick({ isPlaying: true } as never);
    const p = positionNow();
    expect(p).toBeGreaterThanOrEqual(0);
    const t0 = performance.now();
    while (performance.now() - t0 < 50) {
      /* wait */
    }
    expect(positionNow()).toBeGreaterThan(p);
  });
});
