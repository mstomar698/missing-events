import { timingSafeEqual } from "node:crypto";

export function matches(given: string | null | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const bearerMatches = (request: Request, expected: string | undefined) =>
  matches(request.headers.get("authorization"), expected ? `Bearer ${expected}` : undefined);
