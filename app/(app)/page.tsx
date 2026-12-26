import Link from "next/link";
import { db } from "@/lib/db";
import { overview } from "@/lib/queries";
import { Refresh } from "../refresh";
import { AppState, Balance, Ledger, OutageTable, Time } from "../ui";

export default async function Overview() {
  const { alerts, apps, recent, counts, overdueSeconds, outages, nowhere } = await overview(db());
  const sum = (key: "delivered" | "waiting" | "failed") => apps.reduce((total, a) => total + a[key], 0);
  const delivered = sum("delivered");
  const waiting = sum("waiting");
  const failed = sum("failed");
  const open = outages.find((o) => !o.endedAt);

  const headline = alerts.length
    ? alerts.length === 1 ? "1 thing needs you" : `${alerts.length} things need you`
    : apps.some((a) => a.state === "down")
      ? "Recovering on its own"
      : waiting > 0
        ? `${waiting} ${waiting === 1 ? "delivery is" : "deliveries are"} on the way`
        : nowhere > 0
          ? `${nowhere} ${nowhere === 1 ? "event has" : "events have"} not gone to any app`
          : "Everything received is accounted for";

  return (
    <>
      <Refresh />
      <h1>{headline}</h1>
      <p className="muted">
        {counts.accepted} events accepted in the last 24 hours
        {counts.held > 0 && `, ${counts.held} set aside for a bad signature`}.
        {nowhere > 0 && (
          <>
            {" "}<Link href="/events?status=nowhere">{nowhere} went to no app</Link>.
          </>
        )}
      </p>

      <Balance
        total={{ label: "Owed to your apps", value: delivered + waiting + failed, href: "/events" }}
        delivered={{ label: "Delivered", value: delivered, href: "/events?status=delivered" }}
        waiting={{ label: "Waiting", value: waiting, href: "/events?status=waiting" }}
        failed={{ label: "Gave up", value: failed, href: "/events?status=failed" }}
      />

      {alerts.length > 0 && (
        <ul className="problems">
          {alerts.map((a) => (
            <li key={a.id}>
              {a.message} <span className="muted">Since <Time at={a.openedAt} />.</span>
              {a.notifyError && <span className="error"> The alert could not be sent: {a.notifyError}</span>}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Link className="banner" href={`/outages/${open.id}`}>
          {open.app} has not been accepting events since <Time at={open.startedAt} />. {open.customers}{" "}
          {open.customers === 1 ? "customer is" : "customers are"} affected. See who →
        </Link>
      )}
      {overdueSeconds > 60 && (
        <p className="error">Sending is behind: the oldest delivery was due {Math.round(overdueSeconds / 60)} min ago.</p>
      )}

      <h2>Your apps</h2>
      {apps.length === 0 ? (
        <p>No app is connected yet. <Link href="/apps">Add one</Link>.</p>
      ) : (
        <div className="table-wrap">
          <table className="list">
            <thead>
              <tr>
                <th>App</th>
                <th>State</th>
                <th className="num">Delivered</th>
                <th className="num">Waiting</th>
                <th className="num">Gave up</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td className="main"><Link href={`/events?app=${a.id}`}>{a.name}</Link></td>
                  <td><AppState state={a.state} retrying={a.retrying} /></td>
                  <td className="num" data-label="Delivered">{a.delivered}</td>
                  <td className="num" data-label="Waiting">{a.waiting}</td>
                  <td className="num" data-label="Gave up">{a.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {outages.length > 0 && (
        <>
          <h2>Recent outages</h2>
          <OutageTable outages={outages} />
          <p><Link href="/outages">All outages</Link></p>
        </>
      )}

      <h2>Latest entries</h2>
      {recent.length === 0 ? (
        <p>Nothing has arrived yet. Point a service at a <Link href="/sources">source address</Link> to see it here.</p>
      ) : (
        <>
          <Ledger events={recent} apps={apps} />
          <p><Link href="/events">All events</Link></p>
        </>
      )}
    </>
  );
}
