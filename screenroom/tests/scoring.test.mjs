// Node tests for the scoring rules merged from site/scoring.js (Week 1) into
// screenroom/scoring.js. Pure functions, no DOM, no spec runtime.
// Run from the project root: node --test screenroom/tests/scoring.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildSummaryFromAnswers, clampScore, heuristicDraftScore, heuristicRedFlags } from "../scoring.js";

const dir = path.dirname(fileURLToPath(import.meta.url));

const STRONG = [
  { questionId: "q1_build_0_to_1", transcript: "Built a RAG search 0-to-1; tradeoff was recall vs p95 latency 180 to 420ms, measured recall@10 +8pts.", demoScoreDraft: 5 },
  { questionId: "q2_retrieval", transcript: "Two-stage: embeddings then reranker; measured nDCG, p95 250ms budget.", demoScoreDraft: 5 },
  { questionId: "q3_evals", transcript: "Golden set + holdout, 2-point gate, checked live feedback after.", demoScoreDraft: 5 },
  { questionId: "q4_production", transcript: "Latency regression; traced to reranker batch size, rolled back in 20 min, added monitor.", demoScoreDraft: 5 },
  { questionId: "q5_motivation", transcript: "This role: I want to own retrieval evals in the first three months.", demoScoreDraft: 5 },
];
const WEAK = [
  { questionId: "q1_build_0_to_1", transcript: "I used AI to search.", demoScoreDraft: 1 },
  { questionId: "q2_retrieval", transcript: "Test it and see if it feels better.", demoScoreDraft: 1 },
  { questionId: "q3_evals", transcript: "I would check it somehow.", demoScoreDraft: 2 },
  { questionId: "q4_production", transcript: "Not sure.", demoScoreDraft: 1 },
  { questionId: "q5_motivation", transcript: "Any LLM job.", demoScoreDraft: 1 },
];
const meta = { candidateName: "Test", roleId: "applied-ai-engineer", roleTitle: "Applied AI Engineer", screenId: "SCR-TEST" };

test("clampScore keeps 1-5 and defaults bad input to 3", () => {
  assert.equal(clampScore(0), 1);
  assert.equal(clampScore(6), 5);
  assert.equal(clampScore(4.6), 5);
  assert.equal(clampScore(null), 3);
  assert.equal(clampScore("x"), 3);
});

test("strong answers -> Strong yes, weak answers -> No (FirstCall calibration shape)", () => {
  const strong = buildSummaryFromAnswers(STRONG, meta);
  assert.equal(strong.recommendation, "Strong yes");
  assert.ok(strong.overallScore >= 4.0);
  assert.equal(strong.scoredBy, "heuristic-demo");
  assert.ok(strong.dimensionScores.motivation_fit.score >= 4);
  const weak = buildSummaryFromAnswers(WEAK, meta);
  assert.equal(weak.recommendation, "No");
  assert.ok(weak.overallScore < 3.0);
});

test("unscored answers default to 3 (Yes)", () => {
  const s = buildSummaryFromAnswers(
    ["q1_build_0_to_1", "q2_retrieval", "q3_evals", "q4_production", "q5_motivation"].map((id) => ({ questionId: id, transcript: "ok" })),
    meta,
  );
  assert.equal(s.recommendation, "Yes");
  assert.equal(s.overallScore, 3.0);
});

test("heuristic draft scorer rewards numbers and trade-offs, punishes thin answers", () => {
  assert.ok(heuristicDraftScore("Built a RAG system 0-to-1; tradeoff was recall vs p95 latency 180 to 420ms, measured recall@10 +8pts.", "q1_build_0_to_1") >= 4);
  assert.equal(heuristicDraftScore("hi", "q1_build_0_to_1"), 1);
  assert.ok(heuristicDraftScore("I would use AI to search.", "q2_retrieval") <= 2);
});

test("heuristic red flags fire on thin, number-free answers", () => {
  const flags = heuristicRedFlags("I used AI.", false).map((f) => f.label);
  assert.ok(flags.includes("too_short"));
  assert.ok(flags.includes("no_numbers"));
  assert.deepEqual(heuristicRedFlags("Built a RAG system; recall@10 rose 8 points and p95 stayed under a 250ms budget with a two-stage design.", false), []);
});

test("network manifest and resolved network are valid JSON and agree", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "..", "agent-manifest.json"), "utf8"));
  const network = JSON.parse(fs.readFileSync(path.join(dir, "..", "screenroom.network.json"), "utf8"));
  assert.equal(manifest.networks[0].name, "screenroom");
  assert.equal(manifest.networks[0].front_man, "screenroom_coordinator");
  assert.equal(manifest.networks[0].hocon, "./screenroom.network.json");
  assert.deepEqual(network.tools.map((t) => t.name),
    ["screenroom_coordinator", "role_guide", "screener", "scorer", "scheduler"]);
  assert.equal(network.tools[0].tools.length, 5); // 4 specialists + 1 peer
  assert.ok(!JSON.stringify(network).includes("TODO"));
  assert.ok(!JSON.stringify(manifest).includes("TODO"));
  assert.ok(!JSON.stringify(network).includes("<"));
});
