import Link from "@/app/link";
import { db } from "@/lib/db";
import { headline } from "@/lib/headline";
import { needs } from "@/lib/needs";
import { overview } from "@/lib/queries";
import { Refresh } from "../refresh";
import { AppState, Balance, Ledger, OutageTable, Time } from "../ui";

export default async function Overview() {
  const { alerts, apps, recent, counts, overdueSeconds, outages, nowhere } = await overview(db());
  const sum = (key: "delivered" | "waiting" | "failed") => apps.reduce((total, a) => total + a[key], 0);
  const delivered = sum("delivered");
  const waiting = sum("waiting");
  const failed = sum("failed");
  // Down apps are told apart: they are holding, not retrying each delivery.
  const retrying = apps.filter((a) => a.state === "up").reduce((total, a) => total + a.retrying, 0);
  const empty = recent.length === 0;
  const down = apps.some((a) => a.state === "down");
  const held = apps.filter((a) => a.state !== "up").reduce((total, a) => total + a.waiting, 0);
  const title = headline({ alerts: alerts.length, down, retrying, waiting, held, nowhere, empty });

  return (
    <>
      <Refresh />
      <h1>{title}</h1>
      {needs(alerts, outages).map(({ alert, outage, urgent }) => (
        <div key={outage ? `outage-${outage.id}` : `alert-${alert!.id}`} className={`need ${urgent ? "bad" : "wait"}`}>
          {outage ? (
            <>
              <p>
                <strong>
                  {outage.app} {outage.appState === "paused" ? "is paused after failing" : "is not accepting events"}
                </strong>{" "}
                since <Time at={outage.startedAt} />. Reason: {outage.reason.replace(/\.$/, "")}.
              </p>
              <p>
                {outage.customers} {outage.customers === 1 ? "customer" : "customers"} affected. Events are held and will be
                sent when {outage.appState === "paused" ? "you resume it" : "it answers again"}.{" "}
                <Link href={`/outages/${outage.id}`}>See who →</Link>
              </p>
            </>
          ) : (
            <p>
              {alert!.message} <span className="muted">Since <Time at={alert!.openedAt} />.</span>
            </p>
          )}
          {alert?.notifyError && <p className="error">The alert could not be sent: {alert.notifyError}</p>}
        </div>
      ))}
      {overdueSeconds > 60 && (
        <p className="error">Sending is behind: the oldest delivery was due {Math.round(overdueSeconds / 60)} min ago.</p>
      )}
      {empty && (
        <div className="start">
          <p>
            To see how it works without connecting anything, send made-up events to two built-in apps, then make one of
            them fail.
          </p>
          <p className="actions">
            <Link className="button" href="/try">Try it</Link>
            <Link href="/sources">Or connect a real service</Link>
          </p>
        </div>
      )}
      <p className="muted">
        {counts.accepted} {counts.accepted === 1 ? "event" : "events"} accepted in the last 24 hours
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
                  <td><AppState state={a.state} retrying={a.retrying} gaveUp={a.failed} /></td>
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
          <OutageTable outages={outages.slice(0, 3)} />
          <p><Link href="/outages">All outages</Link></p>
        </>
      )}

      <h2>Latest entries</h2>
      {empty ? (
        <p>Events appear here as they arrive.</p>
      ) : (
        <>
          <Ledger events={recent} apps={apps} />
          <p><Link href="/events">All events</Link></p>
        </>
      )}
    </>
  );
}
