import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { requireSession } from "@/lib/auth";

const PAGES = [
  ["/", "Overview"],
  ["/events", "Events"],
  ["/outages", "Outages"],
  ["/apps", "Apps"],
  ["/sources", "Sources"],
  ["/settings", "Alerts"],
  ["/try", "Try it"],
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header>
        <strong>Missing Events</strong>
        <nav aria-label="Main">
          {PAGES.map(([href, label]) => (
            <Link key={href} href={href}>{label}</Link>
          ))}
        </nav>
        <form action={signOut}>
          <button type="submit" className="quiet">Sign out</button>
        </form>
      </header>
      <main id="main">{children}</main>
    </>
  );
}
