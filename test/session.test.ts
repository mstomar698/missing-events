import { describe, expect, it } from "vitest";
import { issueSession, SESSION_SECONDS, sessionValid } from "../lib/session.ts";

describe("demo session", () => {
  it("is valid until it expires and only with the right secret", () => {
    const now = Date.now();
    const token = issueSession("s", now);
    expect(sessionValid(token, "s", now)).toBe(true);
    expect(sessionValid(token, "other", now)).toBe(false);
    expect(sessionValid(token, "s", now + (SESSION_SECONDS + 1) * 1000)).toBe(false);
    expect(sessionValid(`9${token}`, "s", now)).toBe(false);
  });
});
