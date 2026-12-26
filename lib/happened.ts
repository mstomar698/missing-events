import type { Sql } from "./db.ts";
import type { DeliveryStatus } from "./queries.ts";
import { deliveryWord } from "./words.ts";

export type AtApp = {
  app: string;
  word: string;
  tone: "good" | "bad" | "wait";
  detail: string;
  /** Nothing more is about to happen: it has an answer, or it is being held. */
  settled: boolean;
};

/** One event, as told to someone who has just sent it: where it is at each app. */
export async function whatHappened(sql: Sql, eventId: string): Promise<{ held: boolean; apps: AtApp[] }> {
  const [event] = await sql<{ status: string }[]>`select status from relay.events where id = ${eventId}`;
  const rows = await sql<
    {
      app: string;
      appState: "up" | "down" | "paused";
      status: DeliveryStatus;
      retrying: boolean;
      statusCode: number | null;
      error: string | null;
      durationMs: number | null;
    }[]
  >`
    select a.name as app, a.state as "appState", d.status, d.failing_since is not null as retrying,
           t.status_code as "statusCode", t.error, t.duration_ms as "durationMs"
      from relay.deliveries d
      join relay.apps a on a.id = d.app_id
      left join lateral (select status_code, error, duration_ms from relay.attempts
                          where delivery_id = d.id and outcome is not null order by number desc limit 1) as t on true
     where d.event_id = ${eventId} order by a.name`;

  const apps = rows.map((r): AtApp => {
    const holding = r.status === "pending" && r.appState !== "up";
    const answer = r.statusCode ? `Answered ${r.statusCode} in ${r.durationMs} ms.` : r.error;
    const why = r.appState === "down" ? "Held until the app answers again." : "Held while the app is paused.";
    return {
      app: r.app,
      word: holding ? "Held" : deliveryWord(r.status, r.retrying),
      tone: r.status === "delivered" ? "good" : r.status === "failed" ? "bad" : "wait",
      detail: holding ? [answer, why].filter(Boolean).join(" ") : (answer ?? "No answer yet."),
      settled: holding || r.status === "delivered" || r.status === "failed" || (r.status === "pending" && r.retrying),
    };
  });
  return { held: event?.status === "held", apps };
}
