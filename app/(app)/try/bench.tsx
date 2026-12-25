"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Sample } from "@/lib/samples";
import { makeSamples, recorded } from "./actions";

type Source = { id: string; name: string };
type Run = {
  title: string;
  total: number;
  sent: number;
  accepted: string[];
  repeats: number;
  refused: Array<{ status: number; error: string }>;
  seconds: number | null;
  recorded: number | null;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function Bench({ sources }: { sources: Source[] }) {
  const router = useRouter();
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  async function send(title: string, build: () => Promise<Sample[]>, spacingMs = 0) {
    setBusy(true);
    setFailure("");
    try {
      const samples = await build();
      const state: Run = { title, total: samples.length, sent: 0, accepted: [], repeats: 0, refused: [], seconds: null, recorded: null };
      setRun({ ...state });
      const started = performance.now();
      await Promise.all(
        samples.map(async (s, i) => {
          await pause(i * spacingMs);
          try {
            const response = await fetch(s.path, { method: "POST", headers: s.headers, body: s.body });
            const answer = await response.json();
            if (response.ok && answer.repeat) state.repeats++;
            else if (response.ok) state.accepted.push(answer.id);
            else state.refused.push({ status: response.status, error: answer.error });
          } catch {
            state.refused.push({ status: 0, error: "No answer." });
          }
          state.sent++;
          setRun({ ...state });
        }),
      );
      state.seconds = (performance.now() - started) / 1000;
      state.recorded = await recorded(state.accepted);
      setRun({ ...state });
      router.refresh();
    } catch {
      setFailure("Could not send. Reload the page and try again.");
    } finally {
      setBusy(false);
    }
  }

  const one = () => makeSamples(sourceId, 1);

  return (
    <>
      <div className="actions">
        <label className="field">
          Send as
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <button disabled={busy} onClick={() => send("One event", one)}>Send one event</button>
        <button disabled={busy} onClick={() => send("100 events", () => makeSamples(sourceId, 100), 90)}>
          Send 100 in 10 seconds
        </button>
        <button
          disabled={busy}
          onClick={() => send("The same event twice", async () => { const [s] = await one(); return [s, s]; }, 600)}
        >
          Send one twice
        </button>
        <button
          disabled={busy}
          onClick={() =>
            send("A tampered event", async () => {
              const [s] = await one();
              return [{ ...s, body: s.body.replace("{", '{"tampered":true,') }];
            })
          }
        >
          Send one tampered with
        </button>
      </div>
      {failure && <p role="alert" className="error">{failure}</p>}
      {run && (
        <div role="status" className="notice">
          <p>
            <strong>{run.title}:</strong> {run.sent} of {run.total} sent
            {run.seconds !== null && ` in ${run.seconds.toFixed(1)} s`}. {run.accepted.length} accepted
            {run.repeats > 0 && `, ${run.repeats} recognised as a repeat`}
            {run.refused.length > 0 && `, ${run.refused.length} refused`}.
          </p>
          {run.recorded !== null && run.accepted.length > 0 && (
            <p className={run.recorded === run.accepted.length ? "" : "error"}>
              {run.recorded} of {run.accepted.length} accepted events are in the database.{" "}
              <Link href="/events">See them</Link>.
            </p>
          )}
          {run.refused.length > 0 && <p>Refused with {run.refused[0].status}: {run.refused[0].error}</p>}
        </div>
      )}
    </>
  );
}
