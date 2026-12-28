# 001: AI sign-in

Status: test not yet run

The connection test (plan, Task 1, step 6) needs the owner's Supabase project and a deployed URL. How to do it, click by click, is in step 13 of
`docs/setup.md`. Use a throwaway account, on the sign-up list and among Google's test users, with invented amounts in it.

## The owner records, separately for Claude and for ChatGPT

- Whether connecting and calling `ping` ("Check the connection") succeeded, and the date.
- The `client_id`, which `ping` returns.
- How the app registered: by itself (dynamic registration), with a client ID metadata document, or entered by hand.
- If it was refused, the line in Vercel's log that starts with `token rejected`.

## A developer records, with the AI's own token

Claude and ChatGPT don't show their token. These checks need a small OAuth test client: a script that registers itself with the project's OAuth server,
sends the throwaway account to the consent page, asks for "Can look and make changes", and receives the token on `localhost`. The token stays in that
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
