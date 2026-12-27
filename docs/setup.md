# Setting it up

What the owner does by hand. Nothing here happens by itself, and each step on the live project is the owner's decision.
`example.com` addresses are invented: use your own, and never put a real one in this repository.

Do the steps in this order. Until step 2 is done, **anyone with a Google account can sign up**.

## 1. Apply the database changes

Migrations `0001` to `0011` in `supabase/migrations/`, in order, after review. `0010` makes the sign-up list, closed and empty. `0011` is
what a connected AI's tools need, and how the app changes a job and keeps your place in a check-in: apply it before the version of the
app that uses it goes live, or changing a job, marking a bill paid and keeping your place will fail.

## 2. Switch on the sign-up check

In the Supabase dashboard:

1. Open **Authentication > Hooks**.
2. Add **Before User Created hook**.
3. Hook type: **Postgres**. Schema: `private`. Function: `before_user_created`.
4. Enable it and save.
5. In **Authentication > Sign In / Providers**, leave Google on and turn off the others, including Email.

From then on only an address on the list can make an account. People who already have one sign in as before.

**Check that it works:** sign in with a Google account that is not on the list. You should be back at the front page, reading that it
isn't open to new people yet, and **Authentication > Users** should not have gained anyone.

**Don't switch the hook off to let people in.** Without it, sign-up is open to everybody. The dashboard may also let any visitor run
the function when it is switched off or changed. If that happens, switch it back on, then run:

```sql
revoke execute on function private.before_user_created(jsonb) from public, anon, authenticated;
```

## 3. Say who may join

In the dashboard's **SQL Editor**. Capitals and spaces around an address don't matter. It must be the address of the person's Google account.

```sql
-- Add someone
insert into private.signup_allowlist (email) values ('sam@example.com') on conflict do nothing;

-- See the list
select email, added_at from private.signup_allowlist order by added_at;

-- Take someone off. This doesn't touch an account they already have.
delete from private.signup_allowlist where email = 'sam@example.com';
```

Deleting an account doesn't take its address off this list. When someone asks for that, run the last one.

To open sign-up to everybody, and to close it again:

```sql
update private.signup_settings set signups_open = true;
update private.signup_settings set signups_open = false;
```

## 4. Addresses that sign-in may return to

In **Authentication > URL Configuration**, with your own address in place of `https://app.example.com`:

- **Site URL:** `https://app.example.com`. The AI consent page works only on this exact address.
- **Redirect URLs:**
  - `https://app.example.com/`
  - `https://app.example.com/settings/delete-account`
  - `https://app.example.com/oauth/consent**` (the address goes on with the request's number)

## 5. The key that deletes accounts

`api/account-delete.ts` needs a secret key, and is the only code that may have it. It passes every access rule, so treat it like a password.

1. In Supabase, **Project Settings > API Keys**, make a secret key for this one use.
2. In Vercel, **Settings > Environment Variables**, add it as `SUPABASE_SERVICE_KEY`, for **Production** only, marked **Sensitive**.
3. Check that `SUPABASE_URL` and `PUBLIC_ORIGIN` are there too. `PUBLIC_ORIGIN` must be the address people visit, or deleting is refused.
4. Deploy again, since a running version doesn't pick up a new variable.

Never give it a name starting with `VITE_`, and never paste it in a chat, an issue or a file.

**Check that it works:** make a test account, add an account and a transaction, delete it in Settings, and see it go from **Authentication > Users**.

If the key may have leaked, delete it in Supabase first, then make a new one.

## 6. What the sign-in service logs

Supabase records sign-ins and deletions. The entry for a deleted account holds the person's id and email address, so it must not stay in the
database after they leave.

1. In **Authentication > Audit Logs** (under Configuration), turn off **Write audit logs to the database**.
2. In the **SQL Editor**, clear what is there already. This can't be undone, and removes the log for everyone. Supabase's
   [guide to these logs](https://supabase.com/docs/guides/auth/audit-logs) doesn't cover clearing them, and this hasn't been tried on the live project:

   ```sql
   delete from auth.audit_log_entries;
   ```

3. Check that it stays empty after you sign in once more: `select count(*) from auth.audit_log_entries;`

Supabase still keeps its own copy outside the database, which the dashboard shows. Its documentation doesn't say for how long. Ask, then fill
that part in on the privacy page.

## 7. The key an AI's tools use

`api/mcp.ts` reaches the database with the publishable key and the AI's own token, so the database's access rules decide what an AI sees.

1. In Supabase, **Project Settings > API Keys**, copy the **publishable** key. It starts with `sb_publishable_`. Any other kind is refused.
2. In Vercel, **Settings > Environment Variables**, add it as `SUPABASE_PUBLISHABLE_KEY`. It isn't a secret: the web app has the same one.
3. Check that `SUPABASE_URL`, `MCP_AUDIENCE` and `PUBLIC_ORIGIN` are there too, then deploy again.

If one is missing or wrong, every call from an AI gets a "Server error", and Vercel's log says which.

## 8. Before other people use it

- Have the privacy policy and terms (`web/src/screens/Legal.tsx`) reviewed, and fill in every part in brackets: legal name, contact
  address, governing law, limits of responsibility, legal requests, minimum age, Vercel region, how long sign-in logs are kept, date, and how people hear of changes.
- Confirm how long backups are kept (**Database > Backups**). The policy says 7 days, which is what Supabase says for the Pro plan.
- Connecting an AI is not live. Settings says so, in `web/src/screens/settings/HowToConnect.tsx`: change it when it is.
