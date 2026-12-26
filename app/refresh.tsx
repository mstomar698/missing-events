"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isEditing } from "@/lib/editing";

/** A tab nobody has touched for this long is re-read less often, to save the free plan's allowance. */
const IDLE_AFTER_MS = 5 * 60_000;
const IDLE_EVERY_MS = 30_000;

/** Re-reads the page while it is being looked at. */
export function Refresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let touched = Date.now();
    let read = Date.now();
    const touch = () => (touched = Date.now());
    const signs = ["pointermove", "pointerdown", "keydown", "scroll", "visibilitychange"];
    for (const sign of signs) window.addEventListener(sign, touch, { passive: true });

    const timer = setInterval(() => {
      // Not while someone is selecting rows or editing a form: that would disturb them.
      const fields = document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        "form input, form select, form textarea",
      );
      if (document.hidden || isEditing(fields, document.activeElement)) return;
      if (Date.now() - touched > IDLE_AFTER_MS && Date.now() - read < IDLE_EVERY_MS) return;
      read = Date.now();
      router.refresh();
    }, seconds * 1000);

    return () => {
      clearInterval(timer);
      for (const sign of signs) window.removeEventListener(sign, touch);
    };
  }, [router, seconds]);
  return null;
}
