# CLODIS Conf

Conference deadlines and paper planning for the CLODIS lab (Cloud & Distributed Systems Lab, KNU).

**Site:** https://choiyhking.github.io/clodis-conf/

## What you see

- **Without signing in** — the Deadlines table, read-only: rank, abstract / submission / notification dates, days left, location, and how far each date can be trusted.
- **Lab members** — also who is targeting what, plus Timeline, Research, Inbox and Lab. Each member opens a personal invite link once per browser; there is no sign-in. The admin copies a member's link, or cuts one member off, in the Lab tab (a shared link for everybody is there too and can be turned off), and signs in at `#admin` (or from the bottom of the Lab page).

## Date status

- **Verified** — a person checked the conference site.
- **Auto** — collected automatically every morning, waiting to be confirmed.
- **Estimated** — not announced yet; last year's dates moved one year forward.

Verified wins over Auto, Auto over Estimated.

## Setup

- **Supabase** — run `supabase/schema.sql`, turn off "Allow new users to sign up", run `supabase/public-view-and-accounts.sql`, and create the admin account under Authentication → Users. Then put the admin email into `supabase/invite-link.sql`, run it, and turn on "Allow new users to sign up" and "Allow anonymous sign-ins".
- **GitHub Pages** — Settings → Pages → Source: GitHub Actions, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository variables.
- **Daily collection** — GitHub Actions runs `scripts/update.mjs` every morning and commits `public/data/auto.json`.
