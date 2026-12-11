-- CLODIS Conf: Supabase setup, step 1 of 3. Paste into the SQL editor and run once.
-- Then run public-view-and-accounts.sql and access.sql.

-- All data (conferences, deadlines, papers, members) is stored as "collection + id + JSON document".
create table if not exists public.docs (
  coll        text not null,
  id          text not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text,
  primary key (coll, id)
);

-- Row level security with no policy yet: nobody reads or writes until access.sql says who may.
alter table public.docs enable row level security;

-- Explicit grants, so this works whether or not the project "automatically exposes new tables".
-- Signed-in users may touch docs (the policies in access.sql decide which rows); signed-out visitors may not.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
revoke all on public.docs from anon;
