// Node tests for the live peer step in ../network-graph.js (runLivePeerStep,
// peerStepReceived, and the live step 5 built by buildTraceSteps).
// No DOM, no fetch, no real engine, no real keys — runTurn and the engine are
// always stubs here. Run from the project root: node --test tests/live-peer-step.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTraceSteps,
  runLivePeerStep,
  peerStepReceived,
  PEER_REQUEST_TEXT,
  PEER_UNAVAILABLE_REASON,
  PEER_NEEDS_KEY_REASON,
  PEER_CONSENT_NOTE,
} from "../network-graph.js";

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

const STATE = {
  roles: [{ id: "applied-ai-engineer", title: "Applied AI Engineer" }],
  slotsAvailable: [{ id: "2026-12-08-1000", date: "2026-12-08", time: "10:00" }],
  summaries: [],
  currentScreen: null,
  bookings: [],
  version: 3,
};

// An engine that can run: the mock router needs no visitor key.
const MOCK_ENGINE = { byokKey: "", mockLLM: true, publisherFundedLLM: false };

test("live peer step: stub runTurn success returns the reply verbatim, with consent noted", async () => {
  const reply = "Dec 18: Desk A ($45/day) and Interview Room 2 ($120/day) are free for 1 person.";
  const events = [];
  const result = await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async (text) => reply,
    onEvent: (kind, label, detail) => events.push({ kind, label, detail }),
  });
  assert.equal(result.status, "live");
  assert.equal(result.reply, reply);
  assert.equal(result.consent, "visitor allowed on the card in the chat");
  assert.deepEqual(events, [{ kind: "peer", label: "Asking Tidewhistle Workspace…", detail: PEER_REQUEST_TEXT }]);
});

test("live peer step: stub runTurn receives the exact request text", async () => {
  let asked = null;
  await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async (text) => {
      asked = text;
      return "ok";
    },
  });
  assert.equal(asked, PEER_REQUEST_TEXT);
});

test("live peer step: no engine and no runTurn is unavailable, with the honest reason", async () => {
  const result = await runLivePeerStep({});
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, PEER_UNAVAILABLE_REASON);
  assert.match(result.reason, /engine is not running in this browser/);
  assert.match(result.reason, /Ask the assistant in the chat below/);
});

test("live peer step: a runTurn that is not a function is unavailable", async () => {
  const result = await runLivePeerStep({ runTurn: "not a function" });
  assert.equal(result.status, "unavailable");
});

test("live peer step: engine with no key reports needs-key and never calls runTurn", async () => {
  let called = false;
  const result = await runLivePeerStep({
    engine: { byokKey: "", mockLLM: false, publisherFundedLLM: false },
    runTurn: async () => {
      called = true;
      return "must not be called";
    },
  });
  assert.equal(result.status, "needs-key");
  assert.equal(result.reason, PEER_NEEDS_KEY_REASON);
  assert.match(result.reason, /needs your AI provider key/);
  assert.match(result.reason, /Add one in AI model settings/);
  assert.equal(called, false);
});

test("live peer step: the literal 'demo' key counts as no key", async () => {
  const result = await runLivePeerStep({
    engine: { byokKey: "demo", mockLLM: false, publisherFundedLLM: false },
    runTurn: async () => "must not be called",
  });
  assert.equal(result.status, "needs-key");
});

test("live peer step: a publisher-funded engine needs no visitor key", async () => {
  const result = await runLivePeerStep({
    engine: { byokKey: "", mockLLM: false, publisherFundedLLM: true },
    runTurn: async () => "free desks",
  });
  assert.equal(result.status, "live");
  assert.equal(result.reply, "free desks");
});

test("live peer step: runTurn rejecting with a decline surfaces declined, not a fake reply", async () => {
  const result = await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async () => {
      throw new Error("The user declined to contact tidewhistle-guesthouse.pages.dev.");
    },
  });
  assert.equal(result.status, "declined");
  assert.match(result.reason, /declined to contact/);
  assert.equal(result.reply, undefined);
});

test("live peer step: a reply saying the visitor declined to contact the peer is declined", async () => {
  const result = await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async () => "The user declined to contact tidewhistle-guesthouse.pages.dev. Proceed without it.",
  });
  assert.equal(result.status, "declined");
  assert.match(result.reason, /declined to contact/);
});

test("live peer step: a non-decline runTurn failure surfaces as error with its message", async () => {
  const result = await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async () => {
      throw new Error("peer network failed validation: something broke");
    },
  });
  assert.equal(result.status, "error");
  assert.match(result.reason, /peer network failed validation/);
});

test("live peer step: a runTurn result object with .text is read as the reply", async () => {
  const result = await runLivePeerStep({
    engine: MOCK_ENGINE,
    runTurn: async () => ({ text: "Desk A is free." }),
  });
  assert.equal(result.status, "live");
  assert.equal(result.reply, "Desk A is free.");
});

test("live peer step: request text is dates + headcount only, no PII", () => {
  assert.ok(PEER_REQUEST_TEXT.length <= 140, `request is ${PEER_REQUEST_TEXT.length} chars, more than the consent card shows`);
  assert.match(PEER_REQUEST_TEXT, /Dec 18/);
  assert.match(PEER_REQUEST_TEXT, /1 person/);
  assert.match(PEER_REQUEST_TEXT, /desks and interview rooms/);
  assert.ok(!/alex|chen|priya|nair|@|\+?\d[\d -]{7,}|BK-|SCR-|http/i.test(PEER_REQUEST_TEXT), "the request leaks personal data");
});

test("live peer step: the consent note tells the visitor to watch the chat card", () => {
  assert.match(PEER_CONSENT_NOTE, /consent card in the chat below/);
  assert.match(PEER_CONSENT_NOTE, /only happens after you agree/);
});

test("trace: buildTraceSteps step 5 is live and carries no fabricated received payload", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step5 = steps.find((s) => s.id === "peer-onsite");
  assert.equal(step5.live, true);
  assert.equal(step5.runRequest, PEER_REQUEST_TEXT);
  assert.equal(step5.sent.request, PEER_REQUEST_TEXT);
  assert.match(step5.received.note, /Runs live when you press Play/);
  assert.equal(step5.received.reply, undefined);
  assert.doesNotMatch(JSON.stringify(step5), /Not run in this panel/);
});

test("peerStepReceived: a live reply is shown verbatim, truncated at ~600 chars with a note", () => {
  const short = peerStepReceived({ status: "live", reply: "Desk A ($45/day) is free.", consent: "visitor allowed on the card in the chat" });
  assert.equal(short.live, true);
  assert.equal(short.reply, "Desk A ($45/day) is free.");
  assert.equal(short.note, undefined);

  const longReply = "x".repeat(800);
  const long = peerStepReceived({ status: "live", reply: longReply, consent: "visitor allowed on the card in the chat" });
  assert.equal(long.reply.length, 600);
  assert.equal(long.reply, longReply.slice(0, 600));
  assert.match(long.note, /verbatim, truncated to 600 characters/);
});

test("peerStepReceived: non-live outcomes show their honest status and reason", () => {
  assert.deepEqual(peerStepReceived({ status: "needs-key", reason: PEER_NEEDS_KEY_REASON }), {
    live: false,
    status: "needs-key",
    reason: PEER_NEEDS_KEY_REASON,
  });
  assert.deepEqual(peerStepReceived({ status: "declined", reason: "The user declined." }), {
    live: false,
    status: "declined",
    reason: "The user declined.",
  });
  assert.deepEqual(peerStepReceived(null), {
    live: false,
    status: "error",
    reason: "The peer call returned nothing.",
  });
});
