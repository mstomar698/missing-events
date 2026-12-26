import type { Sql } from "./db.ts";
import { matches } from "./secret.ts";
import { sign } from "./sign.ts";
import type { Headers } from "./verify.ts";

/**
 * A built-in receiving app, so the product can be tried without a server. It
 * behaves as a real one would: checks the signature, then succeeds, fails or
 * stalls as it has been told to, and keeps a note of what it got.
 */
export async function receive(sql: Sql, id: string, headers: Headers, body: Buffer): Promise<number> {
  const [receiver] = await sql<{ mode: "ok" | "fail" | "reject" | "slow"; slow_ms: number; secret: string }[]>`
    select mode, slow_ms, secret from relay.demo_receivers where id = ${id}`;
  if (!receiver) return 404;

  const webhookId = headers["webhook-id"] ?? "";
  const expected = `v1,${sign(receiver.secret, webhookId, Number(headers["webhook-timestamp"]), body)}`;
  const signatureOk = matches(headers["webhook-signature"], expected);

  if (receiver.mode === "slow") await new Promise((resolve) => setTimeout(resolve, receiver.slow_ms));
  const status = !signatureOk ? 401 : receiver.mode === "fail" ? 500 : receiver.mode === "reject" ? 422 : 200;

  await sql`
    insert into relay.demo_received (receiver_id, webhook_id, signature_ok, answered)
    values (${id}, ${webhookId}, ${signatureOk}, ${status})`;
  return status;
}
