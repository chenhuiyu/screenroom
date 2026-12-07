// Network graph + live agent-to-agent trace panel for ScreenRoom.
//
// Self-booting ES module. It does nothing unless the page already contains
// both #network-graph and #agent-trace (added by the page author). When it
// boots it fetches ./agent-manifest.json, ./links.json and
// ./screenroom.network.json, renders an SVG graph of the agent network, and
// renders a step-by-step trace of what an external agent does with
// ScreenRoom, using live page state from App.page.getState() — the App class
// imported from ./script.js, the same singleton site-actions.js, site.js and
// demo-mode.js use. script.js is an ES module, so App never lands on window:
// window.App is undefined in this browser, and any window.App lookup fails.
//
// Rules this module follows:
// - No API key anywhere. No money spent. No writes: the booking step calls
//   the read-only App.page.checkBooking and never books anything.
// - All rendering uses DOM APIs and textContent; fetched data is never put
//   through innerHTML.
// - The peer site is an onsite workspace for interview days (desks and
//   interview space). Its visible label is derived from the peer id in
//   links.json plus the generic "Workspace" descriptor; the stale label in
//   the network JSON's link_labels is deliberately not used.
// - Step 5 is a REAL cross-site call, not a description of one: at Play time
//   runTrace drives the live assistant engine (window.__nsweb.engine.run),
//   which asks the peer tool only after the visitor allows it on the consent
//   card in the chat. With no engine or no key, step 5 says so honestly
//   instead of fabricating a reply.
//
// Pure logic (testable in plain Node, no DOM, no fetch):
//   buildGraphData(manifest, links, networkJson) -> { nodes, edges }
//   buildTraceSteps(manifest, state) -> [step, ...]
//   peerLabelFromId(peerId) -> string
//   runLivePeerStep({ runTurn, engine, requestText, onEvent }) -> Promise<result>
//   peerStepReceived(result) -> what step 5 shows in its "Came back" box
//   tracePage() -> the imported App.page singleton, or null
//   readLiveState(page?) -> App.page.getState() output, or null when unavailable
//   readLiveCheck(page?, checkArgs) -> App.page.checkBooking result, or an honest error

import { createActivityFeed, renderActivityFeed } from "./activity.js";
import { App } from "./script.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW_W = 640;
const VIEW_H = 360;
const DEMO_CANDIDATE = "Demo Candidate";

/** Turn a peer id such as "tidewhistle_workspace" into "Tidewhistle Workspace". Only the
 *  first segment of the peer id is used; the rest of the id is ignored, so
 *  the visible name never depends on the peer's old branding. */
export function peerLabelFromId(peerId) {
  const first = String(peerId || "").split("_")[0] || "peer";
  return first.charAt(0).toUpperCase() + first.slice(1) + " Workspace";
}

// ---- live peer step (step 5) ----------------------------------------------

// The request step 5 sends to the peer site: dates + headcount only, no PII —
// the same request the one-click demo flow sends. Under the 140 characters
// the consent card shows.
export const PEER_REQUEST_TEXT =
  "What desks and interview rooms do you have free on Dec 18 for 1 person, and what do they cost?";

export const PEER_UNAVAILABLE_REASON =
  "The assistant engine is not running in this browser, so the peer site cannot be called from this panel. Ask the assistant in the chat below instead — it makes the same call.";

export const PEER_NEEDS_KEY_REASON =
  "The assistant needs your AI provider key before it can ask the peer site. Add one in AI model settings below, then run the trace again.";

export const PEER_CONSENT_NOTE =
  "Look for the consent card in the chat below and allow it — the call only happens after you agree.";

export const PEER_WAITING_NOTE = `Waiting for your consent in the chat… ${PEER_CONSENT_NOTE}`;

const PEER_REPLY_LIMIT = 600;

function defaultEngine() {
  if (typeof window === "undefined") return undefined;
  return window.__nsweb && window.__nsweb.engine ? window.__nsweb.engine : undefined;
}

function engineHasKey(engine) {
  if (!engine) return false;
  return (
    (engine.byokKey && engine.byokKey !== "demo") ||
    engine.mockLLM === true ||
    engine.publisherFundedLLM === true
  );
}

/**
 * Ask the peer site about the onsite day through the real assistant engine.
 * Pure and injectable: the browser default is window.__nsweb.engine.run
 * (runtime/index.js exposes window.__nsweb = { engine, trace }); tests pass
 * a stub runTurn and/or a stub engine. Nothing is fabricated: every outcome
 * is the real one — a live reply, or an honest reason it did not happen.
 *
 * :param runTurn: (text) => Promise<reply text>. Defaults to the live engine's run.
 * :param engine: the assistant engine, for the key check. Defaults to window.__nsweb.engine.
 *   When runTurn is injected without an engine (tests), the key check is skipped.
 * :param requestText: what to ask the peer. Defaults to PEER_REQUEST_TEXT.
 * :param onEvent: (kind, label, detail) => void, called when the call starts.
 * :return: { status: "live", reply, consent } on a real answer;
 *   { status: "unavailable"|"needs-key"|"declined"|"error", reason } otherwise.
 *   "declined" covers both a rejected runTurn and a reply that says the
 *   visitor declined to contact the peer (the runtime returns that as a tool
 *   result, not a throw — see runtime/runner.js dispatchToolCall).
 */
export async function runLivePeerStep({ runTurn, engine, requestText = PEER_REQUEST_TEXT, onEvent } = {}) {
  const resolvedEngine = engine !== undefined ? engine : defaultEngine();
  const call =
    typeof runTurn === "function"
      ? runTurn
      : resolvedEngine && typeof resolvedEngine.run === "function"
        ? (text) => resolvedEngine.run(text)
        : null;
  if (typeof call !== "function") {
    return { status: "unavailable", reason: PEER_UNAVAILABLE_REASON };
  }
  if (resolvedEngine && !engineHasKey(resolvedEngine)) {
    return { status: "needs-key", reason: PEER_NEEDS_KEY_REASON };
  }
  const request = requestText || PEER_REQUEST_TEXT;
  if (typeof onEvent === "function") onEvent("peer", "Asking Tidewhistle Workspace…", request);
  let reply;
  try {
    reply = await call(request);
  } catch (err) {
    const message = (err && err.message) || String(err || "The peer call failed.");
    if (/declin/i.test(message)) return { status: "declined", reason: message };
    return { status: "error", reason: message };
  }
  const text =
    typeof reply === "string"
      ? reply
      : reply && typeof reply.text === "string"
        ? reply.text
        : String(reply ?? "");
  if (/declined to (contact|send)/i.test(text)) {
    return { status: "declined", reason: text };
  }
  return { status: "live", reply: text, consent: "visitor allowed on the card in the chat" };
}

/**
 * What step 5 shows in its "Came back" box for a runLivePeerStep result.
 * A live reply is shown verbatim, truncated to ~600 characters with a note;
 * every other outcome shows its honest status and reason, nothing invented.
 */
export function peerStepReceived(result) {
  if (!result) {
    return { live: false, status: "error", reason: "The peer call returned nothing." };
  }
  if (result.status === "live") {
    const reply = result.reply || "";
    const truncated = reply.length > PEER_REPLY_LIMIT;
    return {
      live: true,
      consent: result.consent || "visitor allowed on the card in the chat",
      reply: truncated ? reply.slice(0, PEER_REPLY_LIMIT) : reply,
      ...(truncated ? { note: `Reply shown verbatim, truncated to ${PEER_REPLY_LIMIT} characters.` } : {}),
    };
  }
  return { live: false, status: result.status, reason: result.reason };
}

function networkNameOf(manifest) {
  const nets = manifest && Array.isArray(manifest.networks) ? manifest.networks : [];
  return nets.length && nets[0].name ? nets[0].name : "screenroom";
}

function frontAgentOf(manifest, networkJson) {
  const nets = manifest && Array.isArray(manifest.networks) ? manifest.networks : [];
  if (nets.length && nets[0].front_man) return nets[0].front_man;
  if (manifest && manifest.agent_mcp && manifest.agent_mcp.front_man) return manifest.agent_mcp.front_man;
  const tools = networkJson && Array.isArray(networkJson.tools) ? networkJson.tools : [];
  return tools.length ? tools[0].name : "screenroom_coordinator";
}

/**
 * Build { nodes, edges } from the three fetched JSON files.
 * nodes: one per agent in networkJson.tools, front agent flagged, plus one
 * peer node per entry in links.json for this network (with the real URL).
 * edges: one per delegation (an agent listing another agent in its tools),
 * plus one per peer URL an agent lists (labelled as a peer handoff).
 * With no peer in links.json the graph is ScreenRoom-only.
 * Positions are laid out on a fixed 640x360 canvas.
 */
export function buildGraphData(manifest, links, networkJson) {
  const networkName = networkNameOf(manifest);
  const front = frontAgentOf(manifest, networkJson);
  const tools = networkJson && Array.isArray(networkJson.tools) ? networkJson.tools : [];
  const agentNames = new Set(tools.map((t) => t.name));

  const peerEntries = [];
  const linkNets = links && links.networks && typeof links.networks === "object" ? links.networks : {};
  const peerMap = linkNets[networkName] && typeof linkNets[networkName] === "object" ? linkNets[networkName] : {};
  for (const [peerId, peerUrl] of Object.entries(peerMap)) {
    peerEntries.push({ id: peerId, url: peerUrl });
  }
  const peerUrls = new Map(peerEntries.map((p) => [p.url, p.id]));

  const nodes = tools.map((t) => ({
    id: t.name,
    label: t.name,
    kind: "agent",
    isFront: t.name === front,
    description: (t.function && t.function.description) || "",
    tools: Array.isArray(t.tools) ? [...t.tools] : [],
    instructions: t.instructions || "",
  }));
  for (const peer of peerEntries) {
    nodes.push({
      id: peer.id,
      label: peerLabelFromId(peer.id),
      kind: "peer",
      isFront: false,
      url: peer.url,
      description:
        "Peer site — onsite workspace for interview days: a desk or interview room for the onsite day.",
      tools: [],
      instructions: "",
    });
  }

  const edges = [];
  for (const agent of tools) {
    for (const callee of Array.isArray(agent.tools) ? agent.tools : []) {
      if (agentNames.has(callee)) {
        edges.push({ from: agent.name, to: callee, label: "delegates to", kind: "delegate" });
      } else if (typeof callee === "string" && peerUrls.has(callee)) {
        edges.push({ from: agent.name, to: peerUrls.get(callee), label: "asks peer site", kind: "peer" });
      }
    }
  }

  // Layout: front agent in the middle, specialists on a circle around it,
  // peer node(s) on the right edge.
  const agents = nodes.filter((n) => n.kind === "agent");
  const peers = nodes.filter((n) => n.kind === "peer");
  const cx = peers.length ? 270 : 320;
  const cy = 175;
  const radius = 120;
  const specialists = agents.filter((n) => !n.isFront);
  for (const agent of agents) {
    if (agent.isFront) {
      agent.x = cx;
      agent.y = cy;
    } else {
      const i = specialists.indexOf(agent);
      const angle = -Math.PI / 2 + (i / Math.max(specialists.length, 1)) * 2 * Math.PI;
      agent.x = Math.round(cx + radius * Math.cos(angle));
      agent.y = Math.round(cy + radius * Math.sin(angle));
    }
  }
  peers.forEach((peer, i) => {
    peer.x = 560;
    peer.y = Math.round(cy + (i - (peers.length - 1) / 2) * 90);
  });

  return { nodes, edges };
}

function firstFreeSlot(state) {
  if (!state || !Array.isArray(state.slotsAvailable) || state.slotsAvailable.length === 0) return null;
  return state.slotsAvailable[0];
}

function firstRole(state) {
  if (!state || !Array.isArray(state.roles) || state.roles.length === 0) return null;
  return state.roles[0];
}

/**
 * Build the ordered trace steps from the manifest and a live page state
 * (App.page.getState() output, or null when the page API is unavailable).
 * Every payload references real data: the manifest's front agent, network
 * name and sample queries; role ids/titles from state.roles; a real
 * summary's candidate + recommendation when one exists; a real slot id from
 * state.slotsAvailable for the booking check. Step 4 only carries the check
 * arguments — the live check itself runs in the browser at Play time.
 */
export function buildTraceSteps(manifest, state) {
  const networkName = networkNameOf(manifest);
  const front = frontAgentOf(manifest, null);
  const nets = manifest && Array.isArray(manifest.networks) ? manifest.networks : [];
  const sampleQueries = nets.length && Array.isArray(nets[0].sample_queries) ? [...nets[0].sample_queries] : [];

  const peerUrl =
    manifest && Array.isArray(manifest.allowed_peers) && manifest.allowed_peers.length
      ? manifest.allowed_peers[0]
      : null;

  const roles = state && Array.isArray(state.roles) ? state.roles : [];
  const summaries = state && Array.isArray(state.summaries) ? state.summaries : [];
  const slot = firstFreeSlot(state);
  const role = firstRole(state);

  const steps = [
    {
      n: 1,
      id: "fetch-manifest",
      title: "Fetch the agent manifest",
      tool: "GET ./agent-manifest.json",
      sent: "No arguments — any outside agent starts by reading this file.",
      received: {
        network: networkName,
        frontAgent: front,
        sampleQueries,
      },
      explanation:
        "Before doing anything, an outside agent reads ScreenRoom's manifest to learn the network name, who the front agent is, and what visitors usually ask.",
    },
    {
      n: 2,
      id: "list-roles",
      title: "List the open roles",
      tool: "App.page.getState()  →  website_get_screenroom_state",
      sent: "No arguments — read the live page state.",
      received:
        state === null
          ? { error: "Page state could not be read — App.page is not available in this browser." }
          : {
              roles: roles.map((r) => ({ id: r.id, title: r.title })),
              count: roles.length,
            },
      explanation:
        "The agent reads the live page state to see the open roles. These come from the page itself, not from a fixed list.",
    },
    {
      n: 3,
      id: "check-screen-status",
      title: "Check screen status",
      tool: "App.page.getState()  →  website_get_screen_summary",
      sent: "No arguments — read the live page state, then look at its stored summaries.",
      received:
        state === null
          ? { error: "Page state could not be read — App.page is not available in this browser." }
          : summaries.length === 0
            ? {
                message:
                  "No scored screens in this browser yet — run the one-click demo first.",
              }
            : {
                totalScored: summaries.length,
                latest: {
                  candidateName: summaries[summaries.length - 1].candidateName,
                  roleTitle: summaries[summaries.length - 1].roleTitle,
                  recommendation: summaries[summaries.length - 1].recommendation,
                  overallScore: summaries[summaries.length - 1].overallScore,
                  screenId: summaries[summaries.length - 1].screenId,
                },
              },
      explanation:
        "The agent checks whether any screen has been scored in this browser, and reads the latest summary if there is one.",
    },
    {
      n: 4,
      id: "check-booking",
      title: "Check a screen slot (read-only)",
      tool: "App.page.checkBooking  →  website_book_screen (check only)",
      sent:
        state === null
          ? { error: "Page state could not be read — App.page is not available in this browser." }
          : !role || !slot
            ? { error: "No open role or free slot to check — nothing to send." }
            : {
                candidateName: DEMO_CANDIDATE,
                roleId: role.id,
                slotId: slot.id,
              },
      checkArgs:
        state !== null && role && slot
          ? { candidateName: DEMO_CANDIDATE, roleId: role.id, slotId: slot.id }
          : null,
      received: {
        note: "Checked live when you press Play. Read-only: it proves the slot is free without booking it and without asking the visitor to confirm anything.",
      },
      explanation:
        "The agent checks whether a free slot works for a demo candidate. This is a read-only check — nothing is booked.",
    },
    {
      n: 5,
      id: "peer-onsite",
      title: "Ask the peer site about the onsite day",
      tool: "delegate to peer site  →  tidewhistle peer agent",
      live: true,
      runRequest: PEER_REQUEST_TEXT,
      sent: {
        peer: peerUrl || "(peer URL from links.json)",
        request: PEER_REQUEST_TEXT,
      },
      received: {
        note: "Runs live when you press Play — the assistant asks the peer site after you allow it on the consent card in the chat below. No reply is shown here until that call really happens.",
      },
      explanation:
        "For the onsite day itself, the candidate needs a desk or interview room. The coordinator asks the peer site's agent — only after the visitor agrees on the consent card in the chat.",
    },
  ];
  return steps;
}

// ---- browser-only rendering -----------------------------------------------

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
  return node;
}

function pretty(value) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function renderDetail(panel, node) {
  panel.replaceChildren();
  panel.append(el("h4", node.label, "network-detail-title"));
  if (node.kind === "peer" && node.url) {
    const link = el("a", node.url, "network-detail-link");
    link.href = node.url;
    link.target = "_blank";
    link.rel = "noopener";
    panel.append(link);
  }
  if (node.description) panel.append(el("p", node.description, "network-detail-desc"));
  if (node.kind === "agent") {
    const badge = el("p", node.isFront ? "Front agent — the one outside agents talk to first." : "Specialist agent — only the front agent calls it.", "network-detail-badge");
    panel.append(badge);
  }
  if (node.tools && node.tools.length) {
    panel.append(el("h5", "Calls", "network-detail-sub"));
    const list = el("ul", null, "network-detail-tools");
    for (const tool of node.tools) list.append(el("li", tool));
    panel.append(list);
  }
  if (node.instructions) {
    panel.append(el("h5", "Instructions", "network-detail-sub"));
    panel.append(el("p", node.instructions.trim(), "network-detail-instructions"));
  }
}

function renderGraph(container, graphData) {
  container.replaceChildren();
  const svg = svgEl("svg", {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    role: "img",
    "aria-label": "ScreenRoom agent network graph",
    class: "network-svg",
  });
  const byId = new Map(graphData.nodes.map((n) => [n.id, n]));

  for (const edge of graphData.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    svg.append(svgEl("line", {
      x1: from.x, y1: from.y, x2: to.x, y2: to.y,
      class: edge.kind === "peer" ? "network-edge network-edge-peer" : "network-edge",
    }));
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const label = svgEl("text", { x: mx, y: my - 6, class: "network-edge-label", "text-anchor": "middle" });
    label.textContent = edge.label;
    svg.append(label);
  }

  const detail = el("div", null, "network-detail");
  detail.append(el("p", "Click a node to see what that agent does.", "network-detail-hint"));

  for (const node of graphData.nodes) {
    const g = svgEl("g", {
      class: "network-node" + (node.isFront ? " network-node-front" : "") + (node.kind === "peer" ? " network-node-peer" : ""),
      tabindex: "0",
      role: "button",
      "aria-label": node.label,
    });
    g.append(svgEl("circle", { cx: node.x, cy: node.y, r: node.isFront ? 32 : 26, class: "network-circle" }));
    const text = svgEl("text", { x: node.x, y: node.y + 44, class: "network-node-label", "text-anchor": "middle" });
    text.textContent = node.label;
    g.append(text);
    const show = () => renderDetail(detail, node);
    g.addEventListener("click", show);
    g.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        show();
      }
    });
    svg.append(g);
  }

  container.append(svg, detail);
}

function renderStep(container, step) {
  const card = el("article", null, "trace-step");
  card.append(el("h4", `Step ${step.n}: ${step.title}`, "trace-step-title"));
  card.append(el("p", step.explanation, "trace-step-explain"));
  const sentLabel = el("h5", "Sent", "trace-io-label");
  const sent = el("pre", `${step.tool}\n${pretty(step.sent)}`, "trace-io");
  const recvLabel = el("h5", "Came back", "trace-io-label");
  const recv = el("pre", pretty(step.received), "trace-io");
  card.append(sentLabel, sent, recvLabel, recv);
  container.append(card);
  return { recv };
}

/**
 * The page singleton the trace reads from.
 *
 * This is the imported App class, not window.App: script.js is an ES module,
 * so its App class is module-scoped and never lands on window. The trace used
 * to read window.App.page here, which is undefined in the deployed browser —
 * steps 2 and 3 always errored even though the page singleton existed — while
 * the assistant's site actions kept working, because site-actions.js, site.js
 * and demo-mode.js all import App from "./script.js". The trace does the same
 * now. The reads below are exactly the reads the registered site actions
 * perform: website_get_screenroom_state executes App.page.getState(), and the
 * booking check calls App.page.checkBooking.
 */
export function tracePage() {
  return App.page || null;
}

/**
 * Read the live page state for the trace, or null when the page is not
 * available (trace loaded without the page script) or the read throws. The
 * page argument is injectable for tests; the browser default is the imported
 * App singleton. A null result is honest, never fabricated: the steps built
 * from it say the state could not be read.
 */
export function readLiveState(page = tracePage()) {
  if (!page || typeof page.getState !== "function") return null;
  try {
    return page.getState();
  } catch (err) {
    return null;
  }
}

/**
 * Run the read-only booking check for a step's checkArgs against the live
 * page, or an honest error object when the page or the check is unavailable.
 * The page argument is injectable for tests; the browser default is the
 * imported App singleton. Nothing is booked.
 */
export function readLiveCheck(page = tracePage(), checkArgs) {
  if (!checkArgs) return null;
  if (!page || typeof page.checkBooking !== "function") {
    return { error: "App.page.checkBooking is not available in this browser — nothing was checked." };
  }
  try {
    return page.checkBooking(checkArgs);
  } catch (err) {
    return { error: `checkBooking threw: ${err && err.message ? err.message : String(err)}` };
  }
}

function liveCheckResult(step) {
  if (!step.checkArgs) return step.received;
  return readLiveCheck(tracePage(), step.checkArgs);
}

function liveState() {
  return readLiveState();
}

async function boot() {
  const graphHost = document.querySelector("#network-graph");
  const traceHost = document.querySelector("#agent-trace");
  if (!graphHost || !traceHost) return;

  let manifest;
  let links;
  let networkJson;
  try {
    const res = await fetch("./agent-manifest.json");
    if (!res.ok) throw new Error(`agent-manifest.json (${res.status})`);
    manifest = await res.json();
  } catch (err) {
    graphHost.append(el("p", "Could not load agent-manifest.json, so the network graph cannot be drawn. Check the file is deployed next to this page.", "network-error"));
    traceHost.append(el("p", "Could not load agent-manifest.json, so the trace cannot run. Check the file is deployed next to this page.", "network-error"));
    return;
  }
  try {
    const res = await fetch("./links.json");
    if (!res.ok) throw new Error(`links.json (${res.status})`);
    links = await res.json();
  } catch (err) {
    graphHost.append(el("p", "Could not load links.json, so the peer site cannot be shown. Check the file is deployed next to this page.", "network-error"));
    links = { networks: {} };
  }
  try {
    const res = await fetch("./screenroom.network.json");
    if (!res.ok) throw new Error(`screenroom.network.json (${res.status})`);
    networkJson = await res.json();
  } catch (err) {
    graphHost.append(el("p", "Could not load screenroom.network.json, so the network graph cannot be drawn. Check the file is deployed next to this page.", "network-error"));
    traceHost.append(el("p", "Could not load screenroom.network.json, so the trace cannot run. Check the file is deployed next to this page.", "network-error"));
    return;
  }

  renderGraph(graphHost, buildGraphData(manifest, links, networkJson));

  const stepsHost = el("div", null, "trace-steps");
  const feedHost = el("div", null, "trace-activity");
  const playBtn = el("button", "▶ Play the trace", "trace-play");
  playBtn.type = "button";
  const againBtn = el("button", "Run again", "trace-again");
  againBtn.type = "button";
  againBtn.hidden = true;
  traceHost.append(
    el("p", "Watch an external agent use ScreenRoom, step by step. Everything below uses live data from this page — nothing is booked and nothing is changed.", "trace-intro"),
    playBtn,
    againBtn,
    stepsHost,
    feedHost,
  );

  let playing = false;
  const runTrace = () => {
    if (playing) return;
    playing = true;
    playBtn.hidden = true;
    againBtn.hidden = true;
    stepsHost.replaceChildren();
    // Fresh feed per run; the peer step logs into it as the call happens.
    const feed = createActivityFeed();
    renderActivityFeed(feedHost, feed);
    const steps = buildTraceSteps(manifest, liveState());
    let i = 0;
    const showNext = async () => {
      if (i >= steps.length) {
        playing = false;
        againBtn.hidden = false;
        return;
      }
      const step = steps[i];
      if (step.id === "check-booking") step.received = liveCheckResult(step);
      const { recv } = renderStep(stepsHost, step);
      i += 1;
      if (step.id === "peer-onsite") {
        // Step 5 is a real call through the live assistant engine, not a
        // canned payload. The consent card appears in the chat; the call only
        // happens after the visitor allows it there.
        recv.textContent = pretty({ note: PEER_WAITING_NOTE });
        const result = await runLivePeerStep({
          requestText: step.runRequest,
          onEvent: (kind, label, detail) => feed.log(kind, label, detail),
        });
        step.received = peerStepReceived(result);
        recv.textContent = pretty(step.received);
        if (result.status === "live") {
          feed.log("peer", "Tidewhistle Workspace answered", "Live reply from the peer site, shown in step 5.");
        } else {
          feed.log("peer", `Peer step: ${result.status}`, result.reason);
        }
      }
      window.setTimeout(showNext, 500);
    };
    showNext();
  };
  playBtn.addEventListener("click", runTrace);
  againBtn.addEventListener("click", runTrace);
}

// Boot only in a browser, and only when the host elements exist.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      boot().catch(() => {});
    });
  } else {
    boot().catch(() => {});
  }
}
