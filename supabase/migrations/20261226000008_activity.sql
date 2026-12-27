-- What the Activity screen needs: imports that can't happen twice, edits that can't quietly replace someone
-- else's, transfers changed on both sides at once, and suggestions that stay turned down.

------------------------------------------------------------------------------------------------------
-- An import carries a key, so that one whose answer was lost can be settled like every other write.
------------------------------------------------------------------------------------------------------

alter table public.import_batches
  add column key text check (length(key) between 1 and 250),
  -- What was first sent with the key.
  add column key_hash text check (length(key_hash) = 32),
  add unique (user_id, key);
grant insert (key, key_hash) on public.import_batches to authenticated;
create trigger a_settled before insert or update on public.import_batches
  for each row execute function private.refuse_settled();

-- As in 0004, and it now looks for imports too.
create or replace function private.find_saved() returns trigger
language plpgsql volatile set search_path = '' as $$
begin
  new.saved :=
    exists (select from public.accounts r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.jobs r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.assignments r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.promises r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.import_batches r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.checkins r where r.user_id = new.user_id and r.key = new.key)
    -- One call can add many transactions, each under the call's key and its number.
    or exists (
      select from public.transactions r
      where r.user_id = new.user_id and (r.key = new.key or regexp_replace(r.key, '#[0-9]+$', '') = new.key)
    );
  return new;
end
$$;

-- What the bank called a merchant, tidied, as the row arrived. The person can call it something else, but this is
-- what a rule has to match in the next file.
alter table public.transactions
  add column imported_as text check (length(imported_as) <= 1000),
  add constraint imported_as_for_imports check (imported_as is null or import_batch_id is not null);
grant insert (imported_as) on public.transactions to authenticated;

-- As in 0003, and the same key again returns the first import. Rules now fill in jobs for purchases only: money
-- in may be a refund, a payment or something else, so the person says what it is.
drop function public.import_transactions(uuid, jsonb, jsonb);
create function public.import_transactions(p_account_id uuid, p_rows jsonb, p_map jsonb, p_key text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_account_id, p_rows, p_map)::text);
  earlier record;
  batch uuid;
  added bigint;
  tracked boolean;
begin
  perform private.begin_write(true);
  perform private.check_key(p_key);
  select b.id, b.key_hash into earlier from public.import_batches b where b.user_id = auth.uid() and b.key = p_key;
  if found then
    if earlier.key_hash is distinct from hash then raise exception 'key_reused'; end if;
    return jsonb_build_object('batch_id', earlier.id, 'added', (
      select count(*) from public.transactions t where t.user_id = auth.uid() and t.import_batch_id = earlier.id
    ));
  end if;
  update public.accounts a set csv_map = p_map where a.user_id = auth.uid() and a.id = p_account_id
  returning private.is_tracked(a.kind) into tracked;
  if not found then raise exception 'not_found'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
    or exists (select from jsonb_array_elements(p_rows) e where e ->> 'fingerprint' is null) then
    raise exception 'invalid';
  end if;

  insert into public.import_batches (account_id, key, key_hash) values (p_account_id, p_key, hash) returning id into batch;
  insert into public.transactions (account_id, date, amount, description, merchant, imported_as, source, import_batch_id, fingerprint)
  select p_account_id, r.date, r.amount, r.description, r.merchant, r.merchant, 'csv', batch, r.fingerprint
  from jsonb_to_recordset(p_rows) r(date date, amount bigint, description text, merchant text, fingerprint text)
  on conflict (user_id, account_id, md5(fingerprint)) where fingerprint is not null do nothing;
  get diagnostics added = row_count;

  insert into public.transaction_splits (transaction_id, job_id, amount)
  select t.id, j.id, t.amount
  from public.transactions t
  left join public.merchant_rules m
    on m.user_id = t.user_id and md5(lower(m.merchant)) = md5(lower(t.merchant)) and not tracked and t.amount < 0
  left join public.jobs j on j.user_id = m.user_id and j.id = m.job_id and not j.archived
  where t.user_id = auth.uid() and t.import_batch_id = batch;
  perform private.settle();
  return jsonb_build_object('batch_id', batch, 'added', added);
end
$$;

-- As in 0003, and only while the import is as it was seen: the same rows, each unchanged. Left out, it isn't checked.
drop function public.undo_import(uuid);
create function public.undo_import(p_batch_id uuid, p_seen jsonb default null) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(true);
  if not exists (select from public.import_batches b where b.user_id = auth.uid() and b.id = p_batch_id) then
    raise exception 'not_found';
  end if;
  if p_seen is not null and exists (
    with now_there as (
      select t.id, t.date, t.amount, t.merchant, t.confirmed, t.counted, t.debt_portion, t.transfer_id, (
        select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]')
        from public.transaction_splits p where p.user_id = t.user_id and p.transaction_id = t.id
      ) as splits
      from public.transactions t where t.user_id = auth.uid() and t.import_batch_id = p_batch_id
    ), seen as (
      select s.id, s.date, s.amount, s.merchant, s.confirmed, s.counted, s.debt_portion, s.transfer_id, (
        select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]')
        from jsonb_to_recordset(s.splits) p(job_id uuid, amount bigint)
      ) as splits
      from jsonb_to_recordset(p_seen) s(id uuid, date date, amount bigint, merchant text, confirmed boolean, counted boolean,
        debt_portion bigint, transfer_id uuid, splits jsonb)
    )
    (select * from now_there except select * from seen) union all (select * from seen except select * from now_there)
  ) then
    raise exception 'figures_changed';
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

------------------------------------------------------------------------------------------------------
-- A corrected balance is marked. It is neither money in nor money out, and needs no job.
------------------------------------------------------------------------------------------------------

alter table public.transactions add column adjustment boolean not null default false;
grant insert (adjustment) on public.transactions to authenticated;

-- The mark takes a row out of money in and out, and out of what needs a job, so only correct_balance may set it.
-- It names the one row it is about to add in a setting that lasts no longer than that. Nothing in Supabase's API
-- can set one. Someone able to send SQL could, and all it would get them is a mark on a row of their own.
create function private.check_adjustment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.key is null or new.key is distinct from current_setting('ledger.correcting', true) then
    raise exception 'not_allowed';
  end if;
  return new;
end
$$;
create trigger a_adjustment before insert on public.transactions
  for each row when (new.adjustment) execute function private.check_adjustment();

-- As in 0004, and it now marks the row.
create or replace function public.correct_balance(p_account_id uuid, p_balance bigint, p_date date, p_key text) returns bigint
language plpgsql volatile set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_account_id, p_balance, p_date)::text);
  words constant text := 'Balance adjustment';
  account record;
  ids uuid[];
  current bigint;
  carried bigint;
  difference bigint;
  debt bigint;
  debt_part bigint := 0;
  new_id uuid;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  if p_balance is null or p_date is null then raise exception 'invalid'; end if;
  ids := private.rows_for_key(p_key, hash, 1);
  if ids is not null then
    return (select t.amount from public.transactions t where t.user_id = auth.uid() and t.id = ids[1]);
  end if;

  -- With no difference nothing is written, so nothing else would refuse a cancelled key.
  if exists (select from public.settled_keys s where s.user_id = auth.uid() and s.key = p_key and not s.saved) then
    raise exception 'cancelled';
  end if;

  select a.kind, a.start_date, a.archived into account
  from public.accounts a where a.user_id = auth.uid() and a.id = p_account_id;
  if not found then raise exception 'not_found'; end if;
  if account.archived then raise exception 'archived'; end if;
  -- A tracked account takes a newly entered balance instead. Before the start date a row would not count.
  if private.is_tracked(account.kind) or p_date < account.start_date then raise exception 'invalid'; end if;

  current := private.account_balance(p_account_id);
  if current is null then raise exception 'not_found'; end if;
  difference := p_balance - current;
  if difference <> 0 then
    if account.kind = 'card' and difference > 0 then
      carried := private.carried_debt(p_account_id);
      if carried is null then raise exception 'not_found'; end if;
      debt := least(carried, greatest(0, -current));
      debt_part := least(difference - least(difference, greatest(0, -current - debt)), debt);
    end if;
    perform set_config('ledger.correcting', p_key || '#1', true);
    insert into public.transactions
      (account_id, date, amount, description, merchant, confirmed, counted, debt_portion, source, key, key_hash, adjustment)
    values (p_account_id, p_date, difference, words, words, true, true, debt_part,
      case when private.is_ai() then 'ai' else 'manual' end, p_key || '#1', hash, true)
    returning id into new_id;
    perform set_config('ledger.correcting', '', true);
    perform private.put_splits(new_id, private.no_job_split(difference));
  end if;
  perform private.settle();
  if not private.can_edit() then raise exception 'not_allowed'; end if;
  return difference;
end
$$;

------------------------------------------------------------------------------------------------------
-- Changing rows only while they are as they were seen
------------------------------------------------------------------------------------------------------

-- Refuses with `changed_since` unless every row in `p_seen` is still exactly as given there. The caller must
-- have had its turn already (begin_write), so nothing can change between this and what it does next.
create function private.check_seen(p_seen jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  seen record;
  current public.transactions;
  parts jsonb;
  seen_parts jsonb;
begin
  if p_seen is null then return; end if;
  for seen in
    select * from jsonb_to_recordset(p_seen) s(id uuid, date date, amount bigint, description text, merchant text,
      confirmed boolean, counted boolean, debt_portion bigint, transfer_id uuid, splits jsonb)
  loop
    select t.* into current from public.transactions t where t.user_id = auth.uid() and t.id = seen.id;
    if not found then raise exception 'not_found'; end if;
    select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]') into parts
    from public.transaction_splits p where p.user_id = auth.uid() and p.transaction_id = seen.id;
    select coalesce(jsonb_agg(jsonb_build_array(s.job_id, s.amount) order by s.job_id, s.amount), '[]') into seen_parts
    from jsonb_to_recordset(seen.splits) s(job_id uuid, amount bigint);
    if (current.date, current.amount, current.description, current.merchant, current.confirmed, current.counted,
        current.debt_portion, current.transfer_id, parts)
      is distinct from (seen.date, seen.amount, seen.description, seen.merchant, seen.confirmed, seen.counted,
        seen.debt_portion, seen.transfer_id, seen_parts) then
      raise exception 'changed_since';
    end if;
  end loop;
end
$$;

-- A function with more arguments is a second function, and a call that leaves them out would fit both. So the
-- old ones go. Each is as in 0003, and takes the rows as they were seen; left out, they are not checked.
drop function public.update_transaction(uuid, jsonb);
create function public.update_transaction(p_id uuid, p_patch jsonb, p_seen jsonb default null) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(true);
  perform private.check_seen(p_seen);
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

drop function public.link_transfer(uuid, uuid, bigint, bigint, jsonb);
create function public.link_transfer(
  p_out_id uuid, p_in_id uuid, p_out_debt_portion bigint, p_in_debt_portion bigint, p_splits jsonb,
  p_seen jsonb default null
) returns uuid
language plpgsql set search_path = '' as $$
declare
  money_out public.transactions;
  money_in public.transactions;
  transfer uuid;
begin
  perform private.begin_write(true);
  perform private.check_seen(p_seen);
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

drop function public.remove_transfer(uuid, boolean);
create function public.remove_transfer(p_transfer_id uuid, p_keep_rows boolean, p_seen jsonb default null) returns void
language plpgsql set search_path = '' as $$
declare
  ids uuid[];
begin
  perform private.begin_write(true);
  perform private.check_seen(p_seen);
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

-- As in 0003. `p_counted` says whether it counts on the day either account starts, as for any other row.
drop function public.create_transfer(uuid, uuid, bigint, date, text, bigint, bigint, jsonb, text);
create function public.create_transfer(
  p_from_account_id uuid, p_to_account_id uuid, p_amount bigint, p_date date, p_description text,
  p_from_debt_portion bigint, p_to_debt_portion bigint, p_splits jsonb, p_key text,
  p_counted boolean default false
) returns uuid
language plpgsql set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_from_account_id, p_to_account_id, p_amount, p_date, p_description,
    p_from_debt_portion, p_to_debt_portion, p_splits, p_counted)::text);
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
    (account_id, date, amount, description, merchant, confirmed, counted, transfer_id, debt_portion, source, key, key_hash)
  values (p_from_account_id, p_date, -p_amount, p_description, p_description, true, coalesce(p_counted, false), transfer, p_from_debt_portion,
    row_source, p_key || '#1', hash)
  returning id into money_out;
  insert into public.transactions
    (account_id, date, amount, description, merchant, confirmed, counted, transfer_id, debt_portion, source, key, key_hash)
  values (p_to_account_id, p_date, p_amount, p_description, p_description, true, coalesce(p_counted, false), transfer, p_to_debt_portion,
    row_source, p_key || '#2', hash);
  perform private.put_splits(money_out, coalesce(p_splits, private.no_job_split(-p_amount)));
  perform private.settle();
  return transfer;
end
$$;

-- Deletes one ordinary row, given as it was seen. Half of a transfer is refused by the rules on transfers.
create function public.delete_transaction(p_seen jsonb) returns void
language plpgsql volatile set search_path = '' as $$
begin
  perform private.begin_write(true);
  if p_seen ->> 'id' is null then raise exception 'invalid'; end if;
  perform private.check_seen(jsonb_build_array(p_seen));
  delete from public.transactions t where t.user_id = auth.uid() and t.id = (p_seen ->> 'id')::uuid;
  perform private.settle();
end
$$;

-- Changes both rows of a transfer together. `p_patch` holds only what changes: date, amount (positive),
-- description, counted, out_debt_portion, in_debt_portion and splits, which belong to the money-out row.
create function public.update_transfer(p_transfer_id uuid, p_patch jsonb, p_seen jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  money_out uuid;
begin
  perform private.begin_write(true);
  if p_patch - array['date', 'amount', 'description', 'counted', 'out_debt_portion', 'in_debt_portion', 'splits'] <> '{}' then
    raise exception 'invalid';
  end if;
  perform private.check_seen(p_seen);
  select t.id into money_out from public.transactions t
  where t.user_id = auth.uid() and t.transfer_id = p_transfer_id and t.amount < 0;
  if not found then raise exception 'not_found'; end if;
  if p_patch ? 'amount' and (p_patch ->> 'amount')::bigint > 0 is not true then raise exception 'invalid_transfer'; end if;
  update public.transactions t set
    date = case when p_patch ? 'date' then (p_patch ->> 'date')::date else t.date end,
    amount = case when p_patch ? 'amount' then sign(t.amount) * (p_patch ->> 'amount')::bigint else t.amount end,
    description = case when p_patch ? 'description' then p_patch ->> 'description' else t.description end,
    merchant = case when p_patch ? 'description' then p_patch ->> 'description' else t.merchant end,
    debt_portion = case
      when t.id = money_out and p_patch ? 'out_debt_portion' then (p_patch ->> 'out_debt_portion')::bigint
      when t.id <> money_out and p_patch ? 'in_debt_portion' then (p_patch ->> 'in_debt_portion')::bigint
      else t.debt_portion end
  where t.user_id = auth.uid() and t.transfer_id = p_transfer_id;
  -- After the date, as for one row.
  if p_patch ? 'counted' then
    update public.transactions t set counted = (p_patch ->> 'counted')::boolean
    where t.user_id = auth.uid() and t.transfer_id = p_transfer_id;
  end if;
  if p_patch ? 'splits' then perform private.put_splits(money_out, p_patch -> 'splits'); end if;
  perform private.settle();
end
$$;

-- Gives many rows their jobs and marks them confirmed, all or none. `p_rows`: id, splits, debt_portion.
create function public.give_jobs(p_rows jsonb, p_seen jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  r record;
begin
  perform private.begin_write(true);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'invalid'; end if;
  perform private.check_seen(p_seen);
  for r in select * from jsonb_to_recordset(p_rows) x(id uuid, splits jsonb, debt_portion bigint) loop
    update public.transactions t set confirmed = true, debt_portion = coalesce(r.debt_portion, t.debt_portion)
    where t.user_id = auth.uid() and t.id = r.id;
    if not found then raise exception 'not_found'; end if;
    perform private.put_splits(r.id, r.splits);
  end loop;
  perform private.settle();
end
$$;

------------------------------------------------------------------------------------------------------
-- Suggestions the person turned down. Only they add or remove one.
------------------------------------------------------------------------------------------------------

create table public.dismissed_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('transfer', 'repeat')),
  -- Which one, as core/src/review.ts names it: the two rows of a transfer, or how often and to whom.
  about text not null check (length(about) between 1 and 1100),
  -- How much a repeating payment was, because a merchant can have more than one.
  amount bigint check (amount between 1 and 100000000000),
  created_at timestamptz not null default now(),
  constraint amount_for_repeats check ((amount is not null) = (kind = 'repeat'))
);
create unique index dismissed_suggestions_once on public.dismissed_suggestions (user_id, kind, md5(about), coalesce(amount, 0));
alter table public.dismissed_suggestions enable row level security;
revoke all on public.dismissed_suggestions from public, anon, authenticated, service_role;
grant select, insert (user_id, kind, about, amount), delete on public.dismissed_suggestions to authenticated;
create policy read_own on public.dismissed_suggestions for select to authenticated
  using (user_id = (select auth.uid()) and (select private.can_read()));
create policy person_writes on public.dismissed_suggestions for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_person()))
  with check (user_id = (select auth.uid()) and (select private.is_person()));
create trigger a_lock before insert or update or delete on public.dismissed_suggestions
  for each statement execute function private.lock_before_write();

-- Makes a repeating payment a bill and answers the suggestion, together, so that one suggestion can't become two
-- bills. `p_about` and `p_suggested` are the suggestion's own, whatever the person made of it. `p_rule` is the
-- merchant whose imports start with the bill from now on, if they asked for that. The same key again returns the
-- first bill.
create function public.accept_bill(
  p_name text, p_target bigint, p_due_date date, p_repeat text, p_about text, p_suggested bigint, p_rule text, p_key text
) returns uuid
language plpgsql volatile set search_path = '' as $$
declare
  bill public.jobs;
begin
  perform private.begin_write(true);
  perform private.check_key(p_key);
  select j.* into bill from public.jobs j where j.user_id = auth.uid() and j.key = p_key;
  if found then
    if (bill.name, bill.kind, bill.target, bill.due_date, bill.repeat)
      is distinct from (p_name, 'bill', p_target, p_due_date, p_repeat) then
      raise exception 'key_reused';
    end if;
    return bill.id;
  end if;
  -- As core/src/review.ts has it: within 10% it is the same payment, with its price drifting.
  if exists (
    select from public.dismissed_suggestions d
    where d.user_id = auth.uid() and d.kind = 'repeat' and d.about = p_about
      and d.amount * 10 <= p_suggested * 11 and p_suggested * 10 <= d.amount * 11
  ) then
    raise exception 'already_answered';
  end if;
  insert into public.jobs (name, kind, target, due_date, repeat, key)
  values (p_name, 'bill', p_target, p_due_date, p_repeat, p_key) returning * into bill;
  insert into public.dismissed_suggestions (kind, about, amount) values ('repeat', p_about, p_suggested);
  if p_rule is not null then
    update public.merchant_rules r set job_id = bill.id
    where r.user_id = auth.uid() and md5(lower(r.merchant)) = md5(lower(p_rule));
    if not found then insert into public.merchant_rules (merchant, job_id) values (p_rule, bill.id); end if;
  end if;
  perform private.settle();
  return bill.id;
end
$$;

------------------------------------------------------------------------------------------------------
-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
------------------------------------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'import_transactions(uuid, jsonb, jsonb, text)', 'update_transaction(uuid, jsonb, jsonb)',
    'link_transfer(uuid, uuid, bigint, bigint, jsonb, jsonb)', 'remove_transfer(uuid, boolean, jsonb)',
    'create_transfer(uuid, uuid, bigint, date, text, bigint, bigint, jsonb, text, boolean)',
    'delete_transaction(jsonb)', 'update_transfer(uuid, jsonb, jsonb)', 'give_jobs(jsonb, jsonb)',
    'undo_import(uuid, jsonb)', 'accept_bill(text, bigint, date, text, text, bigint, text, text)'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated, service_role';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end
$$;
revoke all on function private.check_seen(jsonb) from public;
grant execute on function private.check_seen(jsonb) to authenticated;
revoke all on function private.check_adjustment() from public;
grant execute on function private.check_adjustment() to authenticated;
