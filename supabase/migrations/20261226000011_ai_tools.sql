-- What a connected AI's tools need: giving many rows their jobs without confirming them, keys that stay used, and
-- changing a job without its name and amounts in the address. And no AI ever confirms a transaction,
-- archives a job or marks a bill paid.
-- Also for the app itself: keeping the place in a check-in without the person's answer in the address.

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
-- settled as the row goes, and `refuse_settled` stops the late one. The app never sends a key again after its row was
-- deleted, so its own are left alone.
--
-- Only keys exactly as the server makes them for an AI: "ai-" and 64 hex digits, and for a transaction its number in
-- the call. An AI can write any key straight to a table, up to 250 characters, and `settled_keys` takes 200. Trying to
-- settle a longer one would fail, and then nobody could undo or delete the row.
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
       deferrable initially deferred for each row when (old.key ~ ''^ai-[0-9a-f]{64}(#[0-9]{1,3})?$'') execute function private.keep_key_used()', t);
  end loop;
end
$$;

------------------------------------------------------------------------------------------------------
-- An AI never confirms a transaction
------------------------------------------------------------------------------------------------------

-- Confirmed means that the person has looked. An AI's token can write straight to the table, so its tools leaving this
-- alone is not enough. It also closes correct_balance and create_transfer to an AI: the rows they add are confirmed.
create function private.refuse_ai_confirming() returns trigger
language plpgsql volatile set search_path = '' as $$
begin
  if private.is_ai() and (tg_op = 'INSERT' or not old.confirmed) then raise exception 'not_allowed'; end if;
  return new;
end
$$;
create trigger b_confirm before insert or update on public.transactions
  for each row when (new.confirmed) execute function private.refuse_ai_confirming();

-- What the person confirmed is no longer what is there once an AI has changed its jobs.
create function private.unconfirm_ai_splits() returns trigger
language plpgsql volatile set search_path = '' as $$
begin
  -- With nobody signed in, the whole account is being deleted, by a role that may not even ask the next question.
  if auth.uid() is null then return null; end if;
  if private.is_ai() then
    update public.transactions t set confirmed = false
    where t.user_id = auth.uid() and t.id = coalesce(new.transaction_id, old.transaction_id) and t.confirmed;
  end if;
  return null;
end
$$;
create trigger e_unconfirm after insert or delete on public.transaction_splits
  for each row execute function private.unconfirm_ai_splits();

revoke all on function private.refuse_ai_confirming(), private.unconfirm_ai_splits() from public;
grant execute on function private.refuse_ai_confirming(), private.unconfirm_ai_splits() to authenticated;

------------------------------------------------------------------------------------------------------
-- An AI never archives a job or marks a bill paid
------------------------------------------------------------------------------------------------------

-- The person does both, and takes them back. Changing a bill's amount or schedule also moves these dates, to keep what was
-- paid before (editBill in core), so they may change along with one of those. After a new schedule the due date is always
-- unpaid, so one that is paid already is refused. With a new amount alone the dates can't be judged here: that would
-- take the whole of billHistory in core.
-- Without any of those they may change in one way: a repeating bill's first due date becomes the next one again, so
-- paid_through goes to the day before it. That is before every due date, so it says that none is paid.
-- payments_after never goes back, whatever else changes: payments that were used up would count again, and pay a date.
-- Going forward it only leaves payments out, which never makes a bill look more paid.
create function private.check_ai_job() returns trigger
language plpgsql volatile set search_path = '' as $$
declare
  reschedules boolean;
begin
  if not private.is_ai() then return new; end if;
  if tg_op = 'INSERT' then
    if new.archived or new.paid_through is not null or new.payments_after is not null then raise exception 'not_allowed'; end if;
    return new;
  end if;
  reschedules := (new.due_date, new.repeat) is distinct from (old.due_date, old.repeat);
  if new.archived <> old.archived
    or old.payments_after > coalesce(new.payments_after, '-infinity')
    or (reschedules and new.paid_through >= new.due_date)
    or (not reschedules and new.target is not distinct from old.target
      and (new.paid_through, new.payments_after) is distinct from (old.paid_through, old.payments_after)
      and (new.repeat is null or new.paid_through is distinct from new.due_date - 1)) then
    raise exception 'not_allowed';
  end if;
  return new;
end
$$;
create trigger b_person_only before insert or update on public.jobs
  for each row execute function private.check_ai_job();
revoke all on function private.check_ai_job() from public;
grant execute on function private.check_ai_job() to authenticated;

------------------------------------------------------------------------------------------------------
-- Changing a job
------------------------------------------------------------------------------------------------------

-- Changes the given fields of a job, only while it still has everything in `p_seen`. An update through the table would
-- need those as filters, which go in the address of the request, and addresses are kept in logs.
create function public.update_job(p_id uuid, p_patch jsonb, p_seen jsonb default null) returns public.jobs
language plpgsql volatile set search_path = '' as $$
declare
  job public.jobs;
begin
  perform private.begin_write(false);
  if jsonb_typeof(p_patch) is distinct from 'object' or jsonb_typeof(coalesce(p_seen, '{}')) <> 'object'
    or p_patch - array['name', 'target', 'due_date', 'repeat', 'archived', 'paid_through', 'payments_after'] <> '{}' then
    raise exception 'invalid';
  end if;
  select j.* into job from public.jobs j where j.user_id = auth.uid() and j.id = p_id;
  if not found then raise exception 'not_found'; end if;
  if p_seen is not null and not to_jsonb(job) @> p_seen then raise exception 'figures_changed'; end if;

  job := jsonb_populate_record(job, p_patch);
  update public.jobs j set name = job.name, target = job.target, due_date = job.due_date, repeat = job.repeat,
    archived = job.archived, paid_through = job.paid_through, payments_after = job.payments_after
  where j.user_id = auth.uid() and j.id = p_id returning j.* into job;
  if not found then raise exception 'not_allowed'; end if;
  perform private.settle();
  if not private.can_edit() then raise exception 'not_allowed'; end if;
  return job;
end
$$;
revoke all on function public.update_job(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.update_job(uuid, jsonb, jsonb) to authenticated;

------------------------------------------------------------------------------------------------------
-- Keeping the place in a check-in
------------------------------------------------------------------------------------------------------

-- Keeps where the person is in a check-in that isn't finished, whether or not it was started before. Only for the
-- person. `p_seen` is there only when an answer was given: every answer that this device knows may be the one kept now.
-- Saying again what is there already is no conflict: the reply to an earlier try may have been lost. It is a function so
-- that the answers don't go in the address of the request, as filters on the table would.
create function public.keep_checkin_place(p_due_date date, p_step text, p_said text default null, p_seen jsonb default null)
returns void
language plpgsql volatile set search_path = '' as $$
declare
  kept public.checkins;
begin
  perform private.begin_write(true);
  if (p_seen is null and p_said is not null) or jsonb_typeof(coalesce(p_seen, '[]')) <> 'array' then raise exception 'invalid'; end if;
  select c.* into kept from public.checkins c where c.user_id = auth.uid() and c.due_date = p_due_date;
  if not found then
    insert into public.checkins (due_date, started_at, step, said) values (p_due_date, now(), p_step, p_said);
  elsif kept.finished_on is not null then
    raise exception 'already_finished';
  elsif p_seen is null then
    update public.checkins c set step = p_step where c.user_id = auth.uid() and c.id = kept.id;
  elsif kept.said is not distinct from p_said or p_seen @> jsonb_build_array(kept.said) then
    update public.checkins c set step = p_step, said = p_said where c.user_id = auth.uid() and c.id = kept.id;
  else
    raise exception 'changed_since';
  end if;
  perform private.settle();
end
$$;
revoke all on function public.keep_checkin_place(date, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.keep_checkin_place(date, text, text, jsonb) to authenticated;
