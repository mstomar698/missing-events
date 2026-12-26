import { describe, expect, it } from "vitest";
import { preview, stillMoving } from "../lib/payload.ts";

describe("showing a payload", () => {
  it("shows a small one whole, laid out", () => {
    expect(preview(Buffer.from('{"a":1}'))).toEqual({ text: '{\n  "a": 1\n}', cut: false, size: "7 bytes" });
  });

  it("shows only the start of a large one", () => {
    const shown = preview(Buffer.from(JSON.stringify({ blob: "x".repeat(1_500_000) })));
    expect(shown.text.length).toBe(20_000);
    expect(shown).toMatchObject({ cut: true, size: "1.5 MB" });
  });

  it("leaves text that is not JSON as it came", () => {
    expect(preview(Buffer.from("not json")).text).toBe("not json");
  });
});

describe("whether an event's page can still change on its own", () => {
  it("can only while a delivery is waiting or being sent", () => {
    expect(stillMoving([{ status: "delivered" }, { status: "pending" }])).toBe(true);
    expect(stillMoving([{ status: "sending" }])).toBe(true);
    expect(stillMoving([{ status: "delivered" }, { status: "failed" }])).toBe(false);
    expect(stillMoving([])).toBe(false);
  });
});
