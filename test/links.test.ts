import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// An open page re-reads itself every few seconds, and after each re-read Next fetches every
// link on screen again: seventeen requests in place of one. app/link.tsx turns that off.
describe("links", () => {
  it("all go through the one that does not fetch ahead", () => {
    const direct = readdirSync("app", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx") && f !== "link.tsx")
      .filter((f) => /from "next\/link"/.test(readFileSync(`app/${f}`, "utf8")));
    expect(direct).toEqual([]);
  });
});
