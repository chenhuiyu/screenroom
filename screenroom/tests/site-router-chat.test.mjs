// site-router-chat.test.mjs — the OpenAI-shaped front door
// (functions/api/llm/chat/completions.js), the path the runtime engine and
// the trace's live peer step use when no visitor key is set.
// No live calls, no real keys: the "key" is an obviously fake test string
// and Google is always a stub fetch. Run:
//   node --test tests/site-router-chat.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  openAiToGemini,
  geminiToOpenAi,
  handleChatCompletions,
} from "../../functions/api/llm/chat/completions.js";
import { resetRateLimitsForTests } from "../../functions/api/llm.js";

const FAKE_KEY = "test-demo-key-not-real";
const ENV = { GEMINI_DEMO_KEY: FAKE_KEY };

function makeRequest({ method = "POST", body } = {}) {
  return new Request("https://screenroom-5br.pages.dev/api/llm/chat/completions", {
    method,
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7" },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

const TEXT_UPSTREAM = {
  candidates: [{ content: { parts: [{ text: "The desks are free." }] } }],
  usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 12, totalTokenCount: 132 },
};
const TOOL_UPSTREAM = {
  candidates: [
    {
      content: {
        parts: [
          { functionCall: { name: "website_get_screenroom_state", args: { request: "roles" } } },
        ],
      },
    },
  ],
};

function upstreamStub(json = TEXT_UPSTREAM) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => json };
  };
  return { calls, fetchImpl };
}

// ---- translation -----------------------------------------------------------

test("openAiToGemini: system becomes systemInstruction, roles map, config is set", () => {
  const out = openAiToGemini({
    model: "alibaba/qwen3.8-flash",
    messages: [
      { role: "system", content: "You are helpful." },
      { role: "user", content: "Hi." },
      { role: "assistant", content: "Hello." },
      { role: "user", content: "Roles?" },
    ],
  });
  assert.deepEqual(out.systemInstruction, { parts: [{ text: "You are helpful." }] });
  assert.deepEqual(
    out.contents.map((c) => c.role),
    ["user", "model", "user"],
  );
  assert.equal(out.contents[0].parts[0].text, "Hi.");
  assert.equal(out.generationConfig.temperature, 0.2);
  assert.equal("model" in out, false, "the requested model is never carried over");
});

test("openAiToGemini: tools become functionDeclarations with sanitised schemas", () => {
  const out = openAiToGemini({
    model: "gemini-3.5-flash-lite",
    messages: [{ role: "user", content: "What roles are open?" }],
    tools: [
      {
        type: "function",
        function: {
          name: "get_roles",
          description: "List roles.",
          parameters: {
            type: "object",
            properties: {
              request: { type: "string", description: "The request.", additionalProperties: false },
            },
            required: ["request"],
            additionalProperties: false,
            $schema: "http://json-schema.org/draft-07/schema#",
          },
        },
      },
    ],
  });
  assert.equal(out.tools.length, 1);
  const decl = out.tools[0].functionDeclarations[0];
  assert.equal(decl.name, "get_roles");
  assert.equal(decl.description, "List roles.");
  assert.equal("additionalProperties" in decl.parameters, false);
  assert.equal("$schema" in decl.parameters, false);
  assert.equal("additionalProperties" in decl.parameters.properties.request, false);
  assert.equal(decl.parameters.properties.request.type, "string");
});

test("openAiToGemini: a tool result becomes a functionResponse matched by tool_call_id", () => {
  const out = openAiToGemini({
    model: "gemini-3.5-flash-lite",
    messages: [
      { role: "user", content: "What roles are open?" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "get_roles", arguments: "{}" } },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: '{"roles": ["Applied AI Engineer"]}' },
    ],
  });
  assert.deepEqual(
    out.contents.map((c) => c.role),
    ["user", "model", "function"],
  );
  const responsePart = out.contents[2].parts[0].functionResponse;
  assert.equal(responsePart.name, "get_roles");
  assert.deepEqual(responsePart.response, { roles: ["Applied AI Engineer"] });
});

test("openAiToGemini: consecutive same-role turns merge (Gemini needs alternating roles)", () => {
  const out = openAiToGemini({
    model: "gemini-3.5-flash-lite",
    messages: [
      { role: "user", content: "One." },
      { role: "user", content: "Two." },
    ],
  });
  assert.equal(out.contents.length, 1);
  assert.equal(out.contents[0].parts.length, 2);
});

test("geminiToOpenAi: text becomes content with finish stop; a functionCall becomes a tool_call", () => {
  const text = geminiToOpenAi(TEXT_UPSTREAM);
  assert.equal(text.content, "The desks are free.");
  assert.deepEqual(text.toolCalls, []);
  assert.equal(text.finishReason, "stop");
  assert.equal(text.model, "gemini-3.5-flash-lite");
  assert.deepEqual(text.usage, { prompt_tokens: 120, completion_tokens: 12, total_tokens: 132 });

  const tool = geminiToOpenAi(TOOL_UPSTREAM);
  assert.equal(tool.content, "");
  assert.equal(tool.toolCalls.length, 1);
  assert.equal(tool.toolCalls[0].function.name, "website_get_screenroom_state");
  assert.deepEqual(JSON.parse(tool.toolCalls[0].function.arguments), { request: "roles" });
  assert.equal(tool.finishReason, "tool_calls");
});

// ---- handler -----------------------------------------------------------------

test("a text turn streams back as SSE with content and a stop finish reason", async () => {
  resetRateLimitsForTests();
  const { calls, fetchImpl } = upstreamStub();
  const res = await handleChatCompletions(
    makeRequest({ body: { model: "alibaba/qwen3.8-flash", messages: [{ role: "user", content: "Hi." }], stream: true } }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /"content":"The desks are free\."/);
  assert.match(text, /"finish_reason":"stop"/);
  assert.match(text, /\[DONE\]/);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.contents[0].parts[0].text, "Hi.");
  assert.equal(calls[0].url.includes("gemini-3.5-flash-lite:generateContent"), true);
  assert.equal(calls[0].init.headers["x-goog-api-key"], FAKE_KEY);
  assert.equal(calls[0].init.body.includes(FAKE_KEY), false);
});

test("a functionCall streams back as a tool_call the agent loop can run", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub(TOOL_UPSTREAM);
  const res = await handleChatCompletions(
    makeRequest({
      body: {
        model: "gemini-3.5-flash-lite",
        messages: [{ role: "user", content: "What roles are open?" }],
        tools: [
          { type: "function", function: { name: "get_roles", description: "List roles.", parameters: { type: "object", properties: {} } } },
        ],
        stream: true,
      },
    }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /"tool_calls"/);
  // The stub upstream answers with its canned functionCall
  // (website_get_screenroom_state), whatever tool was offered.
  assert.match(text, /"name":"website_get_screenroom_state"/);
  assert.match(text, /"finish_reason":"tool_calls"/);
});

test("stream: false returns one JSON chat.completion object", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const res = await handleChatCompletions(
    makeRequest({ body: { model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: "Hi." }], stream: false } }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.object, "chat.completion");
  assert.equal(data.choices[0].message.content, "The desks are free.");
  assert.equal(data.choices[0].finish_reason, "stop");
  assert.equal(data.model, "gemini-3.5-flash-lite");
});

test("GET is 405; empty messages is 400; the rate limit applies here too", async () => {
  resetRateLimitsForTests();
  const { onRequest } = await import("../../functions/api/llm/chat/completions.js");
  const get = await onRequest({ request: makeRequest({ method: "GET" }), env: ENV });
  assert.equal(get.status, 405);
  const { fetchImpl } = upstreamStub();
  const empty = await handleChatCompletions(
    makeRequest({ body: { model: "gemini-3.5-flash-lite", messages: [] } }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(empty.status, 400);
  const first = await handleChatCompletions(
    makeRequest({ body: { model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: "Hi." }] } }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(first.status, 200);
  const second = await handleChatCompletions(
    makeRequest({ body: { model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: "Hi again." }] } }),
    ENV,
    { fetchImpl, now: 1500 },
  );
  assert.equal(second.status, 429);
});
