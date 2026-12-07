// Demo mode for ScreenRoom — one-click, no key needed.
//
// Renders into #demo-mode when that element exists on the page (it is added
// separately; when it is absent this module only exports its pure helpers and
// does nothing). A visitor picks one of the three fictional calibration
// personas from evals/personas.json and watches that persona's screen run
// through the real App: startScreen, five submitAnswer calls, then scoring.
// No key is needed: without one the demo scores through the real LLM
// interviewer on the site demo router (same-origin /api/llm, shared limited
// quota); the heuristic + human-calibration path remains only when the
// router is unavailable. No localStorage access here — App owns persistence.
//
// Scoring note (read before changing this): the final summary is scored from
// the persona's HUMAN draft scores (score_draft in evals/personas.json),
// through buildSummaryFromAnswers + App.saveScreenSummary — the same path
// evals/run-evals.mjs validates. That is deliberate, not an oversight: the
// page's heuristic demo scorer (scoreScreenWithDemoScorer) does NOT reproduce
// these personas' calibrated verdicts. Verified against the real scorer:
// Maya Rao scores 3.7 / "Yes" and Jordan Lee 2.8 / "No" heuristically,
// against expected "Strong yes" and "Yes". The heuristic is still used live:
// every onStep draftScore is heuristicDraftScore(answer, questionId), so the
// per-question drafts the visitor sees during the run are the heuristic
// ones, and the UI says so next to the final verdict. If the demo is ever
// re-pointed at scoreScreenWithDemoScorer, the expected verdicts in the
// tests must change to Maya "Yes" and Jordan "No".
import { RUBRIC, allQuestions } from "./data.js";
import { buildSummaryFromAnswers, heuristicDraftScore } from "./scoring.js";
import { createActivityFeed, renderActivityFeed } from "./activity.js";
import { buildInterviewerFromTab } from "./llm-interviewer.js";
import { App } from "./script.js";

/** The role every demo screen runs for. */
export const DEMO_ROLE_ID = "applied-ai-engineer";

/** The three calibration persona ids, in evals/personas.json order. */
export const PERSONA_IDS = ["persona-strong", "persona-average", "persona-weak"];

/** How long the typing effect takes to reveal one answer (ms). */
export const TYPE_MS = 1200;

/**
 * Load the calibration personas.
 *
 * :param load: Optional loader for tests: a function returning the parsed
 *   personas.json (either the whole file object or just its personas array).
 *   When omitted, the browser fetches ./evals/personas.json and Node reads
 *   it from the filesystem next to this module.
 * :return: The personas array.
 */
export async function loadPersonas(load) {
  let data;
  if (typeof load === "function") {
    data = await load();
  } else if (typeof window !== "undefined" && typeof fetch === "function") {
    const res = await fetch("./evals/personas.json");
    if (!res.ok) throw new Error(`Could not load the demo personas (HTTP ${res.status}).`);
    data = await res.json();
  } else {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    data = JSON.parse(readFileSync(fileURLToPath(new URL("./evals/personas.json", import.meta.url)), "utf8"));
  }
  const personas = Array.isArray(data) ? data : data.personas;
  if (!Array.isArray(personas) || personas.length === 0) {
    throw new Error("evals/personas.json has no personas array.");
  }
  return personas;
}

/**
 * The ordered plan for one persona: five {questionId, answer, scoreDraft}
 * pairs, in allQuestions() order, matched by question id (not by position in
 * the persona file). Answers are the persona's transcripts verbatim.
 * followUpAnswer is the persona's scripted answer to an adaptive follow-up
 * on that question, when the persona file carries one (field
 * "follow_up_answer"); a persona without one simply has none, and no
 * follow-up answer is ever invented for it.
 */
export function demoPlan(persona) {
  const byId = new Map((persona.answers || []).map((a) => [a.question_id, a]));
  return allQuestions().map((q) => {
    const found = byId.get(q.id);
    if (!found) throw new Error(`Persona ${persona.id} has no answer for ${q.id}.`);
    return {
      questionId: q.id,
      answer: found.transcript,
      scoreDraft: found.score_draft,
      followUpAnswer: typeof found.follow_up_answer === "string" && found.follow_up_answer.trim() ? found.follow_up_answer.trim() : null,
    };
  });
}

/**
 * Score a finished demo screen from the persona's human draft scores.
 * Same aggregation as evals/run-evals.mjs: buildSummaryFromAnswers feeds the
 * drafts, dimension means are rounded to whole numbers, and the summary is
 * saved through App.saveScreenSummary (the path the LLM scorer uses), so the
 * stored summary is exactly what the page dashboard shows for any screen.
 */
function scoreWithPersonaDrafts(app, screen, plan) {
  const drafts = screen.answers.map((a) => {
    const step = plan.find((p) => p.questionId === a.questionId);
    return { ...a, score_draft: step.scoreDraft };
  });
  const built = buildSummaryFromAnswers(drafts, {
    candidateName: screen.candidateName,
    roleId: screen.roleId,
    roleTitle: screen.roleTitle,
    screenId: screen.id,
  });
  const scores = {};
  const justifications = {};
  for (const dim of RUBRIC.dimensions) {
    scores[dim.id] = Math.round(built.dimensionScores[dim.id].score);
    justifications[dim.id] =
      `Demo calibration: this persona's human draft scores in ${dim.name} averaged ` +
      `${built.dimensionScores[dim.id].score}/5 (score_draft in evals/personas.json).`;
  }
  return app.saveScreenSummary({
    screenId: screen.id,
    scores,
    justifications,
    scoredBy: "demo-calibration",
    scoredByNote:
      "Demo score from this persona's human calibration drafts (score_draft in evals/personas.json) — not an LLM judgement and not a hiring decision.",
  });
}

/**
 * Run one persona's screen through a real App instance.
 *
 * :param app: An App instance (App.page in the browser).
 * :param persona: One persona object from loadPersonas().
 * :param hooks: Optional callbacks:
 *   - onStep({step, question, answer, draftScore, done}): awaited after
 *     each answer is submitted. step is 1..5; question is the allQuestions()
 *     entry; draftScore is the heuristic draft score for that answer;
 *     done is true only after the fifth answer. When hooks.llm is set, the
 *     step also carries llmScore (the LLM's per-dimension scores, evidence
 *     and justifications for that answer), followUp (the interviewer's one
 *     follow-up question, or null) and llmError when the LLM call failed.
 *   - onDone(summary): called once with the saved summary.
 *   - onActivity(kind, label, detail): called for each visible step of the
 *     run (question, answer, LLM call, score, follow-up decision).
 *   - isStopped(): polled before each answer; when it returns true the run
 *     stops without scoring and returns {ok: false, reason, stopped: true}.
 *   - llm: an interviewer from llm-interviewer.js, or null. When set, each
 *     answer is scored by the LLM and the interviewer may ask one follow-up
 *     (decided before scoring, so a follow-up answer the candidate actually
 *     gave counts toward that question's score — see scoreAnswer; a persona
 *     with no follow-up answer for the question is scored on its original
 *     answer alone and none is ever fabricated); the final verdict aggregates the
 *     per-question LLM scores collected during the run (scoreScreen reuses
 *     them, so it cannot contradict the scores shown per question — a
 *     fresh re-score once dropped Maya Rao's Q3 from 5/5 to 3/5 on the
 *     live run). When null, the heuristic + human-calibration path
 *     below runs exactly as before.
 * :return: The saved summary on success; {ok: false, reason} (and
 *   stopped: true when stopped) when the run is refused or fails. Refuses
 *   without touching state when a screen is already in progress.
 */
export async function runDemoScreen(app, persona, hooks = {}) {
  const llm = hooks.llm || null;
  const onActivity = typeof hooks.onActivity === "function" ? hooks.onActivity : () => {};
  const plan = demoPlan(persona);
  if (app.currentScreen() !== null) {
    return { ok: false, reason: "A screen is already in progress. Finish or discard it before starting a demo." };
  }
  const questions = allQuestions();
  const started = app.startScreen({ candidateName: persona.name, roleId: DEMO_ROLE_ID });
  if (!started.ok) return { ok: false, reason: started.reason };
  const screenId = started.screen.id;
  // Per-question LLM scores, keyed by question id, for the final verdict:
  // scoreScreen reuses these instead of re-scoring, so the final summary
  // cannot contradict the scores shown per question. An answer whose
  // per-question scoring failed has no entry and is scored fresh there.
  const perAnswerScores = {};
  for (let i = 0; i < plan.length; i++) {
    if (typeof hooks.isStopped === "function" && hooks.isStopped()) {
      return { ok: false, reason: "Demo stopped.", stopped: true };
    }
    onActivity("question", `Q${i + 1}: ${questions[i].text}`, "");
    const submitted = app.submitAnswer({ answer: plan[i].answer, expectedVersion: app.version });
    if (!submitted.ok) return { ok: false, reason: submitted.reason };
    onActivity("answer", `Q${i + 1} answer recorded`, `${plan[i].answer.split(/\s+/).length} words`);
    const step = {
      step: i + 1,
      question: questions[i],
      answer: plan[i].answer,
      draftScore: heuristicDraftScore(plan[i].answer, plan[i].questionId),
      done: i === plan.length - 1,
    };
    if (llm) {
      // The follow-up is decided FIRST, so a follow-up answer the candidate
      // actually gave can count toward this question's score: scoreAnswer
      // scores the original answer plus the follow-up answer together, and
      // ignores a follow-up answer that is empty, evasive, or off-topic. A
      // persona with no follow-up answer for this question is scored on its
      // original answer alone — nothing is invented for it. askFollowUp
      // never throws: on LLM error it reports "follow-up skipped (LLM
      // error)" and scoring proceeds exactly as before.
      const followUp = await llm.askFollowUp({
        question: questions[i],
        answer: plan[i].answer,
        rubricDims: questions[i].rubric,
      });
      step.followUp = followUp.needed ? followUp.followUp : null;
      step.followUpReason = followUp.reason;
      onActivity(
        "note",
        `Q${i + 1} follow-up: ${followUp.needed ? "asked" : "not needed"}`,
        followUp.reason || "",
      );
      const followUpForScoring =
        followUp.needed && step.followUp && plan[i].followUpAnswer
          ? { question: step.followUp, answer: plan[i].followUpAnswer }
          : null;
      if (followUpForScoring) {
        step.followUpAnswer = plan[i].followUpAnswer;
        onActivity("note", `Q${i + 1} follow-up answered`, "scoring the answer plus the follow-up answer");
      }
      onActivity("llm-call", `Scoring Q${i + 1} with ${llm.setup.model}…`, "");
      try {
        step.llmScore = await llm.scoreAnswer({
          question: questions[i],
          answer: plan[i].answer,
          followUp: followUpForScoring,
        });
        perAnswerScores[questions[i].id] = step.llmScore;
        onActivity("llm-call", `Scored Q${i + 1}`, "LLM call done");
        for (const dim of RUBRIC.dimensions) {
          if (step.llmScore.scores[dim.id] === undefined) continue;
          onActivity(
            "score",
            `Q${i + 1} · ${dim.name}: ${step.llmScore.scores[dim.id]}/5`,
            step.llmScore.evidence[dim.id] || "",
          );
        }
      } catch (err) {
        step.llmError = err.message;
        onActivity("error", `Q${i + 1} LLM scoring failed — heuristic draft shown`, err.message);
      }
    }
    if (typeof hooks.onStep === "function") await hooks.onStep(step);
  }
  if (typeof hooks.isStopped === "function" && hooks.isStopped()) {
    return { ok: false, reason: "Demo stopped.", stopped: true };
  }
  const screen = app.currentScreen();
  if (screen === null || screen.id !== screenId) {
    return { ok: false, reason: "The demo screen is no longer in progress." };
  }
  let saved;
  if (llm) {
    // Real LLM verdict: scoreScreen aggregates the per-question LLM scores
    // collected during the run (reused, not re-scored — see perAnswerScores
    // above); an answer whose per-question scoring failed is scored fresh
    // there, falling back to the heuristic only if that call fails too.
    const summary = await llm.scoreScreen({ app, screen, onActivity, perAnswerScores });
    if (summary && summary.ok === false) return summary;
    saved = { ok: true, summary };
  } else {
    saved = scoreWithPersonaDrafts(app, screen, plan);
  }
  if (!saved.ok) return { ok: false, reason: saved.reason };
  if (typeof hooks.onDone === "function") await hooks.onDone(saved.summary);
  return saved.summary;
}

// ---- browser UI ------------------------------------------------------------
// Self-boots only when #demo-mode exists. Everything is rendered with DOM
// APIs and textContent; persona text never goes through innerHTML.

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function makeButton(label, className) {
  const button = el("button", label, className);
  button.type = "button";
  button.style.minHeight = "44px";
  return button;
}

/** Reveal text into a node over ~TYPE_MS, in chunks; resolves early when stopped. */
function typeInto(node, text, isStopped, ms = TYPE_MS) {
  return new Promise((resolve) => {
    if (ms <= 0) {
      node.textContent = text;
      resolve();
      return;
    }
    const chunk = Math.max(1, Math.ceil(text.length / 20));
    let shown = 0;
    const tick = () => {
      if (isStopped()) {
        node.textContent = text;
        resolve();
        return;
      }
      shown = Math.min(text.length, shown + chunk);
      node.textContent = text.slice(0, shown);
      if (shown >= text.length) resolve();
      else setTimeout(tick, ms / 20);
    };
    setTimeout(tick, ms / 20);
  });
}

export function bootDemoMode(mount, app) {
  let personas = [];
  let running = false;
  let stopped = false;
  const runButtons = [];
  // The real LLM interviewer, when this tab has a BYOK key. Built once at
  // boot from the tab setup + agent-manifest.json; null means no key, and the
  // demo runs the heuristic + human-calibration path exactly as before.
  let llm = null;
  const feed = createActivityFeed();

  const heading = el("h2", "Try a one-click demo");
  const intro = el(
    "p",
    "Pick a fictional candidate and watch a full five-question screen run, " +
      "with a draft score after each answer. No key needed; nothing here is a real hiring decision.",
    "muted",
  );
  const llmStatus = el("p", "Checking for an LLM key…", "muted");
  const cards = el("div", undefined, "role-actions");
  const progress = el("p", "", "muted");
  const bar = el("div", undefined, "progress-bar");
  const fill = el("div", undefined, "progress-fill");
  bar.append(fill);
  const transcript = el("div", undefined, "demo-transcript");
  transcript.setAttribute("aria-live", "polite");
  const activityBox = el("div", undefined, "demo-activity");
  const stopButton = makeButton("Stop demo", "btn-ghost");
  stopButton.hidden = true;
  const result = el("div", undefined, "demo-result");
  const status = el("p", "", "muted");

  mount.append(heading, intro, llmStatus, cards, progress, bar, transcript, activityBox, stopButton, result, status);
  renderActivityFeed(activityBox, feed);

  // Resolve the LLM setup without blocking the persona cards: when a key is
  // present, later demo runs score through the real interviewer on the
  // visitor's key; without one they run through the site demo router
  // (same-origin /api/llm, shared limited quota) — still the real LLM
  // interviewer, not the heuristic path.
  buildInterviewerFromTab()
    .then((built) => {
      llm = built;
      if (built) {
        llmStatus.textContent =
          `LLM interviewer active: ${built.setup.channelLabel} · ${built.setup.model}. ` +
          `Each answer is scored against the rubric, and the interviewer may ask one follow-up per question.` +
          (built.setup.channel === "site" ? ` Add your own key for unlimited use.` : "");
        feed.log("note", "LLM interviewer ready", `${built.setup.channelLabel} · ${built.setup.model}`);
      } else {
        llmStatus.textContent =
          "No LLM key configured and the site demo router is unavailable — this demo runs on the heuristic draft scorer and human calibration. " +
          "Add a key in ⚙ AI model settings to watch the real LLM interviewer work.";
        feed.log("note", "No LLM key", "Demo runs on the heuristic scorer and human calibration.");
      }
    })
    .catch(() => {
      llm = null;
      llmStatus.textContent =
        "No LLM key configured and the site demo router is unavailable — this demo runs on the heuristic draft scorer and human calibration.";
    });

  function setRunning(next) {
    running = next;
    for (const button of runButtons) button.disabled = next;
    stopButton.hidden = !next;
    if (!next) progress.textContent = "";
  }

  function resetView() {
    transcript.replaceChildren();
    result.replaceChildren();
    status.textContent = "";
    fill.style.width = "0%";
    progress.textContent = "";
  }

  stopButton.addEventListener("click", () => {
    stopped = true;
    app.abandonScreen();
    setRunning(false);
    status.textContent = "Demo stopped. The in-progress screen was discarded.";
  });

  async function runPersona(persona, button) {
    if (running) return;
    stopped = false;
    resetView();
    setRunning(true);
    const summary = await runDemoScreen(app, persona, {
      isStopped: () => stopped,
      llm,
      onActivity: (kind, label, detail) => feed.log(kind, label, detail),
      onStep: async ({ step, question, answer, draftScore, done, llmScore, llmError, followUp, followUpAnswer }) => {
        progress.textContent = `Question ${step} of 5`;
        fill.style.width = `${(step / 5) * 100}%`;
        const block = el("div", undefined, "demo-answer");
        block.append(el("p", `Q${step}: ${question.text}`));
        const answerNode = el("p", "");
        block.append(answerNode);
        transcript.append(block);
        await typeInto(answerNode, answer, () => stopped);
        if (stopped) return;
        if (llmScore) {
          for (const dim of RUBRIC.dimensions) {
            if (llmScore.scores[dim.id] === undefined) continue;
            const quote = llmScore.evidence[dim.id];
            block.append(
              el(
                "p",
                `LLM rubric score: ${dim.name} ${llmScore.scores[dim.id]} / 5` +
                  (quote ? ` — “${quote}”` : ""),
                "muted",
              ),
            );
          }
        } else {
          block.append(el("p", `Draft score: ${draftScore} / 5 (heuristic)`, "muted"));
          if (llmError) {
            block.append(el("p", "LLM scoring failed — showing the heuristic draft instead.", "muted"));
          }
        }
        if (followUp) {
          // Annotation: the interviewer's one follow-up question for this
          // answer. A persona with no follow-up answer has none fabricated —
          // the note says a live candidate answers here. When the persona
          // file does carry a follow-up answer for this question, it is
          // shown verbatim (it is persona data, counted in the score above).
          block.append(
            el(
              "p",
              followUpAnswer
                ? `Interviewer follow-up: ${followUp}`
                : `Interviewer follow-up: ${followUp} (a live candidate answers this here; this persona has no follow-up answer)`,
              "muted",
            ),
          );
          if (followUpAnswer) {
            block.append(el("p", `Follow-up answer: ${followUpAnswer}`, "muted"));
          }
        }
        if (done) progress.textContent = "Scoring…";
      },
      onDone: async (doneSummary) => {
        renderResult(doneSummary, persona);
      },
    });
    setRunning(false);
    if (summary && summary.ok === false) {
      if (!summary.stopped) status.textContent = summary.reason || "The demo could not run.";
      return;
    }
    if (summary && !summary.stopped) {
      // onDone already rendered the result; keep it visible.
    }
  }

  function renderResult(summary, persona) {
    result.replaceChildren();
    const badge = el("span", summary.recommendation);
    const head = el("div", undefined, "summary-head");
    head.append(el("h3", `${summary.candidateName} · ${summary.roleTitle}`), badge);
    result.append(head);
    result.append(el("p", `Overall ${summary.overallScore} / 5 · ${summary.screenId} · scored ${summary.scoredAt}`, "muted"));
    result.append(el("p", `Expected verdict for this persona: ${persona.expected_recommendation}.`, "muted"));
    const table = el("table", undefined, "scores-table");
    const thead = el("thead");
    const headerRow = el("tr");
    headerRow.append(el("th", "Dimension"), el("th", "Score"));
    thead.append(headerRow);
    const tbody = el("tbody");
    for (const dim of Object.values(summary.dimensionScores)) {
      const row = el("tr");
      row.append(el("td", dim.name), el("td", `${dim.score} / 5`));
      tbody.append(row);
    }
    table.append(thead, tbody);
    result.append(table);
    result.append(el("p", `Strengths: ${summary.strengths.join("; ")}`));
    result.append(el("p", `Risks: ${summary.risks.join("; ")}`));
    if (summary.scoredBy === "llm-rubric") {
      result.append(
        el(
          "p",
          summary.scoredByNote ||
            "LLM rubric score — scored against the published rubric. Not a hiring decision.",
          "muted",
        ),
      );
    } else {
      result.append(
        el(
          "p",
          "Demo score, not an LLM judgement and not a hiring decision. The per-answer drafts above " +
            "are the page's quick heuristic; the final verdict uses this persona's human calibration " +
            "scores (score_draft in evals/personas.json), because the heuristic alone does not " +
            "reproduce the calibrated verdicts.",
          "muted",
        ),
      );
    }
    const clear = makeButton("Clear demo", "btn-ghost");
    clear.addEventListener("click", resetView);
    result.append(clear);
  }

  loadPersonas()
    .then((loaded) => {
      personas = loaded;
      for (const persona of personas) {
        const card = el("article", undefined, "role-card");
        card.append(el("h3", persona.name));
        card.append(el("p", persona.label, "muted"));
        card.append(el("p", `Expected verdict: ${persona.expected_recommendation}`));
        const button = makeButton("Run this demo", "btn-primary");
        button.addEventListener("click", () => runPersona(persona, button));
        runButtons.push(button);
        card.append(button);
        cards.append(card);
      }
    })
    .catch((error) => {
      status.textContent = `Demo personas could not be loaded: ${error.message}`;
    });
}

// Boot only on a page that has the demo mount. The stub document used by the
// Node tests throws for an unknown id, so the probe is guarded.
if (typeof document !== "undefined") {
  let mount = null;
  try {
    mount = document.querySelector("#demo-mode");
  } catch {
    mount = null;
  }
  if (mount && App.page) bootDemoMode(mount, App.page);
}
