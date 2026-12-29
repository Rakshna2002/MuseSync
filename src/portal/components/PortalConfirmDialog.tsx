import { useEffect, useRef, useState } from "react";
import { api } from "../../shared/api";

interface Props {
  onCancel: () => void;
  onConfirmed: () => void;
}

/** Accessible confirmation gate before the full-screen Portal opens. */
export function PortalConfirmDialog({ onCancel, onConfirmed }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = [cancelRef.current, enterRef.current].filter((el): el is HTMLButtonElement => !!el && !el.disabled);
      if (focusables.length === 0) return;
      const index = focusables.indexOf(document.activeElement as HTMLButtonElement);
      event.preventDefault();
      if (event.shiftKey) {
        focusables[(index - 1 + focusables.length) % focusables.length].focus();
      } else {
        focusables[(index + 1) % focusables.length].focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [busy, onCancel]);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.enterPortal();
      onConfirmed();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="modal-card portal-dialog" role="dialog" aria-modal="true" aria-labelledby="portal-dialog-title" aria-describedby="portal-dialog-desc" ref={dialogRef}>
        <span className="portal-dialog-kicker">Immersive mode</span>
        <h2 id="portal-dialog-title">Enter Portal mode?</h2>
        <p id="portal-dialog-desc">
          Portal covers this screen with a black-and-white cosmic scene that follows the music, its sections and the lyric mood. The ambient
          light, minimal line and lyric overlays pause while Portal is open, and come back exactly as they were when you exit.
        </p>
        <ul className="portal-dialog-list">
          <li>Press <kbd>Esc</kbd> or <kbd>Ctrl</kbd> + <kbd>G</kbd> to leave at any time.</li>
          <li>Playback continues without interruption.</li>
          <li>Reduced-motion preferences limit camera movement and bursts.</li>
        </ul>
        {error && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button ref={cancelRef} type="button" className="btn ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button ref={enterRef} type="button" className="btn portal-modal-enter" onClick={() => void confirm()} disabled={busy}>
            {busy ? "Entering…" : "Enter Portal"}
          </button>
        </div>
      </div>
    </div>
  );
}
