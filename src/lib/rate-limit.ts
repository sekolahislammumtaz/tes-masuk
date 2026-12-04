export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __mumtazRateLimitStore?: Map<string, number[]>;
};

function getStore(): Map<string, number[]> {
  if (!globalForRateLimit.__mumtazRateLimitStore) {
    globalForRateLimit.__mumtazRateLimitStore = new Map<string, number[]>();
  }
  return globalForRateLimit.__mumtazRateLimitStore;
}

function pruneActive(
  store: Map<string, number[]>,
  key: string,
  now: number,
  windowMs: number
): number[] {
  const existing = store.get(key);
  if (!existing || existing.length === 0) {
    return [];
  }
  const cutoff = now - windowMs;
  const active = existing.filter((ts) => ts > cutoff);
  if (active.length === 0) {
    store.delete(key);
  } else if (active.length !== existing.length) {
    store.set(key, active);
  }
  return active;
}

/** Checks whether `key` is still within `maxAttempts` over the sliding `windowMs` interval. */
export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  now = Date.now()
): RateLimitCheckResult {
  const store = getStore();
  const active = pruneActive(store, key, now, windowMs);
  if (active.length >= maxAttempts) {
    const oldest = active[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }
  return {
    allowed: true,
    remaining: maxAttempts - active.length,
    retryAfterSeconds: 0,
  };
}

/** Records a failed attempt timestamp for `key` within `windowMs`. */
export function recordFailedAttempt(
  key: string,
  windowMs: number,
  now = Date.now()
): number {
  const store = getStore();
  if (store.size > 500) {
    const cutoff = now - windowMs;
    for (const [entryKey, timestamps] of store.entries()) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
        store.delete(entryKey);
      }
    }
    if (store.size >= 1000) {
      for (const entryKey of store.keys()) {
        if (store.size < 1000) break;
        store.delete(entryKey);
      }
    }
  }
  const active = pruneActive(store, key, now, windowMs);
  active.push(now);
  store.set(key, active);
  return active.length;
}

/** Clears recorded attempts for `key` (typically after a successful authentication). */
export function clearRateLimit(key: string): void {
  getStore().delete(key);
}

/** Resets all in-memory rate-limit counters (intended for unit/integration tests). */
export function resetAllRateLimitsForTests(): void {
  getStore().clear();
}
