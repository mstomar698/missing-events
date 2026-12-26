import { describe, expect, it } from "vitest";
import { needs } from "../lib/needs.ts";

const alert = (id: number, kind: string, targetId: string) => ({ id, kind, targetId });
const outage = (id: number, appId: string, ended = false) => ({ id, appId, endedAt: ended ? new Date() : null });

describe("what needs her, on the overview", () => {
  it("has one box per outage, with its app-down alert inside rather than beside it", () => {
    const boxes = needs([alert(1, "app_down", "app_a"), alert(2, "bad_signature", "src_b")], [outage(7, "app_a")]);

    expect(boxes.map((b) => [b.outage?.id, b.alert?.id])).toEqual([[7, 1], [undefined, 2]]);
  });

  it("puts outages that need her first and those still recovering on their own last", () => {
    const boxes = needs(
      [alert(1, "needs_you", "app_c"), alert(2, "app_down", "app_b")],
      [outage(7, "app_a"), outage(8, "app_b"), outage(6, "app_b", true)],
    );

    expect(boxes.map((b) => [b.outage?.id, b.alert?.id, b.urgent])).toEqual([
      [8, 2, true],
      [undefined, 1, true],
      [7, undefined, false],
    ]);
  });
});
