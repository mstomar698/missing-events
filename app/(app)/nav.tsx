"use client";

import Link from "@/app/link";
import { usePathname } from "next/navigation";

const PAGES = [
  ["/", "Overview"],
  ["/events", "Events"],
  ["/outages", "Outages"],
  ["/apps", "Apps"],
  ["/sources", "Sources"],
  ["/settings", "Alerts"],
  ["/try", "Try it"],
];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main">
      {PAGES.map(([href, label]) => {
        const here = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={here ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
