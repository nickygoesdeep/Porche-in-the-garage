# Money coach (app name from `APP_NAME` in `core/src/config.ts`)

Spec: `docs/superpowers/specs/2026-12-26-money-coach-mvp-design.md`. Plan: `docs/superpowers/plans/2026-12-26-money-coach-mvp.md`.

Before calling work done: `npm run typecheck && npm test && npm run build`.

## Constraints

- Amounts are integer cents. USD only. No floats in stored or computed money.
- Balances are signed: money owed is negative. Dates are `YYYY-MM-DD` strings in the user's timezone.
- Only money the user already has can be assigned. Nothing is assigned automatically.
- No tool or screen moves real money. No personalised investment advice.
- Row-level security on every table. The service key is used only by account deletion.
- Never log amounts, descriptions or tokens. Every caught error is recorded or shown.
- The repo is public: no secrets and no real financial data; sample data is invented.
- Status never by colour alone; 44pt touch targets; reduced motion respected; light and dark.
- The app name comes from `APP_NAME` in `core/src/config.ts` (working value `"Garage"`).
- Production migrations, opening sign-up, and paid services each need Nicky's go.

## Working rules

- Row-level security everywhere, and tested.
- Migrations are committed files.
- Tidy data once, at the point of entry.
- Every failure is recorded, never swallowed.
- One job per module.
- Tests go in the same PR.
- `main` is protected.
- Production database changes happen only on Nicky's go.
- Plain CI.
- CI scans for secrets.
