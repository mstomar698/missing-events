import type { DeliveryStatus } from "./queries.ts";

/** Enough to read; the whole of a large one is a click away. */
const SHOWN = 20_000;

/** A payload laid out to be read. */
export function pretty(body: Buffer): string {
  const text = body.toString("utf8");
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

const size = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : bytes >= 1000 ? `${Math.round(bytes / 1000)} KB` : `${bytes} bytes`;

/** The start of a payload, whether that is all of it, and how large it is. */
export function preview(body: Buffer): { text: string; cut: boolean; size: string } {
  const text = pretty(body);
  return { text: text.slice(0, SHOWN), cut: text.length > SHOWN, size: size(body.length) };
}

/** Whether anything is still going to happen to these deliveries without her. */
export const stillMoving = (deliveries: Array<{ status: DeliveryStatus }>): boolean =>
  deliveries.some((d) => d.status === "pending" || d.status === "sending");
