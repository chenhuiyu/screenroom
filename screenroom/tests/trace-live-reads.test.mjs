// Regression tests for the trace's live reads (steps 2, 3 and the step 4 check).
//
// The bug: the trace read page state through window.App.page, but script.js is
// an ES module, so its App class never lands on window — in the deployed
// browser window.App is undefined and steps 2 and 3 always errored with "Page
// state could not be read", even though the page singleton existed. The fix
// reads the imported App singleton (the same one site-actions.js wraps), so
// these tests run with a window that has no App property at all and a real App
// instance on App.page: under the old code every live-read test here failed.
//
// No DOM, no fetch, no real engine, no real keys. Run from screenroom/:
// node --test tests/trace-live-reads.test.mjs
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
  // null for the page/boot hosts, so neither script.js nor network-graph.js
  // boots at import time; stub elements for everything else getState reads.
  querySelector: (sel) => (sel === "#roles-list" || sel === "#network-graph" || sel === "#agent-trace" ? null : (els[sel] ||= makeEl())),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
};
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();
// The deployed-browser condition: a window object with NO App property.
// script.js is a module, so its App class is module-scoped and never lands here.
globalThis.window = {};

const { App } = await import("../script.js");
const { buildTraceSteps, readLiveState, readLiveCheck, tracePage } = await import("../network-graph.js");

const MANIFEST = {
  networks: [
    {
      name: "screenroom",
      front_man: "screenroom_coordinator",
      sample_queries: ["What does the Applied AI Engineer role involve?"],
    },
  ],
  allowed_peers: ["https://peer.example.dev/tidewhistle_workspace"],
};

const STRONG = [
  "Built a RAG search 0-to-1; tradeoff was recall vs p95 latency 180 to 420ms, measured recall@10 +8pts.",
  "Two-stage retrieval: embeddings then a reranker, measured nDCG, p95 under a 250ms budget.",
  "Golden set plus holdout with a 2-point gate; I check live feedback when offline evals disagree.",
  "A latency regression after a reranker change; traced it via per-stage timings, rolled back in 20 minutes, added a monitor.",
  "This role: I want to own retrieval evals in the first three months at ScreenRoom.",
];

function runScreen(app, name, answers) {
  const start = app.startScreen({ candidateName: name, roleId: "applied-ai-engineer" });
  assert.equal(start.ok, true, start.reason);
  let res;
  for (const a of answers) res = app.submitAnswer({ answer: a, expectedVersion: app.version });
  assert.equal(res.done, true);
  return start.screen.id;
}

// A real App instance, installed as the imported singleton — exactly the
// browser's state after script.js boots — while window.App stays undefined.
function liveApp() {
  const app = new App();
  app.resetDemo();
  App.page = app;
  return app;
}

test("regression: with window.App absent, the trace reads live state from the imported App singleton", () => {
  assert.equal(globalThis.window.App, undefined, "this test only reproduces the bug with window.App absent");
  const app = liveApp();
  const screenId = runScreen(app, "Trace Strong", STRONG);
  assert.equal(app.scoreScreenWithDemoScorer(screenId).ok, true);

  assert.equal(tracePage(), app);
  const state = readLiveState();
  assert.ok(state, "readLiveState must return the real page state, not null");
  assert.deepEqual(
    state.roles.map((r) => r.id),
    App.roleIds(),
    "step 2 must list the real roles from the page, not a fixed list",
  );
  assert.ok(state.slotsAvailable.length > 0, "the live page must have free slots");

  const steps = buildTraceSteps(MANIFEST, state);
  const step2 = steps.find((s) => s.id === "list-roles");
  assert.deepEqual(
    step2.received.roles.map((r) => r.id),
    ["applied-ai-engineer", "ml-platform-engineer"],
  );
  assert.equal(step2.received.count, 2);
  assert.equal(step2.received.error, undefined);

  const step3 = steps.find((s) => s.id === "check-screen-status");
  assert.equal(step3.received.latest.candidateName, "Trace Strong");
  assert.equal(step3.received.latest.recommendation, "Strong yes");
  assert.equal(step3.received.totalScored, 1);
  assert.equal(step3.received.error, undefined);

  // Step 4: the check payload comes from the same live state, and the live
  // check against the real page says the slot is free — read-only, nothing booked.
  const step4 = steps.find((s) => s.id === "check-booking");
  assert.ok(state.slotsAvailable.some((s) => s.id === step4.checkArgs.slotId));
  const check = readLiveCheck(undefined, step4.checkArgs);
  assert.equal(check.ok, true, check.reason);
  assert.equal(check.slotId, step4.checkArgs.slotId);
  assert.equal(app.bookings.length, 0, "the trace check must not book anything");

  // Step 5 is untouched by this fix: still live, still no fabricated reply.
  const step5 = steps.find((s) => s.id === "peer-onsite");
  assert.equal(step5.live, true);
  assert.equal(step5.received.reply, undefined);

  App.page = null;
});

test("no page means honest errors, never fabricated roles or summaries", () => {
  App.page = null;
  assert.equal(tracePage(), null);
  assert.equal(readLiveState(), null);

  const steps = buildTraceSteps(MANIFEST, null);
  const step2 = steps.find((s) => s.id === "list-roles");
  assert.match(step2.received.error, /could not be read/);
  const step3 = steps.find((s) => s.id === "check-screen-status");
  assert.match(step3.received.error, /could not be read/);
  const step4 = steps.find((s) => s.id === "check-booking");
  assert.equal(step4.checkArgs, null);
  assert.match(step4.sent.error, /could not be read/);

  const check = readLiveCheck(null, { candidateName: "Demo Candidate", roleId: "applied-ai-engineer", slotId: "2026-12-08-1000" });
  assert.match(check.error, /checkBooking is not available/);
});

test("a page without getState, or one that throws, is treated as unavailable — not a crash", () => {
  assert.equal(readLiveState(null), null);
  assert.equal(readLiveState({}), null);
  assert.equal(readLiveState({ getState() { throw new Error("boom"); } }), null);

  const args = { candidateName: "Demo Candidate", roleId: "applied-ai-engineer", slotId: "2026-12-08-1000" };
  assert.match(readLiveCheck(null, args).error, /checkBooking is not available/);
  assert.match(readLiveCheck({}, args).error, /checkBooking is not available/);
  assert.match(readLiveCheck({ checkBooking() { throw new Error("boom"); } }, args).error, /threw: boom/);
  assert.equal(readLiveCheck(liveApp(), null), null, "no check args means no check, not an error");
  App.page = null;
});

test("readLiveCheck returns the page's real refusal for a bad slot instead of inventing a free one", () => {
  const app = liveApp();
  const state = readLiveState();
  assert.ok(state, "readLiveState must return the real page state, not null");
  assert.ok(state.slotsAvailable.length > 0, "the live page must have free slots");
  const check = readLiveCheck(app, { candidateName: "Demo Candidate", roleId: "applied-ai-engineer", slotId: "not-a-slot" });
  assert.equal(check.ok, false);
  assert.match(check.reason, /no screen slot/);
  assert.equal(app.bookings.length, 0);
  App.page = null;
});
