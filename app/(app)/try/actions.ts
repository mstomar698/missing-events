"use server";

import { revalidatePath } from "next/cache";
import { act } from "@/app/act";
import { requireSession } from "@/lib/auth";
import { clearEvents, countRecorded, setMode } from "@/lib/bench";
import { db } from "@/lib/db";
import { whatHappened } from "@/lib/happened";
import { ensureDemo } from "@/lib/demo";
import { origin } from "@/lib/origin";
import { type Sample, sample, type SampleSource } from "@/lib/samples";

/** Signed sample events for the browser to post, as a sender would. */
export async function makeSamples(sourceId: string, count: number): Promise<Sample[]> {
  await requireSession();
  const [source] = await db()<SampleSource[]>`select id, kind, secret from relay.sources where id = ${sourceId}`;
  if (!source) return [];
  return Array.from({ length: Math.min(Math.max(1, count), 100) }, () => sample(source));
}

export async function recorded(eventIds: string[]) {
  await requireSession();
  return countRecorded(db(), eventIds.slice(0, 100));
}

export async function happened(eventId: string) {
  await requireSession();
  return whatHappened(db(), eventId);
}

export async function changeMode(form: FormData) {
  await requireSession();
  await setMode(db(), String(form.get("id")), String(form.get("mode")));
  revalidatePath("/try");
}

export async function createDemo() {
  await act("/try", async () => {
    await ensureDemo(db(), await origin());
    return "Demo sources and apps are ready.";
  });
}

export async function clearAll() {
  await act("/try", async () => {
    await clearEvents(db());
    return "All events cleared.";
  });
}
