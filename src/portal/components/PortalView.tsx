import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "../../state/AppState";
import { useLyrics } from "../../lyrics/useLyrics";
import { analyzeLyrics } from "../../lyrics/narrative/semantics";
import { activeLineIndex } from "../../lyrics/synchronisation/syncEngine";
import { api, isTauri } from "../../shared/api";
import { clock, positionNow } from "../../shared/playback";
import { trackKey, type MusicSession, type Settings } from "../../shared/types";
import { resolveReducedMotion } from "../../line/motion";
import { PortalSongPanel } from "./PortalSongPanel";
import { PortalRenderer, type PortalFrameOptions } from "../renderer/portalRenderer";
import { portalCueFromPlan, type PortalCue } from "../semantics";
import { isSeekJump } from "../signals";

function resizePortalCanvas(canvas: HTMLCanvasElement, cssW: number, cssH: number): { scaleX: number; scaleY: number } {
  const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
  const scale = Math.min(dpr, 1920 / Math.max(1, cssW));
  const nw = Math.max(2, Math.round(cssW * scale));
  const nh = Math.max(2, Math.round(cssH * scale));
  if (canvas.width !== nw) canvas.width = nw;
  if (canvas.height !== nh) canvas.height = nh;
  return { scaleX: nw / Math.max(1, cssW), scaleY: nh / Math.max(1, cssH) };
}

/**
 * Full-screen, monochrome Portal. It owns its own scene and settings but uses
 * the shared audio, playback and lyric data. Other overlays are hidden by the
 * Rust window controller while Portal is open and restored when it closes.
 */
export function PortalView() {
  const { settings, session, artworkUrl } = useAppState();
  const lyrics = useLyrics(
    { title: session.title, artist: session.artist, album: session.album, durationMs: session.durationMs },
    settings,
    settings.portal.lyricEffects,
  );
  const lines = lyrics.lyrics?.synced ? lyrics.lyrics.lines : [];
  const plans = useMemo(() => analyzeLyrics(lines.map((line) => line.text)), [lyrics.lyrics]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<Settings>(settings);
  const sessionRef = useRef<MusicSession>(session);
  const artworkRef = useRef(artworkUrl);
  const linesRef = useRef(lines);
  const plansRef = useRef(plans);
  const lyricEffectsRef = useRef(settings.portal.lyricEffects);
  settingsRef.current = settings;
  sessionRef.current = session;
  artworkRef.current = artworkUrl;
  linesRef.current = lines;
  plansRef.current = plans;
  lyricEffectsRef.current = settings.portal.lyricEffects;

  const [exiting, setExiting] = useState(false);
  const [exitError, setExitError] = useState("");
  const exitStarted = useRef(false);

  const leave = useCallback(async () => {
    if (exitStarted.current) return;
    exitStarted.current = true;
    setExiting(true);
    await new Promise((resolve) => window.setTimeout(resolve, 170));
    try {
      await api.exitPortal();
      if (!isTauri) window.location.href = "/";
    } catch (error) {
      exitStarted.current = false;
      setExiting(false);
      setExitError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || (event.ctrlKey && event.key.toLowerCase() === "g")) {
        event.preventDefault();
        void leave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);

  useEffect(() => {
    const t = window.setTimeout(() => exitRef.current?.focus({ preventScroll: true }), 900);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const renderer = new PortalRenderer();
    const motionQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let raf = 0;
    let fit = { scaleX: 1, scaleY: 1 };
    let cssW = 1;
    let cssH = 1;
    let dirty = true;
    let needsReset = true;
    let lastTrack = "";
    let lastLyricIndex = -99;
    let lastPosition = -1;
    let cue: PortalCue | null = null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      fit = resizePortalCanvas(canvas, cssW, cssH);
      dirty = false;
    };
    const onResize = () => {
      dirty = true;
    };
    window.addEventListener("resize", onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      ro.observe(canvas);
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") needsReset = true;
    };
    document.addEventListener("visibilitychange", onVisible);

    resize();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (dirty) resize();

      const s = settingsRef.current;
      const current = sessionRef.current;
      const key = trackKey(current) || "idle";
      const position = positionNow();
      if (needsReset || key !== lastTrack) {
        renderer.reset(key);
        lastTrack = key;
        needsReset = false;
        lastLyricIndex = -99;
        cue = null;
        lastPosition = position;
        dirty = true;
        if (dirty) resize();
      } else if (!s.general.paused && clock.durationMs > 0 && isSeekJump(lastPosition, position)) {
        // Seek or loop: start a fresh scene at the new point in the song.
        renderer.reset(key);
        lastLyricIndex = -99;
        cue = null;
        lastPosition = position;
      } else {
        lastPosition = position;
      }

      // Pick the current lyric plan from the shared playback clock. Portal does
      // not display lyric text; the cue only biases clusters, motion and mood.
      if (lyricEffectsRef.current && linesRef.current.length > 0) {
        const index = activeLineIndex(linesRef.current, position + s.lyrics.offsetMs);
        if (index !== lastLyricIndex) {
          lastLyricIndex = index;
          cue = portalCueFromPlan(index >= 0 ? plansRef.current[index] : null);
        }
      } else {
        lastLyricIndex = -99;
        cue = null;
      }

      const duration = clock.durationMs > 0 ? clock.durationMs : current.durationMs ?? 0;
      const ending = duration > 0 && position >= duration - 5000;
      const reduced = resolveReducedMotion(s.portal.motionMode, motionQuery?.matches ?? false);
      const options: PortalFrameOptions = {
        paused: s.general.paused,
        reducedMotion: reduced,
        intensity: s.portal.intensity,
        motionIntensity: s.portal.motionIntensity,
        density: s.portal.density,
        accentSensitivity: s.portal.accentSensitivity,
        instrumentAccents: s.portal.instrumentAccents,
        cameraZoom: s.portal.cameraZoom,
        cue,
        ending,
      };
      ctx.setTransform(fit.scaleX, 0, 0, fit.scaleY, 0, 0);
      renderer.frame(ctx, cssW, cssH, now, options);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisible);
      ro?.disconnect();
      renderer.dispose();
    };
  }, []);

  return (
    <main className={`portal-stage ${exiting ? "is-exiting" : ""}`} aria-label="Portal cosmic visualisation">
      <canvas ref={canvasRef} className="portal-canvas" aria-hidden="true" />
      <div className="portal-vignette" aria-hidden="true" />
      {settings.portal.showPanel && <PortalSongPanel session={session} artworkUrl={artworkUrl} />}
      <button ref={exitRef} type="button" className="portal-exit" onClick={() => void leave()} aria-label="Exit Portal (Escape or Control G)">
        <span aria-hidden="true">✕</span>
        <span>Exit</span>
      </button>
      <p className="portal-hint" aria-hidden="true">Esc or Ctrl+G to exit</p>
      {exitError && (
        <p className="portal-error" role="alert">
          Could not exit Portal: {exitError}
        </p>
      )}
    </main>
  );
}
