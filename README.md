# Friendsmas 2026

Registration site for Friendsmas 2026 (Phase 1). Next.js (App Router, TypeScript) on Vercel, Supabase for Postgres, Storage and organizer login.

- `/` invitation: date (or "Date TBD"), time and location once published, Register button while registration is open.
- `/register` the multi-step form: name, which days you're free (evenings, after 7:00 PM) plus optional schedule notes, Secret Santa yes/no, wishlist (at least 3 items, up to 50, $20 budget, each with an optional photo; all photos together are capped at about 1.4 MB so the upload fits Vercel's 4.5 MB limit), "Draw a self-portrait", the last step: favorite food, potluck / eat out beforehand / none (both required), then optional concerns. The unfinished draft lives in `localStorage`; nothing is saved on the server until Submit succeeds.
- After submitting, the page shows who's coming so far (names only) and an **Edit response** button. Both work only from the browser that registered: it keeps the participant id and a random key (the submission's idempotency key) in `localStorage`, and the server checks that key before showing names (`POST /api/attendees`) or saving changes (`PUT /api/register/[id]`). Edits are refused once registration is closed.
- `/admin` the organizer dashboard: participants (edit, delete, open/close registration, drawings on demand), heatmap of days, event details.

Out of scope for now (Phase 2): the Secret Santa draw, reveals, notifications, participant accounts.

## How it fits together

| Piece | Where |
| --- | --- |
| Day range and holiday logic (shared by browser and server) | `lib/days.ts` |
| Validation (server is the authority; the browser reuses it for early feedback) | `lib/validation.ts` |
| Drawing vector format and PNG export | `lib/drawing.ts` |
| Draft in `localStorage` | `lib/draft.ts` |
| Supabase data access (service role, server only) | `lib/server/supabaseStore.ts` |
| Organizer check (Supabase session + `ORGANIZER_EMAILS`) | `lib/server/auth.ts` |
| Public API: settings, registration | `app/api/settings`, `app/api/register` |
| Organizer API | `app/api/admin/*` |
| Schema, RLS, functions, bucket | `supabase/migrations/20261215000000_friendsmas_init.sql` |
| Wishlist photos + food question | `supabase/migrations/20261216000000_photos_and_food.sql` |

Security model:

- Participants have no accounts. Every read and write goes through Next.js server routes that use the **service-role key**, which only exists on the server.
- RLS is on for every table with **no policies**, and table privileges are revoked from `anon` and `authenticated`. The browser's anon key can't read or write any data.
- The `portraits` bucket is private (PNG only, 2 MB). A restrictive storage policy keeps clients out even if someone adds a broad policy later. The organizer sees a drawing through a 60-second signed URL, only when clicking "Show drawing".
- Organizer endpoints verify the Supabase access token on the server and check the email against `ORGANIZER_EMAILS`. If that variable is empty, nobody gets in.
- The server re-validates everything: name and text lengths, days within Dec 18 to Jan 3 (Dec 25, Dec 31 and Jan 1 are always refused), at least 3 wishlist items for Secret Santa, http(s)-only wishlist links, price format, PNG signature, dimensions and size, and for wishlist photos the JPEG signature, dimensions (up to 2048px) and size (up to 400 KB). The browser shrinks photos to 800px before sending; they're stored in the private `wishlist-photos` bucket as `<participant id>/<random id>.jpg`, and the row stores only that path.
- Duplicate submissions: each draft has an idempotency key. A retried or double-clicked submit returns the existing registration instead of creating a second one. Two people with the same name are still two people.
- Availability totals are never stored. The heatmap counts the stored day rows.
- The time is fixed: every day means the evening, after 7:00 PM. To change the range or holidays, edit `lib/days.ts` and the matching check in the migration.

All times are Pacific (America/Los_Angeles) wall-clock times, stored as `date` + `time`.

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard, click **New project**, pick a name (e.g. `friendsmas-2026`), a database password (save it somewhere) and a region near you (e.g. West US).
2. Wait for it to finish provisioning.
3. In **Project Settings → API** (or **API Keys**) copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **anon / public key** (or the "publishable" key) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **service_role key** (or a "secret" key) → `SUPABASE_SERVICE_ROLE_KEY`. Keep this one secret.

## 2. Run the migrations

There are five files; run them in order:

1. `supabase/migrations/20261215000000_friendsmas_init.sql`
2. `supabase/migrations/20261216000000_photos_and_food.sql`
3. `supabase/migrations/20261217000000_more_gifts.sql`
4. `supabase/migrations/20261218000000_favorite_food.sql`
5. `supabase/migrations/20261219000000_rate_limits.sql`
6. `supabase/migrations/20261220000000_no_new_years_eve.sql`

Pick one way:

**SQL editor (easiest).** In the dashboard open **SQL Editor → New query**, paste the whole of the first file and click **Run**, then do the same with each of the others, in order. All are safe to run again.

**Supabase CLI.**

```bash
npx supabase login
```

```bash
npx supabase link --project-ref YOUR-PROJECT-REF
```

```bash
npx supabase db push
```

Check it worked: **Table Editor** should show `participants`, `availability`, `wishlist_items` and `event_settings` (with one row), each marked RLS enabled. **Storage** should show two private buckets, `portraits` and `wishlist-photos`.

## 3. Create the organizer account

1. **Authentication → Users → Add user → Create new user.**
2. Enter the organizer's email and a password, and tick **Auto Confirm User**.
3. Put that same email in `ORGANIZER_EMAILS` (comma-separate several).
4. Optional but sensible: **Authentication → Sign In / Providers**, turn off **Allow new users to sign up**, so nobody else can create an account. (Even if they did, they'd fail the `ORGANIZER_EMAILS` check.)

## 4. Environment variables

Copy `.env.example` to `.env.local` and fill it in:

```bash
cp .env.example .env.local
```

| Variable | Used by | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | server + organizer login | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | organizer login form only | Public by design; RLS blocks it from all data |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Never prefix with `NEXT_PUBLIC_`, never commit |
| `ORGANIZER_EMAILS` | server only | Comma-separated allowlist for `/admin` |

## 5. Run locally

Needs Node 20 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. Organizer dashboard: http://localhost:3000/admin.

Other commands:

```bash
npm test
```

```bash
npm run build
```

### Trying it without Supabase

`npm run dev:mock` runs the whole app against a local JSON file in `.mock-data/` instead of Supabase (drawings are saved there as PNG files). Organizer login is `organizer@example.test` with no password. Mock mode only works under `next dev`; production builds ignore it.

```bash
npm run dev:mock
```

Delete `.mock-data/` to start over.

## 6. Deploy to Vercel

1. Put the project in a Git repo and push it to GitHub (or use `npx vercel` from this folder).
2. In Vercel: **Add New → Project**, import the repo. Framework preset: Next.js. No build settings to change.
3. Under **Settings → Environment Variables** add the four variables above for **Production** (and Preview if you use it). Do **not** set `MOCK_BACKEND`.
4. Deploy. After changing env vars, redeploy so they take effect.
5. Open `https://your-app.vercel.app/admin`, sign in with the organizer account, and check the dashboard loads.

## Security settings to set by hand

These live in the Supabase and Vercel dashboards, so the code can't set them:

1. **Turn off public sign-ups.** Supabase → Authentication → Sign In / Providers → turn off **Allow new users to sign up**. Only the organizer account (created by hand in step 3) is needed. Organizer access also requires the email to be on `ORGANIZER_EMAILS` *and* confirmed, so a stray sign-up can't get in either way.
2. **Organizer password.** Use a long, unique password. Supabase Auth rate-limits password sign-in attempts (Authentication → Rate Limits).
3. **Keep the secret key out of previews.** In Vercel → Settings → Environment Variables, set `SUPABASE_SERVICE_ROLE_KEY` for **Production** only. Preview deployments also refuse to touch the database unless `ALLOW_PREVIEW_BACKEND=1` is set, and Vercel's Deployment Protection (on by default for previews) keeps them private.
4. **Never prefix the secret key with `NEXT_PUBLIC_`.** Only the URL and the publishable (anon) key are public, and that key can't read or write anything (row level security, no policies, all grants revoked).

What the code enforces: organizer endpoints verify the Supabase session on the server and the allowlist; registration input is validated strictly (unknown fields refused, dates/lengths/links/prices/images checked); drawings and photos are rebuilt server-side to strip metadata and rejected if malformed; rate limits are counted in the database (`rate_limits`, IPs stored only as keyed hashes); cross-site POST/PATCH/DELETE requests are refused; pages send a per-request nonce Content-Security-Policy plus HSTS, nosniff, frame and permissions headers; API responses are `no-store`.

## Using the dashboard

- **Participants**: everyone registered, food counts at the top, Secret Santa status, wishlists (with photo thumbnails; click one for the full photo), food choice, schedule notes, concerns, and what's missing (no days picked, fewer than 3 wishlist items, no drawing). Edit fixes typos and wishlists; Delete removes the registration and its drawing. The open/close switch is at the top. When closed, the invitation shows the event info with no Register button and the server refuses new registrations.
- **Heatmap**: a calendar of the days. Darker green = more people free, numbers are counts, gold outlines are the best days. Click a day to see who's free and who isn't. Untick people to leave them out.
- **Event details**: date, time, location and instructions. Tick "Show on the invitation" to publish.

## Limits

- Wishlist: 3 to 5 items (Secret Santa only), $0–$10,000, links must be http or https.
- Drawing: exported as an 800×800 PNG, max 2 MB.
- Vercel limits request bodies to about 4.5 MB, well above what a drawing needs.
