import { describe, expect, it } from "vitest";
import { splitOrders } from "../lib/orders.ts";

const orders = ["#1001", "#1002", "#1003", "#1004", "#1005"].map((reference) => ({ reference }));
const names = (list: Array<{ reference: string }>) => list.map((o) => o.reference);

describe("a customer's orders in the outage report", () => {
  it("shows the first three and keeps the rest to be opened", () => {
    const { first, rest } = splitOrders(orders, "");
    expect(names(first)).toEqual(["#1001", "#1002", "#1003"]);
    expect(names(rest)).toEqual(["#1004", "#1005"]);
  });

  it("does not hide a single extra order behind a button", () => {
    expect(splitOrders(orders.slice(0, 4), "").rest).toEqual([]);
  });

  it("brings the order searched for into view", () => {
    const { first, rest } = splitOrders(orders, "1005");
    expect(names(first)[0]).toBe("#1005");
    expect(first).toHaveLength(3);
    expect(names(rest)).toEqual(["#1003", "#1004"]);
  });
});
