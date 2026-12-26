"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

/** Shown while the page a click asked for has not started to arrive. */
function Pending() {
  return useLinkStatus().pending ? <span role="status" className="pending">Loading…</span> : null;
}

/**
 * A link that does not fetch its page ahead of the click. Pages here re-read
 * themselves every few seconds, and each re-read would fetch every link again.
 */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={false} {...props}>
      {children}
      <Pending />
    </NextLink>
  );
}
