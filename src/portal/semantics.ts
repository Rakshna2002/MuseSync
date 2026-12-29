import type { LyricMood, LyricMotif, LyricScenePlan } from "../lyrics/narrative/semantics";

export interface PortalCue {
  /** The current line is part of a detected two-speaker exchange. */
  dialogue: boolean;
  /** -1 = left cluster is active, +1 = right cluster, 0 = shared. */
  split: -1 | 0 | 1;
  speaker: string | null;
  mood: LyricMood;
  valence: number;
  motif: LyricMotif;
  lineIndex: number;
}

/**
 * Converts one local lyric scene plan into a restrained Portal cue. Portal does
 * not display lyric text; it only uses dialogue, mood and motif to bias the
 * monochrome scene. Missing lyrics simply return null.
 */
export function portalCueFromPlan(plan: LyricScenePlan | null | undefined): PortalCue | null {
  if (!plan) return null;
  const dialogue = !!plan.dialogue && plan.speakerIndex >= 0;
  let split: -1 | 0 | 1 = 0;
  if (dialogue && plan.speakerIndex === 0) split = -1;
  else if (dialogue && plan.speakerIndex === 1) split = 1;
  return {
    dialogue,
    split,
    speaker: plan.speaker,
    mood: plan.mood,
    valence: Math.max(-1, Math.min(1, plan.valence)),
    motif: plan.motif,
    lineIndex: plan.index,
  };
}
