# Setting it up

What the owner does by hand. Nothing here happens by itself, and each step on the live project is the owner's decision.
A few parts are for whoever looks after the code, and say so.

For a new project, do the steps in this order, from the top. That way there is no time at which a stranger can sign up, and nobody signs in before
step 12. For the live project, start with "What to do next" below. Dashboards change their wording: where a name here isn't on the screen, look for
what it describes.

**Stand-ins.** Put your own in place of these, and never write a real one in this repository:

| Here | Yours |
| --- | --- |
| `YOUR-PROJECT-REF` | The letters after `/project/` in the address of your project's Supabase dashboard |
| `YOUR-PUBLISHABLE-KEY` | In Supabase, **Settings > API Keys**. It starts with `sb_publishable_` |
| `https://app.example.com` | The address people will visit. You choose it in step 9 |
| `YOUR-SPARE-ADDRESS` | A second Google account of your own, for trying things out. If you have none, make one before you start |

Where a step has a block of SQL, open the **SQL Editor** in Supabase, paste it in and press **Run**.

## Where the live project stands (30 December 2026)

| Step | |
| --- | --- |
| 1. Sign-up closed while you set up | Past: step 3 is proven |
| 2. Database changes | `0001` to `0015` done. What the database stored for `0012` to `0015` is the same as the files |
| 3. Sign-up check | Done and proven |
| 4. Only Google | Done: Google is the only way in |
| 5. Who may join | The owner's address is on the list |
| 6. Signing key | Done: the project signs with ES256 |
| 7. Audit logs | Done: off, cleared, and still empty after two deletions and new sign-ins |
| 8. The two keys | Both are in Vercel |
| 9. The first deployment | The site is up at `https://porche-in-the-garage.vercel.app`, from `main`, with all seven settings |
| 10. Return addresses | Done, checked from outside |
| 11. Google | Done, in Google's testing mode |
| 12. First sign-in | The owner is in. The sign-up check ran on that sign-in, and refuses a made-up Google sign-up from an address off the list. Deleting an empty account works. Not tried: deleting one with money in it, and a real Google account that isn't on the list |
| 13. AIs | The OAuth server is on. The developer's safety test passed on `0015` on 30 December 2026. Claude connects, reads the right figures, and has left a suggestion that was approved and undone. ChatGPT connects too, on a Plus plan, and brought in a statement that was approved. Not tried: a group of suggestions with a part changed |
| 14. Before other people | Not done |

What to do next: a group of suggestions from a real AI, with one part changed (step 13, the connection test, point 5). Before other people join, the rest of step 12.

Change this part when a step is done.

## 1. Close sign-up while you set up

Only for a new project, which comes with email sign-up switched on. In Supabase, **Authentication > Sign In / Providers**, turn off
**Allow new users to sign up**. It is turned on again in step 3, once there is something to check who comes.

## 2. Apply the database changes

These are the files `0001` to `0015` in `supabase/migrations/`, in order. `0010` makes the sign-up list, closed and empty. `0011` is what a connected
AI's tools need, and how the app changes a job and keeps your place in a check-in. It must be in before the first deployment (step 9), or changing a
job, marking a bill paid and keeping your place will fail. `0012` to `0015` make a connected AI leave suggestions in place of changing anything:

| File | What it does |
| --- | --- |
| `0012` `ai_suggestions` | Where suggestions are kept, and how an AI sends one or takes it back, and the person declines it |
| `0013` `approve` | The person approves one: all of it is saved, or nothing |
| `0014` `undo` | Undoing one, which asks first about anything the person has changed since, and before it leaves the jobs with more than there is |
| `0015` `ai_only_suggests` | The database refuses every other change by an AI. An AI that could make changes may now suggest them |

- **Who:** whoever looks after the code, never on their own. So far that has been Claude, through its Supabase connector.
- **When:** after the change has been reviewed, and you have said yes to that one change on the live project. "Apply `0012` to `0014` to the live project" is enough, and `0015` later in the same way.
- **How:** each file whole, as one migration, unchanged. Then check that what the database stored is the same as the file, and that Supabase's security
  advisor says nothing but what is listed below. Not with `supabase db push`: the live project numbered the earlier ones itself, so that command would not know them
  and would try to run them again.
- **A change that drops something:** Supabase asks for confirmation before it applies one. The confirmation expires after 10 minutes, so have someone there to answer.
- **How you can tell:** in Supabase, look for **Database > Migrations**. The newest is `ai_only_suggests`.

**`0012` to `0015` on the live project** went in on 30 December 2026, in two parts with the new version of the site in between, so that nothing would stop
working on the way. `0012`, `0013` and `0014` were applied, pull request 3 was merged and deployed, and then `0015` was applied. Settings and the list of what AIs have changed
were loaded signed in, and the security advisor was run. A suggestion from Claude and the safety test followed the same day. If a device still has the app
open from before, do point 5 there. The order was:

1. The pull request is reviewed and its checks have passed, but it is not merged yet.
2. With the owner's yes, apply `0012`, `0013` and `0014`, in that order, one after the other.
3. Merge straight after, also with the owner's yes. That puts the new version on the site.
4. In Vercel, under **Deployments**, wait until the newest one from `main` says **Ready**. Open the site and see that Settings shows "Connected AIs" and, for
   an AI that could make changes, "Can look and suggest".
5. **Close the app fully and open it again, on every device you use it on.** One that stays open keeps running the old version.
6. With the owner's yes, apply `0015`. Not before point 4: the old version can't connect an AI after it.
7. Run Supabase's security advisor, then step 13 from the connection test on. Then change the table at the top of this page.

| When | What works |
| --- | --- |
| After `0012` to `0014`, with the old site | Everything as before. An AI with "Can look and make changes" still makes them itself. The old site can't undo a change if that would leave the jobs with more than there is, and says that it can't be undone automatically |
| With the new site, before `0015` | Everything new: suggesting, approving, undoing. An AI connected before with "Can look and make changes" is shown as "Can look and suggest" and its tools only suggest, but the database would still take a change from it. One connected now can only suggest |
| After `0015` | The same, and the database refuses every change by an AI itself |

**What the security advisor says.** It gives four warnings. Three are expected: signed-in users can run three functions with their owner's
rights (`SECURITY DEFINER`), `suggest`,
`withdraw_suggestion` and `decline_suggestion`. That is on purpose. Nobody may write to the table of suggestions directly, so these do it for them. Each checks
who is calling before it does anything, has an empty `search_path`, so that it can't be led to another table, and can't be run by anyone who isn't signed in. The
fourth was there before, and is about leaked passwords. Any other warning is a reason to stop and ask whoever looks after the code.

**If something goes wrong.** Never reverse a database change, and never edit the database by hand. What is in it stays, and the repair is a new change.

- **A database change fails.** Each one is all or nothing, so the one that failed did nothing. Stop there: don't apply the next one, and don't merge if you haven't
  yet. The site goes on working as it did. Give the error to whoever looks after the code.
- **The deployment fails, or the new site is wrong.** If it failed, the old site is still up. If the new one is wrong, open **Deployments** in Vercel, find the
  one before it, open its menu and choose **Instant Rollback**. The site from before pull request 3 still works for you with
  `0012` to `0015` in, so leave those, but don't connect an AI with it. The repair is a new version. Vercel may then need to be told to use it: look for
  **Undo Rollback** or **Promote**.
- **A safety check fails.** In the site's Settings, disconnect every AI, on your own account too, and connect none. Your money and the site stay as they
  are. Give the report file to whoever looks after the code. It holds no amounts.

## 3. Switch on the sign-up check, and prove it

1. Open **Authentication > Hooks** and add the **Before User Created** hook.
2. Hook type: **Postgres**. Schema: `private`. Function: `before_user_created`.
3. Enable it and save. Then **reload the page** and look again: the page can show "enabled" before anything was saved.
4. If you did step 1, turn **Allow new users to sign up** on again, and do the next point at once. It has to stay on, or the people on your list can't join either.
5. Prove it, while email sign-up is still on. A page that says "enabled" is not proof. A refusal is. Put your own values in the lines below in a
   plain-text editor, paste them into a terminal (on a Mac, the app called Terminal) and press Return. The address must be a real one of yours that is not on the list. The password
   can be any long one you make up, and you won't need it again:

   ```sh
   PUBLISHABLE='YOUR-PUBLISHABLE-KEY'
   curl -s 'https://YOUR-PROJECT-REF.supabase.co/auth/v1/signup' \
     -H "apikey: $PUBLISHABLE" -H 'content-type: application/json' \
     -d '{"email":"YOUR-SPARE-ADDRESS","password":"A-LONG-INVENTED-PASSWORD"}'
   ```

   The answer must contain `signups_closed`. `email_address_invalid` proves nothing, because Supabase turned the address down before asking
   the hook: `example.com` addresses do that. With any other answer, sign-up may be open: turn off **Allow new users to sign up** again, and
   find out why, before you go on.

From then on only an address on the list can make an account. People who already have one sign in as before.

**Don't switch the hook off to let people in.** Without it, sign-up is open to everybody. The dashboard may also let any visitor run
the function when it is switched off or changed. If that happens, switch it back on, then run this in the SQL Editor:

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

**Save, reload the page and see that they are off. Then look in Authentication > Users.** Nobody has signed in with Google yet, so nobody should be there,
**not even you**. Delete everyone, an entry with your own address included: while Email was on, anyone could have signed up in your name, and your first
Google sign-in could then join an account that someone else made. Do this only before the first sign-in in step 12. After it, deleting your entry deletes your money records.

## 5. Say who may join

In the **SQL Editor**, with the person's own address in place of `sam@example.com`. Capitals and spaces around an address don't matter. It must be the address of the person's Google account.

```sql
-- Add someone
insert into private.signup_allowlist (email) values ('sam@example.com') on conflict do nothing;

-- See the list
select email, added_at from private.signup_allowlist order by added_at;

-- Take someone off. This doesn't touch an account they already have.
delete from private.signup_allowlist where email = 'sam@example.com';
```

Deleting an account doesn't take its address off this list. When someone asks for that, run the last one.

Not part of setting up, and a decision of its own (step 14 comes first): this opens sign-up to everybody, and closes it again.

```sql
update private.signup_settings set signups_open = true;
update private.signup_settings set signups_open = false;
```

## 6. Sign tokens with a key that only Supabase holds

Our server accepts only tokens signed with an asymmetric key (`ES256`, `RS256` or `EdDSA`). With the older shared secret, every AI call and every
account deletion is refused.

1. Open the project's [JWT signing keys](https://supabase.com/dashboard/project/_/settings/jwt) page. New projects have an asymmetric key in use already: if the key **in use** is one, there is nothing to do.
2. If it is the legacy JWT secret (`HS256`), press **Migrate JWT secret**, then **Rotate keys**. Supabase's [guide](https://supabase.com/docs/guides/auth/signing-keys) says what each does.
3. Check: open `https://YOUR-PROJECT-REF.supabase.co/auth/v1/.well-known/jwks.json` in a browser. It lists a key with one of those three names after `alg`.

## 7. What the sign-in service logs

Supabase records sign-ins and deletions. The entry for a deleted account holds the person's id and email address, so it must not stay in the
database after they leave.

1. In **Authentication > Audit Logs** (under Configuration), turn off **Write audit logs to the database**.
2. In the **SQL Editor**, clear what is there already. This can't be undone, and removes the log for everyone. Supabase's
   [guide to these logs](https://supabase.com/docs/guides/auth/audit-logs) doesn't cover clearing them, and removing entries this way worked on the live project:

   ```sql
   delete from auth.audit_log_entries;
   ```

Step 12 checks that it stays empty. Supabase still keeps its own copy outside the database, which the dashboard shows. Its documentation doesn't say
for how long. Ask its support: the privacy page needs the answer in step 14.

## 8. The two keys

In Supabase, **Settings > API Keys**. You paste both in step 9, so keep this page open or come back to it then:

- The **publishable** key starts with `sb_publishable_`. It isn't a secret: everyone who opens the site gets it, and the database's access rules decide what
  they see. The web app and the AI's tools both use it. The site can't be built with any other kind.
- Make a **secret** key for one use, deleting accounts. `api/account-delete.ts` is the only code that may have it. It passes every access rule, so
  treat it like a password: never in a name starting with `VITE_`, which would publish it, and never in a chat, an issue or a file.

If the secret key may have leaked, delete it in Supabase first, then make a new one.

## 9. The first deployment

Nobody can sign in yet, so it is safe for the site to be public.

1. **The app has to be in `main` first.** Vercel puts the `main` branch on the site, and until the app is merged that holds only documents. Whoever looks
   after the code merges it, after you say yes. You can tell on GitHub: `main` shows the folders `web` and `api`.
2. In Vercel, add a new project and choose this repository. `vercel.json` already says how it is built, so change nothing there. **The first build is
   expected to stop**, saying that a `VITE_` value is wrong or missing: it has no settings yet, and nothing is on the site.
3. Decide on the address people will visit. In the project's settings, look for **Domains**: it shows the address Vercel gives, and lets you add your own.
4. In the project's settings, look for **Environment Variables**. Add these for **Production** only:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://YOUR-PROJECT-REF.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | The publishable key |
   | `SUPABASE_URL` | The same address as `VITE_SUPABASE_URL` |
   | `SUPABASE_PUBLISHABLE_KEY` | The same publishable key |
   | `SUPABASE_SERVICE_KEY` | The secret key. Mark this one as secret (**Secret**, or **Sensitive**) |
   | `PUBLIC_ORIGIN` | `https://app.example.com`: the address people visit, with no slash at the end. If it is another, deleting an account is refused |
   | `MCP_AUDIENCE` | Start with `authenticated`, which is what Supabase puts in a token unless told otherwise. Step 13 finds the right value |

5. Deploy again: under **Deployments**, open the menu of the one that stopped and look for **Redeploy**. **Do this after any change to these values**: a
   running version keeps the old ones.
6. Check: the site opens at that address and shows "Continue with Google". Don't press it yet. If the build stopped again, its log says which `VITE_`
   value is wrong, without showing it.

Only `main` is built (`git.deploymentEnabled` in `vercel.json`). A build for another branch (a "preview") would either have none of these values and fail, or
have them and use the real database.

## 10. Addresses that sign-in may return to

Before anyone signs in. In **Authentication > URL Configuration**, with your own address in place of `https://app.example.com`:

- **Site URL:** `https://app.example.com`. The AI consent page works only on this exact address.
- **Redirect URLs:**
  - `https://app.example.com/`
  - `https://app.example.com/settings/delete-account`
  - `https://app.example.com/oauth/consent**` (the address goes on with the request's number)

Supabase also accepts any address on the Site URL's own site, whether or not it is listed. An address anywhere else is refused, and the person ends up at
the Site URL instead. So if the Site URL isn't the site itself, nobody can finish signing in.

## 11. Switch on Google

1. In the [Google Auth Platform](https://console.cloud.google.com/auth/overview), signed in with your own Google account, make a project if you have none, then fill in the app's name and contact address (**Branding**).
2. **Audience:** external. While its publishing status is **Testing**, only the test users you list there are let through. Add your own address and the
   spare one, which has to be a Google account.
3. **Data Access:** only `openid`, `userinfo.email` and `userinfo.profile`.
4. **Clients:** create one of type **Web application**.
   - Authorized JavaScript origins: `https://app.example.com`
   - Authorized redirect URIs: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
5. In Supabase, **Authentication > Sign In / Providers > Google**, paste the client's ID and secret yourself, enable it and save. The secret goes nowhere
   else: not in Vercel, a chat or a file. Reload the page, and check that Email, Phone and anonymous sign-ins are still off.

## 12. The first sign-in, and the check once more

Use a private browser window for the spare account, so that you don't mix up the two.

1. **First, with the spare Google account, which must not be on the list.** You should be back at the front page, reading that it isn't open to new people
   yet, and **Authentication > Users** should be empty. If Google itself turned you away, that proves nothing: add the address to its test users
   (step 11) and try again.

   **If you got in**, turn Google off in Supabase at once, and delete the spare account under **Authentication > Users**. Then find out why:
   - Reload **Authentication > Hooks**. The hook must be there, on, with the values of step 3.
   - Look at the list (step 5). The spare address must not be on it.
   - Run `select signups_open from private.signup_settings;`. It must say `false`.

   Put right what was wrong, turn Google on, and do this check again with the spare Google account, until it is refused. The proof in step 3 can't be used
   any more: it needs Email, which stays off. If you can't find the reason, leave Google off and ask whoever looks after the code.
2. Then sign in with your own, which is on the list.
3. Check deleting: put the spare address on the list (step 5), sign in with it, add an account and a transaction, delete the account in Settings, and see it
   go from **Authentication > Users**. Then take the address off the list.
4. Check that the sign-in log stayed empty. `select count(*) from auth.audit_log_entries;` must say 0. If it doesn't, go back to step 7.

## 13. Let AIs connect

`api/mcp.ts` reaches the database with the publishable key and the AI's own token, so the database's access rules decide what an AI sees.

1. In Supabase, **Authentication > OAuth Server**, enable the OAuth 2.1 server.
2. Set the **Authorization Path** to `/oauth/consent`. Supabase puts the Site URL of step 10 in front of it.
3. Allow **dynamic client registration** there, so that Claude and ChatGPT can introduce themselves. Any app can then register, but it gets nothing until
   someone signed in says yes on the consent page. Look through the registered apps now and then.
4. Do the connection test below, first in Claude and then in ChatGPT. The order is always the same: connect Claude on the spare account, let it leave a
   suggestion, then the developer's safety test, and only then tidy up.

### The connection test

Use the spare account, not your own: this is the first time an AI gets in.

1. **Let the spare account in.** Put its address on the sign-up list again (step 5). In the Google Auth Platform, under **Audience**, see that it is still
   among the test users. In a private browser window, open the site, sign in with it, and add an account and a transaction with invented amounts.
2. **Add the connector**, in that same private window. The address is `https://app.example.com/api/mcp`, with your own site in front.
   Settings on the site shows it too, under Connected AIs.
   - **Claude** ([its guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)): sign in at claude.ai, open the
     connectors page (look for **Connectors** in the settings), then **Add** and **Add custom connector**. Paste the address and continue. For how to sign in,
     choose **OAuth** with **Automatic registration (DCR)**. It needs no client ID or secret. Press **Add**, then **Connect** if it is offered. In a team or
     company plan, only an owner can add one, in the organization's settings.
   - **ChatGPT** ([its guide](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-connectors-in-chatgpt-beta)): on the web, open **Plugins**,
     press the plus and look for **Add custom MCP server**. Give it a name and paste the address under **Connection**. For authentication, look for OAuth, with
     no client ID or secret. If it asks how to register, choose **dynamic client registration (DCR)**. Read the warning, tick that you
     understand, and choose **Create as a plugin**. Then install it. In older versions, look for **Apps > Create** in the settings. OpenAI's guide names the
     Business, Enterprise and Edu plans. On Business only admins and owners can add these, and Enterprise and Edu need an admin's permission. If yours
     doesn't offer it, write that down: it is a result too.
3. **Say yes.** You are sent to the site's own page, which names the app and the address of the account. **Check that it is the spare one**, choose "Can look",
   and allow it.
4. **Try it.** In a new conversation, turn the connector on (Claude: the plus by the message box, then **Connectors**. ChatGPT: type `@` and choose it) and
   ask: "Use the tool called Check the connection, and tell me the client id it gives". Then ask what the account's balance is, and compare it with the site.
5. **Try a suggestion.** In the site's Settings, change the connection to "Can look and suggest". Start a new conversation: an AI
   often keeps the tools it had when the last one began. If it still can't suggest, disconnect the site and connect it again in the AI's app. Then ask
   the AI, in one message, to suggest an invented purchase, a new job, and money for that job, all as one piece of work. It should say that they are waiting for you, and nothing on the site should have
   changed. Open `https://app.example.com/suggestions`, or the card on Home. Change one part, approve them all, and see that the figures are those the page
   showed. Then open "What AIs have changed" in Settings, undo the whole group, and see that the figures are back as they were.
6. **Write down** what `docs/decisions/001-ai-sign-in.md` asks for, whether it worked or not.
7. **The safety test**, by a developer, on the same account: it is described below.
8. **Tidy up**, only after that: remove the connector in Claude and in ChatGPT, disconnect it in the site's
   Settings, delete the spare account there, and take its address off the list.

If it doesn't work, look at the project's **Logs** in Vercel soon after, since they may not be kept for long:

- **The AI is asked to sign in again and again, or says it isn't authorized** (`401`). The log has a line that starts with `token rejected`. If that line names
  `aud`, the value after it is the one the token had, and `MCP_AUDIENCE` is a different one. Give that line to whoever looks after the code.
  They decide the right value and write it in `docs/decisions/001-ai-sign-in.md`. Then change it in Vercel and deploy again (step 9).
- **"Server error"** (`500`). A setting is missing or can't be used, and the log says which.

**For a developer.** The rest of what `docs/decisions/001-ai-sign-in.md` asks for needs the AI's own token, which neither Claude nor ChatGPT shows. `scripts/ai-safety/run.mjs`
does it. Run it again after changing the access rules or the sign-in settings: `0015` is such a change.

```sh
node scripts/ai-safety/run.mjs https://app.example.com https://YOUR-PROJECT-REF.supabase.co YOUR-PUBLISHABLE-KEY REPORT-FILE
```

`REPORT-FILE` is where the result goes: keep it outside this repository. The script waits at `http://localhost:4185`. Open that in a browser on the same
computer, signed in to the site with the spare account, which must hold only invented money. The page says what to do at each step, and goes on by itself:

1. **Let it in**, with "Can look and suggest".
2. **Give it something to work with.** If the account is empty, finish setting up with a checking account and an invented balance. The test then leaves
   up to four suggestions: a bill, a purchase, a move and, unless a promise is open, a promise. Open the card on Home, which goes to `/suggestions`, and press
   **Approve all** under "Safety test". Don't decline any of them, or the test stops. Later it leaves more suggestions of its own. Leave those alone.
3. **Set it to "Can look"** in Settings, once the page says so. The same things are tried again, and suggesting must now be refused too.
4. **Disconnect it** in Settings, once the page says so.

One run covers both levels. One of its checks, that it can't see another AI's suggestions, proves nothing unless another AI has left one on that account, so
do this after point 5 above. The report must show no check that failed: `"ok": false`, with the reason beside it. Then tidy
up (point 8 above): deleting the spare account takes the test's rows with it. Also remove the app called "Garage safety test" from the registered apps in Supabase. Each run leaves one there.

## 14. Before other people use it

- Have the privacy policy and terms (`web/src/screens/Legal.tsx`) reviewed, and fill in every part in brackets: legal name, contact
  address, governing law, limits of responsibility, legal requests, minimum age, Vercel region, how long sign-in logs are kept, date, and how people hear of changes.
- Confirm how long backups are kept (**Database > Backups**). The policy says 7 days, which is what Supabase says for the Pro plan.
- Settings tells people how to connect an AI (`web/src/screens/settings/HowToConnect.tsx`). Before others follow it, the safety test must have passed on `0015`.
- Google lets in only the listed test users until the app's publishing status is **In production**. Change that under **Audience**.
