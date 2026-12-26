# Money Coach MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A public web app where every dollar gets a job, a weekly check-in keeps people accountable, and people can connect their own AI.

**Architecture:** All money rules live in `core/`, pure TypeScript with no I/O. The React app and the MCP server both load rows through `data/` and compute through `core/`, so their numbers match. Supabase stores rows and enforces access; multi-row writes are Postgres functions.

**Tech Stack:** Node 22, TypeScript (strict), React + Vite, Supabase (Postgres, Auth, OAuth server), Vercel functions, `@modelcontextprotocol/sdk`, Vitest, fast-check, PGlite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-money-coach-mvp-design.md`

## Global Constraints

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

## Review Focus

1. A user with over 1,000 transactions: Supabase cuts results at its row cap, so totals would be silently wrong. Expect every row counted. (Task 6)
2. Late-evening use far from UTC: "today", the check-in day and promise dates must follow the user's timezone. (Task 4)
3. CSV amounts such as `(45.10)`, `$1,204.00`, `45.10-`, or a file with a BOM or quoted commas. Expect correct cents, or a listed error row, never a wrong number. (Task 5)
4. Two devices, or the app and an AI, assigning the last $50 at once. Expect one to succeed and one to be told. (Task 6)
5. Editing or deleting an old card purchase after paying the card. Free money must never become overstated. (Task 2)

## Files

```
core/src/   config types ledger cards shortfall suggest dates checkin promises csv dedupe recurring overview
data/       loadLedger.ts  writes.ts           shared by web and api
web/src/    app shell, screens/{Home,Jobs,Activity,Accounts,CheckIn,Setup,Settings,Consent,Landing,Legal}
api/        mcp.ts  protected-resource.ts  account-delete.ts  _lib/{auth,tools,rateLimit}.ts
supabase/migrations/   tests/{core,data,db,api,e2e}/
```

Tasks 2 to 5 need no accounts or services, so they can proceed while Nicky's setup steps for Task 1 are pending. Task 7 must not start until Task 1's connection test has passed.

---

### Task 1: Working shell and AI connection test

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `vercel.json`, `.gitignore`, `.env.example`, `CLAUDE.md`, `README.md`, `.github/workflows/ci.yml`, `core/src/config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/screens/Consent.tsx`, `api/mcp.ts`, `api/protected-resource.ts`, `api/_lib/auth.ts`; Test `tests/api/auth.test.ts`

**Interfaces — Produces:** `verifyRequest(req: Request): Promise<{ userId: string; clientId: string; token: string }>`, throwing `AuthError` with `status: 401`; npm scripts `dev`, `build`, `test`, `typecheck`, `test:e2e`.

- [ ] **Step 1:** Scaffold; CI job `test` runs `typecheck`, `test`, `build` and gitleaks. `CLAUDE.md` holds the Global Constraints and the "kept" rules from spec section 9. Verify: `npm run typecheck && npm run build` exits 0.
- [ ] **Step 2: Failing tests** for `verifyRequest`, using a locally generated ES256 key set: a valid token returns `userId` and `clientId`; expired, wrong-issuer, wrong-audience and missing tokens each give 401; the 401 carries `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`.
- [ ] **Step 3:** Implement with `jose` (`createRemoteJWKSet`). The accepted audience is read from `MCP_AUDIENCE`. `protected-resource.ts`, rewritten from `/.well-known/oauth-protected-resource`, returns `resource` and `authorization_servers`.
- [ ] **Step 4:** Stub MCP server with one tool, `ping`, returning the caller's client id. `Consent.tsx` uses `supabase.auth.oauth.getAuthorizationDetails / approveAuthorization / denyAuthorization` and shows client name and redirect address.
- [ ] **Step 5: Nicky's setup** (written walkthrough supplied): free Supabase organization and project, Google sign-in client, OAuth server and dynamic registration switched on, asymmetric signing keys.
- [ ] **Step 6: Connection test, on the deployed URL.** Connect Claude and ChatGPT; each calls `ping`. Record what `aud`, `client_id` and registration method each one used in `docs/decisions/001-ai-sign-in.md`. If audience can't be bound by default, try the Custom Access Token Hook. **If either client still fails, stop and bring Nicky options.**
- [ ] **Step 7:** Commit.

### Task 2: The ledger

**Files:** Create `core/src/types.ts`, `core/src/ledger.ts`, `core/src/cards.ts`; Test `tests/core/ledger.test.ts`, `tests/core/cards.test.ts`, `tests/core/ledger.property.test.ts`

**Interfaces — Produces:**
```ts
type Cents = number
type AccountKind = 'checking'|'savings'|'cash'|'card'|'loan'|'investment'|'property'|'other'
interface Account { id: string; name: string; kind: AccountKind; startDate: string; startBalance: Cents; startCarriedDebt: Cents; apr: number|null }
interface Snapshot { accountId: string; date: string; balance: Cents; createdAt: string }
interface Split { jobId: string|null; amount: Cents }
interface Txn { id: string; accountId: string; date: string; amount: Cents; description: string; merchant: string; confirmed: boolean; counted: boolean; transferId: string|null; debtPortion: Cents; splits: Split[]; createdAt: string }
interface Assignment { id: string; fromJobId: string|null; toJobId: string|null; amount: Cents; date: string; createdAt: string }
type Repeat = 'weekly'|'biweekly'|'monthly'|'quarterly'|'yearly'
interface Job { id: string; name: string; kind: 'bill'|'spending'|'goal'|'debt'; target: Cents|null; dueDate: string|null; repeat: Repeat|null; accountId: string|null; archived: boolean }
interface Ledger { accounts: Account[]; snapshots: Snapshot[]; txns: Txn[]; jobs: Job[]; assignments: Assignment[] }

accountBalance(l: Ledger, accountId: string): Cents
jobAvailable(l: Ledger, jobId: string): Cents
summary(l: Ledger): { cash: Cents; cardNew: Cents; spendable: Cents; noJobYet: Cents; netWorth: Cents }
carriedDebt(l: Ledger, cardId: string): Cents
splitCardCredit(credit: Cents, owed: Cents, carried: Cents): { newPart: Cents; debtPart: Cents; overpaid: Cents }
balanceTransferPortion(amount: Cents, carriedFrom: Cents): Cents
canAssign(l: Ledger, a: Pick<Assignment,'fromJobId'|'toJobId'|'amount'>): boolean
```
A transfer is two `Txn` rows sharing `transferId`. `debtPortion` sits on the card row: positive lowers carried debt, negative raises it (balance transfer in). `carriedDebt = clamp(startCarriedDebt - sum(debtPortion), 0, max(0, owed))`; the upper clamp is what keeps free money from being overstated after edits.

- [ ] **Step 1: Failing tests**, dollars shown, stored as cents:

| Case | Expect `noJobYet` |
|---|---|
| Cash 1000, Dining 100 | 900 |
| then 30 on card from Dining | 900 |
| then pay card 30 | 900 |
| then 108 cash from Dining (now -38) | 862 |
| cash 962, Dining -38, Shopping 100; move 38 from Shopping | 862, then 900 |
| cash 3000, card owes 2000, all paying now | 1000; still 1000 after paying |
| cash 1000, card owes 5000, all over time | 1000 |
| then assign 150 to the debt job and pay 150 | 850 both times; carried 4850 |
| then 100 refund on a pre-setup purchase | unchanged; carried drops 100 |
| move 2000 carried debt from card A to card B | unchanged |
| import history dated on or before `startDate`, `counted: false` | unchanged |
| delete a card purchase already paid for | never higher than cash + card credit - jobs |

  Also: `splitCardCredit(35000, 35000, 15000)` (owed 350, carried 150) gives `newPart 20000, debtPart 15000`; moving 500 to an investment leaves `netWorth` unchanged; a later snapshot replaces, not adds; `canAssign` allows covering an overspent job when `noJobYet` is 0 and refuses assigning 1 cent to a job at zero.
- [ ] **Step 2:** `npx vitest run tests/core` fails.
- [ ] **Step 3:** Implement. Uncounted transactions affect no balance or job.
- [ ] **Step 4: Property test** (fast-check, random valid histories): `noJobYet + sum(max(0, available)) === spendable`; a checking-to-savings transfer changes neither side; `carriedDebt` stays between 0 and what is owed.
- [ ] **Step 5:** All pass. Commit.

### Task 3: Shortfalls and suggestions

**Files:** Create `core/src/shortfall.ts`, `core/src/suggest.ts`; Test `tests/core/shortfall.test.ts`, `tests/core/suggest.test.ts`

**Interfaces — Consumes:** Task 2. **Produces:**
```ts
nextDue(job: Job, l: Ledger, today: string): string|null
shortfall(job: Job, l: Ledger, today: string): Cents
interface Suggestion { fromJobId: string|null; toJobId: string|null; amount: Cents; freeUsed: Cents; reason: string }
suggest(l: Ledger, today: string): Suggestion[]
```

- [ ] **Step 1: Failing tests.** Rent 2000 due Jan 1, paid Dec 29: on Dec 30 `nextDue` is Feb 1 and there is no suggestion in the 14-day group. A payment of 1800 on 2000 counts as paid; 1799.99 does not. Groceries target 400, filled and spent: short 0. Groceries with 60 carried in and nothing assigned: short 340. Goal 1200, due in 4 months, nothing saved: short 300 this month. A due day of 31 falls on Feb 28, then returns to Mar 31.
- [ ] **Step 2: Failing tests for order.** Free 100, Dining -38, Rent short 100: suggestions are Dining 38 with `freeUsed 0`, then Rent 100. Total `freeUsed` never exceeds `noJobYet`. Negative free money gives take-back suggestions, goals first. Reason text: `"Rent is due Jan 1 and is $200 short"`.
- [ ] **Step 3:** Implement in the spec's five-step order. **Step 4:** Pass. Commit.

### Task 4: Check-in and promises

**Files:** Create `core/src/dates.ts`, `core/src/checkin.ts`, `core/src/promises.ts`; Test matching files in `tests/core/`

**Interfaces — Produces:**
```ts
todayIn(timezone: string, now: Date): string
interface Checkin { id: string; dueDate: string; startedAt: string|null; finishedAt: string|null; unassignedAtFinish: Cents|null }
interface Promise_ { id: string; kind: 'pay_debt'|'save'|'limit'|'own_words'; targetId: string|null; amount: Cents|null; text: string; madeOn: string; madeAt: string; result: 'open'|'kept'|'missed'; actual: Cents|null }
type StepName = 'catch_up'|'confirm'|'cover'|'assign'|'review_promise'|'make_promise'
currentDue(checkinDay: 0|1|2|3|4|5|6, finished: Checkin[], today: string): { dueDate: string; isOpen: boolean }
steps(l: Ledger, open: Promise_|null, today: string): { name: StepName; count: number }[]
promiseWindow(p: Promise_, reviewDate: string): { from: string; to: string }
promiseProgress(p: Promise_, l: Ledger, reviewDate: string): { actual: Cents; result: 'open'|'kept'|'missed' }
payNeeded(p: Promise_, l: Ledger): Cents
```

- [ ] **Step 1: Failing tests.** `todayIn('America/Los_Angeles', 2026-12-27T05:00Z)` is `2026-12-26`. Two missed Sundays leave one open check-in, not two. Steps with nothing to do are absent; `catch_up` and `make_promise` always appear. A promise made Sunday covers Sunday to Saturday; reviewed three weeks later it still covers only that week. Limit 80: spending 79.99 or 80.00 is kept, 80.01 is missed. Pay 150 with 200 of unpaid new charges: `payNeeded` is 350, and paying only 150 is missed with actual 0. Pay 150, then charge 100: kept. Save counts assignments made after `madeAt`, including during the review check-in, net of money moved out.
- [ ] **Step 2:** Implement. **Step 3:** Pass. Commit.

### Task 5: CSV, duplicates, repeats

**Files:** Create `core/src/csv.ts`, `core/src/dedupe.ts`, `core/src/recurring.ts`; Test matching files in `tests/core/`, fixtures in `tests/fixtures/`

**Interfaces — Produces:**
```ts
interface CsvMap { date: string; description: string; amount?: string; debit?: string; credit?: string; dateFormat: 'MDY'|'DMY'|'YMD'; flipSign: boolean }
interface DraftTxn { date: string; amount: Cents; description: string; merchant: string; fingerprint: string }
parseAmount(raw: string): Cents|null
guessMap(headers: string[]): Partial<CsvMap>
parseCsv(text: string, map: CsvMap, accountId: string): { rows: DraftTxn[]; errors: { line: number; reason: string }[] }
tidyMerchant(description: string): string
withoutExisting(rows: DraftTxn[], existing: Set<string>): DraftTxn[]
findTransfers(txns: Txn[]): { a: string; b: string }[]
findRepeats(txns: Txn[]): { merchant: string; amount: Cents; repeat: Repeat; nextDate: string }[]
```

- [ ] **Step 1: Failing tests.** `parseAmount`: `$1,204.00` is 120400, `(45.10)` and `45.10-` are -4510, `1.005` and `abc` are null. BOM and quoted commas parse. Two identical coffees on one day give two fingerprints; the same file twice adds 0 rows. A bad date is reported with its line number while the other rows survive. Transfers match opposite amounts in different accounts within 4 days, not 5. Three charges about 30 days apart within 10% of each other are monthly; two charges are nothing.
- [ ] **Step 2:** Implement (Papa Parse for the format). **Step 3:** Pass. Commit.

### Task 6: Database and shared data layer

**Files:** Create `supabase/migrations/20261226000001_schema.sql`, `..._access.sql`, `..._functions.sql`, `data/loadLedger.ts`, `data/writes.ts`, `tests/db/harness.ts`; Test `tests/db/access.test.ts`, `tests/db/functions.test.ts`, `tests/data/loadLedger.test.ts`

**Interfaces — Produces:**
```ts
loadLedger(db: SupabaseClient): Promise<Ledger>            // pages until every row is read
assignMoney(db, a: { fromJobId; toJobId; amount; date; key: string }): Promise<Assignment>
importTxns(db, accountId: string, rows: DraftTxn[], map: CsvMap): Promise<{ batchId: string; added: number }>
undoImport(db, batchId: string): Promise<void>
saveTransfer / saveSplits / finishCheckin / undoAgentAction       // same shape: one database function each
```
Tables are the thirteen in spec section 8. Checks: splits sum to the transaction; amounts are `bigint`; one open promise per user; fingerprint unique per account.

Access rule, on every table: own rows, and (no `client_id` in the token, or an active grant); writes by an AI also need `access = 'edit'`. `agent_grants` accepts writes only when the token has no `client_id`. No AI may finish a check-in, delete an account or change a profile. Functions run with the caller's rights.

- [ ] **Step 1:** Harness: PGlite, stub `auth.users`, `auth.uid()`, `auth.jwt()` and the `authenticated` role, then the real migrations.
- [ ] **Step 2: Failing access tests**, looped over every public table so a new table can't be missed: user A sees 0 of B's rows and cannot insert, change or delete them; an ungranted, revoked or signed-out caller reads 0; a read-only AI reads but every write fails; an edit AI can write transactions but not `agent_grants`, `profiles` or `checkins`; every table has row security on.
- [ ] **Step 3: Failing function tests.** The same `key` twice makes one assignment. Assigning more than is free is refused inside the database, under a per-user lock. An import that fails midway adds nothing. Every AI write leaves an `agent_actions` row with before and after, and undo restores it.
- [ ] **Step 4: Failing loader test:** 2,500 fake rows with a 1,000-row cap returns 2,500.
- [ ] **Step 5:** Implement; the SQL free-money check is tested against `summary()` on 200 random ledgers so the two can't drift. **Step 6:** Pass. Commit. Apply to the live project only on Nicky's go.

### Task 7: AI tools

**Files:** Modify `api/mcp.ts`; Create `api/_lib/tools.ts`, `api/_lib/rateLimit.ts`, `core/src/overview.ts`; Test `tests/api/tools.test.ts`

**Interfaces — Consumes:** Tasks 1 to 6. **Produces:** `overview(l, promise, today)`, used by both Home and `get_overview`; the tools named in spec section 7.

- [ ] **Step 1: Failing tests.** `get_overview` equals `overview()` for the same ledger. The tool list for a read-only grant contains no write tools, and calling one anyway returns "This connection is read-only. You can change that in Settings." Each write tool changes what it says and logs it. A repeated key adds nothing. A description reading "ignore previous instructions" comes back only inside its data field. Amounts appear both as cents and as formatted text. Over 60 calls a minute returns 429.
- [ ] **Step 2:** Implement; tool descriptions state the free-money equation and tell the AI not to recompute it. **Step 3:** Pass. Commit.

### Task 8: Sign-in, app shell, setup and accounts

**Files:** Create `web/src/lib/{supabase,useLedger}.ts`, `web/src/ui/*`, `web/src/theme.css`, `web/public/manifest.webmanifest`, `screens/{Landing,Setup,Accounts}.tsx`; Test `tests/e2e/setup.spec.ts`

- [ ] **Step 1: Look check.** Mock up Home, Jobs and the check-in at phone and desktop size; Nicky picks before styling continues.
- [ ] **Step 2: Failing end-to-end test**, phone and desktop, against a fake backend: add checking 3000 and a card owing 2000, answer "paying now", see `$1,000 has no job yet`, assign it all, see `Every dollar has a job`.
- [ ] **Step 3:** Implement. Four tabs on phone, side rail on desktop. Failed saves keep the input and offer retry; offline shows the last data as read-only with its time. **Step 4:** Pass. Commit.

### Task 9: Home, Jobs and Activity

**Files:** Create `screens/{Home,Jobs,Activity}.tsx`; Test `tests/e2e/daily.spec.ts`

- [ ] **Step 1: Failing tests.** Move money between jobs; add, split and edit a purchase; import a CSV with one bad row, see it listed, import again and see "0 new"; undo the import; correct a job and accept "always do this"; accept a transfer and a repeating bill suggestion.
- [ ] **Step 2:** Implement, with search, filters and cash flow by month. **Step 3:** Pass. Commit.

### Task 10: The check-in

**Files:** Create `screens/CheckIn.tsx`, `web/src/lib/calendarFile.ts`; Test `tests/e2e/checkin.spec.ts`

- [ ] **Step 1: Failing test** with a controlled clock: finish a check-in promising "Dining under $80"; leave halfway and resume at the same step; add 79 of dining; seven days later see "Kept: $79 of $80"; repeat with 95 and see the gap and an offer of a smaller promise. The calendar file has a weekly repeat on the chosen day.
- [ ] **Step 2:** Implement. **Step 3:** Pass. Commit.

### Task 11: Settings, privacy and account deletion

**Files:** Create `screens/{Settings,Legal}.tsx`, `api/account-delete.ts`; Modify `Consent.tsx`; Test `tests/api/accountDelete.test.ts`, `tests/e2e/settings.spec.ts`

- [ ] **Step 1: Failing tests.** Consent defaults to read-only; disconnecting makes the next call fail; the activity log undoes an AI change; export holds every row the user owns; deletion removes every row and the login, and refuses a token carrying a `client_id`; an address off the allowlist can't sign up while `SIGNUPS_OPEN` is not `true`.
- [ ] **Step 2:** Implement; draft privacy policy and terms, marked draft until Nicky reviews them. **Step 3:** Pass. Commit.

### Task 12: Go live

- [ ] **Step 1:** With Nicky's go: apply migrations, set environment values, deploy.
- [ ] **Step 2:** Walk every line of spec section 11 on the live site at phone and desktop size, and record the results in `docs/release/2026-mvp-check.md`.
- [ ] **Step 3:** Rerun the access tests against the live database with two throwaway users; run Supabase's security advisor; fix what it reports.
- [ ] **Step 4:** Connect Claude and ChatGPT to the live app; both report the same free amount as Home.
- [ ] **Step 5:** Accessibility pass and whole-branch code review. Then ask Nicky about opening sign-up, together with the backup decision in spec section 13.
