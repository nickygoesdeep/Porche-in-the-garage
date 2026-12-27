-- Who may sign up, and the order the AI log is read in.
--
-- The browser signs up with Supabase Auth directly, so nothing of ours stands in between. Auth can be told to ask the
-- database first: its "before user created" hook. It asks only about someone new, so people who already have an account
-- sign in as before. The hook does nothing until it is switched on in Supabase, by hand: see docs/setup.md.

-- One row, and closed. This is the plan's SIGNUPS_OPEN.
create table private.signup_settings (
  only_row boolean primary key default true check (only_row),
  signups_open boolean not null default false
);
insert into private.signup_settings default values;

-- Who may sign up while it is closed. No address belongs in this repository: they are added by hand.
create table private.signup_allowlist (
  email text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  added_at timestamptz not null default now()
);

-- Written in one way as it is entered, so that comparing is simple.
create function private.tidy_signup_address() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.email := lower(btrim(new.email));
  return new;
end
$$;
create trigger a_tidy before insert or update on private.signup_allowlist
  for each row execute function private.tidy_signup_address();

-- Auth lets the person in unless the answer holds an error with a message, so this always answers, and with the refusal
-- unless it finds a reason not to. If it fails instead, Auth refuses too. The message is a fixed word that the sign-in
-- page knows (SIGNUPS_CLOSED in core/src/config.ts). It runs as Auth's own role, with no more rights than it needs.
create function private.before_user_created(event jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when exists (select from private.signup_settings s where s.signups_open)
      or exists (select from private.signup_allowlist a where a.email = lower(btrim(event -> 'user' ->> 'email')))
      then '{}'::jsonb
    else '{"error": {"http_code": 403, "message": "signups_closed"}}'::jsonb
  end
$$;

alter table private.signup_settings enable row level security;
alter table private.signup_allowlist enable row level security;
revoke all on private.signup_settings, private.signup_allowlist from public, anon, authenticated, service_role;
revoke all on function private.before_user_created(jsonb), private.tidy_signup_address() from public, anon, authenticated, service_role;

grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant select on private.signup_settings, private.signup_allowlist to supabase_auth_admin;
create policy auth_reads on private.signup_settings for select to supabase_auth_admin using (true);
create policy auth_reads on private.signup_allowlist for select to supabase_auth_admin using (true);

-- The log is shown newest first, a page at a time.
create index on public.agent_actions (user_id, id);
