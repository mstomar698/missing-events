import { after } from "next/server";
import { db } from "@/lib/db";
import { ingest, MAX_BODY_BYTES } from "@/lib/ingest";
import { runWorker } from "@/lib/worker";

export const maxDuration = 120;

const tooLarge = () => Response.json({ error: "The payload is larger than 4 MB." }, { status: 413 });

export async function POST(request: Request, { params }: { params: Promise<{ sourceId: string }> }) {
  const { sourceId } = await params;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLarge();

  const body = Buffer.from(await request.arrayBuffer());
  // Any error here becomes a 500, so the sender knows to try again.
  const result = await ingest(db(), sourceId, Object.fromEntries(request.headers), body);

  switch (result.outcome) {
    case "accepted":
    case "repeat":
      // Send straight away. The scheduler picks it up if this is cut short.
      after(() => runWorker(db()));
      return Response.json({ id: result.eventId, repeat: result.outcome === "repeat" });
    case "held":
      return Response.json({ id: result.eventId, error: result.reason }, { status: 401 });
    case "too_large":
      return tooLarge();
    case "unknown_source":
      return Response.json({ error: "No source has this address." }, { status: 404 });
  }
}
