// no-secrets-in-client.test.mjs — the client JavaScript the browser
// downloads must never contain a Google API key value (AIza…) or any other
// key material. The site demo router's key lives only in the
// GEMINI_DEMO_KEY environment variable, read server-side by
// functions/api/llm.js. Run:
//   node --test tests/no-secrets-in-client.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const screenroomRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const functionsRoot = join(screenroomRoot, "..", "functions");

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => join(dir, entry.name));
}

test("no client JavaScript served to the browser contains an AIza key", () => {
  const files = jsFiles(screenroomRoot);
  assert.ok(files.length > 5, "expected several client JS files");
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    assert.equal(text.includes("AIza"), false, `${file} must not contain an AIza key`);
    assert.equal(/otk_[A-Za-z0-9_-]{6,}/.test(text), false, `${file} must not contain an Otari key`);
  }
});

test("the Functions code contains no key value either — the key comes from the env var only", () => {
  const llm = readFileSync(join(functionsRoot, "api", "llm.js"), "utf8");
  assert.equal(llm.includes("AIza"), false, "llm.js must not contain an AIza key");
  assert.ok(llm.includes("GEMINI_DEMO_KEY"), "llm.js must read the key from the env var");
  // The chat endpoint never touches a key itself: it reuses the shared
  // forwarder from llm.js, which is the only place the env var is read.
  const chat = readFileSync(join(functionsRoot, "api", "llm", "chat", "completions.js"), "utf8");
  assert.equal(chat.includes("AIza"), false, "completions.js must not contain an AIza key");
  assert.equal(chat.includes("GEMINI_DEMO_KEY"), false, "completions.js must not read the key directly");
  assert.ok(chat.includes("forwardToGemini"), "completions.js must reuse the shared forwarder");
  assert.ok(chat.includes("../../llm.js"), "completions.js must import the shared module");
});
