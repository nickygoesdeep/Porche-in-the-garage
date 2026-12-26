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

If either client still fails, stop and bring the options to the owner.
