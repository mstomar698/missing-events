import Link from "next/link";
import { db } from "@/lib/db";
import { overview } from "@/lib/queries";
import { Refresh } from "../refresh";
import { Badge, EventTable, OutageList, Time } from "../ui";

export default async function Overview() {
  const { alerts, apps, recent, counts, overdueSeconds, outages } = await overview(db());
  const down = apps.filter((a) => a.state === "down");

  return (
    <>
      <Refresh />
      {alerts.length > 0 ? (
        <section className="problems">
          <h1>{alerts.length === 1 ? "1 thing needs you" : `${alerts.length} things need you`}</h1>
          <ul>
            {alerts.map((a) => (
              <li key={a.id}>
                {a.message} <span className="muted">Since <Time at={a.openedAt} />.</span>
                {a.notifyError && <span className="error"> The alert could not be sent: {a.notifyError}</span>}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <h1>{down.length ? "Recovering on its own" : "Nothing needs you"}</h1>
      )}
      {overdueSeconds > 60 && (
        <p className="error">Sending is behind: the oldest delivery was due {Math.round(overdueSeconds / 60)} min ago.</p>
      )}
      <p className="muted">
        {counts.accepted} events accepted in the last 24 hours
        {counts.held > 0 && `, ${counts.held} set aside for a bad signature`}.
      </p>

      <h2>Your apps</h2>
      {apps.length === 0 ? (
        <p>No app is connected yet.</p>
      ) : (
        <ul className="cards">
          {apps.map((a) => (
            <li key={a.id}>
              <strong>{a.name}</strong>{" "}
              <Badge tone={a.state === "up" ? "good" : a.state === "down" ? "bad" : "wait"}>
                {a.state === "up" ? "Receiving" : a.state === "down" ? "Down, events held" : "Paused"}
              </Badge>
              <p className="muted">
                {a.waiting} waiting · {a.failed} gave up · {a.delivered} delivered
              </p>
            </li>
          ))}
        </ul>
      )}

      {outages.length > 0 && (
        <>
          <h2>Recent outages</h2>
          <OutageList outages={outages} />
          <p><Link href="/outages">All outages</Link></p>
        </>
      )}

      <h2>Latest events</h2>
      {recent.length === 0 ? (
        <p>Nothing has arrived yet. Point a service at a source address to see it here.</p>
      ) : (
        <>
          <EventTable events={recent} />
          <p><Link href="/events">All events</Link></p>
        </>
      )}
    </>
  );
}
