import { Archivo } from "next/font/google";
import Link from "next/link";
import { db } from "@/lib/db";
import { lookData } from "@/lib/looks";
import { Refresh } from "../../refresh";
import { lasted, Time } from "../../ui";
import "./lanes.css";

const archivo = Archivo({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--sans" });

const WORD = { delivered: "delivered", pending: "held", sending: "sending", failed: "gave up" } as const;

export default async function Lanes() {
  const { apps, recent, outages, ticks, spans, totals } = await lookData(db());
  const now = Date.now();
  const oldest = ticks.length ? ticks[ticks.length - 1].at.getTime() : now;
  // Zoom to the period that has something in it, between 2 and 30 minutes.
  const span = Math.min(30 * 60_000, Math.max(2 * 60_000, (now - oldest) * 1.08));
  const x = (at: Date | number) => Math.max(0, Math.min(100, 100 - ((now - new Date(at).getTime()) / span) * 100));
  const down = apps.filter((a) => a.state === "down");

  return (
    <div className={`lanes ${archivo.variable}`}>
      <Refresh />
      <header className={down.length || totals.failed ? "bad" : "good"}>
        <p>Missing Events</p>
        <h1>
          {down.length
            ? `${down.map((a) => a.name).join(" and ")} is down`
            : totals.failed
              ? `${totals.failed} deliveries need you`
              : "All apps receiving"}
        </h1>
        <p>
          {totals.waiting > 0 ? `${totals.waiting} events are held safely and will go out when it answers.` : "Nothing is waiting."}
        </p>
      </header>

      <section className="strip" aria-label={`The last ${Math.round(span / 60_000)} minutes`}>
        {apps.map((a) => (
          <div key={a.id} className={`lane ${a.state}`}>
            <h2>{a.name}<small>{a.state === "up" ? "receiving" : a.state === "down" ? "down" : "paused"} · {a.waiting} held</small></h2>
            <div className="track">
              {spans.filter((s) => s.appId === a.id).map((s, i) => (
                <span key={i} className="gap" style={{ left: `${x(s.startedAt)}%`, width: `${x(s.endedAt ?? now) - x(s.startedAt)}%` }} />
              ))}
              {ticks.filter((t) => t.appId === a.id).map((t) => (
                <Link
                  key={t.eventId}
                  href={`/events/${t.eventId}`}
                  className={`tick ${t.status}`}
                  style={{ left: `${x(t.at)}%` }}
                  aria-label={`${t.type} ${t.customer ?? ""}: ${t.status}`}
                />
              ))}
            </div>
          </div>
        ))}
        <p className="axis"><span>{Math.round(span / 60_000)} min ago</span><span>now</span></p>
      </section>

      <div className="below">
        <section>
          <h2>Outages</h2>
          {outages.length === 0 && <p>None so far.</p>}
          {outages.map((o) => (
            <Link key={o.id} href={`/outages/${o.id}`} className={`outage ${o.endedAt ? "" : "open"}`}>
              <b>{o.customers}</b>
              <span>
                customers · {o.app}
                <small><Time at={o.startedAt} />, {lasted(o.startedAt, o.endedAt)}{o.endedAt ? "" : " so far"} · {o.unfinished} not delivered</small>
              </span>
            </Link>
          ))}
        </section>
        <section>
          <h2>Arriving</h2>
          <ul>
            {recent.map((e) => (
              <li key={e.id}>
                <Link href={`/events/${e.id}`}>
                  <span>{e.type}<small>{e.customer ?? e.reference ?? "no customer named"}</small></span>
                  <span className="states">
                    {e.deliveries.map((d) => <i key={d.appId} className={d.status} title={`${d.app}: ${WORD[d.status]}`}><span className="sr">{d.app} {WORD[d.status]}</span></i>)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
