import Link from "@/app/link";
import { db } from "@/lib/db";
import { type EventFilter, type Status, STATUSES } from "@/lib/filters";
import { listApps, listEvents, PAGE_SIZE } from "@/lib/queries";
import { Refresh } from "../../refresh";
import { Ledger } from "../../ui";

export const metadata = { title: "Events · Missing Events" };

const WORDS: Record<Status, string> = { waiting: "Waiting", failed: "Gave up", delivered: "Delivered", held: "Set aside", nowhere: "No app" };

export default async function Events({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const filter: EventFilter = {
    status: STATUSES.find((s) => s === params.status),
    appId: params.app || undefined,
    search: params.q?.trim() || undefined,
  };
  const page = Math.max(1, Number(params.page) || 1);
  const sql = db();
  const [{ rows, total }, apps] = await Promise.all([listEvents(sql, filter, page), listApps(sql)]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (n: number) => `/events?${new URLSearchParams({ ...(params as Record<string, string>), page: String(n) })}`;
  const filtered = Boolean(filter.status || filter.appId || filter.search);
  // These have no delivery, so there is nothing to tick and send again.
  const sendable = filter.status !== "held" && filter.status !== "nowhere";
  const all = new URLSearchParams({
    all: "1",
    ...(filter.status && { status: filter.status }),
    ...(filter.appId && { app: filter.appId }),
    ...(filter.search && { q: filter.search }),
  });

  const tab = (status?: Status) => {
    const query = new URLSearchParams({
      ...(status && { status }),
      ...(filter.appId && { app: filter.appId }),
      ...(filter.search && { q: filter.search }),
    }).toString();
    return query ? `/events?${query}` : "/events";
  };

  return (
    <>
      <Refresh />
      <h1>Events</h1>
      <nav className="tabs" aria-label="Status">
        {[undefined, ...STATUSES].map((status) => (
          <Link key={status ?? "all"} href={tab(status)} aria-current={filter.status === status ? "page" : undefined}>
            {status ? WORDS[status] : "All"}
          </Link>
        ))}
      </nav>
      <form className="filters" role="search" key={tab(filter.status)}>
        {filter.status && <input type="hidden" name="status" value={filter.status} />}
        <label>
          Find
          <input type="search" name="q" defaultValue={params.q} placeholder="Email, order, event ID or type" size={32} />
        </label>
        <label>
          App
          <select name="app" defaultValue={filter.appId ?? ""}>
            <option value="">All apps</option>
            {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <button type="submit">Show</button>
        {filtered && <Link href="/events">Clear</Link>}
      </form>
      {params.sent && <p role="status" className="notice">{params.sent} queued to send.</p>}
      <p className="muted">
        {total} {total === 1 ? "event" : "events"}
        {filtered && sendable && total > 0 && (
          <> · <Link href={`/replay?${all}`}>Send all matching again…</Link></>
        )}
      </p>
      {filter.status === "nowhere" && rows.length > 0 && <p>Open an event to send it to an app.</p>}
      {rows.length === 0 ? (
        <p>{filtered ? "No event matches these filters." : "Nothing has arrived yet."}</p>
      ) : (
        <form action="/replay">
          <Ledger events={rows} apps={filter.appId ? apps.filter((a) => a.id === filter.appId) : apps} select={sendable} />
          {sendable && (
            <div className="actions">
              <button type="submit">Send selected again…</button>
            </div>
          )}
        </form>
      )}
      {pages > 1 && (
        <nav className="pages" aria-label="Pages">
          {page > 1 && <Link href={link(page - 1)}>Newer</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={link(page + 1)}>Older</Link>}
        </nav>
      )}
    </>
  );
}
