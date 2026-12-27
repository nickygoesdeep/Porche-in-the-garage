-- Archiving a job only while it still holds what the person was told it holds.
--
-- An archived job is out of sight, and so is any money in it. Someone told "there's no money in it" could
-- archive money put there from another device a moment before. So this takes the amount they saw, and refuses
-- with `figures_changed` if the job holds anything else once this call has its turn.
create function public.archive_job(p_job_id uuid, p_available bigint) returns void
language plpgsql volatile set search_path = '' as $$
declare
  changed bigint;
begin
  perform private.begin_write(false);
  if p_job_id is null or p_available is null then raise exception 'invalid'; end if;
  -- Rows still waiting for their check can say anything, so check them before believing any figure.
  perform private.settle();
  perform private.check_expected(p_job_id, p_available);
  update public.jobs j set archived = true where j.user_id = auth.uid() and j.id = p_job_id;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'not_found'; end if;
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.archive_job(uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.archive_job(uuid, bigint) to authenticated;
