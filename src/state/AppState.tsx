import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, safeListen } from "../shared/api";
import { setMusicDirectorPaused } from "../shared/musicDirector";
import {
  DEFAULT_LINE_ACCENT,
  DEFAULT_PALETTE,
  defaultSettings,
  type AmbientSettings,
  type ArtworkUpdate,
  type AudioSettings,
  type AudioStatus,
  type DisplayInfo,
  type EdgeVisual,
  type GeneralSettings,
  type LineSettings,
  type LyricsSettings,
  type PortalSettings,
  type MusicSession,
  type PlaybackTick,
  type Settings,
} from "../shared/types";

export interface AppContextValue {
  settings: Settings;
  session: MusicSession;
  palette: string[];
  /** Dominant colour from the current album art, used by the Line. */
  accent: string;
  /** Two cover swatches for the Colour Stage; empty when there is no artwork. */
  stageSwatches: string[];
  artworkUrl: string | null;
  displays: DisplayInfo[];
  audioStatus: AudioStatus;
  update: (fn: (s: Settings) => Settings) => void;
  patchAmbient: (p: Partial<AmbientSettings>) => void;
  patchLyrics: (p: Partial<LyricsSettings>) => void;
  patchLine: (p: Partial<LineSettings>) => void;
  setEdgeVisual: (mode: EdgeVisual) => void;
  patchPortal: (p: Partial<PortalSettings>) => void;
  patchGeneral: (p: Partial<GeneralSettings>) => void;
  patchAudio: (p: Partial<AudioSettings>) => void;
  refreshDisplays: () => void;
  resetSettings: () => void;
}

const emptySession: MusicSession = {
  title: null,
  artist: null,
  album: null,
  isPlaying: false,
  positionMs: null,
  durationMs: null,
  artworkPath: null,
  audioActive: false,
};

const defaultAudioStatus: AudioStatus = { running: false, device: null, sampleRate: 0, error: null, backend: "WASAPI loopback" };

const AppContext = createContext<AppContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [session, setSession] = useState<MusicSession>(emptySession);
  const [palette, setPalette] = useState<string[]>(DEFAULT_PALETTE);
  const [accent, setAccent] = useState<string>(DEFAULT_LINE_ACCENT);
  const [stageSwatches, setStageSwatches] = useState<string[]>([]);
  const [artworkUrl, setArtworkUrl] = useState<string | null>(null);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [audioStatus, setAudioStatus] = useState<AudioStatus>(defaultAudioStatus);
  const saveTimer = useRef<number | null>(null);
  const pending = useRef<Settings | null>(null);

  const refreshDisplays = useCallback(() => {
    void api.listDisplays().then(setDisplays);
  }, []);

  useEffect(() => {
    setMusicDirectorPaused(settings.general.paused);
  }, [settings.general.paused]);

  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];
    void api.getSettings().then((s) => alive && setSettings(s));
    void api.getMusicSession().then((s) => alive && setSession(s));
    void api.getAudioStatus().then((s) => alive && setAudioStatus(s));
    void api.listDisplays().then((d) => alive && setDisplays(d));
    void safeListen<Settings>("settings-updated", (s) => alive && setSettings(s)).then((u) => unlisteners.push(u));
    void safeListen<MusicSession>("music-session", (s) => alive && setSession(s)).then((u) => unlisteners.push(u));
    void safeListen<PlaybackTick>("playback-tick", (t) =>
      alive &&
      setSession((prev) => ({
        ...prev,
        isPlaying: t.isPlaying,
        positionMs: t.positionMs ?? prev.positionMs,
        durationMs: t.durationMs ?? prev.durationMs,
      })),
    ).then((u) => unlisteners.push(u));
    void safeListen<AudioStatus>("audio-status", (s) => alive && setAudioStatus(s)).then((u) => unlisteners.push(u));
    void safeListen<ArtworkUpdate>("artwork-updated", (a) => {
      if (!alive) return;
      if (a.palette && a.palette.length > 0) setPalette(a.palette);
      if (a.accent) setAccent(a.accent);
      if (Array.isArray(a.stagePalette)) setStageSwatches(a.stagePalette);
      if (a.dataUrl !== undefined) setArtworkUrl(a.dataUrl);
    }).then((u) => unlisteners.push(u));
    return () => {
      alive = false;
      for (const u of unlisteners) u();
    };
  }, []);

  const update = useCallback((fn: (s: Settings) => Settings) => {
    setSettings((prev) => {
      const next = fn(prev);
      pending.current = next;
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        const toSave = pending.current;
        pending.current = null;
        if (toSave) void api.saveSettings(toSave);
      }, 90);
      return next;
    });
  }, []);

  // Only one desktop edge visual may be active. Enabling either one turns the
  // other off atomically, so the two overlays never draw at the same time.
  const patchAmbient = useCallback(
    (p: Partial<AmbientSettings>) =>
      update((s) => ({
        ...s,
        ambient: { ...s.ambient, ...p },
        line: p.enabled === true ? { ...s.line, enabled: false } : s.line,
      })),
    [update],
  );
  const patchLyrics = useCallback((p: Partial<LyricsSettings>) => update((s) => ({ ...s, lyrics: { ...s.lyrics, ...p } })), [update]);
  const patchLine = useCallback(
    (p: Partial<LineSettings>) =>
      update((s) => ({
        ...s,
        line: { ...s.line, ...p },
        ambient: p.enabled === true ? { ...s.ambient, enabled: false } : s.ambient,
      })),
    [update],
  );
  const setEdgeVisual = useCallback(
    (mode: EdgeVisual) =>
      update((s) => ({
        ...s,
        ambient: { ...s.ambient, enabled: mode === "ambient" },
        line: { ...s.line, enabled: mode === "line" },
      })),
    [update],
  );
  const patchPortal = useCallback((p: Partial<PortalSettings>) => update((s) => ({ ...s, portal: { ...s.portal, ...p } })), [update]);
  const patchGeneral = useCallback((p: Partial<GeneralSettings>) => update((s) => ({ ...s, general: { ...s.general, ...p } })), [update]);
  const patchAudio = useCallback((p: Partial<AudioSettings>) => update((s) => ({ ...s, audio: { ...s.audio, ...p } })), [update]);

  const resetSettings = useCallback(() => {
    update(() => ({ ...defaultSettings, lrcAssociations: {} }));
    setPalette(DEFAULT_PALETTE);
    setAccent(DEFAULT_LINE_ACCENT);
  }, [update]);

  const value: AppContextValue = {
    settings,
    session,
    palette,
    accent,
    stageSwatches,
    artworkUrl,
    displays,
    audioStatus,
    update,
    patchAmbient,
    patchLyrics,
    patchLine,
    setEdgeVisual,
    patchPortal,
    patchGeneral,
    patchAudio,
    refreshDisplays,
    resetSettings,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppState(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppState must be used inside AppStateProvider");
  return ctx;
}
