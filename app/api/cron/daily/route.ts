import { db } from "@/lib/db";
import { tidy } from "@/lib/maintenance";
import { bearerMatches } from "@/lib/secret";
import { runWorker } from "@/lib/worker";

export const maxDuration = 120;

/**
 * Runs once a day from Vercel, independently of the database scheduler: it
 * catches up if that has stopped, and keeps the database from looking idle.
 */
export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) return new Response(null, { status: 401 });
  const sql = db();
  const { sent } = await runWorker(sql, { alerts: true, budgetMs: 45_000 });
  return Response.json({ sent, ...(await tidy(sql)) });
}
