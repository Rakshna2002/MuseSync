export type AmbientTheme = "adaptive" | "aurora" | "spectrum" | "pulse";
export type LyricsStyle = "kinetic" | "minimal" | "karaoke";
export type LyricsMode = "readable" | "blend" | "narrative";
export type LineColorMode = "auto" | "custom";
export type LineDirection = "cw" | "ccw";
export type LineCornerStyle = "square" | "rounded";
export type LineMotion = "auto" | "full" | "gentle";
export type EdgeVisual = "off" | "ambient" | "line";
export type StageKind = "black" | "colour";
export type StageMode = StageKind | null;
export type PortalMotionMode = "auto" | "full" | "gentle";

export interface AmbientSettings {
  enabled: boolean;
  theme: AmbientTheme;
  colorMode: "auto" | "manual";
  manualColor1: string;
  manualColor2: string;
  brightness: number;
  thickness: number;
  opacity: number;
  intensity: number;
  artInfluence: number;
  display: string | null;
  alwaysOnTop: boolean;
  clickThrough: boolean;
}

export interface LyricsSettings {
  enabled: boolean;
  onlineLookup: boolean;
  style: LyricsStyle;
  mode: LyricsMode;
  artInfluence: number;
  highContrast: boolean;
  fontSize: number;
  fontFamily: string;
  alignment: "left" | "center" | "right";
  position: "top" | "center" | "bottom";
  opacity: number;
  animation: number;
  textColor: string;
  highlightColor: string;
  alwaysOnTop: boolean;
  clickThrough: boolean;
  offsetMs: number;
  display: string | null;
  showNextLine: boolean;
}

export interface LineSettings {
  enabled: boolean;
  colorMode: LineColorMode;
  customColor: string;
  intensity: number;
  thickness: number;
  glowRadius: number;
  speed: number;
  /** Extra liquid-ribbon reach beyond the two-corner minimum, 0..1. */
  reach: number;
  /** Legacy fields kept for settings-file compatibility; the liquid ribbon is one continuous body. */
  segments: number;
  segmentLength: number;
  reactivity: boolean;
  sensitivity: number;
  direction: LineDirection;
  cornerStyle: LineCornerStyle;
  motion: LineMotion;
  display: string | null;
  alwaysOnTop: boolean;
  clickThrough: boolean;
}

export interface PortalSettings {
  enabled: boolean;
  intensity: number;
  motionIntensity: number;
  motionMode: PortalMotionMode;
  density: number;
  accentSensitivity: number;
  instrumentAccents: boolean;
  lyricEffects: boolean;
  cameraZoom: number;
  showPanel: boolean;
}

export interface AudioSettings {
  enabled: boolean;
}

export interface GeneralSettings {
  startMinimized: boolean;
  paused: boolean;
  cacheLyrics: boolean;
}

export interface Settings {
  version: number;
  ambient: AmbientSettings;
  lyrics: LyricsSettings;
  line: LineSettings;
  portal: PortalSettings;
  audio: AudioSettings;
  general: GeneralSettings;
  lrcAssociations: Record<string, string>;
}

export interface MusicSession {
  title: string | null;
  artist: string | null;
  album: string | null;
  isPlaying: boolean;
  positionMs: number | null;
  durationMs: number | null;
  artworkPath: string | null;
  audioActive: boolean;
}

export interface PlaybackTick {
  positionMs: number | null;
  durationMs: number | null;
  isPlaying: boolean;
}

export interface AudioStatus {
  running: boolean;
  device: string | null;
  sampleRate: number;
  error: string | null;
  backend: string;
}

export interface DisplayInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  primary: boolean;
}

export interface ArtworkUpdate {
  trackKey: string;
  dataUrl: string | null;
  palette: string[];
  /** Dominant colour picked by k-means clustering from non-background pixels. */
  accent?: string;
  /** Two cover swatches for the Colour Stage background (empty when art is missing). */
  stagePalette?: string[];
}

export interface AudioFrame {
  bands: number[];
  level: number;
  rms: number;
  peak: number;
  beat: boolean;
  bass: number;
  treble: number;
  centroid: number;
  active: boolean;
  ts: number;
}

export interface LyricsResponse {
  source: string;
  synced: string | null;
  plain: string | null;
  instrumental: boolean;
  message: string;
}

export const DEFAULT_PALETTE = ["#7c5cff", "#19e3c0", "#ff5fa2"];
export const DEFAULT_LINE_ACCENT = "#7c5cff";

export const defaultSettings: Settings = {
  version: 5,
  ambient: {
    enabled: false,
    theme: "adaptive",
    colorMode: "auto",
    manualColor1: "#7c5cff",
    manualColor2: "#19e3c0",
    brightness: 0.85,
    thickness: 140,
    opacity: 0.9,
    intensity: 0.7,
    artInfluence: 0.65,
    display: null,
    alwaysOnTop: true,
    clickThrough: true,
  },
  lyrics: {
    enabled: false,
    onlineLookup: true,
    style: "kinetic",
    mode: "readable",
    artInfluence: 0.65,
    highContrast: false,
    fontSize: 44,
    fontFamily: "Segoe UI",
    alignment: "center",
    position: "bottom",
    opacity: 0.96,
    animation: 0.7,
    textColor: "#e8e8ee",
    highlightColor: "#ffffff",
    alwaysOnTop: true,
    clickThrough: true,
    offsetMs: 0,
    display: null,
    showNextLine: true,
  },
  line: {
    enabled: false,
    colorMode: "auto",
    customColor: "#7c5cff",
    intensity: 0.8,
    thickness: 3,
    glowRadius: 20,
    speed: 0.45,
    reach: 0.5,
    segments: 2,
    segmentLength: 0.16,
    reactivity: true,
    sensitivity: 0.7,
    direction: "cw",
    cornerStyle: "rounded",
    motion: "auto",
    display: null,
    alwaysOnTop: true,
    clickThrough: true,
  },
  portal: {
    enabled: true,
    intensity: 0.8,
    motionIntensity: 0.6,
    motionMode: "auto",
    density: 1.0,
    accentSensitivity: 0.5,
    instrumentAccents: true,
    lyricEffects: true,
    cameraZoom: 0.65,
    showPanel: true,
  },
  audio: { enabled: true },
  general: { startMinimized: false, paused: false, cacheLyrics: true },
  lrcAssociations: {},
};

export function trackKey(session: Pick<MusicSession, "artist" | "title">): string {
  return `${(session.artist ?? "").trim().toLowerCase()}|${(session.title ?? "").trim().toLowerCase()}`;
}
