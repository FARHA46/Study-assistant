import { useState } from "react";

export default function Checklist({ title, items }) {
  const [checked, setChecked] = useState(() => new Set());

  function toggle(i) {
    setChecked((prev) => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  }

  const pct = items.length ? Math.round((checked.size / items.length) * 100) : 0;

  return (
    <div className="checklist">
      <div className="checklist-header">
        <h3>{title}</h3>
        <span className="muted">{checked.size}/{items.length}</span>
      </div>
      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <ul className="checklist-items">
        {items.map((item, i) => (
          <li key={i}>
            <label className="checklist-item">
              <input type="checkbox" checked={checked.has(i)} onChange={() => toggle(i)} />
              <span className={checked.has(i) ? "checklist-item-done" : ""}>{item}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
