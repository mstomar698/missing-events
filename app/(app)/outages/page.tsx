import { db } from "@/lib/db";
import { listOutages } from "@/lib/queries";
import { Refresh } from "../../refresh";
import { OutageTable } from "../../ui";

export const metadata = { title: "Outages · Missing Events" };

export default async function Outages() {
  const outages = await listOutages(db());
  return (
    <>
      <Refresh />
      <h1>Outages</h1>
      <p className="muted">Each time an app stopped accepting events: who was affected and whether it all got through.</p>
      {outages.length === 0 ? <p>No app has been down.</p> : <OutageTable outages={outages} />}
    </>
  );
}
