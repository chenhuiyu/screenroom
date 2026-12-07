# ScreenRoom — LLM setup (site demo router + Gemini + Otari)

ScreenRoom runs its agent network entirely in the visitor's browser. Most
visitors need no key at all: the site's own demo router answers on a shared,
limited quota (see §0). A visitor with a key gets unlimited use on their own
provider instead (BYOK), or connects Otari. **Keys never go in this repo, in
URLs, or in any file.** A key you enter in the settings panel is saved in
*your browser only* (a saved profile in localStorage, plus this tab's
sessionStorage) and is sent only to the provider you picked, as an
`Authorization` header. A visitor's key is never sent to the site demo
router: with a key set, the panel and the engine upgrade to the manifest's
`byok_router` (Otari) instead.

Open the panel on the live site: **Ask ScreenRoom → ⚙ AI model settings**.
The panel's "In use" line names the current channel: "Your key (…)" or
"paid for by this site, no key needed".

## 0. Site demo router (default — no key needed)

- **What it is:** `agent-manifest.json` declares `llm_router.base_url =
  https://screenroom-5br.pages.dev/api/llm` with `publisher_funded:
  true`, and `byok_router = https://api.otari.ai/api/v1`. The default
  model is `gemini-3.5-flash-lite` (also declared in `screenroom.hocon`,
  so the engine, the panel, and the router all name the same model).
- **How it works:** `functions/api/llm.js` (Cloudflare Pages Function,
  POST /api/llm) accepts a Gemini generateContent body (contents +
  generationConfig), forwards it to gemini-3.5-flash-lite, and returns
  the response. The assistant chat and the trace's live peer step use
  the same channel through a second endpoint,
  `functions/api/llm/chat/completions.js`, which translates OpenAI chat
  completions ↔ generateContent (including tool calls ↔ function calls,
  streamed back as SSE) for the runtime engine.
- **Key management:** the demo key lives ONLY in the `GEMINI_DEMO_KEY`
  environment variable — Cloudflare dashboard → Pages project
  `screenroom` → Settings → Environment variables → Production. It is a
  dedicated Google AI Studio key for this site only (create one at
  https://aistudio.google.com/apikey). It is sent only to Google as the
  `x-goog-api-key` header — never in code, logs, URLs, or responses.
  If it leaks or the quota is abused, revoke it in AI Studio and set a
  new value in the dashboard: no code change, no redeploy. Never paste
  the key into chat, a file, or a screenshot.
- **Limits:** 1 request per 2 seconds per IP, 200 requests per UTC day
  across all visitors (in-memory counters, per isolate — approximate,
  not a hard global guarantee). Over the limit: HTTP 429 with a plain
  message telling the visitor to add their own key. Bodies over 64 KB:
  413. Upstream errors keep their status code with a generic body.
  Until `GEMINI_DEMO_KEY` is set, both endpoints answer 503 and the
  page falls back to the labelled heuristic scorer.
- **Local dev:** `serve_site.mjs` serves static files only, so /api/llm
  404s locally and the page falls back to the heuristic scorer. The
  router only exists on the deployed Pages site.

## 1. Gemini (BYOK) — verified live 2026-12-05

- **Where to get the key:** [Google AI Studio](https://aistudio.google.com/apikey)
  → Get API key. (The same key FirstCall already uses works here.)
- **In the panel:** pick the **Google AI Studio** preset (or paste the key — a
  key starting `AIza` or `AQ.` is recognised as Google). It fills in:
  - Router: `https://generativelanguage.googleapis.com/v1beta/openai`
    (Google's OpenAI-compatible endpoint — this is the route the runtime's
    `LlmClient` actually calls)
  - Model: `models/gemini-3.8-flash` ← **change this field.**
- **Model to use: `gemini-3.5-flash-lite`.** Verified live on 2026-12-05
  through the runtime's own `LlmClient`: one mock screen question answered
  in ~21 s, response model `gemini-3.5-flash-lite`.
- **Why not the preset model:** the panel preset is `models/gemini-3.8-flash`.
  On 2026-12-05 that model answered HTTP 503 "currently experiencing high
  demand", and the unprefixed name `gemini-3.8-flash` hung past 30 s. It is a
  real model, just overloaded at the time — if you want to try it later, use
  the `models/`-prefixed name. `gemini-2.5-flash-lite` is gone (HTTP 404,
  "no longer available to new users").
- **No key?** You do not need one: the site demo router (§0) answers on
  a shared quota, and the panel's "In use" line says so ("paid for by
  this site, no key needed"). If the router is down or its quota is used
  up, the chat says so plainly instead of crashing or calling Google.

## 2. Otari (BYOK router) — account live, key verified in Playground

- **What it is:** the BYOK router declared in `agent-manifest.json`
  (`llm_router.byok_router` = `https://api.otari.ai/api/v1`, same as the
  spec repo's official pizza/guesthouse examples). With a key set, the
  panel and the engine use Otari instead of the site demo router; without
  a key the site router applies and Otari is never called.
- **Where to get access:** account already registered 2026-12-05
  (`chenhuiyu1997@gmail.com`, workspace "Huiyu's workspace", US region).
  The $10 voucher code `cognizant-mozilla-2026` was **already fully
  redeemed by the first 100 registrants — it did not work**; instead the
  account got a $2.00 welcome credit. That $2 is enough for the demo
  (the default model is a small Qwen flash model).
- **Key situation — two keys exist; use the "ScreenRoom" one:**
  - "Setup guide" (last four `zxhH`) — Otari shows the full value only
    once and it can no longer be viewed. Do not rely on it.
  - **"ScreenRoom" (last four `oRoH`, created 2026-12-05 02:02, All
    models, never expires)** — copied in the browser at creation and
    **verified live in the Otari Playground 2026-12-05 02:19** with
    `openai/gpt-oss-120b`: it answered "Hello!" in 1.4 s. This is the
    key to use for the demo. Never copy a key value into any file, chat
    message, or screenshot — only the last four digits belong in docs.
  - If the saved copy of the "ScreenRoom" key is lost, create a new key
    at `otari.ai/dashboard#/keys` and save it immediately (password
    manager or a note — it will not be shown again).
  - **Playground gotcha:** the Playground's default model
    `all-minilm-l12-v2` is an embedding model and cannot chat — pick a
    chat model (e.g. `openai/gpt-oss-120b`) before sending.
- **In the panel:** click **Connect with Otari** — no pasting needed. It
  starts an OAuth sign-in with PKCE at otari.ai; otari.ai sends the visitor
  back, the page swaps the one-time code for a key (`otk_…`, EU keys
  `otk_v1_eu_…` go to `https://eu.api.otari.ai/api/v1`) and saves it as a
  BYOK profile with model `alibaba/qwen3.8-flash`. You can also paste an
  Otari key by hand; the panel recognises the `otk_` prefix. Manage /
  revoke the key at `otari.ai/dashboard#/keys`.
- **Verified so far (2026-12-05):**
  - `https://api.otari.ai/api/v1/models` answers HTTP 401 without a key —
    the endpoint is up and expects auth, as it should.
  - Otari with no key fails closed with a clear message (covered by
    `tests/llm-routers.test.mjs`), no crash, no request sent.
  - Router-selection logic verified in tests: a Gemini key + Gemini router
    override stays on Google and is never sent to Otari; with no override
    the Otari default applies.
  - **Live call with the "ScreenRoom" key (`oRoH`): verified in the
    Otari Playground 2026-12-05 02:19** (`openai/gpt-oss-120b`, 1.4 s,
    "Hello!"). This proves the key and the account work; it is not a
    call through the ScreenRoom panel.
- **Still pending:** one live chat call through the ScreenRoom panel with
  the "ScreenRoom" key — click Connect with Otari in the panel (or paste
  the key) and ask the assistant one question. No key value may ever be
  copied into a file; paste/connect only in the browser panel.

## 3. Other providers (already in the panel, not verified)

OpenRouter, Groq, OpenAI, Anthropic presets exist in the runtime settings
panel (`runtime/ui.js`). They were not tested for this challenge and are not
needed for submission.

## 4. The LLM interviewer (page-level, real — not the demo scorer)

`screenroom/llm-interviewer.js` reads the key/router/model you already set
in the panel (via the runtime's `loadTabByokSetup()` — the key is passed
straight to the runtime's `LlmClient` and never stored or logged) and uses
it for the interview itself, not just the chat. Without a key it runs on
the site demo router instead (§0): the same prompts and the same scoring,
posted as generateContent to the same-origin `/api/llm` endpoint, with no
key involved. The demo and the settings panel name the channel ("Your key
(…)" vs "Site demo router (shared, limited quota)").

- **Adaptive follow-ups:** after each answer, the interviewer decides
  whether the answer is too thin to judge and, if so, asks one follow-up
  grounded in the specific thin part of that answer (max 1 per question).
- **LLM rubric scoring:** each answer is scored by the LLM against the
  published rubric (only the dimensions that question maps to), with an
  exact-word evidence quote from the answer per dimension. Scores are
  labelled "LLM rubric score"; the heuristic stays as the labelled
  fallback when the router is unavailable or an LLM call fails.
- **Where it shows:** the one-click demo (with a key, or on the site demo
  router) and the tracker's "Score with LLM rubric" button. A live activity
  feed shows each LLM call, score and follow-up decision as it happens.

## 5. Safety checklist (for submission)

- [ ] Grep the repo before pushing: no `AIza`, `AQ.`, `otk_`, or `sk-`
      string anywhere except this doc and the runtime's prefix lists.
- [ ] Never paste a key into chat, a file, or a screenshot of the settings
      panel (the key field is masked, but check before recording the demo).
- [ ] The demo video should show the panel with the key field masked.
