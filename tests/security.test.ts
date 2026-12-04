import test from "node:test";
import assert from "node:assert/strict";
import { parseBridgeRequest, RequestValidationError } from "../src/validation.js";
import { createRateLimiter } from "../src/rate-limit.js";

test("accepts a valid bridge request", () => {
  assert.deepEqual(parseBridgeRequest({
    text: "Hello",
    local_result: "Local answer",
    session_id: "session-1"
  }), {
    text: "Hello",
    local_result: "Local answer",
    session_id: "session-1"
  });
});

test("rejects non-object request bodies", () => {
  assert.throws(() => parseBridgeRequest([]), RequestValidationError);
  assert.throws(() => parseBridgeRequest(null), RequestValidationError);
});

test("rejects unexpected request properties", () => {
  assert.throws(() => parseBridgeRequest({
    text: "Hello",
    local_result: "Answer",
    api_key: "must-not-be-accepted"
  }), /unsupported fields/);
});

test("rejects invalid and oversized session identifiers", () => {
  assert.throws(() => parseBridgeRequest({
    text: "Hello",
    local_result: "Answer",
    session_id: "bad\nvalue"
  }), /session_id is invalid/);
  assert.throws(() => parseBridgeRequest({
    text: "Hello",
    local_result: "Answer",
    session_id: "x".repeat(129)
  }), /session_id is invalid/);
});

test("enforces request text length limits", () => {
  assert.throws(() => parseBridgeRequest({
    text: "x".repeat(12_001),
    local_result: "Answer"
  }), /text exceeds maximum length/);
  assert.throws(() => parseBridgeRequest({
    text: "Hello",
    local_result: "x".repeat(16_001)
  }), /local_result exceeds maximum length/);
});

test("rate limiter permits the configured number and blocks the next request", () => {
  let currentTime = 1_000;
  const limiter = createRateLimiter({
    limit: 2,
    windowMs: 10_000,
    now: () => currentTime
  });

  assert.equal(limiter.check("client-a").allowed, true);
  assert.equal(limiter.check("client-a").allowed, true);
  const blocked = limiter.check("client-a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 10);

  currentTime += 10_000;
  assert.equal(limiter.check("client-a").allowed, true);
});

test("rate limiter bounds the number of tracked clients", () => {
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 10_000,
    maxKeys: 1,
    now: () => 1_000
  });

  assert.equal(limiter.check("client-a").allowed, true);
  assert.equal(limiter.check("client-b").allowed, false);
});


test("rate limiter enforces its limit under concurrent checks", async () => {
  const limit = 7;
  const limiter = createRateLimiter({
    limit,
    windowMs: 10_000,
    now: () => 1_000
  });

  const results = await Promise.all(
    Array.from({ length: 100 }, () => Promise.resolve(limiter.check("same-client")))
  );

  assert.equal(results.filter((result) => result.allowed).length, limit);
  assert.equal(results.filter((result) => !result.allowed).length, 100 - limit);
});

test("rate limiter isolates independent clients", () => {
  const limiter = createRateLimiter({
    limit: 1,
    windowMs: 10_000,
    now: () => 1_000
  });

  assert.equal(limiter.check("client-a").allowed, true);
  assert.equal(limiter.check("client-a").allowed, false);
  assert.equal(limiter.check("client-b").allowed, true);
});


import { createSharedRateLimiter } from "../src/shared-rate-limit.js";

test("shared rate limiter hashes client keys and enforces the atomic count", async () => {
  const records = new Map<string, { count: number; resetAt: number }>();
  const receivedKeys: string[] = [];
  const limiter = createSharedRateLimiter({
    limit: 2,
    windowMs: 10_000,
    namespace: "test-bridge",
    now: () => 1_000,
    store: {
      async increment(key, windowMs) {
        receivedKeys.push(key);
        const current = records.get(key) ?? { count: 0, resetAt: 11_000 };
        current.count += 1;
        current.resetAt = Math.max(current.resetAt, 1_000 + windowMs);
        records.set(key, current);
        return current;
      }
    }
  });

  assert.deepEqual(await limiter.check("192.0.2.10"), {
    allowed: true,
    retryAfterSeconds: 0
  });
  assert.deepEqual(await limiter.check("192.0.2.10"), {
    allowed: true,
    retryAfterSeconds: 0
  });
  assert.deepEqual(await limiter.check("192.0.2.10"), {
    allowed: false,
    retryAfterSeconds: 10
  });
  assert.equal(receivedKeys.length, 3);
  assert.ok(receivedKeys.every((key) => /^[a-f0-9]{64}$/.test(key)));
  assert.ok(receivedKeys.every((key) => key !== "192.0.2.10"));
});

test("shared rate limiter rejects invalid backend results", async () => {
  const limiter = createSharedRateLimiter({
    limit: 2,
    windowMs: 10_000,
    store: {
      async increment() {
        return { count: Number.NaN, resetAt: 10_000 };
      }
    }
  });

  await assert.rejects(() => limiter.check("client-a"), /invalid result/);
});

test("shared rate limiter validates its configuration", () => {
  assert.throws(() => createSharedRateLimiter({
    limit: 0,
    windowMs: 10_000,
    store: { async increment() { return { count: 1, resetAt: 10_000 }; } }
  }), /invalid shared rate limiter configuration/);
});
