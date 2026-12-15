# CLODIS Conf

Conference deadlines and paper planning for the CLODIS lab (Cloud & Distributed Systems Lab, KNU).

**Site:** https://choiyhking.github.io/clodis-conf/

## Who sees what

- **Anyone** — the Deadlines table, read-only.
- **Lab members** (Google sign-in) — also who is targeting what, plus Timeline, Research, Inbox and Lab.
- **Admins** — also add and remove members and decide who may sign in, in the Lab tab.

Each tracked conference has an owner, the member who checks its dates. Owners are shared out automatically among the MS, MS/PhD and PhD students, and shared out again whenever members or conferences change.

## Date status

| Status | Meaning |
| --- | --- |
| **Verified** | A person checked the conference site and saved the dates. |
| **Changed** | Verified, but the collected dates or closing time now differ. |
| **Auto** | Collected automatically, not confirmed yet. |
| **Estimated** | Not announced yet: the previous edition's dates, moved one year on. |
| **Not tracked** | A side-track deadline (poster, short paper) a member added. Never updated automatically. |

## Where the dates come from

- **Site-reading agent** — a scheduled Claude task reads each tracked conference's own site once a day and writes `public/data/site-readings.json`, the only source of collected dates. Its rules: `docs/site-reading-agent.md`. A conference added on the site is read from the next morning on, so its first deadline and its site address are entered by hand when it is added.

- **Grade list** — `public/data/grades.json` holds each conference's acronym, full name, area, KIISE grade and BK score, from the 2024 KIISE list and the 2018 BK21 Plus list. Picking a conference in New conference fills these in. A name is written the way the conference writes it today where the lists carry an older one.

Everything else (tracked conferences, saved deadlines, papers, members) is in Supabase only. Back it up with Lab → Backup → Download.

## Setup

1. **Supabase** — run `supabase/schema.sql`, `supabase/public-view-and-accounts.sql` and `supabase/access.sql`, in that order.
2. **Google sign-in** — make an OAuth client (Web application) in Google Cloud with the redirect URI `https://<project>.supabase.co/auth/v1/callback`. In Supabase, paste its ID and secret under Authentication → Sign In / Providers → Google, add the site address under URL Configuration, keep "Allow new users to sign up" on and anonymous sign-ins off.
3. **First admin** — sign in on the site once, put that address in the marked line at the bottom of `supabase/access.sql`, and run the file again. The admin adds everyone else in the Lab tab.
4. **GitHub Pages** — Settings → Pages → Source: GitHub Actions. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository variables.

## Trying changes out

- `npm run dev:local` keeps everything in the browser and never writes to Supabase. It opens on port 5174 and treats you as an admin.
- `npm test` runs the scenarios in `scripts/logic-test.mjs`: how deadlines, estimates and paper targets are matched. The deploy runs it before every build.
- Lab → Sample data loads a demo set.
