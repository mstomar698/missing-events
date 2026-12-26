import { describe, expect, it } from "vitest";
import { isEditing } from "../lib/editing.ts";

const box = (checked: boolean, defaultChecked: boolean) => ({ type: "checkbox", value: "x", defaultValue: "x", checked, defaultChecked });
const input = (value: string, defaultValue = "") => ({ type: "text", value, defaultValue });
const select = (selected: number, chosenByPage: number | null) => ({
  type: "select-one",
  options: [0, 1, 2].map((i) => ({ selected: i === selected, defaultSelected: i === chosenByPage })),
});

describe("whether a page can be re-read", () => {
  it("can when forms are as the page filled them in, ticked boxes included", () => {
    expect(isEditing([box(true, true), box(false, false), input("Order system", "Order system"), select(0, null), select(2, 2)], null)).toBe(false);
  });

  it("cannot once rows are ticked or something is changed", () => {
    expect(isEditing([box(true, false)], null)).toBe(true);
    expect(isEditing([box(false, true)], null)).toBe(true);
    expect(isEditing([input("https://new", "https://old")], null)).toBe(true);
    expect(isEditing([select(1, null)], null)).toBe(true);
    expect(isEditing([select(0, 2)], null)).toBe(true);
  });

  it("cannot while someone is in a text field", () => {
    const field = input("", "");
    expect(isEditing([field], field)).toBe(true);
    const ticked = box(true, true);
    expect(isEditing([ticked], ticked)).toBe(false);
  });
});
