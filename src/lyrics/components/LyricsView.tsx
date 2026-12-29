import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { LyricLine } from "../parser/lrc";
import { activeLineIndex, karaokeFraction, wordState } from "../synchronisation/syncEngine";
import { musicEvents } from "../../shared/eventBus";
import { getMusicDirectorState } from "../../shared/musicDirector";
import { positionNow } from "../../shared/playback";
import type { Settings } from "../../shared/types";
import type { LyricsState } from "../useLyrics";
import { NarrativeRenderer } from "../narrative/narrativeRenderer";
import { analyzeLyrics } from "../narrative/semantics";

interface Props {
  state: LyricsState;
  settings: Settings;
  palette: string[];
  preview?: boolean;
}

/**
 * Renders synced lyrics for the overlay and the in-app preview.
 *
 * One requestAnimationFrame loop:
 *  - updates word classes and CSS variables directly on DOM nodes,
 *  - fades the lyric layer in and out when the engine is toggled,
 *  - advances the narrative scene canvas,
 *  - emits "lyricLine" events on the shared event bus.
 * React only re-renders when the active line or settings change.
 */
export function LyricsView({ state, settings, palette, preview }: Props) {
  const lines = state.lyrics && state.lyrics.synced ? state.lyrics.lines : [];
  const plainLines = state.lyrics && !state.lyrics.synced ? state.lyrics.plainLines : state.lyrics?.plainLines ?? [];
  const plans = useMemo(() => analyzeLyrics(lines.map((l) => l.text)), [state.lyrics]);
  const [lineIdx, setLineIdx] = useState(-1);
  const [uiScale, setUiScale] = useState(1);
  const lineRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const wordEls = useRef<HTMLElement[]>([]);
  const fadeRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const linesRef = useRef<LyricLine[]>(lines);
  const plansRef = useRef(plans);
  const settingsRef = useRef(settings);
  const paletteRef = useRef(palette);
  linesRef.current = lines;
  plansRef.current = plans;
  settingsRef.current = settings;
  paletteRef.current = palette;

  const style = settings.lyrics.style;
  const mode = settings.lyrics.mode;

  // Scale typography with the screen width.
  useEffect(() => {
    const compute = () => {
      const w = window.innerWidth;
      setUiScale(Math.max(0.65, Math.min(1.9, w / 1600)));
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, []);

  // Cache the word elements of the current line after each structural render.
  useLayoutEffect(() => {
    const root = lineRef.current;
    wordEls.current = root ? Array.from(root.querySelectorAll<HTMLElement>("[data-word]")) : [];
  }, [lineIdx, style, mode, state.lyrics]);

  // Render loop. It lives for the lifetime of the loaded lyrics set (or preview).
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d") ?? null;
    const renderer = new NarrativeRenderer();
    let raf = 0;
    let lastNow = 0;
    let lastResize = 0;
    let scale = 1;
    let vis = preview ? 1 : 0;
    let fadedOut = false;
    let lastLine = -99;
    let lastActive = -99;
    let lastP = -1;
    let lastMode = "";

    const resize = () => {
      if (!canvas) return 1;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      scale = Math.min(1, 1600 / cssW);
      const nw = Math.max(2, Math.round(cssW * scale));
      const nh = Math.max(2, Math.round(cssH * scale));
      if (canvas.width !== nw || canvas.height !== nh) {
        canvas.width = nw;
        canvas.height = nh;
      }
      return scale;
    };
    scale = resize();
    const onResize = () => {
      scale = resize();
    };
    window.addEventListener("resize", onResize);

    const clearCanvas = () => {
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      renderer.resetScene();
    };

    const drawNarrative = (idx: number, now: number, s: Settings) => {
      const ls = s.lyrics;
      if (ls.mode === "readable") {
        if (lastMode !== "readable") clearCanvas();
        lastMode = "readable";
        return;
      }
      lastMode = ls.mode;
      if (!canvas || !ctx) return;
      if (now - lastResize > 1000) {
        lastResize = now;
        scale = resize();
      }
      void scale;
      const plan = plansRef.current[idx] ?? null;
      renderer.draw(ctx, canvas.width, canvas.height, now, {
        plan,
        mode: ls.mode,
        palette: paletteRef.current,
        artInfluence: ls.artInfluence,
        strength: ls.animation,
        sectionLevel: getMusicDirectorState().section,
        paused: s.general.paused,
      });
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = lastNow === 0 ? 0 : Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const s = settingsRef.current;
      const ls = s.lyrics;

      // Engine fade: disappears gently when toggled off, fades back in at the
      // current playback position when toggled on.
      if (!preview) {
        const target = ls.enabled ? 1 : 0;
        const tau = ls.enabled ? 0.3 : 0.45;
        vis += (target - vis) * (1 - Math.exp(-dt / tau));
        if (Math.abs(target - vis) < 0.002) vis = target;
      }
      if (fadeRef.current) fadeRef.current.style.opacity = ((preview ? 1 : vis) * ls.opacity).toFixed(3);

      if (!preview && vis <= 0.002) {
        if (!fadedOut) {
          clearCanvas();
          lastMode = "";
          fadedOut = true;
        }
        lastLine = -99;
        lastActive = -99;
        lastP = -1;
        return;
      }
      if (!preview) fadedOut = false;

      // Pausing freezes the line, word highlighting and scene exactly as they are.
      if (s.general.paused) return;

      const arr = linesRef.current;
      if (arr.length === 0) {
        clearCanvas();
        lastMode = "";
        return;
      }

      const t = positionNow() + ls.offsetMs;
      const idx = activeLineIndex(arr, t);
      if (idx !== lastLine) {
        lastLine = idx;
        lastActive = -99;
        lastP = -1;
        setLineIdx(idx);
        if (idx >= 0) {
          musicEvents.emit({ type: "lyricLine", time: performance.now(), index: idx, playbackMs: t, text: arr[idx].text });
        }
        drawNarrative(idx, now, s);
        return;
      }

      drawNarrative(idx, now, s);
      const line = arr[idx];
      if (!line) return;
      const els = wordEls.current;
      const st = ls.style;
      if (st === "minimal") return;
      if (st === "kinetic") {
        if (line.words && els.length) {
          const { active } = wordState(line, t);
          if (active !== lastActive) {
            lastActive = active;
            els.forEach((el, i) => {
              const next = i < active ? "sung" : i === active ? "now" : "next";
              if (el.dataset.state !== next) el.dataset.state = next;
            });
          }
        }
        return;
      }
      // Karaoke
      if (line.words && els.length) {
        const { active, progress } = wordState(line, t);
        const p = Math.round(progress * 100) / 100;
        if (active !== lastActive || p !== lastP) {
          lastActive = active;
          lastP = p;
          els.forEach((el, i) => {
            const next = i < active ? "sung" : i === active ? "singing" : "pending";
            if (el.dataset.state !== next) el.dataset.state = next;
            if (next === "singing") el.style.setProperty("--wp", progress.toFixed(3));
          });
        }
      } else if (textRef.current) {
        const frac = Math.round(karaokeFraction(line, t) * 100) / 100;
        if (frac !== lastP) {
          lastP = frac;
          textRef.current.style.setProperty("--p", frac.toFixed(3));
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [state.lyrics, preview]);

  const anim = settings.lyrics.animation;
  const baseTransition = mode === "readable" ? 0.42 - 0.2 * anim : 0.48 - 0.32 * anim;
  const transition = `${Math.max(0.1, baseTransition).toFixed(2)}s`;
  const glow = palette[0] ?? "#7c5cff";
  const glow2 = palette[1] ?? glow;
  // Unsung words are dimmed less in Readable mode and least in High contrast,
  // so the whole line stays legible on a dark backing.
  const dimPct = settings.lyrics.highContrast ? 70 : mode === "readable" ? 52 : 36;

  const containerStyle = {
    "--fs": `${settings.lyrics.fontSize}px`,
    "--ui-scale": `${uiScale}`,
    "--font": `'${settings.lyrics.fontFamily}', 'Segoe UI', sans-serif`,
    "--text": settings.lyrics.textColor,
    "--hi": settings.lyrics.highlightColor,
    "--dim": `color-mix(in srgb, ${settings.lyrics.textColor} ${dimPct}%, transparent)`,
    "--glow": glow,
    "--glow2": glow2,
    "--tr": transition,
    "--lift": `${(mode === "readable" ? 3 + 5 * anim : 5 + 12 * anim).toFixed(1)}px`,
    textAlign: settings.lyrics.alignment,
  } as CSSProperties;

  const rootClass = `lyrics-view ${preview ? "preview" : ""}`;
  const rootAttrs = {
    "data-pos": settings.lyrics.position,
    "data-mode": mode,
    "data-contrast": settings.lyrics.highContrast ? "high" : "normal",
  };

  if (lines.length === 0) {
    const showPlain = plainLines.length > 0 && state.status === "unsynced";
    return (
      <div className={rootClass} data-style={style} data-anim="off" {...rootAttrs} style={containerStyle}>
        <div className="lyrics-fade" ref={fadeRef} style={{ opacity: preview ? settings.lyrics.opacity : 0 }}>
          <canvas ref={canvasRef} className="narrative-canvas" aria-hidden="true" />
          <div className="lyrics-layer">
            <div className="lyrics-stage">
              {showPlain ? (
                <>
                  <div className="lyric-note">Lyrics are not synchronised. Showing text only.</div>
                  <div className="lyric-plain">
                    {plainLines.slice(0, 12).map((l, i) => (
                      <div key={i} className={i === 0 ? "plain-line current" : "plain-line"}>
                        {l || "\u00A0"}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="lyric-note" data-status={state.status}>
                  {state.message || "No lyrics available"}
                </div>
              )}
            </div>
            {preview && (
              <div className="lyric-debug">
                {state.message}
                {" · "}
                {settings.general.paused ? "paused" : "live"} · offset {settings.lyrics.offsetMs > 0 ? "+" : ""}
                {Math.round(settings.lyrics.offsetMs)} ms
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const current = lineIdx >= 0 && lineIdx < lines.length ? lines[lineIdx] : null;
  const plan = lineIdx >= 0 && lineIdx < plans.length ? plans[lineIdx] : null;
  const prevPlan = lineIdx > 0 ? plans[lineIdx - 1] : null;
  const nextIndex = lineIdx + 1 < lines.length ? lineIdx + 1 : lineIdx < 0 ? 0 : -1;
  const nextPlan = nextIndex >= 0 ? plans[nextIndex] : null;
  const showNeighbours = style === "kinetic" && settings.lyrics.showNextLine;
  const showNext = settings.lyrics.showNextLine;
  const showSpeakerTag = !!plan && !!plan.speaker && !(plan.explicitLabel && current?.words && current.words.length > 0);
  const currentText = plan?.displayText ?? current?.text ?? "";

  return (
    <div
      className={rootClass}
      data-style={style}
      data-anim={anim > 0.05 ? "on" : "off"}
      {...rootAttrs}
      style={containerStyle}
    >
      <div className="lyrics-fade" ref={fadeRef} style={{ opacity: preview ? settings.lyrics.opacity : 0 }}>
        <canvas ref={canvasRef} className="narrative-canvas" aria-hidden="true" />
        <div className="lyrics-layer">
          <div className="lyrics-stage">
            {showNeighbours && prevPlan && (
              <div key={`p-${lineIdx - 1}`} className="lyric-line prev">
                <div className="lyric-text">{prevPlan.displayText}</div>
              </div>
            )}
            {current ? (
              <div key={`c-${lineIdx}`} className="lyric-line current" ref={lineRef} data-has-words={current.words ? "1" : "0"}>
                {showSpeakerTag && plan && (
                  <div className="lyric-speaker" data-side={plan.speakerIndex >= 0 ? plan.speakerIndex : 0}>
                    {plan.speaker}
                  </div>
                )}
                <div className="lyric-text" ref={textRef} data-mode={current.words && style !== "kinetic" ? "words" : "sweep"}>
                  {current.words ? (
                    current.words.map((w, i) => (
                      <span key={i} className="lyric-word" data-word data-state="next">
                        {w.text}
                      </span>
                    ))
                  ) : (
                    <span className="lyric-sweep-text">{currentText}</span>
                  )}
                </div>
              </div>
            ) : (
              nextPlan && (
                <div key="first" className="lyric-line next upcoming">
                  <div className="lyric-text">{nextPlan.displayText}</div>
                </div>
              )
            )}
            {current && nextPlan && (showNeighbours || style === "minimal" || style === "karaoke") && showNext && (
              <div key={`n-${lineIdx + 1}`} className="lyric-line next">
                <div className="lyric-text">{nextPlan.displayText}</div>
              </div>
            )}
          </div>
          {preview && (
            <div className="lyric-debug">
              {state.message}
              {" · "}
              {settings.general.paused ? "paused" : "live"} · offset {settings.lyrics.offsetMs > 0 ? "+" : ""}
              {Math.round(settings.lyrics.offsetMs)} ms
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

