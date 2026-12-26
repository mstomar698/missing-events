import type { DeliveryStatus } from "./queries.ts";

type AppStatus = "up" | "down" | "paused";

/** What a delivery is doing, in the words the screens use. Nothing is tried while its app is down or paused. */
export function deliveryWord(status: DeliveryStatus, retrying = false, app: AppStatus = "up"): string {
  if (status === "pending") return app !== "up" ? "Held" : retrying ? "Retrying" : "Waiting";
  return { sending: "Sending", delivered: "Delivered", failed: "Gave up" }[status];
}

/** An app's state at a glance. One that is up but failing what it is sent is not healthy. */
export function appWord(state: AppStatus, retrying = 0, gaveUp = 0): { word: string; tone: "good" | "bad" | "wait" } {
  if (state === "down") return { word: "Down, events held", tone: "bad" };
  if (state === "paused") return { word: "Paused", tone: "wait" };
  if (retrying > 0) return { word: `Retrying, ${retrying} failed`, tone: "wait" };
  return gaveUp > 0 ? { word: `${gaveUp} gave up`, tone: "bad" } : { word: "Receiving", tone: "good" };
}
