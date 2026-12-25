import { signOut } from "@/app/login/actions";
import { requireSession } from "@/lib/auth";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireSession();
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <div className="frame">
        <header className="side">
          <span className="brand">Missing Events</span>
          <Nav />
          <form action={signOut}>
            <button type="submit" className="quiet">Sign out</button>
          </form>
        </header>
        <main id="main">{children}</main>
      </div>
    </>
  );
}
