import { useEffect, useRef, useState } from "react";
import { api, isTauri } from "../../shared/api";
import type { StageKind } from "../../shared/types";

interface Props {
  kind: StageKind;
  onCancel: () => void;
  onConfirmed: () => void;
}

const stageCopy: Record<StageKind, { name: string; eyebrow: string; description: string }> = {
  black: {
    name: "Black Stage",
    eyebrow: "Fullscreen Line stage",
    description:
      "Black Stage fills the screen with true black, the liquid Line at the edge, a large layered album-art card, a playback tracker and track details.",
  },
  colour: {
    name: "Colour Stage",
    eyebrow: "Fullscreen Line stage",
    description:
      "Colour Stage fills the screen with a soft colour field taken from the current cover, with the same liquid Line, artwork card, tracker and track details.",
  },
};

/** Confirmation gate before a fullscreen Line stage opens. Cancel is the default. */
export function StageConfirmDialog({ kind, onCancel, onConfirmed }: Props) {
  const copy = stageCopy[kind];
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
    if (!isTauri) {
      // Browser preview: use the direct stage route handled at app start.
      setBusy(true);
      window.location.hash = `#/stage/${kind}`;
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.enterStage(kind);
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
      <div
        className="modal-card portal-dialog stage-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stage-dialog-title"
        aria-describedby="stage-dialog-desc"
      >
        <span className="portal-dialog-kicker">{copy.eyebrow}</span>
        <h2 id="stage-dialog-title">Enter {copy.name}?</h2>
        <p id="stage-dialog-desc">{copy.description}</p>
        <ul className="portal-dialog-list">
          <li>
            The main window and the ambient and lyric overlays hide while the stage is open. Your desktop Line settings are not changed and return as
            they were when you leave. The Line motion carries into the stage.
          </li>
          <li>
            Press <kbd>Esc</kbd>, press <kbd>Ctrl</kbd>, use <kbd>Ctrl</kbd> + <kbd>G</kbd>, or click <strong>Exit stage</strong> to return.
          </li>
          <li>
            Click the <strong>×</strong> close button at the top right, or use the window close action, to exit MuseSync completely. This stops all
            visuals and the tray icon.
          </li>
          <li>Playback continues without interruption.</li>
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
            {busy ? "Entering…" : `Enter ${copy.name}`}
          </button>
        </div>
      </div>
    </div>
  );
}
