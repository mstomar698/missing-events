import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { InputError } from "@/lib/manage";

/** Runs a form action, then returns to the page with what happened. */
export async function act(back: string, work: () => Promise<string | void>): Promise<never> {
  await requireSession();
  let query: string;
  try {
    query = `done=${encodeURIComponent((await work()) || "Saved.")}`;
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    query = `error=${encodeURIComponent(error.message)}`;
  }
  redirect(`${back}?${query}`);
}
