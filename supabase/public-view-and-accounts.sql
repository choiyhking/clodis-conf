-- CLODIS Conf: Supabase setup, step 2 of 3: what anyone may read. Safe to run again.
-- Signed-out visitors get conferences and deadlines only, with every name removed:
-- no owner, no "checked by", no free-text note. They never touch the docs table itself.
create or replace function public.public_docs()
returns table (coll text, id text, data jsonb)
language sql stable security definer set search_path = public as $$
  select d.coll, d.id,
         case d.coll when 'conferences' then d.data - 'owner'
                     else d.data - 'checkedBy' - 'note' end
  from docs d
  where d.coll in ('conferences', 'deadlines');
$$;

revoke all on function public.public_docs() from public;
grant usage on schema public to anon;
grant execute on function public.public_docs() to anon, authenticated;
