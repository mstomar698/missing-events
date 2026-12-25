import Link from "next/link";
import type { DeliveryStatus, EventRow, OutageRow } from "@/lib/queries";
import { LocalTime } from "./local-time";

const DELIVERY_WORDS: Record<DeliveryStatus, string> = {
  pending: "Waiting",
  sending: "Sending",
  delivered: "Delivered",
  failed: "Gave up",
};

export function Badge({ tone, children }: { tone: "good" | "bad" | "wait" | "plain"; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function DeliveryBadge({ status, app }: { status: DeliveryStatus; app?: string }) {
  const tone = status === "delivered" ? "good" : status === "failed" ? "bad" : "wait";
  return (
    <Badge tone={tone}>
      {app ? `${app}: ` : ""}
      {DELIVERY_WORDS[status]}
    </Badge>
  );
}

export const Time = ({ at }: { at: Date | string }) => <LocalTime iso={new Date(at).toISOString()} />;

export function money(amountMinor: number | null, currency: string | null) {
  if (amountMinor === null || !currency) return null;
  return `${(amountMinor / 100).toFixed(2)} ${currency}`;
}

export function lasted(from: Date, to: Date | null) {
  const seconds = Math.max(1, Math.round(((to ?? new Date()).getTime() - from.getTime()) / 1000));
  if (seconds < 90) return `${seconds} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

export function OutageList({ outages }: { outages: OutageRow[] }) {
  return (
    <ul className="outages">
      {outages.map((o) => (
        <li key={o.id}>
          <Link href={`/outages/${o.id}`}>
            {o.app}, {o.endedAt ? `down for ${lasted(o.startedAt, o.endedAt)}` : `down now, for ${lasted(o.startedAt, null)}`}
          </Link>{" "}
          <span className="muted">
            from <Time at={o.startedAt} /> · {o.customers} {o.customers === 1 ? "customer" : "customers"} · {o.events} events
            {o.unfinished > 0 ? `, ${o.unfinished} not delivered yet` : ", all delivered"}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function EventTable({ events, select }: { events: EventRow[]; select?: boolean }) {
  return (
    <table className="list">
      <thead>
        <tr>
          {select && <th><span className="sr">Select</span></th>}
          <th>Event</th>
          <th>About</th>
          <th>Delivery</th>
          <th>Received</th>
        </tr>
      </thead>
      <tbody>
        {events.map((e) => (
          <tr key={e.id}>
            {select && (
              <td data-label="Select">
                <input type="checkbox" name="id" value={e.id} aria-label={`Select ${e.type ?? "event"} ${e.id}`} />
              </td>
            )}
            <td data-label="Event">
              <Link href={`/events/${e.id}`}>{e.type ?? "event"}</Link>
              <span className="muted"> from {e.source}</span>
              {e.repeatCount > 0 && <span className="muted"> · sent {e.repeatCount + 1} times</span>}
            </td>
            <td data-label="About">
              {e.customer ?? <span className="muted">no customer named</span>}
              {e.reference && <span className="muted"> · {e.reference}</span>}
            </td>
            <td data-label="Delivery">
              {e.status === "held" ? (
                <Badge tone="bad">Set aside: bad signature</Badge>
              ) : e.deliveries.length === 0 ? (
                <Badge tone="plain">No app connected</Badge>
              ) : (
                e.deliveries.map((d) => <DeliveryBadge key={d.appId} status={d.status} app={d.app} />)
              )}
            </td>
            <td data-label="Received"><Time at={e.receivedAt} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
