-- Moving money only while the figures it was decided from are still true.
--
-- Someone looking at old figures can accept the same suggestion twice, once on each device. So an
-- assignment may say what each end held when it was decided: a job's money, or the free money where the end
-- is "no job yet". If either is different once this call has its turn, it is refused with `figures_changed`.

-- Refuses unless `p_job_id`, or the free money when that is null, holds `p_expected`.
create function private.check_expected(p_job_id uuid, p_expected bigint) returns void
language plpgsql volatile set search_path = '' as $$
declare
  holds bigint;
begin
  if p_expected is null then return; end if;
  if p_job_id is null then
    holds := private.no_job_yet();
  else
    select v.available into holds from private.jobs_available() v where v.job_id = p_job_id;
  end if;
  -- If access ended before the read, it saw no rows and its figure means nothing.
  perform private.require_sight(auth.uid());
  if holds is null then raise exception 'not_found'; end if;
  if holds <> p_expected then raise exception 'figures_changed'; end if;
end
$$;

-- A function with more arguments is a second function, and a call that leaves them out would fit both. So the
-- old one goes.
drop function public.assign_money(uuid, uuid, bigint, date, text);

-- As before, and also takes the figures it was decided from. Either may be left out, and is then not checked.
create function public.assign_money(
  p_from_job_id uuid, p_to_job_id uuid, p_amount bigint, p_date date, p_key text,
  p_from_available bigint default null, p_to_available bigint default null
) returns public.assignments
language plpgsql volatile set search_path = '' as $$
declare
  result public.assignments;
begin
  perform private.begin_write(false);
  perform private.check_key(p_key);
  -- First, because an assignment already saved under this key has itself changed the figures.
  select a.* into result from public.assignments a where a.user_id = auth.uid() and a.key = p_key;
  if found then
    if (result.from_job_id, result.to_job_id, result.amount, result.date)
      is distinct from (p_from_job_id, p_to_job_id, p_amount, p_date) then
      raise exception 'key_reused';
    end if;
    return result;
  end if;
  if p_from_available is not null or p_to_available is not null then
    -- Rows still waiting for their check can say anything, so check them before believing any figure.
    perform private.settle();
    perform private.check_expected(p_from_job_id, p_from_available);
    perform private.check_expected(p_to_job_id, p_to_available);
  end if;
  insert into public.assignments (from_job_id, to_job_id, amount, date, key)
  values (p_from_job_id, p_to_job_id, p_amount, p_date, p_key) returning * into result;
  return result;
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.assign_money(uuid, uuid, bigint, date, text, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.assign_money(uuid, uuid, bigint, date, text, bigint, bigint) to authenticated;
revoke all on function private.check_expected(uuid, bigint) from public;
grant execute on function private.check_expected(uuid, bigint) to authenticated;
