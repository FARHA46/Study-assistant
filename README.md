# Study Assistant

Paste notes (or just a topic) → an LLM turns them into flashcards, a quiz, and
checklists → you flip through cards, take the quiz, and retest whatever you
got wrong. No chat window: the model returns structured data, and the app
renders it as interactive React components.

## Setup

Requires Node 18+ and a Groq API key ([console.groq.com/keys](https://console.groq.com/keys) — free tier).

```bash
# 1. Add your API key (the one manual step — can't be skipped, the app needs
#    a real key to call the model)
cp server/.env.example server/.env
# then open server/.env and paste your GROQ_API_KEY in

# 2. From the repo root:
npm install
npm start
```

That's it — `npm install` uses npm workspaces to install both `server/` and
`client/` in one pass, and `npm start` runs both the backend (`:8787`) and
the frontend dev server (`:5173`) together via `concurrently`. Open
`http://localhost:5173`.

<details>
<summary>Running client/server separately (optional)</summary>

```bash
# Terminal 1
cd server && npm install && npm start      # http://localhost:8787

# Terminal 2
cd client && npm install && npm run dev    # http://localhost:5173
```
</details>

## Usage

1. Paste notes, or click **Use an example**, or just type a topic name.
2. Click **Generate study set** (or Cmd/Ctrl+Enter in the textarea).
3. Switch between **Flashcards**, **Quiz**, and **Checklists** tabs (only
   the kinds the model actually generated will show up).
4. Flashcards: click/tap to flip, or use ← → and Space/Enter.
5. Quiz: pick an option (or press 1-4), check the answer, keep going. At the
   end, missed questions can be retested in a focused round until you clear
   them.
6. Past study sets are saved automatically in the sidebar — click one to
   reload it without calling the model again.

The client talks to `/api/generate`, which Vite proxies to the backend on
`:8787` in dev (see `client/vite.config.js`). The API key never reaches the
browser — it lives only in `server/.env` and is used server-side.

Swapping providers: everything provider-specific lives in `server/index.js`
(`callGroq`) and `server/schema.js` (the tool definition, in a
provider-neutral name/description/input_schema shape). This app currently
uses Groq's OpenAI-compatible API. Swapping to OpenAI or Anthropic means
changing that one function to their structured-output/function-calling
equivalent (Anthropic uses `tools`/`tool_use` blocks with a slightly
different request/response shape than the OpenAI-style `tools`/`tool_calls`
Groq and OpenAI share); the zod validation, repair loop, and the entire
client are provider-agnostic and untouched either way.

## Deploying (optional — Render + Vercel)

Not required to run or review this project (see Setup above for the local
single-command flow) — included in case a live link is useful. Backend on
Render, frontend on Vercel. Push this repo to GitHub first — both platforms
deploy from a Git repo.

### 1. Backend → Render

- New → **Web Service** → connect your repo.
- Root directory: `server`
- Build command: `npm install`
- Start command: `npm start`
- Environment variables (Render dashboard → Environment):
  - `GROQ_API_KEY` — your key
  - `MODEL` — optional, defaults to `openai/gpt-oss-120b`
  - `CLIENT_ORIGIN` — your Vercel URL once you have it, e.g.
    `https://study-assistant.vercel.app` (comma-separate multiple origins,
    e.g. if you also test from a Vercel preview URL). Leaving this unset
    allows any origin, which is fine to start with but worth locking down
    once you know your final Vercel domain.

There's a `render.yaml` at the repo root if you'd rather use Render's
"Blueprint" flow — it wires up the same rootDir/build/start config and marks
`GROQ_API_KEY` / `CLIENT_ORIGIN` as secrets you fill in during setup.

Once deployed, note the service URL, e.g. `https://study-assistant-api.onrender.com`.
Check it with `curl https://study-assistant-api.onrender.com/api/health` — you
should get back `{"ok":true,"model":"openai/gpt-oss-120b"}`.

**Render free-tier note**: services on the free plan spin down after 15
minutes idle and take 30-60s to wake back up. The first request after a lull
will be slow (and could hit the app's own 45s timeout, showing an error
banner) — a "try again" a few seconds later will succeed. This is a
platform behavior, not a bug in the retry logic.

### 2. Frontend → Vercel

- New Project → import the same repo.
- Root directory: `client`
- Framework preset: Vite (auto-detected; `client/vercel.json` pins the build
  command/output dir explicitly regardless).
- Environment variable (Vercel dashboard → Settings → Environment Variables):
  - `VITE_BACKEND_URL` = your Render URL from step 1, e.g.
    `https://study-assistant-api.onrender.com` (no trailing slash)

Deploy. Vercel gives you a URL like `https://study-assistant.vercel.app`.

### 3. Close the loop

Go back to Render and set `CLIENT_ORIGIN` to that exact Vercel URL, then
redeploy the backend (or it'll pick it up on next restart). Without this,
CORS will block the deployed frontend from calling the deployed backend once
you've set `CLIENT_ORIGIN` at all — while it's unset, any origin is allowed,
so the app works but isn't locked down yet.

### Why two platforms

The API key has to stay server-side (see `.env` handling above), and Vercel's
free tier is built around static/serverless frontends rather than a
long-running Express process, so a small always-on-ish Node host (Render)
is a natural fit for the backend while Vercel serves the static Vite build.
You could alternatively port `server/index.js` to a Vercel serverless
function and deploy both from one Vercel project — not done here since it'd
mean restructuring the Express routes into the `api/` serverless convention,
and Render's free tier needs no code changes at all.

## How structured output actually works here

1. **Forced tool use.** The backend calls Groq's OpenAI-compatible chat
   completions API with a single tool, `generate_study_set`, and
   `tool_choice: { type: "function", function: { name: "generate_study_set" } }`.
   This is the main lever for reliability: the model can't "just chat back" —
   it has to produce arguments matching the tool's JSON schema, or the call
   itself is malformed at the API level.
2. **Parsing the tool call is itself a failure point worth handling.**
   Unlike some SDKs that hand you an already-parsed object, OpenAI-style tool
   calls carry `function.arguments` as a raw string the caller has to
   `JSON.parse()` themselves. `extractToolCall()` wraps that parse in a
   try/catch — if the model emits truncated or invalid JSON as that string
   (a real, distinct failure mode from "valid JSON but wrong shape"), it's
   caught explicitly and fed into the same repair loop rather than throwing
   an uncaught exception.
3. **Server-side validation with zod** (`server/schema.js`). Forcing tool use
   and parsing successfully gets you *shaped* JSON almost all the time, but
   not *correct* JSON every time — a `correctIndex` might not be a real
   index, a quiz option might be missing, `blocks` might be empty. Every
   parsed response is validated against a zod schema before it's ever sent
   to the client.
4. **A repair loop, not just a retry.** If validation fails (or the JSON
   parse itself failed), the server doesn't silently retry from scratch — it
   pushes the model's tool call back into the conversation as an
   assistant-role `tool_calls` message, followed by a `tool`-role message
   containing the specific zod error, and asks it to correct itself. Up to 2
   repair attempts before giving up with a clear error. This is meaningfully
   different from "try again and hope": the model sees exactly what it got
   wrong, in the same OpenAI-style multi-turn tool-calling convention Groq
   (and OpenAI) use.
5. **Client never trusts the network blindly either.** `api.js` re-checks
   that `studySet.blocks` is actually an array before handing it to React, on
   top of the server-side zod check.

## Handling "the model gets things wrong" (the main ask)

- **Malformed / wrong-shape JSON** → caught by zod on the server → repair
  loop (above) → if still broken after 3 attempts total, a clear 422 with the
  validation error is returned instead of crashing anything.
- **Invalid JSON in the tool call arguments string** (Groq-specific failure
  mode — see point 2 above) → caught by a try/catch around `JSON.parse`,
  fed into the same repair loop rather than crashing.
- **Model replies without calling the tool at all** → detected (`extractToolCall`
  returns null) and treated the same as malformed output, feeding into the
  same repair loop.
- **Unknown/extra block types** the model might invent → `StudySetViewer`'s
  `groupBlocks()` only recognizes `flashcard` / `quiz_question` / `checklist`
  and silently drops anything else, rather than trying to render it and
  crashing.
- **Empty output** → zod requires `blocks` to have at least one entry, so a
  truly empty study set can't pass validation; if grouping still produces zero
  usable blocks client-side (belt-and-suspenders), the UI shows an explicit
  "came back empty" state instead of a blank screen.
- **Slow / hung requests** → the server aborts the whole request (including
  any repair attempts) after 45s and returns a 504; the client shows a loading
  state the whole time and a retryable error on timeout.
- **Failed requests** (network down, 401/429/5xx from Groq, backend not
  running) → every failure path returns a `{ error: string }` JSON body, which
  the client renders as a banner with a "Try again" button. 400s (bad user
  input, e.g. empty text) are marked non-retryable since retrying without
  changing the input won't help.
- **Stale responses overwriting newer ones.** Each call to `run()` in
  `App.jsx` gets an incrementing "ticket." Starting a new generation aborts
  the previous request's `AbortController` *and* bumps the ticket. When a
  response comes back, it's only applied to state if its ticket still matches
  the latest one — so if you fire a request, then immediately edit the text
  and fire again, a slow first response arriving late is silently dropped
  instead of clobbering the newer result. Switching to a saved session (or
  clicking "New") also bumps the ticket, so a request left in flight can't
  jump in later and overwrite whatever you navigated to.
- **No crashes.** Nothing renders model output as raw/`dangerouslySetInnerHTML`
  text; every field goes through JSX interpolation. Grouping/rendering code
  never assumes a field exists without a check (e.g. `cards[index]` guarded,
  `tabs.length === 0` guarded).

## Interactive features

- **Flashcards**: flip animation (click, Space, or Enter), arrow-key
  navigation, progress dots.
- **Quiz**: one question at a time, per-question explanation on check,
  number-key shortcuts (1–4) to pick an option, end-of-round score, and a
  **retest wrong answers** loop that keeps narrowing to just the missed
  questions until you clear them (or you can restart the full quiz).
- **Checklists**: for procedural/"remember this" content, with a progress bar.
- Flashcards, quiz, and checklists render in tabs when a study set has more
  than one kind of block (stretch: mixed block types).
- **Sessions**: every successful generation is saved to `localStorage`
  (title, source text, and the structured result) so you can reload past
  study sets without re-calling the model. No backend storage — this is a
  local, single-user convenience feature.
- **Dark/light mode** toggle, persisted.
- Fully keyboard-navigable primary flows; responsive down to phone widths
  (sidebar collapses below the input on narrow screens).

## AI usage note

I gave Claude (Anthropic's assistant) the assignment PDF directly and worked
with it conversationally to build this project — Claude made and implemented
the core design decisions (forced tool-use for structured output, the zod +
repair-loop validation strategy, the ticket-based stale-response guard, the
block-grouping approach for mixed content types) and wrote essentially all of
the code across backend, frontend, and styling. My role was directing scope
(picking the study-assistant option, choosing Groq as the provider), and then
doing the actual deployment and debugging myself: setting up Render and
Vercel, working through a real CORS misconfiguration, a genuinely broken zod
schema that only surfaced when I actually ran `npm start` end-to-end, and a
wrong API key from mixing up providers — all diagnosed from real error output
I generated and reported back. I'm being upfront that a large share of the
code itself came from Claude rather than pretending otherwise, per the
assignment's own note that honesty about AI use counts in your favor.
Before submitting, I went through the codebase with Claude to make sure I can
explain the key decisions (the repair loop, the stale-response guard, the
provider-swap seam) in my own words, since I'll need to defend and extend
this live in the interview. No model calls were used to generate
placeholder/fake data in the app itself — all study-set content at runtime
comes from a real Groq API call.

## Known limitations

- No automated test suite — validation logic (zod schema, repair loop) would
  be the highest-value thing to add tests for first.
- No true token-level streaming. The backend waits for a complete tool call
  before responding, so the loading state is a spinner, not a progressively
  filling UI. (Streaming a forced tool-call and parsing partial JSON
  arguments is possible but adds real complexity/failure modes of its own —
  traded off against the other requirements given time available.)
- No refinement loop ("make it harder," "add 3 more questions") — each
  generation starts a fresh conversation. The repair loop's message history
  is a natural place to extend this from.
- Sessions are `localStorage`-only: per-browser, no sync across devices, and
  capped at 20 saved sets (oldest dropped).
- The 45s server-side timeout is a blunt instrument; a genuinely huge
  notes-dump could need more time and would time out rather than degrade
  gracefully (e.g. by generating fewer blocks).
- Single provider wired up (Groq). The seams for swapping providers are
  intentionally isolated (see "Swapping providers" above) but not abstracted
  into a formal interface, since only one was needed.
- No rate limiting / abuse protection on the backend — fine for local/personal
  use, not production-ready as-is.

## Time spent

**[Fill in your actual time before submitting — this needs to be your real
number, not a guess from Claude.]** As a reference point for the coding
itself: schema/tool design and repair-loop logic, backend error handling and
timeout wiring, React state management (stale-response guard, sessions),
components and interactions (flip/quiz/checklist/keyboard nav), and styling
add up to roughly 3-3.5 hours of implementation. On top of that, add your own
time spent on: reviewing/understanding the code, setting up git and pushing
to GitHub, and the deployment/debugging process (Render + Vercel setup, the
CORS misconfiguration, the schema bug caught at runtime, and the API key
mix-up) — that's real time you put in that belongs in this number too, and
is arguably the more valuable part to be honest about given what the
assignment says it's evaluating.

## Project structure

```
study-assistant/
├── server/                  # Express backend — the only place the API key lives
│   ├── index.js             # /api/generate: calls Groq, validates, repairs, times out
│   ├── schema.js             # zod schema + matching tool input_schema
│   └── .env.example
└── client/                  # Vite + React frontend
    └── src/
        ├── App.jsx           # state machine, stale-response guard, sessions
        ├── api.js            # typed fetch wrapper
        └── components/
            ├── InputPanel.jsx
            ├── StatusBanner.jsx
            ├── StudySetViewer.jsx   # groups blocks -> right component per type
            ├── FlashcardDeck.jsx
            ├── Quiz.jsx              # retest-wrong-answers loop
            ├── Checklist.jsx
            └── SessionHistory.jsx
```
