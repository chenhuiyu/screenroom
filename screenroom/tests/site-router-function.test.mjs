// site-router-function.test.mjs — the site demo router (functions/api/llm.js).
// No live calls, no real keys: the "key" here is an obviously fake test
// string, and Google is always a stub fetch. Run:
//   node --test tests/site-router-function.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  SITE_MODEL,
  MAX_BODY_BYTES,
  DAILY_CAP,
  handleLlmRequest,
  resetRateLimitsForTests,
} from "../../functions/api/llm.js";

const FAKE_KEY = "test-demo-key-not-real";
const ENV = { GEMINI_DEMO_KEY: FAKE_KEY };
const GOOD_BODY = {
  contents: [{ role: "user", parts: [{ text: "Hello." }] }],
  generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
};
const GOOD_UPSTREAM = {
  candidates: [{ content: { parts: [{ text: "Hello back." }] } }],
};

function makeRequest({ method = "POST", body = GOOD_BODY, headers = {} } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request("https://screenroom-5br.pages.dev/api/llm", {
    method,
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.1", ...headers },
    body: method === "POST" ? text : undefined,
  });
}

function upstreamStub({ status = 200, json = GOOD_UPSTREAM } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  return { calls, fetchImpl };
}

test("GET is refused with 405, proving the function exists", async () => {
  resetRateLimitsForTests();
  const { onRequest } = await import("../../functions/api/llm.js");
  const get = await onRequest({ request: makeRequest({ method: "GET" }), env: ENV });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("Allow"), "POST");
  // A POST with no body at all is a 400, not a crash.
  const empty = await handleLlmRequest(makeRequest({ body: "" }), ENV, {});
  assert.equal(empty.status, 400);
});

test("invalid JSON, non-object and missing contents are 400", async () => {
  resetRateLimitsForTests();
  for (const body of ["{not json", "[]", "null", "{}", { contents: [] }, { contents: [{ parts: [] }] }]) {
    const res = await handleLlmRequest(makeRequest({ body }), ENV, {});
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test("a contents entry with a bad role or a non-string part text is 400", async () => {
  resetRateLimitsForTests();
  const badRole = await handleLlmRequest(
    makeRequest({ body: { contents: [{ role: "alien", parts: [{ text: "hi" }] }] } }),
    ENV,
    {},
  );
  assert.equal(badRole.status, 400);
  const badPart = await handleLlmRequest(
    makeRequest({ body: { contents: [{ role: "user", parts: [{ text: 42 }] }] } }),
    ENV,
    {},
  );
  assert.equal(badPart.status, 400);
});

test("a generationConfig of the wrong type is 400; a missing one is fine", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const bad = await handleLlmRequest(
    makeRequest({ body: { contents: GOOD_BODY.contents, generationConfig: "fast" } }),
    ENV,
    { fetchImpl },
  );
  assert.equal(bad.status, 400);
  const ok = await handleLlmRequest(
    makeRequest({ body: { contents: GOOD_BODY.contents } }),
    ENV,
    { fetchImpl, now: 1000 },
  );
  assert.equal(ok.status, 200);
});

test("any model other than gemini-3.5-flash-lite is 400; the models/ prefix is accepted", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const wrong = await handleLlmRequest(
    makeRequest({ body: { ...GOOD_BODY, model: "gpt-4" } }),
    ENV,
    { fetchImpl },
  );
  assert.equal(wrong.status, 400);
  const prefixed = await handleLlmRequest(
    makeRequest({ body: { ...GOOD_BODY, model: `models/${SITE_MODEL}` } }),
    ENV,
    { fetchImpl, now: 5000 },
  );
  assert.equal(prefixed.status, 200);
});

test("a body over 64 KB is refused with 413", async () => {
  resetRateLimitsForTests();
  const big = "x".repeat(MAX_BODY_BYTES + 1);
  const res = await handleLlmRequest(makeRequest({ body: big }), ENV, {});
  assert.equal(res.status, 413);
});

test("no GEMINI_DEMO_KEY configured is 503, never a crash", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const res = await handleLlmRequest(makeRequest(), {}, { fetchImpl, now: 1000 });
  assert.equal(res.status, 503);
  assert.match(await res.text(), /not configured/);
});

test("a valid request is forwarded to Gemini with the key only in the header", async () => {
  resetRateLimitsForTests();
  const { calls, fetchImpl } = upstreamStub();
  const res = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), GOOD_UPSTREAM);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.match(call.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent/);
  assert.equal(call.init.headers["x-goog-api-key"], FAKE_KEY);
  assert.equal(call.init.method, "POST");
  assert.equal(call.url.includes(FAKE_KEY), false, "the key must not be in the URL");
  assert.equal(call.init.body.includes(FAKE_KEY), false, "the key must not be in the body");
  const sent = JSON.parse(call.init.body);
  assert.deepEqual(sent.contents, GOOD_BODY.contents);
  assert.deepEqual(sent.generationConfig, GOOD_BODY.generationConfig);
  assert.equal("model" in sent, false, "the model is in the URL, not the body");
  assert.equal(res.headers.get("X-Demo-Router-Remaining-Day"), String(DAILY_CAP - 1));
  const resText = await (await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 + 5000 })).text();
  assert.equal(resText.includes(FAKE_KEY), false, "the key must never appear in a response");
});

test("an upstream 429 keeps its status but gets a generic body (no upstream text, no key)", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub({
    status: 429,
    json: { error: { message: `quota exceeded for key ${FAKE_KEY}` } },
  });
  const res = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 });
  assert.equal(res.status, 429);
  const text = await res.text();
  assert.equal(text.includes(FAKE_KEY), false);
  assert.equal(text.includes("quota exceeded"), false);
  assert.match(text, /Upstream model error/);
});

test("two requests from one IP inside 2 seconds: the second is 429", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const first = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 });
  assert.equal(first.status, 200);
  const second = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1500 });
  assert.equal(second.status, 429);
  assert.match(await second.text(), /Too many requests/);
  const later = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 + 2000 });
  assert.equal(later.status, 200);
});

test("the daily cap is 200: the 201st request is 429 with the add-your-own-key message", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  let last;
  for (let i = 0; i < DAILY_CAP; i++) {
    last = await handleLlmRequest(
      makeRequest({ headers: { "CF-Connecting-IP": `203.0.113.${(i % 250) + 1}` } }),
      ENV,
      { fetchImpl, now: 1000 + i * 3000 },
    );
    assert.equal(last.status, 200, `request ${i + 1} should succeed`);
  }
  const over = await handleLlmRequest(
    makeRequest({ headers: { "CF-Connecting-IP": "203.0.113.250" } }),
    ENV,
    { fetchImpl, now: 1000 + DAILY_CAP * 3000 },
  );
  assert.equal(over.status, 429);
  assert.match(await over.text(), /daily quota is used up.*Add your own key/);
});

test("a rejected request does not consume quota", async () => {
  resetRateLimitsForTests();
  const { fetchImpl } = upstreamStub();
  const bad = await handleLlmRequest(makeRequest({ body: {} }), ENV, { fetchImpl, now: 1000 });
  assert.equal(bad.status, 400);
  const good = await handleLlmRequest(makeRequest(), ENV, { fetchImpl, now: 1000 });
  assert.equal(good.status, 200, "the 400 must not have counted as the IP's request");
});
