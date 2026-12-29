import { api, safeListen } from "./api";
import type { PlaybackTick } from "./types";

/**
 * Playback clock. Uses the media-session position from the backend and
 * extrapolates it with a local high-resolution clock between ticks.
 * Falls back to an internal clock when the media session gives no position.
 */
export const clock = {
  positionMs: 0,
  durationMs: 0,
  isPlaying: false,
  at: 0,
  hasMediaPosition: false,
  internalStartedAt: 0,
  internalBase: 0,
};

export function applyTick(t: Partial<PlaybackTick>): void {
  const now = performance.now();
  if (typeof t.positionMs === "number" && t.positionMs >= 0) {
    clock.positionMs = t.positionMs;
    clock.at = now;
    clock.hasMediaPosition = true;
    if (clock.isPlaying === false && t.isPlaying) {
      // Fresh play: keep the internal clock in step as a fallback.
      clock.internalBase = t.positionMs;
      clock.internalStartedAt = now;
    }
  } else if (clock.isPlaying) {
    // No media position available: continue with the internal clock.
    clock.internalBase = nowPosition(now);
    clock.internalStartedAt = now;
  }
  if (typeof t.isPlaying === "boolean") {
    if (t.isPlaying && !clock.isPlaying && !clock.hasMediaPosition) {
      clock.internalBase = clock.internalBase;
      clock.internalStartedAt = now;
    }
    clock.isPlaying = t.isPlaying;
  }
  if (typeof t.durationMs === "number" && t.durationMs > 0) {
    clock.durationMs = t.durationMs;
  }
}

function nowPosition(now: number): number {
  if (!clock.isPlaying) return clock.positionMs;
  if (clock.hasMediaPosition) {
    return clock.positionMs + (now - clock.at);
  }
  return clock.internalBase + (now - clock.internalStartedAt);
}

/** Current playback position in milliseconds (offset applied by the caller). */
export function positionNow(): number {
  return Math.max(0, nowPosition(performance.now()));
}

export function resetClock(): void {
  clock.positionMs = 0;
  clock.durationMs = 0;
  clock.at = performance.now();
  clock.hasMediaPosition = false;
  clock.internalBase = 0;
  clock.internalStartedAt = performance.now();
}

let started = false;

export function initPlayback(): void {
  if (started) return;
  started = true;
  void safeListen<PlaybackTick>("playback-tick", (t) => applyTick(t));
  void api.getMusicSession().then((s) => {
    applyTick({ positionMs: s.positionMs ?? undefined, durationMs: s.durationMs ?? undefined, isPlaying: s.isPlaying });
  });
}
