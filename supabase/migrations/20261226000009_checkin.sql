-- What the check-in needs: a place to come back to on any device, and finishing that can't happen twice or say
-- something the person never saw. Also undoing an import, which now notices a changed description.

-- As in 0008, and a changed description counts as a change, as it does in check_seen.
create or replace function public.undo_import(p_batch_id uuid, p_seen jsonb default null) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.begin_write(true);
  if not exists (select from public.import_batches b where b.user_id = auth.uid() and b.id = p_batch_id) then
    raise exception 'not_found';
  end if;
  if p_seen is not null and exists (
    with now_there as (
      select t.id, t.date, t.amount, t.description, t.merchant, t.confirmed, t.counted, t.debt_portion, t.transfer_id, (
        select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]')
        from public.transaction_splits p where p.user_id = t.user_id and p.transaction_id = t.id
      ) as splits
      from public.transactions t where t.user_id = auth.uid() and t.import_batch_id = p_batch_id
    ), seen as (
      select s.id, s.date, s.amount, s.description, s.merchant, s.confirmed, s.counted, s.debt_portion, s.transfer_id, (
        select coalesce(jsonb_agg(jsonb_build_array(p.job_id, p.amount) order by p.job_id, p.amount), '[]')
        from jsonb_to_recordset(s.splits) p(job_id uuid, amount bigint)
      ) as splits
      from jsonb_to_recordset(p_seen) s(id uuid, date date, amount bigint, description text, merchant text, confirmed boolean,
        counted boolean, debt_portion bigint, transfer_id uuid, splits jsonb)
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

-- Where the person left a check-in, and what they said about the last promise in it, so it can be picked up on any
-- device. As with the rest of the table, only the person can change these, and only until it is finished.
alter table public.checkins
  add column step text check (step in ('catch_up', 'confirm', 'cover', 'assign', 'review_promise', 'make_promise')),
  add column said text check (said in ('kept', 'missed'));
grant insert (step, said), update (step, said) on public.checkins to authenticated;

-- As in 0003, and a finished check-in also counts for every due date it covers: up to the day it was finished, and any
-- less than 4 days after its own. That is currentDue in core. Without it, a device that still has the old check-in day
-- could finish a second one.
create or replace function private.finish() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.finished_on is not null then raise exception 'already_finished'; end if;
  if new.finished_on is not null then
    if exists (
      select from public.checkins c
      where c.user_id = new.user_id and c.id <> new.id and c.finished_on is not null
        and (new.due_date - c.due_date < 4 or new.due_date <= c.finished_on)
    ) then
      raise exception 'already_finished';
    end if;
    perform private.settle();
    new.finished_at := now();
    new.unassigned_at_finish := private.no_job_yet();
    new.step := null;
    new.said := null;
  end if;
  return new;
end
$$;

-- Tells one person's calendar reminder from another's, for people who share a calendar. It is random and used for nothing
-- else, so it says nothing about whose it is, and no one can set it.
alter table public.profiles add column calendar_id uuid not null default gen_random_uuid();

-- What the person's ledger is like at this moment, in one word: a different one after any change to it, and the same
-- whatever formats a session writes dates and numbers in, which is why they are fixed. A screen that
-- reads this first, then the ledger, can say later which ledger its figures came from.
create function public.ledger_mark() returns text
language plpgsql stable set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
declare
  t text;
  rows_mark text;
  mark text := '';
begin
  if not private.is_person() then raise exception 'not_allowed'; end if;
  foreach t in array array['accounts', 'assignments', 'balance_snapshots', 'jobs', 'transaction_splits', 'transactions'] loop
    execute format('select md5(coalesce(string_agg(md5(r::text), '''' order by r.id), '''')) from public.%I r where r.user_id = auth.uid()', t)
      into rows_mark;
    mark := mark || rows_mark;
  end loop;
  return md5(mark);
end
$$;
revoke all on function public.ledger_mark() from public, anon, authenticated, service_role;
grant execute on function public.ledger_mark() to authenticated;

-- As in 0003, with three more refusals. A result is taken only with the mark of the ledger it was worked out from, and
-- only while that is still the ledger: this call has the lock that every change to it needs, so nothing can come between. A promise that is ready to look at can't be passed over by a screen that never
-- loaded it. And what must be paid for a debt promise (`pay_told` in `p_next`) has to be what the screen said.
create or replace function public.finish_checkin(p_due_date date, p_finished_on date, p_settled jsonb, p_next jsonb, p_key text)
returns public.checkins
language plpgsql set search_path = '' as $$
declare
  hash text := md5(jsonb_build_array(p_due_date, p_finished_on, p_settled - 'mark', p_next)::text);
  result public.checkins;
  promise public.promises;
  told bigint;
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
    if p_settled ->> 'mark' is distinct from public.ledger_mark() then raise exception 'figures_changed'; end if;
    if coalesce(p_settled ->> 'result', 'open') not in ('kept', 'missed') then raise exception 'invalid'; end if;
    update public.promises p set result = p_settled ->> 'result', actual = (p_settled ->> 'actual')::bigint,
      decided_by = p_settled ->> 'decided_by'
    where p.user_id = auth.uid() and p.id = promise.id;
  elsif p_next is not null and promise.id is not null then
    raise exception 'promise_open';
  elsif p_finished_on - promise.made_on >= 4 then
    raise exception 'changed_since';
  end if;
  if p_next is not null then
    insert into public.promises (kind, account_id, job_id, amount, text, made_on)
    select n.kind, n.account_id, n.job_id, n.amount, n.text, p_finished_on
    from jsonb_to_record(p_next) n(kind text, account_id uuid, job_id uuid, amount bigint, text text)
    returning pay_told into told;
    if told is distinct from (p_next ->> 'pay_told')::bigint then raise exception 'figures_changed'; end if;
  end if;
  return result;
end
$$;
