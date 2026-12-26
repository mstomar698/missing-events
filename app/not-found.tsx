import Link from "@/app/link";

export default function NotFound() {
  return (
    <main className="narrow">
      <h1>Nothing here</h1>
      <p>This address does not match a page or a record.</p>
      <Link href="/">Back to the overview</Link>
    </main>
  );
}
