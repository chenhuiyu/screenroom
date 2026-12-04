# ScreenRoom — demo video script (< 2 minutes)

For the DevPost submission. Yvette explains on camera, in the browser.
Record **after both sites are hosted** (ScreenRoom + Tidewhistle guesthouse),
so every URL on screen is the public one. Keep it under 2:00 — aim for 1:50.

## Screen-only draft video (before the on-camera take)

A draft can be cut from the hosted sites with screen recording only — no
facecam, no voiceover needed — to check timing, framing and that every step
works on the public URLs. It does **not** count as the submission video:
the rules require the entrant explaining it on camera.

What it needs:

- Both sites live on https (see `DEPLOY.md` §1–2); the peer call must run
  against the live guesthouse URL, not localhost.
- A key in the browser before recording (Gemini `gemini-3.5-flash-lite`, or
  Connect with Otari) — the settings panel must be closed on camera, and the
  key must never be visible in any frame.
- Screen recorder at 100% zoom, bookmarks bar hidden, notifications off.
  Record the same shots as the script below, in order, with 2-second pauses
  between steps so the cut has room to breathe.
- If the live LLM scorer is slow on camera, the tracker has a fallback:
  **"Score this screen — demo scorer (heuristic)"**. Use it only if the LLM
  scorer fails, and say so on camera — it is a heuristic demo scorer, not
  an LLM judgement and not a hiring decision. Do not present its output as
  the LLM's score.

## Before recording

- [ ] Both sites live on https with CORS (see `screenroom/README.md` → Static hosting).
- [ ] Open the ScreenRoom site in a clean browser window. Reset demo data
      (in **Results for the hiring team**, click **Reset demo data**) so the
      dashboard starts empty.
- [ ] Add your own LLM key in **⚙ AI model settings** (Gemini, OpenRouter,
      or **Connect with Otari**). The key stays in your browser; nothing
      about it is shown on screen. **Gemini: set the Model field to
      `gemini-3.5-flash-lite`** — the preset `models/gemini-3.8-flash`
      returns 503 (see `screenroom/LLM_SETUP.md`).
- [ ] Optional visual aid: have the Tidewhistle guesthouse site open in a
      second tab to show it is a separate site. The peer call itself runs
      inside the ScreenRoom tab — no second tab is needed for it.
- [ ] Close extra tabs. Zoom the browser to 100%. Hide bookmarks bar.
- [ ] Candidate name for the live screen: **Alex Chen** (mock). Role:
      Applied AI Engineer. Keep answers short — one or two sentences each —
      so the screen fits the clock.

## Script

### 0:00–0:15 — What it is

(On the ScreenRoom home page, scroll slowly from hero to roles.)

> "ScreenRoom is a first-round interview site where the interviewer is an
> agent network that runs entirely in your browser. Meridian Labs is fictional
> — this is a demo. A hiring team posts a role, a candidate takes a
> five-question structured screen, and the hiring manager gets a scored
> summary instead of burning recruiter hours on screens that go nowhere."

### 0:15–0:40 — Ask about the role, start a screen

(Click into the chat. Type: "What does the Applied AI Engineer role involve,
and what does the screen check?" Wait for the answer. Then type:
"Start my screen for the Applied AI Engineer role. I'm Alex Chen.")

> "The assistant answers from the site's own data — the JD, the rubric, the
> process. Now I start a screen as a candidate. The screener asks one
> question at a time, with at most one follow-up each."

### 0:40–1:10 — Answer two questions, see the tracker

(Answer Q1 in one or two sentences, e.g. a RAG project with a latency-vs-recall
trade-off. Answer Q2 briefly. Point at the **Your screen** tracker on the page:
it reads "Answered 2 of 5 questions." with a progress bar.)

> "Every answer is recorded exactly as I said it — the agent never paraphrases.
> The page tracks progress live. In a real screen there are five questions and
> an eight-minute budget; I'll skip ahead to the scored result."

(Cut — or, before recording, complete a full screen once so a scored summary
already exists. Do NOT fake it: run the real five-question flow once, then
reset nothing.)

### 1:10–1:30 — The scored summary

(Scroll to "Results for the hiring team". Show the summary card: Strong yes /
Yes / No, overall score, per-dimension scores, strengths, risks.)

> "When the fifth answer is in, the scorer grades four rubric dimensions and
> saves this summary: recommendation, scores with reasons, and the next-step
> questions for the human interviewer. The scoring math is calibrated — three
> test personas land Strong yes, Yes and No exactly as expected."

### 1:30–1:50 — The peer call + why it matters

(Back in the chat. Type: "A candidate is flying in for an onsite — where can
they stay nearby?" The consent card appears — point at it, click Allow. The
assistant asks the Tidewhistle Guesthouse network and reports rooms + prices
with a link.)

> "And this is the open agentic web part. ScreenRoom just asked another
> agent's site — the guesthouse — what it offers. I approved it on this card
> first, and the request carried dates only, no personal details. Any agent on
> the web can discover ScreenRoom the same way, from its public manifest.
> Fifty recruiter hours saved per hundred engineers screened — that is the
> problem it solves."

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
  ("the guesthouse didn't answer — the consent card is the point") and move on.
  Do not re-record just for that unless time allows.
- If anything needs a second take, re-record only the segment and cut it in —
  the rules ask for you explaining it, not one continuous take.
