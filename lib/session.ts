import { hmac } from "./verify.ts";
import { matches } from "./secret.ts";

export const SESSION_COOKIE = "relay_session";
export const SESSION_SECONDS = 7 * 24 * 3600;

/** A signed expiry time. There is one demo account, so nothing else is needed. */
export function issueSession(secret: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${expires}.${hmac(secret, String(expires), "hex")}`;
}

export function sessionValid(token: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!token || !secret) return false;
  const [expires, signature] = token.split(".");
  if (!expires || Number(expires) * 1000 < now) return false;
  return matches(signature, hmac(secret, expires, "hex"));
}
