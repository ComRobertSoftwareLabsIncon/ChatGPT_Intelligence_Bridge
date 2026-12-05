import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createBridgeServer } from "../src/server.js";

const TOKEN = "test-bridge-token";

async function withServer(
  run: (baseUrl: string) => Promise<void>,
  options: Parameters<typeof createBridgeServer>[0] = {}
): Promise<void> {
  const server = createBridgeServer({ token: TOKEN, ...options });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve())
    );
  }
}

const validBody = { text: "Hello CIB", local_result: "Local answer" };
const authHeaders = {
  authorization: `Bearer ${TOKEN}`,
  "content-type": "application/json"
};

test("health endpoint is available and does not expose secrets", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      ok: true,
      service: "chatgpt-intelligence-bridge"
    });
  });
});

test("rejects missing and incorrect bearer tokens", async () => {
  await withServer(async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validBody)
    });
    assert.equal(missing.status, 401);

    const incorrect = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: { ...authHeaders, authorization: "Bearer wrong-token" },
      body: JSON.stringify(validBody)
    });
    assert.equal(incorrect.status, 401);
  });
});

test("rejects unsupported content types", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/jsonp" },
      body: "not-json"
    });
    assert.equal(response.status, 415);
  });
});

test("rejects malformed JSON with a safe client error", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: "{invalid"
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { ok: false, error: "invalid JSON" });
  });
});

test("rejects oversized request bodies", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ text: "x".repeat(70_000), local_result: "ok" })
    });
    assert.equal(response.status, 413);
  });
});

test("routes valid requests locally and returns no-store headers", async () => {
  let calls = 0;
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json() as { route: string; spoken_text: string };
    assert.equal(body.route, "local");
    assert.equal(body.spoken_text, "Local answer");
    assert.equal(calls, 1);
  }, {
    handler: async (request) => {
      calls += 1;
      return {
        ok: true,
        route: "local",
        spoken_text: request.local_result,
        request_id: "test-request"
      };
    }
  });
});

test("rate limits repeated requests from the same client", async () => {
  await withServer(async (baseUrl) => {
    const send = () => fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(validBody)
    });

    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    const blocked = await send();
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
  }, {
    rateLimit: 2,
    rateWindowMs: 60_000
  });
});

test("supports an asynchronous shared rate limiter", async () => {
  let checkedKey = "";
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "17");
    assert.equal(checkedKey, "127.0.0.1");
  }, {
    rateLimiter: {
      async check(key) {
        checkedKey = key;
        return { allowed: false, retryAfterSeconds: 17 };
      }
    }
  });
});

test("does not expose internal provider errors to clients", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 502);
    const body = await response.text();
    assert.equal(body, JSON.stringify({ ok: false, error: "Bridge request failed" }));
    assert.equal(body.includes("private-provider-detail"), false);
  }, {
    handler: async () => {
      throw new Error("private-provider-detail");
    }
  });
});

test("returns 404 for unknown routes", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/unknown`);
    assert.equal(response.status, 404);
  });
});


test("returns a generic 503 when the rate limiter is unavailable", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      ok: false,
      error: "Service temporarily unavailable"
    });
  }, {
    rateLimiter: {
      check() {
        throw new Error("private-shared-store-detail");
      }
    }
  });
});

test("ignores spoofed X-Forwarded-For from an untrusted peer", async () => {
  let checkedKey = "";
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: { ...authHeaders, "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 429);
    assert.equal(checkedKey, "127.0.0.1");
  }, {
    trustedProxies: ["192.0.2.0/24"],
    rateLimiter: {
      check(key) {
        checkedKey = key;
        return { allowed: false, retryAfterSeconds: 1 };
      }
    }
  });
});

test("uses X-Forwarded-For only when the TCP peer is a trusted proxy", async () => {
  let checkedKey = "";
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/v1/bridge`, {
      method: "POST",
      headers: { ...authHeaders, "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify(validBody)
    });
    assert.equal(response.status, 429);
    assert.equal(checkedKey, "198.51.100.77");
  }, {
    trustedProxies: ["127.0.0.1/32"],
    rateLimiter: {
      check(key) {
        checkedKey = key;
        return { allowed: false, retryAfterSeconds: 1 };
      }
    }
  });
});
