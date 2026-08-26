import { useCallback, useEffect, useRef, useState } from "react";
import { generateStudySet, ApiError } from "./api.js";
import InputPanel from "./components/InputPanel.jsx";
import StatusBanner from "./components/StatusBanner.jsx";
import StudySetViewer from "./components/StudySetViewer.jsx";
import SessionHistory from "./components/SessionHistory.jsx";

const SESSIONS_KEY = "studyAssistant.sessions.v1";
const THEME_KEY = "studyAssistant.theme.v1";
const MAX_SESSIONS = 20;

function loadSessions() {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return []; // corrupted localStorage shouldn't crash the app
  }
}

function saveSessions(sessions) {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
  } catch {
    // storage full or unavailable (e.g. private browsing) - fail silently,
    // it's a nice-to-have, not core functionality
  }
}

export default function App() {
  const [inputText, setInputText] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [errorInfo, setErrorInfo] = useState(null); // { message, retryable }
  const [studySet, setStudySet] = useState(null);
  const [sessions, setSessions] = useState(loadSessions);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [theme, setTheme] = useState(
    () => localStorage.getItem(THEME_KEY) || "dark"
  );

  // Guards against a slow earlier request overwriting a newer one: every
  // call to run() gets a ticket; only the response matching the *current*
  // ticket is allowed to update state. We also abort the in-flight fetch so
  // we're not burning API spend on a request nobody wants anymore.
  const ticketRef = useRef(0);
  const abortRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const run = useCallback(async (text) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setStatus("error");
      setErrorInfo({ message: "Paste some notes or type a topic first.", retryable: false });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const myTicket = ++ticketRef.current;
    setStatus("loading");
    setErrorInfo(null);

    try {
      const result = await generateStudySet(trimmed, controller.signal);
      if (ticketRef.current !== myTicket) return; // superseded, drop silently

      setStudySet(result);
      setStatus("success");

      const session = {
        id: crypto.randomUUID(),
        title: result.title,
        sourceText: trimmed,
        createdAt: Date.now(),
        studySet: result,
      };
      setActiveSessionId(session.id);
      setSessions((prev) => {
        const next = [session, ...prev].slice(0, MAX_SESSIONS);
        saveSessions(next);
        return next;
      });
    } catch (err) {
      if (err.name === "AbortError") return; // cancelled on purpose, not a real error
      if (ticketRef.current !== myTicket) return; // stale, ignore

      const message =
        err instanceof ApiError ? err.message : "Something unexpected went wrong.";
      const retryable = err instanceof ApiError ? err.retryable : true;
      setStatus("error");
      setErrorInfo({ message, retryable });
    }
  }, []);

  const handleGenerate = useCallback(() => run(inputText), [run, inputText]);
  const handleRetry = useCallback(() => run(inputText), [run, inputText]);

  const handleLoadSession = useCallback((session) => {
    abortRef.current?.abort();
    ticketRef.current += 1; // invalidate any in-flight request
    setInputText(session.sourceText || "");
    setStudySet(session.studySet);
    setActiveSessionId(session.id);
    setStatus("success");
    setErrorInfo(null);
  }, []);

  const handleDeleteSession = useCallback((id) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      saveSessions(next);
      return next;
    });
    setActiveSessionId((prev) => (prev === id ? null : prev));
  }, []);

  const handleNew = useCallback(() => {
    abortRef.current?.abort();
    ticketRef.current += 1;
    setInputText("");
    setStudySet(null);
    setActiveSessionId(null);
    setStatus("idle");
    setErrorInfo(null);
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <rect x="3" y="4" width="14" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <rect x="7" y="8" width="14" height="10" rx="1.5" fill="var(--accent)" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </span>
          <div>
            <h1>Study Assistant</h1>
            <p className="tagline">Notes in, flashcards &amp; quizzes out.</p>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="icon-toggle"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
        </div>
      </header>

      <div className="app-layout">
        <aside className="sidebar">
          <button type="button" className="btn btn-ghost btn-block" onClick={handleNew}>
            + New study set
          </button>
          <SessionHistory
            sessions={sessions}
            activeId={activeSessionId}
            onSelect={handleLoadSession}
            onDelete={handleDeleteSession}
          />
        </aside>

        <main className="main-pane">
          <InputPanel
            value={inputText}
            onChange={setInputText}
            onSubmit={handleGenerate}
            disabled={status === "loading"}
          />

          <StatusBanner
            status={status}
            error={errorInfo}
            onRetry={handleRetry}
          />

          {status === "success" && studySet && (
            <StudySetViewer key={activeSessionId} studySet={studySet} />
          )}

          {status === "idle" && !studySet && (
            <div className="empty-state">
              <p>Paste lecture notes, an article, or just a topic name above.</p>
              <p className="muted">
                The AI will turn it into flashcards, a quiz, and checklists you can work
                through right here — no chat window involved.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
