# Setting it up

What the owner does by hand. Nothing here happens by itself, and each step on the live project is the owner's decision.
`example.com` addresses, `YOUR-PROJECT-REF` and `YOUR-…` keys are stand-ins: use your own, and never put a real one in this repository.

Do the steps in this order, from the top. That way there is no time at which a stranger can sign up, and nobody signs in before step 12.
Dashboards change their wording: where a name here isn't on the screen, look for what it describes.

## Where the live project stands (27 December 2026)

| Step | |
| --- | --- |
| 1. Sign-up closed while you set up | Past: step 3 is proven |
| 2. Database changes | `0001` to `0010` done. **`0011` not yet** |
| 3. Sign-up check | Done and proven. Look at the list of users once more |
| 4. Only Google | **Next. Email is still on.** Google is off |
| 5. Who may join | The owner's address is on the list |
| 6 to 14 | Not done. Nothing is deployed, and the OAuth server is off |

Change this table when a step is done.

## 1. Close sign-up while you set up

Only for a new project, which comes with email sign-up switched on. In Supabase, **Authentication > Sign In / Providers**, turn off
**Allow new users to sign up**. It is turned on again in step 3, once there is something to check who comes.

## 2. Apply the database changes

Migrations `0001` to `0011` in `supabase/migrations/`, in order, after review. `0010` makes the sign-up list, closed and empty. `0011` is
what a connected AI's tools need, and how the app changes a job and keeps your place in a check-in. Apply it before the first deployment
(step 9), or changing a job, marking a bill paid and keeping your place will fail.

## 3. Switch on the sign-up check, and prove it

1. Open **Authentication > Hooks** and add the **Before User Created** hook.
2. Hook type: **Postgres**. Schema: `private`. Function: `before_user_created`.
3. Enable it and save. Then **reload the page** and look again: the page can show "enabled" before anything was saved.
4. If you did step 1, turn **Allow new users to sign up** on again, and do the next point at once. It has to stay on, or the people on your list can't join either.
5. Prove it, while email sign-up is still on. A page that says "enabled" is not proof. A refusal is. In a terminal, with a spare address of
   yours that is not on the list, and any long password:

   ```sh
   PUBLISHABLE='YOUR-PUBLISHABLE-KEY'
   curl -s 'https://YOUR-PROJECT-REF.supabase.co/auth/v1/signup' \
     -H "apikey: $PUBLISHABLE" -H 'content-type: application/json' \
     -d '{"email":"YOUR-SPARE-ADDRESS","password":"A-LONG-INVENTED-PASSWORD"}'
   ```

   The answer must contain `signups_closed`. `email_address_invalid` proves nothing, because Supabase turned the address down before asking
   the hook: `example.com` addresses do that. With any other answer, sign-up may be open: turn off **Allow new users to sign up** again, and
   find out why, before you go on.
6. Look in **Authentication > Users**. Whoever joined before the hook was on is still there, and can go on signing in. Delete anyone you don't expect.

From then on only an address on the list can make an account. People who already have one sign in as before.

**Don't switch the hook off to let people in.** Without it, sign-up is open to everybody. The dashboard may also let any visitor run
the function when it is switched off or changed. If that happens, switch it back on, then run:

```sql
revoke execute on function private.before_user_created(jsonb) from public, anon, authenticated;
```

## 4. Leave no way in but Google

In **Authentication > Sign In / Providers**, turn off **Email**, **Phone** and **anonymous sign-ins**, and every other provider. Leave **manual
linking** off too. Google itself comes in step 11. They must stay off:

- **Email.** The list only knows addresses. With a password, someone else could try to join with an address that is on it, and Supabase
  [joins sign-ins that have the same address](https://supabase.com/docs/guides/auth/auth-identity-linking) into one account. Google makes people prove that the address is theirs.
- **Phone and anonymous.** Neither has an address to look up on the list, so the day you open sign-up to everybody they would let in anyone, or any program, without limit.
- The app has no page for any of them. If one is on, only someone going around the app would use it.

## 5. Say who may join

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

## 6. Sign tokens with a key that only Supabase holds

Our server accepts only tokens signed with an asymmetric key (`ES256`, `RS256` or `EdDSA`). With the older shared secret, every AI call and every
account deletion is refused.

1. Open the project's [JWT signing keys](https://supabase.com/dashboard/project/_/settings/jwt) page. New projects have an asymmetric key in use already: if the key **in use** is one, there is nothing to do.
2. If it is the legacy JWT secret (`HS256`), press **Migrate JWT secret**, then **Rotate keys**. Supabase's [guide](https://supabase.com/docs/guides/auth/signing-keys) says what each does.
3. Check: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/.well-known/jwks.json` lists a key with one of those three names after `alg`.

## 7. What the sign-in service logs

Supabase records sign-ins and deletions. The entry for a deleted account holds the person's id and email address, so it must not stay in the
database after they leave.

1. In **Authentication > Audit Logs** (under Configuration), turn off **Write audit logs to the database**.
2. In the **SQL Editor**, clear what is there already. This can't be undone, and removes the log for everyone. Supabase's
   [guide to these logs](https://supabase.com/docs/guides/auth/audit-logs) doesn't cover clearing them, and this hasn't been tried on the live project:

   ```sql
   delete from auth.audit_log_entries;
   ```

3. After the first sign-in (step 12), check that it is still empty: `select count(*) from auth.audit_log_entries;`

Supabase still keeps its own copy outside the database, which the dashboard shows. Its documentation doesn't say for how long. Ask, then fill
that part in on the privacy page.

## 8. The two keys

In Supabase, **Settings > API Keys**:

- The **publishable** key starts with `sb_publishable_`. It isn't a secret: everyone who opens the site gets it, and the database's access rules decide what
  they see. The web app and the AI's tools both use it. The site can't be built with any other kind.
- Make a **secret** key for one use, deleting accounts. `api/account-delete.ts` is the only code that may have it. It passes every access rule, so
  treat it like a password: never in a name starting with `VITE_`, which would publish it, and never in a chat, an issue or a file.

If the secret key may have leaked, delete it in Supabase first, then make a new one.

## 9. The first deployment

Nobody can sign in yet, so it is safe for the site to be public.

1. In Vercel, make a project from this repository. `vercel.json` already says how it is built. Decide on the address people will visit, your own or
   the one Vercel gives.
2. In the project's **Settings > Environment Variables**, for **Production** only:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://YOUR-PROJECT-REF.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | The publishable key |
   | `SUPABASE_URL` | The same address as `VITE_SUPABASE_URL` |
   | `SUPABASE_PUBLISHABLE_KEY` | The same publishable key |
   | `SUPABASE_SERVICE_KEY` | The secret key. Mark this one as secret (**Secret**, or **Sensitive**) |
   | `PUBLIC_ORIGIN` | `https://app.example.com`: the address people visit, with no slash at the end. If it is another, deleting an account is refused |
   | `MCP_AUDIENCE` | Start with `authenticated`, which is what Supabase puts in a token unless told otherwise. Step 13 finds the right value |

3. Deploy. If the first deployment is what tells you the address, set `PUBLIC_ORIGIN` then. **After any change here, deploy again**: a running version
   keeps the old values.
4. Check: the site opens at that address and shows "Continue with Google". If the build stopped, its log says which `VITE_` value is wrong, without showing it.

A build for a branch (a "preview") has none of these values, so it fails. That is meant: it would otherwise use the real database.

## 10. Addresses that sign-in may return to

Before anyone signs in. In **Authentication > URL Configuration**, with your own address in place of `https://app.example.com`:

- **Site URL:** `https://app.example.com`. The AI consent page works only on this exact address.
- **Redirect URLs:**
  - `https://app.example.com/`
  - `https://app.example.com/settings/delete-account`
  - `https://app.example.com/oauth/consent**` (the address goes on with the request's number)

Any other address is refused, and the person ends up at the Site URL instead. If that isn't the site itself, they can't finish signing in.

## 11. Switch on Google

1. In the [Google Auth Platform](https://console.cloud.google.com/auth/overview), in a project of your own, fill in the app's name and contact address (**Branding**).
2. **Audience:** external. While its publishing status is **Testing**, only the test users you list there are let through. Add your own address, and the
   spare one from step 3.
3. **Data Access:** only `openid`, `userinfo.email` and `userinfo.profile`.
4. **Clients:** create one of type **Web application**.
   - Authorized JavaScript origins: `https://app.example.com`
   - Authorized redirect URIs: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
5. In Supabase, **Authentication > Sign In / Providers > Google**, paste the client's ID and secret yourself, enable it and save. The secret goes nowhere
   else: not in Vercel, a chat or a file. Reload the page, and check that Email, Phone and anonymous sign-ins are still off.

## 12. The first sign-in, and the check once more

1. **First, with the spare Google account that is not on the list.** You should be back at the front page, reading that it isn't open to new people
   yet, and **Authentication > Users** should not have gained anyone. If you got in, turn Google off at once and go back to step 3.
2. Then sign in with your own, which is on the list.
3. Check deleting: put the spare address on the list, sign in with it, add an account and a transaction, delete the account in Settings, and see it go from
   **Authentication > Users**. Then take the address off the list.

## 13. Let AIs connect

`api/mcp.ts` reaches the database with the publishable key and the AI's own token, so the database's access rules decide what an AI sees.

1. In Supabase, **Authentication > OAuth Server**, enable the OAuth 2.1 server.
2. Set the **Authorization Path** to `/oauth/consent`. Supabase puts the Site URL of step 10 in front of it.
3. Allow **dynamic client registration** there, so that Claude and ChatGPT can introduce themselves. Any app can then register, but it gets nothing until
   someone signed in says yes on the consent page. Look through the registered apps now and then.
4. Do the connection test in `docs/decisions/001-ai-sign-in.md`, and write down what it asks for. Vercel's log says why a token was refused. If it is the
   audience (`aud`), the log shows the one the token had: set `MCP_AUDIENCE` to the value decided there, and deploy again.

If a setting is missing or wrong, every call from an AI gets a "Server error", and Vercel's log says which.

## 14. Before other people use it

- Have the privacy policy and terms (`web/src/screens/Legal.tsx`) reviewed, and fill in every part in brackets: legal name, contact
  address, governing law, limits of responsibility, legal requests, minimum age, Vercel region, how long sign-in logs are kept, date, and how people hear of changes.
- Confirm how long backups are kept (**Database > Backups**). The policy says 7 days, which is what Supabase says for the Pro plan.
- Connecting an AI is not live. Settings says so, in `web/src/screens/settings/HowToConnect.tsx`: change it when it is.
- Google lets in only the listed test users until the app's publishing status is **In production**. Change that under **Audience**.
