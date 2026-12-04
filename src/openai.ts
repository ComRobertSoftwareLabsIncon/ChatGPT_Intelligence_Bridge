import type { OpenAIResponsesPayload } from "./types.js";
const OPENAI_URL = "https://api.openai.com/v1/responses";
type ResponsesApiResult = { output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>; output_text?: string; };
export async function askOpenAI(userText: string): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured");
  const payload: OpenAIResponsesPayload = { model: process.env.OPENAI_MODEL || "gpt-6-luna", max_output_tokens: 700, input: [{ role: "system", content: "You are the cloud fallback for a voice assistant. Answer clearly and concisely. Do not claim to have performed actions you cannot perform. If a request requires an external action, explain what is needed." }, { role: "user", content: userText }] };
  const response = await fetch(OPENAI_URL, { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25_000) });
  if (!response.ok) { const detail = await response.text(); throw new Error(`OpenAI API returned ${response.status}: ${detail.slice(0, 500)}`); }
  const data = await response.json() as ResponsesApiResult;
  const outputText = data.output_text ?? data.output?.flatMap(item => item.content ?? []).filter(part => part.type === "output_text" && typeof part.text === "string").map(part => part.text).join("\n");
  if (!outputText?.trim()) throw new Error("OpenAI returned an empty response");
  return outputText.trim();
}