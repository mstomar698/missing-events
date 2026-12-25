import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, sessionValid } from "./session.ts";

/** Every page and action that shows or changes data calls this. */
export async function requireSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sessionValid(token, process.env.SESSION_SECRET)) redirect("/login");
}
