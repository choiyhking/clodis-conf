-- CLODIS Conf: invite-link access.
-- Lab members open a secret link and are in; no accounts or passwords for them.
-- Each member has a personal link, which the admin can cut off without touching anyone else.
-- There is also one shared link for everybody, which the admin can turn off.
-- Run after schema.sql and public-view-and-accounts.sql. Safe to run again.
--
-- BEFORE running: put the admin's sign-in email in the one marked line near the bottom.
-- AFTER running, in Authentication → Sign In / Providers:
--   1. turn ON  "Allow new users to sign up"   (a browser joining by link is a new anonymous user)
--   2. turn ON  "Allow anonymous sign-ins"
-- That is safe only because of the rules below: being signed in no longer grants anything.
-- A browser reads or writes lab data only if it is in app_access, and the only ways in are
-- the invite code or the admin.

-- Who is in. One row per browser that opened the invite link, plus accounts with a password.
create table if not exists public.app_access (
  uid        uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now()
);
-- Which member a browser came in as (personal link); null for the shared link and for accounts.
alter table public.app_access add column if not exists member_id text;
-- One personal link per member (member_id is the id of the member's document in docs).
create table if not exists public.app_member_invite (
  member_id   text primary key,
  code        text not null unique,
  created_at  timestamptz not null default now()
);
alter table public.app_member_invite enable row level security;
revoke all on public.app_member_invite from anon, authenticated;
-- The current shared invite code (a single row, or none when the shared link is turned off).
create table if not exists public.app_invite (
  id          int primary key default 1 check (id = 1),
  code        text not null,
  created_at  timestamptz not null default now()
);
alter table public.app_access enable row level security;
alter table public.app_invite enable row level security;
-- No policies and no grants: nobody reaches these tables through the API, only the functions below do.
revoke all on public.app_access, public.app_invite from anon, authenticated;

-- 'admin', 'member', or null for a visitor.
-- A browser that came in by personal link is in only while that member is still on the member list.
create or replace function public.my_access() returns text
language sql stable security definer set search_path = public as $$
  select a.role from app_access a
  where a.uid = auth.uid()
    and (a.member_id is null or exists (select 1 from docs d where d.coll = 'members' and d.id = a.member_id));
$$;

create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_access() is not null;
$$;

-- The member this browser came in as, or null.
create or replace function public.my_member() returns text
language sql stable security definer set search_path = public as $$
  select a.member_id from app_access a where a.uid = auth.uid();
$$;

-- Called by a browser that opened an invite link (personal or shared).
create or replace function public.join_lab(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_member text;
begin
  if auth.uid() is null or p_code is null or length(p_code) < 16 then return false; end if;
  select i.member_id into v_member from app_member_invite i
    where i.code = p_code and exists (select 1 from docs d where d.coll = 'members' and d.id = i.member_id);
  if v_member is not null then
    insert into app_access (uid, role, member_id) values (auth.uid(), 'member', v_member)
      on conflict (uid) do update set member_id = excluded.member_id where app_access.role <> 'admin';
    return true;
  end if;
  if not exists (select 1 from app_invite where code = p_code) then return false; end if;
  insert into app_access (uid, role) values (auth.uid(), 'member') on conflict (uid) do nothing;
  return true;
end $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_access where uid = auth.uid() and role = 'admin');
$$;

-- Admin: a member's personal link code (made on first use).
create or replace function public.member_invite(p_member text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can see invite links'; end if;
  if not exists (select 1 from docs d where d.coll = 'members' and d.id = p_member) then
    raise exception 'No such member';
  end if;
  insert into app_member_invite (member_id, code)
    values (p_member, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 40))
    on conflict (member_id) do nothing;
  return (select i.code from app_member_invite i where i.member_id = p_member);
end $$;

-- Admin: cut one member off. Their link stops working and their browsers are removed; nobody else is affected.
create or replace function public.revoke_member(p_member text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can cut off a link'; end if;
  delete from app_access a where a.member_id = p_member and a.role = 'member';
  delete from app_member_invite i where i.member_id = p_member;
end $$;

-- Admin: which members have a personal link, and in how many browsers it was opened.
create or replace function public.member_invites() returns table (member_id text, browsers int)
language sql stable security definer set search_path = public as $$
  select i.member_id, (select count(*)::int from app_access a where a.member_id = i.member_id)
  from app_member_invite i where public.is_admin();
$$;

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

-- Admin: replace the shared code. The old link stops working and every browser that joined with it is removed.
-- Browsers that joined by personal link stay.
create or replace function public.rotate_invite() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can replace the invite link'; end if;
  delete from app_access a using auth.users u
    where u.id = a.uid and a.role = 'member' and a.member_id is null and coalesce(u.is_anonymous, false);
  insert into app_invite (id, code)
    values (1, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 40))
    on conflict (id) do update set code = excluded.code, created_at = now();
  return (select code from app_invite where id = 1);
end $$;

-- Admin: turn the shared link off. It stops working and every browser that joined with it is removed.
create or replace function public.close_invite() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can turn off the invite link'; end if;
  delete from app_access a using auth.users u
    where u.id = a.uid and a.role = 'member' and a.member_id is null and coalesce(u.is_anonymous, false);
  delete from app_invite where id = 1;
end $$;

revoke all on function public.has_access(), public.my_access(), public.my_member(), public.join_lab(text), public.is_admin(),
  public.member_invite(text), public.revoke_member(text), public.member_invites(),
  public.invite_code(), public.rotate_invite(), public.close_invite() from public, anon;
grant execute on function public.has_access(), public.my_access(), public.my_member(), public.join_lab(text), public.is_admin(),
  public.member_invite(text), public.revoke_member(text), public.member_invites(),
  public.invite_code(), public.rotate_invite(), public.close_invite() to authenticated;

-- Lab data: only for those in app_access (this replaces "any signed-in account").
drop policy if exists "lab members read"  on public.docs;
drop policy if exists "lab members write" on public.docs;
create policy "lab members read"  on public.docs for select to authenticated using (public.has_access());
create policy "lab members write" on public.docs for all    to authenticated using (public.has_access()) with check (public.has_access());

-- First run only: accounts the admin created earlier keep working.
insert into public.app_access (uid, role)
  select id, 'member' from auth.users
  where not coalesce(is_anonymous, false) and not exists (select 1 from public.app_access);

-- ▼▼▼ Put the admin's sign-in email here, then run. ▼▼▼
insert into public.app_access (uid, role)
  select id, 'admin' from auth.users where lower(email) = lower('admin@example.com')
  on conflict (uid) do update set role = 'admin';
