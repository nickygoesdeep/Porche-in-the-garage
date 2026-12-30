# 001: AI sign-in

Status: the developer's part was run on the live project on 29 December 2026, and nothing got through. Claude connected and read the
money the same day. ChatGPT is not yet tried. Since 30 December 2026 the rule for changes is a stricter one, below, and the live test of that is **not yet run**.

## What changed: an AI only suggests

When the test below was run, an AI with "Can look and make changes" could write to the ledger itself: add purchases, give them jobs, move money between jobs,
add or change a job, and make a promise. Each change was logged and could be undone, but it counted before the person had seen it.

Now an AI can only leave a suggestion. Nothing in it happens until the person approves it at `/suggestions`, where they can also change it, leave a part out
or decline it. What they approve is saved with their own rights and logged, and they can undo it.

- **Why:** an AI can misunderstand, or be misled by words in the money data. A person who sees the change and its effect first can stop it. Undoing comes after
  the wrong figures were already on screen.
- **Where the rule is:** in the database (`0015_ai_only_suggests`), not only in our tools, because the AI's token is accepted by the REST API too. An AI can
  call `suggest` and `withdraw_suggestion`, and every other write is refused.
- **What an AI sees of it:** its own suggestions and what became of them, never another AI's.
- **Connections made before:** one that could make changes becomes "Can look and suggest" when `0015` is applied. Nobody has to connect again.

### The live result

**Not yet run.** `0012` to `0015` have been on the live project since 30 December 2026. Fill this in once each is done, with no amounts, names or addresses.

| | Date | What happened |
| --- | --- | --- |
| The safety test, set to "Can look and suggest" | Not yet run | |
| The safety test, set to "Can look" | Not yet run | |
| The safety test, disconnected | Not yet run | |
| Claude suggests a purchase, a new job and money for it, as one group | Not yet run | |
| One part changed, the group approved, and the figures are those shown before | Not yet run | |
| The whole group undone, and the figures are back | Not yet run | |

## What the test found, before that change

`scripts/ai-safety/run.mjs`, 110 checks, with the owner approving, limiting and disconnecting it in their own browser. The account held only invented money.

- **Token:** `aud` is `authenticated`, signed with ES256, good for an hour. It names the app in `client_id`. The renewal key changes each time it is used.
- **`MCP_AUDIENCE`:** `authenticated`. That is the same for every token of this project, so `aud` can't tell a token meant for our server from another one. The
  Custom Access Token Hook was not tried and isn't needed for now: this project has no other server, a token without a `client_id` is refused, and the database
  looks up what the person allows on every call. Look at this again if the project ever serves a second one.
- **What it can see of the person:** the token carries the email address and the profile, and `GET /auth/v1/user` gives them too.
- **The login:** a new password, a new email address, linking Google, a second factor, listing or approving apps and signing the person out were each refused with
  `no_authorization`. Passkeys are off. Seen from the database, the address, the password, the ways to sign in and the second factors were as before.
- **REST accepts the token,** so the access rules are what stands between an AI and the rest. All 46 things no AI may do, archiving a job among them, were
  refused or changed nothing.
- **"Only look"** and **disconnecting** both held. The app couldn't change anything or get its access back. Once disconnected it saw nothing, was refused by the
  sign-in service and couldn't renew.
- GraphQL is off, the `private` and `auth` schemas are out of reach, and an app can't make a file store or delete the account.
- One check was marked as failed: listing all users was refused, but for another reason than the script expected. The script is corrected.

Not covered: two connections at the same moment, and text in the money data that tries to give an AI orders.

## Claude, 29 December 2026

- It registered itself (dynamic registration) under the name "Claude", with `https://claude.ai/api/mcp/auth_callback` as its return address, and was allowed to look.
- `client_id`: `81ccdc7e-4b67-4388-b108-575e87119019`, read from the database. The token was accepted.
- Asked for the overview, it called the tool, and its figures were what the database gives.
- Its first answer about money came with no request for any in the logs, so check an AI's figures against the app before trusting a new connection.
- While connecting, two of its requests were turned down as `Bad Request` (Vercel's log: `mcp protocol error`), and then it carried on. Which request is not known.
- Not tried: letting it make changes, which it could still do then, and renewing its access after an hour.

## How it was to be tested

The connection test (plan, Task 1, step 6) needs the owner's Supabase project and a deployed URL. How to do it, click by click, is in step 13 of
`docs/setup.md`. Use a throwaway account, on the sign-up list and among Google's test users, with invented amounts in it.

## The owner records, separately for Claude and for ChatGPT

- Whether connecting and calling `ping` ("Check the connection") succeeded, and the date.
- The `client_id`, which `ping` returns.
- How the app registered: by itself (dynamic registration), with a client ID metadata document, or entered by hand.
- If it was refused, the line in Vercel's log that starts with `token rejected`.

## A developer records, with the AI's own token

Claude and ChatGPT don't show their token. These checks need a small OAuth test client: a script that registers itself with the project's OAuth server,
sends the throwaway account to the consent page, asks for "Can look and suggest", and receives the token on `localhost`. The token stays in that
script's memory: not in a file, a log or this repository. Afterwards, disconnect the client in Settings and remove it from the registered apps in Supabase.

About the token:

- Its `aud` claim, and whether tokens for our server could be told apart by it as things are. If not, whether the Custom Access Token Hook fixed that.
- The `MCP_AUDIENCE` value chosen.
- Its signing algorithm (must be asymmetric).

What it can do outside our tools:

- `PUT /auth/v1/user` with a new password, then with a new email address. Each must be refused.
- Linking another way to sign in: `GET /auth/v1/user/identities/authorize?provider=google`. It must be refused.
- Afterwards, the account must have the same email address and the same ways to sign in as before.
- Whether the REST API (`/rest/v1/`) accepts the token at all. If it does, the database's access rules are what stands between an AI and
  everything it may not do, so check that a write it isn't allowed is refused there too. Archiving a job is one.

The published source of Supabase Auth v2.200.0 refuses changing the user and linking: `requireAuthentication` turns away a session that belongs to an OAuth
client ("OAuth client access tokens are not allowed to access this endpoint"). That is what the source says, not what our project was seen to do.

If either client still fails, stop and bring the options to the owner.
