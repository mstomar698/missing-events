import Link from "@/app/link";
import { Notices } from "@/app/notices";
import { db } from "@/lib/db";
import { KINDS } from "@/lib/manage";
import { origin } from "@/lib/origin";
import type { SourceKind } from "@/lib/verify";
import { Time } from "../../ui";
import { createSource, discard, release, saveSecret } from "./actions";

export const metadata = { title: "Sources · Missing Events" };

export default async function Sources({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  const sql = db();
  const [sources, apps, base] = await Promise.all([
    sql<{ id: string; name: string; kind: SourceKind; secret: string | null; lastReceivedAt: Date | null; apps: string | null; held: number }[]>`
      select s.id, s.name, s.kind, s.secret, s.last_received_at as "lastReceivedAt",
             (select string_agg(a.name, ', ' order by a.name) from relay.routes r join relay.apps a on a.id = r.app_id
               where r.source_id = s.id) as apps,
             (select count(*)::int from relay.events e where e.source_id = s.id and e.status = 'held') as held
        from relay.sources s order by s.name`,
    sql<{ id: string; name: string }[]>`select id, name from relay.apps order by name`,
    origin(),
  ]);

  return (
    <>
      <h1>Sources</h1>
      <p className="muted">Services that send events. Each has its own address to post to.</p>
      <Notices {...await searchParams} />
      {sources.map((s) => (
        <section key={s.id} className="panel">
          <div className="panel-head">
            <h2>{s.name}</h2>
            <span className="badge plain">{KINDS[s.kind]}</span>
          </div>
          <pre className="address" tabIndex={0} aria-label={`Address for ${s.name}`}>{`${base}/in/${s.id}`}</pre>
          <p className="muted">
            {s.lastReceivedAt ? <>Last event <Time at={s.lastReceivedAt} />.</> : "Nothing received yet."}{" "}
            {s.apps ? `Delivers to ${s.apps}.` : "Not connected to any app, so events are only stored."}
          </p>
          {s.held > 0 && (
            <div className="problems">
              <p>
                {s.held} set aside because the signature did not match.{" "}
                <Link href="/events?status=held">See them</Link>. If the secret below is wrong, correct it and check again.
              </p>
              <div className="actions">
                <form action={release}><input type="hidden" name="id" value={s.id} /><button>Check again</button></form>
                <form action={discard}><input type="hidden" name="id" value={s.id} /><button>Delete them</button></form>
              </div>
            </div>
          )}
          <details>
            <summary>Signing secret</summary>
            <pre tabIndex={0}>{s.secret ?? "None. Requests are accepted without a check."}</pre>
            <form action={saveSecret} className="stack">
              <input type="hidden" name="id" value={s.id} />
              <label>New secret<input name="secret" autoComplete="off" required /></label>
              <button type="submit">Save secret</button>
            </form>
          </details>
        </section>
      ))}
      {sources.length === 0 && <p>No source yet.</p>}

      <h2>Add a source</h2>
      <form action={createSource} className="stack panel">
        <label>Name<input name="name" required maxLength={60} /></label>
        <label>
          Kind
          <select name="kind">
            {Object.entries(KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Signing secret from that service<input name="secret" autoComplete="off" /></label>
        <label>Header that names each event (another service only)<input name="idHeader" placeholder="x-event-id" /></label>
        <label>Alert me if nothing arrives for this many hours (optional)<input name="quiet" type="number" min={1} max={720} /></label>
        <fieldset>
          <legend>Deliver to</legend>
          {apps.map((a) => (
            <label key={a.id} className="check"><input type="checkbox" name="app" value={a.id} />{a.name}</label>
          ))}
        </fieldset>
        <button type="submit" className="primary">Add source</button>
      </form>
      <p className="muted">
        Another service signs with HMAC-SHA256 of the body, sent as <code>x-signature-256: sha256=…</code>. Without a
        secret its requests are accepted unchecked.
      </p>
    </>
  );
}
