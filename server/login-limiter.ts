const WINDOW_MS = 15 * 60 * 1_000;
const MAX_FAILURES_PER_IP = 30;
const MAX_FAILURES_PER_IP_AND_NAME = 5;
const MAX_BUCKETS = 20_000;

type FailureBucket = {
  count: number;
  expiresAt: number;
};

export type LoginLimitDecision = {
  limited: boolean;
  retryAfterSeconds: number;
};

/**
 * Tracks only IP addresses and normalized login names, never passwords or
 * request bodies. Failures are counted in a fixed 15-minute window.
 */
export class LoginAttemptLimiter {
  private readonly ipFailures = new Map<string, FailureBucket>();
  private readonly ipNameFailures = new Map<string, FailureBucket>();

  check(
    ipAddress: string,
    displayName: string,
    now = Date.now(),
  ): LoginLimitDecision {
    this.pruneExpired(now);
    const ipKey = this.ipKey(ipAddress);
    const buckets = [
      this.ipFailures.get(ipKey),
      this.ipNameFailures.get(this.ipNameKey(ipKey, displayName)),
    ];
    const active = buckets.filter(
      (bucket): bucket is FailureBucket => Boolean(bucket && bucket.expiresAt > now),
    );
    if (active.length === 0) return { limited: false, retryAfterSeconds: 0 };

    const limits = [MAX_FAILURES_PER_IP, MAX_FAILURES_PER_IP_AND_NAME];
    const retryAfterMs = buckets.reduce((max, bucket, index) => {
      if (bucket && bucket.count >= limits[index] && bucket.expiresAt > now) {
        return Math.max(max, bucket.expiresAt - now);
      }
      return max;
    }, 0);
    return {
      limited: retryAfterMs > 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    };
  }

  recordFailure(ipAddress: string, displayName: string, now = Date.now()) {
    this.pruneExpired(now);
    const ipKey = this.ipKey(ipAddress);
    this.increment(this.ipFailures, ipKey, now);
    const nameKey = this.ipNameKey(ipKey, displayName);
    if (nameKey) this.increment(this.ipNameFailures, nameKey, now);
    this.enforceBound();
  }

  clearNameFailures(ipAddress: string, displayName: string) {
    const nameKey = this.ipNameKey(this.ipKey(ipAddress), displayName);
    if (nameKey) this.ipNameFailures.delete(nameKey);
  }

  private ipKey(ipAddress: string) {
    return ipAddress.slice(0, 100) || "unknown";
  }

  private ipNameKey(ipAddress: string, displayName: string) {
    const normalizedName = displayName.trim().slice(0, 40).toLocaleLowerCase("en-US");
    return normalizedName ? `${ipAddress}\u0000${normalizedName}` : "";
  }

  private increment(map: Map<string, FailureBucket>, key: string, now: number) {
    const existing = map.get(key);
    if (!existing || existing.expiresAt <= now) {
      map.set(key, { count: 1, expiresAt: now + WINDOW_MS });
    } else {
      existing.count += 1;
    }
  }

  private pruneExpired(now: number) {
    for (const map of [this.ipFailures, this.ipNameFailures]) {
      for (const [key, bucket] of map) {
        if (bucket.expiresAt <= now) map.delete(key);
      }
    }
  }

  private enforceBound() {
    for (const map of [this.ipFailures, this.ipNameFailures]) {
      while (map.size > MAX_BUCKETS) {
        const oldest = map.keys().next();
        if (oldest.done) break;
        map.delete(oldest.value);
      }
    }
  }
}
