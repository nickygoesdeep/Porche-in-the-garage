-- What a connected AI would like to change, kept apart from the ledger until the person decides.
--
-- An AI's token can call these functions without going through our server, so everything it sends is checked and
-- tidied here, whatever the tools did before.

create table public.ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  client_id text not null,
  client_name text not null,
  -- Shared by the suggestions of one piece of work.
  group_id uuid not null,
  group_title text check (length(group_title) <= 100),
  kind text not null check (kind in ('purchases', 'sorting', 'plan', 'promise')),
  reason text check (length(reason) <= 200),
  content jsonb,
  -- Tells whether the content is still what was on screen.
  fingerprint text generated always as (md5(content::text)) stored,
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'declined', 'withdrawn', 'undone')),
  key text not null check (length(key) between 1 and 200),
  -- What was first sent with the key, because the content may be gone when it is sent again. It is made after the long
  -- numbers were cut, so that nothing here can be used to guess one.
  sent_hash text not null check (length(sent_hash) = 32),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (user_id, key),
  constraint content_goes_when_turned_down check ((content is null) = (state in ('declined', 'withdrawn')))
);
create index on public.ai_suggestions (user_id) where state = 'waiting';
create index on public.ai_suggestions (user_id, created_at);

-- Nobody writes to it directly, not even the person. As with the log, an AI sees only its own.
alter table public.ai_suggestions enable row level security;
revoke all on public.ai_suggestions from public, anon, authenticated, service_role;
grant select on public.ai_suggestions to authenticated;
create policy read_own on public.ai_suggestions for select to authenticated
  using (
    user_id = (select auth.uid()) and (select private.can_read())
    and ((select private.is_person()) or client_id = (select auth.jwt() ->> 'client_id'))
  );

-- `edit` stays until 0015, for the site that is up while these are applied. One that has it may suggest too.
alter table public.agent_grants drop constraint agent_grants_access_check;
alter table public.agent_grants add constraint agent_grants_access_check check (access in ('read', 'edit', 'suggest'));

-- Only an AI: the person just makes the change.
create function private.can_suggest() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.ai_access() in ('edit', 'suggest'), false)
$$;

------------------------------------------------------------------------------------------------------
-- Tidying what was sent
------------------------------------------------------------------------------------------------------

-- Cuts every number of at least this many digits to its last four, however it is spaced. What matches `p_whole` stays as
-- it is, and is no part of a number.
create function private.cut_numbers(p_words text, p_whole text, p_least int) returns text
language sql immutable set search_path = '' as $$
  -- Each piece between two of those, and the one that follows it.
  select string_agg(
    regexp_replace(x.piece, replace('\d(?:GAP\d){' || p_least - 5 || ',}GAP(\d)GAP(\d)GAP(\d)GAP(\d)', 'GAP', '[] .*·_:()[{}<>-]*'), '…\1\2\3\4', 'g')
      || coalesce(x.whole[1], ''), '' order by x.n)
  from rows from (
    regexp_split_to_table(p_words, p_whole), regexp_matches(p_words, p_whole, 'g')
  ) with ordinality x(piece, whole, n)
$$;

-- Cuts every number of nine digits or more, such as a card's, to its last four. Whole dates and amounts stay as they are.
-- So do times, but not when they and the digits beside them come to 13 or more, as many as a card has: those may be a
-- card's in parts that look like times. A month and day with a slash is no part of those, but any other short date counts
-- as digits. What the first pass cut is not cut again. What still gets through is a number split by anything else, such as
-- commas, slashes or letters, because lists and dates would be cut too, one that is written as several dates or amounts,
-- and one of fewer than 13 digits with a part that looks like a time.
create function private.hide_numbers(p text) returns text
language sql immutable set search_path = '' as $$
  with plain as (
    select
      regexp_replace(regexp_replace(regexp_replace(translate(p, '０１２３４５６７８９', '0123456789'),
        -- Every kind of space, then every kind of dash.
        '[\s\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u2800\u3000]', ' ', 'g'),
        '[\u2010-\u2015\u2043\u2212\uFE58\uFE63\uFF0D]', '-', 'g'),
        -- What can't be seen: control, zero-width, direction and private-use characters.
        '[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uE000-\uF8FF\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB\U000E0000-\U000E0FFF\U000F0000-\U0010FFFF]',
        '', 'g') as words,
      '(?<![\d.-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}-\d{1,2}-\d{4}|\$?\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\$?\d{1,9}\.\d{2}|\$\d{1,9})(?![\d-]|\.\d)|(?<![\d./-])\d{1,2}/\d{1,2}/(?:\d{4}|\d{2})(?![\d/-]|\.\d)' as dates,
      '(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d:])' as times,
      '(?<![\d./-])(?:0?[1-9]|1[0-2])/(?:0?[1-9]|[12]\d|3[01])(?![\d/-]|\.\d)' as days,
      '…\d{4}' as cut
  )
  select private.cut_numbers(
    private.cut_numbers(plain.words, plain.dates || '|' || plain.times, 9),
    plain.dates || '|' || plain.days || '|' || plain.cut, 13) from plain
$$;

-- The changes with only the fields we know, each of the right type, or `invalid`. What was sent is never in the error,
-- because errors are kept in logs. Lengths come first, so that nothing long is searched for numbers.
create function private.tidy_changes(p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  most constant bigint := 100000000000;
  settable constant text[] := array['name', 'target', 'due_date', 'repeat'];
  c record;
  parts jsonb;
  named jsonb;
  label text;
  words text;
  about text;
  tidied jsonb := '[]';
begin
  if jsonb_typeof(p) is distinct from 'array' then raise exception 'invalid'; end if;
  if jsonb_array_length(p) not between 1 and 100 then raise exception 'invalid'; end if;
  for c in
    select * from rows from (jsonb_to_recordset(p) as (
      type text, account_id uuid, transaction_id uuid, job_id uuid, from_job_id uuid, to_job_id uuid,
      date date, due_date date, amount bigint, target bigint, in_start boolean, kind text, repeat text,
      name text, description text, text text, fields jsonb, splits jsonb
    )) with ordinality x order by x.ordinality
  loop
    if (c.type in ('add_transaction', 'give_jobs', 'add_job', 'change_job', 'move', 'promise')) is not true
      or (case c.type
        when 'add_job' then c.kind in ('bill', 'spending', 'goal', 'debt')
        when 'promise' then c.kind in ('pay_debt', 'save', 'limit', 'own_words')
        else c.kind is null end) is not true
      or (c.repeat is null
        or c.type in ('add_job', 'change_job') and c.repeat in ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')) is not true
      or length(c.name) > 100 or length(c.description) > 200 or length(c.text) > 500
      -- As the tables have it. A card number would also fit in a bigint.
      or abs(c.amount) > most or abs(c.target) > most
      or c.date not between '1900-01-01' and '2200-01-01' or c.due_date not between '1900-01-01' and '2200-01-01' then
      raise exception 'invalid';
    end if;

    -- Empty is judged by what is left: a name of hidden characters alone is no name.
    label := private.hide_numbers(c.name);
    words := private.hide_numbers(c.text);
    about := private.hide_numbers(c.description);
    -- The words of any other promise are worked out when it is approved.
    if btrim(label) = '' or (c.kind = 'own_words' and btrim(coalesce(words, '')) = '')
      or (c.type = 'add_transaction' and btrim(coalesce(about, '')) = '') then
      raise exception 'invalid';
    end if;

    named := null;
    if c.fields is not null or c.type = 'change_job' then
      if jsonb_typeof(c.fields) is distinct from 'array' or c.fields = '[]' or not c.fields <@ to_jsonb(settable) then
        raise exception 'invalid';
      end if;
      select jsonb_agg(f.name order by f.n) into named from unnest(settable) with ordinality f(name, n) where c.fields ? f.name;
    end if;

    parts := null;
    if c.splits is not null then
      if jsonb_typeof(c.splits) <> 'array' then raise exception 'invalid'; end if;
      if jsonb_array_length(c.splits) > 20 then raise exception 'invalid'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('job_id', s.job_id, 'amount', s.amount) order by s.ordinality), '[]') into parts
      from rows from (jsonb_to_recordset(c.splits) as (job_id uuid, amount bigint)) with ordinality s;
      if exists (select from jsonb_to_recordset(parts) s(amount bigint) where abs(s.amount) > most) then raise exception 'invalid'; end if;
    end if;

    tidied := tidied || jsonb_build_array(to_jsonb(c) - 'ordinality' || jsonb_build_object(
      'name', label, 'description', about, 'text', words,
      'fields', named, 'splits', parts));
  end loop;
  return tidied;
exception
  -- A wrong type, a number that is too large or a date that doesn't exist.
  when data_exception then raise exception 'invalid';
end
$$;

------------------------------------------------------------------------------------------------------
-- Sending, taking back and turning down
------------------------------------------------------------------------------------------------------

-- These three run with the owner's rights, because no caller may write to the table. So each checks the caller itself.

-- The same key again gives the first one back, in whatever state it is by then.
create function public.suggest(p_kind text, p_group text, p_reason text, p_changes jsonb, p_key text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  -- The kinds of change that each kind of suggestion holds.
  fitting constant text[] := case p_kind
    when 'purchases' then array['add_transaction']
    when 'sorting' then array['give_jobs']
    when 'plan' then array['add_job', 'change_job', 'move']
    when 'promise' then array['promise'] end;
  agent record;
  changes jsonb;
  title text;
  why text;
  hash text;
  earlier public.ai_suggestions;
  joined uuid;
  waiting record;
  made public.ai_suggestions;
begin
  if not private.can_suggest() then raise exception 'not_allowed'; end if;
  perform private.lock_ledger();
  -- Asked again, because it may have had to wait for its turn.
  select g.client_id, g.client_name into agent from public.agent_grants g
  where g.user_id = auth.uid() and g.client_id = auth.jwt() ->> 'client_id' and g.revoked_at is null and private.can_suggest();
  if not found then raise exception 'not_allowed'; end if;

  perform private.check_key(p_key);
  -- A key is kept as it is, so it can't hold a long number either. Those our server makes can, by chance.
  if p_key !~ '^ai-[0-9a-f]{64}$' and p_key <> private.hide_numbers(p_key) then raise exception 'invalid'; end if;
  -- A hundred changes, each as long as it may be, are well under a million bytes.
  if fitting is null or length(p_group) > 100 or length(p_reason) > 200 or pg_column_size(p_changes) > 1000000 then
    raise exception 'invalid';
  end if;
  changes := private.tidy_changes(p_changes);
  -- A new job takes its suggestion's id, so there is room for one.
  if exists (select from jsonb_to_recordset(changes) c(type text) where c.type <> all (fitting))
    or (select count(*) from jsonb_to_recordset(changes) c(type text) where c.type = 'add_job') > 1
    -- One change for each job and each purchase, so that what the person sees beside it is what is there now.
    or exists (
      select from jsonb_to_recordset(changes) c(type text, job_id uuid, transaction_id uuid) where c.type in ('change_job', 'give_jobs')
      group by case c.type when 'change_job' then c.job_id else c.transaction_id end having count(*) > 1
    )
    -- Each move is checked against the whole ledger as it is saved, and many of them would outlast the time allowed.
    or (select count(*) from jsonb_to_recordset(changes) c(type text) where c.type = 'move') > 20 then
    raise exception 'invalid';
  end if;
  title := nullif(btrim(private.hide_numbers(p_group)), '');
  why := nullif(btrim(private.hide_numbers(p_reason)), '');
  -- Not the title or the reason: the same changes in other words are still the same suggestion.
  hash := md5(jsonb_build_array(p_kind, changes)::text);

  select s.* into earlier from public.ai_suggestions s where s.user_id = auth.uid() and s.key = p_key;
  if found then
    if (earlier.client_id, earlier.sent_hash) is distinct from (agent.client_id, hash) then raise exception 'key_reused'; end if;
    return jsonb_build_object(
      'id', earlier.id, 'state', earlier.state, 'is_new', false,
      'same_words', (earlier.group_title, earlier.reason) is not distinct from (title, why)
    );
  end if;
  -- An AI could once change the ledger itself. What it sent with a key then must not be done a second time.
  if exists (select from public.settled_keys k where k.user_id = auth.uid() and k.key = p_key) then raise exception 'cancelled'; end if;
  if exists (select from public.jobs r where r.user_id = auth.uid() and r.key = p_key)
    or exists (select from public.assignments r where r.user_id = auth.uid() and r.key = p_key)
    or exists (select from public.promises r where r.user_id = auth.uid() and r.key = p_key)
    or exists (
      select from public.transactions r
      where r.user_id = auth.uid() and (r.key = p_key or regexp_replace(r.key, '#[0-9]+$', '') = p_key)
    ) then
    raise exception 'key_reused';
  end if;
  -- The app loads all that is waiting at once, so there is a limit to its size too: 5 MB, this one included.
  select count(*) as suggestions, coalesce(sum(octet_length(s.content::text)), 0) as bytes into waiting
  from public.ai_suggestions s where s.user_id = auth.uid() and s.state = 'waiting';
  if waiting.suggestions >= 200 or waiting.bytes + octet_length(changes::text) > 5000000
    -- What was taken back is kept too, so sending and taking back has an end as well.
    or (select count(*) from public.ai_suggestions s where s.user_id = auth.uid() and s.created_at > now() - interval '1 day') >= 1000 then
    raise exception 'too_many';
  end if;

  -- Without a title this finds none.
  select s.group_id into joined from public.ai_suggestions s
  where s.user_id = auth.uid() and s.client_id = agent.client_id and s.state = 'waiting' and s.group_title = title limit 1;
  insert into public.ai_suggestions (user_id, client_id, client_name, group_id, group_title, kind, reason, content, key, sent_hash)
  values (auth.uid(), agent.client_id, agent.client_name, coalesce(joined, gen_random_uuid()), title, p_kind, why, changes, p_key, hash)
  returning * into made;
  return jsonb_build_object('id', made.id, 'state', made.state, 'is_new', true, 'same_words', true);
end
$$;

-- An AI takes back one of its own. One from another AI is not there, as far as it can tell.
create function public.withdraw_suggestion(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.can_suggest() then raise exception 'not_allowed'; end if;
  perform private.lock_ledger();
  -- Asked again, as above.
  if not private.can_suggest() then raise exception 'not_allowed'; end if;
  update public.ai_suggestions s set state = 'withdrawn', content = null, decided_at = now()
  where s.user_id = auth.uid() and s.id = p_id and s.client_id = auth.jwt() ->> 'client_id' and s.state = 'waiting';
  if found then return; end if;
  if exists (
    select from public.ai_suggestions s where s.user_id = auth.uid() and s.id = p_id and s.client_id = auth.jwt() ->> 'client_id'
  ) then
    raise exception 'already_decided';
  end if;
  raise exception 'not_found';
end
$$;

-- Only the person turns one down.
create function public.decline_suggestion(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_person() then raise exception 'not_allowed'; end if;
  perform private.lock_ledger();
  update public.ai_suggestions s set state = 'declined', content = null, decided_at = now()
  where s.user_id = auth.uid() and s.id = p_id and s.state = 'waiting';
  if found then return; end if;
  if exists (select from public.ai_suggestions s where s.user_id = auth.uid() and s.id = p_id) then raise exception 'already_decided'; end if;
  raise exception 'not_found';
end
$$;

-- Supabase grants every new public function to every API role, and Postgres grants every function to all.
revoke all on function public.suggest(text, text, text, jsonb, text), public.withdraw_suggestion(uuid), public.decline_suggestion(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.suggest(text, text, text, jsonb, text), public.withdraw_suggestion(uuid), public.decline_suggestion(uuid)
  to authenticated;
-- Only the functions above call these, with the owner's rights, so no caller needs them.
revoke all on function private.can_suggest(), private.cut_numbers(text, text, int), private.hide_numbers(text), private.tidy_changes(jsonb)
  from public, anon, authenticated, service_role;
