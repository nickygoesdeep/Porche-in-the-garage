-- Finding out what became of a write whose answer never arrived, without sending it again.
--
-- `settle_write` takes the same turn as every other write by the user, then looks for rows with the key.
-- If there are none the key is cancelled for good, and any row that turns up with it later is refused.
-- Whichever of the two gets its turn first, the other sees what it did:
--   the write first: `settle_write` waits for it to finish, then finds its rows, or finds that it failed;
--   `settle_write` first: the write waits, then `refuse_settled` finds the key and stops it.
-- Both look with a new statement after getting their turn, so under READ COMMITTED, which is what the API
-- uses, each sees everything committed before then. Neither function may be marked STABLE: that would make
-- it look at the moment its caller's statement began, which can be before it had its turn.

-- Adding an account carries a key too, so that it can be settled like everything else.
alter table public.accounts
  add column key text check (length(key) between 1 and 250),
  add unique (user_id, key);
grant insert (key) on public.accounts to authenticated;

-- The answer given for each key that was asked about. Nobody can change or delete one.
create table public.settled_keys (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (length(key) between 1 and 200),
  saved boolean not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.settled_keys enable row level security;
revoke all on public.settled_keys from public, anon, authenticated, service_role;
grant select, insert (key) on public.settled_keys to authenticated;
create policy read_own on public.settled_keys for select to authenticated
  using (user_id = (select auth.uid()) and (select private.can_read()));
create policy editors_add on public.settled_keys for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.can_edit()));

create trigger a_lock before insert or update or delete on public.settled_keys
  for each statement execute function private.lock_before_write();

-- Works out the answer itself, so that a row added straight to the table can't say anything untrue.
create function private.find_saved() returns trigger
language plpgsql volatile set search_path = '' as $$
begin
  new.saved :=
    exists (select from public.accounts r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.jobs r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.assignments r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.promises r where r.user_id = new.user_id and r.key = new.key)
    or exists (select from public.checkins r where r.user_id = new.user_id and r.key = new.key)
    -- One call can add many transactions, each under the call's key and its number.
    or exists (
      select from public.transactions r
      where r.user_id = new.user_id and (r.key = new.key or regexp_replace(r.key, '#[0-9]+$', '') = new.key)
    );
  return new;
end
$$;
create trigger b_find before insert on public.settled_keys
  for each row execute function private.find_saved();

create function private.refuse_settled() returns trigger
language plpgsql volatile set search_path = '' as $$
declare
  was_saved boolean;
begin
  if new.key is null or (tg_op = 'UPDATE' and new.key is not distinct from old.key) then return new; end if;
  -- If both the numbered key and the plain one were settled, a cancelled one decides.
  select bool_and(s.saved) into was_saved from public.settled_keys s
  where s.user_id = new.user_id
    and (s.key = new.key or (tg_table_name = 'transactions' and s.key = regexp_replace(new.key, '#[0-9]+$', '')));
  if not was_saved then raise exception 'cancelled'; end if;
  if was_saved then raise exception 'key_reused'; end if;
  return new;
end
$$;
do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'jobs', 'assignments', 'transactions', 'promises', 'checkins'] loop
    execute format(
      'create trigger a_settled before insert or update on public.%I
       for each row execute function private.refuse_settled()', t);
  end loop;
end
$$;

-- 'saved' or 'cancelled'. The same key always gets the same answer.
create function public.settle_write(p_key text) returns text
language plpgsql volatile set search_path = '' as $$
declare
  was_saved boolean;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  select s.saved into was_saved from public.settled_keys s where s.user_id = auth.uid() and s.key = p_key;
  if not found then
    insert into public.settled_keys (key) values (p_key) returning saved into was_saved;
  end if;
  if not private.can_edit() then raise exception 'not_allowed'; end if;
  return case when was_saved then 'saved' else 'cancelled' end;
end
$$;

-- Makes an everyday account or card hold `p_balance`, by adding the difference as one visible transaction
-- with no job. Returns the difference. The same sums as balanceCorrection in core/src/balances.ts: money
-- off a card pays its new charges first, then the old balance.
create function public.correct_balance(p_account_id uuid, p_balance bigint, p_date date, p_key text) returns bigint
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
    insert into public.transactions
      (account_id, date, amount, description, merchant, confirmed, counted, debt_portion, source, key, key_hash)
    values (p_account_id, p_date, difference, words, words, true, true, debt_part,
      case when private.is_ai() then 'ai' else 'manual' end, p_key || '#1', hash)
    returning id into new_id;
    perform private.put_splits(new_id, private.no_job_split(difference));
  end if;
  perform private.settle();
  if not private.can_edit() then raise exception 'not_allowed'; end if;
  return difference;
end
$$;

-- As before, and now also checks at the end that the caller could still edit. Splits that were put back as
-- they were, or an AI cut down to reading halfway, would otherwise be reported as saved.
create or replace function public.save_splits(p_transaction_id uuid, p_splits jsonb, p_confirmed boolean) returns void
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
  if not private.can_edit() then raise exception 'not_allowed'; end if;
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.settle_write(text), public.correct_balance(uuid, bigint, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.settle_write(text), public.correct_balance(uuid, bigint, date, text) to authenticated;
revoke all on function private.find_saved(), private.refuse_settled() from public;
grant execute on function private.find_saved(), private.refuse_settled() to authenticated;
