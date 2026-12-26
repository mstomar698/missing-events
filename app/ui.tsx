import Link from "@/app/link";
import type { DeliveryStatus, EventRow, OutageRow } from "@/lib/queries";
import { appWord, deliveryWord } from "@/lib/words";
import { LocalTime } from "./local-time";

export function Badge({ tone, children }: { tone: "good" | "bad" | "wait" | "plain"; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function DeliveryBadge({ status, retrying, appState }: { status: DeliveryStatus; retrying: boolean; appState: "up" | "down" | "paused" }) {
  const tone = status === "delivered" ? "good" : status === "failed" ? "bad" : "wait";
  return <Badge tone={tone}>{deliveryWord(status, retrying, appState)}</Badge>;
}

export function AppState({ state, retrying, gaveUp }: { state: "up" | "down" | "paused"; retrying: number; gaveUp: number }) {
  const { word, tone } = appWord(state, retrying, gaveUp);
  return <Badge tone={tone}>{word}</Badge>;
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

type Figure = { label: string; value: number; href?: string; tone?: "wait" | "bad" };

/** A total and the three places it can be: the parts always add up to it. */
export function Balance({ total, delivered, waiting, failed }: { total: Figure; delivered: Figure; waiting: Figure; failed: Figure }) {
  const parts = [
    { ...total, op: "" },
    { ...delivered, op: "=" },
    { ...waiting, op: "+", tone: waiting.value ? ("wait" as const) : undefined },
    { ...failed, op: "+", tone: failed.value ? ("bad" as const) : undefined },
  ];
  return (
    <ul className="balance" aria-label="Balance">
      {parts.map((p) => {
        const inside = (
          <>
            <span>{p.label}</span>
            <strong>{p.value.toLocaleString("en-US")}</strong>
          </>
        );
        return (
          <li key={p.label} data-op={p.op} className={p.tone}>
            {p.href ? <Link href={p.href} data-op={p.op}>{inside}</Link> : <div data-op={p.op}>{inside}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export function OutageTable({ outages }: { outages: OutageRow[] }) {
  return (
    <div className="table-wrap">
      <table className="list outages">
        <thead>
          <tr>
            <th>App</th>
            <th>Started</th>
            <th className="num">Lasted</th>
            <th className="num">Customers</th>
            <th className="num">Events</th>
            <th>Outcome</th>
          </tr>
        </thead>
        <tbody>
          {outages.map((o) => (
            <tr key={o.id}>
              <td className="main"><Link href={`/outages/${o.id}`}>{o.app}</Link></td>
              <td data-label="From"><Time at={o.startedAt} /></td>
              <td className="num" data-label="Lasted">{lasted(o.startedAt, o.endedAt)}</td>
              <td className="num" data-label="Customers">{o.customers}</td>
              <td className="num" data-label="Events">{o.events}</td>
              <td>
                {!o.endedAt ? (
                  <Badge tone="bad">{o.appState === "paused" ? "Paused" : "Down now"}</Badge>
                ) : o.unfinished > 0 ? (
                  <Badge tone="wait">{o.unfinished} not delivered yet</Badge>
                ) : (
                  <Badge tone="good">All delivered</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Events as ledger entries: what arrived, and a column for each app it is owed to. */
export function Ledger({ events, apps, select }: { events: EventRow[]; apps: Array<{ id: string; name: string }>; select?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="list">
        <thead>
          <tr>
            {select && <th className="tight"><span className="sr">Select</span></th>}
            <th>Entry</th>
            <th className="num">Amount</th>
            {apps.map((a) => <th key={a.id}>{a.name}</th>)}
            <th className="num">Received</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              {select && (
                <td className="tight">
                  <input type="checkbox" name="id" value={e.id} aria-label={`Select ${e.type ?? "event"} ${e.id}`} />
                </td>
              )}
              <td className="main">
                <Link href={`/events/${e.id}`}>{e.customer ?? e.reference ?? "No customer named"}</Link>
                <span className="sub">
                  {e.type ?? "event"} · {e.source}
                  {e.customer && e.reference ? ` · ${e.reference}` : ""}
                  {e.repeatCount > 0 && ` · sent ${e.repeatCount + 1} times`}
                </span>
              </td>
              <td className="num">{money(e.amountMinor, e.currency)}</td>
              {e.status === "held" || e.deliveries.length === 0 ? (
                <td colSpan={Math.max(1, apps.length)}>
                  {e.status === "held" ? <Badge tone="bad">Set aside: bad signature</Badge> : <Badge tone="plain">No app connected</Badge>}
                </td>
              ) : (
                apps.map((a) => {
                  const delivery = e.deliveries.find((d) => d.appId === a.id);
                  return delivery ? (
                    <td key={a.id} data-label={a.name}><DeliveryBadge status={delivery.status} retrying={delivery.retrying} appState={delivery.appState} /></td>
                  ) : (
                    <td key={a.id} data-label={a.name} className="muted">
                      –<span className="sr">Not sent to this app</span>
                    </td>
                  );
                })
              )}
              <td className="num muted"><Time at={e.receivedAt} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
