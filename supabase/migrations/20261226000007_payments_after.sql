-- When a bill's schedule is edited, the payments that went to its earlier due dates are used up. Payments up to
-- and including this date count toward nothing from then on.
alter table public.jobs
  add column payments_after date
    constraint payments_after_check check (payments_after between '1900-01-01' and '2200-01-01'),
  add constraint payments_after_only_on_bills check (kind = 'bill' or payments_after is null);

grant insert (payments_after), update (payments_after) on public.jobs to authenticated;

-- As in 0003, and it now puts payments_after back too.
-- Undoes everything one AI call wrote, or nothing. Each row must still be as the AI left it.
create or replace function public.undo_agent_action(p_call_id uuid) returns void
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
          archived = w.archived, paid_through = w.paid_through, payments_after = w.payments_after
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
