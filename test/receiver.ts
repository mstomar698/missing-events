import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import type { Sql } from "../lib/db.ts";
import { newId } from "../lib/id.ts";

export type Seen = { id: string; headers: IncomingHttpHeaders; body: Buffer };

/** A real HTTP app on this machine whose behaviour a test can change. */
export async function receiver(behaviour: (seen: Seen) => number | Promise<number> = () => 200) {
  const app = {
    seen: [] as Seen[],
    behaviour,
    active: 0,
    peak: 0,
    url: "",
    close: async () => {},
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (c) => chunks.push(c));
    request.on("end", async () => {
      const seen = { id: String(request.headers["webhook-id"]), headers: request.headers, body: Buffer.concat(chunks) };
      app.seen.push(seen);
      app.peak = Math.max(app.peak, ++app.active);
      const status = await app.behaviour(seen);
      app.active--;
      response.writeHead(status).end(`answered ${status}`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  app.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  app.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return app;
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type AppOptions = { timeoutMs?: number; concurrency?: number; delays?: number[] };

export async function addApp(sql: Sql, sourceId: string, url: string, options: AppOptions = {}) {
  const id = newId("app");
  await sql`
    insert into relay.apps (id, name, url, signing_secret, timeout_ms, max_concurrency, retry_delays_s)
    values (${id}, ${id}, ${url}, 'whsec_dGVzdC1zZWNyZXQ=', ${options.timeoutMs ?? 2000},
            ${options.concurrency ?? 4}, ${options.delays ?? [60, 300]})`;
  await sql`insert into relay.routes (source_id, app_id) values (${sourceId}, ${id})`;
  return id;
}
