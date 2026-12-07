# ScreenRoom — DevPost submission draft (Open Agentic Web Challenge)

Fill in the bracketed URLs after hosting + recording, then paste into
https://cognizant-agenticweb.devpost.com/ (submit by **Jan 10, 2027 SGT** —
one day before the Jan 12 00:00 SGT deadline).

**TODO — needs Yvette (none of these are done yet):** YouTube video URL,
4 screenshots. The public site URL, repo URL and peer URL are filled in below.

## Title

**ScreenRoom — first-round screens, run by an agent**

## Tagline

A hiring site where an in-browser agent network runs structured first-round
screens, scores them against a rubric, and books slots — and any other agent
on the web can call it.

## Public site URL

https://screenroom-5br.pages.dev/

## Video (< 2 min, public YouTube)

[TODO — Yvette: public YouTube URL of the <2-min demo video you record — see DEMO_SCRIPT.md for the script]

## Screenshots

Take these in the browser on the hosted site, after the live check. No key
or personal data visible in any shot. Save them under `docs/screenshots/`
(that folder does not exist yet — create it when taking them) and upload
them to DevPost.

- [TODO — Yvette: screenshot 1] `docs/screenshots/01-hero-roles.png` — home page + open roles
- [TODO — Yvette: screenshot 2] `docs/screenshots/02-demo-mode.png` — one-click demo mid-run with a key set: transcript + LLM rubric scores with quoted evidence + live activity feed
- [TODO — Yvette: screenshot 3] `docs/screenshots/03-dashboard.png` — dashboard with score gauges + side-by-side comparison
- [TODO — Yvette: screenshot 4] `docs/screenshots/04-network-trace.png` — agent network graph + trace panel, step 5 showing the live peer reply
- [TODO — Yvette: screenshot 5] `docs/screenshots/05-consent-card.png` — peer consent card before the workspace call

## Text description (paste into DevPost)

### The problem

First-round screens are the most repetitive hour in hiring. For every 100
engineers screened, a team burns roughly 50 recruiter hours on calls that
mostly end in "no" — scheduling ping-pong, the same five questions, notes
written up by hand, and no consistent bar between interviewers. Small teams
feel it worst: they cannot afford a recruiting coordinator, so engineers do
the screening themselves.

### The solution

ScreenRoom is a public hiring site where the first-round screen is run by an
agent network that lives entirely in the visitor's browser. A hiring team
posts a role; a candidate chats with the front agent, answers five structured
questions in about eight minutes, and the hiring manager gets a rubric-scored
summary — Strong yes / Yes / No, per-dimension scores with reasons, strengths,
risks, and next-step questions for the human interviewer. Slots are booked
through the same assistant, with a confirmation dialog before anything
irreversible happens.

Judges can see the whole flow in 60 seconds without typing: the one-click
demo plays a full screen for one of three fictional candidates (Maya Rao →
Strong yes, Jordan Lee → Yes, Sam Patel → No), scoring each answer live and
ending with the labelled demo verdict. The demo runs on the real LLM
interviewer by default — no key needed: the site's own demo router serves
gemini-3.5-flash-lite on a shared, limited quota, so the interviewer asks
adaptive follow-up questions grounded in each answer and scores every
answer against the rubric with evidence quoted from the answer, while a
live activity feed shows the agent working — tool calls, rubric dimensions
being checked, scores as they land. A visitor with their own key gets
unlimited use on their provider instead; only when the demo router is
unavailable does the demo fall back to the labelled heuristic scorer, so
it always runs. The recruiter dashboard shows every
scored screen with an overall-score ring and per-dimension gauges, filters by
verdict, compares candidates side by side, and downloads a candidate's
summary as a Markdown report. The agent network itself is visible on the
page: an interactive graph drawn from the real manifest and network files,
plus a step-by-step trace that shows an outside agent discovering ScreenRoom
from its public manifest, listing roles, and checking screen status with the
real calls on screen — and the trace's last step is a genuine cross-site
call: it drives the real agent network, the visitor approves it on a consent
card, and the Tidewhistle Workspace network answers with its real free desks
and prices.

And because it is an open agentic website, the screen is not locked inside
this page. Any other agent on the web can discover ScreenRoom from its public
`agent-manifest.json`, run its network, and ask about open roles, screen
status and free slots. ScreenRoom does the same in reverse: when a candidate
flies in for an onsite, it asks the Tidewhistle Workspace network — a
coworking space next door — what desks and interview rooms it has for the
interview day, after the visitor approves it on a consent card, with dates
only and no personal details in the request.

### How it conforms to the spec

- Public `agent-manifest.json` listing the `screenroom` network, its front
  agent, router metadata (site demo router default, publisher-funded, +
  BYOK via Otari) and a closed peer policy.
- Resolved, data-only `screenroom.network.json` (Neuro SAN HOCON source in
  `screenroom.hocon`): five agents — coordinator, role guide, screener,
  scorer, scheduler — with JSON-Schema inputs and plain delegation.
- Browser runtime (the spec repo's `skills/agentify-website/runtime/`, copied
  unchanged) that runs the network in the visitor's browser; the visitor's key
  stays in their browser and is sent only to the provider they pick.
- Chat UI + model settings (BYOK) on the page; site actions registered with
  name, purpose, JSON Schema and effect labels (`book_screen` is irreversible
  and always confirmed in a dialog first).
- `links.json`, `bridge/` (action bridge + shared public reads) and
  `.well-known/nsdeploy/` discovery files, all served with CORS over HTTPS.
- The network interacts with its own site (roles, screens, scores, bookings)
  and with another agentic site (the coworking-space peer), and is callable by
  other agentic sites — verified both ways with `check_partner.mjs`.

### Tech

Static HTML/CSS/JS, plus two Cloudflare Pages Functions for the site demo
router (`functions/api/llm.js` for Gemini generateContent, `functions/api/llm/chat/completions.js`
for the OpenAI-shaped endpoint the runtime engine uses). Neuro SAN HOCON
network built with the spec repo's `build_network.mjs`. LLM: the site demo
router by default (gemini-3.5-flash-lite on the site's demo key, shared
limited quota: 1 request per 2 s per IP, 200 per day), with BYOK for
Gemini/Otari/OpenRouter — Gemini BYOK must use model
`gemini-3.5-flash-lite` (the panel preset `models/gemini-3.8-flash` returns
HTTP 503; `gemini-2.5-flash-lite` 404s). Scoring math calibrated offline:
three fictional test personas land Strong yes / Yes / No exactly as expected
(`screenroom/EVALS.md`). The LLM interviewer reuses each answer's
per-question score for the final verdict instead of silently re-scoring
(same evidence, same scale); Jordan Lee's answers were rewritten so a fair
LLM rubric read lands Yes, matching the persona design — including a second
round on Q3 (evals), which now names its golden set, metrics, regression
set, and ship criteria. When the interviewer asks a follow-up and the
candidate answers it, that answer counts toward the question's score (an
empty, evasive, or off-topic follow-up answer adds nothing). Node tests run against the real runtime with a
scripted model (`node --test tests/*.mjs` in `screenroom/`; count in
`screenroom/EVALS.md`); `check_partner.mjs` verifies the peer leg both ways
against the live URLs.

### What I would do next

Add a second role family with its own question set, let hiring managers edit
the rubric from the page, and publish the screen-summary schema so other
hiring tools can consume it. The peer leg generalizes: any site that publishes
a network (travel, scheduling, background checks) can be asked the same way.

## Built with

- Open Agentic Web MVP spec (Profile 0.3) + Neuro SAN
- Cognizant `agentify-website` skill runtime (nsDeploy)
- Otari (BYOK router) — account `chenhuiyu1997@gmail.com`. Problem faced
  using Otari: the $10 challenge voucher code `cognizant-mozilla-2026` was
  already fully redeemed by the first 100 registrants, so the account
  received only the $2 welcome credit; and an API key is shown only once at
  creation, so the first key's full value is now unrecoverable and a
  replacement key had to be created. Otari could show a clearer "voucher
  exhausted" message at signup and let owners re-view (or safely rotate) a
  key they failed to save.
- Cloudflare Pages (hosting)

## Links

- Public site: https://screenroom-5br.pages.dev/
- Code (public repo): https://github.com/chenhuiyu/screenroom
- Peer site (coworking space): https://tidewhistle-guesthouse.pages.dev/
- Demo video: [TODO — Yvette: public YouTube URL]

## Checklist before submitting

- [x] Both sites live on https, CORS headers on agent files, manifest +
      network JSON fetchable cross-origin
- [x] Partner URLs are the https ones (not localhost) — rebuilt after the swap
- [ ] Video public on YouTube, < 2:00, Yvette explaining in the browser
- [ ] ≥ 1 screenshot uploaded
- [x] Repo public, MIT licence, no keys or personal data in it
- [x] Otari email + problem sentence added above (Otari is the BYOK router)
- [ ] Submit by Jan 10, 2027 SGT
