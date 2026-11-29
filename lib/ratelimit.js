// Best-effort in-memory rate limiter (fixed window per key).
// On serverless hosts each instance keeps its own counts, so treat this as a
// speed bump; use a shared store (e.g. Upstash Redis) for strict limits.
const buckets = new Map();

export function rateLimit(key, limit, windowSeconds) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { count: 1, reset: now + windowSeconds * 1000 });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (now > v.reset) buckets.delete(k);
    }
    return true;
  }
  b.count++;
  return b.count <= limit;
}
