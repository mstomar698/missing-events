type State = {
  /** Open problems. */
  alerts: number;
  /** Whether any app is marked down. */
  down: boolean;
  /** Deliveries that failed and will be tried again, for apps that are up. */
  retrying: number;
  waiting: number;
  /** Of those waiting, the ones for apps that are down or paused. */
  held: number;
  nowhere: number;
  /** No event has ever been received. */
  empty: boolean;
};

const of = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The one sentence at the top of the overview: the most urgent thing that is true. */
export function headline({ alerts, down, retrying, waiting, held, nowhere, empty }: State): string {
  if (alerts) return of(alerts, "thing needs you", "things need you");
  if (retrying) return of(retrying, "delivery failed and is being retried", "deliveries failed and are being retried");
  if (down) return "Recovering on its own";
  if (waiting > held) return of(waiting - held, "delivery is on the way", "deliveries are on the way");
  if (held) return of(held, "delivery is held for a paused app", "deliveries are held for a paused app");
  if (nowhere) return of(nowhere, "event has not gone to any app", "events have not gone to any app");
  return empty ? "Nothing has arrived yet" : "Everything received is accounted for";
}
