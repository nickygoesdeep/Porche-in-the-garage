-- What a connected AI's tools need: giving many rows their jobs without confirming them, and keys that stay used.

------------------------------------------------------------------------------------------------------
-- Giving rows their jobs, for the person to look over
------------------------------------------------------------------------------------------------------

-- Like give_jobs, but an AI may call it, so every row ends up not confirmed. All rows or none, and only while each is
-- still as `p_seen` has it. `p_rows`: id, splits.
create function public.propose_jobs(p_rows jsonb, p_seen jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  r record;
begin
  perform private.begin_write(false);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_seen) is distinct from 'array' then raise exception 'invalid'; end if;
  if jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'invalid'; end if;
  if exists (
    select from jsonb_to_recordset(p_rows) x(id uuid)
    where not exists (select from jsonb_to_recordset(p_seen) s(id uuid) where s.id = x.id)
  ) then
    raise exception 'invalid';
  end if;
  perform private.check_seen(p_seen);
  for r in select * from jsonb_to_recordset(p_rows) x(id uuid, splits jsonb) loop
    -- Even when it was not confirmed before, so that the log of the call names the transaction and undo can check it.
    update public.transactions t set confirmed = false where t.user_id = auth.uid() and t.id = r.id;
    if not found then raise exception 'not_found'; end if;
    perform private.put_splits(r.id, r.splits);
  end loop;
  perform private.settle();
  -- An AI cut down to looking halfway sees its last writes quietly do nothing.
  if not private.can_edit() then raise exception 'not_allowed'; end if;
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.propose_jobs(jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.propose_jobs(jsonb, jsonb) to authenticated;

------------------------------------------------------------------------------------------------------
-- A key an AI has used stays used
------------------------------------------------------------------------------------------------------

-- When an AI doesn't hear back it sends the same call again, perhaps much later. If the person has undone or deleted
-- what the first one added by then, there is no row left with the key, and it would be added again. So the key is
-- settled as the row goes, and `refuse_settled` stops the late one. The server starts every key it makes for an AI
-- with "ai-". The app never sends a key again after its row was deleted, so its own are left alone.
--
-- It runs at the end of the call, when all of the rows that are going have gone.
create function private.keep_key_used() returns trigger
language plpgsql volatile set search_path = '' as $$
declare
  -- Rows added together share the call's key, each with its own number.
  used text := case when tg_table_name = 'transactions' then regexp_replace(old.key, '#[0-9]+$', '') else old.key end;
begin
  -- With nobody signed in, the whole account is being deleted.
  if auth.uid() is null then return null; end if;
  if not exists (select from public.settled_keys s where s.user_id = old.user_id and s.key = used) then
    insert into public.settled_keys (key) values (used) on conflict do nothing;
  end if;
  return null;
end
$$;
revoke all on function private.keep_key_used() from public;
grant execute on function private.keep_key_used() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['jobs', 'assignments', 'transactions', 'promises'] loop
    execute format(
      'create constraint trigger e_keep_key after delete on public.%I
       deferrable initially deferred for each row when (old.key like ''ai-%%'') execute function private.keep_key_used()', t);
  end loop;
end
$$;
