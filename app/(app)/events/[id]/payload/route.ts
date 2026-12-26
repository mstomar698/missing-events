import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { pretty } from "@/lib/payload";

/** The whole payload, on its own so the event page does not carry it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const [event] = await db()<{ body: Buffer; trimmed: boolean }[]>`
    select body, body_trimmed_at is not null as trimmed from relay.events where id = ${(await params).id}`;
  if (!event || event.trimmed) return new Response("There is no payload for this event.", { status: 404 });
  // A sender wrote this, so it is only ever shown as text, never run by the browser.
  return new Response(pretty(event.body), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
    },
  });
}
