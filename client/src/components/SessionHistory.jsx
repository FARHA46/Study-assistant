function formatDate(ts) {
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function SessionHistory({ sessions, activeId, onSelect, onDelete }) {
  if (sessions.length === 0) {
    return <p className="muted sidebar-empty">Generated study sets will show up here.</p>;
  }

  return (
    <nav className="session-list" aria-label="Saved study sets">
      {sessions.map((s) => (
        <div key={s.id} className={`session-item ${s.id === activeId ? "session-active" : ""}`}>
          <button type="button" className="session-item-btn" onClick={() => onSelect(s)}>
            <span className="session-title">{s.title}</span>
            <span className="session-date">{formatDate(s.createdAt)}</span>
          </button>
          <button
            type="button"
            className="session-delete"
            aria-label={`Delete ${s.title}`}
            onClick={() => onDelete(s.id)}
          >
            ×
          </button>
        </div>
      ))}
    </nav>
  );
}
