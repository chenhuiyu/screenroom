// Scoring rules ported from the Week 1 site/ scaffold (site/scoring.js), which
// ported them from FirstCall (~/workspace/twilio-voice-hackathon/firstcall/app/summary.py).
// Pure functions, no DOM, no network — shared by the page (script.js) and the Node tests.
//
// Rule: each rubric dimension gets the mean of the draft scores of answers mapped
// to it (default 3 when an answer was never scored), clamped to 1-5.
// Overall = mean of dimension scores. Strong yes >= 4.0, Yes >= 3.0, otherwise No.
//
// The heuristic draft scorer is used ONLY by the page's demo scorer, when the
// visitor scores a finished screen without an LLM key. It is not part of the
// agent network: the scorer agent still scores through the LLM and
// save_screen_summary. Demo summaries are labelled scoredBy "heuristic-demo".
import { RUBRIC, QUESTIONS, nextStepQuestions } from "./data.js";

export function clampScore(score) {
  if (typeof score !== "number" || Number.isNaN(score)) return 3;
  return Math.min(5, Math.max(1, Math.round(score)));
}

// Map question id -> rubric dimensions, from data.js QUESTIONS (+ closing question).
export function buildQuestionDimensionMap() {
  const map = {};
  for (const q of QUESTIONS.questions || []) map[q.id] = q.rubric || [];
  if (QUESTIONS.closingQuestion) {
    map[QUESTIONS.closingQuestion.id] = QUESTIONS.closingQuestion.rubric || [];
  }
  return map;
}

function answerDraft(ans) {
  if (ans.demoScoreDraft != null) return clampScore(ans.demoScoreDraft);
  if (ans.score_draft != null) return clampScore(ans.score_draft);
  return 3;
}

function answerQuestionId(ans) {
  return ans.questionId || ans.question_id || "";
}

/**
 * Build a ScreenRoom-shaped summary from recorded answers and their draft scores.
 * Answers are screenroom-shaped ({questionId, transcript, demoScoreDraft}) or
 * site-shaped ({question_id, transcript, score_draft}); an answer with no draft
 * score defaults to 3. Returns the same shape script.js stores for LLM-scored
 * screens, plus scoredBy "heuristic-demo" and a plain note saying so.
 */
export function buildSummaryFromAnswers(answers, { candidateName, roleId, roleTitle, screenId }) {
  const qToDims = buildQuestionDimensionMap();
  const perDim = {};
  for (const d of RUBRIC.dimensions) perDim[d.id] = [];
  for (const ans of answers) {
    const baseId = String(answerQuestionId(ans)).split(":")[0];
    const dims = qToDims[baseId] || [];
    const score = answerDraft(ans);
    for (const dim of dims) if (dim in perDim) perDim[dim].push(score);
  }
  const dimensionScores = {};
  for (const dim of RUBRIC.dimensions) {
    const scores = perDim[dim.id];
    dimensionScores[dim.id] = {
      name: dim.name,
      score: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 3.0,
      n_answers: scores.length,
    };
  }
  const overall = Math.round(
    (Object.values(dimensionScores).reduce((a, v) => a + v.score, 0) / Object.keys(dimensionScores).length) * 10,
  ) / 10;
  const recommendation = overall >= 4.0 ? "Strong yes" : overall >= 3.0 ? "Yes" : "No";
  const strengths = Object.values(dimensionScores).filter((v) => v.score >= 4.0).map((v) => v.name);
  const risks = Object.values(dimensionScores).filter((v) => v.score < 3.0).map((v) => v.name);
  return {
    screenId,
    candidateName: candidateName || "Demo candidate",
    roleId: roleId || "",
    roleTitle: roleTitle || "",
    overallScore: overall,
    recommendation,
    dimensionScores,
    strengths: strengths.length ? strengths : ["No dimension scored 4 or above; see transcripts for detail."],
    risks: risks.length ? risks : ["No dimension scored below 3; no major risk flagged in this screen."],
    justifications: Object.fromEntries(
      Object.entries(dimensionScores).map(([id, v]) => [
        id,
        `Demo (heuristic) draft scores for answers in this dimension averaged ${v.score}/5.`,
      ]),
    ),
    nextStepQuestions: nextStepQuestions(dimensionScores),
    answers: answers.map((a) => ({
      questionId: answerQuestionId(a),
      transcript: a.transcript || "",
      demoScoreDraft: answerDraft(a),
    })),
    scoredBy: "heuristic-demo",
    scoredByNote:
      "Demo score from the page's heuristic draft scorer (it rewards numbers, trade-offs and concrete mechanisms). Not an LLM judgement and not a real hiring decision.",
  };
}

// Demo-mode draft scorer (heuristic, clearly labelled wherever it is shown).
// Used ONLY when no LLM key is provided, so the screen still runs end to end
// offline. It rewards what the rubric rewards — numbers, trade-offs,
// mechanisms — and is NOT a judgement of a real candidate. With a key, the
// LLM scores instead (see the scorer agent + save_screen_summary).
export function heuristicDraftScore(text, questionId) {
  const t = (text || "").trim();
  if (!t) return 1;
  const words = t.split(/\s+/).length;
  if (words < 5) return 1;
  let score = 2;
  if (/\d/.test(t)) score += 1; // names a number / measurement
  if (/trade-?off|instead|chose|chose to|sacrific|priorit/i.test(t)) score += 1; // names a trade-off
  if (words >= 60) score += 0; // length alone is not quality; cap via clamp below
  if (/because|so that|which meant|result|reduced|improved|latency|recall|precision|p95|error rate|measured|measure|traced|trace|gate|monitor|rolled back|rollback|root cause|own|shipped|built/i.test(t)) score += 0.5;
  if (words < 15) score -= 1; // too thin to judge
  if (questionId === "q5_motivation" && /this role|this product|screenroom|own|first three months/i.test(t)) score += 1;
  return clampScore(score);
}

// Red-flag hints for the demo scorer, mirroring FirstCall's insights.py labels.
export function heuristicRedFlags(text, wasFollowUp) {
  const t = (text || "").trim();
  const flags = [];
  if (t.split(/\s+/).length < 15) flags.push({ label: "too_short", severity: "low", detail: "Answer is under 15 words — too thin to judge." });
  if (!/\d/.test(t) && !wasFollowUp) flags.push({ label: "no_numbers", severity: "low", detail: "No number or measurement named." });
  if (/^(yes|no|maybe|i don't know|not sure)\.?$/i.test(t)) flags.push({ label: "vague", severity: "medium", detail: "One-word / non-answer." });
  return flags;
}
