import { audioBus } from "./audioBus";
import { musicEvents, type SectionLevel, type SectionName } from "./eventBus";
import { safeListen } from "./api";
import { trackKey, type MusicSession } from "./types";

/** Fold a tempo into a comfortable visual range (70..180 BPM). */
export function foldBpm(bpm: number): number {
  if (!isFinite(bpm) || bpm <= 0) return 0;
  let b = bpm;
  while (b < 70) b *= 2;
  while (b > 180) b /= 2;
  return b;
}

/** Estimates tempo from the intervals between detected beats. */
export class TempoEstimator {
  private lastBeatAt: number | null = null;
  private intervals: number[] = [];

  pushBeat(now: number): number | null {
    if (this.lastBeatAt !== null) {
      const interval = now - this.lastBeatAt;
      if (interval >= 180 && interval <= 1600) {
        this.intervals.push(interval);
        if (this.intervals.length > 8) this.intervals.shift();
      }
    }
    this.lastBeatAt = now;
    if (this.intervals.length < 2) return null;
    const sorted = [...this.intervals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median <= 0) return null;
    return Math.round(foldBpm(60000 / median));
  }

  reset(): void {
    this.lastBeatAt = null;
    this.intervals = [];
  }
}

export interface SectionPushResult {
  changed: boolean;
  level: SectionLevel | null;
  previous: SectionLevel | null;
  energy: number;
}

/**
 * Tracks the slow energy curve of the song and reports movement between three
 * dynamic sections: calm (verse-like), groove (steady), peak (chorus-like).
 * It is a live heuristic, so it reacts to sustained energy changes instead of
 * guessing a fixed song form.
 */
export class SectionTracker {
  private short = 0;
  private baseline = 0;
  private samples = 0;
  private current: SectionLevel | null = null;
  private candidate: SectionLevel | null = null;
  private candidateSince = 0;
  private sectionSince = 0;
  private lastPushAt = 0;
  private score = 0;

  push(energy: number, now: number): SectionPushResult {
    if (this.lastPushAt > 0 && now - this.lastPushAt < 200) {
      return { changed: false, level: this.current, previous: null, energy: this.score };
    }
    this.lastPushAt = now;
    const e = Math.max(0, Math.min(1, energy));
    if (this.samples === 0) {
      this.short = e;
      this.baseline = e;
    } else {
      // Warm up the baseline quickly, then track it slowly (~10 s).
      const baseAlpha = this.samples < 10 ? 0.3 : 0.018;
      this.short += (e - this.short) * 0.22;
      this.baseline += (e - this.baseline) * baseAlpha;
    }
    this.samples += 1;
    this.score = Math.max(0, Math.min(1, this.short + 0.16 * (this.short - this.baseline)));

    const level = this.classify(this.score);
    if (this.current === null) {
      if (this.candidate !== null && this.candidate !== level) {
        this.candidate = level;
        this.candidateSince = now;
        return { changed: false, level: null, previous: null, energy: this.score };
      }
      if (this.candidate === null) {
        this.candidate = level;
        this.candidateSince = now;
      }
      if (this.samples >= 6 && now - this.candidateSince >= 250) {
        this.current = level;
        this.sectionSince = now;
        this.candidate = null;
        return { changed: true, level, previous: null, energy: this.score };
      }
      return { changed: false, level: null, previous: null, energy: this.score };
    }

    if (level === this.current) {
      this.candidate = null;
      return { changed: false, level: this.current, previous: null, energy: this.score };
    }
    if (this.candidate !== level) {
      this.candidate = level;
      this.candidateSince = now;
      return { changed: false, level: this.current, previous: null, energy: this.score };
    }
    // Require a sustained change, and do not flap immediately after a switch.
    if (now - this.candidateSince >= 2600 && now - this.sectionSince >= 5000) {
      const previous = this.current;
      this.current = level;
      this.sectionSince = now;
      this.candidate = null;
      return { changed: true, level, previous, energy: this.score };
    }
    return { changed: false, level: this.current, previous: null, energy: this.score };
  }

  private classify(score: number): SectionLevel {
    if (score >= 0.66) return 2;
    if (score <= 0.4) return 0;
    return 1;
  }

  reset(): void {
    this.short = 0;
    this.baseline = 0;
    this.samples = 0;
    this.current = null;
    this.candidate = null;
    this.candidateSince = 0;
    this.sectionSince = 0;
    this.lastPushAt = 0;
    this.score = 0;
  }
}

export function sectionName(level: SectionLevel): SectionName {
  if (level === 0) return "calm";
  if (level === 2) return "peak";
  return "groove";
}

export interface MusicDirectorState {
  bpm: number | null;
  beatIndex: number;
  barIndex: number;
  beatInBar: number;
  section: SectionLevel;
  sectionName: SectionName;
  energy: number;
  active: boolean;
}

const tempo = new TempoEstimator();
const sections = new SectionTracker();
const state: MusicDirectorState = {
  bpm: null,
  beatIndex: 0,
  barIndex: 0,
  beatInBar: 0,
  section: 1,
  sectionName: "groove",
  energy: 0,
  active: false,
};

let started = false;
let paused = false;
let lastBeatCount = 0;
let lastSectionAt = 0;
let lastTrackKey = "";

export function getMusicDirectorState(): MusicDirectorState {
  return { ...state };
}

export function setMusicDirectorPaused(value: boolean): void {
  paused = value;
  // Beats keep arriving while visualisations are paused. Skip them on resume.
  lastBeatCount = audioBus.beatCount;
}

function resetAnalysis(): void {
  tempo.reset();
  sections.reset();
  state.bpm = null;
  state.beatIndex = 0;
  state.barIndex = 0;
  state.beatInBar = 0;
  state.section = 1;
  state.sectionName = "groove";
  state.energy = 0;
  state.active = false;
  lastSectionAt = 0;
  lastBeatCount = audioBus.beatCount;
}

function combinedEnergy(): number {
  const lowMid = (audioBus.bands[2] ?? 0) * 0.5 + (audioBus.bands[3] ?? 0) * 0.5;
  return Math.max(0, Math.min(1, 0.5 * audioBus.level + 0.3 * audioBus.bass + 0.2 * (0.6 * lowMid + 0.4 * audioBus.treble)));
}

/**
 * Starts the shared musical clock processing once per window. It listens to
 * audio frames and the media session, then broadcasts beat, bar and section
 * events. Lyrics emit their own "lyricLine" events on the same bus.
 */
export function initMusicDirector(): void {
  if (started) return;
  started = true;

  void safeListen<MusicSession>("music-session", (session) => {
    const key = trackKey(session);
    if (key !== lastTrackKey) {
      lastTrackKey = key;
      resetAnalysis();
    }
  });

  const frame = () => {
    requestAnimationFrame(frame);
    const now = performance.now();
    if (paused) {
      lastBeatCount = audioBus.beatCount;
      return;
    }

    // Beat and bar events come from the analyser's beat flags.
    if (audioBus.beatCount !== lastBeatCount) {
      const newBeats = Math.min(2, Math.max(1, audioBus.beatCount - lastBeatCount));
      lastBeatCount = audioBus.beatCount;
      for (let i = 0; i < newBeats; i++) {
        const t = now - (newBeats - 1 - i) * 40;
        const bpm = tempo.pushBeat(t);
        state.bpm = bpm;
        const beatIndex = state.beatIndex;
        const beatInBar = beatIndex % 4;
        const barIndex = Math.floor(beatIndex / 4);
        state.beatInBar = beatInBar;
        state.barIndex = barIndex;
        if (beatInBar === 0) {
          musicEvents.emit({ type: "bar", time: t, barIndex, bpm });
        }
        musicEvents.emit({ type: "beat", time: t, beatIndex, barIndex, beatInBar, bpm });
        state.beatIndex += 1;
      }
    }

    // Section changes follow sustained changes in loudness and low/mid energy.
    state.active = audioBus.active;
    if (audioBus.active) {
      const raw = combinedEnergy();
      if (now - lastSectionAt >= 200) {
        lastSectionAt = now;
        const result = sections.push(raw, now);
        state.energy = result.energy;
        if (result.changed && result.level !== null) {
          state.section = result.level;
          state.sectionName = sectionName(result.level);
          musicEvents.emit({
            type: "section",
            time: now,
            level: result.level,
            name: state.sectionName,
            previous: result.previous,
            energy: result.energy,
          });
        }
      }
    }
  };
  requestAnimationFrame(frame);
}
