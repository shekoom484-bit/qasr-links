/**
 * Token bucket per client. In memory on purpose: it protects a single process,
 * and a real deployment behind several instances needs a shared counter.
 */
export function createRateLimiter({ capacity = 10, refillPerMinute = 10, now = Date.now } = {}) {
  const buckets = new Map();

  return function limit(key) {
    const current = buckets.get(key) ?? { tokens: capacity, updated: now() };
    const elapsedMinutes = (now() - current.updated) / 60_000;
    current.tokens = Math.min(capacity, current.tokens + elapsedMinutes * refillPerMinute);
    current.updated = now();

    if (current.tokens < 1) {
      buckets.set(key, current);
      return { allowed: false, retryAfterSeconds: Math.ceil((1 - current.tokens) / (refillPerMinute / 60)) };
    }

    current.tokens -= 1;
    buckets.set(key, current);
    return { allowed: true, remaining: Math.floor(current.tokens) };
  };
}
