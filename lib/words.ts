import type { DeliveryStatus } from "./queries.ts";

/** What a delivery is doing, in the words the screens use. */
export function deliveryWord(status: DeliveryStatus, retrying = false): string {
  if (status === "pending") return retrying ? "Retrying" : "Waiting";
  return { sending: "Sending", delivered: "Delivered", failed: "Gave up" }[status];
}
