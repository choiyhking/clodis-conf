-- CLODIS Conf: who gets in.
-- Lab members sign in with Google; the admin lists each member's Google address in the Lab tab.
-- There is also one shared invite link (no sign-in), which the admin can turn off.
-- Run after schema.sql and public-view-and-accounts.sql. Safe to run again.
--
-- BEFORE running: put the admin's sign-in email in the one marked line near the bottom.
-- AFTER running, in Authentication → Sign In / Providers:
--   1. turn ON  "Allow new users to sign up"   (a first Google sign-in, or a browser joining by link, is a new user)
--   2. turn ON  "Allow anonymous sign-ins"     (only needed for the shared link)
--   3. turn ON  Google, with the client ID and secret from Google Cloud
-- That is safe only because of the rules below: being signed in grants nothing by itself.
-- A browser reads or writes lab data only if it is the admin, a Google address on the list,
-- or it joined with the shared invite code.

-- Admin and password accounts, plus one row per browser that opened the shared link.
create table if not exists public.app_access (
  uid        uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now()
);
-- The current shared invite code (a single row, or none when the shared link is turned off).
create table if not exists public.app_invite (
  id          int primary key default 1 check (id = 1),
  code        text not null,
  created_at  timestamptz not null default now()
);
-- The Google address of each member (member_id is the id of the member's document in docs).
create table if not exists public.app_member_email (
  member_id   text primary key,
  email       text not null unique,
  created_at  timestamptz not null default now()
);
alter table public.app_access enable row level security;
alter table public.app_invite enable row level security;
alter table public.app_member_email enable row level security;
-- No policies and no grants: nobody reaches these tables through the API, only the functions below do.
revoke all on public.app_access, public.app_invite, public.app_member_email from anon, authenticated;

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

-- 'admin', 'member', or null for a visitor.
-- A Google address is in only while it is on the list and its member is still on the member list.
create or replace function public.my_access() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select a.role from app_access a where a.uid = auth.uid()),
    (select 'member' where public.my_member() is not null));
$$;

create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_access() is not null;
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_access where uid = auth.uid() and role = 'admin');
$$;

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

-- Admin: the list of addresses, and whether each has signed in at least once.
create or replace function public.member_emails() returns table (member_id text, email text, seen boolean)
language sql stable security definer set search_path = public as $$
  select e.member_id, e.email,
         exists (select 1 from auth.identities i where i.provider = 'google' and lower(i.identity_data ->> 'email') = e.email)
  from app_member_email e where public.is_admin();
$$;

-- Called by a browser that opened the shared invite link.
create or replace function public.join_lab(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_code is null or length(p_code) < 16 then return false; end if;
  if not exists (select 1 from app_invite where code = p_code) then return false; end if;
  insert into app_access (uid, role) values (auth.uid(), 'member') on conflict (uid) do nothing;
  return true;
end $$;

-- Admin: the current shared code (made on first use, and again after it was turned off).
create or replace function public.invite_code() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can see the invite link'; end if;
  insert into app_invite (id, code)
    values (1, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 40))
    on conflict (id) do nothing;
  return (select code from app_invite where id = 1);
end $$;

-- Admin: is the shared link on?
create or replace function public.invite_on() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and exists (select 1 from app_invite);
$$;

-- Admin: turn the shared link off. It stops working and every browser that joined with it is removed.
create or replace function public.close_invite() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can turn off the invite link'; end if;
  delete from app_access a using auth.users u
    where u.id = a.uid and a.role = 'member' and coalesce(u.is_anonymous, false);
  delete from app_invite where id = 1;
end $$;

revoke all on function public.my_google_email() from public, anon, authenticated;
revoke all on function public.has_access(), public.my_access(), public.my_member(), public.is_admin(),
  public.set_member_email(text, text), public.member_emails(),
  public.join_lab(text), public.invite_code(), public.invite_on(), public.close_invite() from public, anon;
grant execute on function public.has_access(), public.my_access(), public.my_member(), public.is_admin(),
  public.set_member_email(text, text), public.member_emails(),
  public.join_lab(text), public.invite_code(), public.invite_on(), public.close_invite() to authenticated;

-- Lab data: only for those let in above (this replaces "any signed-in account").
-- The check is wrapped in a select so it runs once per query, not once per row.
drop policy if exists "lab members read"  on public.docs;
drop policy if exists "lab members write" on public.docs;
create policy "lab members read"  on public.docs for select to authenticated using ((select public.has_access()));
create policy "lab members write" on public.docs for all    to authenticated using ((select public.has_access())) with check ((select public.has_access()));

-- First run only: accounts the admin created earlier keep working.
insert into public.app_access (uid, role)
  select id, 'member' from auth.users
  where not coalesce(is_anonymous, false) and not exists (select 1 from public.app_access);

-- ▼▼▼ Put the admin's sign-in email here, then run. ▼▼▼
insert into public.app_access (uid, role)
  select id, 'admin' from auth.users where lower(email) = lower('admin@example.com')
  on conflict (uid) do update set role = 'admin';
