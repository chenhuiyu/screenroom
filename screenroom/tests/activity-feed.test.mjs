// activity-feed.test.mjs — the visible agent-activity log (activity.js, pure part).
// No DOM, no network: log/subscribe/formatActivityEvent only. The browser
// renderer (renderActivityFeed) is exercised by the page, not here.
// Run: node --test tests/activity-feed.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { ACTIVITY_KINDS, createActivityFeed, formatActivityEvent } from "../activity.js";

test("activity feed: log appends events in order with kind, label and detail", () => {
  const feed = createActivityFeed();
  assert.deepEqual(feed.events, []);
  const first = feed.log("question", "Q1 asked", "Walk me through an LLM product…");
  const second = feed.log("answer", "Q1 answer recorded", "42 words");
  assert.equal(feed.events.length, 2);
  assert.equal(feed.events[0], first);
  assert.equal(feed.events[1], second);
  assert.equal(first.kind, "question");
  assert.equal(first.label, "Q1 asked");
  assert.equal(first.detail, "Walk me through an LLM product…");
  assert.equal(typeof first.t, "number");
  assert.ok(first.t <= second.t);
  assert.equal(second.kind, "answer");
});

test("activity feed: unknown kinds fall back to note; missing detail becomes empty", () => {
  const feed = createActivityFeed();
  const event = feed.log("teleport", "Something odd");
  assert.equal(event.kind, "note");
  assert.equal(event.detail, "");
  for (const kind of ACTIVITY_KINDS) {
    assert.equal(feed.log(kind, "x").kind, kind, `${kind} should be kept as-is`);
  }
});

test("activity feed: subscribe is called per event and unsubscribe stops it", () => {
  const feed = createActivityFeed();
  const seen = [];
  const unsubscribe = feed.subscribe((event) => seen.push(event.label));
  feed.log("llm-call", "Scoring q1…");
  feed.log("score", "q1 · Technical depth: 4/5");
  assert.deepEqual(seen, ["Scoring q1…", "q1 · Technical depth: 4/5"]);
  unsubscribe();
  feed.log("note", "After unsubscribe");
  assert.deepEqual(seen, ["Scoring q1…", "q1 · Technical depth: 4/5"]);
  assert.equal(feed.events.length, 3, "unsubscribing stops delivery, not logging");
});

test("activity feed: a broken subscriber never breaks the interview", () => {
  const feed = createActivityFeed();
  feed.subscribe(() => { throw new Error("subscriber blew up"); });
  const seen = [];
  feed.subscribe((event) => seen.push(event.kind));
  const event = feed.log("error", "LLM scoring failed", "boom");
  assert.equal(feed.events.length, 1);
  assert.deepEqual(seen, ["error"]);
  assert.equal(event.kind, "error");
});

test("activity feed: formatActivityEvent renders one readable line", () => {
  const feed = createActivityFeed();
  const event = feed.log("score", "q2 · Problem-solving: 4/5", "recall@10 at 0.91");
  const line = formatActivityEvent(event);
  assert.match(line, /^\[\d{2}:\d{2}:\d{2}\] score: q2 · Problem-solving: 4\/5 — recall@10 at 0\.91$/);
  const bare = formatActivityEvent(feed.log("note", "Done"));
  assert.match(bare, /^\[\d{2}:\d{2}:\d{2}\] note: Done$/);
});
