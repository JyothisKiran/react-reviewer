import { describe, expect, it } from "vitest";
import { InMemoryRateLimiter, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_MS } from "./rate-limit";

describe("InMemoryRateLimiter", () => {
  it("allows the configured request count, then denies with the remaining retry time", () => {
    let now = 1_000;
    const limiter = new InMemoryRateLimiter(() => now);

    for (let request = 0; request < RATE_LIMIT_REQUESTS; request += 1) {
      expect(limiter.consume("198.51.100.1")).toEqual({ allowed: true });
    }
    expect(limiter.consume("198.51.100.1")).toEqual({ allowed: false, retryAfterSeconds: 600 });

    now += 1_500;
    expect(limiter.consume("198.51.100.1")).toEqual({ allowed: false, retryAfterSeconds: 599 });
  });

  it("starts a fresh fixed window at the window boundary", () => {
    let now = 1_000;
    const limiter = new InMemoryRateLimiter(() => now);
    for (let request = 0; request < RATE_LIMIT_REQUESTS; request += 1) limiter.consume("198.51.100.2");
    expect(limiter.consume("198.51.100.2").allowed).toBe(false);

    now += RATE_LIMIT_WINDOW_MS;
    expect(limiter.consume("198.51.100.2")).toEqual({ allowed: true });
  });

  it("tracks separate client IPs independently", () => {
    const limiter = new InMemoryRateLimiter(() => 1_000);
    for (let request = 0; request < RATE_LIMIT_REQUESTS; request += 1) limiter.consume("198.51.100.3");

    expect(limiter.consume("198.51.100.3").allowed).toBe(false);
    expect(limiter.consume("198.51.100.4")).toEqual({ allowed: true });
  });
});
