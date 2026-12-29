import { useEffect, useState } from "react";
import { getMusicDirectorState, type MusicDirectorState } from "../shared/musicDirector";

/** Live tempo and section readout for control panels (not used by overlay loops). */
export function useMusicDirector(intervalMs = 250): MusicDirectorState {
  const [state, setState] = useState<MusicDirectorState>(() => getMusicDirectorState());
  useEffect(() => {
    const id = window.setInterval(() => setState(getMusicDirectorState()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return state;
}
