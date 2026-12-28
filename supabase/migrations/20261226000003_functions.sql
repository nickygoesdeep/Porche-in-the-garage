-- Money rules, the AI log, and the functions the app calls.
--
-- A signed-in caller can write tables directly, so every money rule is a trigger here or a constraint
-- on the table. The functions only bundle writes that must happen together. Apart from log_ai_write
-- (and ai_access in the last file), everything runs with the caller's own rights.
--
-- Errors are a single word that data/writes.ts turns into a sentence. They never carry amounts or text.

------------------------------------------------------------------------------------------------------
-- The figures, exactly as core/src/ledger.ts works them out. tests/db/ledger.test.ts compares the two.
------------------------------------------------------------------------------------------------------

create function private.is_tracked(kind text) returns boolean
language sql immutable set search_path = '' as $$
  select kind in ('loan', 'investment', 'property', 'other')
$$;

-- Spendable: start plus counted rows. Tracked: the last balance entered plus counted rows since.
-- JavaScript keeps milliseconds, so times are compared to the millisecond.
create function private.account_balance(p_account uuid) returns bigint
language sql stable set search_path = '' as $$
  select (coalesce(s.balance, a.start_balance) + coalesce((
    select sum(t.amount) from public.transactions t
    where t.user_id = a.user_id and t.account_id = a.id and t.counted
      and (s.balance is null or (t.date, date_trunc('milliseconds', t.created_at)) > (s.date, s.entered))
  ), 0))::bigint
  from public.accounts a
  left join lateral (
    select b.balance, b.date, date_trunc('milliseconds', b.created_at) as entered
    from public.balance_snapshots b
    where b.user_id = a.user_id and b.account_id = a.id and b.date >= a.start_date and private.is_tracked(a.kind)
    order by b.date desc, entered desc, b.id desc
    limit 1
  ) s on true
  where a.id = p_account
$$;

-- Replays the card's rows in core's order: by date, then what raises the balance before what lowers
-- it, then debt moved in first. Never more than what is owed after each row.
create function private.carried_debt(p_card uuid) returns bigint
language plpgsql stable set search_path = '' as $$
declare
  owed bigint;
  carried bigint;
  r record;
begin
  select -a.start_balance, a.start_carried_debt into owed, carried from public.accounts a where a.id = p_card;
  carried := least(greatest(0, carried), greatest(0, owed));
  for r in
    select t.amount, t.debt_portion
    from public.transactions t join public.accounts a on a.user_id = t.user_id and a.id = t.account_id
    where a.id = p_card and t.counted
    order by t.date, (t.amount > 0), t.debt_portion, t.amount
  loop
    owed := owed - r.amount;
    carried := least(greatest(0, carried - r.debt_portion), greatest(0, owed));
  end loop;
  return carried;
end
$$;

-- What each of the caller's jobs holds. Negative when overspent.
create function private.jobs_available() returns table (job_id uuid, available bigint)
language sql stable set search_path = '' as $$
  select j.id, (coalesce(i.total, 0) - coalesce(o.total, 0) + coalesce(s.total, 0))::bigint
  from public.jobs j
  left join (
    select a.to_job_id as id, sum(a.amount) as total from public.assignments a where a.user_id = auth.uid() group by 1
  ) i on i.id = j.id
  left join (
    select a.from_job_id as id, sum(a.amount) as total from public.assignments a where a.user_id = auth.uid() group by 1
  ) o on o.id = j.id
  left join (
    select p.job_id as id, sum(p.amount) as total
    from public.transaction_splits p join public.transactions t on t.user_id = p.user_id and t.id = p.transaction_id
    where p.user_id = auth.uid() and t.counted group by 1
  ) s on s.id = j.id
  where j.user_id = auth.uid()
$$;

-- The caller's free money.
create function private.no_job_yet() returns bigint
language sql stable set search_path = '' as $$
  select (
    coalesce((
      select sum(private.account_balance(a.id) + case when a.kind = 'card' then private.carried_debt(a.id) else 0 end)
      from public.accounts a where a.user_id = auth.uid() and not private.is_tracked(a.kind)
    ), 0)
    - coalesce((select sum(greatest(0, v.available)) from private.jobs_available() v), 0)
  )::bigint
$$;

------------------------------------------------------------------------------------------------------
-- One writer at a time per user, so two devices can't both spend the same free money.
------------------------------------------------------------------------------------------------------

create function private.lock_ledger() returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('ledger ' || auth.uid(), 0)) where auth.uid() is not null
$$;

create function private.lock_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then perform private.lock_ledger(); end if;
  return null;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts', 'balance_snapshots', 'jobs', 'assignments', 'import_batches', 'transactions', 'transaction_splits',
    'merchant_rules', 'checkins', 'promises'
  ] loop
    execute format(
      'create trigger a_lock before insert or update or delete on public.%I
       for each statement execute function private.lock_before_write()', t);
  end loop;
end
$$;

------------------------------------------------------------------------------------------------------
-- Rules checked as each row is written
------------------------------------------------------------------------------------------------------

-- Sets `counted` and `source`, keeps archived accounts closed, and limits what an AI may set.
create function private.prepare_transaction() returns trigger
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
    elsif new.source = 'ai' then
      raise exception 'not_allowed';
    end if;
  elsif new.date <> old.date and new.date = account.start_date then
    new.counted := false;
  end if;
  -- On the start date itself the user may say it wasn't in the starting balance.
  if new.date <> account.start_date then new.counted := new.date > account.start_date; end if;
  return new;
end
$$;
create trigger b_prepare before insert on public.transactions
  for each row execute function private.prepare_transaction();

-- Whether a row is only being recounted because its account's start date moved. That can be tens of
-- thousands of rows, and `counted` matters to none of the rules on a row. It does to the balance of an
-- archived account, which the change to the account checks once. Supabase's API can't update from inside a
-- trigger. Someone able to send SQL could, from a trigger on a temporary table, and so set `counted` freely.
create function private.is_recount(was public.transactions, row_now public.transactions) returns boolean
language sql stable set search_path = '' as $$
  select pg_trigger_depth() > 0 and to_jsonb(was) - 'counted' = to_jsonb(row_now) - 'counted'
$$;
create trigger b_prepare_update before update on public.transactions
  for each row when (not private.is_recount(old, new)) execute function private.prepare_transaction();

-- An AI can't choose a split's id. A person needs to: undoing puts a split back under the one it had.
create function private.prepare_split() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.is_ai() then new.id := gen_random_uuid(); end if;
  return new;
end
$$;
create trigger b_prepare before insert on public.transaction_splits
  for each row execute function private.prepare_split();

create function private.recount_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.transactions t set counted = t.date > new.start_date
  where t.user_id = new.user_id and t.account_id = new.id and t.counted is distinct from (t.date > new.start_date);
  return null;
end
$$;
create trigger b_recount after update on public.accounts
  for each row when (old.start_date is distinct from new.start_date) execute function private.recount_history();

-- The same rule as canAssign in core, once per statement. It runs after the statement, because rows
-- written by another part of the same statement can't be checked any earlier.
create function private.check_assignment() returns trigger
language plpgsql set search_path = '' as $$
declare
  named bigint;
  found_jobs bigint;
  overdrawn boolean;
  newly_held bigint;
  free bigint := 0;
begin
  -- Rows still waiting for their check can say anything, so check them before believing any figure.
  perform private.settle();
  -- Only what lifts a job above zero is newly held.
  select count(*), count(v.job_id), bool_or(m.taken and v.available < 0),
    sum(greatest(0, v.available) - greatest(0, v.available - m.change))
  into named, found_jobs, overdrawn, newly_held
  from (
    select x.job_id, sum(x.change) as change, bool_or(x.change < 0) as taken
    from (
      select a.from_job_id as job_id, -a.amount as change from added a
      union all
      select a.to_job_id, a.amount from added a
    ) x
    where x.job_id is not null group by 1
  ) m
  left join private.jobs_available() v on v.job_id = m.job_id;
  if named = 0 then return null; end if;
  if newly_held > 0 then free := private.no_job_yet(); end if;
  -- If access ended before either read, it saw no rows and its figure means nothing.
  perform private.require_sight(auth.uid());
  if found_jobs <> named then raise exception 'not_found'; end if;
  if (overdrawn or free < 0) is not false then raise exception 'not_enough_money'; end if;
  return null;
end
$$;
create trigger b_check after insert on public.assignments
  referencing new table as added for each statement execute function private.check_assignment();

create function private.check_assignment_jobs() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select from unnest(array[new.from_job_id, new.to_job_id]) named
    where named is not null and not exists (select from public.jobs j where j.user_id = new.user_id and j.id = named)
  ) then
    raise exception 'not_found';
  end if;
  return new;
end
$$;
create trigger b_jobs before insert on public.assignments
  for each row execute function private.check_assignment_jobs();

create function private.check_job() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.account_id is not null and not exists (
    select from public.accounts a where a.user_id = new.user_id and a.id = new.account_id and a.kind in ('card', 'loan')
  ) then
    raise exception 'invalid';
  end if;
  return new;
end
$$;
create trigger b_check before insert on public.jobs
  for each row execute function private.check_job();

-- The amount off the debt plus a card's new charges, which are paid first: payNeeded in core.
-- Worked out here because a made-up figure could make a promise count as kept.
create function private.prepare_promise() returns trigger
language plpgsql set search_path = '' as $$
declare
  account_kind text;
  new_charges bigint := 0;
begin
  if new.kind <> 'pay_debt' then return new; end if;
  select a.kind into account_kind from public.accounts a where a.user_id = new.user_id and a.id = new.account_id;
  if account_kind is null or account_kind not in ('card', 'loan') then raise exception 'invalid'; end if;
  perform private.settle();
  if account_kind = 'card' then
    new_charges := -private.account_balance(new.account_id) - private.carried_debt(new.account_id);
    -- greatest() would turn a balance that can't be seen into no charges.
    if new_charges is null then raise exception 'not_found'; end if;
  end if;
  new.pay_told := new.amount + greatest(0, new_charges);
  return new;
end
$$;
create trigger b_prepare before insert on public.promises
  for each row execute function private.prepare_promise();

-- A result is settled once. After that the user may only overrule a miss, and the app's number stays.
create function private.check_promise_result() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.result <> 'open' then raise exception 'already_settled'; end if;
    return old;
  end if;
  if old.result = 'open' then
    -- The furthest ahead any timezone can be. finish_checkin checks the user's own date.
    if new.result <> 'open' and (now() at time zone 'UTC')::date + 1 - old.made_on < 4 then
      raise exception 'too_soon';
    end if;
  elsif not (old.result = 'missed' and old.decided_by = 'app' and new.result = 'kept' and new.decided_by = 'user'
    and new.actual is not distinct from old.actual) then
    raise exception 'already_settled';
  end if;
  return new;
end
$$;
create trigger b_check before update or delete on public.promises
  for each row execute function private.check_promise_result();

create function private.finish() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.finished_on is not null then raise exception 'already_finished'; end if;
  if new.finished_on is not null then
    perform private.settle();
    new.finished_at := now();
    new.unassigned_at_finish := private.no_job_yet();
  end if;
  return new;
end
$$;
create trigger b_finish before insert or update on public.checkins
  for each row execute function private.finish();

create function private.mark_undone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.undone_at is not null then raise exception 'already_undone'; end if;
  new.undone_at := now();
  return new;
end
$$;
create trigger b_mark before update on public.agent_actions
  for each row execute function private.mark_undone();

------------------------------------------------------------------------------------------------------
-- Rules checked once all rows of a call are in
------------------------------------------------------------------------------------------------------

-- The splits of one row: they add up to it, none runs the other way, and the part that moves carried
-- debt never touches a job. `p_jobs` is the most that may name a job; `p_debt_job_of`, when set, is
-- the card whose debt job is the only one allowed.
create function private.check_splits(p_txn public.transactions, p_jobs bigint, p_debt_job_of uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  s record;
begin
  select count(*) as rows, sum(p.amount) as total,
    coalesce(bool_or(p.amount <> 0 and (p.amount > 0) <> (p_txn.amount > 0)), false) as wrong_way,
    coalesce(abs(sum(p.amount) filter (where p.job_id is not null)), 0) as in_jobs,
    coalesce(bool_or(p.job_id is not null and (j.kind = 'debt' and j.account_id = p_debt_job_of) is not true), false)
      as other_job
  into s
  from public.transaction_splits p left join public.jobs j on j.user_id = p.user_id and j.id = p.job_id
  where p.user_id = p_txn.user_id and p.transaction_id = p_txn.id;
  if s.rows > 100 then raise exception 'too_many_splits'; end if;
  if s.rows = 0 or s.total <> p_txn.amount or s.wrong_way then raise exception 'splits_do_not_match'; end if;
  if s.in_jobs > p_jobs or (p_debt_job_of is not null and s.other_job) then raise exception 'job_not_allowed'; end if;
end
$$;

-- Two rows, two accounts, opposite amounts. The money-in row has no splits. The money-out row may name
-- a job only where the money is really spent: any other job split would raise free money from nothing.
create function private.check_transfer(p_user uuid, p_transfer uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  money_out public.transactions;
  money_in public.transactions;
  out_kind text;
  in_kind text;
  row_count bigint;
begin
  select count(*) into row_count from public.transactions t where t.user_id = p_user and t.transfer_id = p_transfer;
  if row_count = 0 then return; end if;
  select t.* into money_out from public.transactions t
    where t.user_id = p_user and t.transfer_id = p_transfer and t.amount < 0;
  select t.* into money_in from public.transactions t
    where t.user_id = p_user and t.transfer_id = p_transfer and t.amount > 0;
  if row_count <> 2 or money_out.id is null or money_in.id is null
    or money_in.amount <> -money_out.amount or money_in.account_id = money_out.account_id
    or exists (select from public.transaction_splits p where p.user_id = p_user and p.transaction_id = money_in.id) then
    raise exception 'invalid_transfer';
  end if;
  select a.kind into out_kind from public.accounts a where a.user_id = p_user and a.id = money_out.account_id;
  select a.kind into in_kind from public.accounts a where a.user_id = p_user and a.id = money_in.account_id;
  if out_kind is null or in_kind is null then raise exception 'not_found'; end if;
  if (out_kind <> 'card' and money_out.debt_portion <> 0) or (in_kind <> 'card' and money_in.debt_portion <> 0) then
    raise exception 'invalid_debt_part';
  end if;
  perform private.check_splits(
    money_out,
    case
      when private.is_tracked(out_kind) then 0
      when private.is_tracked(in_kind) then abs(money_out.amount) - abs(money_out.debt_portion)
      when in_kind = 'card' and out_kind <> 'card' then money_in.debt_portion
      else 0
    end,
    case when in_kind = 'card' then money_in.account_id end
  );
end
$$;

create function private.check_entry(p_user uuid, p_txn uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  txn public.transactions;
  account_kind text;
begin
  select t.* into txn from public.transactions t where t.user_id = p_user and t.id = p_txn;
  if not found then return; end if;
  if txn.transfer_id is not null then
    perform private.check_transfer(p_user, txn.transfer_id);
    return;
  end if;
  select a.kind into account_kind from public.accounts a where a.user_id = p_user and a.id = txn.account_id;
  if account_kind is null then raise exception 'not_found'; end if;
  -- Only a refund or a payment: a purchase never moves carried debt.
  if txn.debt_portion <> 0 and (account_kind <> 'card' or txn.amount < 0) then raise exception 'invalid_debt_part'; end if;
  perform private.check_splits(
    txn, case when private.is_tracked(account_kind) then 0 else abs(txn.amount) - txn.debt_portion end, null);
end
$$;

create function private.check_archived(p_user uuid, p_account uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if exists (select from public.accounts a where a.user_id = p_user and a.id = p_account and a.archived)
    and private.account_balance(p_account) is distinct from 0 then
    raise exception 'balance_not_zero';
  end if;
end
$$;

-- On Postgres 17 these run with the role and token in force at COMMIT, which need not be the ones that made
-- the change. Row security may then hide the rows, and a check that sees none would find nothing wrong. So
-- each ends here, and refuses if the caller could not see this user's rows. It comes last because access
-- can end at any moment but not come back: if it is there now, it was there for the check.
create function private.require_sight(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if row_security_active('public.transactions')
    and (auth.uid() is distinct from p_user or not private.can_read()) then
    raise exception 'not_allowed';
  end if;
end
$$;

-- Deleting a user in Supabase Auth deletes their rows here, and on Postgres 17 these triggers then run as
-- Auth's own role, which can't read our tables. With the user gone there is nothing left to check. Only
-- that role and the owner can read auth.users, so no caller of the API can get past a check this way.
create function private.check_transaction_after() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if has_table_privilege('auth.users', 'select') then
      if not exists (select from auth.users u where u.id = old.user_id) then return null; end if;
    end if;
  else
    perform private.check_entry(new.user_id, new.id);
    perform private.check_archived(new.user_id, new.account_id);
  end if;
  if tg_op <> 'INSERT' then
    if old.transfer_id is not null then perform private.check_transfer(old.user_id, old.transfer_id); end if;
    perform private.check_archived(old.user_id, old.account_id);
  end if;
  perform private.require_sight(coalesce(new.user_id, old.user_id));
  return null;
end
$$;
create constraint trigger c_check after insert or delete on public.transactions
  deferrable initially deferred for each row execute function private.check_transaction_after();
create constraint trigger c_check_update after update on public.transactions
  deferrable initially deferred for each row when (not private.is_recount(old, new))
  execute function private.check_transaction_after();

-- One statement can add many splits to a transaction, and checking it once is enough. The one with the
-- lowest id does it, out of those the same command added (same xmin and cmin): their checks are queued
-- and run together, so it can't have had its turn already. A split deleted since leaves it to the others,
-- or to its own delete. xmax is only set after a rolled-back delete, which makes cmin unreliable.
create function private.checks_for_others(p_split uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.transaction_splits me
    where me.id = p_split and (me.xmax <> '0' or not exists (
      select from public.transaction_splits other
      where other.user_id = me.user_id and other.transaction_id = me.transaction_id
        and other.xmin = me.xmin and other.cmin = me.cmin and other.xmax = '0' and other.id < me.id
    ))
  )
$$;

create function private.check_split_after() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if has_table_privilege('auth.users', 'select') then
      if not exists (select from auth.users u where u.id = old.user_id) then return null; end if;
    end if;
    perform private.check_entry(old.user_id, old.transaction_id);
  elsif tg_op = 'UPDATE' or private.checks_for_others(new.id) then
    perform private.check_entry(new.user_id, new.transaction_id);
  end if;
  perform private.require_sight(coalesce(new.user_id, old.user_id));
  return null;
end
$$;
create constraint trigger c_check after insert or update or delete on public.transaction_splits
  deferrable initially deferred for each row execute function private.check_split_after();

create function private.check_account_after() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.check_archived(new.user_id, new.id);
  perform private.require_sight(new.user_id);
  return null;
end
$$;
create constraint trigger c_check after insert or update on public.accounts
  deferrable initially deferred for each row when (new.archived) execute function private.check_account_after();

create function private.check_snapshot_after() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if has_table_privilege('auth.users', 'select') then
      if not exists (select from auth.users u where u.id = old.user_id) then return null; end if;
    end if;
    perform private.check_archived(old.user_id, old.account_id);
  else
    perform private.check_archived(new.user_id, new.account_id);
  end if;
  perform private.require_sight(coalesce(new.user_id, old.user_id));
  return null;
end
$$;
create constraint trigger c_check after insert or update or delete on public.balance_snapshots
  deferrable initially deferred for each row execute function private.check_snapshot_after();

------------------------------------------------------------------------------------------------------
-- The AI log. Runs with the owner's rights, because no caller may write to agent_actions.
------------------------------------------------------------------------------------------------------

-- A client can choose its own time zone and formats, and they change how to_jsonb writes a value. Undo
-- compares what is logged here with the row as it is then, so both fix every one of them.
create function private.log_ai_write() returns trigger
language plpgsql security definer set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
begin
  if not private.is_ai() then return null; end if;
  insert into public.agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
  select
    auth.uid(),
    -- One API call is one database transaction, so its number and start time name the call.
    md5(pg_current_xact_id()::text || ' ' || extract(epoch from now())::text)::uuid,
    g.client_id, g.client_name, tg_table_name, coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  from public.agent_grants g
  where g.user_id = auth.uid() and g.client_id = auth.jwt() ->> 'client_id' and g.revoked_at is null;
  if not found then raise exception 'not_allowed'; end if;
  return null;
end
$$;

do $$
declare
  t text;
begin
  foreach t in array array['jobs', 'assignments', 'transactions', 'transaction_splits', 'promises'] loop
    execute format(
      'create trigger d_log after insert or update or delete on public.%I
       for each row execute function private.log_ai_write()', t);
  end loop;
end
$$;

------------------------------------------------------------------------------------------------------
-- Shared by the functions below
------------------------------------------------------------------------------------------------------

-- Every function that writes starts here: who may call it, then one at a time.
create function private.begin_write(p_person_only boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if not private.can_edit() or (p_person_only and not private.is_person()) then
    raise exception 'not_allowed';
  end if;
  perform private.lock_ledger();
end
$$;

-- Runs the end-of-call checks now: at the end of a function, so the caller gets the error from it, and
-- before any rule reads a balance, because until then the rows behind it may not add up. It also refuses if
-- access has ended, so no function reports success after its reads or updates found nothing.
create function private.settle() returns void
language plpgsql set search_path = '' as $$
begin
  set constraints all immediate;
  set constraints all deferred;
  perform private.require_sight(auth.uid());
end
$$;

create function private.check_key(p_key text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_key is null or length(p_key) not between 1 and 200 then raise exception 'invalid'; end if;
end
$$;

-- The rows an earlier call with this key made, in order, or null when the key is new.
-- Row n of a call is stored under "key#n".
create function private.rows_for_key(p_key text, p_hash text, p_count bigint) returns uuid[]
language plpgsql stable set search_path = '' as $$
declare
  ids uuid[];
  same boolean;
begin
  select array_agg(t.id order by n), bool_and(t.key_hash is not distinct from p_hash) into ids, same
  from generate_series(1, greatest(p_count, 1)) n
  join public.transactions t on t.user_id = auth.uid() and t.key = p_key || '#' || n;
  if not same then raise exception 'key_reused'; end if;
  return ids;
end
$$;

-- Replaces a transaction's splits, leaving them alone when nothing would change.
create function private.put_splits(p_txn uuid, p_splits jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  current jsonb;
  wanted jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]') into current
  from public.transaction_splits p where p.user_id = auth.uid() and p.transaction_id = p_txn;
  select coalesce(jsonb_agg(jsonb_build_array(s.job_id, s.amount) order by s.job_id, s.amount), '[]') into wanted
  from jsonb_to_recordset(p_splits) s(job_id uuid, amount bigint);
  if current = wanted then return; end if;
  delete from public.transaction_splits p where p.user_id = auth.uid() and p.transaction_id = p_txn;
  insert into public.transaction_splits (transaction_id, job_id, amount)
  select p_txn, s.job_id, s.amount from jsonb_to_recordset(p_splits) s(job_id uuid, amount bigint);
end
$$;

create function private.no_job_split(p_amount bigint) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_array(jsonb_build_object('job_id', null, 'amount', p_amount))
$$;

-- Turns half of a transfer back into an ordinary transaction that needs confirming.
create function private.unlink(p_txn uuid) returns void
language plpgsql set search_path = '' as $$
declare
  row_amount bigint;
begin
  update public.transactions t set transfer_id = null, debt_portion = 0, confirmed = false
  where t.user_id = auth.uid() and t.id = p_txn returning t.amount into row_amount;
  perform private.put_splits(p_txn, private.no_job_split(row_amount));
end
$$;

------------------------------------------------------------------------------------------------------
-- What the app and the AI server call
------------------------------------------------------------------------------------------------------

-- 'person', 'edit', 'read', or null for no access. Without access every table looks empty, which is not
-- the same as having no money, so a reader asks this too.
create function public.my_access() returns text
language sql stable set search_path = '' as $$
  select case when private.is_person() then 'person' else private.ai_access() end
$$;

create function public.assign_money(p_from_job_id uuid, p_to_job_id uuid, p_amount bigint, p_date date, p_key text)
returns public.assignments
language plpgsql set search_path = '' as $$
declare
  result public.assignments;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  select a.* into result from public.assignments a where a.user_id = auth.uid() and a.key = p_key;
  if found then
    if (result.from_job_id, result.to_job_id, result.amount, result.date)
      is distinct from (p_from_job_id, p_to_job_id, p_amount, p_date) then
      raise exception 'key_reused';
    end if;
    return result;
  end if;
  insert into public.assignments (from_job_id, to_job_id, amount, date, key)
  values (p_from_job_id, p_to_job_id, p_amount, p_date, p_key) returning * into result;
  return result;
end
$$;

-- Ordinary transactions with their splits. Without splits, a row has no job yet.
create function public.add_transactions(p_rows jsonb, p_key text) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  hash text := md5(p_rows::text);
  ids uuid[];
  new_id uuid;
  r record;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'invalid'; end if;
  ids := private.rows_for_key(p_key, hash, jsonb_array_length(p_rows));
  if ids is not null then return ids; end if;

  for r in
    select x.*, e.n
    from jsonb_array_elements(p_rows) with ordinality e(value, n),
      jsonb_to_record(e.value) x(account_id uuid, date date, amount bigint, description text, merchant text,
        confirmed boolean, counted boolean, debt_portion bigint, splits jsonb)
    order by e.n
  loop
    insert into public.transactions
      (account_id, date, amount, description, merchant, confirmed, counted, debt_portion, source, key, key_hash)
    values (r.account_id, r.date, r.amount, coalesce(r.description, ''), coalesce(r.merchant, ''),
      coalesce(r.confirmed, false), coalesce(r.counted, false), coalesce(r.debt_portion, 0),
      case when private.is_ai() then 'ai' else 'manual' end, p_key || '#' || r.n, hash)
    returning id into new_id;
    perform private.put_splits(new_id, coalesce(r.splits, private.no_job_split(r.amount)));
    ids := ids || new_id;
  end loop;
  perform private.settle();
  return ids;
end
$$;

-- Changes the given fields together. Fields left out stay as they are.
create function public.update_transaction(p_id uuid, p_patch jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(true);
  if p_patch - array['date', 'amount', 'description', 'merchant', 'confirmed', 'counted', 'debt_portion', 'splits'] <> '{}' then
    raise exception 'invalid';
  end if;
  update public.transactions t set
    date = case when p_patch ? 'date' then (p_patch ->> 'date')::date else t.date end,
    amount = case when p_patch ? 'amount' then (p_patch ->> 'amount')::bigint else t.amount end,
    description = case when p_patch ? 'description' then p_patch ->> 'description' else t.description end,
    merchant = case when p_patch ? 'merchant' then p_patch ->> 'merchant' else t.merchant end,
    confirmed = case when p_patch ? 'confirmed' then (p_patch ->> 'confirmed')::boolean else t.confirmed end,
    debt_portion = case when p_patch ? 'debt_portion' then (p_patch ->> 'debt_portion')::bigint else t.debt_portion end
  where t.user_id = auth.uid() and t.id = p_id;
  if not found then raise exception 'not_found'; end if;
  -- After the date, because moving a row to the start date makes it history unless the user says otherwise.
  if p_patch ? 'counted' then
    update public.transactions t set counted = (p_patch ->> 'counted')::boolean
    where t.user_id = auth.uid() and t.id = p_id;
  end if;
  if p_patch ? 'splits' then perform private.put_splits(p_id, p_patch -> 'splits'); end if;
  perform private.settle();
end
$$;

-- `p_confirmed` null leaves that as it is.
create function public.save_splits(p_transaction_id uuid, p_splits jsonb, p_confirmed boolean) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(false);
  if not exists (select from public.transactions t where t.user_id = auth.uid() and t.id = p_transaction_id) then
    raise exception 'not_found';
  end if;
  perform private.put_splits(p_transaction_id, p_splits);
  update public.transactions t set confirmed = p_confirmed
  where t.user_id = auth.uid() and t.id = p_transaction_id and t.confirmed <> p_confirmed;
  perform private.settle();
end
$$;

-- A new transfer. `p_amount` is positive; `p_splits` belong to the money-out row.
create function public.create_transfer(
  p_from_account_id uuid, p_to_account_id uuid, p_amount bigint, p_date date, p_description text,
  p_from_debt_portion bigint, p_to_debt_portion bigint, p_splits jsonb, p_key text
) returns uuid
language plpgsql set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_from_account_id, p_to_account_id, p_amount, p_date, p_description,
    p_from_debt_portion, p_to_debt_portion, p_splits)::text);
  ids uuid[];
  transfer uuid := gen_random_uuid();
  money_out uuid;
  row_source text := case when private.is_ai() then 'ai' else 'manual' end;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  ids := private.rows_for_key(p_key, hash, 2);
  if ids is not null then
    select t.transfer_id into transfer from public.transactions t where t.user_id = auth.uid() and t.id = ids[1];
    -- Unlinked since, so there is no transfer to return and making another would double it.
    if transfer is null then raise exception 'changed_since'; end if;
    return transfer;
  end if;

  insert into public.transactions
    (account_id, date, amount, description, merchant, confirmed, transfer_id, debt_portion, source, key, key_hash)
  values (p_from_account_id, p_date, -p_amount, p_description, p_description, true, transfer, p_from_debt_portion,
    row_source, p_key || '#1', hash)
  returning id into money_out;
  insert into public.transactions
    (account_id, date, amount, description, merchant, confirmed, transfer_id, debt_portion, source, key, key_hash)
  values (p_to_account_id, p_date, p_amount, p_description, p_description, true, transfer, p_to_debt_portion,
    row_source, p_key || '#2', hash);
  perform private.put_splits(money_out, coalesce(p_splits, private.no_job_split(-p_amount)));
  perform private.settle();
  return transfer;
end
$$;

-- Joins two existing rows. Linking the same two again only updates the debt portions and splits.
create function public.link_transfer(
  p_out_id uuid, p_in_id uuid, p_out_debt_portion bigint, p_in_debt_portion bigint, p_splits jsonb
) returns uuid
language plpgsql set search_path = '' as $$
declare
  money_out public.transactions;
  money_in public.transactions;
  transfer uuid;
begin
  perform private.begin_write(true);
  select t.* into money_out from public.transactions t where t.user_id = auth.uid() and t.id = p_out_id;
  select t.* into money_in from public.transactions t where t.user_id = auth.uid() and t.id = p_in_id;
  if money_out.id is null or money_in.id is null then raise exception 'not_found'; end if;
  if money_out.transfer_id is distinct from money_in.transfer_id then raise exception 'invalid_transfer'; end if;
  transfer := coalesce(money_out.transfer_id, gen_random_uuid());
  update public.transactions t set transfer_id = transfer, confirmed = true,
    debt_portion = case when t.id = p_out_id then p_out_debt_portion else p_in_debt_portion end
  where t.user_id = auth.uid() and t.id in (p_out_id, p_in_id);
  perform private.put_splits(p_in_id, '[]');
  perform private.put_splits(p_out_id, coalesce(p_splits, private.no_job_split(money_out.amount)));
  perform private.settle();
  return transfer;
end
$$;

-- Removes both rows of a transfer, or keeps them as two ordinary ones.
create function public.remove_transfer(p_transfer_id uuid, p_keep_rows boolean) returns void
language plpgsql set search_path = '' as $$
declare
  ids uuid[];
begin
  perform private.begin_write(true);
  select array_agg(t.id) into ids from public.transactions t
  where t.user_id = auth.uid() and t.transfer_id = p_transfer_id;
  if ids is null then raise exception 'not_found'; end if;
  if p_keep_rows then
    perform private.unlink(id) from unnest(ids) id;
  else
    delete from public.transactions t where t.user_id = auth.uid() and t.id = any (ids);
  end if;
  perform private.settle();
end
$$;

-- All or nothing. Rows already there are skipped. A merchant rule picks the job; the user still confirms it.
create function public.import_transactions(p_account_id uuid, p_rows jsonb, p_map jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  batch uuid;
  added bigint;
  tracked boolean;
begin
  perform private.begin_write(true);
  update public.accounts a set csv_map = p_map where a.user_id = auth.uid() and a.id = p_account_id
  returning private.is_tracked(a.kind) into tracked;
  if not found then raise exception 'not_found'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
    or exists (select from jsonb_array_elements(p_rows) e where e ->> 'fingerprint' is null) then
    raise exception 'invalid';
  end if;

  insert into public.import_batches (account_id) values (p_account_id) returning id into batch;
  insert into public.transactions (account_id, date, amount, description, merchant, source, import_batch_id, fingerprint)
  select p_account_id, r.date, r.amount, r.description, r.merchant, 'csv', batch, r.fingerprint
  from jsonb_to_recordset(p_rows) r(date date, amount bigint, description text, merchant text, fingerprint text)
  on conflict (user_id, account_id, md5(fingerprint)) where fingerprint is not null do nothing;
  get diagnostics added = row_count;

  insert into public.transaction_splits (transaction_id, job_id, amount)
  select t.id, j.id, t.amount
  from public.transactions t
  left join public.merchant_rules m
    on m.user_id = t.user_id and md5(lower(m.merchant)) = md5(lower(t.merchant)) and not tracked
  left join public.jobs j on j.user_id = m.user_id and j.id = m.job_id and not j.archived
  where t.user_id = auth.uid() and t.import_batch_id = batch;
  perform private.settle();
  return jsonb_build_object('batch_id', batch, 'added', added);
end
$$;

create function public.undo_import(p_batch_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(true);
  if not exists (select from public.import_batches b where b.user_id = auth.uid() and b.id = p_batch_id) then
    raise exception 'not_found';
  end if;
  -- The other half of a transfer stays, as an ordinary transaction.
  perform private.unlink(other.id)
  from public.transactions t
  join public.transactions other on other.user_id = t.user_id and other.transfer_id = t.transfer_id and other.id <> t.id
  where t.user_id = auth.uid() and t.import_batch_id = p_batch_id
    and other.import_batch_id is distinct from p_batch_id;
  delete from public.transactions t where t.user_id = auth.uid() and t.import_batch_id = p_batch_id;
  delete from public.import_batches b where b.user_id = auth.uid() and b.id = p_batch_id;
  perform private.settle();
end
$$;

-- `p_settled`: promise_id, result, actual, decided_by. `p_next`: kind, account_id, job_id, amount, text.
create function public.finish_checkin(p_due_date date, p_finished_on date, p_settled jsonb, p_next jsonb, p_key text)
returns public.checkins
language plpgsql set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_due_date, p_finished_on, p_settled, p_next)::text);
  result public.checkins;
  promise public.promises;
begin
  perform private.begin_write(true);
  perform private.check_key(p_key);
  if p_finished_on is null then raise exception 'invalid'; end if;
  select c.* into result from public.checkins c where c.user_id = auth.uid() and c.key = p_key;
  if found then
    if result.key_hash is distinct from hash then raise exception 'key_reused'; end if;
    return result;
  end if;

  insert into public.checkins as c (due_date, finished_on, key, key_hash) values (p_due_date, p_finished_on, p_key, hash)
  on conflict (user_id, due_date) do update
    set finished_on = excluded.finished_on, key = excluded.key, key_hash = excluded.key_hash
  returning c.* into result;

  select p.* into promise from public.promises p where p.user_id = auth.uid() and p.result = 'open';
  if p_settled is not null then
    if promise.id is null or promise.id is distinct from (p_settled ->> 'promise_id')::uuid then
      raise exception 'changed_since';
    end if;
    if p_finished_on - promise.made_on < 4 then raise exception 'too_soon'; end if;
    if coalesce(p_settled ->> 'result', 'open') not in ('kept', 'missed') then raise exception 'invalid'; end if;
    update public.promises p set result = p_settled ->> 'result', actual = (p_settled ->> 'actual')::bigint,
      decided_by = p_settled ->> 'decided_by'
    where p.user_id = auth.uid() and p.id = promise.id;
  elsif p_next is not null and promise.id is not null then
    raise exception 'promise_open';
  end if;
  if p_next is not null then
    insert into public.promises (kind, account_id, job_id, amount, text, made_on)
    select n.kind, n.account_id, n.job_id, n.amount, n.text, p_finished_on
    from jsonb_to_record(p_next) n(kind text, account_id uuid, job_id uuid, amount bigint, text text);
  end if;
  return result;
end
$$;

-- Undoes everything one AI call wrote, or nothing. Each row must still be as the AI left it.
create function public.undo_agent_action(p_call_id uuid) returns void
language plpgsql set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
declare
  r record;
  current jsonb;
  changed bigint;
begin
  perform private.begin_write(true);
  if not exists (select from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id) then
    raise exception 'not_found';
  end if;
  if exists (
    select from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id and a.undone_at is not null
  ) then
    return;
  end if;

  for r in
    select a.table_name, a.row_id, (array_agg(a.after order by a.id desc))[1] as left_as
    from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id group by 1, 2
  loop
    execute format('select to_jsonb(t) from public.%I t where t.user_id = auth.uid() and t.id = $1', r.table_name)
      into current using r.row_id;
    if current is distinct from r.left_as then raise exception 'changed_since'; end if;
  end loop;

  begin
    for r in
      select c.*, case
        when c.table_name = 'transaction_splits' then case when c.left_as is not null then 1 else 6 end
        when c.was is not null then 5
        when c.table_name = 'assignments' then 2
        when c.table_name = 'promises' then 3
        when c.table_name = 'transactions' then 4
        -- New jobs go last, once nothing from this call points at them.
        else 7
      end as step
      from (
        select a.table_name, a.row_id, (array_agg(a.before order by a.id))[1] as was,
          (array_agg(a.after order by a.id desc))[1] as left_as
        from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id group by 1, 2
      ) c
      where c.was is not null or c.left_as is not null
      order by step
    loop
      if r.table_name = 'transaction_splits' then
        if r.left_as is not null then
          delete from public.transaction_splits p where p.user_id = auth.uid() and p.id = r.row_id;
          get diagnostics changed = row_count;
          if changed <> 1 then raise exception 'cannot_undo'; end if;
        end if;
        if r.was is not null then
          insert into public.transaction_splits (id, transaction_id, job_id, amount)
          select s.id, s.transaction_id, s.job_id, s.amount
          from jsonb_populate_record(null::public.transaction_splits, r.was) s;
        end if;
      elsif r.table_name = 'transactions' and r.was is null then
        -- This call's own splits are gone by now. Any left were added since, and would go with the row.
        if exists (select from public.transaction_splits p where p.user_id = auth.uid() and p.transaction_id = r.row_id) then
          raise exception 'changed_since';
        end if;
        delete from public.transactions t where t.user_id = auth.uid() and t.id = r.row_id;
      elsif r.table_name = 'transactions' and r.left_as is not null then
        update public.transactions t set merchant = w.merchant, confirmed = w.confirmed
        from jsonb_populate_record(null::public.transactions, r.was) w
        where t.user_id = auth.uid() and t.id = r.row_id;
      elsif r.table_name = 'assignments' and r.was is null then
        delete from public.assignments a where a.user_id = auth.uid() and a.id = r.row_id;
      elsif r.table_name = 'promises' and r.was is null then
        delete from public.promises p where p.user_id = auth.uid() and p.id = r.row_id;
      elsif r.table_name = 'jobs' and r.was is null then
        delete from public.jobs j where j.user_id = auth.uid() and j.id = r.row_id;
      elsif r.table_name = 'jobs' and r.left_as is not null then
        update public.jobs j set name = w.name, target = w.target, due_date = w.due_date, repeat = w.repeat,
          archived = w.archived, paid_through = w.paid_through
        from jsonb_populate_record(null::public.jobs, r.was) w
        where j.user_id = auth.uid() and j.id = r.row_id;
      else
        raise exception 'cannot_undo';
      end if;
      get diagnostics changed = row_count;
      if changed <> 1 then raise exception 'cannot_undo'; end if;
    end loop;
    perform private.settle();
  exception when foreign_key_violation then
    raise exception 'in_use';
  end;
  update public.agent_actions a set undone_at = now() where a.user_id = auth.uid() and a.call_id = p_call_id;
end
$$;

------------------------------------------------------------------------------------------------------
-- Who may run them
------------------------------------------------------------------------------------------------------

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on all functions in schema public from public, anon, authenticated, service_role;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema private from public;
-- Trigger functions included: Postgres lets no one call those directly.
grant execute on all functions in schema private to authenticated;
revoke all on function private.log_ai_write() from authenticated;
