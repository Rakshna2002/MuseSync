import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { defaultSettings, type AudioStatus, type DisplayInfo, type LyricsResponse, type MusicSession, type Settings, type StageKind } from "./types";

export const isTauri = typeof window !== "undefined" && typeof (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ === "object";

async function inv<T>(cmd: string, args: Record<string, unknown> | undefined, fallback: T): Promise<T> {
  if (!isTauri) return fallback;
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    console.error(`[api] ${cmd} failed`, e);
    return fallback;
  }
}

/** Invoke a command and let failures reach the caller (used by Portal and stage enter/exit). */
async function invStrict<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) return undefined as T;
  return invoke<T>(cmd, args);
}

export function safeListen<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (!isTauri) return Promise.resolve(() => {});
  return listen<T>(event, (e) => handler(e.payload)).catch(() => () => {});
}

export const api = {
  // The main WebView can load before Rust has managed AppState. Retry briefly
  // so the window shows the saved settings instead of falling back to defaults.
  getSettings: async (): Promise<Settings> => {
    if (!isTauri) return defaultSettings;
    let lastError: unknown;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      try {
        return await invoke<Settings>("get_settings");
      } catch (error) {
        lastError = error;
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    }
    console.error("[api] get_settings failed", lastError);
    return defaultSettings;
  },
  saveSettings: (settings: Settings) => inv<Settings>("save_settings", { settings }, settings),
  getMusicSession: () =>
    inv<MusicSession>("get_music_session", undefined, {
      title: null,
      artist: null,
      album: null,
      isPlaying: false,
      positionMs: null,
      durationMs: null,
      artworkPath: null,
      audioActive: false,
    }),
  getAudioStatus: () =>
    inv<AudioStatus>("get_audio_status", undefined, { running: false, device: null, sampleRate: 0, error: null, backend: "WASAPI loopback" }),
  listDisplays: () => inv<DisplayInfo[]>("list_displays", undefined, []),
  pickLrcFile: () => inv<string | null>("pick_lrc_file", undefined, null),
  readLrcFile: (path: string) => inv<string | null>("read_lrc_file", { path }, null),
  lookupLyrics: (args: { title: string; artist: string; album: string; durationMs: number | null; cache: boolean }) =>
    inv<LyricsResponse>("lookup_lyrics", args, { source: "none", synced: null, plain: null, instrumental: false, message: "Not available outside the desktop app" }),
  quitApp: () => invStrict<void>("quit_app"),
  enterPortal: () => invStrict<void>("enter_portal"),
  exitPortal: () => invStrict<void>("exit_portal"),
  enterStage: (kind: StageKind) => invStrict<void>("enter_stage", { kind }),
  exitStage: () => invStrict<void>("exit_stage"),
  getLineStage: () => inv<string | null>("get_line_stage", undefined, null),
};
