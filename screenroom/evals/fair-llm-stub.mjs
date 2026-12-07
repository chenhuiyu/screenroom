// fair-llm-stub.mjs — a stub LLM client that simulates a FAIR rubric-faithful
// read of an answer, for the offline LLM-path evals (run-evals.mjs) and tests.
//
// It scores ONLY from the answer text (plus a substantive follow-up
// answer when the scoring prompt carries one — an empty, evasive, or
// off-topic follow-up answer is ignored, mirroring the real prompt's
// instruction), using the rubric's published level descriptors in data.js
// — never from the personas' human score_draft values,
// so it is not circular: if a persona's answers are thinned again, the stub
// scores drop and the eval fails (verified: the pre-fix Jordan Lee answers
// land at 2.8/5 "No" under this stub, against expected "Yes").
//
// What the stub reads, per the rubric levels:
// - 5 needs numbers the candidate supplies, plus a failure mode / trade-off /
//   measurement (technical_depth 5: "names failure modes, numbers, and what
//   they would change next time"; problem_solving 5: "breaks the problem
//   down, considers alternatives, and states assumptions and how to test
//   them"; communication 5: "context, decision, result — with a concrete
//   example"; motivation_fit 5: "names what excites them about this product
//   and what they want to own").
// - 3 is a correct answer that names the standard approach and the main
//   trade-off (or a concrete step), even without numbers.
// - 1 is vague, incorrect, or evasive: no approach named, or a dodge
//   ("maybe", "or something", "any LLM job", "pretty good").
// - 2 is an approach named with no trade-off and no concrete step.
//
// Limits, stated plainly: this is a keyword-and-structure simulation, not a
// model. It cannot prove a real LLM will score the same way — the live
// check with a real key in a real browser is still the thing that proves
// that. What it does prove is the pipeline: per-question scores flow into
// the final verdict with no silent re-score, and the persona text carries
// the level-3 signals a fair read needs.
//
// A number counts only when the candidate supplies it. The question itself
// hands the candidate "ten million items", so repeating that phrase does not
// count as naming a number.
import { allQuestions } from "../data.js";

const MECHANISMS = [
  "embeddings",
  "vector database",
  "cross-encoder",
  "rerank",
  "golden set",
  "held-out",
  "holdout",
  "canary",
  "rollback",
  "roll back",
  "monitor",
  "cache",
  "distilled",
  "chunk",
  "ann index",
  "eval set",
  "test set",
  "labelled",
  "recall@",
  "p95",
  "latency budget",
  "retrieval",
  "logs",
  "prompt",
];

const EVASIVE = /maybe|or something|any .* job|pretty good|you know|not really|i don't know/i;
const TRADEOFF = /trad\w*|versus|instead|chose|at the cost|sacrific/i;
const FAILURE_MODE =
  /fail|regression|dropped|went wrong|truncat|stale|rollback|rolled back|what (i|we) would change|next time|if i rebuilt/i;
const MEASURES_NAMED = /measure|track|recall@|p95|click-through|holdout|labelled/i;
const BREAKS_DOWN = /two stages|first,|then/i;
const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|thousand|million|percent)\b/i;
const SPECIFIC_FIT = /this role|this product|first three months/i;
const OWNS_ARTIFACT = /(want to own|would like to own)/i;
const ARTIFACT = /golden set|latency budget|recall|eval harness/i;

function sentencesOf(text) {
  const found = String(text || "").match(/[^.!?]+[.!?]/g);
  return found && found.length ? found.map((s) => s.trim()) : [String(text || "").trim()];
}

function hasNumber(text) {
  const stripped = String(text || "").replace(/ten million/gi, "");
  return /\d/.test(stripped) || NUMBER_WORDS.test(stripped);
}

function signals(answer) {
  const text = String(answer || "");
  const lower = text.toLowerCase();
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const mechanisms = [...new Set(MECHANISMS.filter((m) => lower.includes(m)))];
  const tradeoff = TRADEOFF.test(text);
  return {
    words,
    evasive: EVASIVE.test(text),
    mechanisms,
    tradeoff,
    numbers: hasNumber(text),
    failureMode: FAILURE_MODE.test(text),
    measuresNamed: MEASURES_NAMED.test(text),
    breaksDown: BREAKS_DOWN.test(text),
    concreteStep: mechanisms.length >= 2 || (mechanisms.length >= 1 && tradeoff),
    specificFit: SPECIFIC_FIT.test(text),
    ownsArtifact: OWNS_ARTIFACT.test(text) && ARTIFACT.test(text),
  };
}

function scoreDimension(dimId, sig) {
  if (dimId === "technical_depth") {
    if (sig.evasive || sig.mechanisms.length === 0) return 1;
    if (sig.numbers && (sig.tradeoff || sig.failureMode || sig.measuresNamed)) return 5;
    if (sig.tradeoff || sig.concreteStep) return 3;
    return 2;
  }
  if (dimId === "problem_solving") {
    if (sig.evasive || (sig.mechanisms.length === 0 && !sig.concreteStep)) return 1;
    if (sig.numbers && (sig.failureMode || (sig.breaksDown && sig.measuresNamed))) return 5;
    if (sig.tradeoff || sig.concreteStep) return 3;
    return 2;
  }
  if (dimId === "communication") {
    if (sig.evasive || sig.words < 15) return 1;
    if (sig.words >= 40 && sig.numbers) return 5;
    if (sig.words >= 25 && sig.mechanisms.length > 0) return 3;
    return 2;
  }
  if (dimId === "motivation_fit") {
    if (sig.evasive || !sig.specificFit) return 1;
    if (sig.ownsArtifact) return 5;
    return 3;
  }
  return 3;
}

const JUSTIFICATIONS = {
  5: "Names the approach, the trade-off or failure mode, and the numbers — above the bar.",
  3: "Names the approach and the main trade-off, correctly, but with no numbers — meets the bar.",
  2: "Names an approach but no trade-off and no concrete step — below the bar.",
  1: "No concrete approach named; vague or evasive — clear no.",
};

function evidenceFor(dimId, answer, sig) {
  const sentences = sentencesOf(answer);
  const pick = (re) => sentences.find((s) => re.test(s)) || sentences[0] || "";
  if (dimId === "motivation_fit") return pick(/this role|own|first three months/i);
  if (dimId === "problem_solving") return pick(/trad\w*|versus|instead|found|compared|then|first,/i);
  return pick(new RegExp(sig.mechanisms.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || ".*", "i"));
}

/**
 * Score one answer against the given rubric dimensions, the way a fair
 * rubric-faithful LLM read should: { scores, evidence, justifications }.
 * Pure and deterministic; no network, no key.
 */
export function fairRubricRead(answer, dims) {
  const sig = signals(answer);
  const scores = {};
  const evidence = {};
  const justifications = {};
  for (const dimId of dims || []) {
    const score = scoreDimension(dimId, sig);
    scores[dimId] = score;
    evidence[dimId] = evidenceFor(dimId, answer, sig);
    justifications[dimId] = `Fair-rubric stub: ${score}/5 — ${JUSTIFICATIONS[score]}`;
  }
  return { scores, evidence, justifications };
}

/**
 * Decide whether an answer is too thin to judge at all: fewer than 15
 * words, evasive, naming no approach (or, for the closing question, no
 * specific fit with this role). An answer that names its approach and main
 * trade-off is specific enough to score even without numbers, so it gets
 * no follow-up — this is the anchor the real askFollowUp prompt now
 * carries. Returns { needed, followUp, reason }.
 */
export function fairFollowUp(answer, questionId) {
  const sig = signals(answer);
  const question = allQuestions().find((q) => q.id === questionId);
  const tooThin =
    sig.words < 15 ||
    sig.evasive ||
    (questionId === "q5_motivation" ? !sig.specificFit : sig.mechanisms.length === 0);
  if (!tooThin) {
    return { needed: false, followUp: null, reason: "Specific enough to score: names its approach and trade-off." };
  }
  const followUp =
    question?.followUp ||
    "What specifically about this role fits your experience, and what would you want to own first?";
  return {
    needed: true,
    followUp,
    reason: `Too thin to judge: "${String(answer || "").split(/[.]/)[0].trim()}" names no concrete approach.`,
  };
}

function userText(messages) {
  return (messages || [])
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
}

function extractAnswer(text) {
  // The quoted answer block ends at the first closing quote + newline, in
  // both prompts (scoreAnswer continues with a follow-up block or the rubric
  // list; askFollowUp continues with a blank line and "Reply with…").
  const match = text.match(/Candidate's answer:\n"([\s\S]*?)"\n/);
  return match ? match[1] : "";
}

function extractFollowUpAnswer(text) {
  // Present only when scoreAnswer was given a follow-up answer; the block
  // ends at the closing quote + newline before the "use it only where…"
  // instruction and the rubric list.
  const match = text.match(/Candidate's follow-up answer:\n"([\s\S]*?)"\n/);
  return match ? match[1] : "";
}

/**
 * Whether a follow-up answer carries anything scoreable: at least ten
 * words, not evasive, and naming at least one concrete mechanism or
 * measurement. An empty, evasive, or off-topic follow-up answer adds
 * nothing — the stub scores the original answer alone, mirroring the
 * instruction the real scoreAnswer prompt carries. Exported for tests.
 */
export function substantiveFollowUp(text) {
  const sig = signals(text);
  return sig.words >= 10 && !sig.evasive && (sig.mechanisms.length >= 1 || sig.measuresNamed);
}

function extractQuestionId(text) {
  const qMatch = text.match(/Question: (.*)/);
  const questionText = qMatch ? qMatch[1].trim() : "";
  const found = allQuestions().find((q) => q.text === questionText);
  return found ? found.id : null;
}

/**
 * A stub LlmClient: chat({ model, messages }) answers the interviewer's two
 * prompts — askFollowUp ("too thin to judge") and scoreAnswer ("Score this
 * answer against ONLY") — with the fair rubric read above, as strict JSON.
 * calls records every call, so evals/tests can prove no silent re-score
 * happened (scoring-prompt calls stay at 5 for a full demo run).
 */
export function createFairLlmStubClient() {
  const calls = [];
  return {
    calls,
    async chat({ model, messages }) {
      calls.push({ model, messages });
      const text = userText(messages);
      if (text.includes("too thin to judge")) {
        const answer = extractAnswer(text);
        const questionId = extractQuestionId(text);
        return { content: JSON.stringify(fairFollowUp(answer, questionId)) };
      }
      if (text.includes("Score this answer against ONLY")) {
        const answer = extractAnswer(text);
        const followUp = extractFollowUpAnswer(text);
        // A substantive follow-up answer is part of the candidate's response
        // to this question, so it is scored together with the original
        // answer; anything else is ignored and the original answer stands.
        const scored = substantiveFollowUp(followUp) ? `${answer}\n${followUp}` : answer;
        const dims = [...text.matchAll(/^- (\w+) \(/gm)].map((m) => m[1]);
        return { content: JSON.stringify(fairRubricRead(scored, dims)) };
      }
      throw new Error("fair-llm-stub: unexpected prompt");
    },
  };
}
