// llm-routers.test.mjs — router wiring for ScreenRoom's two LLM paths.
// No live calls, no real keys: all key values here are obviously fake placeholders.
// Verified live 2026-12-05 (see LLM_SETUP.md): gemini-3.5-flash-lite answers via the
// runtime LlmClient over Google's OpenAI-compatible endpoint; Otari with no key
// refuses with a clear message instead of crashing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { LlmClient } from "../runtime/llm.js";
import { selectTopRouter } from "../runtime/engine.js";
import { providerForApiKey } from "../runtime/ui.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "agent-manifest.json"), "utf8"));

const GEMINI_ROUTER = "https://generativelanguage.googleapis.com/v1beta/openai";
const OTARI_ROUTER = "https://api.otari.ai/api/v1";
const SITE_ROUTER = "https://screenroom-5br.pages.dev/api/llm";
const FAKE_GEMINI_KEY = "AQ.__fake__";
const FAKE_OTARI_KEY = "otk_FAKE";

test("manifest declares the site demo router as default (publisher-funded) and Otari as BYOK router", () => {
  assert.equal(manifest.llm_router.base_url, SITE_ROUTER);
  assert.equal(manifest.llm_router.byok_router, OTARI_ROUTER);
  assert.equal(manifest.llm_router.publisher_funded, true);
  assert.equal(manifest.llm_router.mock, false);
});

test("no key and no override uses the site router, publisher-funded, no key needed", () => {
  const sel = selectTopRouter(manifest, "", "", "");
  assert.equal(sel.baseUrl, SITE_ROUTER);
  assert.equal(sel.mock, false);
  assert.equal(sel.publisherFunded, true);
  assert.equal(sel.upgradedToByok, false);
});

test("a key with the site router as override upgrades to the Otari BYOK router — the key never goes to the site router", () => {
  const sel = selectTopRouter(manifest, SITE_ROUTER, FAKE_GEMINI_KEY, "gemini-3.5-flash-lite");
  assert.equal(sel.baseUrl, OTARI_ROUTER);
  assert.equal(sel.publisherFunded, false);
  assert.equal(sel.upgradedToByok, true);
});

test("a Gemini key with a Gemini router override stays on Google, never Otari", () => {
  const sel = selectTopRouter(manifest, GEMINI_ROUTER, FAKE_GEMINI_KEY, "gemini-3.5-flash-lite");
  assert.equal(sel.baseUrl, GEMINI_ROUTER);
  assert.equal(sel.mock, false);
  assert.equal(sel.publisherFunded, false);
});

test("no router override keeps the Otari default (BYOK upgrade)", () => {
  const sel = selectTopRouter(manifest, "", FAKE_GEMINI_KEY, "");
  assert.equal(sel.baseUrl, OTARI_ROUTER);
  assert.equal(sel.upgradedToByok, true);
});

test("key prefixes route to the right provider preset", () => {
  assert.equal(providerForApiKey(FAKE_GEMINI_KEY)?.name, "Google AI Studio");
  assert.equal(providerForApiKey("AIzaFAKE")?.name, "Google AI Studio");
  assert.equal(providerForApiKey(FAKE_OTARI_KEY)?.name, "Otari");
  assert.equal(providerForApiKey("otk_v1_eu_X")?.name, "Otari EU");
  assert.equal(providerForApiKey(""), null);
});

test("Otari with no key fails closed with a clear message, no crash", async () => {
  const client = new LlmClient({ baseUrl: OTARI_ROUTER, apiKey: "", trace: null, mock: false, publisherFunded: false });
  await assert.rejects(
    () => client.chat({ model: "alibaba/qwen3.8-flash", messages: [{ role: "user", content: "hi" }], tools: [] }),
    /An AI provider key is required for api\.otari\.ai/
  );
});

test("Gemini with no key also fails closed instead of calling Google", async () => {
  const client = new LlmClient({ baseUrl: GEMINI_ROUTER, apiKey: "", trace: null, mock: false, publisherFunded: false });
  await assert.rejects(
    () => client.chat({ model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: "hi" }], tools: [] }),
    /An AI provider key is required for generativelanguage\.googleapis\.com/
  );
});
