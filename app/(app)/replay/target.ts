import { STATUSES } from "@/lib/filters";
import type { Target } from "@/lib/replay";

export type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/** Turns a /replay address into what should be sent. */
export function readTarget(params: Params): Target {
  if (one(params.missed)) return { missedBy: one(params.missed)! };
  if (one(params.outage)) return { outageId: Number(one(params.outage)), unfinishedOnly: one(params.unfinished) === "1" };
  if (one(params.all) === "1") {
    return {
      filter: {
        status: STATUSES.find((s) => s === one(params.status)),
        appId: one(params.app),
        search: one(params.q),
      },
    };
  }
  return { eventIds: many(params.id), appId: one(params.app) };
}

/** Only addresses inside this site. */
export const safePath = (path: string | undefined) => (path && /^\/(?![/\\])/.test(path) ? path : "/events");
