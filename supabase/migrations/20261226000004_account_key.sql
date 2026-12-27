-- Adding an account carries a key, as adding a job already does, so a retry after a lost reply finds the
-- first one instead of making a second.
alter table public.accounts
  add column key text check (length(key) between 1 and 250),
  add unique (user_id, key);
grant insert (key) on public.accounts to authenticated;
