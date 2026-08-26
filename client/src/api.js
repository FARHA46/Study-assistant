// Thin fetch wrapper. Keeps the error shape predictable so the UI layer
// doesn't need to know about fetch/AbortController/JSON.parse internals.

// In local dev this is empty, so requests go to the relative path "/api/..."
// which Vite's dev server proxies to localhost:8787 (see vite.config.js).
// In production (Vercel), set VITE_BACKEND_URL to your deployed backend's
// origin (e.g. https://study-assistant-api.onrender.com) and requests go
// straight there instead — there's no proxy once client and server live on
// different domains.
const API_BASE = import.meta.env.VITE_BACKEND_URL || "";

export class ApiError extends Error {
  constructor(message, { retryable = true, status = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.retryable = retryable;
    this.status = status;
  }
}

/**
 * @param {string} text
 * @param {AbortSignal} signal - caller-owned signal, used to cancel a
 *   stale/superseded request from the UI side.
 */
export async function generateStudySet(text, signal) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err; // let caller distinguish cancellation
    throw new ApiError(
      API_BASE
        ? `Couldn't reach the server at ${API_BASE}.`
        : "Couldn't reach the server. Is the backend running on port 8787?",
      { retryable: true }
    );
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    // Server sent something that wasn't JSON at all (proxy error page, etc).
    throw new ApiError("The server sent back something unreadable.", {
      retryable: true,
      status: res.status,
    });
  }

  if (!res.ok) {
    const retryable = res.status !== 400; // 400 = bad input, retrying won't help until edited
    throw new ApiError(body?.error || `Request failed (${res.status}).`, {
      retryable,
      status: res.status,
    });
  }

  if (!body?.studySet || !Array.isArray(body.studySet.blocks)) {
    // Defense in depth: even though the server validates with zod, never
    // trust a network response blindly on the client either.
    throw new ApiError("Server response was missing the expected data.", {
      retryable: true,
    });
  }

  return body.studySet;
}
