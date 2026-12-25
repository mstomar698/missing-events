import { IBM_Plex_Mono, Newsreader } from "next/font/google";
import Link from "next/link";
import { db } from "@/lib/db";
import { lookData } from "@/lib/looks";
import { Refresh } from "../../refresh";
import { money, Time } from "../../ui";
import "./ledger.css";

const serif = Newsreader({ subsets: ["latin", "latin-ext"], variable: "--serif" });
const mono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "600"], variable: "--mono" });

const MARK = { delivered: "✓", pending: "held", sending: "…", failed: "✗" } as const;

export default async function Ledger() {
  const { apps, recent, events, outages, alerts, totals } = await lookData(db());
  const all = totals.delivered + totals.waiting + totals.failed;
  const open = outages.find((o) => !o.endedAt);
  const amounts = await db()<{ amount: number | null; currency: string | null; id: string }[]>`
    select id, amount_minor as amount, currency from relay.events order by received_at desc limit 14`;
  const amountOf = new Map(amounts.map((a) => [a.id, money(a.amount, a.currency)]));

  return (
    <div className={`ledger ${serif.variable} ${mono.variable}`}>
      <Refresh />
      <header>
        <p className="mast">Missing Events</p>
        <h1>
          {totals.failed > 0
            ? `${totals.failed} deliveries need you.`
            : totals.waiting > 0
              ? `${totals.waiting} deliveries are being held for you.`
              : "Everything received is accounted for."}
        </h1>
      </header>

      <section className="balance" aria-label="Balance">
        <div><b>{all}</b><span>owed to your apps</span></div>
        <i>=</i>
        <div><b>{totals.delivered}</b><span>delivered</span></div>
        <i>+</i>
        <div className={totals.waiting ? "due" : ""}><b>{totals.waiting}</b><span>held</span></div>
        <i>+</i>
        <div className={totals.failed ? "due" : ""}><b>{totals.failed}</b><span>gave up</span></div>
      </section>
      <p className="note">From {events} events. {apps.length} apps.</p>

      {alerts.length > 0 && (
        <section className="margin-notes">
          {alerts.map((a) => <p key={a.id}>{a.message}</p>)}
        </section>
      )}
      {open && (
        <p className="entry">
          <Link href={`/outages/${open.id}`}>
            {open.app} stopped accepting events at <Time at={open.startedAt} />. {open.customers} customers are waiting on it.
          </Link>
        </p>
      )}

      <table>
        <caption>Latest entries</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Entry</th>
            <th className="num">Amount</th>
            {apps.map((a) => <th key={a.id} className="col">{a.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {recent.map((e) => (
            <tr key={e.id}>
              <td className="time"><Time at={e.receivedAt} /></td>
              <td className="what">
                <Link href={`/events/${e.id}`}>{e.customer ?? e.reference ?? "No customer named"}</Link>
                <small>{e.type} · {e.source}</small>
              </td>
              <td className="num">{amountOf.get(e.id)}</td>
              {apps.map((a) => {
                const d = e.deliveries.find((x) => x.appId === a.id);
                return (
                  <td key={a.id} className={`col ${d?.status ?? "none"}`} data-app={a.name}>
                    {d ? MARK[d.status] : "·"}
                    <span className="sr">{d?.status ?? "not sent to this app"}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {recent.length === 0 && <p className="note">The book is empty. Nothing has arrived yet.</p>}
    </div>
  );
}
