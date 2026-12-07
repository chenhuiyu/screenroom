// functions/api/llm.js — ScreenRoom site demo router.
//
// A Cloudflare Pages Function: POST /api/llm proxies a Gemini generateContent
// request to gemini-3.5-flash-lite using the site's own demo key, so visitors
// (including judges) can run the real LLM interviewer without pasting a key.
//
// The key lives ONLY in the GEMINI_DEMO_KEY environment variable (set in the
// Cloudflare dashboard: Pages project "screenroom" → Settings → Environment
// variables → Production). It is never written to code, logs, or responses:
// it is sent only to Google as the x-goog-api-key header.
//
// Limits (in-memory counters, per isolate — approximate, not a hard global
// guarantee): 1 request per 2 seconds per IP, 200 requests per UTC day
// across all visitors. Anything over the limit gets HTTP 429 with a plain
// message and no key material. Bodies over 64 KB are refused with 413.
//
// This module also exports the shared pieces the OpenAI-shaped endpoint
// (functions/api/llm/chat/completions.js) reuses: validateGenerateContentBody,
// forwardToGemini, checkRateLimit, resetRateLimitsForTests.

/** The only model this router serves. */
export const SITE_MODEL = "gemini-3.5-flash-lite";

/** Largest request body accepted (bytes). */
export const MAX_BODY_BYTES = 64 * 1024;

/** Minimum gap between two requests from the same IP (ms). */
export const PER_IP_MIN_MS = 2000;

/** Maximum forwarded requests per UTC day, all visitors together. */
export const DAILY_CAP = 200;

const GEMINI_GENERATE_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${SITE_MODEL}:generateContent`;

// ---- rate limits (module state; reset in tests) ---------------------------

const ipLastSeen = new Map(); // ip -> timestamp (ms) of the last counted request
let dayBucket = { date: "", count: 0 };

export function resetRateLimitsForTests() {
  ipLastSeen.clear();
  dayBucket = { date: "", count: 0 };
}

function utcDate(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Count one request against the limits. Returns { ok: true, remaining } or
 * { ok: false, reason: "too-fast" | "daily-cap" }. Only called after the
 * request body has validated, so bad requests never consume quota.
 */
export function checkRateLimit(ip, nowMs = Date.now()) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  for (const [seenIp, at] of ipLastSeen) {
    if (now - at > PER_IP_MIN_MS) ipLastSeen.delete(seenIp);
  }
  const last = ipLastSeen.get(ip);
  if (last !== undefined && now - last < PER_IP_MIN_MS) {
    return { ok: false, reason: "too-fast" };
  }
  const today = utcDate(now);
  if (dayBucket.date !== today) dayBucket = { date: today, count: 0 };
  if (dayBucket.count >= DAILY_CAP) {
    return { ok: false, reason: "daily-cap" };
  }
  ipLastSeen.set(ip, now);
  dayBucket.count += 1;
  return { ok: true, remaining: DAILY_CAP - dayBucket.count };
}

function clientIp(request) {
  const direct = request.headers.get("CF-Connecting-IP");
  if (direct) return direct.trim();
  const forwarded = request.headers.get("X-Forwarded-For");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

// ---- validation ------------------------------------------------------------

const CONTENT_ROLES = new Set(["user", "model", "function"]);

/**
 * Validate a Gemini generateContent request body. Returns a plain error
 * message, or null when the body is acceptable. The model, when given, must
 * be the one this router serves; contents must be a non-empty array of
 * entries with non-empty parts; generationConfig, when given, must be an
 * object. Unknown fields are ignored, never forwarded.
 */
export function validateGenerateContentBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Request body must be a JSON object.";
  }
  if (
    body.model !== undefined &&
    body.model !== SITE_MODEL &&
    body.model !== `models/${SITE_MODEL}`
  ) {
    return `This router serves only ${SITE_MODEL}.`;
  }
  if (!Array.isArray(body.contents) || body.contents.length === 0) {
    return "contents must be a non-empty array.";
  }
  for (const entry of body.contents) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return "Each contents entry must be an object.";
    }
    if (entry.role !== undefined && !CONTENT_ROLES.has(entry.role)) {
      return "A contents entry role must be user, model, or function.";
    }
    if (!Array.isArray(entry.parts) || entry.parts.length === 0) {
      return "Each contents entry needs a non-empty parts array.";
    }
    for (const part of entry.parts) {
      if (!part || typeof part !== "object" || Array.isArray(part)) {
        return "Each part must be an object.";
      }
      if (part.text !== undefined && typeof part.text !== "string") {
        return "A part's text must be a string.";
      }
    }
  }
  if (body.systemInstruction !== undefined) {
    const instruction = body.systemInstruction;
    if (
      !instruction ||
      typeof instruction !== "object" ||
      Array.isArray(instruction) ||
      !Array.isArray(instruction.parts)
    ) {
      return "systemInstruction must be an object with a parts array.";
    }
  }
  if (
    body.generationConfig !== undefined &&
    (typeof body.generationConfig !== "object" ||
      body.generationConfig === null ||
      Array.isArray(body.generationConfig))
  ) {
    return "generationConfig must be an object.";
  }
  return null;
}

// ---- forwarding ------------------------------------------------------------

/**
 * Forward a validated generateContent body to Gemini. Returns
 * { status, json }. The demo key is sent only to Google, as the
 * x-goog-api-key header — never in the URL, never in a log, never in a
 * response. Upstream failures keep their status code but get a generic
 * body: the upstream error text is never passed through (it could carry
 * provider internals), and a failure is never reported as success.
 */
export async function forwardToGemini({ body, env, fetchImpl = fetch }) {
  const key = String(env?.GEMINI_DEMO_KEY || "").trim();
  if (!key) {
    return { status: 503, json: { error: "Site demo router is not configured yet." } };
  }
  const payload = { contents: body.contents };
  if (body.systemInstruction) payload.systemInstruction = body.systemInstruction;
  if (body.generationConfig) payload.generationConfig = body.generationConfig;
  if (body.tools) payload.tools = body.tools;
  if (body.toolConfig) payload.toolConfig = body.toolConfig;
  let res;
  try {
    res = await fetchImpl(GEMINI_GENERATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(payload),
    });
  } catch {
    return { status: 502, json: { error: "Could not reach the model provider." } };
  }
  if (!res.ok) {
    return { status: res.status, json: { error: "Upstream model error." } };
  }
  let data;
  try {
    data = await res.json();
  } catch {
    return { status: 502, json: { error: "Upstream model returned an unreadable response." } };
  }
  return { status: 200, json: data };
}

// ---- handler -----------------------------------------------------------------

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

/**
 * Handle one POST /api/llm request. Exported for tests; onRequest is the
 * Pages Functions entry point. deps: { now, fetchImpl } — both injectable
 * in tests (now fakes the clock for the rate limiter; fetchImpl fakes Google).
 */
export async function handleLlmRequest(request, env, deps = {}) {
  let text;
  try {
    text = await request.text();
  } catch {
    return jsonResponse({ error: "Could not read the request body." }, 400);
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body too large (64 KB limit)." }, 413);
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  const invalid = validateGenerateContentBody(body);
  if (invalid) return jsonResponse({ error: invalid }, 400);
  const limit = checkRateLimit(clientIp(request), deps.now);
  if (!limit.ok) {
    if (limit.reason === "daily-cap") {
      return jsonResponse(
        { error: "The site demo router's daily quota is used up. Add your own key for unlimited use." },
        429,
      );
    }
    return jsonResponse(
      { error: "Too many requests — wait a moment and try again." },
      429,
      { "Retry-After": "2" },
    );
  }
  const out = await forwardToGemini({ body, env, fetchImpl: deps.fetchImpl });
  return jsonResponse(out.json, out.status, {
    "X-Demo-Router-Remaining-Day": String(limit.remaining),
  });
}

export async function onRequest(context) {
  if (context.request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Use POST." }, 405, { Allow: "POST" });
  }
  return handleLlmRequest(context.request, context.env);
}
