import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { outageReport } from "@/lib/outage";
import { Refresh } from "../../../refresh";
import { Badge, lasted, money, Time } from "../../../ui";
import { CopyList } from "./copy";

export const metadata = { title: "Outage · Missing Events" };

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
  const replayBase = `/replay?outage=${report.id}&back=/outages/${report.id}`;

  return (
    <>
      <Refresh />
      <h1>{report.appName} {report.endedAt ? "was" : "is"} down</h1>
      <p className="muted">
        From <Time at={report.startedAt} />
        {report.endedAt ? <> to <Time at={report.endedAt} />, {lasted(report.startedAt, report.endedAt)}.</> : <>, {lasted(report.startedAt, null)} so far.</>}{" "}
        At the start {report.reason}.
      </p>

      <p className="headline">
        {customers.length} {customers.length === 1 ? "customer" : "customers"} affected
      </p>
      <p>
        {open === 0
          ? "Every event has now been delivered. There is nothing for you to do."
          : totals.failed > 0
            ? `${totals.failed} events gave up and need you. ${totals.waiting} are still waiting.`
            : report.endedAt
              ? `${totals.waiting} events are being sent now.`
              : `${totals.waiting} events are held and will be sent when the app answers again.`}
      </p>
      <ul className="figures">
        <li><strong>{totals.events}</strong>events caught</li>
        <li><strong>{totals.delivered}</strong>delivered since</li>
        <li><strong>{totals.waiting}</strong>waiting</li>
        <li><strong>{totals.failed}</strong>gave up</li>
      </ul>
      {sent && <p role="status" className="notice">{sent} queued to send again.</p>}
      <div className="actions">
        {totals.failed > 0 && <Link href={`${replayBase}&unfinished=1`}>Send what is not delivered again…</Link>}
        <Link href={replayBase}>Send everything from this outage again…</Link>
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
        <table className="list">
          <thead>
            <tr><th>Customer</th><th>Orders and payments</th><th>Events</th></tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.customer}>
                <td data-label="Customer"><Link href={`/events?q=${encodeURIComponent(c.customer)}`}>{c.customer}</Link></td>
                <td data-label="Orders and payments">
                  {c.references.map((r) => [r.reference, money(r.amountMinor, r.currency)].filter(Boolean).join(" ")).join(", ")}
                </td>
                <td data-label="Events">
                  {c.failed > 0 && <Badge tone="bad">{c.failed} gave up</Badge>}
                  {c.waiting > 0 && <Badge tone="wait">{c.waiting} waiting</Badge>}
                  {c.delivered > 0 && <Badge tone="good">{c.delivered} delivered</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
