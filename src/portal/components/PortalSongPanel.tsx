import { useEffect, useRef } from "react";
import type { MusicSession } from "../../shared/types";
import { clock, positionNow } from "../../shared/playback";
import { formatDuration } from "../../hooks/useAudioActive";

interface Props {
  session: MusicSession;
  artworkUrl: string | null;
}

/**
 * Floating top-centre song panel. The progress line updates every animation
 * frame without React renders; title and artwork update with the media session.
 */
export function PortalSongPanel({ session, artworkUrl }: Props) {
  const fillRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const durationRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    let raf = 0;
    let lastAria = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const position = positionNow();
      const sessionNow = sessionRef.current;
      const duration = clock.durationMs > 0 ? clock.durationMs : sessionNow.durationMs ?? 0;
      const ratio = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      if (elapsedRef.current) elapsedRef.current.textContent = formatDuration(position);
      if (durationRef.current) durationRef.current.textContent = duration > 0 ? formatDuration(duration) : "--:--";
      if (now - lastAria > 250 && barRef.current) {
        lastAria = now;
        barRef.current.setAttribute("aria-valuenow", String(Math.round(position / 1000)));
        barRef.current.setAttribute("aria-valuemax", String(Math.max(1, Math.round(duration / 1000))));
        barRef.current.setAttribute("aria-valuetext", `${formatDuration(position)} of ${duration > 0 ? formatDuration(duration) : "unknown duration"}`);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const title = session.title ?? "Waiting for music";
  const artist = session.artist ?? "Play a track to begin";
  const kicker = session.title ? (session.isPlaying ? "Now playing" : "Paused") : "The Portal";

  return (
    <section className="portal-panel" aria-label="Now playing in Portal">
      <div className="portal-panel-art">
        {artworkUrl ? <img src={artworkUrl} alt={`Album art for ${title}`} /> : <span aria-hidden="true">✦</span>}
      </div>
      <div className="portal-panel-info">
        <span className="portal-kicker">{kicker}</span>
        <strong className="portal-title">{title}</strong>
        <span className="portal-artist">{artist}</span>
        <div
          className="portal-progress"
          ref={barRef}
          role="progressbar"
          aria-label="Playback progress"
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={0}
        >
          <div className="portal-progress-fill" ref={fillRef} />
          <span className="portal-progress-shimmer" aria-hidden="true" />
        </div>
        <div className="portal-times">
          <span ref={elapsedRef}>0:00</span>
          <span ref={durationRef}>--:--</span>
        </div>
      </div>
    </section>
  );
}
