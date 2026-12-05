import type { BridgeRequest } from "./types.js";

const MAX_INPUT = 12_000;
const MAX_LOCAL = 16_000;
const MAX_SESSION_ID = 128;

export class RequestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestValidationError";
  }
}

export function parseBridgeRequest(value: unknown): BridgeRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RequestValidationError("request body must be a JSON object");
  }

  const body = value as Record<string, unknown>;
  const allowedKeys = new Set(["text", "local_result", "session_id"]);
  if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
    throw new RequestValidationError("request contains unsupported fields");
  }

  if (typeof body.text !== "string" || !body.text.trim()) {
    throw new RequestValidationError("text is required");
  }
  if (body.text.trim().length > MAX_INPUT) {
    throw new RequestValidationError("text exceeds maximum length");
  }

  if (typeof body.local_result !== "string" || !body.local_result.trim()) {
    throw new RequestValidationError("local_result is required");
  }
  if (body.local_result.trim().length > MAX_LOCAL) {
    throw new RequestValidationError("local_result exceeds maximum length");
  }

  if (body.session_id !== undefined) {
    if (
      typeof body.session_id !== "string" ||
      body.session_id.length > MAX_SESSION_ID ||
      /[\u0000-\u001f\u007f]/.test(body.session_id)
    ) {
      throw new RequestValidationError("session_id is invalid");
    }
  }

  return {
    text: body.text,
    local_result: body.local_result,
    ...(typeof body.session_id === "string" ? { session_id: body.session_id } : {})
  };
}
