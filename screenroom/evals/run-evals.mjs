// ScreenRoom offline evals — no LLM calls, no network.
//
// Screens the three fictional calibration personas in evals/personas.json
// (copied from the FirstCall project; mock data only, no real people) through
// the real screen flow, not just the scoring math: each persona is run through
// App.startScreen + five App.submitAnswer calls (question order, version
// checks, done/readyToScore), the recorded answers are scored with the same
// aggregation the site uses (scoring.js buildSummaryFromAnswers, fed the
// persona's human draft scores), the summary is saved through
// App.saveScreenSummary (the LLM path) and read back with
// App.getScreenSummary. The original computeSummary calibration check is kept
// alongside, so a flow/calibration disagreement would show up.
//
// Scoring math (same as FirstCall's build_summary): each answer carries a human
// draft score (1-5); each rubric dimension takes the mean of the draft scores
// of the answers mapped to it; the overall is the mean of the four dimensions;
// Strong yes >= 4.0, Yes >= 3.0, otherwise No. The live site scores per
// dimension directly (the scorer agent), with the same thresholds in
// data.js computeSummary().
//
// Run: node evals/run-evals.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { RUBRIC, QUESTIONS, computeSummary, nextStepQuestions } from "../data.js";
import { buildSummaryFromAnswers } from "../scoring.js";

// --- Minimal DOM stand-in so script.js loads in Node (same shape as the
// demo-scoring tests use). "#roles-list" must be falsy at import time so
// script.js does not auto-start App.page; every other id gets a stub element.
function makeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function makeEl() {
  const el = {
    children: [], value: "", textContent: "", innerHTML: "", hidden: false,
    style: {}, classList: { add() {}, remove() {} },
    append(...c) { this.children.push(...c); return c[0]; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...c) { this.children = [...c]; },
    addEventListener() {}, removeEventListener() {},
    querySelectorAll: () => [], querySelector: () => null,
    scrollIntoView() {}, focus() {},
    onclick: null,
  };
  return el;
}
const els = {};
globalThis.document = {
  getElementById: (id) => (els[id] ||= makeEl()),
  querySelector: (sel) => (sel === "#roles-list" ? null : (els[sel] ||= makeEl())),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
};
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();

const { App } = await import("../script.js");

const dir = dirname(fileURLToPath(import.meta.url));
const personas = JSON.parse(readFileSync(join(dir, "personas.json"), "utf8")).personas;

// Map question id -> rubric dimensions.
const qToDims = {};
for (const q of QUESTIONS.questions) qToDims[q.id] = q.rubric;
qToDims[QUESTIONS.closingQuestion.id] = QUESTIONS.closingQuestion.rubric;

function scorePersona(persona) {
  const perDim = {};
  for (const dim of RUBRIC.dimensions) perDim[dim.id] = [];
  for (const ans of persona.answers) {
    const dims = qToDims[ans.question_id] || [];
    for (const dim of dims) perDim[dim].push(ans.score_draft);
  }
  const scores = {};
  const detail = {};
  for (const dim of RUBRIC.dimensions) {
    const list = perDim[dim.id];
    const mean = list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : 3.0;
    scores[dim.id] = Math.round(mean);
    detail[dim.id] = { name: dim.name, score: mean, n_answers: list.length };
  }
  const computed = computeSummary(scores);
  return {
    persona: persona.name,
    who: persona.label,
    overallScore: computed.overallScore,
    recommendation: computed.recommendation,
    expectedRecommendation: persona.expected_recommendation,
    dimensionScores: detail,
    strengths: computed.strengths,
    risks: computed.risks,
    nextStepQuestions: nextStepQuestions(computed.dimensionScores),
  };
}

// Run one persona through the real App screen flow, then score the recorded
// answers with scoring.js (human draft scores, not the heuristic demo scorer).
function runPersonaFlow(persona) {
  const app = new App();
  app.resetDemo();
  const steps = [];
  const fail = (why) => { throw new Error(`${persona.name}: ${why}`); };
  const start = app.startScreen({ candidateName: persona.name, roleId: "applied-ai-engineer" });
  if (!start.ok) fail(`startScreen refused: ${start.reason}`);
  if (start.nextQuestion.number !== 1) fail(`first question is ${start.nextQuestion.number}, not 1`);
  steps.push("start ok (question 1)");
  let res = null;
  for (let i = 0; i < persona.answers.length; i++) {
    res = app.submitAnswer({ answer: persona.answers[i].transcript, expectedVersion: app.version });
    if (!res.ok) fail(`answer ${i + 1} refused: ${res.reason}`);
    if (i < 4 && res.nextQuestion.number !== i + 2) fail(`after answer ${i + 1}, next question is ${res.nextQuestion.number}, not ${i + 2}`);
  }
  if (res.done !== true || res.readyToScore !== true) fail("fifth answer did not return done + readyToScore");
  steps.push("5 answers recorded, done + readyToScore");
  const screen = app.currentScreen();
  const recorded = screen.answers;
  if (recorded.length !== 5) fail(`recorded ${recorded.length} answers, not 5`);
  for (let i = 0; i < 5; i++) {
    if (recorded[i].transcript !== persona.answers[i].transcript) fail(`answer ${i + 1} was not stored verbatim`);
    if (recorded[i].questionId !== persona.answers[i].question_id) fail(`answer ${i + 1} is attached to ${recorded[i].questionId}, not ${persona.answers[i].question_id}`);
  }
  steps.push("answers stored verbatim, in question order");
  // Score the recorded answers with the shared aggregation code, fed the
  // persona's human draft scores. buildSummaryFromAnswers labels its output
  // scoredBy "heuristic-demo" (its usual caller); the eval's drafts are human,
  // so that label is stripped from the recorded flow result.
  const drafts = recorded.map((a) => {
    const draft = persona.answers.find((p) => p.question_id === a.questionId);
    return { ...a, score_draft: draft.score_draft };
  });
  const built = buildSummaryFromAnswers(drafts, {
    candidateName: screen.candidateName,
    roleId: screen.roleId,
    roleTitle: screen.roleTitle,
    screenId: screen.id,
  });
  const { scoredBy, scoredByNote, ...flowSummary } = built;
  steps.push(`flow score: overall ${flowSummary.overallScore}, ${flowSummary.recommendation}`);
  // Save through the LLM path (integer dimension scores) and read it back.
  const intScores = {};
  for (const dim of RUBRIC.dimensions) intScores[dim.id] = Math.round(flowSummary.dimensionScores[dim.id].score);
  const saved = app.saveScreenSummary({ screenId: screen.id, scores: intScores });
  if (!saved.ok) fail(`saveScreenSummary refused: ${saved.reason}`);
  const readBack = app.getScreenSummary({ candidateName: persona.name });
  if (!readBack.ok || readBack.summary.recommendation !== saved.summary.recommendation) {
    fail("getScreenSummary did not return the saved summary");
  }
  steps.push(`saved + read back: overall ${saved.summary.overallScore}, ${saved.summary.recommendation}`);
  return {
    screenId: screen.id,
    steps,
    flowOverallScore: flowSummary.overallScore,
    flowRecommendation: flowSummary.recommendation,
    flowDimensionScores: flowSummary.dimensionScores,
    savedOverallScore: saved.summary.overallScore,
    savedRecommendation: saved.summary.recommendation,
  };
}

const results = personas.map((persona) => {
  const base = scorePersona(persona);
  const flow = runPersonaFlow(persona);
  return { ...base, ...flow };
});
let failures = 0;
console.log("| Persona | Overall | Recommendation | Technical | Problem-solving | Communication | Motivation |");
console.log("|---|---|---|---|---|---|---|");
for (const r of results) {
  const d = r.dimensionScores;
  const ok = r.recommendation === r.expectedRecommendation;
  if (!ok) failures++;
  console.log(`| ${r.persona} | ${r.overallScore}/5 | ${ok ? "**" + r.recommendation + "**" : r.recommendation + " (EXPECTED " + r.expectedRecommendation + ")"} | ${d.technical_depth.score} | ${d.problem_solving.score} | ${d.communication.score} | ${d.motivation_fit.score} |`);
}
console.log("\nFull flow (App start -> 5 answers -> scoring.js -> save -> read back):");
console.log("| Persona | Flow overall | Flow verdict | Saved overall | Saved verdict | Expected | Steps |");
console.log("|---|---|---|---|---|---|---|");
for (const r of results) {
  const flowOk = r.flowRecommendation === r.expectedRecommendation;
  const savedOk = r.savedRecommendation === r.expectedRecommendation;
  if (!flowOk || !savedOk) failures++;
  console.log(`| ${r.persona} | ${r.flowOverallScore}/5 | ${flowOk ? "**" + r.flowRecommendation + "**" : r.flowRecommendation + " (EXPECTED " + r.expectedRecommendation + ")"} | ${r.savedOverallScore}/5 | ${savedOk ? r.savedRecommendation : r.savedRecommendation + " (EXPECTED " + r.expectedRecommendation + ")"} | ${r.expectedRecommendation} | ${r.steps.length} ok |`);
}
writeFileSync(join(dir, "results.json"), JSON.stringify(results, null, 2) + "\n");
if (failures) {
  console.error(`\n${failures} persona(s) did not land on the expected recommendation.`);
  process.exit(1);
}
console.log("\n3/3 calibration OK — the rubric separates strong / average / weak, through the full flow.");
