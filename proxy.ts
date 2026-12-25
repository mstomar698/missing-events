import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, sessionValid } from "./lib/session.ts";

export function proxy(request: NextRequest) {
  if (sessionValid(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

// Senders, the scheduler and the built-in apps have their own checks.
export const config = { matcher: ["/((?!in/|api/|demo/|login|_next/|favicon.ico|icon.svg).*)"] };
