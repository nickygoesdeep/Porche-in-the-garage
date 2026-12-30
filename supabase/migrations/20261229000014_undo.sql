-- Undoing an approved suggestion, or an older direct change by an AI. Whatever the person has changed since is theirs, so
-- it is listed first, and nothing is undone until they have said of each whether to keep it.

-- What an undo left as the person had it, so that the log can say so. Set as a call is undone, and never after.
alter table public.agent_actions add column kept boolean not null default false;
grant update (kept) on public.agent_actions to authenticated;

-- A purchase's parts as they count when two states are compared: however the money with no job is split up, it is one sum.
create function private.plain_parts(p_parts jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with parts as (select p.job_id, p.amount from jsonb_to_recordset(p_parts) p(job_id uuid, amount bigint))
  select coalesce(jsonb_agg(jsonb_build_array(x.job_id, x.amount) order by x.job_id, x.amount), '[]')
  from (
    select p.job_id, p.amount from parts p where p.job_id is not null
    union all
    select null, coalesce(sum(p.amount), 0) from parts p where p.job_id is null
  ) x
$$;

-- Everything one call wrote that is still there. A purchase and its parts are one thing, with the parts in `splits`.
-- `was` is null for what the call added. Only the columns that an entry has are compared, because others may have been
-- added to the table since. A conflict is what the person has changed, or what can't be put back. Checking an added purchase
-- is their work too, and `is_only_checked` tells those apart, so that they can all be asked about at once.
create function private.things_of_call(p_call_id uuid) returns table (
  table_name text, row_id uuid, was jsonb, left_as jsonb, now_is jsonb,
  -- For a purchase: the ids of the parts to take off it, and the whole rows of those to put back.
  parts_off uuid[], parts_back jsonb,
  is_conflict boolean, can_put_back boolean, is_only_checked boolean
)
language sql stable set search_path = '' as $$
  with logged as (
    select a.table_name, a.row_id, (array_agg(a.before order by a.id))[1] as was, (array_agg(a.after order by a.id desc))[1] as left_as
    from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id group by 1, 2
  ), parts as (
    select (coalesce(l.left_as, l.was) ->> 'transaction_id')::uuid as txn_id, array_agg(l.row_id) as ids,
      jsonb_agg(l.was) filter (where l.was is not null) as was,
      jsonb_agg(jsonb_build_object('job_id', l.left_as -> 'job_id', 'amount', l.left_as -> 'amount')
        order by l.left_as ->> 'job_id', (l.left_as ->> 'amount')::bigint) filter (where l.left_as is not null) as left_as,
      coalesce(sum((l.was ->> 'amount')::bigint), 0) as total_was, coalesce(sum((l.left_as ->> 'amount')::bigint), 0) as total_left
    from logged l where l.table_name = 'transaction_splits' group by 1
  ), purchases as (
    select t.id, l.row_id is not null and l.was is null as is_new, coalesce(l.was, '{}') as was, l.left_as,
      to_jsonb(t) || jsonb_build_object('splits', n.parts) as now_is,
      coalesce(p.left_as, '[]') || case when k.keeps_others then n.others else '[]' end as parts_left,
      case when k.keeps_others then coalesce(p.ids, '{}') else n.ids end as parts_off, coalesce(p.was, '[]') as parts_back,
      -- Whether the old parts come to as much as those they would replace.
      coalesce(p.total_was, 0) = n.total - case when k.keeps_others then n.total_others else 0 end as parts_fit,
      (select a.archived from public.accounts a where a.user_id = auth.uid() and a.id = t.account_id) as is_closed
    from (
      select x.row_id from logged x where x.table_name = 'transactions' union select x.txn_id from parts x
    ) named
    join public.transactions t on t.user_id = auth.uid() and t.id = named.row_id
    left join logged l on l.table_name = 'transactions' and l.row_id = t.id
    left join parts p on p.txn_id = t.id
    cross join lateral (
      select coalesce(jsonb_agg(s.part order by s.job_id, s.amount), '[]') as parts, coalesce(array_agg(s.id), '{}') as ids, coalesce(sum(s.amount), 0) as total,
        coalesce(jsonb_agg(s.part order by s.job_id, s.amount) filter (where s.id = any (p.ids) is not true), '[]') as others,
        coalesce(sum(s.amount) filter (where s.id = any (p.ids) is not true), 0) as total_others
      from (
        select o.id, o.job_id, o.amount, jsonb_build_object('job_id', o.job_id, 'amount', o.amount) as part
        from public.transaction_splits o where o.user_id = auth.uid() and o.transaction_id = t.id
      ) s
    ) n
    -- The parts of a purchase add up to it. When those the call wrote don't, it left others alone, and they are taken to be
    -- the ones it didn't write that make up the rest.
    cross join lateral (
      select p.txn_id is null or (p.total_left <> x.amount and p.total_left + n.total_others = x.amount) as keeps_others
      from (select coalesce((l.left_as ->> 'amount')::bigint, t.amount) as amount) x
    ) k
  ), judged as (
    select p.*, x.is_reworked, x.is_reworked or not p.now_is @> coalesce(p.left_as, '{}') as is_changed
    from purchases p
    cross join lateral (
      select private.plain_parts(p.parts_left) <> private.plain_parts(p.now_is -> 'splits')
        -- Checking an added one also fills in what went to an old debt.
        or not p.now_is @> (coalesce(p.left_as, '{}') - case when p.is_new then array['confirmed', 'debt_portion'] else '{}' end)
        as is_reworked
    ) x
  ), decided as (
    select j.*, (
      -- The balance of a closed account has to stay zero, so what counts in it has to stay too.
      not j.is_closed or j.now_is -> 'counted' = case when j.is_new then 'false' else coalesce(j.was -> 'counted', j.now_is -> 'counted') end
    ) and (j.is_new or (
      -- Its old parts would no longer fit it.
      j.parts_fit and coalesce(j.left_as -> 'amount', j.now_is -> 'amount') = j.now_is -> 'amount'
      and not exists (
        select from jsonb_to_recordset(j.parts_back) o(job_id uuid)
        where o.job_id is not null and not exists (select from public.jobs b where b.user_id = auth.uid() and b.id = o.job_id)
      )
      -- The log may have only its parts. Then it can't be told whether it was in this transfer already.
      and case when j.left_as ? 'transfer_id' then j.left_as -> 'transfer_id' = j.now_is -> 'transfer_id'
        else not j.is_changed or j.now_is -> 'transfer_id' = 'null' end
    )) as can_put_back
    from judged j
  ), promises as (
    select p.id, l.was, l.left_as, to_jsonb(p) as now_is, not to_jsonb(p) @> l.left_as as is_changed, p.result = 'open' as can_put_back
    from logged l join public.promises p on p.user_id = auth.uid() and p.id = l.row_id where l.table_name = 'promises'
  ), jobs as (
    -- A new job stays while anything uses it that may stay too, whatever the person says about that other thing.
    select j.id, l.was, l.left_as, to_jsonb(j) as now_is, not to_jsonb(j) @> l.left_as as is_changed, l.was is not null or not (
      exists (
        select from public.assignments a where a.user_id = auth.uid() and j.id in (a.from_job_id, a.to_job_id)
          and not exists (select from logged x where x.table_name = 'assignments' and x.row_id = a.id)
      ) or exists (
        select from public.transaction_splits s where s.user_id = auth.uid() and s.job_id = j.id
          and not exists (select from decided d where d.id = s.transaction_id and s.id = any (d.parts_off) and d.can_put_back and not d.is_changed)
      ) or exists (
        select from public.promises p where p.user_id = auth.uid() and p.job_id = j.id
          and not exists (select from promises x where x.id = p.id and x.can_put_back and not x.is_changed)
      ) or exists (select from public.merchant_rules m where m.user_id = auth.uid() and m.job_id = j.id)
    ) as can_put_back
    from logged l join public.jobs j on j.user_id = auth.uid() and j.id = l.row_id where l.table_name = 'jobs'
  )
  select 'transactions', d.id, case when not d.is_new then d.was end,
    d.now_is || coalesce(d.left_as, '{}') || jsonb_build_object('splits', d.parts_left), d.now_is, d.parts_off, d.parts_back,
    d.is_changed or not d.can_put_back, d.can_put_back, d.is_changed and not d.is_reworked
  from decided d
  union all
  select 'promises', p.id, p.was, p.now_is || p.left_as, p.now_is, null, null, p.is_changed or not p.can_put_back, p.can_put_back, false from promises p
  union all
  select 'jobs', j.id, j.was, j.now_is || j.left_as, j.now_is, null, null, j.is_changed or not j.can_put_back, j.can_put_back, false from jobs j
  union all
  -- Nobody can change one of these, only delete it.
  select 'assignments', a.id, l.was, l.left_as, to_jsonb(a), null, null, false, true, false
  from logged l join public.assignments a on a.user_id = auth.uid() and a.id = l.row_id where l.table_name = 'assignments'
$$;

-- Whether a call is undone already, or `not_found`. An approved suggestion that turned out to change nothing has no entries.
create function private.is_call_undone(p_call_id uuid) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  undone boolean;
begin
  select s.state = 'undone' into undone from public.ai_suggestions s
  where s.user_id = auth.uid() and s.id = p_call_id and s.state in ('approved', 'undone');
  if not found then
    select bool_or(a.undone_at is not null) into undone from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id;
    if undone is null then raise exception 'not_found'; end if;
  end if;
  return undone;
end
$$;

-- Runs with the owner's rights, because no caller may write to the table. So it checks the caller itself. An older direct
-- change has no suggestion, and then there is nothing to mark.
create function private.mark_suggestion_undone(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_person() then raise exception 'not_allowed'; end if;
  update public.ai_suggestions s set state = 'undone' where s.user_id = auth.uid() and s.id = p_id and s.state = 'approved';
end
$$;

-- Whether money that a call moved has been moved on since, out of where the call left it: a job, or "no job yet". That is
-- where all of the call's moves together left money, not a job it only passed through. Money moved out and back again hasn't
-- been moved on, and neither has money that was spent. A move in the same moment as the call counts as since.
create function private.is_moved_on(p_call_id uuid) returns boolean
language sql stable set search_path = '' as $$
  with own as (
    select a.* from public.assignments a
    where a.user_id = auth.uid() and a.id in (
      select l.row_id from public.agent_actions l where l.user_id = auth.uid() and l.call_id = p_call_id and l.table_name = 'assignments'
    )
  ), receivers as (
    select e.job_id from own o cross join lateral (values (o.to_job_id, o.amount), (o.from_job_id, -o.amount)) e(job_id, amount)
    group by 1 having sum(e.amount) > 0
  )
  select exists (
    select from receivers r
    join public.assignments a on a.user_id = auth.uid() and (a.from_job_id is not distinct from r.job_id or a.to_job_id is not distinct from r.job_id)
    where a.created_at >= (select min(o.created_at) from own o) and a.id not in (select o.id from own o)
    group by r.job_id having sum(case when a.from_job_id is not distinct from r.job_id then a.amount else -a.amount end) > 0
  )
$$;

-- What the person has to decide before this call can be undone. The formats are those of the log, as in 0003.
create function public.undo_conflicts(p_call_id uuid) returns jsonb
language plpgsql stable set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
begin
  if not private.is_person() then raise exception 'not_allowed'; end if;
  if private.is_call_undone(p_call_id) then return '[]'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'table', t.table_name, 'id', t.row_id, 'left_as', t.left_as, 'now', t.now_is, 'can_put_back', t.can_put_back, 'is_only_checked', t.is_only_checked
    ) order by t.table_name, t.row_id), '[]')
    from private.things_of_call(p_call_id) t where t.is_conflict
  );
end
$$;

-- As in 0007, and it asks first. `p_choices` has one of these for each conflict: table, id, `now` as undo_conflicts gave
-- it, and keep. What the person keeps stays as it is, and so does what they have deleted. The rest is put back, or nothing.
-- An added purchase goes even if it is now half of a transfer, and then the other half stays as an ordinary one. Undoing a
-- move may not take free money below zero, or further below it, once that money has been moved on: it has another job. If it
-- was spent, undoing puts back the shortfall that there was.
drop function public.undo_agent_action(uuid);
create function public.undo_agent_action(p_call_id uuid, p_choices jsonb default '[]') returns void
language plpgsql volatile set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
declare
  r record;
  purchase public.transactions;
  job public.jobs;
  changed bigint;
  has_kept boolean;
  put_back uuid[] := '{}';
  is_moved_on boolean;
  free_before bigint;
begin
  perform private.begin_write(true);
  if private.is_call_undone(p_call_id) then return; end if;
  if exists (
    select from public.agent_actions a where a.user_id = auth.uid() and a.call_id = p_call_id and (
      a.table_name not in ('transactions', 'transaction_splits', 'assignments', 'promises', 'jobs')
      or (a.after is null and a.table_name <> 'transaction_splits')
      or (a.before is not null and a.table_name in ('assignments', 'promises'))
    )
  ) then
    raise exception 'cannot_undo';
  end if;

  if jsonb_typeof(p_choices) is distinct from 'array' then raise exception 'invalid'; end if;
  if exists (select from jsonb_to_recordset(p_choices) c(keep boolean) where c.keep is null) then raise exception 'invalid'; end if;
  -- As many as there are conflicts, and one for each, so none is about anything else.
  if exists (
    select from private.things_of_call(p_call_id) t where t.is_conflict
    having count(*) <> jsonb_array_length(p_choices) or count(*) <> count(*) filter (where exists (
      select from jsonb_to_recordset(p_choices) c("table" text, id uuid, now jsonb, keep boolean)
      where c."table" = t.table_name and c.id = t.row_id and c.now = t.now_is and (c.keep or t.can_put_back)
    ))
  ) then
    raise exception 'changed_since';
  end if;
  has_kept := exists (select from jsonb_to_recordset(p_choices) c(keep boolean) where c.keep);

  is_moved_on := private.is_moved_on(p_call_id);
  if is_moved_on then free_before := private.no_job_yet(); end if;
  for r in
    select t.* from private.things_of_call(p_call_id) t
    where not t.is_conflict or not exists (
      select from jsonb_to_recordset(p_choices) c("table" text, id uuid, keep boolean) where c."table" = t.table_name and c.id = t.row_id and c.keep
    )
    order by case
      when t.table_name = 'assignments' then 1
      when t.table_name = 'promises' then 2
      when t.table_name = 'transactions' then case when t.was is null then 3 else 4 end
      when t.was is not null then 5
      -- New jobs go last, once nothing from this call points at them.
      else 6
    end
  loop
    if r.table_name = 'assignments' then
      delete from public.assignments a where a.user_id = auth.uid() and a.id = r.row_id;
    elsif r.table_name = 'promises' then
      delete from public.promises p where p.user_id = auth.uid() and p.id = r.row_id;
    elsif r.table_name = 'transactions' and r.was is null then
      perform private.unlink(other.id)
      from public.transactions t
      join public.transactions other on other.user_id = t.user_id and other.transfer_id = t.transfer_id and other.id <> t.id
      where t.user_id = auth.uid() and t.id = r.row_id;
      delete from public.transactions t where t.user_id = auth.uid() and t.id = r.row_id;
    elsif r.table_name = 'transactions' then
      delete from public.transaction_splits p where p.user_id = auth.uid() and p.transaction_id = r.row_id and p.id = any (r.parts_off);
      insert into public.transaction_splits (id, transaction_id, job_id, amount)
      select s.id, s.transaction_id, s.job_id, s.amount from jsonb_populate_recordset(null::public.transaction_splits, r.parts_back) s;
      select t.* into purchase from public.transactions t where t.user_id = auth.uid() and t.id = r.row_id;
      purchase := jsonb_populate_record(purchase, r.was);
      update public.transactions t set date = purchase.date, description = purchase.description, merchant = purchase.merchant,
        confirmed = purchase.confirmed, counted = purchase.counted, debt_portion = purchase.debt_portion
      where t.user_id = auth.uid() and t.id = r.row_id;
      -- Moving a row to the start date makes it history, as in update_transaction.
      if purchase.counted and r.was ->> 'date' <> r.now_is ->> 'date' then
        update public.transactions t set counted = true where t.user_id = auth.uid() and t.id = r.row_id;
      end if;
    elsif r.was is null then
      delete from public.jobs j where j.user_id = auth.uid() and j.id = r.row_id;
    else
      select j.* into job from public.jobs j where j.user_id = auth.uid() and j.id = r.row_id;
      job := jsonb_populate_record(job, r.was);
      update public.jobs j set name = job.name, target = job.target, due_date = job.due_date, repeat = job.repeat,
        archived = job.archived, paid_through = job.paid_through, payments_after = job.payments_after
      where j.user_id = auth.uid() and j.id = r.row_id;
    end if;
    get diagnostics changed = row_count;
    if changed <> 1 then raise exception 'cannot_undo'; end if;
    put_back := put_back || r.row_id;
  end loop;
  perform private.settle();
  if is_moved_on and private.no_job_yet() < least(free_before, 0) then raise exception 'money_has_a_job'; end if;
  -- If they kept anything, what was gone already was theirs to leave out too. A purchase is kept with its parts.
  update public.agent_actions a set undone_at = now(),
    kept = has_kept and coalesce((coalesce(a.after, a.before) ->> 'transaction_id')::uuid, a.row_id) <> all (put_back)
  where a.user_id = auth.uid() and a.call_id = p_call_id;
  perform private.mark_suggestion_undone(p_call_id);
exception
  when foreign_key_violation then raise exception 'in_use';
  -- Postgres quotes the value or the row in these, and errors are kept in logs.
  when data_exception or integrity_constraint_violation then raise exception 'invalid';
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.undo_conflicts(uuid), public.undo_agent_action(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.undo_conflicts(uuid), public.undo_agent_action(uuid, jsonb) to authenticated;
revoke all on function private.plain_parts(jsonb), private.things_of_call(uuid), private.is_call_undone(uuid), private.is_moved_on(uuid),
  private.mark_suggestion_undone(uuid)
  from public;
grant execute on function private.plain_parts(jsonb), private.things_of_call(uuid), private.is_call_undone(uuid), private.is_moved_on(uuid),
  private.mark_suggestion_undone(uuid)
  to authenticated;
