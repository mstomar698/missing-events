import type { DeliveryStatus } from "./queries.ts";

/** What a delivery is doing, in the words the screens use. */
export function deliveryWord(status: DeliveryStatus, retrying = false): string {
  if (status === "pending") return retrying ? "Retrying" : "Waiting";
  return { sending: "Sending", delivered: "Delivered", failed: "Gave up" }[status];
}

/** An app's state at a glance. One that is up but failing what it is sent is not healthy. */
export function appWord(state: "up" | "down" | "paused", retrying = 0): { word: string; tone: "good" | "bad" | "wait" } {
  if (state === "down") return { word: "Down, events held", tone: "bad" };
  if (state === "paused") return { word: "Paused", tone: "wait" };
  return retrying > 0 ? { word: `Retrying, ${retrying} failed`, tone: "wait" } : { word: "Receiving", tone: "good" };
}
