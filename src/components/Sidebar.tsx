export type PageId = "home" | "ambient" | "line" | "lyrics" | "portal" | "settings";

const items: { id: PageId; label: string; icon: string }[] = [
  {
    id: "home",
    label: "Home",
    icon: "M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  },
  {
    id: "ambient",
    label: "Ambient",
    icon: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z",
  },
  {
    id: "line",
    label: "Line",
    icon: "M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z",
  },
  {
    id: "lyrics",
    label: "Lyrics",
    icon: "M4 5h16v2H4zm0 5h12v2H4zm0 5h9v2H4zm0 5h6v2H4z",
  },
  {
    id: "portal",
    label: "Portal",
    icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 3.2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  },
  {
    id: "settings",
    label: "Settings",
    icon: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.4 4c0-.5-.1-1-.2-1.5l2-1.5-2-3.4-2.3.9c-.8-.6-1.6-1.1-2.6-1.4L14.8 2h-4l-.4 2.5c-1 .3-1.8.8-2.6 1.4l-2.3-.9-2 3.4 2 1.5a8 8 0 0 0 0 3l-2 1.5 2 3.4 2.3-.9c.8.6 1.6 1.1 2.6 1.4l.4 2.5h4l.4-2.5c1-.3 1.8-.8 2.6-1.4l2.3.9 2-3.4-2-1.5c.1-.5.2-1 .2-1.5z",
  },
];

export function Sidebar({ page, onNavigate }: { page: PageId; onNavigate: (p: PageId) => void }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true" />
        <div>
          <strong>MuseSync</strong>
          <span>light · line · lyrics</span>
        </div>
      </div>
      <nav className="nav">
        {items.map((it) => (
          <button key={it.id} type="button" className={`nav-item ${page === it.id ? "active" : ""}`} onClick={() => onNavigate(it.id)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d={it.icon} fill="currentColor" />
            </svg>
            <span>{it.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <span className="version">Version 0.1.0</span>
        <span className="hint">Local-first. No account needed.</span>
      </div>
    </aside>
  );
}
