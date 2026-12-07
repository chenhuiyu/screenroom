// llm-interviewer.test.mjs — the real LLM interviewer for the page-level flows.
// Stub client only, fake keys only ("otk_FAKE" / "AQ.__fake__" — obviously not
// real). No live calls, no network, no real keys. Run: node --test tests/llm-interviewer.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { allQuestions } from "../data.js";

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
const sessionStore = makeStorage();
globalThis.sessionStorage = sessionStore;

const { App } = await import("../script.js");
const {
  resolveLlmSetup,
  buildInterviewerFromTab,
  createInterviewer,
  createSiteRouterClient,
  toGenerateContent,
} = await import("../llm-interviewer.js");
const { runDemoScreen } = await import("../demo-mode.js");
const { createFairLlmStubClient } = await import("../evals/fair-llm-stub.mjs");

const OTARI_ROUTER = "https://api.otari.ai/api/v1";
const GEMINI_ROUTER = "https://generativelanguage.googleapis.com/v1beta/openai";
const FAKE_OTARI_KEY = "otk_FAKE";
const FAKE_GEMINI_KEY = "AQ.__fake__";
const MANIFEST = { llm_router: { base_url: OTARI_ROUTER } };

/** A stub client: handler(messages) returns { content } or throws. */
function stubClient(handler) {
  return {
    calls: [],
    async chat({ model, messages }) {
      this.calls.push({ model, messages });
      return handler(messages);
    },
  };
}

function userText(messages) {
  return messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
}

function freshApp() {
  const app = new App();
  app.resetDemo();
  return app;
}

function startFiveAnswerScreen(app) {
  const answers = [
    "We built a support copilot from zero to one. The hardest trade-off was latency versus answer quality: we chose a smaller model with retrieval, which cut p95 from 4.2s to 1.1s.",
    "I would use a two-stage design: embeddings for recall over ten million items, then a cross-encoder reranker. We measured recall@10 at 0.91 in the last launch.",
    "We gate every model version on a held-out eval set of 500 cases and only ship when accuracy improves by at least 2 points with no regression on the safety slice.",
    "A model got worse after a deploy: p95 doubled. I traced it to a stale embedding cache, rolled back, and added a monitor on embedding freshness.",
    "I want this role because shipping LLM products is the work I enjoy, and in the first three months I want to own the eval harness.",
  ];
  const started = app.startScreen({ candidateName: "Test Candidate", roleId: "applied-ai-engineer" });
  assert.equal(started.ok, true, started.reason);
  for (const answer of answers) {
    const submitted = app.submitAnswer({ answer, expectedVersion: app.version });
    assert.equal(submitted.ok, true, submitted.reason);
  }
  return app.currentScreen();
}

/** Score stub: canned per-question scores with evidence quoted from the answers. */
function scoringStubClient({ failQuestion = null } = {}) {
  const byFragment = [
    ["zero to one", { technical_depth: 4, communication: 5 }, { technical_depth: "cut p95 from 4.2s to 1.1s", communication: "we chose a smaller model with retrieval" }],
    ["ten million", { technical_depth: 3, problem_solving: 4 }, { technical_depth: "embeddings for recall", problem_solving: "recall@10 at 0.91" }],
    ["evals to decide", { technical_depth: 5, problem_solving: 3 }, { technical_depth: "held-out eval set of 500 cases", problem_solving: "accuracy improves by at least 2 points" }],
    ["worse in production", { problem_solving: 4, communication: 4 }, { problem_solving: "traced it to a stale embedding cache", communication: "rolled back, and added a monitor" }],
    ["why this role", { motivation_fit: 5 }, { motivation_fit: "in the first three months I want to own the eval harness" }],
  ];
  return stubClient((messages) => {
    const text = userText(messages);
    for (const [fragment, scores, evidence] of byFragment) {
      if (text.includes(fragment)) {
        if (failQuestion === fragment) throw new Error("simulated LLM outage");
        const justifications = Object.fromEntries(
          Object.keys(scores).map((dim) => [dim, `Scored ${scores[dim]}/5 from the quoted evidence.`]),
        );
        return { content: JSON.stringify({ scores, evidence, justifications }) };
      }
    }
    throw new Error(`stub has no scores for this question: ${text.slice(0, 80)}`);
  });
}

// ---- resolveLlmSetup -------------------------------------------------------

test("setup: Gemini router + no model -> gemini-3.5-flash-lite, Google AI Studio", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_GEMINI_KEY, router: GEMINI_ROUTER, model: "" },
    manifest: MANIFEST,
  });
  assert.equal(setup.available, true);
  assert.equal(setup.baseUrl, GEMINI_ROUTER);
  assert.equal(setup.model, "gemini-3.5-flash-lite");
  assert.equal(setup.providerLabel, "Google AI Studio");
  assert.equal("key" in setup, false, "the key must never be returned");
});

test("setup: Otari default from the manifest when the tab has no router or model", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_OTARI_KEY, router: "", model: "" },
    manifest: MANIFEST,
  });
  assert.equal(setup.available, true);
  assert.equal(setup.baseUrl, OTARI_ROUTER);
  assert.equal(setup.model, "alibaba/qwen3.8-flash");
  assert.equal(setup.providerLabel, "Otari");
});

test("setup: no key -> not available; placeholder demo key -> not available", () => {
  assert.equal(resolveLlmSetup({ tabSetup: { key: "", router: OTARI_ROUTER, model: "" }, manifest: MANIFEST }).available, false);
  assert.equal(resolveLlmSetup({ tabSetup: { key: "demo", router: OTARI_ROUTER, model: "" }, manifest: MANIFEST }).available, false);
  assert.equal(resolveLlmSetup({ tabSetup: {}, manifest: MANIFEST }).available, false);
});

test("setup: tab router overrides the manifest; tab model wins over the default", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_OTARI_KEY, router: "https://eu.api.otari.ai/api/v1", model: "openai/gpt-oss-120b" },
    manifest: MANIFEST,
  });
  assert.equal(setup.baseUrl, "https://eu.api.otari.ai/api/v1");
  assert.equal(setup.model, "openai/gpt-oss-120b");
  assert.equal(setup.providerLabel, "Otari EU");
});

test("setup: unknown router host is labelled with the host itself", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_OTARI_KEY, router: "https://llm.example.com/v1", model: "" },
    manifest: null,
  });
  assert.equal(setup.available, true);
  assert.equal(setup.providerLabel, "llm.example.com");
  assert.equal(setup.model, "alibaba/qwen3.8-flash");
});

// ---- site demo router channel ----------------------------------------------

const SITE_ROUTER_URL = "https://screenroom-5br.pages.dev/api/llm";
const SITE_MANIFEST = {
  llm_router: {
    base_url: SITE_ROUTER_URL,
    byok_router: OTARI_ROUTER,
    publisher_funded: true,
    mock: false,
  },
};

test("setup: publisher-funded manifest + no key -> site channel, gemini-3.5-flash-lite", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: "", router: "", model: "" },
    manifest: SITE_MANIFEST,
  });
  assert.equal(setup.available, true);
  assert.equal(setup.channel, "site");
  assert.equal(setup.channelLabel, "Site demo router (shared, limited quota)");
  assert.equal(setup.baseUrl, SITE_ROUTER_URL);
  assert.equal(setup.model, "gemini-3.5-flash-lite");
  assert.equal(setup.providerLabel, "Site demo router");
  assert.equal("key" in setup, false, "the key must never be returned");
});

test("setup: manifest unreadable + no key -> site channel on the same-origin endpoint", () => {
  const setup = resolveLlmSetup({ tabSetup: {}, manifest: null });
  assert.equal(setup.available, true);
  assert.equal(setup.channel, "site");
  assert.equal(setup.baseUrl, "/api/llm");
  assert.equal(setup.model, "gemini-3.5-flash-lite");
});

test("setup: key + site-router tab router -> upgraded to the manifest byok_router", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_GEMINI_KEY, router: SITE_ROUTER_URL, model: "" },
    manifest: SITE_MANIFEST,
  });
  assert.equal(setup.available, true);
  assert.equal(setup.channel, "byok");
  assert.equal(setup.baseUrl, OTARI_ROUTER, "a visitor key must never be sent to the site router");
  assert.equal(setup.channelLabel, "Your key (Otari)");
});

test("setup: key + no router + publisher-funded manifest -> byok_router, not the site router", () => {
  const setup = resolveLlmSetup({
    tabSetup: { key: FAKE_GEMINI_KEY, router: "", model: "" },
    manifest: SITE_MANIFEST,
  });
  assert.equal(setup.baseUrl, OTARI_ROUTER);
  assert.equal(setup.channel, "byok");
});

test("toGenerateContent: system becomes systemInstruction, assistant becomes model", () => {
  const body = toGenerateContent({
    messages: [
      { role: "system", content: "Score strictly." },
      { role: "user", content: "Question?" },
      { role: "assistant", content: "Earlier." },
      { role: "user", content: "Answer." },
    ],
  });
  assert.deepEqual(body.systemInstruction, { parts: [{ text: "Score strictly." }] });
  assert.deepEqual(
    body.contents.map((c) => c.role),
    ["user", "model", "user"],
  );
  assert.equal(body.generationConfig.temperature, 0.2);
  assert.equal("model" in body, false, "the model is fixed server-side, not sent by the client");
});

test("createSiteRouterClient: posts generateContent to /api/llm, returns the joined text; a 429 throws with the quota hint", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: "scored" }, { text: "!" }] } }] }),
    };
  };
  const client = createSiteRouterClient({ fetchImpl });
  const result = await client.chat({
    model: "gemini-3.5-flash-lite",
    messages: [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ],
  });
  assert.equal(result.content, "scored!");
  assert.equal(calls[0].url, "/api/llm");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(JSON.stringify(calls[0]).includes("AIza"), false, "no key material in the request");

  const failing = createSiteRouterClient({
    fetchImpl: async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: "The site demo router's daily quota is used up." }),
    }),
  });
  await assert.rejects(
    () => failing.chat({ model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: "u" }] }),
    /HTTP 429.*Add your own key/,
  );
});

// ---- buildInterviewerFromTab ----------------------------------------------

test("buildInterviewerFromTab: fake tab key + manifest -> interviewer; no key -> null", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => MANIFEST });
  try {
    sessionStore.setItem("nsweb-byok-tab-key", FAKE_OTARI_KEY);
    sessionStore.setItem("nsweb-byok-router", "");
    sessionStore.setItem("nsweb-byok-model", "");
    const built = await buildInterviewerFromTab();
    assert.ok(built, "expected an interviewer with a fake key");
    assert.equal(built.setup.model, "alibaba/qwen3.8-flash");
    assert.equal(built.setup.providerLabel, "Otari");
    assert.equal(built.setup.baseUrl, OTARI_ROUTER);
    assert.equal("key" in built.setup, false, "the key must never be stored on the interviewer");

    sessionStore.setItem("nsweb-byok-tab-key", "");
    assert.equal(await buildInterviewerFromTab(), null, "no key must give null, not a client");
  } finally {
    globalThis.fetch = realFetch;
    sessionStore.removeItem("nsweb-byok-tab-key");
    sessionStore.removeItem("nsweb-byok-router");
    sessionStore.removeItem("nsweb-byok-model");
  }
});

test("buildInterviewerFromTab: no key + publisher-funded manifest -> site interviewer that posts to /api/llm", async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (String(url).includes("agent-manifest.json")) {
      return { ok: true, json: async () => SITE_MANIFEST };
    }
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "not json" }] } }] }) };
  };
  try {
    sessionStore.setItem("nsweb-byok-tab-key", "");
    sessionStore.setItem("nsweb-byok-router", "");
    sessionStore.setItem("nsweb-byok-model", "");
    const built = await buildInterviewerFromTab();
    assert.ok(built, "expected a site-router interviewer with no key");
    assert.equal(built.setup.channel, "site");
    assert.equal(built.setup.channelLabel, "Site demo router (shared, limited quota)");
    assert.equal(built.setup.model, "gemini-3.5-flash-lite");
    assert.equal("key" in built.setup, false, "the key must never be stored on the interviewer");
    // One call through it: askFollowUp posts generateContent to /api/llm.
    // The stub returns non-JSON text, so the follow-up is skipped — but the
    // call itself must have gone to the same-origin site router.
    const questions = allQuestions();
    const result = await built.askFollowUp({
      question: questions[0],
      answer: "We chose a smaller model.",
      rubricDims: questions[0].rubric,
    });
    assert.equal(result.needed, false);
    const llmCall = calls.find((c) => String(c.url) === "/api/llm");
    assert.ok(llmCall, "expected a POST to the same-origin site router");
    assert.equal(llmCall.init.method, "POST");
    const body = JSON.parse(llmCall.init.body);
    assert.ok(Array.isArray(body.contents), "generateContent shape");
    assert.equal(body.generationConfig.temperature, 0.2);
    assert.equal(JSON.stringify(llmCall.init).includes("otk_"), false, "no key material in the request");
  } finally {
    globalThis.fetch = realFetch;
    sessionStore.removeItem("nsweb-byok-tab-key");
    sessionStore.removeItem("nsweb-byok-router");
    sessionStore.removeItem("nsweb-byok-model");
  }
});

// ---- askFollowUp -----------------------------------------------------------

test("askFollowUp: thin answer -> one follow-up grounded in the thin part", async () => {
  const client = stubClient(() =>
    ({ content: JSON.stringify({ needed: true, followUp: "What did you measure to know that trade-off was the right call?", reason: "The answer says 'we chose a smaller model' but never says what was measured." }) }),
  );
  const interviewer = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash" } });
  const questions = allQuestions();
  const result = await interviewer.askFollowUp({
    question: questions[0],
    answer: "We chose a smaller model.",
    rubricDims: questions[0].rubric,
  });
  assert.equal(result.needed, true);
  assert.equal(result.followUp, "What did you measure to know that trade-off was the right call?");
  assert.match(result.reason, /never says what was measured/);
});

test("askFollowUp: specific answer -> not needed", async () => {
  const client = stubClient(() =>
    ({ content: JSON.stringify({ needed: false, followUp: null, reason: "The answer names the trade-off, the measurement and the result." }) }),
  );
  const interviewer = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash" } });
  const result = await interviewer.askFollowUp({
    question: allQuestions()[0],
    answer: "We chose a smaller model with retrieval, which cut p95 from 4.2s to 1.1s.",
    rubricDims: allQuestions()[0].rubric,
  });
  assert.equal(result.needed, false);
  assert.equal(result.followUp, null);
});

test("askFollowUp: LLM error or bad JSON -> skipped, never throws", async () => {
  const throwing = createInterviewer({
    client: stubClient(() => { throw new Error("network down"); }),
    setup: { model: "alibaba/qwen3.8-flash" },
  });
  const badJson = createInterviewer({
    client: stubClient(() => ({ content: "not json at all" })),
    setup: { model: "alibaba/qwen3.8-flash" },
  });
  for (const interviewer of [throwing, badJson]) {
    const result = await interviewer.askFollowUp({
      question: allQuestions()[0],
      answer: "Something thin.",
      rubricDims: allQuestions()[0].rubric,
    });
    assert.deepEqual(result, { needed: false, followUp: null, reason: "follow-up skipped (LLM error)", error: true });
  }
});

// ---- scoreAnswer -----------------------------------------------------------

test("scoreAnswer: scores only the question's dimensions, with evidence and source llm", async () => {
  const interviewer = createInterviewer({ client: scoringStubClient(), setup: { model: "alibaba/qwen3.8-flash" } });
  const questions = allQuestions();
  const result = await interviewer.scoreAnswer({
    question: questions[0],
    answer: "We built a support copilot from zero to one. The hardest trade-off was latency versus answer quality: we chose a smaller model with retrieval, which cut p95 from 4.2s to 1.1s.",
  });
  assert.deepEqual(Object.keys(result.scores).sort(), ["communication", "technical_depth"]);
  assert.equal(result.scores.technical_depth, 4);
  assert.equal(result.scores.communication, 5);
  assert.equal(result.evidence.technical_depth, "cut p95 from 4.2s to 1.1s");
  assert.equal(result.source, "llm");
  assert.equal(typeof result.justifications.technical_depth, "string");
});

test("scoreAnswer: bad score rejected -> throws", async () => {
  const interviewer = createInterviewer({
    client: stubClient(() =>
      ({ content: JSON.stringify({ scores: { technical_depth: 7, communication: 3 }, evidence: {}, justifications: {} }) }),
    ),
    setup: { model: "alibaba/qwen3.8-flash" },
  });
  await assert.rejects(
    () => interviewer.scoreAnswer({ question: allQuestions()[0], answer: "An answer with numbers 42." }),
    /invalid score for Technical depth/,
  );
});

test("scoreAnswer: evidence quote not in the answer -> dropped and noted", async () => {
  const interviewer = createInterviewer({
    client: stubClient(() =>
      ({ content: JSON.stringify({
        scores: { technical_depth: 4, communication: 3 },
        evidence: { technical_depth: "a claim the candidate never made", communication: "we chose a smaller model" },
        justifications: { technical_depth: "Precise reasoning.", communication: "Clear enough." },
      }) }),
    ),
    setup: { model: "alibaba/qwen3.8-flash" },
  });
  const result = await interviewer.scoreAnswer({
    question: allQuestions()[0],
    answer: "We chose a smaller model with retrieval.",
  });
  assert.equal(result.scores.technical_depth, 4, "the score stands; only the quote is dropped");
  assert.equal(result.evidence.technical_depth, "");
  assert.match(result.justifications.technical_depth, /Evidence quote dropped/);
  assert.equal(result.evidence.communication, "we chose a smaller model");
});

test("scoreAnswer: invalid JSON -> throws (caller falls back)", async () => {
  const interviewer = createInterviewer({
    client: stubClient(() => ({ content: "```json\n{not json\n```" })),
    setup: { model: "alibaba/qwen3.8-flash" },
  });
  await assert.rejects(
    () => interviewer.scoreAnswer({ question: allQuestions()[0], answer: "Some answer." }),
    /did not return valid JSON/,
  );
});

test("scoreAnswer: a follow-up answer counts — evidence quoted from it is kept, and the prompt says to ignore empty/evasive/off-topic ones", async () => {
  const client = stubClient((messages) => {
    const text = userText(messages);
    assert.match(text, /Candidate's follow-up answer:/, "the follow-up answer must reach the scoring prompt");
    assert.match(text, /ignore it where it is empty, evasive, or off-topic/, "the prompt must tell the model when to ignore a follow-up answer");
    return { content: JSON.stringify({
      scores: { technical_depth: 3, problem_solving: 3 },
      evidence: { technical_depth: "check task accuracy on the golden set", problem_solving: "trading a little coverage for faster answers" },
      justifications: { technical_depth: "The follow-up names the metrics.", problem_solving: "The follow-up names the trade-off." },
    }) };
  });
  const interviewer = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash" } });
  const result = await interviewer.scoreAnswer({
    question: allQuestions()[2],
    answer: "I would test the new model and see if it feels better before shipping.",
    followUp: { question: "What specific metrics are in your test set?", answer: "I would check task accuracy on the golden set, trading a little coverage for faster answers." },
  });
  assert.deepEqual(result.scores, { technical_depth: 3, problem_solving: 3 });
  assert.equal(result.evidence.technical_depth, "check task accuracy on the golden set", "a quote from the follow-up answer must survive the quote check");
  assert.equal(result.evidence.problem_solving, "trading a little coverage for faster answers");
  assert.doesNotMatch(result.justifications.technical_depth, /Evidence quote dropped/);
  assert.doesNotMatch(result.justifications.problem_solving, /Evidence quote dropped/);
});

test("scoreAnswer: an empty follow-up answer adds no follow-up block", async () => {
  const seen = [];
  const client = stubClient((messages) => {
    seen.push(userText(messages));
    return { content: JSON.stringify({
      scores: { technical_depth: 3, communication: 3 },
      evidence: { technical_depth: "we chose a smaller model", communication: "we chose a smaller model" },
      justifications: { technical_depth: "Ok.", communication: "Ok." },
    }) };
  });
  const interviewer = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash" } });
  await interviewer.scoreAnswer({
    question: allQuestions()[0],
    answer: "We chose a smaller model with retrieval.",
    followUp: { question: "What did you measure?", answer: "   " },
  });
  assert.doesNotMatch(seen[0], /Candidate's follow-up answer:/, "nothing was actually answered, so there is nothing to score");
});

// ---- scoreScreen -----------------------------------------------------------

test("scoreScreen: aggregates per-dimension means, rounds, saves as llm-rubric", async () => {
  const app = freshApp();
  const screen = startFiveAnswerScreen(app);
  const events = [];
  const interviewer = createInterviewer({ client: scoringStubClient(), setup: { model: "alibaba/qwen3.8-flash", baseUrl: OTARI_ROUTER, providerLabel: "Otari" } });
  const summary = await interviewer.scoreScreen({ app, screen, onActivity: (kind, label, detail) => events.push({ kind, label, detail }) });
  assert.equal(summary.ok, undefined, "a successful scoreScreen returns the summary, not a refusal");
  assert.equal(summary.scoredBy, "llm-rubric");
  assert.match(summary.scoredByNote, /scored by alibaba\/qwen3\.8-flash against the published rubric/);
  assert.match(summary.scoredByNote, /Not a hiring decision/);
  // technical_depth (4+3+5)/3 = 4.0; problem_solving (4+3+4)/3 = 3.67 -> 4;
  // communication (5+4)/2 = 4.5 -> 5; motivation_fit 5. Overall 4.5 -> Strong yes.
  assert.equal(summary.dimensionScores.technical_depth.score, 4);
  assert.equal(summary.dimensionScores.problem_solving.score, 4);
  assert.equal(summary.dimensionScores.communication.score, 5);
  assert.equal(summary.dimensionScores.motivation_fit.score, 5);
  assert.equal(summary.overallScore, 4.5);
  assert.equal(summary.recommendation, "Strong yes");
  assert.match(summary.justifications.technical_depth, /cut p95 from 4\.2s to 1\.1s/);
  assert.equal(app.currentScreen(), null, "the screen is closed after scoring");
  const readBack = app.getScreenSummary({ candidateName: "Test Candidate" });
  assert.equal(readBack.ok, true);
  assert.equal(readBack.summary.scoredBy, "llm-rubric");
  // Activity: one llm-call start + done per answer, one score event per dimension.
  assert.equal(events.filter((e) => e.kind === "llm-call").length, 10);
  assert.equal(events.filter((e) => e.kind === "score").length, 9);
  assert.ok(events.some((e) => e.kind === "score" && e.label.includes("Technical depth: 4/5")));
});

test("scoreScreen: LLM failure on one answer falls back to heuristic for that answer only", async () => {
  const app = freshApp();
  const screen = startFiveAnswerScreen(app);
  const events = [];
  const interviewer = createInterviewer({ client: scoringStubClient({ failQuestion: "evals to decide" }), setup: { model: "alibaba/qwen3.8-flash" } });
  const summary = await interviewer.scoreScreen({ app, screen, onActivity: (kind, label, detail) => events.push({ kind, label, detail }) });
  assert.equal(summary.scoredBy, "llm-rubric", "the screen is still scored, not left unscored");
  assert.equal(summary.recommendation, "Strong yes");
  assert.match(summary.justifications.technical_depth, /Heuristic fallback/);
  assert.match(summary.justifications.problem_solving, /Heuristic fallback/);
  assert.doesNotMatch(summary.justifications.communication, /Heuristic fallback/);
  assert.doesNotMatch(summary.justifications.motivation_fit, /Heuristic fallback/);
  assert.ok(events.some((e) => e.kind === "error" && e.label.includes("q3_evals")), "the fallback is logged as an error event");
  assert.equal(app.getScreenSummary({ candidateName: "Test Candidate" }).ok, true);
});

test("scoreScreen: partial perAnswerScores — missing answers are scored fresh", async () => {
  const app = freshApp();
  const screen = startFiveAnswerScreen(app);
  const events = [];
  // A stub that scores 1 everywhere: it must only ever be called for the
  // one answer with no per-question score (q5_motivation).
  const client = stubClient((messages) => {
    const text = userText(messages);
    const answerMatch = text.match(/Candidate's answer:\n"([\s\S]*?)"\n/);
    const answer = answerMatch ? answerMatch[1] : "";
    const dims = [...text.matchAll(/^- (\w+) \(/gm)].map((m) => m[1]);
    return { content: JSON.stringify({
      scores: Object.fromEntries(dims.map((d) => [d, 1])),
      evidence: Object.fromEntries(dims.map((d) => [d, answer.slice(0, 25)])),
      justifications: Object.fromEntries(dims.map((d) => [d, "Scored 1/5."])),
    }) };
  });
  const interviewer = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash" } });
  // Reused per-question scores for four answers (evidence quoted from the
  // recorded answers, as scoreAnswer returns); q5_motivation is missing.
  const perAnswerScores = {
    q1_build_0_to_1: { scores: { technical_depth: 5, communication: 5 }, evidence: { technical_depth: "cut p95 from 4.2s to 1.1s", communication: "we chose a smaller model with retrieval" }, justifications: { technical_depth: "Precise.", communication: "Clear." } },
    q2_retrieval: { scores: { technical_depth: 5, problem_solving: 5 }, evidence: { technical_depth: "embeddings for recall", problem_solving: "recall@10 at 0.91" }, justifications: { technical_depth: "Precise.", problem_solving: "Measured." } },
    q3_evals: { scores: { technical_depth: 5, problem_solving: 5 }, evidence: { technical_depth: "held-out eval set of 500 cases", problem_solving: "accuracy improves by at least 2 points" }, justifications: { technical_depth: "Gated.", problem_solving: "Gated." } },
    q4_production: { scores: { problem_solving: 5, communication: 5 }, evidence: { problem_solving: "traced it to a stale embedding cache", communication: "rolled back, and added a monitor" }, justifications: { problem_solving: "Traced.", communication: "Clear." } },
  };
  const summary = await interviewer.scoreScreen({ app, screen, perAnswerScores, onActivity: (kind, label, detail) => events.push({ kind, label, detail }) });
  assert.equal(client.calls.length, 1, "only the answer with no per-question score is scored fresh");
  assert.ok(userText(client.calls[0].messages).includes("why this role"), "the fresh call is q5_motivation");
  assert.equal(summary.dimensionScores.technical_depth.score, 5);
  assert.equal(summary.dimensionScores.problem_solving.score, 5);
  assert.equal(summary.dimensionScores.communication.score, 5);
  assert.equal(summary.dimensionScores.motivation_fit.score, 1, "q5 has no reused score, so the fresh 1 stands");
  assert.equal(summary.overallScore, 4);
  assert.equal(summary.recommendation, "Strong yes");
  assert.match(summary.justifications.technical_depth, /cut p95 from 4\.2s to 1\.1s/, "reused evidence is quoted in the justifications");
  assert.ok(events.some((e) => e.kind === "note" && e.label.includes("Reused q1_build_0_to_1 per-question LLM score")));
});

// ---- demo-mode LLM path ----------------------------------------------------

const DEMO_PERSONA = {
  id: "persona-test",
  name: "Test Persona (fictional)",
  label: "A test persona for the LLM demo path.",
  expected_recommendation: "Strong yes",
  answers: [
    { question_id: "q1_build_0_to_1", transcript: "Built a RAG support copilot from zero to one. The hardest trade-off was latency versus quality, and we cut p95 from 4.2 seconds to 1.1 seconds by caching embeddings.", score_draft: 3 },
    { question_id: "q2_retrieval", transcript: "Two stages: embeddings for recall across ten million items, then a cross-encoder reranker. We tracked recall at 10 and it reached 0.91.", score_draft: 3 },
    { question_id: "q3_evals", transcript: "Every version runs against a held-out eval set of 500 cases and ships only when accuracy improves by 2 points with no safety regression.", score_draft: 3 },
    { question_id: "q4_production", transcript: "After a deploy, p95 doubled. I traced it to a stale embedding cache, rolled back, and added a freshness monitor.", score_draft: 3 },
    { question_id: "q5_motivation", transcript: "I want this role because shipping LLM products is the work I enjoy, and in the first three months I want to own the eval harness.", score_draft: 3 },
  ],
};

/** Stub client for the demo path: 5s everywhere, one follow-up on Q1. */
function demoStubClient() {
  return stubClient((messages) => {
    const text = userText(messages);
    if (text.includes("too thin to judge")) {
      if (text.includes("zero to one")) {
        return { content: JSON.stringify({ needed: true, followUp: "What did you measure to know that trade-off was the right call?", reason: "The answer says 'we chose a smaller model' but never says what was measured." }) };
      }
      return { content: JSON.stringify({ needed: false, followUp: null, reason: "Specific enough to score." }) };
    }
    if (text.includes("Score this answer against ONLY")) {
      const answerMatch = text.match(/Candidate's answer:\n"([\s\S]*?)"\nRubric dimensions/);
      const answer = answerMatch ? answerMatch[1] : "";
      const dims = [...text.matchAll(/^- (\w+) \(/gm)].map((m) => m[1]);
      const scores = Object.fromEntries(dims.map((d) => [d, 5]));
      const evidence = Object.fromEntries(dims.map((d) => [d, answer.slice(0, 25)]));
      const justifications = Object.fromEntries(dims.map((d) => [d, "Clear and specific."]));
      return { content: JSON.stringify({ scores, evidence, justifications }) };
    }
    throw new Error("demo stub: unexpected prompt");
  });
}

test("demo mode with llm: verdict comes from LLM scores, follow-up is annotated, no answer fabricated", async () => {
  const app = freshApp();
  const steps = [];
  const llm = createInterviewer({ client: demoStubClient(), setup: { model: "alibaba/qwen3.8-flash", baseUrl: OTARI_ROUTER, providerLabel: "Otari" } });
  const summary = await runDemoScreen(app, DEMO_PERSONA, {
    llm,
    onStep: (step) => { steps.push(step); },
  });
  assert.equal(summary.ok, undefined);
  assert.equal(summary.recommendation, "Strong yes");
  assert.equal(summary.overallScore, 5);
  assert.equal(summary.scoredBy, "llm-rubric");
  assert.match(summary.scoredByNote, /scored by alibaba\/qwen3\.8-flash/);
  assert.equal(steps.length, 5);
  // The follow-up is shown as an annotation on Q1 only; no follow-up answer
  // is ever invented for the persona.
  assert.equal(steps[0].followUp, "What did you measure to know that trade-off was the right call?");
  for (const step of steps.slice(1)) assert.equal(step.followUp, null);
  for (const step of steps) {
    assert.equal("followUpAnswer" in step, false, "a follow-up answer was fabricated");
    assert.ok(step.llmScore, `step ${step.step} has no LLM score`);
    assert.ok(Object.values(step.llmScore.scores).every((s) => s === 5));
  }
  // The stored transcripts are the persona's words verbatim — five answers,
  // nothing added.
  assert.deepEqual(
    summary.answers.map((a) => a.transcript),
    DEMO_PERSONA.answers.map((a) => a.transcript),
  );
  assert.equal(summary.answers.length, 5);
  assert.equal(app.currentScreen(), null);
});

/**
 * Stub client that scores 5 on the first five scoring calls and 2 on any
 * repeat — a second independent sample, the way a real model drifts. If the
 * final verdict re-scored instead of reusing the per-question scores, the
 * verdict would drop; with reuse it must stay 5 / Strong yes.
 */
function driftingStubClient() {
  let scoringCalls = 0;
  return {
    calls: [],
    scoringCalls: () => scoringCalls,
    async chat({ model, messages }) {
      this.calls.push({ model, messages });
      const text = userText(messages);
      if (text.includes("too thin to judge")) {
        return { content: JSON.stringify({ needed: false, followUp: null, reason: "Specific enough to score." }) };
      }
      if (text.includes("Score this answer against ONLY")) {
        scoringCalls += 1;
        const score = scoringCalls <= 5 ? 5 : 2;
        const answerMatch = text.match(/Candidate's answer:\n"([\s\S]*?)"\n/);
        const answer = answerMatch ? answerMatch[1] : "";
        const dims = [...text.matchAll(/^- (\w+) \(/gm)].map((m) => m[1]);
        return { content: JSON.stringify({
          scores: Object.fromEntries(dims.map((d) => [d, score])),
          evidence: Object.fromEntries(dims.map((d) => [d, answer.slice(0, 25)])),
          justifications: Object.fromEntries(dims.map((d) => [d, `Scored ${score}/5.`])),
        }) };
      }
      throw new Error("drifting stub: unexpected prompt");
    },
  };
}

test("demo mode with llm: final verdict reuses per-question scores — a second sample cannot contradict them", async () => {
  const app = freshApp();
  const events = [];
  const client = driftingStubClient();
  const llm = createInterviewer({ client, setup: { model: "alibaba/qwen3.8-flash", baseUrl: OTARI_ROUTER, providerLabel: "Otari" } });
  const summary = await runDemoScreen(app, DEMO_PERSONA, {
    llm,
    onActivity: (kind, label, detail) => events.push({ kind, label, detail }),
  });
  assert.equal(summary.ok, undefined);
  assert.equal(client.scoringCalls(), 5, "scoreScreen must not re-score: exactly 5 scoring calls for 5 answers");
  assert.equal(summary.overallScore, 5, "the final verdict uses the per-question 5s, not the second-sample 2s");
  assert.equal(summary.recommendation, "Strong yes");
  assert.ok(events.some((e) => e.kind === "note" && e.label.includes("Reused q3_evals per-question LLM score")), "reuse is logged as an explicit step");
  // Fresh scoreScreen calls are labelled "Scoring <question-id> with …";
  // the per-question pass labels its calls "Scoring Q<n> with …".
  assert.equal(events.filter((e) => e.kind === "llm-call" && /^Scoring q\d/.test(e.label)).length, 0, "no fresh scoring calls in the final pass");
});

// ---- follow-up answers count toward the per-question score -----------------
// A thin Q3 plus a substantive follow-up answer must lift Q3 (and only a
// substantive one may); the follow-up is decided before scoring, the
// persona's follow-up answer is passed to scoreAnswer, and the final
// verdict still comes from exactly 5 scoring calls, reused.

const THIN_Q3 = "I would test the new model and see if it feels better before shipping.";
const SUBSTANTIVE_Q3_FOLLOW_UP =
  "I would check task accuracy and grounded-answer rate on the labelled golden set, plus latency, trading a little coverage for faster answers, and keep a regression set of cases the old model handled well. If offline evals improved but live feedback got worse, I would trust the live feedback, dig into the failing slice, and roll back.";
const EVASIVE_Q3_FOLLOW_UP = "I don't know, maybe I would just watch user feedback or something.";

function thinQ3Persona(followUpAnswer) {
  return {
    id: "persona-thin-q3",
    name: "Thin Q3 (fictional)",
    label: "A test persona with a thin Q3 and a follow-up answer.",
    expected_recommendation: "Strong yes",
    answers: [
      { question_id: "q1_build_0_to_1", transcript: DEMO_PERSONA.answers[0].transcript, score_draft: 3 },
      { question_id: "q2_retrieval", transcript: DEMO_PERSONA.answers[1].transcript, score_draft: 3 },
      { question_id: "q3_evals", transcript: THIN_Q3, score_draft: 1, follow_up_answer: followUpAnswer },
      { question_id: "q4_production", transcript: DEMO_PERSONA.answers[3].transcript, score_draft: 3 },
      { question_id: "q5_motivation", transcript: DEMO_PERSONA.answers[4].transcript, score_draft: 3 },
    ],
  };
}

function scoringCallCount(client) {
  return client.calls.filter((c) =>
    c.messages.some((m) => m.role === "user" && String(m.content).includes("Score this answer against ONLY")),
  ).length;
}

test("demo mode with llm: a substantive follow-up answer lifts the thin question (1 -> 3)", async () => {
  const app = freshApp();
  const steps = [];
  const client = createFairLlmStubClient();
  const llm = createInterviewer({ client, setup: { model: "fair-rubric-stub", baseUrl: "", providerLabel: "fair-rubric-stub" } });
  const summary = await runDemoScreen(app, thinQ3Persona(SUBSTANTIVE_Q3_FOLLOW_UP), {
    llm,
    onStep: (step) => { steps.push(step); },
  });
  assert.equal(summary.ok, undefined);
  assert.equal(steps.length, 5);
  assert.ok(typeof steps[2].followUp === "string" && steps[2].followUp.length > 0, "the thin Q3 must trigger a follow-up");
  assert.equal(steps[2].followUpAnswer, SUBSTANTIVE_Q3_FOLLOW_UP, "the persona's follow-up answer is recorded on the step");
  assert.deepEqual(steps[2].llmScore.scores, { technical_depth: 3, problem_solving: 3 }, "the follow-up answer names the metrics, so Q3 lifts from 1 to 3");
  for (const step of [steps[0], steps[1], steps[3], steps[4]]) {
    assert.equal("followUpAnswer" in step, false, "no follow-up answer was given for this question");
  }
  assert.equal(scoringCallCount(client), 5, "still exactly 5 scoring calls — the follow-up decision is not a re-score");
  // Dimension means (rounded): technical (5+5+3)/3 = 4, problem-solving
  // (5+3+5)/3 = 4, communication (3+2)/2 = 3, motivation 5; overall 4.0.
  assert.equal(summary.overallScore, 4, "Q3 at 3 keeps the strong persona at Strong yes");
  assert.equal(summary.recommendation, "Strong yes");
  assert.equal(summary.scoredBy, "llm-rubric");
});

test("demo mode with llm: an evasive follow-up answer lifts nothing", async () => {
  const app = freshApp();
  const steps = [];
  const client = createFairLlmStubClient();
  const llm = createInterviewer({ client, setup: { model: "fair-rubric-stub", baseUrl: "", providerLabel: "fair-rubric-stub" } });
  const summary = await runDemoScreen(app, thinQ3Persona(EVASIVE_Q3_FOLLOW_UP), {
    llm,
    onStep: (step) => { steps.push(step); },
  });
  assert.equal(summary.ok, undefined);
  assert.ok(typeof steps[2].followUp === "string" && steps[2].followUp.length > 0, "the thin Q3 must still trigger a follow-up");
  assert.equal(steps[2].followUpAnswer, EVASIVE_Q3_FOLLOW_UP, "the evasive answer was passed to scoring");
  assert.deepEqual(steps[2].llmScore.scores, { technical_depth: 1, problem_solving: 1 }, "an evasive follow-up answer adds nothing — Q3 stays 1");
  assert.equal(scoringCallCount(client), 5);
});
