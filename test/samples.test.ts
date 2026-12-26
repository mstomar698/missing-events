import { describe, expect, it } from "vitest";
import { sample } from "../lib/samples.ts";
import { describe as subjectOf } from "../lib/subject.ts";

describe("sample events", () => {
  it("come from a few hundred made-up customers, some of them more than once", () => {
    const source = { id: "src_x", kind: "stripe" as const, secret: "whsec_test" };
    const counts = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      const s = sample(source);
      const { customer } = subjectOf("stripe", s.headers, Buffer.from(s.body), null);
      counts.set(customer!, (counts.get(customer!) ?? 0) + 1);
    }

    expect(counts.size).toBeGreaterThan(250);
    expect([...counts.keys()].every((c) => c.endsWith("@example.com"))).toBe(true);
    // A handful order far more often than the rest.
    expect(Math.max(...counts.values())).toBeGreaterThan(50);
  });
});
