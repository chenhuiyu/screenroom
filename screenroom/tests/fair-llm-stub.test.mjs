// fair-llm-stub.test.mjs — the stub LLM that simulates a fair rubric-faithful
// read (evals/fair-llm-stub.mjs). Stub only, no live calls, no real keys.
// Run: node --test tests/fair-llm-stub.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { allQuestions, computeSummary } from "../data.js";
import { fairRubricRead, fairFollowUp, substantiveFollowUp, createFairLlmStubClient } from "../evals/fair-llm-stub.mjs";

function makeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

globalThis.document = (await import("./stub_document.mjs")).StubDocument.fromHtml(
  await readFile(new URL("../index.html", import.meta.url), "utf8"),
  "https://screenroom-5br.pages.dev/",
);
globalThis.Option = (await import("./stub_option.mjs")).StubOption;
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();

const { createInterviewer } = await import("../llm-interviewer.js");

const personas = JSON.parse(await readFile(new URL("../evals/personas.json", import.meta.url), "utf8")).personas;
const byId = new Map(personas.map((p) => [p.id, p]));
const qmap = new Map(allQuestions().map((q) => [q.id, q]));

/** Aggregate per-question stub scores the way scoreScreen does: per-dimension means, rounded. */
function aggregate(rows) {
  const perDim = {};
  for (const [qid, scores] of rows) {
    for (const [dim, value] of Object.entries(scores)) (perDim[dim] ||= []).push(value);
  }
  return computeSummary(
    Object.fromEntries(Object.entries(perDim).map(([dim, list]) => [dim, Math.round(list.reduce((a, b) => a + b, 0) / list.length)])),
  );
}

function stubScores(persona) {
  return persona.answers.map((a) => [a.question_id, fairRubricRead(a.transcript, qmap.get(a.question_id).rubric).scores]);
}

test("fair stub: Maya scores 5 on every mapped dimension -> Strong yes, no follow-ups", () => {
  const rows = stubScores(byId.get("persona-strong"));
  for (const [qid, scores] of rows) {
    assert.ok(Object.values(scores).every((s) => s === 5), `${qid} should be all 5s, got ${JSON.stringify(scores)}`);
  }
  const summary = aggregate(rows);
  assert.equal(summary.overallScore, 5);
  assert.equal(summary.recommendation, "Strong yes");
  const followUps = byId.get("persona-strong").answers.filter((a) => fairFollowUp(a.transcript, a.question_id).needed);
  assert.equal(followUps.length, 0);
});

test("fair stub: Jordan scores 3 on every mapped dimension -> Yes, no follow-ups", () => {
  const rows = stubScores(byId.get("persona-average"));
  for (const [qid, scores] of rows) {
    assert.ok(Object.values(scores).every((s) => s === 3), `${qid} should be all 3s, got ${JSON.stringify(scores)}`);
  }
  const summary = aggregate(rows);
  assert.equal(summary.overallScore, 3);
  assert.equal(summary.recommendation, "Yes");
  const followUps = byId.get("persona-average").answers.filter((a) => fairFollowUp(a.transcript, a.question_id).needed);
  assert.equal(followUps.length, 0, "rewritten Jordan answers name approach + trade-off, so no follow-up is needed");
});

test("fair stub: Sam scores 1 on every mapped dimension -> No, follow-up on every question", () => {
  const rows = stubScores(byId.get("persona-weak"));
  for (const [qid, scores] of rows) {
    assert.ok(Object.values(scores).every((s) => s === 1), `${qid} should be all 1s, got ${JSON.stringify(scores)}`);
  }
  const summary = aggregate(rows);
  assert.equal(summary.overallScore, 1);
  assert.equal(summary.recommendation, "No");
  const followUps = byId.get("persona-weak").answers.filter((a) => fairFollowUp(a.transcript, a.question_id).needed);
  assert.equal(followUps.length, 5);
});

// The pre-fix Jordan answers, verbatim (from before the Bug 2 rewrite). The
// human drafts still said 3, but a fair rubric read lands them below Yes —
// this is the regression the rewrite fixed. If the answers are thinned again,
// this test fails.
const OLD_JORDAN_ANSWERS = [
  ["q1_build_0_to_1", "I built a chatbot for our support team. The hardest part was making it accurate, so we used retrieval and tested it with users before launch."],
  ["q2_retrieval", "I would use embeddings to search the catalog and then rank the results. For ten million items I would use a vector database and measure accuracy on some test queries."],
  ["q3_evals", "I would run evals on a test set before shipping and check the results. If the new model scores better, we ship it, and we watch user feedback after launch."],
  ["q4_production", "Once the model started giving worse answers, I checked the logs, found a bad prompt, fixed it, and redeployed. After that I watched the metrics for a while."],
  ["q5_motivation", "I like working on LLM products and this role looks like a good fit for my experience. In three months I would like to contribute to the main product."],
];

test("fair stub regression: pre-fix Jordan answers land below Yes (2.8, No)", () => {
  const rows = OLD_JORDAN_ANSWERS.map(([qid, text]) => [qid, fairRubricRead(text, qmap.get(qid).rubric).scores]);
  const summary = aggregate(rows);
  assert.equal(summary.overallScore, 2.8);
  assert.equal(summary.recommendation, "No");
  assert.equal(summary.dimensionScores.technical_depth.score, 2, "old answers name almost no mechanism or trade-off");
});

test("fair stub via createInterviewer: scoreAnswer returns quoted evidence from the answer", async () => {
  const interviewer = createInterviewer({ client: createFairLlmStubClient(), setup: { model: "fair-rubric-stub" } });
  const jordan = byId.get("persona-average");
  const answer = jordan.answers.find((a) => a.question_id === "q1_build_0_to_1").transcript;
  const result = await interviewer.scoreAnswer({ question: qmap.get("q1_build_0_to_1"), answer });
  assert.deepEqual(result.scores, { technical_depth: 3, communication: 3 });
  assert.equal(result.source, "llm");
  // Every evidence quote must actually appear in the answer (scoreAnswer
  // drops quotes that do not, and notes it).
  for (const [dim, quote] of Object.entries(result.evidence)) {
    assert.ok(quote.length > 0, `${dim} has no evidence quote`);
    assert.ok(answer.toLowerCase().includes(quote.toLowerCase()), `${dim} quote is not from the answer: ${quote}`);
    assert.doesNotMatch(result.justifications[dim], /Evidence quote dropped/);
  }
});

test("fair stub via createInterviewer: askFollowUp not needed for new Jordan, needed for Sam", async () => {
  const interviewer = createInterviewer({ client: createFairLlmStubClient(), setup: { model: "fair-rubric-stub" } });
  const jordan = byId.get("persona-average");
  const sam = byId.get("persona-weak");
  for (const answer of jordan.answers) {
    const result = await interviewer.askFollowUp({
      question: qmap.get(answer.question_id),
      answer: answer.transcript,
      rubricDims: qmap.get(answer.question_id).rubric,
    });
    assert.equal(result.needed, false, `${answer.question_id} should need no follow-up`);
    assert.equal(result.followUp, null);
  }
  for (const answer of sam.answers) {
    const result = await interviewer.askFollowUp({
      question: qmap.get(answer.question_id),
      answer: answer.transcript,
      rubricDims: qmap.get(answer.question_id).rubric,
    });
    assert.equal(result.needed, true, `${answer.question_id} should need a follow-up`);
    assert.ok(typeof result.followUp === "string" && result.followUp.length > 0);
  }
});

// ---- Q3 rewrite + follow-up answers count ---------------------------------
// The live re-check (2026-12-07, real gemini-3.5-flash-lite) still landed
// Jordan at 2.5/No: Q3 scored 1/5 on both dimensions because the answer
// said "run evals on a labelled test set" and named no metric. The rewrite
// below is the fix; these tests pin it, and pin the follow-up rule that a
// substantive follow-up answer lifts a thin answer while an evasive one
// does not.

test("fair stub: rewritten Jordan Q3 names the evals concretely -> 3/3, no follow-up", () => {
  const q3 = byId.get("persona-average").answers.find((a) => a.question_id === "q3_evals");
  assert.match(q3.transcript, /golden set/, "Q3 must name the golden set");
  assert.match(q3.transcript, /task accuracy/, "Q3 must name a concrete metric");
  assert.match(q3.transcript, /latency/, "Q3 must name latency");
  assert.match(q3.transcript, /regression set/, "Q3 must name the regression set");
  assert.match(q3.transcript, /trade-off/, "Q3 must name the main trade-off");
  assert.doesNotMatch(q3.transcript, /\d/, "level 3: still no numbers");
  assert.deepEqual(fairRubricRead(q3.transcript, ["technical_depth", "problem_solving"]).scores, { technical_depth: 3, problem_solving: 3 });
  assert.equal(fairFollowUp(q3.transcript, "q3_evals").needed, false, "the rewritten answer names its metrics, so no follow-up is needed");
});

const THIN_Q3 = "I would test the new model and see if it feels better before shipping.";
const SUBSTANTIVE_Q3_FOLLOW_UP =
  "I would check task accuracy and grounded-answer rate on the labelled golden set, plus latency, trading a little coverage for faster answers, and keep a regression set of cases the old model handled well. If offline evals improved but live feedback got worse, I would trust the live feedback, dig into the failing slice, and roll back.";
const EVASIVE_Q3_FOLLOW_UP = "I don't know, maybe I would just watch user feedback or something.";

test("substantiveFollowUp gate: substantive vs evasive vs empty vs too short", () => {
  assert.equal(substantiveFollowUp(SUBSTANTIVE_Q3_FOLLOW_UP), true);
  assert.equal(substantiveFollowUp(EVASIVE_Q3_FOLLOW_UP), false, "evasive is never substantive");
  assert.equal(substantiveFollowUp(""), false);
  assert.equal(substantiveFollowUp("I would check accuracy."), false, "too short to carry anything scoreable");
});

test("fair stub: a substantive follow-up answer lifts a thin Q3; an evasive one does not", async () => {
  const interviewer = createInterviewer({ client: createFairLlmStubClient(), setup: { model: "fair-rubric-stub" } });
  const question = qmap.get("q3_evals");
  const alone = await interviewer.scoreAnswer({ question, answer: THIN_Q3 });
  assert.deepEqual(alone.scores, { technical_depth: 1, problem_solving: 1 }, "the thin answer alone is a 1");
  assert.equal(
    (await interviewer.askFollowUp({ question, answer: THIN_Q3, rubricDims: question.rubric })).needed,
    true,
    "the thin answer is too thin to judge, so a follow-up is asked",
  );
  const lifted = await interviewer.scoreAnswer({
    question,
    answer: THIN_Q3,
    followUp: { question: "What specific metrics or tests are in your labelled test set?", answer: SUBSTANTIVE_Q3_FOLLOW_UP },
  });
  assert.deepEqual(lifted.scores, { technical_depth: 3, problem_solving: 3 }, "the follow-up answer names the metrics, so the score lifts");
  // Evidence may quote the follow-up answer — it must survive the quote
  // check in scoreAnswer (quotes are validated against answer + follow-up).
  for (const [dim, quote] of Object.entries(lifted.evidence)) {
    assert.ok(quote.length > 0, `${dim} has no evidence quote`);
    assert.doesNotMatch(lifted.justifications[dim], /Evidence quote dropped/);
  }
  const evasive = await interviewer.scoreAnswer({
    question,
    answer: THIN_Q3,
    followUp: { question: "What specific metrics or tests are in your labelled test set?", answer: EVASIVE_Q3_FOLLOW_UP },
  });
  assert.deepEqual(evasive.scores, { technical_depth: 1, problem_solving: 1 }, "an evasive follow-up answer adds nothing");
  const noFollowUp = await interviewer.scoreAnswer({ question, answer: THIN_Q3 });
  assert.deepEqual(noFollowUp.scores, { technical_depth: 1, problem_solving: 1 }, "no follow-up answer, no lift");
});
