-- CLODIS Conf: Supabase setup, step 3 of 3: who gets in.
-- Lab members sign in with Google; the admin lists each member's Google address in the Lab tab.
-- Run after schema.sql and public-view-and-accounts.sql. Safe to run again.
--
-- Everyone signs in with Google, the admin included; the site has no password sign-in.
-- AFTER running, in Authentication → Sign In / Providers:
--   1. turn ON  "Allow new users to sign up"   (a first Google sign-in is a new user)
--   2. turn ON  Google, with the client ID and secret from Google Cloud
--   3. leave "Allow anonymous sign-ins" OFF
-- THEN, for the first admin: sign in on the site with Google once, put that address in the one marked
-- line near the bottom, and run this file again.
-- That is safe only because of the rules below: being signed in grants nothing by itself.
-- A browser reads or writes lab data only if it is the admin or a Google address on the list.

-- The first admin (by account), and any account given access directly in this table.
create table if not exists public.app_access (
  uid        uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now()
);
-- The Google address of each member (member_id is the id of the member's document in docs).
create table if not exists public.app_member_email (
  member_id   text primary key,
  email       text not null unique,
  created_at  timestamptz not null default now()
);
-- A member the admin made an admin too (the professor, say): the same rights, with their Google sign-in.
alter table public.app_member_email add column if not exists admin boolean not null default false;
alter table public.app_access enable row level security;
alter table public.app_member_email enable row level security;
-- No policies and no grants: nobody reaches these tables through the API, only the functions below do.
revoke all on public.app_access, public.app_member_email from anon, authenticated;

-- The caller's Google address, as Google vouched for it; null for any other kind of sign-in.
-- (An address typed into an email sign-up does not count: only a Google identity does.)
create or replace function public.my_google_email() returns text
language sql stable security definer set search_path = public as $$
  select lower(i.identity_data ->> 'email') from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'google'
    and coalesce((i.identity_data ->> 'email_verified')::boolean, false)
  limit 1;
$$;

-- The member this sign-in belongs to, or null.
create or replace function public.my_member() returns text
language sql stable security definer set search_path = public as $$
  select e.member_id from app_member_email e
  where e.email = public.my_google_email()
    and exists (select 1 from docs d where d.coll = 'members' and d.id = e.member_id);
$$;

-- The admin's own account, or a member an admin gave the same rights.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_access where uid = auth.uid() and role = 'admin')
      or exists (select 1 from app_member_email e where e.admin and e.member_id = public.my_member());
$$;

-- 'admin', 'member', or null for a visitor.
-- A Google address is in only while it is on the list and its member is still on the member list.
create or replace function public.my_access() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then 'admin' else coalesce(
    (select a.role from app_access a where a.uid = auth.uid()),
    (select 'member' where public.my_member() is not null)) end;
$$;

create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_access() is not null;
$$;

-- Admin: give a member admin rights, or take them back. Nobody takes their own away, so one admin always remains.
create or replace function public.set_member_admin(p_member text, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change who is an admin'; end if;
  if not coalesce(p_admin, false) and p_member = public.my_member() then
    raise exception 'You cannot take your own admin rights away';
  end if;
  update app_member_email e set admin = coalesce(p_admin, false) where e.member_id = p_member;
  if not found then raise exception 'Give this member a Google address first'; end if;
end $$;

-- Admin: set a member's Google address; an empty address takes the member off the list.
create or replace function public.set_member_email(p_member text, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if not public.is_admin() then raise exception 'Only the admin can change who signs in'; end if;
  if v_email = '' then
    delete from app_member_email e where e.member_id = p_member;
    return;
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That does not look like an email address'; end if;
  if not exists (select 1 from docs d where d.coll = 'members' and d.id = p_member) then
    raise exception 'No such member';
  end if;
  if exists (select 1 from app_member_email e where e.email = v_email and e.member_id <> p_member) then
    raise exception 'That address already belongs to another member';
  end if;
  insert into app_member_email (member_id, email) values (p_member, v_email)
    on conflict (member_id) do update set email = excluded.email;
end $$;

-- Admin: the list of addresses, whether each has signed in at least once, and who is an admin.
drop function if exists public.member_emails();
create function public.member_emails() returns table (member_id text, email text, seen boolean, admin boolean)
language sql stable security definer set search_path = public as $$
  select e.member_id, e.email,
         exists (select 1 from auth.identities i where i.provider = 'google' and lower(i.identity_data ->> 'email') = e.email),
         e.admin
  from app_member_email e where public.is_admin();
$$;

revoke all on function public.my_google_email() from public, anon, authenticated;
revoke all on function public.has_access(), public.my_access(), public.my_member(), public.is_admin(),
  public.set_member_email(text, text), public.set_member_admin(text, boolean), public.member_emails() from public, anon;
grant execute on function public.has_access(), public.my_access(), public.my_member(), public.is_admin(),
  public.set_member_email(text, text), public.set_member_admin(text, boolean), public.member_emails() to authenticated;

-- Lab data: only for those let in above (this replaces "any signed-in account").
-- The check is wrapped in a select so it runs once per query, not once per row.
drop policy if exists "lab members read"  on public.docs;
drop policy if exists "lab members write" on public.docs;
create policy "lab members read"  on public.docs for select to authenticated using ((select public.has_access()));
-- The list of members (the "members" collection) is the admin's to change; everything else, any member's.
create policy "lab members write" on public.docs for all    to authenticated
  using ((select public.has_access()) and (coll <> 'members' or (select public.is_admin())))
  with check ((select public.has_access()) and (coll <> 'members' or (select public.is_admin())));

-- First run only: accounts the admin created earlier keep working.
insert into public.app_access (uid, role)
  select id, 'member' from auth.users
  where not coalesce(is_anonymous, false) and not exists (select 1 from public.app_access);

-- ▼▼▼ Put the admin's Google address here (after that address has signed in once), then run. ▼▼▼
insert into public.app_access (uid, role)
  select id, 'admin' from auth.users where lower(email) = lower('admin@example.com')
  on conflict (uid) do update set role = 'admin';
