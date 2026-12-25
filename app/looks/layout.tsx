import Link from "next/link";
import { requireSession } from "@/lib/auth";

export const metadata = { title: "Design directions · Missing Events" };

export default async function LooksLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <>
      <nav className="looks-switch" aria-label="Design directions">
        <span>Two directions, same live data:</span>
        <Link href="/looks/ledger">A. Ledger</Link>
        <Link href="/looks/lanes">B. Lanes</Link>
        <Link href="/">Back to the app</Link>
      </nav>
      {children}
    </>
  );
}
