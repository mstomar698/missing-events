import Link from "@/app/link";
import { Notices } from "@/app/notices";
import { db } from "@/lib/db";
import { listApps, missedByApp } from "@/lib/queries";
import { Refresh } from "../../refresh";
import { AppState } from "../../ui";
import { createApp, pause, resume, saveApp } from "./actions";

export const metadata = { title: "Apps · Missing Events" };

const SNIPPET = `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody must be the bytes as received, before any JSON parsing.
function isFromRelay(secret, headers, rawBody) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const expected = "v1," + createHmac("sha256", key)
    .update(id + "." + timestamp + ".").update(rawBody).digest("base64");
  const given = headers["webhook-signature"] ?? "";
  return given.length === expected.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// The same event can arrive twice. Save headers["webhook-id"] in a column
// with a unique constraint, in the same transaction as the work, and answer
// 200 without doing anything if it is already there.`;

type Source = { id: string; name: string };

function Fields({ app, sources, chosen }: {
  app?: { name: string; url: string; timeoutMs: number; maxConcurrency: number };
  sources: Source[];
  chosen: Set<string>;
}) {
  return (
    <>
      <label>Name<input name="name" defaultValue={app?.name} required maxLength={60} /></label>
      <label>Address that receives events<input name="url" type="url" defaultValue={app?.url} required placeholder="https://" /></label>
      <label>Seconds to wait for an answer<input name="timeout" type="number" min={1} max={30} defaultValue={app ? app.timeoutMs / 1000 : 10} required /></label>
      <label>Events sent at once, at most<input name="concurrency" type="number" min={1} max={20} defaultValue={app?.maxConcurrency ?? 4} required /></label>
      <fieldset>
        <legend>Receives events from</legend>
        {sources.length === 0 && <p className="muted">Add a source first.</p>}
        {sources.map((s) => (
          <label key={s.id} className="check">
            <input type="checkbox" name="source" value={s.id} defaultChecked={chosen.has(s.id)} />
            {s.name}
          </label>
        ))}
      </fieldset>
    </>
  );
}

export default async function Apps({ searchParams }: { searchParams: Promise<{ done?: string; error?: string; sent?: string }> }) {
  const params = await searchParams;
  const sql = db();
  const [apps, sources, routes, missed] = await Promise.all([
    listApps(sql),
    sql<Source[]>`select id, name from relay.sources order by name`,
    sql<{ source_id: string; app_id: string }[]>`select source_id, app_id from relay.routes`,
    missedByApp(sql),
  ]);

  return (
    <>
      <Refresh />
      <h1>Apps</h1>
      <p className="muted">Where events are delivered. Each app has its own queue, so a slow one does not delay the rest.</p>
      <Notices {...params} />
      {params.sent && <p role="status" className="notice">{params.sent} queued to send.</p>}
      {apps.map((app) => (
        <section key={app.id} className="panel">
          <div className="panel-head">
            <h2>{app.name}</h2>
            <AppState state={app.state} retrying={app.retrying} gaveUp={app.failed} />
          </div>
          <p className="mono">{app.url}</p>
          <p className="muted">{app.delivered} delivered · {app.waiting} {app.state === "up" ? "waiting" : "held"} · {app.failed} gave up</p>
          {missed.has(app.id) && (
            <p>
              {missed.get(app.id)} earlier {missed.get(app.id) === 1 ? "event" : "events"} from its sources never went to it.{" "}
              <Link href={`/replay?missed=${app.id}&back=/apps`}>Send {missed.get(app.id) === 1 ? "it" : "them"}…</Link>
            </p>
          )}
          <div className="actions">
            {app.state === "up" ? (
              <form action={pause}><input type="hidden" name="id" value={app.id} /><button>Pause</button></form>
            ) : (
              <form action={resume}>
                <input type="hidden" name="id" value={app.id} />
                <button>{app.state === "paused" ? "Resume" : "Try again now"}</button>
              </form>
            )}
          </div>
          <details>
            <summary>Settings and signing secret</summary>
            <form action={saveApp} className="stack">
              <input type="hidden" name="id" value={app.id} />
              <Fields app={app} sources={sources} chosen={new Set(routes.filter((r) => r.app_id === app.id).map((r) => r.source_id))} />
              <button type="submit">Save</button>
            </form>
            <p>Signing secret, to check that a request came from here:</p>
            <pre tabIndex={0}>{app.signingSecret}</pre>
          </details>
        </section>
      ))}
      {apps.length === 0 && <p>No app is connected yet.</p>}

      <h2>Add an app</h2>
      <form action={createApp} className="stack panel">
        <Fields sources={sources} chosen={new Set()} />
        <button type="submit" className="primary">Add app</button>
      </form>
      <details>
        <summary>Code for the receiving app</summary>
        <pre tabIndex={0}>{SNIPPET}</pre>
      </details>
    </>
  );
}
