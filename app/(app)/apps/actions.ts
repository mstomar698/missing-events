"use server";

import { after } from "next/server";
import { act } from "@/app/act";
import { db } from "@/lib/db";
import { addApp, pauseApp, resumeApp, updateApp } from "@/lib/manage";
import { runWorker } from "@/lib/worker";

const fields = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
  url: String(form.get("url") ?? ""),
  timeoutS: Number(form.get("timeout")),
  maxConcurrency: Number(form.get("concurrency")),
});
const sources = (form: FormData) => form.getAll("source").map(String);

export async function createApp(form: FormData) {
  await act("/apps", async () => {
    await addApp(db(), fields(form), sources(form));
    return "App added. Give its signing secret to whoever maintains it.";
  });
}

export async function saveApp(form: FormData) {
  await act("/apps", async () => {
    const sql = db();
    await updateApp(sql, String(form.get("id")), fields(form), sources(form));
    after(() => runWorker(sql));
  });
}

export async function pause(form: FormData) {
  await act("/apps", async () => {
    await pauseApp(db(), String(form.get("id")));
    return "Paused. Events will be held until you resume it.";
  });
}

export async function resume(form: FormData) {
  await act("/apps", async () => {
    const sql = db();
    await resumeApp(sql, String(form.get("id")));
    after(() => runWorker(sql));
    return "Resumed. Held events are being sent.";
  });
}
