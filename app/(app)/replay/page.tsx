import Link from "@/app/link";
import { db } from "@/lib/db";
import { countReplay } from "@/lib/replay";
import { sendAgain } from "./actions";
import { type Params, readTarget, safePath } from "./target";

export const metadata = { title: "Send again · Missing Events" };

export default async function ReplayPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const count = await countReplay(db(), readTarget(params));
  const back = safePath(String(params.back ?? ""));
  const hidden = Object.entries(params).flatMap(([name, value]) =>
    (Array.isArray(value) ? value : [value ?? ""]).map((v) => [name, v] as const),
  );

  return (
    <>
      <h1>{params.missed ? "Send earlier events" : "Send again"}</h1>
      {count === 0 ? (
        <p>There is nothing to send. Events that are being sent right now, or were set aside, are left out.</p>
      ) : (
        <>
          <p>
            This will make <strong>{count}</strong> {count === 1 ? "delivery" : "deliveries"}. Each carries its event ID,
            so an app that already handled it can skip it.
          </p>
          <form action={sendAgain}>
            {hidden.map(([name, value], i) => <input key={i} type="hidden" name={name} value={value} />)}
            <button type="submit" className="primary">Send {count} {count === 1 ? "delivery" : "deliveries"}</button>
          </form>
        </>
      )}
      <p><Link href={back}>Cancel</Link></p>
    </>
  );
}
