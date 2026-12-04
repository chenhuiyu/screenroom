// ScreenRoom data — all mock / fictional. Meridian Labs is a fictional company.
// This module is the single source of truth for the page (script.js), the agent
// actions (site-actions.js) and the bridge (bridge/bridge-actions.js).
// Rubric, questions and the Applied AI Engineer JD are adapted from the FirstCall
// hackathon project (~/workspace/twilio-voice-hackathon/firstcall/data/).

export const COMPANY = "Meridian Labs";
export const COMPANY_NOTE = "Meridian Labs is a fictional company created for this demo. No real hiring happens here.";

export const ROLES = [
  {
    id: "applied-ai-engineer",
    title: "Applied AI Engineer",
    team: "Applied AI — customer-facing LLM products",
    location: "Singapore (hybrid)",
    summary: "Build and ship LLM-powered product features end to end: retrieval, evals, guardrails, and production serving. This is the role the first-round screen is for.",
    interviewFocus: "This screen checks whether the candidate has actually shipped LLM products, can reason about retrieval and evals, and can communicate clearly under time pressure — not trivia.",
    mustHaves: [
      "3+ years building production ML / LLM systems in Python",
      "Hands-on retrieval / RAG: embeddings, ranking, and measuring retrieval quality",
      "Experience designing evals for LLM features and shipping model changes safely",
      "Production debugging: latency, cost, quality regressions, and guardrails",
    ],
    niceToHaves: [
      "Multimodal models or embedding models",
      "Experience taking an LLM product from 0 to 1",
      "Familiarity with voice / conversational agents",
    ],
  },
  {
    id: "ml-platform-engineer",
    title: "ML Platform Engineer",
    team: "ML Platform — model serving and training infra",
    location: "Singapore (hybrid)",
    summary: "Own the platform other ML engineers build on: model serving, GPU scheduling, feature pipelines and the eval harness that gates every release.",
    interviewFocus: "This screen checks whether the candidate has run ML systems in production at real scale, can reason about latency, cost and reliability trade-offs, and can explain infra decisions to product engineers — not trivia.",
    mustHaves: [
      "3+ years running ML systems in production (serving, batch or streaming)",
      "Hands-on model serving: batching, caching, quantization, autoscaling",
      "Experience with GPU scheduling, cost control and incident response",
      "Strong Python, plus one infra language (Go, Rust or C++)",
    ],
    niceToHaves: [
      "Built an eval or experiment platform other teams use",
      "Experience with LLM serving (vLLM, TensorRT-LLM or similar)",
      "Familiarity with Kubernetes and observability tooling",
    ],
  },
];

export const RUBRIC = {
  scale: "1-5 per dimension. 1 = clear no, 3 = meets the bar with gaps, 5 = clearly above bar. Scores are never revealed to the candidate during the screen.",
  dimensions: [
    {
      id: "technical_depth",
      name: "Technical depth",
      whatItMeasures: "Real, specific knowledge of LLM systems: retrieval, ranking, evals, serving — not buzzwords.",
      levels: {
        1: "Vague or incorrect claims; cannot explain how their own system worked.",
        3: "Explains their system correctly; knows standard approaches and trade-offs.",
        5: "Precise, first-principles reasoning; names failure modes, numbers, and what they would change next time.",
      },
    },
    {
      id: "problem_solving",
      name: "Problem-solving / follow-up quality",
      whatItMeasures: "How the candidate reasons when pushed: do follow-up answers get sharper or fall apart?",
      levels: {
        1: "Cannot adapt; repeats the same answer or dodges the follow-up.",
        3: "Engages with the follow-up; gives a reasonable approach with some gaps.",
        5: "Breaks the problem down, considers alternatives, and states assumptions and how to test them.",
      },
    },
    {
      id: "communication",
      name: "Communication clarity",
      whatItMeasures: "Can a non-expert follow the answer in one listen? Structured, concise, concrete.",
      levels: {
        1: "Rambling, jargon-heavy, or too short to judge.",
        3: "Mostly clear; some structure; needs prompting to be concrete.",
        5: "Crisp and structured: context, decision, result — with a concrete example.",
      },
    },
    {
      id: "motivation_fit",
      name: "Motivation / role fit",
      whatItMeasures: "Genuine interest in this role and a realistic view of the work (shipping, evals, production).",
      levels: {
        1: "No clear reason for this role; wants any LLM job.",
        3: "Plausible interest; connects past work to the role at a high level.",
        5: "Specific, credible fit: names what excites them about this product and what they want to own.",
      },
    },
  ],
};

export const QUESTIONS = {
  timeBudgetMinutes: 8,
  totalCoreQuestions: 4,
  maxFollowupsPerQuestion: 1,
  questions: [
    {
      id: "q1_build_0_to_1",
      rubric: ["technical_depth", "communication"],
      text: "Walk me through an LLM product you built from zero to one. What was the hardest trade-off you made?",
      followUp: "What did you measure to know that trade-off was the right call, and what would you change if you rebuilt it today?",
    },
    {
      id: "q2_retrieval",
      rubric: ["technical_depth", "problem_solving"],
      text: "How would you design retrieval for a product catalog with ten million items, where shoppers describe what they want in plain language?",
      followUp: "How would you measure whether retrieval got better or worse after a change?",
    },
    {
      id: "q3_evals",
      rubric: ["technical_depth", "problem_solving"],
      text: "How do you use evals to decide whether a new model version is actually better before you ship it?",
      followUp: "What would you do if offline evals improved but live user feedback got worse?",
    },
    {
      id: "q4_production",
      rubric: ["problem_solving", "communication"],
      text: "Tell me about a time a model got worse in production. How did you find the cause?",
      followUp: "What guardrail or monitor would you add so you catch it faster next time?",
    },
  ],
  closingQuestion: {
    id: "q5_motivation",
    rubric: ["motivation_fit"],
    text: "Last one: why this role, and what do you most want to own in the first three months?",
  },
};

/** All five screen questions in order (4 core + closing). */
export function allQuestions() {
  return [...QUESTIONS.questions, QUESTIONS.closingQuestion];
}

/** Screen slots: the next 5 weekdays from `from`, at 10:00, 14:00 and 16:00. */
export function slotsFor(from) {
  const slots = [];
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (slots.length < 15) {
    day.setDate(day.getDate() + 1);
    const dow = day.getDay();
    if (dow === 0 || dow === 6) continue;
    for (const time of ["10:00", "14:00", "16:00"]) {
      const y = day.getFullYear();
      const m = String(day.getMonth() + 1).padStart(2, "0");
      const d = String(day.getDate()).padStart(2, "0");
      slots.push({ id: `${y}-${m}-${d}-${time.replace(":", "")}`, date: `${y}-${m}-${d}`, time });
    }
  }
  return slots;
}

/**
 * Turn per-dimension scores (1-5) into the overall score and recommendation.
 * Same thresholds as FirstCall: Strong yes >= 4.0, Yes >= 3.0, otherwise No.
 */
export function computeSummary(scores) {
  const dims = {};
  let total = 0;
  for (const dim of RUBRIC.dimensions) {
    const score = scores[dim.id];
    dims[dim.id] = { name: dim.name, score };
    total += score;
  }
  const overall = Math.round((total / RUBRIC.dimensions.length) * 10) / 10;
  const recommendation = overall >= 4.0 ? "Strong yes" : overall >= 3.0 ? "Yes" : "No";
  const strengths = RUBRIC.dimensions.filter((d) => scores[d.id] >= 4).map((d) => d.name);
  const risks = RUBRIC.dimensions.filter((d) => scores[d.id] < 3).map((d) => d.name);
  return {
    overallScore: overall,
    recommendation,
    dimensionScores: dims,
    strengths: strengths.length ? strengths : ["No dimension scored 4 or above; see transcripts for detail."],
    risks: risks.length ? risks : ["No dimension scored below 3; no major risk flagged in this screen."],
  };
}

/** Next-step interview questions for the human interviewer, aimed at the weakest dimensions. */
export function nextStepQuestions(dimensionScores) {
  const weakest = [...RUBRIC.dimensions]
    .sort((a, b) => dimensionScores[a.id].score - dimensionScores[b.id].score)
    .slice(0, 2);
  const bank = {
    technical_depth: "Ask them to whiteboard the retrieval stack of their last project, including the numbers they measured.",
    problem_solving: "Give them a live incident (e.g. p95 doubled after a deploy) and watch how they narrow it down.",
    communication: "Ask for the one-paragraph version of their proudest project, as if explaining it to a PM.",
    motivation_fit: "Ask what part of this role they would find boring, and how they would handle that quarter.",
  };
  return weakest.map((d) => ({ dimension: d.id, question: bank[d.id] }));
}
