import type { LyricLine } from "../parser/lrc";

/**
 * Lyrics synchronisation helpers. All functions are pure: the caller passes the
 * current playback time in milliseconds (already shifted by the manual offset).
 */

/** Index of the line that is active at timeMs, or -1 before the first line. */
export function activeLineIndex(lines: LyricLine[], timeMs: number): number {
  if (lines.length === 0) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= timeMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Progress through a line, 0..1. */
export function lineProgress(line: LyricLine, timeMs: number): number {
  const end = line.end ?? line.time + 4000;
  if (end <= line.time) return timeMs >= line.time ? 1 : 0;
  return Math.max(0, Math.min(1, (timeMs - line.time) / (end - line.time)));
}

/** True when the line has usable word timestamps. */
export function lineHasWordTiming(line: LyricLine): boolean {
  return !!line.words && line.words.length > 0;
}

/**
 * For a word-timed line: index of the word being sung and progress within it (0..1).
 * Returns { active: -1, progress: 0 } before the first word.
 */
export function wordState(line: LyricLine, timeMs: number): { active: number; progress: number } {
  if (!line.words || line.words.length === 0) return { active: -1, progress: 0 };
  const words = line.words;
  let active = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].time <= timeMs) active = i;
    else break;
  }
  if (active < 0) return { active: -1, progress: 0 };
  const start = words[active].time;
  const end = active + 1 < words.length ? words[active + 1].time : line.end ?? start + 800;
  const span = Math.max(1, end - start);
  const progress = Math.max(0, Math.min(1, (timeMs - start) / span));
  return { active, progress };
}

/**
 * Highlight fraction for karaoke style. With word timestamps it is computed per
 * word; without them it sweeps smoothly across the line duration (line-level data
 * is never turned into individual word timings).
 */
export function karaokeFraction(line: LyricLine, timeMs: number): number {
  if (lineHasWordTiming(line)) {
    const words = line.words!;
    const total = words.length;
    const { active, progress } = wordState(line, timeMs);
    if (active < 0) return 0;
    return Math.min(1, (active + progress) / total);
  }
  return lineProgress(line, timeMs);
}

/** Index of the current word for word-level highlighting, or -1. */
export function activeWordIndex(line: LyricLine, timeMs: number): number {
  return wordState(line, timeMs).active;
}

/** Time until the next line change (for scheduling), or null. */
export function timeToNextLine(lines: LyricLine[], index: number, timeMs: number): number | null {
  const next = lines[index + 1];
  if (!next) return null;
  return Math.max(0, next.time - timeMs);
}
