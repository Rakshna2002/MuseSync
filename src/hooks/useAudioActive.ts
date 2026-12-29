import { useEffect, useState } from "react";
import { audioBus } from "../shared/audioBus";
import { positionNow, clock } from "../shared/playback";

/** Re-renders a few times per second with the live audio activity flag. */
export function useAudioActive(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setActive(audioBus.active), 250);
    return () => window.clearInterval(id);
  }, []);
  return active;
}

/** Live playback position in ms for progress displays (updates 4 times per second). */
export function usePlaybackPosition(): { positionMs: number; durationMs: number; isPlaying: boolean } {
  const [state, setState] = useState({ positionMs: 0, durationMs: 0, isPlaying: false });
  useEffect(() => {
    const id = window.setInterval(() => {
      setState({ positionMs: positionNow(), durationMs: clock.durationMs, isPlaying: clock.isPlaying });
    }, 250);
    return () => window.clearInterval(id);
  }, []);
  return state;
}

export function formatDuration(ms: number): string {
  if (!isFinite(ms) || ms <= 0) return "0:00";
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
