import { describe, expect, it } from "vitest";
import { LoginAttemptLimiter } from "./login-limiter.js";

describe("LoginAttemptLimiter", () => {
  it("throttles repeated failures for an IP and normalized name", () => {
    const limiter = new LoginAttemptLimiter();
    const start = 1_000_000;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check("203.0.113.4", "Gael", start + attempt)).toMatchObject({
        limited: false,
      });
      limiter.recordFailure("203.0.113.4", "Gael", start + attempt);
    }

    expect(limiter.check("203.0.113.4", " gael ", start + 6)).toMatchObject({
      limited: true,
      retryAfterSeconds: 900,
    });
    expect(limiter.check("203.0.113.4", "Outra pessoa", start + 6).limited).toBe(
      false,
    );
  });

  it("expires failures after 15 minutes and clears successful name attempts", () => {
    const limiter = new LoginAttemptLimiter();
    const start = 2_000_000;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      limiter.recordFailure("192.0.2.1", "Conta", start + attempt);
    }
    expect(limiter.check("192.0.2.1", "Conta", start + 6).limited).toBe(true);

    limiter.clearNameFailures("192.0.2.1", "conta");
    expect(limiter.check("192.0.2.1", "Conta", start + 7).limited).toBe(false);
    expect(limiter.check("192.0.2.1", "Conta", start + 15 * 60 * 1_000 + 5).limited).toBe(
      false,
    );
  });

  it("also caps failures from one IP across many names", () => {
    const limiter = new LoginAttemptLimiter();
    const start = 3_000_000;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const name = `conta ${attempt}`;
      limiter.recordFailure("198.51.100.7", name, start + attempt);
    }
    expect(limiter.check("198.51.100.7", "mais uma", start + 31)).toMatchObject({
      limited: true,
      retryAfterSeconds: 900,
    });
    expect(limiter.check("198.51.100.8", "mais uma", start + 31).limited).toBe(false);
  });
});
