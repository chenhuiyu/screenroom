// End-to-end demo-scoring flow test for screenroom's own page logic.
// Stubs document/localStorage so script.js runs in Node (no browser, no LLM key).
// Run from the project root: node --test screenroom/tests/demo-scoring.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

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
  // "#roles-list" must be falsy at import time so script.js does not auto-start
  // App.page (there is no real page here); every other id gets a stub element.
  getElementById: (id) => (els[id] ||= makeEl()),
  querySelector: (sel) => (sel === "#roles-list" ? null : (els[sel] ||= makeEl())),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
};
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();

const { App } = await import("../script.js");

const STRONG = [
  "Built a RAG search 0-to-1; tradeoff was recall vs p95 latency 180 to 420ms, measured recall@10 +8pts.",
  "Two-stage retrieval: embeddings then a reranker, measured nDCG, p95 under a 250ms budget.",
  "Golden set plus holdout with a 2-point gate; I check live feedback when offline evals disagree.",
  "A latency regression after a reranker change; traced it via per-stage timings, rolled back in 20 minutes, added a monitor.",
  "This role: I want to own retrieval evals in the first three months at ScreenRoom.",
];
const WEAK = [
  "I used AI to search.",
  "Test it and see if it feels better.",
  "I would check it somehow.",
  "Not sure.",
  "Any LLM job.",
];

function runScreen(app, name, answers) {
  const start = app.startScreen({ candidateName: name, roleId: "applied-ai-engineer" });
  assert.equal(start.ok, true, start.reason);
  let res;
  for (const a of answers) res = app.submitAnswer({ answer: a, expectedVersion: app.version });
  assert.equal(res.done, true);
  assert.equal(res.readyToScore, true);
  return start.screen.id;
}

test("demo scorer: strong answers -> Strong yes, labelled heuristic-demo", () => {
  const app = new App();
  app.resetDemo();
  const id = runScreen(app, "Demo Strong", STRONG);
  const scored = app.scoreScreenWithDemoScorer(id);
  assert.equal(scored.ok, true, scored.reason);
  assert.equal(scored.summary.recommendation, "Strong yes");
  assert.ok(scored.summary.overallScore >= 4.0);
  assert.equal(scored.summary.scoredBy, "heuristic-demo");
  assert.ok(scored.summary.dimensionScores.motivation_fit.score >= 4);
  assert.equal(app.getScreenSummary({ screenId: id }).ok, true);
  assert.equal(app.getScreenSummary({ screenId: id }).summary.recommendation, "Strong yes");
});

test("demo scorer: weak answers -> No", () => {
  const app = new App();
  app.resetDemo();
  const id = runScreen(app, "Demo Weak", WEAK);
  const scored = app.scoreScreenWithDemoScorer(id);
  assert.equal(scored.ok, true, scored.reason);
  assert.equal(scored.summary.recommendation, "No");
  assert.ok(scored.summary.overallScore < 3.0);
});

test("demo scorer refuses: too few answers, already scored, unknown screen", () => {
  const app = new App();
  app.resetDemo();
  const start = app.startScreen({ candidateName: "Demo Early", roleId: "applied-ai-engineer" });
  assert.equal(start.ok, true);
  app.submitAnswer({ answer: STRONG[0], expectedVersion: app.version });
  assert.equal(app.scoreScreenWithDemoScorer(start.screen.id).ok, false);
  assert.equal(app.abandonScreen().ok, true);
  const id = runScreen(app, "Demo Twice", STRONG);
  assert.equal(app.scoreScreenWithDemoScorer(id).ok, true);
  assert.equal(app.scoreScreenWithDemoScorer(id).ok, false, "scoring twice must be refused");
  assert.equal(app.scoreScreenWithDemoScorer("SCR-DOES-NOT-EXIST").ok, false);
});

test("LLM scoring path is unchanged: saveScreenSummary with explicit scores", () => {
  const app = new App();
  app.resetDemo();
  const id = runScreen(app, "Demo LLM", STRONG);
  const saved = app.saveScreenSummary({
    screenId: id,
    scores: { technical_depth: 4, problem_solving: 4, communication: 3, motivation_fit: 5 },
    justifications: {
      technical_depth: "Named a concrete trade-off with a measured outcome.",
      problem_solving: "Broke the retrieval problem into stages with a measurement plan.",
      communication: "Mostly clear, but the production story needed prompting.",
      motivation_fit: "Named this product and what to own in three months.",
    },
  });
  assert.equal(saved.ok, true, saved.reason);
  assert.equal(saved.summary.overallScore, 4.0);
  assert.equal(saved.summary.recommendation, "Strong yes");
  assert.equal(saved.summary.scoredBy, undefined, "LLM-scored summaries carry no demo label");
});
