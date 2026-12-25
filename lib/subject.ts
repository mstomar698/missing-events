import type { Headers, SourceKind } from "./verify.ts";

/** Who an event is about, read from the payload. Nothing is guessed. */
export type Subject = {
  customer: string | null;
  reference: string | null;
  amountMinor: number | null;
  currency: string | null;
};

export type Described = Subject & { providerEventId: string | null; type: string | null };

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null =>
  typeof v === "string" && v ? v.slice(0, 200) : typeof v === "number" ? String(v) : null;
const int = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null);

/** Shopify sends money as a decimal string such as "59.90". */
const decimal = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

export function describe(kind: SourceKind, headers: Headers, body: Buffer, idHeader: string | null): Described {
  let payload: Json = {};
  try {
    payload = obj(JSON.parse(body.toString("utf8")));
  } catch {
    // Not JSON. It is still stored and delivered; it just names nobody.
  }
  const none: Described = {
    providerEventId: null,
    type: null,
    customer: null,
    reference: null,
    amountMinor: null,
    currency: null,
  };

  if (kind === "stripe") {
    const o = obj(obj(payload.data).object);
    const details = obj(o.customer_details);
    const amount = int(o.amount_total) ?? int(o.amount_received) ?? int(o.amount_paid) ?? int(o.amount);
    return {
      providerEventId: str(payload.id),
      type: str(payload.type),
      customer: str(details.email) ?? str(o.receipt_email) ?? str(o.customer_email) ?? str(o.customer),
      reference: str(o.client_reference_id) ?? str(obj(o.metadata).order_id) ?? str(o.id),
      amountMinor: amount,
      currency: str(o.currency)?.toUpperCase() ?? null,
    };
  }
  if (kind === "shopify") {
    const customer = obj(payload.customer);
    return {
      providerEventId: headers["x-shopify-webhook-id"] ?? null,
      type: headers["x-shopify-topic"] ?? null,
      customer: str(payload.email) ?? str(customer.email) ?? str(payload.contact_email),
      reference: str(payload.name) ?? str(payload.order_number) ?? str(payload.id),
      amountMinor: decimal(payload.total_price),
      currency: str(payload.currency),
    };
  }
  if (kind === "github") {
    const event = headers["x-github-event"] ?? null;
    const action = str(payload.action);
    return {
      ...none,
      providerEventId: headers["x-github-delivery"] ?? null,
      type: event && action ? `${event}.${action}` : event,
      reference: str(obj(payload.repository).full_name),
    };
  }
  return {
    ...none,
    providerEventId: idHeader ? (headers[idHeader.toLowerCase()] ?? null) : null,
    type: str(payload.type) ?? str(payload.event),
    customer: str(payload.email) ?? str(obj(payload.customer).email),
    reference: str(payload.reference) ?? str(payload.order_id),
  };
}
