import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../shared/api";
import { trackKey, type Settings } from "../shared/types";
import { parseLrc, parsePlainLyrics, type ParsedLyrics } from "./parser/lrc";

export type LyricsLoadState = "idle" | "loading" | "ready" | "unsynced" | "unavailable" | "empty";

export interface LyricsState {
  lyrics: ParsedLyrics | null;
  status: LyricsLoadState;
  message: string;
  source: string;
  fromLocal: boolean;
}

export interface TrackInfo {
  title: string | null;
  artist: string | null;
  album: string | null;
  durationMs: number | null;
}

/**
 * Loads lyrics for the current track: local LRC association first, then online lookup
 * (LRCLIB through the Rust backend) when enabled. Never invents lyric text.
 */
export function useLyrics(track: TrackInfo, settings: Settings, enabled = true): LyricsState {
  const [state, setState] = useState<LyricsState>({ lyrics: null, status: "idle", message: "", source: "none", fromLocal: false });
  const key = trackKey(track);
  const title = track.title ?? "";
  const artist = track.artist ?? "";
  const album = track.album ?? "";
  // Round the duration to whole seconds: media-session duration values can jitter
  // by a few milliseconds between polls, which must not reload the lyrics.
  const durationSec = typeof track.durationMs === "number" && track.durationMs > 0 ? Math.round(track.durationMs / 1000) : null;
  const durationMs = durationSec !== null ? durationSec * 1000 : null;
  const localPath = settings.lrcAssociations[key];
  const onlineLookup = settings.lyrics.onlineLookup;
  const cache = settings.general.cacheLyrics;
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    if (!enabled) {
      setState({ lyrics: null, status: "idle", message: "Lyric effects are off", source: "none", fromLocal: false });
      return;
    }
    if (!title) {
      setState({ lyrics: null, status: "empty", message: "Play a track to see lyrics", source: "none", fromLocal: false });
      return;
    }
    let cancelled = false;
    const apply = (next: LyricsState) => {
      if (!cancelled && requestId.current === id) setState(next);
    };

    const run = async () => {
      apply({ lyrics: null, status: "loading", message: "Loading lyrics…", source: "none", fromLocal: !!localPath });
      if (localPath) {
        const text = await api.readLrcFile(localPath);
        if (text) {
          const parsed = parseLrc(text);
          if (parsed.synced && parsed.lines.length > 0) {
            apply({ lyrics: parsed, status: "ready", message: `Local LRC: ${parsed.lines.length} lines`, source: "local", fromLocal: true });
            return;
          }
          if (parsed.plainLines.length > 0) {
            apply({
              lyrics: parsePlainLyrics(parsed.plainLines.join("\n")),
              status: "unsynced",
              message: "Local file has no timestamps. Showing text only.",
              source: "local",
              fromLocal: true,
            });
            return;
          }
        }
        apply({ lyrics: null, status: "unavailable", message: "Local LRC file is empty or unreadable", source: "none", fromLocal: true });
        return;
      }
      if (!onlineLookup) {
        apply({ lyrics: null, status: "unavailable", message: "Online lookup is off. Choose a local LRC file.", source: "none", fromLocal: false });
        return;
      }
      const res = await api.lookupLyrics({ title, artist, album, durationMs, cache });
      if (res.synced && res.synced.trim().length > 0) {
        const parsed = parseLrc(res.synced);
        if (parsed.synced && parsed.lines.length > 0) {
          apply({ lyrics: parsed, status: "ready", message: `Synced lyrics (${res.source})`, source: res.source, fromLocal: false });
          return;
        }
      }
      if (res.plain && res.plain.trim().length > 0) {
        apply({
          lyrics: parsePlainLyrics(res.plain),
          status: "unsynced",
          message: `Only unsynchronised lyrics found (${res.source})`,
          source: res.source,
          fromLocal: false,
        });
        return;
      }
      if (res.instrumental) {
        apply({ lyrics: null, status: "unavailable", message: "Instrumental track", source: res.source, fromLocal: false });
        return;
      }
      apply({ lyrics: null, status: "unavailable", message: res.message || "No lyrics found for this track", source: res.source, fromLocal: false });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [enabled, key, title, artist, album, durationSec, localPath, onlineLookup, cache]);

  return useMemo(() => state, [state]);
}
