import { createHmac, timingSafeEqual } from "node:crypto";

export type SourceKind = "stripe" | "shopify" | "github" | "generic";
export type Headers = Record<string, string>;
export type Verdict = { ok: true } | { ok: false; reason: string };

export const STRIPE_TOLERANCE_S = 300;

export function hmac(secret: string, data: string | Buffer, encoding: "hex" | "base64"): string {
  return createHmac("sha256", secret).update(data).digest(encoding);
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const bad = (reason: string): Verdict => ({ ok: false, reason });

/**
 * Checks the sender's signature over the exact bytes received. `headers` must
 * have lower-case names. Pass `now: null` to skip Stripe's age limit when
 * re-checking a request that was set aside earlier.
 */
export function verify(
  kind: SourceKind,
  secret: string | null,
  headers: Headers,
  body: Buffer,
  now: Date | null = new Date(),
): Verdict {
  if (!secret) {
    return kind === "generic" ? { ok: true } : bad("This source has no signing secret.");
  }
  if (kind === "stripe") {
    const header = headers["stripe-signature"];
    if (!header) return bad("The Stripe-Signature header is missing.");
    const parts = header.split(",").map((p) => p.split("=", 2));
    const timestamp = parts.find(([k]) => k === "t")?.[1];
    if (!timestamp) return bad("The Stripe-Signature header has no timestamp.");
    const expected = hmac(secret, Buffer.concat([Buffer.from(`${timestamp}.`), body]), "hex");
    if (!parts.some(([k, v]) => k === "v1" && same(v ?? "", expected))) {
      return bad("The signature does not match this source's signing secret.");
    }
    if (now && Math.abs(now.getTime() / 1000 - Number(timestamp)) > STRIPE_TOLERANCE_S) {
      return bad("The signature is more than 5 minutes old.");
    }
    return { ok: true };
  }

  const [name, expected] = {
    shopify: ["x-shopify-hmac-sha256", () => hmac(secret, body, "base64")],
    github: ["x-hub-signature-256", () => `sha256=${hmac(secret, body, "hex")}`],
    generic: ["x-signature-256", () => `sha256=${hmac(secret, body, "hex")}`],
  }[kind] as [string, () => string];

  const given = headers[name];
  if (!given) return bad(`The ${name} header is missing.`);
  return same(given, expected()) ? { ok: true } : bad("The signature does not match this source's signing secret.");
}
