# ScreenRoom — an open agentic first-round interview site

**Open Agentic Web Challenge** · submission deadline **Mon Jan 11, 2027 16:00 UTC
(Tue Jan 12, 2027 00:00 SGT)** · $10,000 prize pool. Research note:
[research-2026-12-05.md](research-2026-12-05.md).

ScreenRoom is a public static website for a **fictional** hiring team where an
in-browser agent network runs structured first-round screens. A hiring manager
posts a role (JD + rubric); a candidate chats with the front agent, answers
4 core questions + a motivation question, and gets a scored summary
(**Strong yes / Yes / No**, per-dimension scores, strengths, risks, next-step
questions for the human interviewer). An external recruiter agent can discover
the site via `agent-manifest.json`, ask what roles are open, check a screen's
status, and book a screen. When a candidate flies in for an onsite, the
assistant can ask the Tidewhistle Guesthouse peer network what rooms it offers
(after the visitor approves it on a consent card).

No real company, no real candidates, no real hiring decisions. All data is
mock/demo data; screens live in the visitor's browser only.

## Two implementations — which one is the submission

| | `screenroom/` (submission candidate) | `site/` (earlier prototype) |
|---|---|---|
| Runtime | Spec repo's `agentify-website/runtime/`, copied unchanged | Own chat/scoring code, no spec runtime |
| Network JSON | Built + validated by `build_network.mjs` (`--check` clean) | Hand-converted, not build-validated |
| Bridge | Generated `bridge/action-bridge.html` + shared public reads | Stub |
| Peer | Guesthouse verified both ways with `check_partner.mjs` | Consent card only; request not sent (peer local-only) |
| Tests | 34 Node tests (18 agentified + 6 scoring + 4 demo-scoring + 6 LLM routers); `node --test tests/*.mjs` reports 39/39 — the extra 5 are the stub-helper files, each counted once as a file-level pass | 9 tests (scoring + flow) |
| Needs a key for chat | Yes for the chat (BYOK); a finished screen can be scored without one via the page's labelled demo scorer | No — demo mode with a heuristic scorer works without a key |

**`screenroom/` is the submission candidate**: it is the spec-conformant build
the challenge's stage-1 check requires. `site/` is kept as the earlier
prototype; whether to delete it is an open question for the parent (see
STATUS.md). Do not submit `site/` as-is — its network JSON is not validated
and no visiting agent can drive it through the runtime.

## Run locally (submission build)

```bash
cd ~/workspace/open-agentic-web-challenge
node spec-repo/skills/agentify-website/scripts/serve_site.mjs screenroom --port 8081 --open-as localhost
# Linked peer, second terminal:
node spec-repo/skills/agentify-website/scripts/serve_site.mjs tidewhistle --port 8080 --open-as 127.0.0.1
# open http://localhost:8081/
node --test screenroom/tests/agentified.test.mjs screenroom/tests/scoring.test.mjs screenroom/tests/demo-scoring.test.mjs screenroom/tests/llm-routers.test.mjs   # 34 tests
node screenroom/evals/run-evals.mjs        # 3-persona calibration, 3/3 OK
```

No build step at serve time, no backend, no accounts. Node 24.22.1 is installed
here (spec needs 22+).

## Try it (submission build)

1. Open the page. Two role cards show the demo roles (Applied AI Engineer,
   ML Platform Engineer, both fictional).
2. In **Ask ScreenRoom**, type `What roles are open?`, then
   `Start my screen for the Applied AI Engineer role. I'm Alex Chen.`
3. Answer the 5 questions. Short answers get at most one follow-up each.
4. The scorer grades four rubric dimensions and the scored summary appears in
   the chat and in **Results for the hiring team**.
5. **⚙ AI model settings** (BYOK): pick Otari / Gemini / OpenRouter, paste a
   key. The key stays in your browser and is sent only to the router you
   chose. Without a key the chat shows the BYOK prompt; the page (roles,
   booking form, dashboard) still works, and a finished screen can be scored
   with the tracker's demo scorer button. Gemini: set the Model field to
   `gemini-3.5-flash-lite` — the preset `models/gemini-3.8-flash` returns
   503 (see `screenroom/LLM_SETUP.md`).
6. Peer leg: ask `A candidate is flying in for an onsite — where can they
   stay nearby?` Approve the consent card, and the assistant asks the
   guesthouse network for rooms + prices.

## Layout

```
open-agentic-web-challenge/
  research-2026-12-05.md   challenge facts, spec summary, build plan
  README.md                this file
  STATUS.md                build log + what still needs Yvette
  SUBMISSION.md            DevPost submission draft
  DEMO_SCRIPT.md           < 2-minute demo video script
  GITHUB.md                repo + hosting setup steps
  spec-repo/               cloned spec repo — reference (runtime + skill + examples)
  screenroom/              SUBMISSION BUILD: site + network + runtime + tests + evals
    index.html styles.css  role page + tracker + booking form + dashboard + chat UI
    script.js data.js scoring.js  page logic + canonical mock data + scoring math
    site-actions.js        agent actions: get_screenroom_state, start_screen,
                           submit_answer, save_screen_summary, book_screen,
                           get_screen_summary
    screenroom.hocon       network source of truth (5 agents)
    screenroom.network.json  resolved network (built, validated)
    agent-manifest.json links.json agent-mcp.json
    bridge/                generated action bridge + shared public reads
    runtime/               spec runtime, copied unchanged
    .well-known/           nsdeploy.json, nsdeploy-agent.json (discovery)
    tests/                 34 tests (agentified + scoring + demo-scoring + LLM routers)
    evals/                 3-persona offline calibration
    _headers               CORS headers for Cloudflare Pages
  tidewhistle/             linked peer site (verbatim spec example + _headers)
  site/                    EARLIER PROTOTYPE (custom chat, no spec runtime)
  tests/                   prototype tests (scoring.test.mjs, flow.test.mjs)
  serve.py                 prototype local server with CORS on agent files
```

### Agents (network `screenroom`, front agent `screenroom_coordinator`)

| Agent | Job |
|---|---|
| `screenroom_coordinator` | Front agent: routes, owns the peer tool |
| `role_guide` | Role / JD questions, from tool results only |
| `screener` | Runs the 5-question screen, 1 follow-up max per question, 8-minute budget |
| `scorer` | Rubric scoring → Strong yes / Yes / No + summary |
| `scheduler` | Books screen slots; may ask the guesthouse peer about stays |

### Site actions (effect labels)

Reads: `get_screenroom_state`, `get_screen_summary`.
Writes: `start_screen`, `submit_answer`, `save_screen_summary` (run without a
dialog; the irreversible one is below).
Irreversible: `book_screen` — the browser shows a confirmation dialog with
candidate/role/date/time first, and the action re-checks the page version so a
stale booking is refused.

### Scoring (ported from FirstCall `app/summary.py`)

Each dimension = mean of its answers' draft scores (default 3 if unscored),
clamped 1–5. Overall = mean of dimensions. **Strong yes ≥ 4.0, Yes ≥ 3.0,
otherwise No.** The live scorer is the LLM agent; the offline evals prove the
math separates the three calibration personas (strong 5.0 / average 3.0 /
weak 1.5).

The scoring rules also live in `screenroom/scoring.js` (merged from the
prototype's `site/scoring.js` on Dec 5, ~01:30 SGT), with the heuristic draft
scorer and red flags. Without an LLM key, a visitor who finishes all five
answers gets a **Score this screen (demo scorer)** button in the tracker; it
scores from the recorded transcripts with the heuristic and labels the summary
`scoredBy: "heuristic-demo"` in the dashboard. The agent network itself is
unchanged and never sees draft scores — the network has no demo mode, as the
spec requires.

## RECONCILE — Dec 5, 2026 ~01:30 SGT

`screenroom/` is canonical; `site/` is the Week 1 fallback, kept untouched.
What was merged from `site/` into `screenroom/`: `scoring.js` (clamp, dimension
means, thresholds, heuristic draft scorer, red flags), the page-level demo-score
path (`App.scoreScreenWithDemoScorer`, tracker button, dashboard label), and
10 ported tests (`screenroom/tests/scoring.test.mjs`,
`demo-scoring.test.mjs`). The network (`.hocon`), manifest, site actions and
the 18 agentified tests were not changed to make anything pass — before this
merge the screenroom tests had already been fixed to 18/18 by the parallel
build (a 01:25 check had still shown 12/17 failing). After the merge:
28/28 Node tests pass, `build_network.mjs` + `--check` clean, both sites
serve locally with CORS, `check_partner.mjs` clean both ways. Still open:
deployment (her Cloudflare login), live LLM check (her key in the browser),
video, DevPost submit — none of those were done here.

## STATUS — Dec 5, 2026

### What works (verified, submission build)

- `build_network.mjs` passes and `--check` is clean (5 agents, 6 website
  tools); network JSON, manifest, links, bridge and `.well-known` files are
  generated, not hand-written.
- 34 Node tests pass (18 agentified + 6 scoring + 4 demo-scoring + 6 LLM
  routers; `node --test tests/*.mjs` reports 39/39, the extra 5 being the
  stub-helper files counted once each as a file-level pass). Single model
  call sends 14,718 chars (6,523 prompt + 8,195 tool definitions),
  budget 16,000 — measured 2026-12-05 via the test's own diagnostic
  (the earlier 13,450 figure is stale).
- Site serves locally; all agent files return 200 with
  `Access-Control-Allow-Origin: *`.
- Peer leg verified both ways with `check_partner.mjs`: ScreenRoom can call
  the guesthouse (its bridge shares availability + price reads), and other
  sites can call ScreenRoom.
- Offline evals: 3/3 calibration OK.
- BYOK settings panel (Otari default `alibaba/qwen3.8-flash`, Gemini,
  OpenRouter). No key anywhere in any committed file (grep-checked).

### Earlier blocker — resolved in `screenroom/`

The prototype (`site/`) was blocked on an execution-risk check: no file from
`spec-repo/` could be copied, run or executed without the user's explicit
go-ahead, so its `runtime/` stayed empty and its network JSON stayed
hand-converted. The submission build (`screenroom/`) was made under a task
that explicitly directed building with the spec tooling (research plan §3:
copy `runtime/` unchanged, build with `build_network.mjs`), and did so:
`runtime/` copied unchanged, `build_network.mjs` + `serve_site.mjs` +
`check_partner.mjs` run, bridge generated. **Flag for the parent:** if that
copy/run still needs Yvette's explicit approval, say so and the submission
build's provenance should be re-confirmed with her before submitting.

### What is stubbed / mocked

- Guesthouse peer URL is `http://127.0.0.1:8080/tidewhistle_guesthouse`
  (local-only). Replace with the hosted peer's https URL + origin in
  `allowed_peers` before submission, then rebuild.
- No live-browser check was possible from this environment: page load was
  verified by asset fetches + Node DOM-stub tests, not by opening the page in
  a real browser. No screenshots exist yet. A real browser pass (clean
  profile, with and without a key) is a Week 2/3 item, done by Yvette.
- Without an LLM key the chat shows the BYOK prompt, but a finished screen
  can still be scored on the page: the tracker offers **Score this screen
  (demo scorer)**, a clearly-labelled heuristic (rewards numbers, trade-offs,
  concrete mechanisms), not an LLM judgement. The network itself has no demo
  mode, as the spec requires.

### What needs her (do NOT do these without her)

1. DevPost submission from her own account (already registered).
2. Hosting: Cloudflare Pages (free tier, her login), two projects
   (`screenroom/`, `tidewhistle/`), with CORS headers on the agent files.
   Keep both sites live until judging ends Jan 18, 2027.
3. Public GitHub repo (MIT) for the site — push commands in `GITHUB.md`.
4. Live LLM check: enter her own key in the browser settings and try the
   sample queries; record the < 2-min demo video (her voice, on camera) and
   upload it public to YouTube.
5. Otari is the default router, so DevPost needs her Otari account email
   (`chenhuiyu1997@gmail.com`) + a problem-faced sentence — both are now
   drafted in `SUBMISSION.md`. Note: the $10 voucher
   `cognizant-mozilla-2026` was already fully redeemed by the first 100
   registrants (it did not work); the account has a $2.00 welcome credit,
   and the "ScreenRoom" key (last four `oRoH`) was verified live in the
   Otari Playground 2026-12-05 — see `screenroom/LLM_SETUP.md`.
6. Decide: delete the `site/` prototype (and `serve.py`, `tests/`) once
   `screenroom/` is confirmed as the submission, or keep it.
7. Christmas/Europe trip overlaps Weeks 3–4 — record the video before
   travelling if possible; fallback scope is dropping the guesthouse peer leg.

## Next

1. Deploy both sites; swap in the live guesthouse URL; rebuild + re-verify.
2. Real-browser pass (clean profile, no key, then with her key) + screenshots.
3. Record the video (script in `DEMO_SCRIPT.md`); write the DevPost text from
   `SUBMISSION.md`; submit by Jan 10, 2027 SGT.
