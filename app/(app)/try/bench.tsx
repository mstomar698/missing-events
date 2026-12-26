"use client";

import Link from "@/app/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Sample } from "@/lib/samples";
import { Badge } from "../../ui";
import { happened, makeSamples, recorded } from "./actions";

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
  /** When one event was sent: which it became, and what has happened to it. */
  eventId?: string;
  at?: Awaited<ReturnType<typeof happened>>;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function Bench({ sources }: { sources: Source[] }) {
  const router = useRouter();
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const latest = useRef(0);

  /** Looks again until every app has answered or is holding the event. */
  async function follow(run: number, state: Run, eventId: string) {
    for (let look = 0; look < 30 && latest.current === run; look++) {
      const at = await happened(eventId);
      if (latest.current !== run) return;
      setRun({ ...state, at });
      if (at.apps.every((a) => a.settled)) break;
      await pause(1000);
    }
    router.refresh();
  }

  async function send(title: string, build: () => Promise<Sample[]>, spacingMs = 0) {
    setBusy(true);
    setFailure("");
    const number = ++latest.current;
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
            if (samples.length <= 2 && answer.id) state.eventId = answer.id;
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
      // Not awaited: a slow app should not keep the buttons greyed out.
      if (state.eventId) follow(number, state, state.eventId).catch(() => setFailure("Could not check what happened."));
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
          {run.eventId && run.at && (
            <>
              {run.at.apps.length === 0 ? (
                <p>{run.at.held ? "It was set aside and not sent to any app." : "No app receives from this source."}</p>
              ) : (
                <ul className="happened">
                  {run.at.apps.map((a) => (
                    <li key={a.app}>
                      <strong>{a.app}</strong> <Badge tone={a.tone}>{a.word}</Badge> {a.detail}
                    </li>
                  ))}
                </ul>
              )}
              <p><Link href={`/events/${run.eventId}`}>Open this event</Link></p>
            </>
          )}
        </div>
      )}
    </>
  );
}
