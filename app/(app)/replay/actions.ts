"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { replay } from "@/lib/replay";
import { runWorker } from "@/lib/worker";
import { type Params, readTarget, safePath } from "./target";

export async function sendAgain(form: FormData) {
  await requireSession();
  const params: Params = {};
  for (const key of new Set(form.keys())) params[key] = form.getAll(key).map(String);
  const sql = db();
  const sent = await replay(sql, readTarget(params));
  after(() => runWorker(sql));

  const back = safePath(String(form.get("back") ?? ""));
  redirect(`${back}${back.includes("?") ? "&" : "?"}sent=${sent}`);
}
