import Link from "@/app/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { preview, stillMoving } from "@/lib/payload";
import { type Attempt, eventDetail } from "@/lib/queries";
import { Refresh } from "../../../refresh";
import { Badge, DeliveryBadge, money, Time } from "../../../ui";

export const metadata = { title: "Event · Missing Events" };

function summary(a: Attempt) {
  if (a.outcome === null) return "Waiting for an answer";
  if (a.statusCode) return `Answered ${a.statusCode}`;
  return a.error ?? "No answer";
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string }>;
}) {
  const sql = db();
  const event = await eventDetail(sql, (await params).id);
  if (!event) notFound();
  const others =
    event.status === "accepted" && !event.trimmedAt
      ? await sql<{ id: string; name: string }[]>`
          select id, name from relay.apps a
           where not exists (select 1 from relay.deliveries d where d.event_id = ${event.id} and d.app_id = a.id)
           order by name`
      : [];
  const { sent } = await searchParams;

  const amount = money(event.amountMinor, event.currency);
  const payload = preview(event.body);

  return (
    <>
      {stillMoving(event.deliveries) && <Refresh />}
      <p><Link href="/events">← Events</Link></p>
      <h1>{event.customer ?? event.reference ?? "No customer named"}{amount && ` · ${amount}`}</h1>
      <p className="muted">{event.type ?? "event"} from {event.source}</p>
      {event.status === "held" && <p className="error">Set aside and not delivered. {event.heldReason}</p>}
      <div className="split">
        <div>
          <h2>Where it went</h2>
          {sent && <p role="status" className="notice">{sent} queued to send.</p>}
          {event.deliveries.length === 0 && <p>It has not been sent anywhere.</p>}
          {event.deliveries.map((d) => (
            <section key={d.id} className="panel">
              <div className="panel-head">
                <h3>{d.app}</h3>
                <DeliveryBadge status={d.status} retrying={d.retrying} appState={d.appState} />
              </div>
              {d.status !== "sending" && !event.trimmedAt && (
                <p><Link href={`/replay?id=${event.id}&app=${d.appId}&back=/events/${event.id}`}>Send to {d.app} again…</Link></p>
              )}
              {d.status === "pending" && (
                <p className="muted">
                  {d.appState === "down" ? "Held until the app answers again." : d.appState === "paused" ? "Held while the app is paused." : <>Next try <Time at={d.nextAttemptAt} />.</>}
                </p>
              )}
              {d.attempts.length === 0 ? (
                <p className="muted">Not tried yet.</p>
              ) : (
                <ol className="attempts">
                  {d.attempts.map((a) => (
                    <li key={a.number}>
                      <Badge tone={a.outcome === "ok" ? "good" : a.outcome === null ? "wait" : "bad"}>{summary(a)}</Badge>{" "}
                      <Time at={a.startedAt} />
                      <span className="muted">
                        {a.durationMs !== null && ` · ${a.durationMs} ms`}
                        {a.trigger === "probe" && " · test send while down"}
                        {a.trigger === "replay" && " · sent again by hand"}
                      </span>
                      {a.statusCode && a.error && <p>{a.error}</p>}
                      {a.responseBody && <pre className="response">{a.responseBody}</pre>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ))}

          {others.length > 0 && (
            <p className="muted">
              Never sent to:{" "}
              {others.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && " · "}
                  <Link href={`/replay?id=${event.id}&app=${a.id}&back=/events/${event.id}`}>Send to {a.name}…</Link>
                </span>
              ))}
            </p>
          )}

          <h2>What arrived</h2>
          {event.trimmedAt ? (
            <p>The payload was removed after 14 days to save space.</p>
          ) : (
            <>
              <pre tabIndex={0} aria-label="Payload">{payload.text}</pre>
              {payload.cut && (
                <p className="muted">
                  This is the start of {payload.size}. <a href={`/events/${event.id}/payload`}>See it all</a>.
                </p>
              )}
            </>
          )}
          <details>
            <summary>Headers</summary>
            <pre>
              {Object.entries(event.headers)
                .map(([k, v]) => `${k}: ${k === "authorization" ? "(hidden)" : v}`)
                .join("\n")}
            </pre>
          </details>
        </div>
        <dl className="facts">
          <dt>Received</dt>
          <dd><Time at={event.receivedAt} />{event.repeatCount > 0 && `, and ${event.repeatCount} ${event.repeatCount === 1 ? "repeat" : "repeats"} ignored`}</dd>
          <dt>Customer</dt>
          <dd>{event.customer ?? "The payload names none"}</dd>
          <dt>Reference</dt>
          <dd>{event.reference ?? "None"}</dd>
          <dt>Event ID</dt>
          <dd className="mono">{event.id}</dd>
          {event.providerEventId && (
            <>
              <dt>{event.source} ID</dt>
              <dd className="mono">{event.providerEventId}</dd>
            </>
          )}
        </dl>
      </div>
    </>
  );
}
