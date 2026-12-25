import { fetch } from "undici";
import { outbound, urlProblem } from "./net.ts";
import { signatureHeaders } from "./sign.ts";
import type { Headers } from "./verify.ts";

/**
 * ok          the app answered 2xx.
 * rejected    the app answered and refused this particular event.
 * unavailable the app could not take any event: unreachable, too slow, broken or misconfigured.
 * unknown     the worker died before it heard back.
 */
export type Outcome = "ok" | "rejected" | "unavailable" | "unknown";

export type Result = {
  outcome: Outcome;
  statusCode: number | null;
  error: string | null;
  responseBody: string | null;
  durationMs: number;
};

// Statuses that say something about the app rather than about the one event.
const APP_WIDE = new Set([401, 403, 404, 405, 408, 410, 429]);

export function classify(status: number): Outcome {
  if (status >= 200 && status < 300) return "ok";
  if (status >= 400 && status < 500 && !APP_WIDE.has(status)) return "rejected";
  return "unavailable";
}

// Headers that describe the connection to the relay, not the event.
const NOT_FORWARDED = /^(host|connection|keep-alive|content-length|transfer-encoding|accept-encoding|upgrade|te|trailer|expect|cookie|forwarded|x-real-ip|x-forwarded-.*|x-vercel-.*|webhook-.*)$/;

export function forwardHeaders(original: Headers): Headers {
  return Object.fromEntries(Object.entries(original).filter(([name]) => !NOT_FORWARDED.test(name)));
}

export type Outgoing = {
  url: string;
  secret: string;
  timeoutMs: number;
  eventId: string;
  headers: Headers;
  body: Buffer;
};

export async function send(out: Outgoing): Promise<Result> {
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  const failed = (error: string): Result => ({
    outcome: "unavailable",
    statusCode: null,
    error,
    responseBody: null,
    durationMs: took(),
  });

  const problem = urlProblem(out.url);
  if (problem) return failed(problem);

  try {
    const response = await fetch(out.url, {
      method: "POST",
      headers: {
        ...forwardHeaders(out.headers),
        "user-agent": "missing-events",
        ...signatureHeaders(out.secret, out.eventId, out.body),
      },
      body: out.body,
      redirect: "manual",
      signal: AbortSignal.timeout(out.timeoutMs),
      dispatcher: outbound,
    });
    const responseBody = await firstBytes(response.body, 2000);
    return {
      outcome: classify(response.status),
      statusCode: response.status,
      error: null,
      responseBody,
      durationMs: took(),
    };
  } catch (error) {
    const e = error as Error & { cause?: Error & { code?: string } };
    if (e.name === "TimeoutError") return failed(`No answer within ${out.timeoutMs / 1000} s.`);
    const code = e.cause?.code;
    if (code === "ECONNREFUSED") return failed("Connection refused. Nothing is listening at this address.");
    if (code === "ENOTFOUND") return failed("The host name does not resolve.");
    return failed(e.cause?.message ?? e.message);
  }
}

/** Keeps the start of a response for the history and drops the rest. */
async function firstBytes(body: AsyncIterable<Uint8Array> | null, limit: number): Promise<string | null> {
  if (!body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of body) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= limit) break;
    }
  } catch {
    // The status line already arrived; a cut-off body does not change the outcome.
  }
  // Postgres text cannot hold a zero byte.
  return Buffer.concat(chunks).subarray(0, limit).toString("utf8").replaceAll("\0", "") || null;
}
