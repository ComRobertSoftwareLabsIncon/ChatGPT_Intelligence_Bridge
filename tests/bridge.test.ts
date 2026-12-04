import test from "node:test";
import assert from "node:assert/strict";
import { handleBridge } from "../src/bridge.js";
import type { BridgeRequest } from "../src/types.js";

const request: BridgeRequest = {
  text: "Olá, CIB",
  local_result: "Resposta local"
};

test("uses the local result without calling the cloud fallback", async () => {
  let cloudCalls = 0;
  const result = await handleBridge(request, async () => {
    cloudCalls += 1;
    return "Resposta da nuvem";
  });

  assert.equal(result.ok, true);
  assert.equal(result.route, "local");
  assert.equal(result.spoken_text, "Resposta local");
  assert.equal(cloudCalls, 0);
  assert.ok(result.request_id.length > 0);
});

test("calls the cloud fallback only when NEED_CLOUD is explicit", async () => {
  let receivedText = "";
  const result = await handleBridge(
    { ...request, local_result: "NEED_CLOUD: não consegui responder localmente" },
    async (text) => {
      receivedText = text;
      return "Resposta da nuvem";
    }
  );

  assert.equal(result.route, "openai");
  assert.equal(result.spoken_text, "Resposta da nuvem");
  assert.equal(receivedText, request.text);
});

test("accepts the NEED_CLOUD marker case-insensitively", async () => {
  const result = await handleBridge(
    { ...request, local_result: "need_cloud: fallback" },
    async () => "Cloud answer"
  );

  assert.equal(result.route, "openai");
});

test("rejects an empty user prompt", async () => {
  await assert.rejects(
    handleBridge({ ...request, text: "   " }),
    /text is required/
  );
});

test("rejects an empty local result", async () => {
  await assert.rejects(
    handleBridge({ ...request, local_result: "   " }),
    /local_result is required/
  );
});

test("rejects a user prompt above the configured limit", async () => {
  await assert.rejects(
    handleBridge({ ...request, text: "x".repeat(12_001) }),
    /text exceeds maximum length/
  );
});

test("rejects a local result above the configured limit", async () => {
  await assert.rejects(
    handleBridge({ ...request, local_result: "x".repeat(16_001) }),
    /local_result exceeds maximum length/
  );
});
