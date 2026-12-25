"use server";

import { after } from "next/server";
import { act } from "@/app/act";
import { db } from "@/lib/db";
import { releaseHeld } from "@/lib/ingest";
import { addSource, discardHeld, setSourceSecret } from "@/lib/manage";
import { runWorker } from "@/lib/worker";

export async function createSource(form: FormData) {
  await act("/sources", async () => {
    const quiet = String(form.get("quiet") ?? "").trim();
    await addSource(
      db(),
      {
        name: String(form.get("name") ?? ""),
        kind: String(form.get("kind") ?? ""),
        secret: String(form.get("secret") ?? ""),
        idHeader: String(form.get("idHeader") ?? ""),
        quietHours: quiet ? Number(quiet) : null,
      },
      form.getAll("app").map(String),
    );
    return "Source added. Paste its address into the service that sends the events.";
  });
}

export async function saveSecret(form: FormData) {
  await act("/sources", () => setSourceSecret(db(), String(form.get("id")), String(form.get("secret") ?? "")));
}

export async function release(form: FormData) {
  await act("/sources", async () => {
    const sql = db();
    const { released, stillHeld } = await releaseHeld(sql, String(form.get("id")));
    after(() => runWorker(sql));
    return `${released} passed the check and will be delivered. ${stillHeld} still fail it.`;
  });
}

export async function discard(form: FormData) {
  await act("/sources", async () => {
    await discardHeld(db(), String(form.get("id")));
    return "Set-aside requests removed.";
  });
}
