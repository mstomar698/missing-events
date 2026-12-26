import Link from "@/app/link";
import { Notices } from "@/app/notices";
import { MODES, receivers } from "@/lib/bench";
import { db } from "@/lib/db";
import { Refresh } from "../../refresh";
import { AppState } from "../../ui";
import { changeMode, clearAll, createDemo } from "./actions";
import { Bench } from "./bench";

export const metadata = { title: "Try it · Missing Events" };

export default async function TryPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  const sql = db();
  const [sources, apps] = await Promise.all([
    sql<{ id: string; name: string }[]>`select id, name from relay.sources order by (name <> 'Stripe'), name`,
    receivers(sql),
  ]);

  return (
    <>
      <Refresh />
      <h1>Try it</h1>
      <p className="muted">
        Made-up events, signed as the real service would sign them, sent from your browser to the real ingest address. The
        two receiving apps are built in and are reached over HTTP like any other.
      </p>
      <Notices {...await searchParams} />

      <h2>1. Choose how the apps behave</h2>
      <ul className="cards">
        {apps.map((app) => (
          <li key={app.id}>
            <div className="panel-head">
              <strong>{app.name}</strong>
              <AppState state={app.appState} retrying={app.retrying} gaveUp={app.gaveUp} />
            </div>
            <form action={changeMode} className="segmented">
              <input type="hidden" name="id" value={app.id} />
              {Object.entries(MODES).map(([mode, label]) => (
                <button key={mode} name="mode" value={mode} aria-pressed={app.mode === mode}>{label}</button>
              ))}
            </form>
            <p className="muted">
              {app.requests} requests received, {app.accepted} accepted
              {app.repeats > 0 && `, ${app.repeats} of them a repeat`}.
            </p>
          </li>
        ))}
      </ul>

      <h2>2. Send events</h2>
      {sources.length === 0 ? (
        <form action={createDemo}><button type="submit">Create the demo sources and apps</button></form>
      ) : (
        <>
          <p className="muted">Stripe events go to both apps. Shopify and GitHub go to the order system, Courier to the emailer.</p>
          <Bench sources={sources} />
        </>
      )}

      <h2>3. Watch what happens</h2>
      <p>
        Set one app to fail and send a few Stripe events. After three failures it is marked down and its events are held,
        while the other app carries on. Set it back to succeed: the next test send, within a minute, finds it and the
        backlog goes out. The <Link href="/">overview</Link> and <Link href="/outages">outages</Link> show it as it happens.
      </p>
      <p>
        Refusing with 422 is different: the app is answering, so it is not marked down. Each event is retried on its own, the
        app shows as retrying, and after half a minute an alert says so.
      </p>
      <details>
        <summary>Start over</summary>
        <p>Deletes every event, outage and alert. Sources and apps stay.</p>
        <form action={clearAll}><button type="submit">Delete all events</button></form>
      </details>
    </>
  );
}
