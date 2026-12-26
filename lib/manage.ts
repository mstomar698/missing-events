import { randomBytes } from "node:crypto";
import type { Sql } from "./db.ts";
import { newId } from "./id.ts";
import { urlProblem } from "./net.ts";
import { newSigningSecret } from "./sign.ts";
import type { SourceKind } from "./verify.ts";

/** A problem with what was typed, worded for the person who typed it. */
export class InputError extends Error {}

export const KINDS: Record<SourceKind, string> = {
  stripe: "Stripe",
  shopify: "Shopify",
  github: "GitHub",
  generic: "Another service",
};

function name(value: string) {
  const clean = value.trim();
  if (!clean || clean.length > 60) throw new InputError("Give it a name of up to 60 characters.");
  return clean;
}

function within(value: number, low: number, high: number, what: string) {
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new InputError(`${what} must be a whole number from ${low} to ${high}.`);
  }
  return value;
}

type AppInput = { name: string; url: string; timeoutS: number; maxConcurrency: number };

function checkApp(input: AppInput) {
  const url = input.url.trim();
  const problem = urlProblem(url);
  if (problem) throw new InputError(problem);
  return {
    name: name(input.name),
    url,
    timeoutMs: within(input.timeoutS, 1, 30, "The time limit in seconds") * 1000,
    maxConcurrency: within(input.maxConcurrency, 1, 20, "The number sent at once"),
  };
}

export async function addApp(sql: Sql, input: AppInput, sourceIds: string[]) {
  const app = checkApp(input);
  const id = newId("app");
  await sql.begin(async (tx) => {
    await tx`
      insert into relay.apps (id, name, url, signing_secret, timeout_ms, max_concurrency)
      values (${id}, ${app.name}, ${app.url}, ${newSigningSecret()}, ${app.timeoutMs}, ${app.maxConcurrency})`;
    for (const source of sourceIds) await tx`insert into relay.routes (source_id, app_id) values (${source}, ${id})`;
  });
  return id;
}

export async function updateApp(sql: Sql, id: string, input: AppInput, sourceIds: string[]) {
  const app = checkApp(input);
  await sql.begin(async (tx) => {
    await tx`
      update relay.apps set name = ${app.name}, url = ${app.url}, timeout_ms = ${app.timeoutMs},
             max_concurrency = ${app.maxConcurrency},
             -- A down app may have just been fixed here, so try it now.
             next_probe_at = case when state = 'down' then now() else next_probe_at end
       where id = ${id}`;
    await tx`delete from relay.routes where app_id = ${id}`;
    for (const source of sourceIds) await tx`insert into relay.routes (source_id, app_id) values (${source}, ${id})`;
  });
}

/** Holds everything for an app, for example while it is being worked on. */
export async function pauseApp(sql: Sql, id: string) {
  await sql`update relay.apps set state = 'paused', state_since = now() where id = ${id}`;
  // She knows about it now, and nothing will be sent until she resumes it.
  await sql`
    update relay.alerts set resolved_at = now()
     where kind in ('app_down', 'retrying') and target_id = ${id} and resolved_at is null`;
}

/** Sends to the app again from now, whether it was paused or marked down. */
export async function resumeApp(sql: Sql, id: string) {
  await sql.begin(async (tx) => {
    await tx`update relay.apps set state = 'up', state_since = now(), probe_count = 0, next_probe_at = null where id = ${id}`;
    await tx`update relay.outages set ended_at = now() where app_id = ${id} and ended_at is null`;
    await tx`update relay.deliveries set next_attempt_at = now(), failing_since = null where app_id = ${id} and status = 'pending'`;
    await tx`
      update relay.alerts set resolved_at = now()
       where kind in ('app_down', 'retrying') and target_id = ${id} and resolved_at is null`;
  });
}

type SourceInput = { name: string; kind: string; secret: string; idHeader: string; quietHours: number | null };

export async function addSource(sql: Sql, input: SourceInput, appIds: string[]) {
  const kind = input.kind as SourceKind;
  if (!(kind in KINDS)) throw new InputError("Choose what kind of service this is.");
  const secret = input.secret.trim() || null;
  if (!secret && kind !== "generic") {
    throw new InputError(`Paste the signing secret from ${KINDS[kind]}, so forged requests can be told apart.`);
  }
  const quiet = input.quietHours === null ? null : within(input.quietHours, 1, 720, "The quiet time in hours") * 3600;
  const id = newId("src", 18);
  await sql.begin(async (tx) => {
    await tx`
      insert into relay.sources (id, name, kind, secret, id_header, quiet_after_s)
      values (${id}, ${name(input.name)}, ${kind}, ${secret}, ${input.idHeader.trim().toLowerCase() || null}, ${quiet})`;
    for (const app of appIds) await tx`insert into relay.routes (source_id, app_id) values (${id}, ${app})`;
  });
  return id;
}

export async function setSourceSecret(sql: Sql, id: string, secret: string) {
  if (!secret.trim()) throw new InputError("Paste the new signing secret.");
  await sql`update relay.sources set secret = ${secret.trim()} where id = ${id}`;
}

export async function discardHeld(sql: Sql, sourceId: string) {
  await sql`delete from relay.events where source_id = ${sourceId} and status = 'held'`;
  await sql`
    update relay.alerts set resolved_at = now()
     where kind = 'bad_signature' and target_id = ${sourceId} and resolved_at is null`;
}

/** A secret for a generic source that signs with whatever it is given. */
export const suggestedSecret = () => randomBytes(24).toString("hex");
