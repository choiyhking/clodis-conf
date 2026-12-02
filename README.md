# CLODIS Conf

Conference deadlines and paper planning for the CLODIS lab (Cloud & Distributed Systems Lab, KNU).

**Site:** https://choiyhking.github.io/clodis-conf/

## What you see

- **Without signing in** — the Deadlines table, read-only: rank, abstract / submission / notification dates, days left, location, and how far each date can be trusted.
- **Lab members** — also who is targeting what, plus Timeline, Research, Inbox and Lab. They sign in with Google. The admin types each member's Google address in the Lab tab, and emptying it cuts that one member off. The admin signs in at `#admin` (or from the bottom of the Lab page).

## Date status

- **Verified** — a person checked the conference site.
- **Auto** — collected automatically every morning, waiting to be confirmed.
- **Estimated** — not announced yet; last year's dates moved one year forward.

Verified wins over Auto, Auto over Estimated.

## Setup

- **Supabase** — run `supabase/schema.sql`, turn off "Allow new users to sign up", run `supabase/public-view-and-accounts.sql`, and create the admin account under Authentication → Users. Then put the admin email into `supabase/access.sql`, run it, and turn "Allow new users to sign up" back on. For Google sign-in, make an OAuth client (Web application) in Google Cloud with the redirect URI `https://<project>.supabase.co/auth/v1/callback`, paste its client ID and secret into Authentication → Sign In / Providers → Google, and add the site address under Authentication → URL Configuration.
- **GitHub Pages** — Settings → Pages → Source: GitHub Actions, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository variables.
- **Daily collection** — GitHub Actions runs `scripts/update.mjs` every morning and commits `public/data/auto.json`.
- **Research agent** — a scheduled Claude task reads the official sites of the conferences the script could not read and writes `public/data/research.json`. Its instructions are in `docs/research-agent.md`.
