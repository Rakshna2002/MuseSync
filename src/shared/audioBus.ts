import { safeListen } from "./api";
import type { AudioFrame } from "./types";

/**
 * Shared, mutable audio state. Updated by backend "audio-frame" events and read by
 * requestAnimationFrame loops. Kept outside React so no re-renders happen per frame.
 */
export interface AudioBusState {
  bands: Float32Array;
  level: number;
  bass: number;
  treble: number;
  centroid: number;
  beatPulse: number;
  beatCount: number;
  lastBeatAt: number;
  active: boolean;
  lastFrameAt: number;
}

export const audioBus: AudioBusState = {
  bands: new Float32Array(6),
  level: 0,
  bass: 0,
  treble: 0,
  centroid: 0,
  beatPulse: 0,
  beatCount: 0,
  lastBeatAt: 0,
  active: false,
  lastFrameAt: 0,
};

/** Decayed beat pulse 0..1, computed from the time of the last beat. */
export function beatPulseNow(now: number): number {
  if (!audioBus.lastBeatAt) return 0;
  const dt = now - audioBus.lastBeatAt;
  if (dt < 0 || dt > 1200) return 0;
  return Math.exp(-dt / 230);
}

let started = false;

export function initAudioBus(): void {
  if (started) return;
  started = true;
  void safeListen<AudioFrame>("audio-frame", (f) => {
    if (Array.isArray(f.bands)) {
      for (let i = 0; i < 6; i++) audioBus.bands[i] = f.bands[i] ?? 0;
    }
    audioBus.level = f.level ?? 0;
    audioBus.bass = f.bass ?? 0;
    audioBus.treble = f.treble ?? 0;
    audioBus.centroid = f.centroid ?? 0;
    audioBus.active = !!f.active;
    const now = performance.now();
    if (f.beat) {
      audioBus.lastBeatAt = now;
      audioBus.beatCount += 1;
    }
    audioBus.beatPulse = beatPulseNow(now);
    audioBus.lastFrameAt = now;
  });
}
