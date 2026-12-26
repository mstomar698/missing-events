import type { Sql } from "./db.ts";
import type { Query } from "./sql.ts";

export const STATUSES = ["waiting", "failed", "delivered", "held", "nowhere"] as const;
export type Status = (typeof STATUSES)[number];
export type EventFilter = { status?: Status; appId?: string; sourceId?: string; search?: string };

/** SQL conditions for a list filter; `e` is relay.events. */
export function where(sql: Sql, filter: EventFilter): Query {
  const app = filter.appId ? sql`and d.app_id = ${filter.appId}` : sql``;
  const has = (condition: Query) =>
    sql`and exists (select 1 from relay.deliveries d where d.event_id = e.id ${app} and ${condition})`;
  const like = `%${(filter.search ?? "").replace(/[\\%_]/g, "\\$&")}%`;

  return sql`
    ${
      filter.status === "held" ? sql`and e.status = 'held'`
      : filter.status === "nowhere"
        ? sql`and e.status = 'accepted' and not exists (select 1 from relay.deliveries d where d.event_id = e.id)`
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
