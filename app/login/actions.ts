"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { matches } from "@/lib/secret";
import { issueSession, SESSION_COOKIE, SESSION_SECONDS } from "@/lib/session";

export async function signIn(_: string | null, form: FormData): Promise<string | null> {
  const { DEMO_PASSWORD, SESSION_SECRET } = process.env;
  if (!DEMO_PASSWORD || !SESSION_SECRET) return "Sign-in is not set up on this server.";
  if (!matches(String(form.get("password") ?? ""), DEMO_PASSWORD)) {
    // Slows down guessing.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return "That password is not right.";
  }
  (await cookies()).set(SESSION_COOKIE, issueSession(SESSION_SECRET), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_SECONDS,
    path: "/",
  });
  redirect("/");
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
