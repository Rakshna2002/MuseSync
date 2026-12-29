import { useState } from "react";
import { Sidebar, type PageId } from "../components/Sidebar";
import { HomePage } from "../pages/HomePage";
import { AmbientPage } from "../pages/AmbientPage";
import { LinePage } from "../pages/LinePage";
import { LyricsPage } from "../pages/LyricsPage";
import { PortalPage } from "../pages/PortalPage";
import { SettingsPage } from "../pages/SettingsPage";

export function App() {
  const [page, setPage] = useState<PageId>("home");
  return (
    <div className="app-shell">
      <Sidebar page={page} onNavigate={setPage} />
      <main className="app-main">
        {page === "home" && <HomePage onNavigate={setPage} />}
        {page === "ambient" && <AmbientPage />}
        {page === "line" && <LinePage />}
        {page === "lyrics" && <LyricsPage />}
        {page === "portal" && <PortalPage />}
        {page === "settings" && <SettingsPage />}
      </main>
    </div>
  );
}
