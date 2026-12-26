import { db } from "@/lib/db";
import { receive } from "@/lib/receiver";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Buffer.from(await request.arrayBuffer());
  const status = await receive(db(), id, Object.fromEntries(request.headers), body);
  const message = { 200: "Received.", 401: "Bad signature.", 404: "No such receiver.", 422: "Simulated refusal.", 500: "Simulated failure." };
  return Response.json({ message: message[status as keyof typeof message] }, { status });
}
