import type postgres from "postgres";
import type { Sql } from "./db.ts";

export const STATUSES = ["waiting", "failed", "delivered", "held"] as const;
export type Status = (typeof STATUSES)[number];
export type EventFilter = { status?: Status; appId?: string; sourceId?: string; search?: string };

/** SQL conditions for a list filter; `e` is relay.events. */
export function where(sql: Sql, filter: EventFilter): postgres.Fragment {
  const app = filter.appId ? sql`and d.app_id = ${filter.appId}` : sql``;
  const has = (condition: postgres.Fragment) =>
    sql`and exists (select 1 from relay.deliveries d where d.event_id = e.id ${app} and ${condition})`;
  const like = `%${(filter.search ?? "").replace(/[\\%_]/g, "\\$&")}%`;

  return sql`
    ${
      filter.status === "held" ? sql`and e.status = 'held'`
      : filter.status === "waiting" ? has(sql`d.status in ('pending', 'sending')`)
      : filter.status === "failed" ? has(sql`d.status = 'failed'`)
      : filter.status === "delivered" ? has(sql`d.status = 'delivered'`)
      : filter.appId ? has(sql`true`)
      : sql``
    }
    ${filter.sourceId ? sql`and e.source_id = ${filter.sourceId}` : sql``}
    ${
      filter.search
        ? sql`and (e.id ilike ${like} or e.customer ilike ${like} or e.reference ilike ${like}
                   or e.type ilike ${like} or e.provider_event_id ilike ${like})`
        : sql``
    }`;
}
