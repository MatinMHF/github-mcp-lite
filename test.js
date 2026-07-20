// Run: node test.js
import assert from "node:assert/strict";

process.env.GITHUB_PERSONAL_ACCESS_TOKEN ||= "dummy-token-for-import";
const { assertApiPath } = await import("./index.js");

// Anything that could redirect the bearer token off api.github.com must fail.
for (const bad of [
  "https://evil.example/x",
  "//evil.example/x",
  "repos/o/r",
  "",
  null,
  undefined,
  42,
]) {
  assert.throws(() => assertApiPath(bad), `should reject: ${JSON.stringify(bad)}`);
}

for (const ok of [
  "/user/repos",
  "/repos/o/r/code-scanning/alerts?state=open",
  "/repos/o/r/deployments",
]) {
  assert.equal(assertApiPath(ok), ok);
}

console.log("ok");
