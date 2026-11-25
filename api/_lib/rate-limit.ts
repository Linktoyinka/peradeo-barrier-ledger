// Fixed-window rate limit per client IP, held in memory.
//
// Best-effort only: on Vercel each function instance has its own memory, instances are created and
// recycled at will, and a cold start forgets every count. It stops one browser tab hammering a warm
// instance; it is not a guarantee. A shared store (KV, Redis) would be needed for a hard limit.

export interface RateLimiter {
  /** Records one hit. Returns how many seconds to wait when over the limit, otherwise 0. */
  hit(key: string, now?: number): number
}

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const buckets = new Map<string, { start: number; count: number }>()
  return {
    hit(key, now = Date.now()) {
      // Drop stale buckets now and then so the map cannot grow without bound.
      if (buckets.size > 5000) {
        for (const [k, b] of buckets) if (now - b.start >= windowMs) buckets.delete(k)
      }
      const b = buckets.get(key)
      if (!b || now - b.start >= windowMs) {
        buckets.set(key, { start: now, count: 1 })
        return 0
      }
      if (b.count >= limit) return Math.ceil((b.start + windowMs - now) / 1000)
      b.count += 1
      return 0
    },
  }
}

/** First address in x-forwarded-for (Vercel sets it), falling back to x-real-ip. */
export function clientIp(headers: Headers): string {
  const fwd = headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return headers.get('x-real-ip')?.trim() || 'unknown'
}
