// Demo-flow tests for ScreenRoom: the DEMO_SCRIPT path end to end in Node.
// Role Q&A through the front agent, a complete 5-question screen with mock
// answers, the rubric-scored summary (Strong yes / Yes / No thresholds),
// book_screen with its confirm dialog, and the peer leg's consent card and
// wiring. No live LLM calls, no real keys, no browser: the model is scripted
// and the page is the stub document. Run: node --test tests/demo-flow.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { dispatchToolCall, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { computeSummary } from "../data.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "screenroom";
const BASE = "https://screenroom-5br.pages.dev"; // the live ScreenRoom origin (Cloudflare Pages)
const PEER_ORIGIN = "https://tidewhistle-guesthouse.pages.dev"; // the live Tidewhistle guesthouse origin
const PEER_NETWORK = "https://tidewhistle-guesthouse.pages.dev/tidewhistle_guesthouse";

globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
globalThis.Option = StubOption;
const { registerActions } = await import("../site-actions.js");
const { AssistantMount } = await import("../site.js");
const { App } = await import("../script.js");

const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
const network = new AgentNetwork(config, NETWORK_NAME);
const hocon = await readFile(new URL("../screenroom.hocon", import.meta.url), "utf8");

async function registry() {
  const reg = new ActionRegistry();
  await registerActions({ register: reg.register.bind(reg, { base: BASE, network: NETWORK_NAME }) });
  return reg;
}
function scope() { return { base: BASE, network: NETWORK_NAME }; }
async function approve() { return true; }
function context(model, confirm) {
  return {
    network, manifest, actions: null, baseOrigin: BASE, displayOrigin: new URL(BASE).host,
    trace: new TraceBus(), isTop: true, frontMan: network.findFrontMan(), history: [],
    llm: model, confirmWebsiteActions: confirm,
  };
}
async function readState(reg) {
  const ref = [...reg.catalog(scope())].find((e) => e.name === "get_screenroom_state").ref;
  const plan = reg.prepare({ kind: "action", action: ref, arguments: {} });
  return (await reg.execute(plan, approve, "demo-flow-read"))[0].result;
}
function refOf(reg, name) {
  return [...reg.catalog(scope())].find((e) => e.name === name).ref;
}
async function execute(reg, name, args, confirm = approve) {
  const plan = reg.prepare({ kind: "action", action: refOf(reg, name), arguments: args });
  return (await reg.execute(plan, confirm, `demo-flow-${name}`))[0].result;
}
// A clean page: discard any screen a previous test left in progress.
function resetPage() {
  if (App.page.currentScreen() !== null) App.page.abandonScreen();
}

// The demo candidate's answers, from DEMO_SCRIPT.md (one or two sentences each).
const ALEX_ANSWERS = [
  "I built a RAG product search assistant from zero to one at ShopLane. The hardest trade-off was latency versus recall: a bigger reranker lifted recall at ten by eight points but pushed p95 latency from 180 to 420 milliseconds, over our 250 budget, so we shipped a distilled model.",
  "Two stages: embeddings for recall over the ten-million-item catalog, then a cross-encoder reranks the top 200. I measure with a labelled set of 2,000 queries and track recall at ten and p95 latency separately.",
  "A fixed golden set of 500 prompts runs on every model change, plus a five percent live holdout. I ship only when offline evals and the holdout agree; if they disagree I trust the holdout and dig into the failing slice.",
  "Answer quality dropped after a prompt change. I compared the failing slice against the golden set, found the new prompt truncated long product descriptions, rolled back in twenty minutes, and added a monitor on truncation rate.",
  "I want this role because it is shipping LLM products end to end, not just notebooks. In the first three months I want to own retrieval quality: the golden set, the latency budget, and one measurable win on recall.",
];

test("demo flow: role Q&A answers from the read tool only", async () => {
  const reg = await registry();
  const model = new ScriptedModel([
    { tool: "website_get_screenroom_state", arguments: {} },
    { text: "The Applied AI Engineer builds and ships LLM product features end to end: retrieval, evals, guardrails and production serving. The screen checks whether you have actually shipped LLM products, can reason about retrieval and evals, and can communicate clearly under time pressure." },
  ]);
  const ctx = context(model, approve);
  ctx.actions = reg;
  const result = await runAgent(ctx, ctx.frontMan, "What does the Applied AI Engineer role involve, and what does the screen check?", null, []);
  assert.ok(model.toolNames(0).includes("website_get_screenroom_state"));
  const state = model.toolResults(1)[0].result;
  const role = state.roles.find((r) => r.id === "applied-ai-engineer");
  assert.equal(role.title, "Applied AI Engineer");
  assert.ok(role.mustHaves.some((m) => /retrieval/i.test(m)), "the JD the agent read must name retrieval");
  assert.equal(state.questions.length, 5);
  assert.equal(state.rubric.dimensions.length, 4);
  assert.match(result.text, /retrieval/i);
  assert.match(result.text, /evals/i);
});

test("demo flow: full screen, rubric summary, read-back (Alex Chen, Strong yes)", async () => {
  const reg = await registry();
  resetPage();
  const start = await execute(reg, "start_screen", { candidateName: "Alex Chen", roleId: "applied-ai-engineer" });
  assert.equal(start.ok, true, start.reason);
  assert.equal(start.nextQuestion.number, 1);
  let version = start.version;
  let res = null;
  for (let i = 0; i < ALEX_ANSWERS.length; i++) {
    res = await execute(reg, "submit_answer", { answer: ALEX_ANSWERS[i], expectedVersion: version });
    assert.equal(res.ok, true, res.reason);
    version = res.version;
    if (i < 4) assert.equal(res.nextQuestion.number, i + 2);
  }
  assert.equal(res.done, true);
  assert.equal(res.readyToScore, true);
  // Answers are stored exactly as given: the agent never paraphrases.
  const stored = App.page.currentScreen();
  assert.deepEqual(stored.answers.map((a) => a.transcript), ALEX_ANSWERS);
  const saved = await execute(reg, "save_screen_summary", {
    screenId: start.screen.id,
    scores: { technical_depth: 5, problem_solving: 4, communication: 5, motivation_fit: 5 },
    justifications: {
      technical_depth: "Named a measured latency-vs-recall trade-off with numbers.",
      problem_solving: "Two-stage retrieval with a measurement plan.",
      communication: "Crisp and structured, context-decision-result.",
      motivation_fit: "Named this product and what to own in three months.",
    },
  });
  assert.equal(saved.ok, true, saved.reason);
  assert.equal(saved.summary.overallScore, 4.8);
  assert.equal(saved.summary.recommendation, "Strong yes");
  assert.equal(saved.summary.nextStepQuestions.length, 2);
  const readBack = await execute(reg, "get_screen_summary", { candidateName: "Alex Chen" });
  assert.equal(readBack.ok, true);
  assert.equal(readBack.summary.recommendation, "Strong yes");
  assert.equal(readBack.summary.overallScore, 4.8);
});

test("demo flow: recommendation thresholds — 4.0 Strong yes, 3.0 Yes, below No", () => {
  // Overall is the mean of the four integer dimension scores, rounded to 1 dp.
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 4, communication: 4, motivation_fit: 4 }).recommendation, "Strong yes");
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 4, communication: 4, motivation_fit: 4 }).overallScore, 4.0);
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 4, communication: 4, motivation_fit: 3 }).recommendation, "Yes");
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 4, communication: 4, motivation_fit: 3 }).overallScore, 3.8);
  assert.equal(computeSummary({ technical_depth: 3, problem_solving: 3, communication: 3, motivation_fit: 3 }).recommendation, "Yes");
  assert.equal(computeSummary({ technical_depth: 3, problem_solving: 3, communication: 3, motivation_fit: 3 }).overallScore, 3.0);
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 3, communication: 2, motivation_fit: 2 }).recommendation, "No");
  assert.equal(computeSummary({ technical_depth: 4, problem_solving: 3, communication: 2, motivation_fit: 2 }).overallScore, 2.8);
});

test("demo flow: book_screen confirms in the dialog, stores the booking, refuses stale and double bookings", async () => {
  const reg = await registry();
  resetPage();
  const before = await readState(reg);
  const slot = before.slotsAvailable[0];
  const args = { candidateName: "Alex Chen", roleId: "applied-ai-engineer", slotId: slot.id, expectedVersion: before.version };
  // The dialog shows the real call before anything changes.
  const content = AssistantMount.dialogContent({ action: "book_screen", origin: BASE, effect: "irreversible", arguments: args });
  assert.equal(content.refusal, undefined);
  assert.equal(content.details.Candidate, "Alex Chen");
  assert.equal(content.details.Role, "Applied AI Engineer");
  assert.ok(content.details.When.includes(slot.date));
  // Confirm through the dialog itself, as a visitor clicking the button would.
  AssistantMount.defaultReview = approve;
  document.provide("#ns-input", [new StubElement("textarea")]);
  const answerP = AssistantMount.review([{ action: "book_screen", origin: BASE, effect: "irreversible", arguments: args }]);
  const dialog = document.body.children.at(-1);
  assert.equal(dialog?.open, true);
  const words = AssistantMount.DIALOGS.book_screen;
  let confirmed = null;
  for (const button of dialog.querySelectorAll("button")) {
    if (button.textContent === words.confirm) { button.dispatch("click"); confirmed = await answerP; }
  }
  assert.equal(confirmed, true, "the dialog's confirm button must confirm");
  // The same call, approved, stores the booking with a reference.
  const booked = await execute(reg, "book_screen", args);
  assert.equal(booked.ok, true, booked.reason);
  assert.ok(booked.booking.id.startsWith("BK-"));
  const after = await readState(reg);
  assert.equal(after.bookings.length, before.bookings.length + 1);
  assert.ok(!after.slotsAvailable.some((s) => s.id === slot.id), "the booked slot is still listed as free");
  // A stale version is refused and changes nothing.
  const stale = await execute(reg, "book_screen", { ...args, slotId: after.slotsAvailable[0].id, expectedVersion: before.version });
  assert.equal(stale.ok, false);
  // Booking the same slot again is refused too.
  const twice = await execute(reg, "book_screen", { ...args, expectedVersion: after.version });
  assert.equal(twice.ok, false);
  assert.deepEqual((await readState(reg)).bookings, after.bookings);
});

test("demo flow: peer leg wiring — closed peer policy, consent card, dates-only request", async () => {
  // The manifest lets the runtime call exactly one peer origin, and no other.
  assert.deepEqual(manifest.allowed_peers, [PEER_ORIGIN]);
  assert.equal(manifest.peer_policy.mode, "closed");
  // The network names the guesthouse tool and the hocon labels it for the card.
  const front = network.getAgentSpec(network.findFrontMan());
  assert.ok((front.tools || []).some((ref) => String(ref) === PEER_NETWORK), "the front agent has no partner tool for Tidewhistle");
  assert.ok(hocon.includes(`"${PEER_NETWORK}": "Tidewhistle Guesthouse"`));
  // The request the scheduler would send: exact dates + headcount only, under
  // the 140 characters the consent card shows. No names, emails, phone numbers
  // or booking codes ever cross to the partner.
  const request = "What rooms are free Dec 18-20 for 1 guest, and what do they cost?";
  assert.ok(request.length <= 140, `request is ${request.length} chars, more than the card shows`);
  assert.ok(!/alex|chen|@|\+?\d[\d -]{7,}|BK-|SCR-/i.test(request), "the request leaks personal data");
  // The consent card gets focus while it waits, and the answer comes back as given.
  const card = new StubElement("div");
  const title = new StubElement("div");
  title.textContent = "Contact Tidewhistle Guesthouse on your behalf?";
  card.provide(".ns-consent-title", [title]);
  document.provide("#ns-msgs .ns-consent", [card]);
  document.provide("#ns-input", [new StubElement("textarea")]);
  let resolveCard;
  AssistantMount.defaultConsent = () => new Promise((res) => { resolveCard = res; });
  const consentP = AssistantMount.consent({
    kind: "network",
    peerLabel: "Tidewhistle Guesthouse",
    peerOrigin: "tidewhistle-guesthouse.pages.dev",
    requestText: request,
  });
  assert.equal(title.focused, true, "consent() did not move focus to the card while it waits");
  resolveCard("allow");
  assert.equal(await consentP, "allow");
});
