// Dashboard tests: verdict filter, side-by-side compare, score gauges, and the
// Markdown summary export. Same minimal document stub as demo-scoring.test.mjs.
// Run from screenroom/: node --test tests/dashboard.test.mjs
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
  getElementById: (id) => (els[id] ||= makeEl()),
  querySelector: (sel) => (sel === "#roles-list" ? null : (els[sel] ||= makeEl())),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
};
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();

const { App, summaryToMarkdown } = await import("../script.js");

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
  return start.screen.id;
}

function scoreBoth(app) {
  const strongId = runScreen(app, "Dash Strong", STRONG);
  assert.equal(app.scoreScreenWithDemoScorer(strongId).ok, true);
  const weakId = runScreen(app, "Dash Weak", WEAK);
  assert.equal(app.scoreScreenWithDemoScorer(weakId).ok, true);
  return { strongId, weakId };
}

/** Walk a stub element tree, collecting nodes whose className matches. */
function findAll(el, className, out = []) {
  if (el.className === className) out.push(el);
  for (const child of el.children || []) {
    if (typeof child === "object" && child !== null) findAll(child, className, out);
  }
  return out;
}

function dashboardBox() {
  return els["#screens-list"];
}

test("dashboard filter: 'No' shows only the No screen, 'all' shows both", () => {
  const app = new App();
  app.resetDemo();
  scoreBoth(app);
  assert.equal(app.dashboardFiltered().length, 2);
  app.dashboardFilter = "No";
  app.renderDashboard();
  assert.equal(findAll(dashboardBox(), "summary-card").length, 1, "filter No must show exactly one card");
  assert.equal(app.dashboardFiltered()[0].summary.recommendation, "No");
  app.dashboardFilter = "Strong yes";
  app.renderDashboard();
  assert.equal(findAll(dashboardBox(), "summary-card").length, 1);
  assert.equal(app.dashboardFiltered()[0].summary.recommendation, "Strong yes");
  app.dashboardFilter = "all";
  app.renderDashboard();
  assert.equal(findAll(dashboardBox(), "summary-card").length, 2);
});

test("dashboard compare: two ticked screens render a side-by-side table", () => {
  const app = new App();
  app.resetDemo();
  const { strongId, weakId } = scoreBoth(app);
  app.renderDashboard();
  assert.equal(findAll(dashboardBox(), "compare-wrap").length, 0, "no comparison with nothing ticked");
  app.setCompare(strongId, true);
  assert.equal(findAll(dashboardBox(), "compare-wrap").length, 0, "one ticked screen is not a comparison");
  app.setCompare(weakId, true);
  const wraps = findAll(dashboardBox(), "compare-wrap");
  assert.equal(wraps.length, 1);
  const table = findAll(wraps[0], "compare-table");
  assert.equal(table.length, 1);
  const text = JSON.stringify(table[0]);
  assert.ok(text.includes("Dash Strong"), "compare table must name the strong candidate");
  assert.ok(text.includes("Dash Weak"), "compare table must name the weak candidate");
  app.setCompare(weakId, false);
  assert.equal(findAll(dashboardBox(), "compare-wrap").length, 0, "unticking must remove the comparison");
});

test("dashboard gauges: overall ring and per-dimension bars match the scores", () => {
  const app = new App();
  app.resetDemo();
  const { strongId } = scoreBoth(app);
  const screen = app.screens.find((s) => s.id === strongId);
  const card = app.summaryCard(screen);
  const rings = findAll(card, "gauge-ring");
  assert.equal(rings.length, 1);
  assert.ok(rings[0].style.background.includes("conic-gradient"), "overall ring must use a conic gradient");
  const fills = findAll(card, "gauge-fill");
  assert.equal(fills.length, 4, "one gauge bar per rubric dimension");
  const dims = Object.values(screen.summary.dimensionScores);
  dims.forEach((dim, i) => {
    assert.equal(fills[i].style.width, `${Math.round((dim.score / 5) * 100)}%`, `gauge for ${dim.name} must be ${dim.score}/5 wide`);
  });
});

test("summaryToMarkdown: full report with verdict, scores, strengths, risks, answers", () => {
  const app = new App();
  app.resetDemo();
  const { strongId } = scoreBoth(app);
  const summary = app.screens.find((s) => s.id === strongId).summary;
  const md = summaryToMarkdown(summary);
  assert.ok(md.includes("# Screen summary — Dash Strong (Applied AI Engineer)"));
  assert.ok(md.includes(`Overall: ${summary.overallScore} / 5 — Strong yes`));
  assert.ok(md.includes("not an LLM judgement and not a hiring decision"), "demo-scored report must carry the heuristic label");
  assert.ok(md.includes("## Dimension scores"));
  assert.ok(md.includes("Technical depth:"));
  assert.ok(md.includes("## Strengths"));
  assert.ok(md.includes("## Risks"));
  assert.ok(md.includes("## Next-step questions"));
  assert.ok(md.includes("## Answers"));
  assert.ok(md.includes("Built a RAG search 0-to-1"), "report must include the verbatim answers");
  assert.ok(md.includes("ScreenRoom · Meridian Labs is fictional"));
});

test("dashboard renders an empty state with no screens or bookings", () => {
  const app = new App();
  app.resetDemo();
  app.renderDashboard();
  const box = dashboardBox();
  assert.equal(box.children.length, 1);
  assert.match(box.children[0].textContent, /Nothing yet/);
});

test("screen ids stay unique when two screens start in the same millisecond", () => {
  const app = new App();
  app.resetDemo();
  // Fixed clock: without a counter, both screens would get the same id and
  // the second screen's answers would land on the first screen.
  App.fixedNow = new Date("2026-12-07T12:00:00+08:00");
  try {
    const first = runScreen(app, "Same Ms One", STRONG);
    assert.equal(app.scoreScreenWithDemoScorer(first).ok, true);
    const second = runScreen(app, "Same Ms Two", WEAK);
    assert.notEqual(second, first, "same-millisecond screens must not share an id");
    assert.equal(app.scoreScreenWithDemoScorer(second).ok, true);
    assert.equal(app.screens.find((s) => s.id === first).summary.recommendation, "Strong yes");
    assert.equal(app.screens.find((s) => s.id === second).summary.recommendation, "No");
  } finally {
    App.fixedNow = null;
  }
});
