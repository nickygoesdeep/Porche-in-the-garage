-- Approving a suggestion: everything in it is saved, or nothing.
--
-- The person's app works out the rows from what the AI sent, shows what they do, and sends them here. They are saved
-- with the person's own rights, so every rule that holds for a change made by hand holds for these too.

-- A new job takes its suggestion's id, so that money can be suggested for it before it is there.
grant insert (id) on public.jobs to authenticated;

-- As in 0003, and a person may now add a row marked as an AI's, which is what approving a purchase does.
create or replace function private.prepare_transaction() returns trigger
language plpgsql set search_path = '' as $$
declare
  account record;
begin
  if tg_op = 'UPDATE' and private.is_ai()
    and to_jsonb(new) - array['merchant', 'confirmed'] is distinct from to_jsonb(old) - array['merchant', 'confirmed'] then
    raise exception 'not_allowed';
  end if;

  select a.start_date, a.archived into account
  from public.accounts a where a.user_id = new.user_id and a.id = new.account_id;
  if not found then raise exception 'not_found'; end if;

  if tg_op = 'INSERT' then
    if account.archived then raise exception 'archived'; end if;
    if private.is_ai() then
      -- An import is the person's. A made-up fingerprint would hide a real row from the next one.
      if new.import_batch_id is not null or new.fingerprint is not null or new.external_id is not null then
        raise exception 'not_allowed';
      end if;
      new.source := 'ai';
    end if;
  elsif new.date <> old.date and new.date = account.start_date then
    new.counted := false;
  end if;
  -- On the start date itself the user may say it wasn't in the starting balance.
  if new.date <> account.start_date then new.counted := new.date > account.start_date; end if;
  return new;
end
$$;

-- As in 0003, and what approving a suggestion writes is logged under the suggestion's id. `approve_suggestion` names the
-- suggestion in a setting that lasts no longer than its writes. Nothing in Supabase's API can set one. Someone able to
-- send SQL could, so the suggestion has to be their own and still waiting. The AI's name comes from the suggestion,
-- because the AI may have been disconnected since.
create or replace function private.log_ai_write() returns trigger
language plpgsql security definer set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
declare
  author record;
begin
  if private.is_ai() then
    -- One API call is one database transaction, so its number and start time name the call.
    select md5(pg_current_xact_id()::text || ' ' || extract(epoch from now())::text)::uuid as call_id, g.client_id, g.client_name into author
    from public.agent_grants g
    where g.user_id = auth.uid() and g.client_id = auth.jwt() ->> 'client_id' and g.revoked_at is null;
  elsif private.is_person() and current_setting('app.suggestion', true) <> '' then
    select s.id as call_id, s.client_id, s.client_name into author
    from public.ai_suggestions s
    where s.user_id = auth.uid() and s.id = current_setting('app.suggestion')::uuid and s.state = 'waiting';
  else
    return null;
  end if;
  if not found then raise exception 'not_allowed'; end if;
  insert into public.agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
  values (
    auth.uid(), author.call_id, author.client_id, author.client_name, tg_table_name, coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end
$$;

-- Runs with the owner's rights, because no caller may write to the table. So it checks the caller itself.
create function private.mark_approved(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_person() then raise exception 'not_allowed'; end if;
  update public.ai_suggestions s set state = 'approved', decided_at = now()
  where s.user_id = auth.uid() and s.id = p_id and s.state = 'waiting';
  if not found then raise exception 'already_decided'; end if;
end
$$;

-- Only the person approves one, and only while it and the ledger are as they were on screen: `p_fingerprint` is the
-- suggestion's, and `p_mark` is what `ledger_mark` gave before the ledger was loaded. `p_writes` is `Writes` in
-- core/src/aiSuggestions.ts, each list in the order to save it.
create function public.approve_suggestion(p_id uuid, p_fingerprint text, p_mark text, p_writes jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  lists constant text[] := array['jobs', 'job_changes', 'transactions', 'given', 'moves'];
  suggestion public.ai_suggestions;
  promise jsonb := nullif(p_writes -> 'promise', 'null');
  told bigint;
  new_id uuid;
  r record;
begin
  perform private.begin_write(true);
  select s.* into suggestion from public.ai_suggestions s where s.user_id = auth.uid() and s.id = p_id;
  if not found then raise exception 'not_found'; end if;
  if suggestion.state <> 'waiting' then raise exception 'already_decided'; end if;
  if suggestion.fingerprint is distinct from p_fingerprint then raise exception 'changed_since'; end if;
  if p_mark is distinct from public.ledger_mark() then raise exception 'figures_changed'; end if;
  -- A whole part this doesn't know would be left out, and the suggestion approved without it. This says nothing about
  -- fields within a row: one that isn't known there is ignored.
  if jsonb_typeof(p_writes) is distinct from 'object' then raise exception 'invalid'; end if;
  if p_writes - lists - 'promise' <> '{}'
    or exists (select from unnest(lists) list where jsonb_typeof(p_writes -> list) is distinct from 'array') then
    raise exception 'invalid';
  end if;

  perform set_config('app.suggestion', p_id::text, true);
  for r in
    select * from jsonb_to_recordset(p_writes -> 'jobs')
      x(id uuid, name text, kind text, target bigint, due_date date, repeat text, account_id uuid)
  loop
    if r.id is distinct from p_id then raise exception 'invalid'; end if;
    insert into public.jobs (id, name, kind, target, due_date, repeat, account_id)
    values (r.id, r.name, r.kind, r.target, r.due_date, r.repeat, r.account_id);
  end loop;

  -- Neither this nor give_jobs is told how the rows were seen: the mark says that nothing has changed.
  for r in select * from jsonb_to_recordset(p_writes -> 'job_changes') x(id uuid, patch jsonb) loop
    perform public.update_job(r.id, r.patch);
  end loop;

  for r in
    select * from jsonb_to_recordset(p_writes -> 'transactions')
      x(account_id uuid, date date, amount bigint, description text, merchant text, counted boolean, splits jsonb)
  loop
    -- Approving one is not checking it against the bank, so it is never confirmed here.
    insert into public.transactions (account_id, date, amount, description, merchant, confirmed, counted, source)
    values (r.account_id, r.date, r.amount, coalesce(r.description, ''), coalesce(r.merchant, ''), false, coalesce(r.counted, false), 'ai')
    returning id into new_id;
    perform private.put_splits(new_id, r.splits);
  end loop;

  if p_writes -> 'given' <> '[]' then
    -- give_jobs leaves parts alone that are the same already, and then the log would not have them. Undo needs them, to tell
    -- whether the person has changed them since.
    delete from public.transaction_splits p
    where p.user_id = auth.uid() and p.transaction_id in (select x.id from jsonb_to_recordset(p_writes -> 'given') x(id uuid));
    perform public.give_jobs(p_writes -> 'given', null);
  end if;

  -- One at a time, because each may use what the one before it left.
  for r in select * from jsonb_to_recordset(p_writes -> 'moves') x(from_job_id uuid, to_job_id uuid, amount bigint, date date) loop
    insert into public.assignments (from_job_id, to_job_id, amount, date) values (r.from_job_id, r.to_job_id, r.amount, r.date);
  end loop;

  if promise is not null then
    -- The mark says nothing about promises.
    if exists (select from public.promises p where p.user_id = auth.uid() and p.result = 'open') then raise exception 'promise_open'; end if;
    insert into public.promises (kind, account_id, job_id, amount, text, made_on)
    select n.kind, n.account_id, n.job_id, n.amount, n.text, n.made_on
    from jsonb_to_record(promise) n(kind text, account_id uuid, job_id uuid, amount bigint, text text, made_on date)
    returning pay_told into told;
    if told is distinct from (promise ->> 'pay_told')::bigint then raise exception 'figures_changed'; end if;
  end if;

  perform private.settle();
  perform set_config('app.suggestion', '', true);
  perform private.mark_approved(p_id);
exception
  -- Postgres quotes the value or the row in these, and errors are kept in logs.
  when data_exception or integrity_constraint_violation then raise exception 'invalid';
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.approve_suggestion(uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.approve_suggestion(uuid, text, text, jsonb) to authenticated;
revoke all on function private.mark_approved(uuid) from public;
grant execute on function private.mark_approved(uuid) to authenticated;
