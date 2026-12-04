import { randomUUID } from "node:crypto";
import { askOpenAI } from "./openai.js";
import type { BridgeRequest, BridgeResponse } from "./types.js";

const MAX_INPUT = 12_000;
const MAX_LOCAL = 16_000;
const CLOUD_MARKER = "NEED_CLOUD";

type CloudFallback = (text: string) => Promise<string>;

export async function handleBridge(
  input: BridgeRequest,
  cloudFallback: CloudFallback = askOpenAI
): Promise<BridgeResponse> {
  const text = input.text.trim();
  const localResult = input.local_result.trim();

  if (!text) throw new Error("text is required");
  if (text.length > MAX_INPUT) throw new Error("text exceeds maximum length");
  if (!localResult) throw new Error("local_result is required");
  if (localResult.length > MAX_LOCAL) throw new Error("local_result exceeds maximum length");

  const requestId = randomUUID();
  const needsCloud = localResult.toUpperCase().startsWith(CLOUD_MARKER);

  if (!needsCloud) {
    return {
      ok: true,
      route: "local",
      spoken_text: localResult,
      request_id: requestId
    };
  }

  const answer = await cloudFallback(text);
  return {
    ok: true,
    route: "openai",
    spoken_text: answer,
    request_id: requestId
  };
}
