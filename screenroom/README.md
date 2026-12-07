# ScreenRoom

A first-round interview site where an in-browser agent network runs structured
screens, scores them against a rubric, and books slots — built for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

Meridian Labs is a **fictional** company; every role, candidate and screen here
is mock data. No real hiring happens on this site.

## What it is

A public static website that conforms to the
[Worldwide Agentic Web MVP spec (Profile 0.3)](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md):
the agent network is a public JSON file, it runs entirely in the visitor's
browser, and the visitor brings their own LLM key (BYOK) — the site owner pays
for no model calls.

- **Humans:** candidates chat with the front agent, answer five structured
  questions in about eight minutes, and hiring managers read rubric-scored
  summaries (Strong yes / Yes / No, per-dimension scores, strengths, risks,
  next-step questions for the human interviewer).
- **Agents:** any other agentic site can discover ScreenRoom through
  `agent-manifest.json`, run its network, and ask about open roles, screen
  status and free slots — with only the public reads the bridge shares.

## The network

Network URL: `<site>/screenroom` (the folder holding `agent-manifest.json`,
then the network name).

| Agent | Job |
|---|---|
| `screenroom_coordinator` (front) | Routes; owns the chat with the visitor |
| `role_guide` | Role / JD / rubric / process questions, from tool results only |
| `screener` | Runs the five-question screen, one question at a time, max one follow-up each, 8-minute budget |
| `scorer` | Scores a finished screen 1–5 per rubric dimension and saves the summary |
| `scheduler` | Books screen slots; asks the workspace peer about desks for onsite candidates |

Partner: `tidewhistle_guesthouse` (Tidewhistle Workspace, a coworking space) — the visitor
agrees on a consent card before any contact; the request carries dates and
headcount only, never names, emails, phone numbers or booking codes.

## Site actions

| Action | Effect | What it does |
|---|---|---|
| `get_screenroom_state` | read | Roles, rubric, questions, free slots, bookings, screen in progress, summaries, page facts |
| `start_screen` | write | Starts a screen for a candidate + role; returns question 1 |
| `submit_answer` | write | Records an answer verbatim; returns the next question or done |
| `save_screen_summary` | write | Saves per-dimension scores; the site computes overall + recommendation |
| `book_screen` | irreversible | Books a slot; visitor confirms in a dialog first; stale versions refused |
| `get_screen_summary` | read | Reads a scored summary by screen id or candidate name |

The bridge (`bridge/bridge-actions.js`) shares only `get_screenroom_state`'s
**public half** (roles, rubric, questions, free slots, page facts) with other
sites. Screens, summaries and bookings are never shared.

## Run it locally

```shell
# From the project root (the folder above this one):
node spec-repo/skills/agentify-website/scripts/serve_site.mjs screenroom --port 8081 --open-as localhost
# Linked peer (second terminal, same folder):
node spec-repo/skills/agentify-website/scripts/serve_site.mjs tidewhistle --port 8080 --open-as 127.0.0.1
```

Open http://localhost:8081/. The page works without a key (roles, booking form,
dashboard) — on the live site the demo, the chat and the trace's peer step run
on the site demo router (gemini-3.5-flash-lite, shared limited quota) with no
key at all. Add your own key in **⚙ AI model settings** for unlimited use —
Otari, OpenRouter or Gemini. The key stays in your browser and is sent only to
the provider you pick. See [LLM_SETUP.md](LLM_SETUP.md) for where each key comes
from and which model to use (Gemini: `gemini-3.5-flash-lite`, verified live;
Otari: Connect with Otari in the panel, default `alibaba/qwen3.8-flash`).

## Build and check

```shell
# From this folder:
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json --check
node --test "tests/*.test.mjs"          # 158 tests, no live LLM calls, no real keys
node evals/run-evals.mjs               # 3-persona offline calibration (3/3 OK)
```

Test-count note: the quoted form above is the canonical count (34 real
tests). The unquoted glob `node --test tests/*.mjs` reports 39/39 — the
extra 5 are the stub-helper files (`scripted_model.mjs`, `stub_*.mjs`),
each counted once as a file-level pass, not real tests.

Never edit the generated files by hand (`screenroom.network.json`,
`agent-mcp.json`, `.well-known/*`, `bridge/action-bridge.html`,
`bridge/agent-manifest.json`): change the `.hocon` or the manifest and rebuild.

## Linked site

- **Tidewhistle Workspace** — peer network (a coworking space, rethemed from the
  spec repo's `examples/guesthouse_agentified/`; kept in `../tidewhistle/`)
  `https://tidewhistle-guesthouse.pages.dev/tidewhistle_guesthouse` live
  (`http://127.0.0.1:8080/tidewhistle_guesthouse` locally). Serve it with the command
  above: on one host name the key cookie would reach the partner, so the two
  sites run under different host names (`localhost` vs `127.0.0.1`).
- The consent card shows the partner's label, host and the first 140 characters
  of the request, before anything is sent. **Always allow** skips the card for
  that host until the page is reloaded.
- A request contains exact dates and headcount only. The partner's network runs
  in this browser on the visitor's key, with only the reads its bridge shares
  (desks, meeting rooms, availability, quotes). A call costs more than the card's
  token estimate. The partner shares no write, so it cannot book a desk from
  here — it answers what it offers, and the visitor books with them directly.

## How others find the site

- `agent-manifest.json` — the network list, router metadata, peer policy.
- `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json` —
  discovery metadata (written by the build).
- `agent-mcp.json` — MCP facade metadata (not available: static bundle).

## Static hosting

Deploy the folder as a static site with HTTPS and these headers on the public
agent files (`_headers` is included for Cloudflare Pages):

```
Access-Control-Allow-Origin: *
```

on `agent-manifest.json`, `screenroom.network.json`, `links.json`,
`agent-mcp.json`, `.well-known/*` and `bridge/*`. Live on Cloudflare Pages at
`https://screenroom-5br.pages.dev/`; the partner URL is the workspace's https
network URL in `screenroom.hocon` (`tools` + `link_labels`) and in
`agent-manifest.json` (`allowed_peers`) — rebuild and re-run
`check_partner.mjs` on that URL after any change.

## Limits

- Static hosting only, with an unchanged copy of nsdeploy's runtime
  (verified identical to the spec repo's copy, 2026-12-05).
- Confirmation behaviour follows the reference runtime, unchanged: only
  `irreversible` actions ask the visitor first (`book_screen` always gets
  the confirmation dialog). Plain `write` actions (`start_screen`,
  `submit_answer`, `save_screen_summary`) run right away — that is the
  runtime's own design (`runtime/runner.js`: non-irreversible website
  actions get an auto-approve confirm), and the spec's "show the user
  before a write" is the runtime's job, not the site's. The exposure is
  small and page-local: the three writes only start a screen the visitor
  asked for, record the visitor's own answer verbatim, or save a score
  the visitor asked for — none of them moves money, books anything, or
  touches another site. A model that follows text in a partner's answer
  could still change page state without asking; that risk is inherent to
  the reference runtime and is disclosed here rather than patched around.
- Every agent can see every `website_*` tool; specialists are scoped only by
  their instructions.
- Partners get only the actions `bridge/bridge-actions.js` shares with them.
- Each partner call runs on the visitor's key after the visitor agrees, at most
  4 per message and 1 per partner, and costs more than the card's token estimate.
- The LLM provider must allow CORS.
- The network file, including instructions, is public.
