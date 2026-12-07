# ScreenRoom — LLM setup (Gemini + Otari)

ScreenRoom runs its agent network entirely in the visitor's browser. The site
itself pays for no LLM calls: every visitor brings their own key (BYOK), or
connects Otari. **Keys never go in this repo, in URLs, or in any file.**
A key you enter in the settings panel is saved in *your browser only*
(a saved profile in localStorage, plus this tab's sessionStorage) and is sent
only to the provider you picked, as an `Authorization` header.

Open the panel on the live site: **Ask ScreenRoom → ⚙ AI model settings**.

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
- **No key?** The chat refuses with a clear message — *"An AI provider key
  is required for generativelanguage.googleapis.com. Open ⚙ AI model
  settings, paste your key…"* — instead of crashing or calling Google.

## 2. Otari (default router) — account live, key verified in Playground

- **What it is:** the default router declared in `agent-manifest.json`
  (`llm_router.base_url` = `https://api.otari.ai/api/v1`, same as the
  spec repo's official pizza/guesthouse examples) and the default model in
  `screenroom.hocon` (`alibaba/qwen3.8-flash`). No key is needed for the
  site to declare it — a visitor without any key simply gets the
  key-required prompt.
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
it for the interview itself, not just the chat:

- **Adaptive follow-ups:** after each answer, the interviewer decides
  whether the answer is too thin to judge and, if so, asks one follow-up
  grounded in the specific thin part of that answer (max 1 per question).
- **LLM rubric scoring:** each answer is scored by the LLM against the
  published rubric (only the dimensions that question maps to), with an
  exact-word evidence quote from the answer per dimension. Scores are
  labelled "LLM rubric score"; the heuristic stays as the labelled
  fallback when no key is configured or an LLM call fails.
- **Where it shows:** the one-click demo (with a key) and the tracker's
  "Score with LLM rubric" button. A live activity feed shows each LLM
  call, score and follow-up decision as it happens.

## 5. Safety checklist (for submission)

- [ ] Grep the repo before pushing: no `AIza`, `AQ.`, `otk_`, or `sk-`
      string anywhere except this doc and the runtime's prefix lists.
- [ ] Never paste a key into chat, a file, or a screenshot of the settings
      panel (the key field is masked, but check before recording the demo).
- [ ] The demo video should show the panel with the key field masked.
