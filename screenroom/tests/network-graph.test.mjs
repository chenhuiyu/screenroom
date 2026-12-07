// Node tests for the pure logic in ../network-graph.js.
// No DOM, no fetch — only buildGraphData, buildTraceSteps, peerLabelFromId.
// Run from the project root: node --test tests/network-graph.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { buildGraphData, buildTraceSteps, peerLabelFromId } from "../network-graph.js";

// Fixtures mirror the real files' shapes (agent-manifest.json, links.json,
// screenroom.network.json, App.page.getState()) with neutral peer ids/URLs.
const MANIFEST = {
  networks: [
    {
      name: "screenroom",
      front_man: "screenroom_coordinator",
      sample_queries: [
        "What does the Applied AI Engineer role involve, and what does the screen check?",
        "Start my screen for the Applied AI Engineer role. I'm Alex Chen.",
        "Book a screen for Priya Nair for the ML Platform Engineer role on the next free Thursday at 14:00.",
      ],
    },
  ],
  agent_mcp: { front_man: "screenroom_coordinator", network: "screenroom" },
  allowed_peers: ["https://peer.example.dev/tidewhistle_workspace"],
};

const NETWORK = {
  tools: [
    {
      name: "screenroom_coordinator",
      function: { description: "Front agent: answers role questions, runs screens, scores them, books slots." },
      instructions: "You are the assistant on the ScreenRoom website.",
      tools: ["role_guide", "screener", "scorer", "scheduler", "https://peer.example.dev/tidewhistle_workspace"],
    },
    {
      name: "role_guide",
      function: { description: "Answers questions about the open roles and the rubric." },
      instructions: "Answer only from the page state.",
      tools: [],
    },
    {
      name: "screener",
      function: { description: "Runs the structured five-question screen." },
      instructions: "Ask exactly one question at a time.",
      tools: [],
    },
    {
      name: "scorer",
      function: { description: "Scores a finished screen against the rubric." },
      instructions: "Score from the recorded answers only.",
      tools: [],
    },
    {
      name: "scheduler",
      function: { description: "Books a screen slot for a candidate and a role." },
      instructions: "Offer the free slots that match the day asked for.",
      tools: [],
    },
  ],
};

const LINKS = {
  networks: {
    screenroom: {
      tidewhistle_workspace: "https://peer.example.dev/tidewhistle_workspace",
    },
  },
  version: 1,
};

const STATE = {
  roles: [
    { id: "applied-ai-engineer", title: "Applied AI Engineer" },
    { id: "ml-platform-engineer", title: "ML Platform Engineer" },
  ],
  slotsAvailable: [
    { id: "2026-12-08-1000", date: "2026-12-08", time: "10:00" },
    { id: "2026-12-08-1400", date: "2026-12-08", time: "14:00" },
  ],
  summaries: [
    {
      screenId: "SCR-ABC123",
      candidateName: "Alex Chen",
      roleId: "applied-ai-engineer",
      roleTitle: "Applied AI Engineer",
      overallScore: 4.3,
      recommendation: "Strong yes",
    },
  ],
  currentScreen: null,
  bookings: [],
  version: 3,
};

test("graph: every network agent present, front agent flagged", () => {
  const { nodes } = buildGraphData(MANIFEST, LINKS, NETWORK);
  const agents = nodes.filter((n) => n.kind === "agent");
  assert.equal(agents.length, 5);
  for (const name of ["screenroom_coordinator", "role_guide", "screener", "scorer", "scheduler"]) {
    assert.ok(agents.some((n) => n.id === name), `missing agent ${name}`);
  }
  const front = agents.find((n) => n.isFront);
  assert.equal(front.id, "screenroom_coordinator");
  assert.equal(agents.filter((n) => n.isFront).length, 1);
});

test("graph: peer node present with the real links.json URL and a workspace label", () => {
  const { nodes, edges } = buildGraphData(MANIFEST, LINKS, NETWORK);
  const peers = nodes.filter((n) => n.kind === "peer");
  assert.equal(peers.length, 1);
  assert.equal(peers[0].url, "https://peer.example.dev/tidewhistle_workspace");
  assert.equal(peers[0].label, "Tidewhistle Workspace");
  assert.equal(peers[0].label.split(" ")[1], "Workspace");
  assert.ok(edges.some((e) => e.from === "screenroom_coordinator" && e.to === "tidewhistle_workspace" && e.kind === "peer"));
});

test("graph: delegation edges connect the front agent to each specialist", () => {
  const { edges } = buildGraphData(MANIFEST, LINKS, NETWORK);
  for (const specialist of ["role_guide", "screener", "scorer", "scheduler"]) {
    assert.ok(
      edges.some((e) => e.from === "screenroom_coordinator" && e.to === specialist && e.kind === "delegate"),
      `missing delegation edge to ${specialist}`,
    );
  }
});

test("graph: manifest with no peer in links.json still renders a ScreenRoom-only graph", () => {
  const { nodes, edges } = buildGraphData(MANIFEST, { networks: { screenroom: {} } }, NETWORK);
  assert.equal(nodes.filter((n) => n.kind === "peer").length, 0);
  assert.equal(nodes.filter((n) => n.kind === "agent").length, 5);
  assert.ok(edges.every((e) => e.kind === "delegate"));
  assert.ok(edges.length > 0);
});

test("graph: peer label comes from the peer id, not a hardcoded brand", () => {
  assert.equal(peerLabelFromId("tidewhistle_workspace"), "Tidewhistle Workspace");
  assert.equal(peerLabelFromId("north_hub"), "North Workspace");
});

test("trace: step 1 references the real manifest front agent, network and sample queries", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step1 = steps.find((s) => s.id === "fetch-manifest");
  assert.equal(step1.received.network, "screenroom");
  assert.equal(step1.received.frontAgent, "screenroom_coordinator");
  assert.deepEqual(step1.received.sampleQueries, MANIFEST.networks[0].sample_queries);
  assert.ok(step1.received.sampleQueries.length >= 3);
});

test("trace: roles step uses real role ids from state, not hardcoded titles", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step2 = steps.find((s) => s.id === "list-roles");
  assert.deepEqual(
    step2.received.roles.map((r) => r.id),
    ["applied-ai-engineer", "ml-platform-engineer"],
  );
  assert.deepEqual(
    step2.received.roles.map((r) => r.title),
    ["Applied AI Engineer", "ML Platform Engineer"],
  );
  // Same builder with differently-shaped roles must follow the state, not a list.
  const other = buildTraceSteps(MANIFEST, { ...STATE, roles: [{ id: "data-scientist", title: "Data Scientist" }] });
  assert.deepEqual(other.find((s) => s.id === "list-roles").received.roles, [
    { id: "data-scientist", title: "Data Scientist" },
  ]);
});

test("trace: step 3 shows a real summary candidate + recommendation when one exists", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step3 = steps.find((s) => s.id === "check-screen-status");
  assert.equal(step3.received.latest.candidateName, "Alex Chen");
  assert.equal(step3.received.latest.recommendation, "Strong yes");
  assert.equal(step3.received.latest.overallScore, 4.3);
  assert.equal(step3.received.totalScored, 1);
});

test("trace: step 3 is honest when no screen has been scored yet", () => {
  const steps = buildTraceSteps(MANIFEST, { ...STATE, summaries: [] });
  const step3 = steps.find((s) => s.id === "check-screen-status");
  assert.match(step3.received.message, /No scored screens in this browser yet/);
});

test("trace: step 4 check payload uses a real slot id from state.slotsAvailable", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step4 = steps.find((s) => s.id === "check-booking");
  assert.equal(step4.checkArgs.slotId, "2026-12-08-1000");
  assert.ok(STATE.slotsAvailable.some((s) => s.id === step4.checkArgs.slotId));
  assert.equal(step4.checkArgs.roleId, "applied-ai-engineer");
  assert.ok(STATE.roles.some((r) => r.id === step4.checkArgs.roleId));
  assert.equal(step4.sent.slotId, "2026-12-08-1000");
});

test("trace: step 4 has no check payload when there is no free slot", () => {
  const steps = buildTraceSteps(MANIFEST, { ...STATE, slotsAvailable: [] });
  const step4 = steps.find((s) => s.id === "check-booking");
  assert.equal(step4.checkArgs, null);
});

test("trace: peer step is live — it carries the real request and no fabricated reply", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  const step5 = steps.find((s) => s.id === "peer-onsite");
  assert.equal(step5.sent.peer, "https://peer.example.dev/tidewhistle_workspace");
  assert.equal(step5.live, true);
  assert.equal(step5.runRequest, "What desks and interview rooms do you have free on Dec 18 for 1 person, and what do they cost?");
  assert.equal(step5.sent.request, step5.runRequest);
  assert.match(step5.received.note, /Runs live when you press Play/);
  assert.doesNotMatch(JSON.stringify(step5.received), /Not run in this panel/);
  // No fabricated payload: nothing in the step claims a peer answer yet.
  assert.equal(step5.received.reply, undefined);
});

test("trace: steps are ordered 1-5 and every step has a title, tool and explanation", () => {
  const steps = buildTraceSteps(MANIFEST, STATE);
  assert.deepEqual(steps.map((s) => s.n), [1, 2, 3, 4, 5]);
  for (const step of steps) {
    assert.ok(step.title.length > 0);
    assert.ok(step.tool.length > 0);
    assert.ok(step.explanation.length > 0);
  }
});
