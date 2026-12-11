# Step Up with Plamy

Website for the dance & fitness studio: public pages, class bookings with waiting
lists, customer accounts and a full admin panel. Copy is in Bulgarian, prices in EUR.

**Stack:** Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript, Tailwind CSS v4,
Postgres (Supabase or any Postgres 15+), Supabase Storage for photos. No vendor lock-in:
`output: "standalone"` runs on any Node 20+ host or in Docker.

## What is where

| Area | URL | Notes |
|---|---|---|
| Public | `/`, `/grafik`, `/sabitiya`, `/tseni`, `/galeriya`, `/kontakti` | Schedule updates live, booking in one click |
| Account | `/registratsiya`, `/vhod`, `/profil/*` | Bookings, visit cards, personal data, security (2FA, devices) |
| Admin | `/admin/*` | Needs role `admin` **and** 2FA switched on |
| Jobs | `POST /api/cron/frequent`, `POST /api/cron/daily` | `Authorization: Bearer $CRON_SECRET` |
| Health | `GET /api/health` | 200 when the app and the database answer |

Bookings: no online payment. Customers request a visit card online and pay at the
studio; the admin activates it. Capacity, overlaps (room, instructor, customer) and the
waiting list order are enforced **by the database**, so two people can never take the
last place at the same time.

## Run locally

```bash
npm ci
cp .env.example .env.local        # fill DATABASE_URL, TOTP_ENCRYPTION_KEY, CRON_SECRET; add TURNSTILE_FAKE=1
npm run db:migrate
npm run db:seed                   # demo classes, rooms, plans (placeholders)
npm run create-admin -- --email you@example.com --name "Your Name"
npm run dev                       # http://localhost:3000
```

The admin signs in, opens **Профил → Сигурност**, switches on 2FA, then `/admin` opens.

## Tests

```bash
npm run lint && npm run typecheck
npm run test:unit                                   # pure functions: policy, CSP, bot list, validation
TEST_DATABASE_URL=postgres://…/stepup_test npm run test:db   # auth, bookings, audit log against real Postgres
npm run build && npm run test:e2e                   # Playwright, desktop 1440 px + mobile 390 px, axe
```

`test:db` drops and recreates the `app` schema, so its URL must contain `test`.
CI (`.github/workflows/ci.yml`) runs all of it on every pull request.

## Deploy (any host)

1. Create a Postgres database (Supabase: Project Settings → Database → connection string).
2. Set the environment variables from `.env.example`. In production the app **refuses
   to start** if Turnstile keys, `TOTP_ENCRYPTION_KEY` or `CRON_SECRET` are missing.
3. `npm ci && npm run db:migrate && npm run build`, then `node .next/standalone/server.js`
   (copy `.next/static` and `public` next to it) or `npm start`.
4. Schedule two calls (host cron, GitHub Actions, cron-job.org…):
   - every 5 minutes: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" $SITE_URL/api/cron/frequent` (emails, reminders)
   - daily: `…/api/cron/daily` (expire cards, clean sessions, purge audit log after `AUDIT_RETENTION_DAYS`)
5. Photos: create a **public** bucket `media` in Supabase Storage and set `SUPABASE_URL`
   + `SUPABASE_SERVICE_ROLE_KEY` (server only). Without them, uploads go to `public/uploads`.

**Back up `TOTP_ENCRYPTION_KEY`.** Losing it switches off everyone's 2FA.

## Security in short

- Own sign-in on Postgres: scrypt hashes, NIST password rules + breached-password check,
  Turnstile on public forms (adaptive on login), rate limits, TOTP 2FA with recovery codes.
- Server-side sessions: 30 min idle, 8 h maximum, warning 2 min before, sign-out in all tabs.
- Append-only audit log with a hash chain; admins can filter, export CSV and verify it.
- CSP with a per-request nonce, HSTS on https, AI crawlers/assistants get 403 (configurable).
- All tables live in the private `app` schema with RLS on and no policies, so the
  Supabase REST API can't reach them.
