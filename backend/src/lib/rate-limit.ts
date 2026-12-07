/**
 * In-memory fixed-window limiter. Enough for a single backend process;
 * put a shared store (e.g. Redis) behind it before running several instances.
 */
export function createLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs);
  sweep.unref();

  const current = (key: string) => {
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= Date.now()) return null;
    return entry;
  };

  return {
    /** Seconds until the key may try again, or 0 when it is not blocked. */
    blockedFor(key: string) {
      const entry = current(key);
      return entry && entry.count >= limit ? Math.ceil((entry.resetAt - Date.now()) / 1000) : 0;
    },
    hit(key: string) {
      const entry = current(key);
      if (entry) entry.count++;
      else hits.set(key, { count: 1, resetAt: Date.now() + windowMs });
    },
    reset(key: string) {
      hits.delete(key);
    },
  };
}
