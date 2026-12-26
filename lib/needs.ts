type Alert = { kind: string; targetId: string };
type Outage = { appId: string; endedAt: Date | null };

export type Need<A, O> = { alert?: A; outage?: O; urgent: boolean };

/**
 * What the overview shows first: each outage once, with its "app down" alert folded
 * in, then the other alerts, then outages still within the time given to recover.
 */
export function needs<A extends Alert, O extends Outage>(alerts: A[], outages: O[]): Need<A, O>[] {
  const down = outages
    .filter((o) => !o.endedAt)
    .map((outage) => {
      const alert = alerts.find((a) => a.kind === "app_down" && a.targetId === outage.appId);
      return { alert, outage, urgent: Boolean(alert) };
    });
  const folded = new Set(down.map((d) => d.alert));
  return [
    ...down.filter((d) => d.urgent),
    ...alerts.filter((a) => !folded.has(a)).map((alert) => ({ alert, urgent: true })),
    ...down.filter((d) => !d.urgent),
  ];
}
