# ScreenRoom — demo video script (< 2 minutes)

For the DevPost submission. Yvette explains on camera, in the browser.
Both sites are already hosted (ScreenRoom + Tidewhistle Workspace), so every
URL on screen is the public one. Keep it under 2:00 — aim for 1:50.

## Screen-only draft video (before the on-camera take)

A draft can be cut from the hosted sites with screen recording only — no
facecam, no voiceover needed — to check timing, framing and that every step
works on the public URLs. It does **not** count as the submission video:
the rules require the entrant explaining it on camera.

What it needs:

- Both sites live on https (see `DEPLOY.md` §1–2); the peer call must run
  against the live workspace URL, not localhost.
- A key in the browser before recording (Gemini `gemini-3.5-flash-lite`, or
  Connect with Otari) — the settings panel must be closed on camera, and the
  key must never be visible in any frame.
- Screen recorder at 100% zoom, bookmarks bar hidden, notifications off.
  Record the same shots as the script below, in order, with 2-second pauses
  between steps so the cut has room to breathe.
- The one-click demo needs no key at all — it runs on the page's labelled
  demo scorer. If the live LLM scorer is slow on camera, use the demo instead
  and say so: it is a labelled demo score, not an LLM judgement and not a
  hiring decision. Do not present its output as the LLM's score.

## Before recording

- [ ] Both sites live on https with CORS (see `screenroom/README.md` → Static hosting).
- [ ] Open the ScreenRoom site in a clean browser window. Reset demo data
      (in **Results for the hiring team**, click **Reset demo data**) so the
      dashboard starts empty.
- [ ] Add your own LLM key in **⚙ AI model settings** (Gemini, OpenRouter,
      or **Connect with Otari**). The key stays in your browser; nothing
      about it is shown on screen. **Gemini: set the Model field to
      `gemini-3.5-flash-lite`** — the preset `models/gemini-3.8-flash`
      returns 503 (see `screenroom/LLM_SETUP.md`). **With a key, the
      one-click demo runs the real LLM interviewer** (adaptive follow-ups +
      LLM rubric scores + live activity feed) — record that version, not
      the no-key heuristic one; without a key the demo falls back to the
      labelled heuristic scorer.
- [ ] Optional visual aid: have the Tidewhistle Workspace site open in a
      second tab to show it is a separate site. The peer call itself runs
      inside the ScreenRoom tab — no second tab is needed for it.
- [ ] Close extra tabs. Zoom the browser to 100%. Hide bookmarks bar.
- [ ] The one-click demo uses fictional candidates (Maya Rao / Jordan Lee /
      Sam Patel). For the live chat screen, the candidate name is **Alex Chen**
      (mock), role: Applied AI Engineer. Keep answers short — one or two
      sentences each — so the screen fits the clock.

## Script

### 0:00–0:12 — What it is

(On the ScreenRoom home page, scroll slowly from hero to roles.)

> "ScreenRoom is a first-round interview site where the interviewer is an
> agent network that runs entirely in your browser. Meridian Labs is fictional
> — this is a demo. A hiring team posts a role, a candidate takes a
> five-question structured screen, and the hiring manager gets a scored
> summary instead of burning recruiter hours on screens that go nowhere."

### 0:12–0:38 — One-click demo: a full screen in 60 seconds

(Scroll to "Watch a screen in 60 seconds". Click "Run this demo" on Maya Rao.
Let the transcript type out — show two answers landing with their draft
scores, then cut to the finished verdict: Strong yes, 4.8.)

> "No key, no typing: pick a candidate and the whole screen plays itself —
> five questions, a draft score after each answer, and the rubric verdict at
> the end. Maya is a Strong yes. Jordan lands a Yes, Sam a No — the rubric
> actually separates them, and every demo verdict is labelled as a demo score,
> not a hiring decision. With a key set, this same demo runs on the real LLM
> interviewer instead: it asks a follow-up when an answer is too thin, and
> scores every answer against the rubric quoting the candidate's own words —
> watch the activity feed on the side and you can see it working. When the
> candidate answers a follow-up, that answer counts toward the question's
> score too."

### 0:38–0:58 — The recruiter dashboard

(Scroll to "Results for the hiring team". Point at the overall ring and the
per-dimension gauge bars on Maya's card. Tick Maya and Sam, show the
side-by-side comparison table. Click the verdict filter to "No".)

> "The hiring team sees every scored screen here — the overall score as a
> ring, each rubric dimension as a gauge, and a side-by-side comparison when
> two candidates are ticked. Filter by verdict, or download a candidate's
> summary as a report."

### 0:58–1:22 — The agent network, live

(Scroll to "The agent network, live". Click the coordinator node, then the
peer node. Press "Play the trace" and let the five steps appear.)

> "Five agents run this site, and the graph is drawn from the real manifest
> and network files — not a screenshot. Press play and you watch an outside
> agent discover ScreenRoom from its public manifest, list the open roles,
> and check a screen's status, step by step, with the real calls on screen.
> The last step is a live cross-site call: it asks the Tidewhistle Workspace
> network what desks are free — watch for the consent card in the chat, I
> allow it, and the workspace's real answer comes back into the trace."

### 1:22–1:50 — The peer call + why it matters

(Back in the chat. Type: "A candidate is flying in for an onsite — where can
they work on the interview day?" The consent card appears — point at it,
click Allow. The assistant asks the Tidewhistle Workspace network and reports
desks and interview rooms with a link.)

> "And this is the open agentic web part. ScreenRoom just asked another
> agent's site — the coworking space next door — what desks it has for the
> interview day. I approved it on this card first, and the request carried
> dates only, no personal details. Any agent on the web can discover
> ScreenRoom the same way, from its public manifest. Fifty recruiter hours
> saved per hundred engineers screened — that is the problem it solves."

(End on the manifest: open `agent-manifest.json` in a tab for one second,
or just end on the summary card. Stop the recording.)

## After recording

- [ ] Watch it back once: under 2:00, voice audible, no key or personal data
      visible on screen at any point (check the settings panel is closed).
- [ ] Upload to YouTube as **Public** (unlisted does not count for the rules —
      the video must be public). Title: "ScreenRoom — first-round screens run
      by an agent (Open Agentic Web Challenge)".
- [ ] Paste the YouTube URL into `SUBMISSION.md` and the DevPost form.

## If the live screen goes wrong on camera

- If the model gives a weak answer, keep going: the demo is the flow, not a
  perfect score. A "Yes" is as good as a "Strong yes" on camera.
- If the peer call is declined or errors, say so plainly on camera
  ("the workspace didn't answer — the consent card is the point") and move on.
  Do not re-record just for that unless time allows.
- If anything needs a second take, re-record only the segment and cut it in —
  the rules ask for you explaining it, not one continuous take.
