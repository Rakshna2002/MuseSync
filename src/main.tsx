import ReactDOM from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./styles/global.css";
import { App } from "./app/App";
import { AppStateProvider } from "./state/AppState";
import { AmbientOverlay } from "./ambient/components/AmbientOverlay";
import { LyricsOverlay } from "./lyrics/components/LyricsOverlay";
import { LineOverlay } from "./line/components/LineOverlay";
import { PortalView } from "./portal/components/PortalView";
import { initAudioBus } from "./shared/audioBus";
import { initMusicDirector } from "./shared/musicDirector";
import { initPlayback } from "./shared/playback";
import type { StageKind } from "./shared/types";

const hash = window.location.hash;
const stageMatch = /^#\/stage\/(black|colour)\b/.exec(hash);
const initialStage: StageKind | null = stageMatch ? (stageMatch[1] as StageKind) : null;
const isStageRoute = !!initialStage;
// Browser preview only: a confirmed stage entry changes the hash, and leaving
// the stage clears it. Reload once at those boundaries so the stage view or the
// normal app mounts cleanly. Native Tauri windows never use this path.
window.addEventListener("hashchange", () => {
  const nowStage = /^#\/stage\/(black|colour)\b/.test(window.location.hash);
  if (nowStage || isStageRoute) window.location.reload();
});
let windowLabel = "";
try {
  windowLabel = getCurrentWebviewWindow().label;
} catch {
  windowLabel = "";
}
const isAmbient = hash.startsWith("#/overlay/ambient") || windowLabel === "ambient";
const isLyrics = hash.startsWith("#/overlay/lyrics") || windowLabel === "lyrics";
const isLine = hash.startsWith("#/overlay/line") || windowLabel === "line";
const isPortal = hash.startsWith("#/portal") || windowLabel === "portal";
const isOverlay = isAmbient || isLyrics || isLine || isStageRoute;
if (isOverlay) {
  document.documentElement.classList.add("overlay-root");
  document.body.classList.add("overlay-body");
}
if (isPortal) {
  document.documentElement.classList.add("portal-html");
  document.body.classList.add("portal-body");
}

initAudioBus();
initPlayback();
initMusicDirector();

const container = document.getElementById("root")!;
const root = ReactDOM.createRoot(container);

if (isAmbient) {
  root.render(
    <AppStateProvider>
      <AmbientOverlay />
    </AppStateProvider>,
  );
} else if (isLyrics) {
  root.render(
    <AppStateProvider>
      <LyricsOverlay />
    </AppStateProvider>,
  );
} else if (isLine || isStageRoute) {
  root.render(
    <AppStateProvider>
      <LineOverlay initialStage={initialStage} />
    </AppStateProvider>,
  );
} else if (isPortal) {
  root.render(
    <AppStateProvider>
      <PortalView />
    </AppStateProvider>,
  );
} else {
  root.render(
    <AppStateProvider>
      <App />
    </AppStateProvider>,
  );
}
