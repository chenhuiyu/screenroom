// functions/api/llm/chat/completions.js — OpenAI-shaped front door to the
// ScreenRoom site demo router.
//
// The runtime's LlmClient speaks OpenAI chat completions (POST
// {baseUrl}/chat/completions, streamed SSE) — that is how the assistant chat
// and the trace's live peer step (step 5) reach a model. This endpoint lets
// that client run without a visitor key: it translates the OpenAI request
// into a Gemini generateContent call through the shared forwarder in
// ../llm.js (same key, same rate limits, same daily cap), then translates
// the answer back into OpenAI shape.
//
// Translation notes:
// - The requested model is accepted but ignored: this router serves exactly
//   one model, gemini-3.5-flash-lite, and the response names it.
// - tools become Gemini functionDeclarations (schemas are sanitised to the
//   fields Gemini accepts); a functionCall in the reply becomes an OpenAI
//   tool_call with finish_reason "tool_calls", so the agent loop can call
//   tools exactly as it would against a real OpenAI router.
// - Tool results (role "tool") become Gemini functionResponse parts, matched
//   to their call by tool_call_id. Assistant turns that made tool calls
//   become model turns carrying the functionCall parts.
// - The response streams as SSE when the request asks for a stream (the
//   runtime always does): one data event with the whole delta, one with the
//   finish reason, then [DONE]. With stream: false it returns one JSON
//   chat.completion object instead.

import {
  SITE_MODEL,
  MAX_BODY_BYTES,
  checkRateLimit,
  forwardToGemini,
} from "../../llm.js";

const ALLOWED_SCHEMA_KEYS = new Set([
  "type",
  "properties",
  "required",
  "description",
  "enum",
  "items",
  "format",
  "nullable",
]);

/**
 * Strip a JSON schema down to the keys Gemini's function declarations
 * accept (OpenAI schemas often carry additionalProperties and friends,
 * which Gemini rejects with a 400). Returns an object schema.
 */
export function sanitizeSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return { type: "OBJECT" };
  }
  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (!ALLOWED_SCHEMA_KEYS.has(key)) continue;
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, sub]) => [name, sanitizeSchema(sub)]),
      );
      continue;
    }
    if (key === "items") {
      out.items = sanitizeSchema(value);
      continue;
    }
    out[key] = value;
  }
  if (typeof out.type !== "string" || !out.type) out.type = "OBJECT";
  return out;
}

function mergeSameRole(contents) {
  const merged = [];
  for (const entry of contents) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === entry.role) {
      prev.parts.push(...entry.parts);
    } else {
      merged.push({ role: entry.role, parts: [...entry.parts] });
    }
  }
  return merged;
}

/**
 * Translate an OpenAI chat-completions request body into a Gemini
 * generateContent body. Returns { contents, systemInstruction?,
 * generationConfig, tools? }. The model is deliberately not carried over:
 * the forwarder always uses gemini-3.5-flash-lite.
 */
export function openAiToGemini(body) {
  const systemTexts = [];
  const contents = [];
  const toolNameById = new Map();
  for (const message of body.messages || []) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "system") {
      if (message.content) systemTexts.push(String(message.content));
      continue;
    }
    if (message.role === "user") {
      contents.push({ role: "user", parts: [{ text: String(message.content ?? "") }] });
      continue;
    }
    if (message.role === "assistant") {
      const parts = [];
      if (message.content) parts.push({ text: String(message.content) });
      for (const call of message.tool_calls || []) {
        if (call?.function?.name) toolNameById.set(call.id, call.function.name);
        let args = {};
        try {
          args = JSON.parse(call?.function?.arguments || "{}");
          if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
        } catch {
          args = {};
        }
        if (call?.function?.name) {
          parts.push({ functionCall: { name: call.function.name, args } });
        }
      }
      if (parts.length) contents.push({ role: "model", parts });
      continue;
    }
    if (message.role === "tool") {
      const name = toolNameById.get(message.tool_call_id) || message.name || "tool";
      let response = { result: String(message.content ?? "") };
      try {
        const parsed = JSON.parse(String(message.content));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) response = parsed;
      } catch {
        // Not JSON — keep the { result } wrapper.
      }
      contents.push({ role: "function", parts: [{ functionResponse: { name, response } }] });
      continue;
    }
  }
  let merged = mergeSameRole(contents);
  if (merged.length && merged[0].role !== "user") {
    merged = [{ role: "user", parts: [{ text: "Continue." }] }, ...merged];
  }
  if (!merged.length) {
    merged = [{ role: "user", parts: [{ text: "Hello." }] }];
  }
  const out = { contents: merged };
  if (systemTexts.length) {
    out.systemInstruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  out.generationConfig = { temperature: 0.2, maxOutputTokens: 2048 };
  if (Array.isArray(body.tools) && body.tools.length) {
    out.tools = [
      {
        functionDeclarations: body.tools
          .map((tool) => tool?.function)
          .filter((fn) => fn && typeof fn.name === "string" && fn.name)
          .map((fn) => ({
            name: fn.name,
            description: typeof fn.description === "string" ? fn.description : "",
            parameters: sanitizeSchema(fn.parameters),
          })),
      },
    ];
  }
  if (body.tool_choice === "none") {
    out.toolConfig = { functionCallingConfig: { mode: "NONE" } };
  }
  return out;
}

/**
 * Translate a Gemini generateContent response into OpenAI chat-completion
 * fields: { content, toolCalls, finishReason, model, usage? }.
 */
export function geminiToOpenAi(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const texts = [];
  const toolCalls = [];
  for (const part of parts) {
    if (typeof part?.text === "string" && part.text) texts.push(part.text);
    if (part?.functionCall?.name) {
      toolCalls.push({
        id: `call_${part.functionCall.name}_${Math.random().toString(36).slice(2, 10)}`,
        type: "function",
        function: {
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args ?? {}),
        },
      });
    }
  }
  const usage = data?.usageMetadata
    ? {
        prompt_tokens: data.usageMetadata.promptTokenCount ?? 0,
        completion_tokens: data.usageMetadata.candidatesTokenCount ?? 0,
        total_tokens: data.usageMetadata.totalTokenCount ?? 0,
      }
    : undefined;
  return {
    content: texts.join(""),
    toolCalls,
    finishReason: toolCalls.length ? "tool_calls" : "stop",
    model: SITE_MODEL,
    usage,
  };
}

function sseChunk(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function sseResponse(translated, created) {
  const id = `chatcmpl-site-${created}`;
  const base = { id, object: "chat.completion.chunk", created, model: SITE_MODEL };
  const delta = { role: "assistant" };
  if (translated.content) delta.content = translated.content;
  if (translated.toolCalls.length) delta.tool_calls = translated.toolCalls;
  const body =
    sseChunk({ ...base, choices: [{ index: 0, delta, finish_reason: null }] }) +
    sseChunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: translated.finishReason }] }) +
    "data: [DONE]\n\n";
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
  });
}

function jsonResponse(translated, created) {
  return new Response(
    JSON.stringify({
      id: `chatcmpl-site-${created}`,
      object: "chat.completion",
      created,
      model: SITE_MODEL,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: translated.content || null,
            ...(translated.toolCalls.length ? { tool_calls: translated.toolCalls } : {}),
          },
          finish_reason: translated.finishReason,
        },
      ],
      ...(translated.usage ? { usage: translated.usage } : {}),
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function errorJson(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function clientIp(request) {
  const direct = request.headers.get("CF-Connecting-IP");
  if (direct) return direct.trim();
  const forwarded = request.headers.get("X-Forwarded-For");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

export async function handleChatCompletions(request, env, deps = {}) {
  let text;
  try {
    text = await request.text();
  } catch {
    return errorJson({ error: { message: "Could not read the request body.", type: "invalid_request" } }, 400);
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return errorJson({ error: { message: "Request body too large (64 KB limit).", type: "invalid_request" } }, 413);
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return errorJson({ error: { message: "Request body must be valid JSON.", type: "invalid_request" } }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorJson({ error: { message: "Request body must be a JSON object.", type: "invalid_request" } }, 400);
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return errorJson({ error: { message: "messages must be a non-empty array.", type: "invalid_request" } }, 400);
  }
  const limit = checkRateLimit(clientIp(request), deps.now);
  if (!limit.ok) {
    const message =
      limit.reason === "daily-cap"
        ? "The site demo router's daily quota is used up. Add your own key for unlimited use."
        : "Too many requests — wait a moment and try again.";
    return errorJson({ error: { message, type: "rate_limit" } }, 429);
  }
  const geminiBody = openAiToGemini(body);
  const out = await forwardToGemini({ body: geminiBody, env, fetchImpl: deps.fetchImpl });
  if (out.status !== 200) {
    return errorJson({ error: { message: "Upstream model error.", type: "upstream_error" } }, out.status);
  }
  const translated = geminiToOpenAi(out.json);
  const created = Math.floor(Date.now() / 1000);
  if (body.stream === false) return jsonResponse(translated, created);
  return sseResponse(translated, created);
}

export async function onRequest(context) {
  if (context.request.method !== "POST") {
    return errorJson({ error: { message: "Method not allowed. Use POST.", type: "invalid_request" } }, 405);
  }
  return handleChatCompletions(context.request, context.env);
}
