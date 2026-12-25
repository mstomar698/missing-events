import { headers } from "next/headers";

/** The address this request came in on, for building links to hand out. */
export async function origin() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}
