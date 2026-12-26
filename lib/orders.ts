/** How many orders are shown before the rest are folded away. */
const SHOWN = 3;

/** Splits a customer's orders into those shown and those folded, any searched for coming first. */
export function splitOrders<T extends { reference: string }>(orders: T[], needle: string): { first: T[]; rest: T[] } {
  const hit = (o: T) => Boolean(needle) && o.reference.toLowerCase().includes(needle);
  const sorted = [...orders.filter(hit), ...orders.filter((o) => !hit(o))];
  // Folding away a single order would save nothing.
  const cut = sorted.length > SHOWN + 1 ? Math.max(SHOWN, orders.filter(hit).length) : sorted.length;
  return { first: sorted.slice(0, cut), rest: sorted.slice(cut) };
}
