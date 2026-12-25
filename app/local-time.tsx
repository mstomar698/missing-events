"use client";

import { useEffect, useState } from "react";

/** The reader's own time zone, which the server cannot know. */
export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState(`${iso.slice(11, 19)} UTC`);
  useEffect(() => {
    const at = new Date(iso);
    const today = at.toDateString() === new Date().toDateString();
    setText(
      at.toLocaleString(undefined, {
        ...(today ? {} : { day: "numeric", month: "short" }),
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    );
  }, [iso]);
  return <time dateTime={iso} title={iso}>{text}</time>;
}
