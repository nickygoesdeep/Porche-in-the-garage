-- Tables. Amounts are whole cents, at most a billion dollars each, so sums stay exact in JavaScript.
-- Every row belongs to one user, and every link between tables includes the user, so a row can never
-- point at someone else's. Row security is switched on here so no table is ever open between migrations.

-- Helpers and triggers. Supabase's API never exposes this schema.
create schema private;

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  timezone text not null check (length(timezone) between 1 and 100),
  checkin_day smallint not null default 0 check (checkin_day between 0 and 6),
  created_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 100),
  kind text not null check (kind in ('checking', 'savings', 'cash', 'card', 'loan', 'investment', 'property', 'other')),
  start_date date not null check (start_date between '1900-01-01' and '2200-01-01'),
  start_balance bigint not null check (abs(start_balance) <= 100000000000),
  -- The part of a card's starting balance being paid over time. Positive.
  start_carried_debt bigint not null default 0,
  apr numeric(6, 3) check (apr between 0 and 999),
  archived boolean not null default false,
  csv_map jsonb check (jsonb_typeof(csv_map) = 'object' and length(csv_map::text) <= 4000),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  constraint carried_debt_within_owed check (start_carried_debt between 0 and greatest(0, -start_balance)),
  constraint carried_debt_only_on_cards check (kind = 'card' or start_carried_debt = 0)
);

create table public.balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account_id uuid not null,
  date date not null check (date between '1900-01-01' and '2200-01-01'),
  balance bigint not null check (abs(balance) <= 100000000000),
  created_at timestamptz not null default now(),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);
create index on public.balance_snapshots (user_id, account_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 100),
  kind text not null check (kind in ('bill', 'spending', 'goal', 'debt')),
  target bigint check (target between 0 and 100000000000),
  due_date date check (due_date between '1900-01-01' and '2200-01-01'),
  repeat text check (repeat in ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly')),
  -- The card or loan a debt job pays off.
  account_id uuid,
  archived boolean not null default false,
  -- The user says every due date up to and including this one is paid.
  paid_through date check (paid_through between '1900-01-01' and '2200-01-01'),
  key text check (length(key) between 1 and 250),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, key),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  constraint account_only_on_debts check (kind = 'debt' or account_id is null),
  constraint repeat_only_on_bills check (kind = 'bill' or (repeat is null and paid_through is null))
);
create index on public.jobs (user_id, account_id);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  -- Null is "no job yet".
  from_job_id uuid,
  to_job_id uuid,
  amount bigint not null check (amount between 1 and 100000000000),
  date date not null check (date between '1900-01-01' and '2200-01-01'),
  key text check (length(key) between 1 and 250),
  created_at timestamptz not null default now(),
  unique (user_id, key),
  foreign key (user_id, from_job_id) references public.jobs (user_id, id),
  foreign key (user_id, to_job_id) references public.jobs (user_id, id),
  constraint two_different_jobs check (from_job_id is distinct from to_job_id)
);
create index on public.assignments (user_id, from_job_id);
create index on public.assignments (user_id, to_job_id);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);
create index on public.import_batches (user_id, account_id);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  account_id uuid not null,
  date date not null check (date between '1900-01-01' and '2200-01-01'),
  amount bigint not null check (abs(amount) <= 100000000000),
  description text not null default '' check (length(description) <= 1000),
  merchant text not null default '' check (length(merchant) <= 1000),
  confirmed boolean not null default false,
  -- Set by a trigger from the account's start date. False is history.
  counted boolean not null default false,
  -- Shared by the two rows of a transfer.
  transfer_id uuid,
  -- On card rows: positive lowers carried debt, negative raises it.
  debt_portion bigint not null default 0,
  source text not null default 'manual' check (source in ('manual', 'csv', 'ai')),
  external_id text check (length(external_id) between 1 and 250),
  import_batch_id uuid,
  fingerprint text check (length(fingerprint) between 1 and 8000),
  key text check (length(key) between 1 and 250),
  -- What was first sent with the key. The row may be edited later, so a retry can't be compared with it.
  key_hash text check (length(key_hash) = 32),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, key),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, import_batch_id) references public.import_batches (user_id, id),
  constraint debt_portion_within_amount check (debt_portion between least(0, amount) and greatest(0, amount))
);
create index on public.transactions (user_id, account_id, date);
create index on public.transactions (user_id, transfer_id) where transfer_id is not null;
create index on public.transactions (user_id, import_batch_id) where import_batch_id is not null;
-- A fingerprint can be longer than an index entry may be.
create unique index transactions_fingerprint on public.transactions (user_id, account_id, md5(fingerprint))
  where fingerprint is not null;

create table public.transaction_splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  transaction_id uuid not null,
  job_id uuid,
  amount bigint not null check (abs(amount) <= 100000000000),
  foreign key (user_id, transaction_id) references public.transactions (user_id, id) on delete cascade,
  foreign key (user_id, job_id) references public.jobs (user_id, id)
);
create index on public.transaction_splits (user_id, transaction_id);
create index on public.transaction_splits (user_id, job_id);

create table public.merchant_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  merchant text not null check (btrim(merchant) <> '' and length(merchant) <= 1000),
  job_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (user_id, job_id) references public.jobs (user_id, id)
);
create unique index merchant_rules_merchant on public.merchant_rules (user_id, md5(lower(merchant)));
create index on public.merchant_rules (user_id, job_id);

create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  due_date date not null check (due_date between '1900-01-01' and '2200-01-01'),
  started_at timestamptz,
  -- Setting this finishes the check-in. A trigger fills in the next two.
  finished_on date,
  finished_at timestamptz,
  unassigned_at_finish bigint,
  key text check (length(key) between 1 and 250),
  key_hash text check (length(key_hash) = 32),
  created_at timestamptz not null default now(),
  unique (user_id, due_date),
  unique (user_id, key),
  constraint finished_together check (
    (finished_on is null) = (finished_at is null) and (finished_on is null) = (unassigned_at_finish is null)
  ),
  -- A local date is never more than a day from the UTC one.
  constraint finished_today check (abs(finished_on - (finished_at at time zone 'UTC')::date) <= 1)
);

create table public.promises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('pay_debt', 'save', 'limit', 'own_words')),
  -- What it is about: a card or loan for pay_debt, a job for save and limit.
  account_id uuid,
  job_id uuid,
  amount bigint check (amount between 1 and 100000000000),
  text text not null check (length(text) <= 500),
  made_on date not null,
  made_at timestamptz not null default now(),
  -- What must be paid for the amount to come off the debt, worked out by a trigger when it is made.
  pay_told bigint,
  result text not null default 'open' check (result in ('open', 'kept', 'missed')),
  actual bigint check (abs(actual) <= 9007199254740991),
  decided_by text check (decided_by in ('app', 'user')),
  key text check (length(key) between 1 and 250),
  unique (user_id, key),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, job_id) references public.jobs (user_id, id),
  constraint target_fits_kind check (
    (account_id is not null) = (kind = 'pay_debt')
    and (job_id is not null) = (kind in ('save', 'limit'))
    and (amount is null) = (kind = 'own_words')
    and (pay_told is not null) = (kind = 'pay_debt')
  ),
  constraint made_today check (abs(made_on - (made_at at time zone 'UTC')::date) <= 1),
  constraint decided_when_settled check (
    (result = 'open') = (decided_by is null)
    and (result <> 'open' or actual is null)
    and (decided_by is distinct from 'app' or (kind <> 'own_words' and actual is not null))
  )
);
create unique index promises_one_open on public.promises (user_id) where result = 'open';
create index on public.promises (user_id, account_id);
create index on public.promises (user_id, job_id);

create table public.agent_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  client_id text not null check (length(client_id) between 1 and 250),
  client_name text not null check (length(client_name) between 1 and 200),
  access text not null default 'read' check (access in ('read', 'edit')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index agent_grants_one_active on public.agent_grants (user_id, client_id) where revoked_at is null;

-- Everything an AI wrote. `before` is null for a new row, `after` for a deleted one.
create table public.agent_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  -- Shared by every row one call wrote.
  call_id uuid not null,
  client_id text not null,
  client_name text not null,
  table_name text not null,
  row_id uuid not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index on public.agent_actions (user_id, call_id);

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.balance_snapshots enable row level security;
alter table public.jobs enable row level security;
alter table public.assignments enable row level security;
alter table public.import_batches enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_splits enable row level security;
alter table public.merchant_rules enable row level security;
alter table public.checkins enable row level security;
alter table public.promises enable row level security;
alter table public.agent_grants enable row level security;
alter table public.agent_actions enable row level security;
