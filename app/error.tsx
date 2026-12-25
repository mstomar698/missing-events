"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="narrow">
      <h1>This page could not be loaded</h1>
      <p>The database may be slow or unreachable. Events that were accepted are safe.</p>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
