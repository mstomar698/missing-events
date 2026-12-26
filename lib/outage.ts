import type { Sql } from "./db.ts";

export type OutageEvent = {
  eventId: string;
  source: string;
  type: string | null;
  customer: string | null;
  reference: string | null;
  amountMinor: number | null;
  currency: string | null;
  status: "pending" | "sending" | "delivered" | "failed";
  receivedAt: Date;
};

export type AffectedCustomer = {
  customer: string;
  events: number;
  delivered: number;
  waiting: number;
  failed: number;
  /** Each order or payment once, with its amount when the payload gave one. */
  references: Array<{ reference: string; amountMinor: number | null; currency: string | null }>;
};

export type OutageReport = {
  id: number;
  appId: string;
  appName: string;
  /** The app's state now, which need not be why this outage began. */
  appState: "up" | "down" | "paused";
  reason: string;
  startedAt: Date;
  endedAt: Date | null;
  totals: { events: number; delivered: number; waiting: number; failed: number };
  customers: AffectedCustomer[];
  /** Events whose payload named no customer. They are counted, never guessed. */
  unknown: number;
  events: OutageEvent[];
};

export async function outageReport(sql: Sql, id: number): Promise<OutageReport | null> {
  const [outage] = await sql<
    Pick<OutageReport, "id" | "appId" | "appName" | "appState" | "reason" | "startedAt" | "endedAt">[]
  >`
    select o.id, o.app_id as "appId", a.name as "appName", a.state as "appState", o.reason, o.started_at as "startedAt", o.ended_at as "endedAt"
      from relay.outages o join relay.apps a on a.id = o.app_id where o.id = ${id}`;
  if (!outage) return null;

  const events = await sql<OutageEvent[]>`
    select e.id as "eventId", s.name as source, e.type, e.customer, e.reference,
           e.amount_minor as "amountMinor", e.currency, d.status, e.received_at as "receivedAt"
      from relay.outage_deliveries od
      join relay.deliveries d on d.id = od.delivery_id
      join relay.events e on e.id = d.event_id
      join relay.sources s on s.id = e.source_id
     where od.outage_id = ${id}
     order by e.received_at, e.id`;

  const totals = { events: events.length, delivered: 0, waiting: 0, failed: 0 };
  const byCustomer = new Map<string, AffectedCustomer>();
  let unknown = 0;

  for (const event of events) {
    const bucket = event.status === "delivered" ? "delivered" : event.status === "failed" ? "failed" : "waiting";
    totals[bucket]++;
    if (!event.customer) {
      unknown++;
      continue;
    }
    const key = event.customer.toLowerCase();
    let entry = byCustomer.get(key);
    if (!entry) {
      entry = { customer: event.customer, events: 0, delivered: 0, waiting: 0, failed: 0, references: [] };
      byCustomer.set(key, entry);
    }
    entry.events++;
    entry[bucket]++;
    if (event.reference && !entry.references.some((r) => r.reference === event.reference)) {
      entry.references.push({ reference: event.reference, amountMinor: event.amountMinor, currency: event.currency });
    }
  }

  // Customers still missing something come first.
  const customers = [...byCustomer.values()].sort(
    (a, b) => b.failed - a.failed || b.waiting - a.waiting || a.customer.localeCompare(b.customer),
  );
  return { ...outage, totals, customers, unknown, events };
}
