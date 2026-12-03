export const RATE_LIMIT_REQUESTS = 10;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const MISSING_CLIENT_IP_KEY = "__missing-client-ip__";
export const CLIENT_IP_HEADER = "x-forwarded-for";

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  consume(key: string): RateLimitResult;
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { startedAt: number; count: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  consume(key: string): RateLimitResult {
    const now = this.now();
    for (const [entryKey, window] of this.windows) {
      if (now >= window.startedAt + RATE_LIMIT_WINDOW_MS) this.windows.delete(entryKey);
    }

    const current = this.windows.get(key);
    if (!current || now >= current.startedAt + RATE_LIMIT_WINDOW_MS) {
      this.windows.set(key, { startedAt: now, count: 1 });
      return { allowed: true };
    }

    if (current.count >= RATE_LIMIT_REQUESTS) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((current.startedAt + RATE_LIMIT_WINDOW_MS - now) / 1000)),
      };
    }

    current.count += 1;
    return { allowed: true };
  }
}

export const reviewRateLimiter: RateLimiter = new InMemoryRateLimiter();

export function getClientIp(request: Request): string {
  // Vercel documents that it overwrites x-forwarded-for to prevent IP spoofing.
  return request.headers.get(CLIENT_IP_HEADER)?.trim() || MISSING_CLIENT_IP_KEY;
}
