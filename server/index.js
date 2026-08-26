import "dotenv/config";
import express from "express";
import cors from "cors";
import { StudySetSchema, studySetToolSchema } from "./schema.js";

const PORT = process.env.PORT || 8787;
// Groq deprecated llama-3.3-70b-versatile; openai/gpt-oss-120b is the
// currently-recommended migration target with strong tool-calling support.
// Override with MODEL= in .env if you want a different one from
// https://console.groq.com/docs/models (e.g. openai/gpt-oss-20b for speed).
const MODEL = process.env.MODEL || "openai/gpt-oss-120b";
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

// Total budget for one /api/generate call, including repair attempts.
// If we blow through this we bail with a 504 instead of leaving the client
// spinning forever.
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_REPAIR_ATTEMPTS = 2; // on top of the first attempt

// In dev, CLIENT_ORIGIN is unset so cors() allows any origin (frictionless
// localhost testing). In production, set CLIENT_ORIGIN to your deployed
// frontend's exact origin (e.g. https://study-assistant.vercel.app) so the
// API isn't a free-for-all key proxy for random sites.
const allowedOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.use(
  cors(
    allowedOrigins.length
      ? {
          origin(origin, callback) {
            // allow no-origin requests (curl, server-to-server health checks)
            if (!origin || allowedOrigins.includes(origin)) callback(null, true);
            else callback(new Error("Not allowed by CORS"));
          },
        }
      : {}
  )
);
app.use(express.json({ limit: "1mb" }));

function systemPrompt() {
  return [
    "You are a study-set generator. You turn a user's raw notes or a topic",
    "name into a structured study set (flashcards, quiz questions, and",
    "optionally checklists) by calling the generate_study_set tool.",
    "",
    "Rules:",
    "- Always respond by calling the generate_study_set tool. Never reply in plain text.",
    "- Base content on what the user gave you. If they gave a topic instead of notes,",
    "  use your own knowledge of that topic.",
    "- Aim for 6-12 flashcards and 4-8 quiz questions for a normal-length input.",
    "  Shorter input -> fewer blocks. Never return an empty blocks array.",
    "- Quiz options must be plausible distractors, not jokes or 'none of the above' filler.",
    "- correctIndex is zero-based and MUST be a valid index into that question's options array.",
    "- Keep flashcard backs and quiz explanations concise (1-2 sentences).",
  ].join("\n");
}

// Groq's API is OpenAI-compatible: same chat/completions shape, same
// tools/tool_choice/tool_calls conventions. This is the one function that's
// genuinely provider-specific; everything else (validation, repair loop,
// timeout, express routing) is unchanged from the Anthropic version.
async function callGroq(messages, signal) {
  if (!GROQ_API_KEY) {
    const err = new Error("GROQ_API_KEY is not set on the server.");
    err.status = 500;
    throw err;
  }

  const tool = {
    type: "function",
    function: {
      name: studySetToolSchema.name,
      description: studySetToolSchema.description,
      parameters: studySetToolSchema.input_schema,
    },
  };

  const isReasoningModel = MODEL.includes("gpt-oss");

  const res = await fetch(GROQ_URL, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 6144,
      messages: [{ role: "system", content: systemPrompt() }, ...messages],
      tools: [tool],
      tool_choice: { type: "function", function: { name: "generate_study_set" } },
      // gpt-oss models are reasoning models: by default they spend a chunk
      // of the token/time budget on internal "thinking" tokens before ever
      // emitting the tool call. Default effort is "medium", which is
      // overkill for turning notes into flashcards and was the actual
      // cause of our request timeouts (confirmed by inspecting the
      // response's `reasoning` field directly). "low" trades a bit of
      // reasoning depth for a lot of speed — plenty for this task.
      // "hidden" suppresses the reasoning text from the response entirely
      // (we don't use it, no reason to pay output tokens for it).
      ...(isReasoningModel ? { reasoning_effort: "low", reasoning_format: "hidden" } : {}),
    }),
  });

  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error?.message || JSON.stringify(body);
    } catch {
      detail = await res.text().catch(() => "");
    }
    const err = new Error(`Groq API error (${res.status}): ${detail || "no details"}`);
    // Upstream 4xx (bad key, bad request) -> not retryable by the client via
    // "try again"; upstream 429/5xx -> transient, worth retrying.
    err.status = res.status === 401 || res.status === 400 ? 502 : 503;
    throw err;
  }

  return res.json();
}

/**
 * Pulls the generate_study_set tool call out of a Groq/OpenAI-shaped
 * response. Returns { id, args } where args is the ALREADY-PARSED object,
 * or null if the model didn't call the tool, or a { parseError } shape if
 * it called the tool but sent unparseable JSON as the arguments string
 * (OpenAI-style tool calls carry arguments as a raw string, unlike
 * Anthropic's SDK-parsed input — this is an extra failure mode Groq
 * introduces that's worth handling explicitly rather than crashing on).
 */
function extractToolCall(groqResponse) {
  const message = groqResponse.choices?.[0]?.message;
  const call = message?.tool_calls?.find((c) => c.function?.name === "generate_study_set");
  if (!call) return null;

  try {
    return { id: call.id, args: JSON.parse(call.function.arguments), message };
  } catch {
    return { id: call.id, parseError: true, message };
  }
}

/**
 * Calls the model, validates the result, and if validation fails, feeds the
 * validation error back to the model as a tool result and asks it to
 * correct itself. This is the core of "handle the model getting things
 * wrong": malformed/missing-shape output (or, on Groq, straight-up invalid
 * JSON in the arguments string) gets more shots before we give up.
 */
async function generateStudySet(userText, signal) {
  const messages = [
    {
      role: "user",
      content: `Generate a study set from the following. Use the generate_study_set tool.\n\n---\n${userText}\n---`,
    },
  ];

  let lastError = null;

  for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt++) {
    const attemptStart = Date.now();
    const response = await callGroq(messages, signal);
    console.log(`[generate] attempt ${attempt + 1}/${MAX_REPAIR_ATTEMPTS + 1} took ${Date.now() - attemptStart}ms`);

    const toolCall = extractToolCall(response);

    if (!toolCall) {
      // Model refused the tool entirely (e.g. replied in plain text).
      lastError = "Model did not return structured data.";
      messages.push({
        role: "user",
        content: "You must call the generate_study_set tool with valid arguments. Try again.",
      });
      continue;
    }

    if (toolCall.parseError) {
      lastError = "Tool arguments were not valid JSON.";
      messages.push({
        role: "assistant",
        content: null,
        tool_calls: toolCall.message.tool_calls,
      });
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: "Your arguments were not valid JSON. Call the tool again with valid, parseable JSON arguments.",
      });
      continue;
    }

    const parsed = StudySetSchema.safeParse(toolCall.args);
    if (parsed.success) {
      return parsed.data;
    }

    // Malformed shape: tell the model exactly what was wrong and let it
    // retry using the standard OpenAI-style tool_call -> tool result loop.
    lastError = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");

    messages.push({
      role: "assistant",
      content: null,
      tool_calls: toolCall.message.tool_calls,
    });
    messages.push({
      role: "tool",
      tool_call_id: toolCall.id,
      content: `Invalid arguments: ${lastError}. Call the tool again with corrected, schema-valid arguments.`,
    });
  }

  const err = new Error(
    `Model repeatedly returned invalid data after ${MAX_REPAIR_ATTEMPTS + 1} attempts. Last error: ${lastError}`
  );
  err.status = 422;
  throw err;
}

app.post("/api/generate", async (req, res) => {
  const text = (req.body?.text || "").trim();

  if (!text) {
    return res.status(400).json({ error: "Text input is empty." });
  }
  if (text.length > 8000) {
    return res.status(400).json({ error: "Text is too long (max 8000 characters)." });
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  // NOTE: an earlier version also aborted on req's 'close' event, intending
  // to stop burning API spend if the client disconnected mid-request (e.g.
  // navigated away). That was removed — 'close' turned out to fire almost
  // immediately in this environment (confirmed by 3-89ms "timeouts" in
  // testing, nowhere near the real 45000ms budget), a known gotcha where
  // 'close' can trigger right after the request body finishes being read
  // rather than only on a genuine client disconnect, especially behind a
  // dev proxy. The 45s timeout below is the real safety net; losing the
  // disconnect-abort optimization just means an abandoned request runs to
  // completion server-side instead of being cut short — a minor cost, not a
  // correctness issue, and far preferable to aborting every request.

  try {
    const studySet = await generateStudySet(text, controller.signal);
    console.log(`[generate] ok in ${Date.now() - startedAt}ms, ${studySet.blocks.length} blocks`);
    res.json({ studySet });
  } catch (err) {
    const elapsed = Date.now() - startedAt;
    if (err.name === "AbortError") {
      console.error(`[generate] TIMEOUT after ${elapsed}ms (budget was ${REQUEST_TIMEOUT_MS}ms)`);
      return res.status(504).json({ error: "The request timed out. Please try again." });
    }
    console.error(`[generate] error after ${elapsed}ms:`, err.message);
    res.status(err.status || 500).json({ error: err.message || "Unknown server error." });
  } finally {
    clearTimeout(timeout);
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, model: MODEL }));
app.get("/", (_req, res) => res.send("Study Assistant API is running."));

app.listen(PORT, () => {
  console.log(`Study Assistant server listening on http://localhost:${PORT}`);
  if (!GROQ_API_KEY) {
    console.warn("WARNING: GROQ_API_KEY is not set. Copy .env.example to .env and add your key.");
  }
});
