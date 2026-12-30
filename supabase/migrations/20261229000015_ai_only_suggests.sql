-- From here on a connected AI changes nothing itself. It can leave suggestions, and the person approves them.
--
-- An AI's token can reach the database without going through our tools, so this is where the rule has to be. Apply it only
-- once the version of the site that can approve suggestions is up: the one before lets an AI make changes, and connects one
-- with `edit`, which is refused from here on. An AI that could edit has `suggest` in its place.

alter table public.agent_grants drop constraint agent_grants_access_check;
update public.agent_grants set access = 'suggest' where access = 'edit';
alter table public.agent_grants add constraint agent_grants_access_check check (access in ('read', 'suggest'));

create or replace function private.can_suggest() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.ai_access() = 'suggest', false)
$$;

-- Every function that writes the ledger asks this as it starts, and some again as they end, so this alone closes them all.
create or replace function private.can_edit() returns boolean
language sql stable set search_path = '' as $$
  select private.is_person()
$$;

-- And the tables, which it could write without a function. `person_writes` is what is left.
drop policy ai_adds on public.jobs;
drop policy ai_adds on public.assignments;
drop policy ai_adds on public.transactions;
drop policy ai_adds on public.transaction_splits;
drop policy ai_adds on public.promises;
drop policy ai_updates on public.jobs;
drop policy ai_updates on public.transactions;
drop policy ai_replaces on public.transaction_splits;
drop policy editors_add on public.settled_keys;
create policy person_adds on public.settled_keys for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_person()));

------------------------------------------------------------------------------------------------------
-- What only an AI that could edit needed
------------------------------------------------------------------------------------------------------

-- `keep_key_used` and `refuse_settled` stay: a call sent before this may still be sent again, and its key has to stay used.
drop function public.propose_jobs(jsonb, jsonb);
drop trigger b_confirm on public.transactions;
drop function private.refuse_ai_confirming();
drop trigger e_unconfirm on public.transaction_splits;
drop function private.unconfirm_ai_splits();
drop trigger b_person_only on public.jobs;
drop function private.check_ai_job();
-- It did nothing but give an AI's parts new ids.
drop trigger b_prepare on public.transaction_splits;
drop function private.prepare_split();

-- As in 0013, without the limits on an AI.
create or replace function private.prepare_transaction() returns trigger
language plpgsql set search_path = '' as $$
declare
  account record;
begin
  select a.start_date, a.archived into account
  from public.accounts a where a.user_id = new.user_id and a.id = new.account_id;
  if not found then raise exception 'not_found'; end if;

  if tg_op = 'INSERT' then
    if account.archived then raise exception 'archived'; end if;
  elsif new.date <> old.date and new.date = account.start_date then
    new.counted := false;
  end if;
  -- On the start date itself the user may say it wasn't in the starting balance.
  if new.date <> account.start_date then new.counted := new.date > account.start_date; end if;
  return new;
end
$$;

-- As in 0013, but an AI writes nothing itself that could be logged. What approving a suggestion writes still is, under
-- the suggestion's id. `approve_suggestion` names the suggestion in a setting that lasts no longer than its writes.
-- Nothing in Supabase's API can set one. Someone able to send SQL could, so the suggestion has to be their own and still
-- waiting. The AI's name comes from the suggestion, because the AI may have been disconnected since.
create or replace function private.log_ai_write() returns trigger
language plpgsql security definer set search_path = ''
set timezone = 'UTC' set datestyle = 'ISO, MDY' set intervalstyle = 'postgres' set extra_float_digits = 1 set bytea_output = 'hex'
as $$
declare
  author record;
begin
  if not private.is_person() or coalesce(current_setting('app.suggestion', true), '') = '' then return null; end if;
  select s.id as call_id, s.client_id, s.client_name into author
  from public.ai_suggestions s
  where s.user_id = auth.uid() and s.id = current_setting('app.suggestion')::uuid and s.state = 'waiting';
  if not found then raise exception 'not_allowed'; end if;
  insert into public.agent_actions (user_id, call_id, client_id, client_name, table_name, row_id, before, after)
  values (
    auth.uid(), author.call_id, author.client_id, author.client_name, tg_table_name, coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end
$$;
