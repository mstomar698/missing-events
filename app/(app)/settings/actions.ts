"use server";

import { fetch } from "undici";
import { act } from "@/app/act";
import { db } from "@/lib/db";
import { InputError } from "@/lib/manage";
import { outbound, urlProblem } from "@/lib/net";

export async function saveWebhook(form: FormData) {
  await act("/settings", async () => {
    const url = String(form.get("url") ?? "").trim();
    const problem = url ? urlProblem(url) : null;
    if (problem) throw new InputError(problem);
    await db()`update relay.settings set alert_webhook_url = ${url || null}`;
    return url ? "Saved. Send a test to check it arrives." : "Alerts will only show here.";
  });
}

export async function testWebhook() {
  await act("/settings", async () => {
    const [{ url }] = await db()<{ url: string | null }[]>`select alert_webhook_url as url from relay.settings`;
    if (!url || urlProblem(url)) throw new InputError("Save a webhook address first.");
    const text = "Test alert from Missing Events. Alerts will arrive like this.";
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, content: text }),
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        dispatcher: outbound,
      });
      if (!response.ok) throw new InputError(`The webhook answered ${response.status}.`);
    } catch (error) {
      if (error instanceof InputError) throw error;
      throw new InputError("The webhook could not be reached.");
    }
    return "Test sent.";
  });
}
