import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { type Attempt, eventDetail } from "@/lib/queries";
import { Refresh } from "../../../refresh";
import { Badge, DeliveryBadge, money, Time } from "../../../ui";

export const metadata = { title: "Event · Missing Events" };

function pretty(body: Buffer) {
  const text = body.toString("utf8");
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function summary(a: Attempt) {
  if (a.outcome === null) return "Waiting for an answer";
  if (a.statusCode) return `Answered ${a.statusCode}`;
  return a.error ?? "No answer";
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const event = await eventDetail(db(), (await params).id);
  if (!event) notFound();

  return (
    <>
      <Refresh />
      <h1>{event.type ?? "Event"} <span className="muted">from {event.source}</span></h1>
      {event.status === "held" && <p className="error">Set aside and not delivered. {event.heldReason}</p>}
      <dl>
        <dt>Received</dt>
        <dd><Time at={event.receivedAt} />{event.repeatCount > 0 && `, and ${event.repeatCount} repeat(s) ignored`}</dd>
        <dt>Customer</dt>
        <dd>{event.customer ?? "The payload names none"}</dd>
        <dt>Reference</dt>
        <dd>{event.reference ?? "None"} {money(event.amountMinor, event.currency)}</dd>
        <dt>Event ID</dt>
        <dd className="mono">{event.id}</dd>
        {event.providerEventId && (
          <>
            <dt>{event.source} ID</dt>
            <dd className="mono">{event.providerEventId}</dd>
          </>
        )}
      </dl>

      <h2>Where it went</h2>
      {event.deliveries.length === 0 && <p>It has not been sent anywhere.</p>}
      {event.deliveries.map((d) => (
        <section key={d.id} className="delivery">
          <h3>{d.app} <DeliveryBadge status={d.status} /></h3>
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

      <h2>What arrived</h2>
      {event.trimmedAt ? (
        <p>The payload was removed after 14 days to save space.</p>
      ) : (
        <pre tabIndex={0} aria-label="Payload">{pretty(event.body)}</pre>
      )}
      <details>
        <summary>Headers</summary>
        <pre>
          {Object.entries(event.headers)
            .map(([k, v]) => `${k}: ${k === "authorization" ? "(hidden)" : v}`)
            .join("\n")}
        </pre>
      </details>
    </>
  );
}
