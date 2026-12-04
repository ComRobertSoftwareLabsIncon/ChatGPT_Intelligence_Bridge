import type { OpenAIResponsesPayload } from "./types.js";

const OPENAI_URL = "https://api.openai.com/v1/responses";

type ResponsesApiResult = {
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  output_text?: string;
};

export interface OpenAIOptions {
  apiKey?: string;
  model?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export async function askOpenAI(userText: string, options: OpenAIOptions = {}): Promise<string> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("Cloud fallback is not configured");

  const payload: OpenAIResponsesPayload = {
    model: options.model ?? process.env.OPENAI_MODEL ?? "gpt-6-luna",
    max_output_tokens: 700,
    input: [
      {
        role: "system",
        content: "You are the cloud fallback for a voice assistant. Answer clearly and concisely. Do not claim to have performed actions you cannot perform. If a request requires an external action, explain what is needed."
      },
      { role: "user", content: userText }
    ]
  };

  const fetcher = options.fetcher ?? fetch;
  let response: Response;
  try {
    response = await fetcher(OPENAI_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? 25_000)
    });
  } catch {
    throw new Error("Cloud provider is temporarily unavailable");
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Cloud provider request failed with status ${response.status}`);
  }

  let data: ResponsesApiResult;
  try {
    data = await response.json() as ResponsesApiResult;
  } catch {
    throw new Error("Cloud provider returned an invalid response");
  }

  const outputText = data.output_text ??
    data.output?.flatMap((item) => item.content ?? [])
      .filter((part) => part.type === "output_text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");

  if (!outputText?.trim()) throw new Error("Cloud provider returned an empty response");
  return outputText.trim();
}
