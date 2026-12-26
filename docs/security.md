# Security

[← Architecture](../ARCHITECTURE.md) · Code: `proxy.ts`, `lib/net.ts`,
`lib/session.ts`, `lib/verify.ts`

## Who can call what

| Address | Checked by |
|---|---|
| Screens and actions | one demo password; a signed, HttpOnly cookie for 7 days |
| `/in/:source` | a random id in the URL, and the sender's signature |
| `/api/tick` | a bearer secret held in Supabase Vault and in Vercel |
| `/api/cron/daily` | a bearer secret set in Vercel |
| `/demo/receivers/:id` | open to anyone; checks the signature, as a real app would |

A wrong password is answered slowly. That is the only limit on guessing.

## Where the relay will send

An app's address is typed by a user, so it could point at something private.
A private, loopback or link-local IP, or `localhost`, is refused when saved. A
name that resolves to one is refused at the moment of sending. Redirects are not
followed. The alert webhook has the same checks.

## What is stored, and how

- Signing secrets (sources and apps) and the alert webhook address are stored **as
  plain text** in the database, and the signing secrets are shown to the signed-in
  user.
- The database connection is encrypted, but the pooler's certificate is **not
  verified**.
- Payloads hold customer data. This project uses made-up data only.

## Not there

No accounts or roles (the brief allows skipping them), no rate limit on
receiving, and no audit of who did what. Anyone with the demo password can delete
all events from the Try it page.
