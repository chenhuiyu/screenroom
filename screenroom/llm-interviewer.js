// llm-interviewer.js — the REAL LLM interviewer for ScreenRoom's page-level flows.
//
// The agent network (chat path) already scores through the LLM. This module is
// the same interviewer for the page itself: the one-click demo (demo-mode.js)
// and the tracker's "Score with LLM rubric" button (script.js). It never sees a
// key value: resolveLlmSetup returns availability, router, model and a provider
// label only — the key stays with the LlmClient, which sends it only to the
// configured router as an Authorization header. No key is ever logged or
// returned here.
//
// Two channels, by design: with a key the interviewer calls the provider
// directly ("byok"); without one it calls the site demo router, the
// same-origin /api/llm Pages Function (functions/api/llm.js), which serves
// gemini-3.5-flash-lite on the site's own demo key — no key is involved on
// the visitor's side at all. A visitor's key is never sent to the site
// router: when the resolved router is the publisher-funded one, the setup
// falls back to the manifest's byok_router, the same upgrade the runtime
// engine does.
//
// Two failure rules, by design:
// - askFollowUp never throws: on any LLM or parse failure it returns
//   { needed: false, reason: "follow-up skipped (LLM error)", error: true }.
// - scoreAnswer throws on parse/validation failure, so the caller can fall
//   back to the heuristic draft scorer for that answer only (scoreScreen
//   does this); a screen is never left unscored because the LLM errored.
import { RUBRIC, allQuestions } from "./data.js";
import { heuristicDraftScore } from "./scoring.js";
import { loadTabByokSetup } from "./runtime/byok.js";

/** Scored-by value saved on summaries the LLM rubric path produces. */
export const LLM_SCORED_BY = "llm-rubric";

export const LLM_SCORED_BY_NOTE = (model) =>
  `LLM rubric score — scored by ${model} against the published rubric, with evidence quoted from the answers. Not a hiring decision.`;

const GEMINI_ROUTER_HOST = "generativelanguage.googleapis.com";
const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_MODEL = "alibaba/qwen3.8-flash";

function hostOf(url) {
  try {
    return new URL(String(url || "")).host;
  } catch {
    return "";
  }
}

export function providerLabelForHost(host) {
  if (!host) return "LLM provider";
  if (host === GEMINI_ROUTER_HOST) return "Google AI Studio";
  if (host === "api.otari.ai") return "Otari";
  if (host === "eu.api.otari.ai") return "Otari EU";
  return host;
}

/**
 * The site demo router: the same-origin Pages Function (functions/api/llm.js)
 * that serves gemini-3.5-flash-lite on the site's own demo key, on a shared,
 * limited quota. Visitors without a key use it; visitors with a key never do
 * (their key goes only to the provider they picked).
 */
export const SITE_ROUTER_ENDPOINT = "/api/llm";
export const SITE_ROUTER_MODEL = GEMINI_DEFAULT_MODEL;
export const SITE_ROUTER_LABEL = "Site demo router (shared, limited quota)";

/**
 * Build a Gemini generateContent body from OpenAI-style chat messages (the
 * shape this interviewer's client.chat receives). System messages become the
 * systemInstruction; user and assistant turns become contents (assistant
 * turns use Gemini's "model" role). The interviewer never sends tools, so
 * no tool translation is needed here — the chat endpoint in
 * functions/api/llm/chat/completions.js handles that for the runtime engine.
 * generationConfig is always sent: low temperature keeps the strict-JSON
 * scoring answers stable.
 */
export function toGenerateContent({ messages }) {
  const systemTexts = [];
  const contents = [];
  for (const message of messages || []) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "system") {
      if (message.content) systemTexts.push(String(message.content));
      continue;
    }
    if (message.role === "assistant") {
      contents.push({ role: "model", parts: [{ text: String(message.content ?? "") }] });
      continue;
    }
    contents.push({ role: "user", parts: [{ text: String(message.content ?? "") }] });
  }
  const body = { contents };
  if (systemTexts.length) {
    body.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  body.generationConfig = { temperature: 0.2, maxOutputTokens: 2048 };
  return body;
}

/**
 * A duck-typed client with chat({model, messages}) that talks to the site
 * demo router instead of a provider: it POSTs a generateContent body to the
 * same-origin /api/llm endpoint and returns { content }. No key is involved
 * at all — there is nothing to send. fetchImpl is injectable for tests; in
 * the browser it is the global fetch. Throws on any non-OK status, so the
 * interviewer's existing failure rules apply (askFollowUp reports skipped,
 * scoreAnswer falls back to the heuristic for that answer only).
 */
export function createSiteRouterClient({
  fetchImpl = typeof fetch === "function" ? fetch : null,
  endpoint = SITE_ROUTER_ENDPOINT,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("createSiteRouterClient needs fetch.");
  }
  return {
    endpoint,
    channel: "site",
    async chat({ messages }) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toGenerateContent({ messages })),
      });
      if (!res.ok) {
        let detail = "";
        try {
          const data = await res.json();
          detail = typeof data?.error === "string" ? data.error : "";
        } catch {
          detail = "";
        }
        throw new Error(
          `Site demo router HTTP ${res.status}${detail ? `: ${detail}` : ""}. Add your own key for unlimited use.`,
        );
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      return { content: parts.filter((p) => typeof p?.text === "string").map((p) => p.text).join("") };
    },
  };
}

function sameUrl(left, right) {
  return String(left || "").replace(/\/+$/, "").toLowerCase() === String(right || "").replace(/\/+$/, "").toLowerCase();
}

/**
 * Work out whether the LLM is usable from the tab's BYOK setup and the site
 * manifest. Pure and testable: tabSetup is loadTabByokSetup() in the browser
 * (tests pass objects); manifest is agent-manifest.json parsed (tests pass
 * objects, the browser fetches it).
 *
 * Two channels:
 * - "byok": the tab has a usable key. The key goes straight to the provider
 *   the tab picked (never to the site router), exactly as before.
 * - "site": no usable key, and the site publishes a publisher-funded demo
 *   router (manifest llm_router.publisher_funded, base_url) — or the
 *   manifest could not be read at all (the page is served by the site, so
 *   its router is the fallback there). The interviewer then runs on the
 *   same-origin site demo router, gemini-3.5-flash-lite, shared limited
 *   quota. available is true on either channel; it is false only with no
 *   key and no site router (a manifest that declares no publisher funding).
 *
 * :return: { available, channel, channelLabel, baseUrl, model,
 *   providerLabel }. available is true only when a key is present or the
 *   site router applies. The key itself is never returned. baseUrl prefers
 *   the tab's router, then the manifest's llm_router.base_url, then the
 *   same-origin /api/llm endpoint. model prefers the tab's model, then
 *   gemini-3.5-flash-lite on the Gemini router or the site router, then
 *   alibaba/qwen3.8-flash (the Otari default).
 */
export function resolveLlmSetup({ tabSetup = {}, manifest = null } = {}) {
  const key = String(tabSetup?.key || "").trim();
  const hasKey = key.length > 0 && key !== "demo";
  const declared = manifest?.llm_router || {};
  const declaredUrl = String(declared.base_url || "").trim();
  const siteRouterDeclared =
    declared.publisher_funded === true && declared.mock !== true && !!declaredUrl;
  const siteRouterUrl = siteRouterDeclared ? declaredUrl : manifest === null ? SITE_ROUTER_ENDPOINT : "";
  const tabRouter = String(tabSetup?.router || "").trim();
  const baseUrl = tabRouter || declaredUrl || siteRouterUrl;
  const host = hostOf(baseUrl);
  if (hasKey) {
    // A visitor's key never goes to the site router: when the resolved
    // router is the publisher-funded one, fall back to the manifest's
    // byok_router — the same upgrade the runtime engine does. (A manifest
    // with no publisher-funded router is unaffected: its base_url stays the
    // router for the key, as before.)
    let url = baseUrl;
    if (siteRouterUrl && sameUrl(url, siteRouterUrl)) {
      url = String(declared.byok_router || "").trim();
      if (!url) {
        return {
          available: false,
          channel: "byok",
          channelLabel: "Your key",
          baseUrl: "",
          model: String(tabSetup?.model || "").trim() || DEFAULT_MODEL,
          providerLabel: "LLM provider",
        };
      }
    }
    const urlHost = hostOf(url);
    const model =
      String(tabSetup?.model || "").trim() ||
      (urlHost === GEMINI_ROUTER_HOST ? GEMINI_DEFAULT_MODEL : DEFAULT_MODEL);
    const providerLabel = providerLabelForHost(urlHost);
    return {
      available: true,
      channel: "byok",
      channelLabel: `Your key (${providerLabel})`,
      baseUrl: url,
      model,
      providerLabel,
    };
  }
  if (!siteRouterUrl) {
    return {
      available: false,
      channel: "site",
      channelLabel: SITE_ROUTER_LABEL,
      baseUrl,
      model: SITE_ROUTER_MODEL,
      providerLabel: "Site demo router",
    };
  }
  return {
    available: true,
    channel: "site",
    channelLabel: SITE_ROUTER_LABEL,
    baseUrl: siteRouterUrl,
    model: SITE_ROUTER_MODEL,
    providerLabel: "Site demo router",
  };
}

/**
 * Build the interviewer from this tab's BYOK setup, in the browser. With a
 * key it is the direct provider client, exactly as before; without one it is
 * the site demo router client (same-origin /api/llm, no key involved).
 * Returns null only when there is no usable key and no site router — the
 * caller then keeps the heuristic / human-calibration path. The key is read
 * here and handed straight to LlmClient; it is never stored on the
 * interviewer.
 */
export async function buildInterviewerFromTab() {
  let tabSetup = {};
  try {
    tabSetup = loadTabByokSetup();
  } catch {
    tabSetup = {};
  }
  let manifest = null;
  try {
    if (typeof fetch === "function") {
      const res = await fetch("./agent-manifest.json");
      if (res.ok) manifest = await res.json();
    }
  } catch {
    manifest = null;
  }
  const setup = resolveLlmSetup({ tabSetup, manifest });
  if (!setup.available || !setup.baseUrl) return null;
  if (setup.channel === "site") {
    if (typeof fetch !== "function") return null;
    return createInterviewer({ client: createSiteRouterClient(), setup });
  }
  const { LlmClient } = await import("./runtime/llm.js");
  const client = new LlmClient({
    baseUrl: setup.baseUrl,
    apiKey: tabSetup.key,
    trace: null,
    mock: false,
    publisherFunded: false,
  });
  return createInterviewer({ client, setup });
}

// ---- strict-JSON helpers ---------------------------------------------------

function extractJsonObject(text) {
  const raw = String(text || "");
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("LLM did not return JSON.");
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    throw new Error("LLM returned invalid JSON.");
  }
}

/** Case-insensitive, whitespace-normalised substring check for evidence quotes. */
export function quoteInAnswer(quote, answer) {
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const q = norm(quote);
  return q.length > 0 && norm(answer).includes(q);
}

function dimBlock(dimId) {
  const dim = RUBRIC.dimensions.find((d) => d.id === dimId);
  if (!dim) return null;
  const levels = Object.entries(dim.levels)
    .map(([score, text]) => `${score} — ${text}`)
    .join("; ");
  return `- ${dim.id} (${dim.name}): ${dim.whatItMeasures} Levels: ${levels}`;
}

function rubricText(dimIds) {
  return dimIds
    .map(dimBlock)
    .filter(Boolean)
    .join("\n");
}

function dimName(dimId) {
  return RUBRIC.dimensions.find((d) => d.id === dimId)?.name || dimId;
}

/**
 * A per-question scoreAnswer result is reusable for its question only when
 * it carries a whole-number 1-5 score for every dimension that question
 * maps to. Anything else (a failed per-question call, a partial result) is
 * not reused — scoreScreen scores that answer fresh instead.
 */
function validReuse(entry, question) {
  if (!entry || typeof entry !== "object" || !entry.scores || typeof entry.scores !== "object") return false;
  return (question.rubric || []).every((dimId) => {
    const value = entry.scores[dimId];
    return Number.isInteger(value) && value >= 1 && value <= 5;
  });
}

// ---- the interviewer -------------------------------------------------------

/**
 * Create the interviewer around a duck-typed client with chat({model, messages}).
 * In the browser the client is a real LlmClient (see buildInterviewerFromTab);
 * in tests it is a stub returning canned JSON. setup is resolveLlmSetup's
 * return value ({ model, baseUrl, providerLabel }).
 */
export function createInterviewer({ client, setup }) {
  if (!client || typeof client.chat !== "function") {
    throw new Error("createInterviewer needs a client with a chat() method.");
  }
  const model = setup?.model || DEFAULT_MODEL;

  async function callLlm(system, user) {
    const result = await client.chat({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    return String(result?.content || "");
  }

  /**
   * Decide whether an answer is too thin to judge against the rubric
   * dimensions it maps to. Never throws: on any LLM or parse failure it
   * returns { needed: false, reason: "follow-up skipped (LLM error)", error: true }.
   */
  async function askFollowUp({ question, answer, rubricDims }) {
    const q = typeof question === "string" ? { id: "", text: question, rubric: [] } : question || {};
    const dims = Array.isArray(rubricDims) && rubricDims.length ? rubricDims : q.rubric || [];
    try {
      const content = await callLlm(
        "You are the interviewer in a structured first-round screen for the Applied AI Engineer role at Meridian Labs. Reply with strict JSON only, no other text.",
        `Decide whether the candidate's answer below is too thin to judge against the rubric dimensions it maps to. If it is too thin, write ONE short follow-up question grounded in a specific thin or vague part of the answer. If the answer is already specific enough to score, say so. An answer that names its approach and the main trade-off is specific enough to score even without numbers — only ask when the answer is too thin to judge at all.

Question: ${q.text || ""}
Rubric dimensions this question maps to:
${rubricText(dims) || "(none listed)"}

Candidate's answer:
"${String(answer || "")}"

Reply with strict JSON only, no other text:
{"needed": true|false, "followUp": "<one short question, or null>", "reason": "<one plain sentence; quote the thin or vague part of the answer>"}`,
      );
      const parsed = extractJsonObject(content);
      const needed = parsed.needed === true;
      const followUp = typeof parsed.followUp === "string" && parsed.followUp.trim() ? parsed.followUp.trim() : null;
      const reason = typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : "";
      if (needed && !followUp) {
        return { needed: false, followUp: null, reason: reason || "follow-up skipped (no question returned)" };
      }
      return { needed, followUp: needed ? followUp : null, reason };
    } catch {
      return { needed: false, followUp: null, reason: "follow-up skipped (LLM error)", error: true };
    }
  }

  /**
   * Score ONE answer against ONLY the rubric dimensions mapped to its
   * question, against the published rubric levels. Returns
   * { scores, evidence, justifications, source: "llm" }.
   * Throws an Error with a plain message on parse or validation failure —
   * the caller falls back to the heuristic draft scorer for that answer.
   */
  async function scoreAnswer({ question, answer, followUp }) {
    const q = typeof question === "string" ? { id: question, text: question, rubric: [] } : question || {};
    const dims = (q.rubric || []).filter((id) => RUBRIC.dimensions.some((d) => d.id === id));
    const answerText = String(answer || "");
    // A follow-up answer is part of the candidate's response to this
    // question, so it counts toward the score — but only where it genuinely
    // answers the follow-up question with concrete detail. An empty,
    // evasive, or off-topic follow-up answer must not add (or subtract)
    // anything: the prompt says so, and the quote check below only accepts
    // evidence from the answer or the follow-up answer actually given.
    const followUpAnswer = String(followUp?.answer || "").trim();
    const followUpBlock =
      followUpAnswer
        ? `\nFollow-up asked: ${followUp.question || ""}\nCandidate's follow-up answer:\n"${followUpAnswer}"\nIf a follow-up answer is shown, use it only where it genuinely answers the follow-up question with concrete detail; ignore it where it is empty, evasive, or off-topic, and score the original answer alone.\n`
        : "";
    const evidenceText = followUpAnswer ? `${answerText}\n${followUpAnswer}` : answerText;
    const content = await callLlm(
      "You are scoring one answer from a structured first-round screen for the Applied AI Engineer role at Meridian Labs. Score only the listed dimensions, against the published rubric levels. Reply with strict JSON only, no other text.",
      `Score this answer against ONLY the rubric dimensions listed below. For each dimension, quote the exact words from the answer that earned the score, and write one plain sentence saying why. Calibration: use 3 for a correct answer that names the standard approach and the main trade-off, even without numbers; use 1 only for vague, incorrect, or evasive answers that name no approach; use 5 when the answer adds numbers, failure modes, or what the candidate would change.

Question: ${q.text || ""}
Candidate's answer:
"${answerText}"${followUpBlock}
Rubric dimensions to score:
${rubricText(dims) || "(none listed)"}

Reply with strict JSON only, no other text:
{"scores": {${dims.map((d) => `"${d}": 1`).join(", ")}}, "evidence": {${dims.map((d) => `"${d}": "<exact quote from the answer>"`).join(", ")}}, "justifications": {${dims.map((d) => `"${d}": "<one plain sentence>"`).join(", ")}}}`,
    );
    let parsed;
    try {
      parsed = extractJsonObject(content);
    } catch {
      throw new Error("LLM scoring failed: the model did not return valid JSON.");
    }
    const scores = {};
    const evidence = {};
    const justifications = {};
    for (const dimId of dims) {
      const value = parsed.scores?.[dimId];
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        throw new Error(
          `LLM scoring failed: invalid score for ${dimName(dimId)} (${JSON.stringify(value)} — expected a whole number from 1 to 5).`,
        );
      }
      scores[dimId] = value;
      const quote = typeof parsed.evidence?.[dimId] === "string" ? parsed.evidence[dimId].trim() : "";
      const justification =
        typeof parsed.justifications?.[dimId] === "string" ? parsed.justifications[dimId].trim() : "";
      if (!quote) {
        evidence[dimId] = "";
        justifications[dimId] =
          (justification ? `${justification} ` : "") + "(No evidence quote was given for this dimension.)";
      } else if (!quoteInAnswer(quote, evidenceText)) {
        evidence[dimId] = "";
        justifications[dimId] =
          (justification ? `${justification} ` : "") +
          "(Evidence quote dropped: it does not appear in the answer or the follow-up answer.)";
      } else {
        evidence[dimId] = quote;
        justifications[dimId] = justification;
      }
    }
    return { scores, evidence, justifications, source: "llm" };
  }

  /**
   * Score a finished 5-answer screen with the LLM, one scoreAnswer per
   * answer, and save the summary through the app. Per-dimension means are
   * taken across the answers that map to each dimension (the same
   * aggregation as scoring.js buildSummaryFromAnswers), rounded to whole
   * numbers. If scoreAnswer fails for one answer, that answer falls back to
   * the heuristic draft scorer and its justifications say so; the screen is
   * never left unscored because the LLM errored. Returns the saved summary
   * (or the save refusal, { ok: false, reason }, when it cannot be saved).
   * onActivity(kind, label, detail) is called for each LLM call and score,
   * when given (the demo and tracker pass their activity feed's log).
   *
   * perAnswerScores (optional): the per-question scoreAnswer results
   * already shown for these answers, as a plain object (or Map) keyed by
   * question id. When an answer has one, it is reused as-is — same
   * evidence, same scale, no second LLM sample — and the activity feed
   * says so. This is what stops the final verdict contradicting the
   * per-question scores the visitor just watched (a fresh re-score once
   * dropped Maya Rao's Q3 from 5/5 to 3/5 on the live run). An answer
   * with no usable per-question score is scored fresh here, exactly as
   * before. The tracker button passes nothing, so it still scores each
   * answer once, in this call only.
   */
  async function scoreScreen({ app, screen, onActivity, perAnswerScores }) {
    const activity = typeof onActivity === "function" ? onActivity : () => {};
    const questions = allQuestions();
    const qById = new Map(questions.map((qq) => [qq.id, qq]));
    const perDimScores = {};
    const perDimJustifications = {};
    for (const dim of RUBRIC.dimensions) {
      perDimScores[dim.id] = [];
      perDimJustifications[dim.id] = [];
    }
    for (const ans of screen.answers || []) {
      const baseId = String(ans.questionId || ans.question_id || "").split(":")[0];
      const question = qById.get(baseId);
      if (!question) continue;
      const transcript = ans.transcript || "";
      const reuseEntry =
        perAnswerScores instanceof Map ? perAnswerScores.get(baseId) : perAnswerScores?.[baseId];
      if (validReuse(reuseEntry, question)) {
        activity("note", `Reused ${baseId} per-question LLM score`, "same evidence — no re-score");
        for (const dimId of question.rubric || []) {
          if (!(dimId in perDimScores)) continue;
          perDimScores[dimId].push(reuseEntry.scores[dimId]);
          const quote = typeof reuseEntry.evidence?.[dimId] === "string" ? reuseEntry.evidence[dimId] : "";
          const justification =
            typeof reuseEntry.justifications?.[dimId] === "string" ? reuseEntry.justifications[dimId] : "";
          perDimJustifications[dimId].push(quote ? `"${quote}" — ${justification}` : justification);
          activity("score", `${baseId} · ${dimName(dimId)}: ${reuseEntry.scores[dimId]}/5`, quote || "");
        }
        continue;
      }
      activity("llm-call", `Scoring ${baseId} with ${model}…`, "");
      let result = null;
      try {
        result = await scoreAnswer({ question, answer: transcript });
        activity("llm-call", `Scored ${baseId}`, "LLM call done");
      } catch (err) {
        activity("error", `LLM scoring failed for ${baseId} — heuristic fallback`, err.message);
        const draft = heuristicDraftScore(transcript, baseId);
        for (const dimId of question.rubric || []) {
          if (!(dimId in perDimScores)) continue;
          perDimScores[dimId].push(draft);
          perDimJustifications[dimId].push(
            `Heuristic fallback (LLM scoring failed): draft score ${draft}/5 from the page's heuristic scorer.`,
          );
        }
        continue;
      }
      for (const dimId of question.rubric || []) {
        if (!(dimId in perDimScores)) continue;
        perDimScores[dimId].push(result.scores[dimId]);
        const quote = result.evidence[dimId];
        perDimJustifications[dimId].push(
          quote ? `"${quote}" — ${result.justifications[dimId]}` : result.justifications[dimId],
        );
        activity("score", `${baseId} · ${dimName(dimId)}: ${result.scores[dimId]}/5`, quote || "");
      }
    }
    const scores = {};
    const justifications = {};
    for (const dim of RUBRIC.dimensions) {
      const list = perDimScores[dim.id];
      if (list.length) {
        scores[dim.id] = Math.min(5, Math.max(1, Math.round(list.reduce((a, b) => a + b, 0) / list.length)));
        justifications[dim.id] = perDimJustifications[dim.id].join(" ");
      } else {
        scores[dim.id] = 3;
        justifications[dim.id] = "No answer mapped to this dimension; defaulted to 3/5.";
      }
    }
    const saved = app.saveScreenSummary({
      screenId: screen.id,
      scores,
      justifications,
      scoredBy: LLM_SCORED_BY,
      scoredByNote: LLM_SCORED_BY_NOTE(model),
    });
    if (!saved.ok) return saved;
    return saved.summary;
  }

  return {
    setup: {
      model,
      baseUrl: setup?.baseUrl || "",
      providerLabel: setup?.providerLabel || "",
      channel: setup?.channel || "byok",
      channelLabel: setup?.channelLabel || setup?.providerLabel || "",
    },
    askFollowUp,
    scoreAnswer,
    scoreScreen,
  };
}
