# CLODIS Conf

Conference deadlines and paper planning for the CLODIS lab (Cloud & Distributed Systems Lab, KNU).

**Site:** https://choiyhking.github.io/clodis-conf/

## Who sees what

- **Anyone** — the Deadlines table, read-only.
- **Lab members** (Google sign-in) — also who is targeting what, plus Timeline, Research, Inbox and Lab.

## Date status

| Status | Meaning |
| --- | --- |
| **Verified** | A person checked the conference site and saved the dates. |
| **Changed** | Verified, but the collected dates or closing time now differ. |
| **Auto** | Collected automatically, not confirmed yet. |
| **Estimated** | Not announced yet: last year's dates, one year on. |
| **Not tracked** | A side-track deadline (poster, short paper) a member added. Never updated automatically. The status filter counts it as Verified. |

## Where the dates come from

- **Site-reading agent** — a scheduled Claude task reads each tracked conference's own site once a day and writes `public/data/site-readings.json`. Its rules: `docs/site-reading-agent.md`.
- **ccfddl** — GitHub Actions copies the public ccfddl list into `public/data/ccfddl.json` every morning. It fills what the agent has not read.

Everything else (tracked conferences, saved deadlines, papers, members) is in Supabase only. Back it up with Lab → Backup → Download.

## Setup

1. **Supabase** — run `supabase/schema.sql`, `supabase/public-view-and-accounts.sql` and `supabase/access.sql`, in that order.
2. **Google sign-in** — make an OAuth client (Web application) in Google Cloud with the redirect URI `https://<project>.supabase.co/auth/v1/callback`. In Supabase, paste its ID and secret under Authentication → Sign In / Providers → Google, add the site address under URL Configuration, keep "Allow new users to sign up" on and anonymous sign-ins off.
3. **First admin** — sign in on the site once, put that address in the marked line at the bottom of `supabase/access.sql`, and run the file again. The admin adds everyone else in the Lab tab.
4. **GitHub Pages** — Settings → Pages → Source: GitHub Actions. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository variables.

## Trying changes out

- `npm run dev:local` keeps everything in the browser and never writes to Supabase.
- `npm test` runs the scenarios in `scripts/logic-test.mjs`: how deadlines, estimates and paper targets are matched. The deploy runs it before every build.
- Lab → Sample data loads a demo set.
