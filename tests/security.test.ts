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
