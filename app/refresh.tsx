"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-reads the page while it is being looked at. */
export function Refresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      // Not while someone is ticking boxes or typing: that would disturb them.
      if (!document.hidden && !document.querySelector("input:checked, input:focus, textarea:focus")) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
