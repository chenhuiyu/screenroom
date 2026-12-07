// Activity feed — visible agent reasoning, as it happens.
//
// A tiny event log shared by the one-click demo, the tracker LLM scorer and
// the agent-trace panel, so a judge can SEE the agent working (tool calls,
// which rubric dimension is being checked, peer lookups) instead of only
// reading the final text. Pure log (testable in plain Node, no DOM, no
// network); renderActivityFeed() is the browser-only renderer.
//
// Events: { t (ms epoch), kind, label, detail }.
// Kinds: question, answer, llm-call, tool, score, peer, note, error.

export const ACTIVITY_KINDS = [
  "question",
  "answer",
  "llm-call",
  "tool",
  "score",
  "peer",
  "note",
  "error",
];

/**
 * Create a feed. log() appends an event and notifies subscribers.
 * subscribe(fn) returns an unsubscribe function.
 */
export function createActivityFeed() {
  const events = [];
  const listeners = new Set();
  return {
    events,
    log(kind, label, detail) {
      const safeKind = ACTIVITY_KINDS.includes(kind) ? kind : "note";
      const event = {
        t: Date.now(),
        kind: safeKind,
        label: String(label || ""),
        detail: detail === undefined || detail === null ? "" : String(detail),
      };
      events.push(event);
      for (const fn of listeners) {
        try {
          fn(event);
        } catch {
          // A broken subscriber must never break the interview.
        }
      }
      return event;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** One-line text form of an event, for logs and tests. */
export function formatActivityEvent(event) {
  const time = new Date(event.t).toISOString().slice(11, 19);
  const detail = event.detail ? ` — ${event.detail}` : "";
  return `[${time}] ${event.kind}: ${event.label}${detail}`;
}

// ---- browser-only rendering -----------------------------------------------

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/**
 * Render a live feed into a container element. Appends one <li> per event
 * as it is logged; keeps the newest visible. Returns an unsubscribe function.
 * No-ops (returns a no-op unsubscribe) when there is no DOM.
 */
export function renderActivityFeed(container, feed) {
  if (!container || typeof document === "undefined" || !feed || typeof feed.subscribe !== "function") {
    return () => {};
  }
  container.replaceChildren();
  const heading = el("h4", "Agent activity — what it is doing, live", "activity-heading");
  const list = el("ol", null, "activity-feed");
  list.setAttribute("aria-live", "polite");
  container.append(heading, list);
  for (const event of feed.events) appendEvent(list, event);
  const unsubscribe = feed.subscribe((event) => {
    appendEvent(list, event);
    list.scrollTop = list.scrollHeight;
  });
  return unsubscribe;
}

function appendEvent(list, event) {
  const item = el("li", null, `activity-event activity-${event.kind}`);
  const badge = el("span", event.kind, "activity-kind");
  const label = el("span", event.label, "activity-label");
  item.append(badge, label);
  if (event.detail) item.append(el("span", event.detail, "activity-detail"));
  list.append(item);
}
