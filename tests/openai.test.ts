import test from "node:test";
import assert from "node:assert/strict";
import { askOpenAI } from "../src/openai.js";

const API_KEY = "test-api-key";

test("requires an API key before making a request", async () => {
  await assert.rejects(
    askOpenAI("hello", { apiKey: "" }),
    /Cloud fallback is not configured/
  );
});

test("sends a Responses API request and returns output_text", async () => {
  let requestedUrl = "";
  let requestInit: RequestInit | undefined;

  const answer = await askOpenAI("hello", {
    apiKey: API_KEY,
    model: "test-model",
    fetcher: async (input, init) => {
      requestedUrl = String(input);
      requestInit = init;
      return Response.json({ output_text: "  Hello from cloud  " });
    }
  });

  assert.equal(requestedUrl, "https://api.openai.com/v1/responses");
  assert.equal(answer, "Hello from cloud");
  assert.equal(requestInit?.method, "POST");
  assert.equal(new Headers(requestInit?.headers).get("authorization"), `Bearer ${API_KEY}`);
  const payload = JSON.parse(String(requestInit?.body)) as { model: string; input: Array<{ role: string; content: string }> };
  assert.equal(payload.model, "test-model");
  assert.equal(payload.input[1]?.role, "user");
  assert.equal(payload.input[1]?.content, "hello");
});

test("extracts output_text from structured response content", async () => {
  const answer = await askOpenAI("hello", {
    apiKey: API_KEY,
    fetcher: async () => Response.json({
      output: [{ content: [{ type: "output_text", text: "Structured answer" }] }]
    })
  });
  assert.equal(answer, "Structured answer");
});

test("sanitizes network and timeout failures", async () => {
  await assert.rejects(
    askOpenAI("hello", {
      apiKey: API_KEY,
      fetcher: async () => { throw new Error("secret socket detail"); }
    }),
    (error: Error) => error.message === "Cloud provider is temporarily unavailable" &&
      !error.message.includes("secret")
  );
});

test("sanitizes non-success provider responses", async () => {
  await assert.rejects(
    askOpenAI("hello", {
      apiKey: API_KEY,
      fetcher: async () => new Response("private provider detail", { status: 503 })
    }),
    (error: Error) => error.message === "Cloud provider request failed with status 503" &&
      !error.message.includes("private")
  );
});

test("rejects invalid JSON from the provider", async () => {
  await assert.rejects(
    askOpenAI("hello", {
      apiKey: API_KEY,
      fetcher: async () => new Response("not-json", { status: 200 })
    }),
    /Cloud provider returned an invalid response/
  );
});

test("rejects empty provider output", async () => {
  await assert.rejects(
    askOpenAI("hello", {
      apiKey: API_KEY,
      fetcher: async () => Response.json({ output_text: "   " })
    }),
    /Cloud provider returned an empty response/
  );
});
