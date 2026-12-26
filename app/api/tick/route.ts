import { after } from "next/server";
import { db } from "@/lib/db";
import { bearerMatches } from "@/lib/secret";
import { runWorker } from "@/lib/worker";

export const maxDuration = 120;

/** Called by the database scheduler when something is due. */
export async function POST(request: Request) {
  if (!bearerMatches(request, process.env.TICK_SECRET)) return new Response(null, { status: 401 });
  // Answer at once; the scheduler does not wait for the sends.
  after(() => runWorker(db(), { alerts: true }));
  return new Response(null, { status: 202 });
}
