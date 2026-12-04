export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Implementations may use process-local memory or an atomic shared store.
 * Shared implementations must apply the increment/check as one atomic operation.
 */
export interface RateLimiter {
  check(key: string): RateLimitResult | Promise<RateLimitResult>;
}

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const { limit, windowMs, maxKeys = 10_000, now = Date.now } = options;
  const entries = new Map<string, WindowEntry>();
  let operations = 0;

  if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1 ||
      !Number.isInteger(maxKeys) || maxKeys < 1) {
    throw new Error("invalid rate limiter configuration");
  }

  function removeExpired(currentTime: number): void {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= currentTime) entries.delete(key);
    }
  }

  return {
    check(key: string): RateLimitResult {
      const currentTime = now();
      operations += 1;

      if (operations % 256 === 0 || entries.size >= maxKeys) {
        removeExpired(currentTime);
      }

      const existing = entries.get(key);
      if (existing && existing.resetAt > currentTime) {
        if (existing.count >= limit) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - currentTime) / 1000))
          };
        }
        existing.count += 1;
        return { allowed: true, retryAfterSeconds: 0 };
      }

      if (entries.size >= maxKeys) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)) };
      }

      entries.set(key, { count: 1, resetAt: currentTime + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
  };
}
