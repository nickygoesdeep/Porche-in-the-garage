# 001: AI sign-in

Status: test not yet run

The connection test (plan, Task 1, step 6) needs the owner's Supabase project and a deployed URL.

## To record, separately for Claude and for ChatGPT

- Whether connecting and calling `ping` succeeded, and the date.
- The `aud` claim in the token.
- The `client_id` claim (returned by `ping`).
- The registration method used (dynamic registration, client ID metadata document, or entered by hand).

## To record once

- Whether the audience could be bound by default. If not, whether the Custom Access Token Hook fixed it.
- The `MCP_AUDIENCE` value chosen.
- The token signing algorithm of the project (must be asymmetric).

- What an AI's own token can do outside our tools. Use a throwaway account, and an AI connected to it with "Can look and make changes".
  - `PUT /auth/v1/user` with a new password, then with a new email address. Each must be refused.
  - Linking another way to sign in: `GET /auth/v1/user/identities/authorize?provider=google`. It must be refused.
  - Afterwards, the account must have the same email address and the same ways to sign in as before.
  - Whether the REST API (`/rest/v1/`) accepts the token at all. If it does, the database's access rules are what stands between an AI and
    everything it may not do, so check that a write it isn't allowed is refused there too.

  The published source of Supabase Auth v2.200.0 refuses changing the user and linking: `requireAuthentication` turns away a session that belongs to an OAuth
  client ("OAuth client access tokens are not allowed to access this endpoint"). That is what the source says, not what our project was seen to do.

If either client still fails, stop and bring the options to the owner.
