// Demo-mode tests for ScreenRoom: the one-click persona demo end to end in Node.
// Drives a real App instance (startScreen -> 5 submitAnswer calls -> scoring)
// with the three fictional calibration personas from evals/personas.json.
// No live LLM calls, no keys, no browser: the page is the stub document.
// Run: node --test tests/demo-mode.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { allQuestions } from "../data.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";

function makeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), "https://screenroom-5br.pages.dev/");
globalThis.Option = StubOption;
globalThis.localStorage = makeStorage();
globalThis.sessionStorage = makeStorage();

const { App } = await import("../script.js");
const { PERSONA_IDS, loadPersonas, demoPlan, runDemoScreen } = await import("../demo-mode.js");

const personas = await loadPersonas();
const byId = Object.fromEntries(personas.map((p) => [p.id, p]));

function freshApp() {
  const app = new App();
  app.resetDemo();
  return app;
}

test("demo mode: PERSONA_IDS match evals/personas.json, loadPersonas reads all three", async () => {
  assert.deepEqual(PERSONA_IDS, ["persona-strong", "persona-average", "persona-weak"]);
  assert.equal(personas.length, 3);
  assert.deepEqual(personas.map((p) => p.id), PERSONA_IDS);
  assert.equal(byId["persona-strong"].name, "Maya Rao (fictional)");
  assert.equal(byId["persona-average"].name, "Jordan Lee (fictional)");
  assert.equal(byId["persona-weak"].name, "Sam Patel (fictional)");
  for (const persona of personas) {
    assert.equal(persona.answers.length, 5);
    assert.equal(typeof persona.expected_recommendation, "string");
  }
});

test("demo mode: loadPersonas accepts an injected loader (no filesystem)", async () => {
  const injected = await loadPersonas(async () => ({ personas: [{ id: "persona-strong", name: "Injected", answers: [] }] }));
  assert.equal(injected.length, 1);
  assert.equal(injected[0].name, "Injected");
  const asArray = await loadPersonas(async () => [{ id: "x", name: "Array", answers: [] }]);
  assert.equal(asArray[0].name, "Array");
});

test("demo mode: demoPlan returns 5 answers in allQuestions() order, verbatim", () => {
  const questions = allQuestions();
  assert.equal(questions.length, 5);
  for (const persona of personas) {
    const plan = demoPlan(persona);
    assert.equal(plan.length, 5, `${persona.id}: plan is not 5 steps`);
    assert.deepEqual(plan.map((p) => p.questionId), questions.map((q) => q.id), `${persona.id}: plan order is not question order`);
    assert.deepEqual(plan.map((p) => p.answer), persona.answers.map((a) => a.transcript), `${persona.id}: plan answers are not the transcripts`);
  }
});

test("demo mode: Maya Rao runs to Strong yes, overall >= 4.0", async () => {
  const app = freshApp();
  const summary = await runDemoScreen(app, byId["persona-strong"]);
  assert.equal(summary.ok, undefined, "a successful run returns the summary, not a refusal");
  assert.equal(summary.recommendation, "Strong yes");
  assert.ok(summary.overallScore >= 4.0, `overall is ${summary.overallScore}, not >= 4.0`);
  assert.equal(summary.candidateName, "Maya Rao (fictional)");
  assert.equal(summary.roleId, "applied-ai-engineer");
  assert.equal(Object.keys(summary.dimensionScores).length, 4);
  assert.equal(app.currentScreen(), null, "the screen is closed after scoring");
  const readBack = app.getScreenSummary({ candidateName: "Maya Rao (fictional)" });
  assert.equal(readBack.ok, true);
  assert.equal(readBack.summary.recommendation, "Strong yes");
});

test("demo mode: Jordan Lee runs to Yes", async () => {
  const app = freshApp();
  const summary = await runDemoScreen(app, byId["persona-average"]);
  assert.equal(summary.recommendation, "Yes");
  assert.ok(summary.overallScore >= 3.0 && summary.overallScore < 4.0, `overall is ${summary.overallScore}`);
  assert.equal(app.currentScreen(), null);
});

test("demo mode: Sam Patel runs to No", async () => {
  const app = freshApp();
  const summary = await runDemoScreen(app, byId["persona-weak"]);
  assert.equal(summary.recommendation, "No");
  assert.ok(summary.overallScore < 3.0, `overall is ${summary.overallScore}`);
  assert.equal(app.currentScreen(), null);
});

test("demo mode: runDemoScreen refuses while a screen is in progress and leaves it untouched", async () => {
  const app = freshApp();
  const start = app.startScreen({ candidateName: "Manual Candidate", roleId: "applied-ai-engineer" });
  assert.equal(start.ok, true, start.reason);
  app.submitAnswer({ answer: "First manual answer, with a number: 42.", expectedVersion: app.version });
  app.submitAnswer({ answer: "Second manual answer, also measured.", expectedVersion: app.version });
  const before = app.currentScreen();
  const versionBefore = app.version;
  const refused = await runDemoScreen(app, byId["persona-strong"]);
  assert.equal(refused.ok, false);
  assert.equal(typeof refused.reason, "string");
  assert.match(refused.reason, /already in progress/i);
  const after = app.currentScreen();
  assert.equal(after.id, before.id, "the in-progress screen was replaced");
  assert.equal(after.answers.length, 2, "the in-progress screen gained or lost answers");
  assert.deepEqual(after.answers.map((a) => a.transcript), before.answers.map((a) => a.transcript));
  assert.equal(app.version, versionBefore, "the refusal changed the version");
});

test("demo mode: onStep is called exactly 5 times with increasing question numbers", async () => {
  const app = freshApp();
  const steps = [];
  let doneSummary = null;
  const summary = await runDemoScreen(app, byId["persona-average"], {
    onStep: (step) => { steps.push(step); },
    onDone: (s) => { doneSummary = s; },
  });
  assert.equal(steps.length, 5);
  assert.deepEqual(steps.map((s) => s.step), [1, 2, 3, 4, 5]);
  assert.deepEqual(steps.map((s) => s.done), [false, false, false, false, true]);
  assert.deepEqual(steps.map((s) => s.question.id), allQuestions().map((q) => q.id));
  for (const s of steps) {
    assert.equal(typeof s.draftScore, "number");
    assert.ok(s.draftScore >= 1 && s.draftScore <= 5, `draft score ${s.draftScore} out of range`);
    assert.equal(typeof s.answer, "string");
    assert.ok(s.answer.length > 0);
  }
  assert.equal(doneSummary, summary, "onDone did not receive the returned summary");
  assert.equal(doneSummary.recommendation, "Yes");
});

test("demo mode: the runner stores the persona's answers verbatim, no paraphrase", async () => {
  const app = freshApp();
  const persona = byId["persona-strong"];
  const summary = await runDemoScreen(app, persona);
  assert.equal(summary.recommendation, "Strong yes");
  assert.deepEqual(
    summary.answers.map((a) => a.transcript),
    persona.answers.map((a) => a.transcript),
    "stored transcripts differ from the persona file",
  );
  assert.deepEqual(
    summary.answers.map((a) => a.questionId),
    persona.answers.map((a) => a.question_id),
    "stored answers are attached to the wrong questions",
  );
});

test("demo mode: a stopped run scores nothing and leaves no screen behind", async () => {
  const app = freshApp();
  let calls = 0;
  const stopped = await runDemoScreen(app, byId["persona-average"], {
    isStopped: () => calls >= 2,
    onStep: () => { calls += 1; },
  });
  assert.equal(stopped.ok, false);
  assert.equal(stopped.stopped, true);
  assert.equal(calls, 2, "the runner kept going after the stop");
  // The stop above came from the hook, so the screen is still open here; the
  // UI's Stop button abandons it. Abandon it the same way and confirm the
  // run left nothing scored.
  assert.equal(app.abandonScreen().ok, true);
  assert.equal(app.currentScreen(), null);
  assert.equal(app.getState().summaries.length, 0);
});

test("demo mode: two demos can run back to back", async () => {
  const app = freshApp();
  const first = await runDemoScreen(app, byId["persona-weak"]);
  assert.equal(first.recommendation, "No");
  const second = await runDemoScreen(app, byId["persona-strong"]);
  assert.equal(second.recommendation, "Strong yes");
  assert.equal(app.getState().summaries.length, 2);
});

test("demo mode: saved summary is labelled demo-calibration, never an LLM verdict", async () => {
  const app = freshApp();
  const summary = await runDemoScreen(app, byId["persona-strong"]);
  assert.equal(summary.scoredBy, "demo-calibration");
  assert.match(summary.scoredByNote, /not an LLM judgement/);
  assert.match(summary.scoredByNote, /human calibration drafts/);
  // The dashboard shows that note on the card.
  const card = app.summaryCard(app.screens.find((s) => s.id === summary.screenId));
  assert.ok(JSON.stringify(card).includes("not an LLM judgement"));
});
