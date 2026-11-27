const DEFAULT_MAX_BUCKETS = 2000;

/**
 * O(1) fixed-window rate limiter keyed by client IP with bounded bucket pruning.
 */
export class RateLimiter {
  /**
   * @param {number} windowMs - Window length in milliseconds.
   * @param {number} maxRequests - Maximum requests permitted per window per IP.
   * @param {number} [maxBuckets=2000] - Maximum IP entries retained before pruning expired buckets.
   */
  constructor(windowMs, maxRequests, maxBuckets = DEFAULT_MAX_BUCKETS) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxBuckets = maxBuckets;
    this.buckets = new Map();
  }

  /**
   * Checks and records a single request from clientIp.
   * @param {string} clientIp - Client IP identifier.
   * @param {number} [now=Date.now()] - Current epoch timestamp in milliseconds.
   * @returns {boolean} True if allowed, false if rate limit exceeded.
   */
  allow(clientIp, now = Date.now()) {
    let bucket = this.buckets.get(clientIp);

    if (!bucket || now >= bucket.resetAt) {
      if (this.buckets.size >= this.maxBuckets) {
        this.pruneExpired(now);
      }
      if (this.buckets.size >= this.maxBuckets) {
        const oldestKey = this.buckets.keys().next().value;
        this.buckets.delete(oldestKey);
      }
      bucket = { count: 1, resetAt: now + this.windowMs };
      this.buckets.set(clientIp, bucket);
      return true;
    }

    if (bucket.count >= this.maxRequests) {
      return false;
    }

    bucket.count += 1;
    return true;
  }

  /**
   * Removes all expired buckets from memory.
   * @param {number} [now=Date.now()] - Current epoch timestamp in milliseconds.
   * @returns {number} Number of pruned buckets.
   */
  pruneExpired(now = Date.now()) {
    let removed = 0;
    for (const [key, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}
