-- Who may read and write what. A person and an AI share the `authenticated` role, so what an AI may
-- not do is stopped by row policies here and, for single columns, by the triggers in the next file.

-- An AI is any caller whose token names an app, whatever that name is.
create function private.is_ai() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ? 'client_id', false)
$$;

create function private.is_person() returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is not null and not private.is_ai()
$$;

-- Runs with the owner's rights, because the policy on agent_grants would otherwise call itself.
create function private.ai_access() returns text
language sql stable security definer set search_path = '' as $$
  select g.access from public.agent_grants g
  where g.user_id = auth.uid() and g.client_id = auth.jwt() ->> 'client_id' and g.revoked_at is null
$$;

create function private.can_read() returns boolean
language sql stable set search_path = '' as $$
  select private.is_person() or private.ai_access() is not null
$$;

create function private.can_edit() returns boolean
language sql stable set search_path = '' as $$
  select private.is_person() or coalesce(private.ai_access() = 'edit', false)
$$;

revoke all on schema private from public;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- Supabase grants every new public table to every API role.
revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from public, anon, authenticated, service_role;

-- Reading: your own rows. An AI also needs an active grant.
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'accounts', 'balance_snapshots', 'jobs', 'assignments', 'import_batches', 'transactions',
    'transaction_splits', 'merchant_rules', 'checkins', 'promises'
  ] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy read_own on public.%I for select to authenticated
       using (user_id = (select auth.uid()) and (select private.can_read()))', t);
  end loop;

  -- Writing: a person, their own rows.
  foreach t in array array[
    'profiles', 'accounts', 'balance_snapshots', 'jobs', 'assignments', 'import_batches', 'transactions',
    'transaction_splits', 'merchant_rules', 'checkins', 'promises', 'agent_grants'
  ] loop
    execute format(
      'create policy person_writes on public.%I for all to authenticated
       using (user_id = (select auth.uid()) and (select private.is_person()))
       with check (user_id = (select auth.uid()) and (select private.is_person()))', t);
  end loop;

  -- Adding rows: also an AI that may edit.
  foreach t in array array['jobs', 'assignments', 'transactions', 'transaction_splits', 'promises'] loop
    execute format(
      'create policy ai_adds on public.%I for insert to authenticated
       with check (user_id = (select auth.uid()) and (select private.can_edit()))', t);
  end loop;
end
$$;

-- The rest of what an AI may change. A trigger limits it to two columns of a transaction.
create policy ai_updates on public.jobs for update to authenticated
  using (user_id = (select auth.uid()) and (select private.can_edit()))
  with check (user_id = (select auth.uid()) and (select private.can_edit()));
create policy ai_updates on public.transactions for update to authenticated
  using (user_id = (select auth.uid()) and (select private.can_edit()))
  with check (user_id = (select auth.uid()) and (select private.can_edit()));
create policy ai_replaces on public.transaction_splits for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.can_edit()));

-- An AI sees only its own active grant.
grant select on public.agent_grants to authenticated;
create policy read_own on public.agent_grants for select to authenticated
  using (
    user_id = (select auth.uid())
    and ((select private.is_person()) or (client_id = (select auth.jwt() ->> 'client_id') and revoked_at is null))
  );

-- And only its own entries in the log.
grant select on public.agent_actions to authenticated;
create policy read_own on public.agent_actions for select to authenticated
  using (
    user_id = (select auth.uid()) and (select private.can_read())
    and ((select private.is_person()) or client_id = (select auth.jwt() ->> 'client_id'))
  );

create policy person_marks_undone on public.agent_actions for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_person()))
  with check (user_id = (select auth.uid()) and (select private.is_person()));

-- Only the columns each table needs. user_id and what the database works out can never be changed.
grant insert (user_id, timezone, checkin_day), update (timezone, checkin_day) on public.profiles to authenticated;
grant
  insert (user_id, name, kind, start_date, start_balance, start_carried_debt, apr, archived, csv_map),
  update (name, start_date, start_balance, start_carried_debt, apr, archived, csv_map),
  delete
  on public.accounts to authenticated;
grant insert (user_id, account_id, date, balance), update (date, balance), delete on public.balance_snapshots to authenticated;
-- A job's kind and account stay as they are: transfers were checked against them.
grant
  insert (user_id, name, kind, target, due_date, repeat, account_id, archived, paid_through, key),
  update (name, target, due_date, repeat, archived, paid_through),
  delete
  on public.jobs to authenticated;
grant insert (user_id, from_job_id, to_job_id, amount, date, key), delete on public.assignments to authenticated;
grant insert (user_id, account_id), delete on public.import_batches to authenticated;
grant
  insert (user_id, account_id, date, amount, description, merchant, confirmed, counted, transfer_id, debt_portion,
    source, external_id, import_batch_id, fingerprint, key, key_hash),
  update (date, amount, description, merchant, confirmed, counted, transfer_id, debt_portion),
  delete
  on public.transactions to authenticated;
grant insert (id, user_id, transaction_id, job_id, amount), delete on public.transaction_splits to authenticated;
grant insert (user_id, merchant, job_id), update (job_id), delete on public.merchant_rules to authenticated;
grant
  insert (user_id, due_date, started_at, finished_on, key, key_hash),
  update (started_at, finished_on, key, key_hash)
  on public.checkins to authenticated;
grant
  insert (user_id, kind, account_id, job_id, amount, text, made_on, key),
  update (result, actual, decided_by),
  delete
  on public.promises to authenticated;
grant insert (user_id, client_id, client_name, access), update (client_name, access, revoked_at)
  on public.agent_grants to authenticated;
grant update (undone_at) on public.agent_actions to authenticated;
