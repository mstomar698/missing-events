import { randomBytes } from "node:crypto";
import type { Sql } from "./db.ts";
import { newId } from "./id.ts";
import { newSigningSecret } from "./sign.ts";
import type { SourceKind } from "./verify.ts";

const APPS = [
  { id: "app_demo_orders", receiver: "orders", name: "Order system" },
  { id: "app_demo_emails", receiver: "emails", name: "Receipt emailer" },
];

const SOURCES: Array<{ name: string; kind: SourceKind; idHeader?: string; apps: string[] }> = [
  { name: "Stripe", kind: "stripe", apps: ["app_demo_orders", "app_demo_emails"] },
  { name: "Shopify", kind: "shopify", apps: ["app_demo_orders"] },
  { name: "GitHub", kind: "github", apps: ["app_demo_orders"] },
  { name: "Courier", kind: "generic", idHeader: "x-event-id", apps: ["app_demo_emails"] },
];

/** Creates the two built-in apps and four sources if they are not there yet. */
export async function ensureDemo(sql: Sql, baseUrl: string) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('relay.demo'))`;
    for (const app of APPS) {
      const secret = newSigningSecret();
      await tx`insert into relay.demo_receivers (id, secret) values (${app.receiver}, ${secret}) on conflict (id) do nothing`;
      const [receiver] = await tx`select secret from relay.demo_receivers where id = ${app.receiver}`;
      // Short retry gaps so a failure can be watched from start to finish.
      await tx`
        insert into relay.apps (id, name, url, signing_secret, timeout_ms, retry_delays_s, alert_after_s)
        values (${app.id}, ${app.name}, ${new URL(`/demo/receivers/${app.receiver}`, baseUrl).href},
                ${receiver.secret}, 8000, '{5,15,30,60,300,900,3600,10800}', 30)
        on conflict (id) do update set url = excluded.url`;
    }
    for (const source of SOURCES) {
      const [there] = await tx`select 1 from relay.sources where name = ${source.name}`;
      if (there) continue;
      const id = newId("src", 18);
      const secret = source.kind === "stripe" ? `whsec_${randomBytes(24).toString("hex")}` : randomBytes(24).toString("hex");
      await tx`
        insert into relay.sources (id, name, kind, secret, id_header)
        values (${id}, ${source.name}, ${source.kind}, ${secret}, ${source.idHeader ?? null})`;
      for (const app of source.apps) await tx`insert into relay.routes (source_id, app_id) values (${id}, ${app})`;
    }
  });
}
