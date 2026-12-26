import { randomBytes } from "node:crypto";
import { hmac, type SourceKind } from "./verify.ts";

/** Made-up events shaped like the real ones, signed as each sender would sign them. */
export type SampleSource = { id: string; kind: SourceKind; secret: string | null };
export type Sample = { path: string; headers: Record<string, string>; body: string };

const FIRST = [
  "asha", "tom", "li", "marta", "diego", "noor", "sven", "priya", "joão", "hana",
  "ben", "zoë", "kofi", "elena", "ravi", "mei", "omar", "lucia", "jonas", "farah",
];
const LAST = [
  "verma", "okafor", "wei", "kowalska", "ramos", "haddad", "lindqvist", "nair", "almeida",
  "sato", "carter", "dupont", "mensah", "rossi", "iyer", "tanaka", "novak", "silva",
];
const CUSTOMERS = FIRST.flatMap((first) => LAST.map((last) => `${first}.${last}@example.com`));
// A few order again and again, as in any shop.
const REGULARS = CUSTOMERS.slice(0, 4);
const customer = () => pick(Math.random() < 0.12 ? REGULARS : CUSTOMERS);
const PRODUCTS = [
  ["Stoneware mug, speckled", 1800], ["Linen apron", 3400], ["Olive wood spoon", 900], ["Beeswax candle pair", 1600],
  ["Recycled glass carafe", 4200], ["Hand-dyed napkins (set of 4)", 2800], ["Ceramic pour-over", 3900],
] as const;

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const token = (n = 12) => randomBytes(n).toString("base64url").replace(/[-_]/g, "x");
const digits = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, "0");

function stripe() {
  const type = pick(["checkout.session.completed", "checkout.session.completed", "payment_intent.succeeded", "charge.refunded"]);
  const [, price] = pick(PRODUCTS);
  const email = customer();
  return {
    id: `evt_${token(18)}`,
    object: "event",
    type,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: `${type.startsWith("checkout") ? "cs" : type.startsWith("charge") ? "ch" : "pi"}_${token(18)}`,
        amount: price,
        currency: "usd",
        receipt_email: email,
        customer_details: { email },
        metadata: { order_id: `#${1000 + Number(digits(3))}` },
      },
    },
  };
}

function shopify() {
  // Now and then a very long order, and now and then one with no email.
  const lines = Math.random() < 0.1 ? 60 : 1 + Math.floor(Math.random() * 4);
  const items = Array.from({ length: lines }, () => {
    const [title, price] = pick(PRODUCTS);
    return { id: Number(digits(9)), title, quantity: 1, price: (price / 100).toFixed(2), sku: token(6).toUpperCase() };
  });
  const total = items.reduce((sum, i) => sum + Number(i.price), 0);
  const email = Math.random() < 0.08 ? null : customer();
  return {
    id: Number(digits(10)),
    name: `#${1000 + Number(digits(3))}`,
    email,
    currency: "USD",
    total_price: total.toFixed(2),
    financial_status: "paid",
    customer: email ? { id: Number(digits(8)), email } : null,
    line_items: items,
    note: lines > 10 ? "Wholesale order. Please pack in two boxes and add the gift slips. ".repeat(6) : null,
  };
}

function github() {
  const release = Math.random() < 0.3;
  const repository = { full_name: "riya-shop/storefront", private: true };
  return release
    ? { event: "release", payload: { action: "published", release: { tag_name: `v2.${digits(2)}.0` }, repository } }
    : {
        event: "push",
        payload: {
          ref: "refs/heads/main",
          after: randomBytes(20).toString("hex"),
          repository,
          commits: [{ message: pick(["fix: checkout rounding", "chore: bump dependencies", "feat: gift notes"]) }],
        },
      };
}

function courier() {
  return {
    type: pick(["shipment.picked_up", "shipment.delivered", "shipment.delayed"]),
    order_id: `#${1000 + Number(digits(3))}`,
    email: customer(),
    tracking: `RM${digits(9)}IN`,
  };
}

export function sample(source: SampleSource): Sample {
  const path = `/in/${source.id}`;
  const secret = source.secret ?? "";
  const headers: Record<string, string> = { "content-type": "application/json" };

  if (source.kind === "stripe") {
    const body = JSON.stringify(stripe());
    const t = Math.floor(Date.now() / 1000);
    headers["stripe-signature"] = `t=${t},v1=${hmac(secret, `${t}.${body}`, "hex")}`;
    return { path, headers, body };
  }
  if (source.kind === "shopify") {
    const body = JSON.stringify(shopify());
    headers["x-shopify-topic"] = pick(["orders/create", "orders/paid", "orders/updated"]);
    headers["x-shopify-webhook-id"] = crypto.randomUUID();
    headers["x-shopify-hmac-sha256"] = hmac(secret, body, "base64");
    return { path, headers, body };
  }
  if (source.kind === "github") {
    const { event, payload } = github();
    const body = JSON.stringify(payload);
    headers["x-github-event"] = event;
    headers["x-github-delivery"] = crypto.randomUUID();
    headers["x-hub-signature-256"] = `sha256=${hmac(secret, body, "hex")}`;
    return { path, headers, body };
  }
  const body = JSON.stringify(courier());
  headers["x-event-id"] = crypto.randomUUID();
  headers["x-signature-256"] = `sha256=${hmac(secret, body, "hex")}`;
  return { path, headers, body };
}
