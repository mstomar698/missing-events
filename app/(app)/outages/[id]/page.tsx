import Link from "@/app/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { splitOrders } from "@/lib/orders";
import { outageReport } from "@/lib/outage";
import { Refresh } from "../../../refresh";
import { Badge, Balance, lasted, money, Time } from "../../../ui";
import { CopyList } from "./copy";

export const metadata = { title: "Outage · Missing Events" };

type Order = { reference: string; amountMinor: number | null; currency: string | null };
const list = (orders: Order[]) =>
  orders.map((o) => [o.reference, money(o.amountMinor, o.currency)].filter(Boolean).join(" ")).join(", ");

function Orders({ first, rest }: { first: Order[]; rest: Order[] }) {
  return (
    <>
      {list(first)}
      {rest.length > 0 && (
        <details className="more">
          <summary>+ {rest.length} more</summary>
          {list(rest)}
        </details>
      )}
    </>
  );
}

export default async function OutagePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; sent?: string }>;
}) {
  const id = Number((await params).id);
  const report = Number.isInteger(id) ? await outageReport(db(), id) : null;
  if (!report) notFound();
  const { q = "", sent } = await searchParams;
  const { totals, customers, unknown } = report;

  const needle = q.trim().toLowerCase();
  const shown = needle
    ? customers.filter(
        (c) => c.customer.toLowerCase().includes(needle) || c.references.some((r) => r.reference.toLowerCase().includes(needle)),
      )
    : customers;
  const open = totals.waiting + totals.failed;
  // While the app is down or paused, what has not been delivered is held, not on its way.
  const held = report.appState !== "up";
  const events = (n: number) => `${n} ${n === 1 ? "event" : "events"}`;
  const are = (n: number) => (n === 1 ? "is" : "are");
  const replayBase = `/replay?outage=${report.id}&back=/outages/${report.id}`;

  return (
    <>
      <Refresh />
      <p><Link href="/outages">← Outages</Link></p>
      <h1>
        {customers.length} {customers.length === 1 ? "customer" : "customers"} affected
      </h1>
      <p className="muted">
        {report.appName} {report.endedAt ? "was down" : report.appState === "paused" ? "is paused after failing, down" : "is down"} from <Time at={report.startedAt} />
        {report.endedAt ? <> to <Time at={report.endedAt} />, {lasted(report.startedAt, report.endedAt)}.</> : <>, {lasted(report.startedAt, null)} so far.</>}{" "}
        Reason: {report.reason.replace(/\.$/, "")}.
      </p>

      <p>
        {open === 0
          ? "Every event has now been delivered. There is nothing for you to do."
          : totals.failed > 0
            ? `${events(totals.failed)} gave up and ${totals.failed === 1 ? "needs" : "need"} you.${totals.waiting > 0 ? ` ${totals.waiting} ${are(totals.waiting)} ${held ? "held" : "still waiting"}.` : ""}`
            : held
              ? `${events(totals.waiting)} ${are(totals.waiting)} held and will be sent when ${report.appState === "paused" ? "you resume the app" : "the app answers again"}.`
              : `${events(totals.waiting)} ${are(totals.waiting)} being sent now.`}
      </p>
      <Balance
        total={{ label: "Events caught", value: totals.events }}
        delivered={{ label: "Delivered since", value: totals.delivered }}
        waiting={{ label: held ? "Held" : "Waiting", value: totals.waiting }}
        failed={{ label: "Gave up", value: totals.failed }}
      />
      {sent && <p role="status" className="notice">{sent} queued to send again.</p>}
      <div className="actions">
        {totals.failed > 0 && <Link className="button" href={`${replayBase}&unfinished=1`}>Send what is not delivered again…</Link>}
        <Link className="button" href={replayBase}>Send everything from this outage again…</Link>
      </div>

      <h2>Who was affected</h2>
      {customers.length > 0 && (
        <div className="actions">
          <form role="search" className="filters">
            <label>Find a customer or order<input type="search" name="q" defaultValue={q} /></label>
            <button type="submit">Find</button>
          </form>
          <CopyList text={shown.map((c) => c.customer).join("\n")} label={`Copy ${shown.length} email ${shown.length === 1 ? "address" : "addresses"}`} />
        </div>
      )}
      {needle && shown.length === 0 && <p>“{q}” is not among the customers in this outage.</p>}
      {shown.length > 0 && (
        <div className="table-wrap">
        <table className="list">
          <thead>
            <tr><th>Customer</th><th>Orders and payments</th><th>Events</th></tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.customer}>
                <td className="main"><Link href={`/events?q=${encodeURIComponent(c.customer)}`}>{c.customer}</Link></td>
                <td>
                  <Orders {...splitOrders(c.references, needle)} />
                </td>
                <td>
                  {c.failed > 0 && <Badge tone="bad">{c.failed} gave up</Badge>}
                  {c.waiting > 0 && <Badge tone="wait">{c.waiting} {held ? "held" : "waiting"}</Badge>}
                  {c.delivered > 0 && <Badge tone="good">{c.delivered} delivered</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {unknown > 0 && (
        <p>
          {unknown} more {unknown === 1 ? "event names" : "events name"} no customer, so {unknown === 1 ? "it is" : "they are"} not
          counted above.
        </p>
      )}
      <p className="muted">
        Only events that reached this service are counted. An app that answered 200 and then lost the work shows as
        delivered.
      </p>
    </>
  );
}
