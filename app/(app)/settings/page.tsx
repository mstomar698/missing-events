import { Notices } from "@/app/notices";
import { db } from "@/lib/db";
import { saveWebhook, testWebhook } from "./actions";

export const metadata = { title: "Alerts · Missing Events" };

export default async function Settings({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  const [settings] = await db()<{ url: string | null }[]>`select alert_webhook_url as url from relay.settings`;
  return (
    <>
      <h1>Alerts</h1>
      <p className="muted">
        You are told when something is wrong for longer than it should be: an app down, deliveries that keep failing, events
        that used up their retries, signature failures, or a source that has gone quiet. One message per problem.
      </p>
      <Notices {...await searchParams} />
      <form action={saveWebhook} className="stack panel">
        <label>
          Slack or Discord webhook address
          <input name="url" type="url" defaultValue={settings.url ?? ""} placeholder="https://hooks.slack.com/services/…" />
        </label>
        <button type="submit" className="primary">Save</button>
      </form>
      {settings.url && (
        <form action={testWebhook}>
          <p><button type="submit">Send a test alert</button></p>
        </form>
      )}
    </>
  );
}
