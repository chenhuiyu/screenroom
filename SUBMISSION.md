# ScreenRoom — DevPost submission draft (Open Agentic Web Challenge)

Fill in the bracketed URLs after hosting + recording, then paste into
https://cognizant-agenticweb.devpost.com/ (submit by **Jan 10, 2027 SGT** —
one day before the Jan 12 00:00 SGT deadline).

**TODO — needs Yvette (none of these are done yet):** public site URL,
YouTube video URL, 4 screenshots, public repo URL, guesthouse URL. Each is
marked `[TODO — Yvette: …]` below with the exact item needed.

## Title

**ScreenRoom — first-round screens, run by an agent**

## Tagline

A hiring site where an in-browser agent network runs structured first-round
screens, scores them against a rubric, and books slots — and any other agent
on the web can call it.

## Public site URL

[TODO — Yvette: Cloudflare Pages URL for the hosted ScreenRoom site, e.g. https://screenroom.pages.dev]

## Video (< 2 min, public YouTube)

[TODO — Yvette: public YouTube URL of the <2-min demo video you record — see DEMO_SCRIPT.md for the script]

## Screenshots

Take these in the browser on the hosted site, after the live check. No key
or personal data visible in any shot. Save them under `docs/screenshots/`
(that folder does not exist yet — create it when taking them) and upload
them to DevPost.

- [TODO — Yvette: screenshot 1] `docs/screenshots/01-hero-roles.png` — home page + open roles
- [TODO — Yvette: screenshot 2] `docs/screenshots/02-chat-screen.png` — chat mid-screen, tracker reading "Answered 2 of 5 questions."
- [TODO — Yvette: screenshot 3] `docs/screenshots/03-summary.png` — scored summary card in the dashboard
- [TODO — Yvette: screenshot 4] `docs/screenshots/04-consent-card.png` — peer consent card before the guesthouse call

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

And because it is an open agentic website, the screen is not locked inside
this page. Any other agent on the web can discover ScreenRoom from its public
`agent-manifest.json`, run its network, and ask about open roles, screen
status and free slots. ScreenRoom does the same in reverse: when a candidate
flies in for an onsite, it asks the Tidewhistle Guesthouse network what rooms
it offers — after the visitor approves it on a consent card, with dates only
and no personal details in the request.

### How it conforms to the spec

- Public `agent-manifest.json` listing the `screenroom` network, its front
  agent, router metadata (Otari default + BYOK) and a closed peer policy.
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
  and with another agentic site (the guesthouse peer), and is callable by
  other agentic sites — verified both ways with `check_partner.mjs`.

### Tech

Static HTML/CSS/JS, no backend. Neuro SAN HOCON network built with the spec
repo's `build_network.mjs`. LLM: Otari default (`alibaba/qwen3.8-flash`) with
BYOK for Gemini/OpenRouter — Gemini BYOK must use model
`gemini-3.5-flash-lite` (the panel preset `models/gemini-3.8-flash` returns
HTTP 503; `gemini-2.5-flash-lite` 404s). Scoring math calibrated offline:
three fictional test personas land Strong yes / Yes / No exactly as expected
(`screenroom/EVALS.md`). 34 Node tests (18 agentified + 6 scoring + 4
demo-scoring + 6 LLM routers) run against the real runtime with a scripted
model; `node --test tests/*.mjs` reports 39/39, the extra 5 being the
stub-helper files counted once each as a file-level pass.

### What I would do next

Add a second role family with its own question set, let hiring managers edit
the rubric from the page, and publish the screen-summary schema so other
hiring tools can consume it. The peer leg generalizes: any site that publishes
a network (travel, scheduling, background checks) can be asked the same way.

## Built with

- Open Agentic Web MVP spec (Profile 0.3) + Neuro SAN
- Cognizant `agentify-website` skill runtime (nsDeploy)
- Otari (default router) — account `chenhuiyu1997@gmail.com`. Problem faced
  using Otari: the $10 challenge voucher code `cognizant-mozilla-2026` was
  already fully redeemed by the first 100 registrants, so the account
  received only the $2 welcome credit; and an API key is shown only once at
  creation, so the first key's full value is now unrecoverable and a
  replacement key had to be created. Otari could show a clearer "voucher
  exhausted" message at signup and let owners re-view (or safely rotate) a
  key they failed to save.
- Cloudflare Pages (hosting)

## Links

- Public site: [TODO — Yvette: hosted ScreenRoom URL]
- Code (public repo): [TODO — Yvette: public GitHub repo URL]
- Peer site (guesthouse): [TODO — Yvette: hosted Tidewhistle URL]
- Demo video: [TODO — Yvette: public YouTube URL]

## Checklist before submitting

- [ ] Both sites live on https, CORS headers on agent files, manifest +
      network JSON fetchable cross-origin
- [ ] Partner URLs are the https ones (not localhost) — rebuilt after the swap
- [ ] Video public on YouTube, < 2:00, Yvette explaining in the browser
- [ ] ≥ 1 screenshot uploaded
- [ ] Repo public, MIT licence, no keys or personal data in it
- [x] Otari email + problem sentence added above (Otari is the default router)
- [ ] Submit by Jan 10, 2027 SGT
