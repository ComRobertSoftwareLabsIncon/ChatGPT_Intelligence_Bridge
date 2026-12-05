import { createHash } from "node:crypto";
import type { RateLimitResult, RateLimiter } from "./rate-limit.js";

/**
 * A storage adapter must implement increment + first-write expiry atomically.
 * It must return the resulting count and the absolute expiry time in epoch ms.
 * Expired keys should be removed by the backend's TTL mechanism.
 */
export interface AtomicRateLimitStore {
  increment(
    key: string,
    windowMs: number
  ): Promise<{ count: number; resetAt: number }>;
}

export interface SharedRateLimiterOptions {
  store: AtomicRateLimitStore;
  limit: number;
  windowMs: number;
  namespace?: string;
  now?: () => number;
}

/**
 * Provider-neutral shared rate limiter.
 *
 * The raw client key is hashed before it reaches shared storage. The injected
 * store remains responsible for an atomic increment and fixed-window expiry.
 */
export function createSharedRateLimiter(
  options: SharedRateLimiterOptions
): RateLimiter {
  const {
    store,
    limit,
    windowMs,
    namespace = "cib:rate-limit:v1",
    now = Date.now
  } = options;

  if (!store || typeof store.increment !== "function" ||
      !Number.isInteger(limit) || limit < 1 ||
      !Number.isFinite(windowMs) || windowMs < 1 ||
      typeof namespace !== "string" || namespace.trim().length === 0) {
    throw new Error("invalid shared rate limiter configuration");
  }

  return {
    async check(clientKey: string): Promise<RateLimitResult> {
      if (typeof clientKey !== "string" || clientKey.length === 0) {
        throw new Error("rate limit client key is required");
      }

      const storageKey = createHash("sha256")
        .update(namespace)
        .update("\0")
        .update(clientKey)
        .digest("hex");

      const result = await store.increment(storageKey, windowMs);
      if (!result || !Number.isSafeInteger(result.count) || result.count < 1 ||
          !Number.isFinite(result.resetAt)) {
        throw new Error("shared rate limiter returned an invalid result");
      }

      if (result.count <= limit) {
        return { allowed: true, retryAfterSeconds: 0 };
      }

      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((result.resetAt - now()) / 1000))
      };
    }
  };
}
