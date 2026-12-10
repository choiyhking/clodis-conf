# CLODIS Conf

Conference deadlines and paper planning for the CLODIS lab (Cloud & Distributed Systems Lab, KNU).

**Site:** https://choiyhking.github.io/clodis-conf/

## What you see

- **Without signing in** — the Deadlines table, read-only: rank, abstract / submission / notification dates, days left, location, and how far each date can be trusted.
- **Lab members** — also who is targeting what, plus Timeline, Research, Inbox and Lab. They sign in with Google. The admin types each member's Google address in the Lab tab, and emptying it cuts that one member off. The admin signs in with Google as well.

## Date status

- **Verified** — a person checked the conference site.
- **Auto** — collected automatically every morning, waiting to be confirmed.
- **Estimated** — not announced yet; last year's dates moved one year forward.

Verified wins over Auto, Auto over Estimated.

## Setup

- **Supabase** — run `supabase/schema.sql`, turn off "Allow new users to sign up", run `supabase/public-view-and-accounts.sql`, then run `supabase/access.sql` and turn "Allow new users to sign up" back on (leave anonymous sign-ins off). Everyone signs in with Google, the admin included: make an OAuth client (Web application) in Google Cloud with the redirect URI `https://<project>.supabase.co/auth/v1/callback`, paste its client ID and secret into Authentication → Sign In / Providers → Google, and add the site address under Authentication → URL Configuration. To make the first admin, sign in on the site with Google once, put that address in the marked line at the bottom of `supabase/access.sql`, and run the file again.
- **GitHub Pages** — Settings → Pages → Source: GitHub Actions, and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository variables.
- **Where the data lives** — the conferences the lab tracks, their deadlines, papers and members are in the Supabase database and nowhere else; back them up with Lab → Backup → Download. `public/data/grades.json` is the grade list: every conference on the KIISE 2024 and BK21 2018 lists with its name, grades and area, used to fill those in when a conference is added. The collector and the site-reading agent ask the database which conferences are tracked (`scripts/tracked.mjs`), so one added on the site is picked up the next day.
- **Trying changes out** — `npm run dev:local` keeps everything in the browser and never writes to Supabase; with the keys in `.env.local` it starts from a copy of the site's public conferences and deadlines.
- **Daily collection** — GitHub Actions runs `scripts/fetch-ccfddl.mjs` every morning: it copies the public ccfddl deadline list into `public/data/ccfddl.json` and commits it. Conference sites themselves are read by the site-reading agent.
- **Site-reading agent** — a scheduled Claude task reads the official site of every tracked conference once a day and writes `public/data/site-readings.json`. Its instructions are in `docs/site-reading-agent.md`.
