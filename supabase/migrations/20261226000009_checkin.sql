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
