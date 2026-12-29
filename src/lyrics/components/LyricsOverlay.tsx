import { useAppState } from "../../state/AppState";
import { useLyrics } from "../useLyrics";
import { LyricsView } from "./LyricsView";

/** Full-screen transparent overlay window that renders the lyrics. */
export function LyricsOverlay() {
  const { settings, session, palette } = useAppState();
  const state = useLyrics(
    { title: session.title, artist: session.artist, album: session.album, durationMs: session.durationMs },
    settings,
  );
  return (
    <div className="overlay-root lyrics-overlay">
      <LyricsView state={state} settings={settings} palette={palette} />
    </div>
  );
}
