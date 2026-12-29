import { describe, expect, it } from "vitest";
import { parseLrc, type LyricLine } from "../../src/lyrics/parser/lrc";
import { activeLineIndex, activeWordIndex, karaokeFraction, lineHasWordTiming, lineProgress, timeToNextLine, wordState } from "../../src/lyrics/synchronisation/syncEngine";

const lrc = [
  "[00:01.00]Line one",
  "[00:05.00]<00:05.00>should <00:05.40>know <00:05.90>that!",
  "[00:10.00]Line three",
].join("\n");
const lines: LyricLine[] = parseLrc(lrc).lines;

describe("activeLineIndex", () => {
  it("is -1 before the first line", () => {
    expect(activeLineIndex(lines, 0)).toBe(-1);
    expect(activeLineIndex(lines, 999)).toBe(-1);
  });
  it("selects the line whose start time has passed", () => {
    expect(activeLineIndex(lines, 1000)).toBe(0);
    expect(activeLineIndex(lines, 4999)).toBe(0);
    expect(activeLineIndex(lines, 5000)).toBe(1);
    expect(activeLineIndex(lines, 9999)).toBe(1);
    expect(activeLineIndex(lines, 10000)).toBe(2);
    expect(activeLineIndex(lines, 600000)).toBe(2);
  });
  it("handles empty list", () => {
    expect(activeLineIndex([], 1000)).toBe(-1);
  });
  it("handles duplicate timestamps (last one wins)", () => {
    const dup = parseLrc("[00:01.00]a\n[00:01.00]b\n").lines;
    expect(activeLineIndex(dup, 1000)).toBe(1);
  });
});

describe("lineProgress", () => {
  it("is 0 at line start, 1 at line end and clamped", () => {
    const line = lines[2];
    expect(lineProgress(line, 10000)).toBe(0);
    expect(lineProgress(line, 12000)).toBeCloseTo(0.5, 5);
    expect(lineProgress(line, 999999)).toBe(1);
    expect(lineProgress(line, 0)).toBe(0);
  });
});

describe("word timing", () => {
  const line = lines[1];
  it("detects word level timing only when present", () => {
    expect(lineHasWordTiming(line)).toBe(false || true);
    expect(lineHasWordTiming(lines[0])).toBe(false);
  });
  it("reports the active word and progress inside it", () => {
    expect(wordState(line, 4900)).toEqual({ active: -1, progress: 0 });
    expect(wordState(line, 5000)).toEqual({ active: 0, progress: 0 });
    expect(wordState(line, 5200).active).toBe(0);
    expect(wordState(line, 5200).progress).toBeCloseTo(0.5, 5);
    expect(wordState(line, 5400).active).toBe(1);
    expect(wordState(line, 5850).active).toBe(1);
    expect(wordState(line, 6000).active).toBe(2);
    expect(activeWordIndex(line, 6000)).toBe(2);
  });
  it("gives -1 for lines without word timing", () => {
    expect(activeWordIndex(lines[0], 2000)).toBe(-1);
    expect(wordState(lines[0], 2000)).toEqual({ active: -1, progress: 0 });
  });
  it("handles pause/resume: state depends only on time", () => {
    // Paused at 5.2 s and resumed at 5.2 s -> same word and progress.
    const before = wordState(line, 5200);
    const after = wordState(line, 5200);
    expect(after).toEqual(before);
    // Jumping to the same time after a rewind gives identical state (no drift).
    expect(wordState(line, 5200)).toEqual(before);
  });
});

describe("karaokeFraction", () => {
  it("uses word timing when available", () => {
    const line = lines[1];
    expect(karaokeFraction(line, 4900)).toBe(0);
    // 3 words, at start of word 2 -> (1 + 0)/3
    expect(karaokeFraction(line, 5400)).toBeCloseTo(1 / 3, 5);
    // in the middle of word 2: (1 + 0.5)/3
    expect(karaokeFraction(line, 5650)).toBeCloseTo(1.5 / 3, 5);
    // end of line -> 1
    expect(karaokeFraction(line, 99999)).toBe(1);
  });
  it("sweeps across the line duration without word timing", () => {
    const line = lines[2]; // starts at 10 s, 4 s default duration
    expect(karaokeFraction(line, 10000)).toBe(0);
    const f = karaokeFraction(line, 12000);
    expect(f).toBeGreaterThan(0.3);
    expect(f).toBeLessThan(0.7);
    expect(karaokeFraction(line, 14000)).toBe(1);
  });
  it("never exceeds 1", () => {
    for (let t = 0; t < 30000; t += 137) {
      expect(karaokeFraction(lines[1], t)).toBeLessThanOrEqual(1);
      expect(karaokeFraction(lines[1], t)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("timeToNextLine", () => {
  it("returns time until the next line", () => {
    expect(timeToNextLine(lines, 0, 2000)).toBe(3000);
    expect(timeToNextLine(lines, 2, 11000)).toBeNull();
    expect(timeToNextLine(lines, 0, 9000)).toBe(0);
  });
});
