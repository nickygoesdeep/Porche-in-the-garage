# Money coach MVP: design

Status: approved by Nicky 2026-12-26, except the database location in section 13, which is proposed.

Labels: **[Nicky]** = decided by Nicky. **[Call]** = the author's decision, open to correction.

## 1. Intent and why

Nicky has been using ChatGPT to manage money and found it "very very useful" for three things: knowing where the money is, being kept accountable, and "ensuring that every last penny I have is working for me." This app makes those three things a product, for the public, and lets people bring their own AI to it.

- **[Nicky]** A money coach: every dollar gets a job, with weekly check-ins. Monarch's basics sit underneath.
- **[Nicky]** The app runs the check-in with fixed rules. People connect their own AI to go deeper.
- **[Nicky]** Works on mobile and desktop. Public. Repo: `nickygoesdeep/Porche-in-the-garage`. Vercel and Supabase available. Reuse what SlipTrack taught us.
- **[Nicky]** Done means a functional MVP.

### What we take from Monarch

| Works in Monarch | What we do |
|---|---|
| All accounts in one place | Accounts and net worth, underneath the coach |
| Cash flow and monthly review | A weekly check-in that ends in a decision, plus a simple cash flow view |
| Recurring bills | Bills are jobs with due dates; repeats are detected from history |
| Rules that tidy transactions | Merchant rules, learned from corrections |
| Official AI connector (live since 2026-10-21) | Same idea, but the AI can also see jobs, check-ins and promises |

Common complaints are price and unreliable bank sync. The MVP does not depend on bank sync.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A new user can go from nothing to every dollar assigned in one sitting, on a phone.
2. A weekly check-in takes about three minutes and ends with one promise.
3. Next week the app checks that promise against what happened.
4. Claude and ChatGPT can connect, see the same numbers as the app, and, if allowed, help.
5. Each user's data is private from every other user, enforced in the database.

**Non-goals for the MVP**: built-in AI chat, automatic bank connections (first follow-up, section 11), household sharing, investment holdings, App Store build, non-USD currencies, subscriptions/payments, push or email notifications.

**Anti-goals**: this is a failure if
- any number differs between the app and a connected AI;
- the app says money is free when it is not;
- an AI can move real money, or change anything without permission;
- the check-in feels like bookkeeping homework, or scolds;
- it gives personalised investment advice.

## 3. How the money works

This is the core of the product. All amounts are integer cents. USD only.

### Accounts
Two groups:
- **Spendable**: checking, savings, cash, credit card. These feed the jobs.
- **Tracked**: loans, investments, property, other. Net worth only; the user updates the balance.

**Starting point [Call].** Each spendable account has a starting balance and a start date. Transactions dated on or before the start date are *history*: they appear in Activity, cash flow and repeating-bill detection, but never change balances, jobs or free money. So importing 90 days of old purchases is safe. A purchase on the start date itself can be switched to count if it wasn't in the starting balance.

A spendable account's balance is its starting balance plus its counted transactions. Correcting a balance creates a visible adjustment transaction.

A tracked account's balance is its latest entered balance plus transfers made since. Investing $500 therefore doesn't make net worth drop. A loan payment lowers the loan by the full payment, labelled as an estimate, until the user enters the real balance (which includes interest).

### Jobs
A job is a named purpose for money: *Rent*, *Groceries*, *Emergency fund*, *Visa debt*. Kinds: `bill` (due day), `spending`, `goal` (target amount, optional date), `debt` (linked to one card or loan). Spending jobs may have a monthly target; goals and debts may have a target by a date; bills have an amount, a next due date and a repeat (weekly, every two weeks, monthly, quarterly, yearly).

- `available = money assigned to the job - spending from the job` (refunds add back). It carries forward; nothing resets at month end.
- Money is assigned from "no job yet", or moved between jobs.
- Only money the user already has can be assigned. Expected paychecks never count. **[Nicky, as proposed 2026-12-26]**

### The one equation

```
cash        = sum of checking, savings and cash balances
card_new    = sum over cards of (owed - carried_debt)
spendable   = cash - card_new
no_job_yet  = spendable - sum(max(0, available)) over all jobs
```

- **Card balances at setup [Call].** For each card, setup asks how much the user is paying off now and how much over time. The *over time* part is `carried_debt` and is left out of the equation, otherwise a new user with $5,000 of old card debt would start deep in the red. The *paying now* part counts immediately, so cash needed for this month's card bill is never called free.
- A card purchase counts against its job immediately. Paying the card for it later changes nothing, because the money was already spent.
- A card payment covers new charges first; anything beyond that reduces `carried_debt` and is spending from that card's `debt` job. The split is fixed when the payment is recorded, and the user can edit it. `carried_debt` itself is never stored: it is worked out by replaying the card's transactions in date order (within a day: debt moved in, then charges, then credits) and keeping it between zero and what is owed after each one. The same transactions therefore always give the same answer, and undoing a mistake fully undoes it.
- A card refund works the same way: it reduces new charges and goes back to its job; any part beyond new charges reduces `carried_debt` and does not add money to a job.
- Moving a balance from one card to another moves `carried_debt` with it, carried debt first. Only the fee is spending.
- An overspent job (`available < 0`) has already eaten into `no_job_yet`. That is why it is clipped at zero: the free number is never overstated. Covering it from another job gives that money back. Covering it from "no job yet" costs nothing further, because it has already been taken out.
- An assignment is allowed if it leaves `no_job_yet` at zero or above, or doesn't lower it.
- `no_job_yet < 0` means more has been assigned than exists. The app says so and asks which job to take it from.
- A transfer between checking, savings and cash changes nothing. Card payments and card-to-card transfers follow the rules above. A transfer to a tracked account is spending from a job.
- A purchase with no job reduces `no_job_yet` until it is given one.
- Income arrives with no job.

Worked example, which must be a test: cash $1,000, Dining $100, so $900 free. Spend $30 on a card: Dining $70, still $900 free. Pay the card $30: still $900 free. Spend $108 more on Dining: Dining is -$38 and free is $862. (With a Shopping job in the picture, moving $38 from Shopping to Dining brings Dining to $0 and free back up by $38.)

Other cases that must be tests: the setup card balance paid now and paid over time; a refund on a pre-setup purchase; a card-to-card balance transfer; importing history from before the start date; covering overspending when free money is zero.

### When a job is short [Call]
- **Bill:** `short = max(0, amount - already paid toward it - available)` for the first unpaid due date. A due date counts as paid once it has received 90% of the amount, or the user marks it paid. An unpaid bill stays due and is shown as overdue.
  - Which due date a payment belongs to is worked out fresh each time: the nearest one, or an earlier one that is still unpaid, never a later one. So a late payment, a late bank entry or a deleted payment sorts itself out. A payment that was returned cancels out.
  - If a past date is at least 75% paid and the next payment is clearly for the following one, the past date is closed. A single low electric bill doesn't make later months look overdue, and half-paid rent stays visible.
  - Paying more than half a cycle early needs "mark paid".
- **Spending with a monthly target:** `short = max(0, target - (carried in from last month + assigned this month))`. A job that was filled and spent is not refilled in the same month.
- **Goal, debt or yearly bill with a date:** what's left, divided evenly over the months remaining, less what was assigned this month. Money already spent from a goal with a date counts toward it, so buying the flights doesn't raise the ask. A goal without a date, like an emergency fund, asks to be refilled.

### Suggestions (fixed rules)
When there is money with no job, suggest in this order, stopping when it runs out:
1. overspent jobs (this uses up none of the free money);
2. bills due in the next 14 days that are short;
3. spending jobs that are short this month;
4. when next month starts within 14 days: bills due in its first two weeks, then next month's spending targets;
5. later bills, goals and debts with a date, earliest first;
6. debts without a date, highest interest rate first if entered; then goals without a date.

If `no_job_yet` is negative, the app instead suggests which jobs to take money back from, starting with goals.

Every suggestion states its reason ("Rent is due Jan 1 and is $200 short"). The user accepts, edits or skips. Nothing is assigned automatically.

## 4. The weekly check-in

The user picks a day at setup (default Sunday). It opens on that day and stays open until done. Doing it early is allowed; a missed week is skipped, not stacked up. A new user's first check-in is at least four days after setup.

1. **Catch up.** Import or add what's new; confirm each spendable balance matches the bank.
2. **Confirm purchases.** Swipe through transactions without a confirmed job; the likely job is preselected.
3. **Cover overspending.** Choose where it comes from.
4. **Give every dollar a job.** The suggestions above. Finishing with money unassigned is allowed; it is recorded, not blocked.
5. **Last week's promise.** The app shows whether it was kept.
6. **This week's promise.** One only.

Steps with nothing to do are skipped. Progress is saved, so a user can leave and return.

*Order changed from the first sketch: purchases must be confirmed before the free number is right.* **[Call]**

**Promises**

| Kind | Example | Checked by |
|---|---|---|
| Pay debt | "$150 to the Visa" | The part of card payments that went to `carried_debt` (for a loan, the payments) |
| Save | "$100 to Emergency fund" | Net amount assigned to that job after the promise, up to the review |
| Limit | "Dining under $80" | Spending from that job |
| Own words | "Call about the insurance" | The user says yes or no |

**Dates [Call].** A promise runs from the day it's made for seven days, or until the day before the next check-in if that comes sooner. Someone back after three weeks away is judged on that one week only. For debt payments the review day itself also counts, up to seven days after the promise, because payments often post late.

A promise less than four days old isn't judged yet. If someone finishes a check-in late and the next one opens a day or two after, the promise carries over: that check-in skips both promise steps, and the promise gets its full seven days.

A pay-debt promise is also kept if the user paid the full amount the app told them to pay, even if new purchases used part of it, or if the debt is now fully paid off. Moving debt between cards and loans never counts as paying it off.

**The user has the last word [Call].** The app can't see a payment still in transit, or tell whether a purchase came before or after the promise that day. When it works out "missed", the user can answer "I did keep it". The result is then `kept`, marked as the user's answer, and the app's number is still shown.

If a card has unpaid new charges, a pay-debt promise says so up front: "$150 off the old balance means paying $350, because $200 is this month's purchases."

Result is `kept` or `missed`, with the actual number shown. Results freeze when the check-in finishes. If a late purchase changes the number, the result stays and the app shows a note. Tone: plain and warm. A miss shows the gap and offers a smaller promise. No guilt, no red screens.

**Reminder:** the MVP offers a calendar file with a weekly repeating event, plus an in-app banner. **[Call]** This needs no email or push service.

## 5. Screens

```
PHONE: Home                         Tabs
+------------------------------+    Home | Jobs | Activity | Accounts
| $412 has no job yet          |    Settings opens from Home
| [ Give it a job ]            |
|------------------------------|    DESKTOP
| Check-in is ready   ~3 min > |    Same four sections in a side rail;
| Promise: $150 to Visa  $90 / |    Jobs and Activity use a wider table.
|------------------------------|
| Next bills                   |
|   Rent      Jan 1   ready    |
|   Phone     Jan 4   $20 short|
| Net worth   $18,240          |
+------------------------------+
```

- **Home**: free money, check-in, current promise, next bills, net worth.
- **Jobs**: each job's available and target; assign and move money.
- **Activity**: transactions, search, filter, add, split, import, merchant rules; cash flow by month.
- **Accounts**: balances, update, net worth over time.
- **Settings**: check-in day, connected AIs, AI activity log, export, delete account.
- **Setup**: add accounts, say how much of each card balance is being paid now or over time, pick from starter jobs, give every dollar a job.
- **Public pages**: a short landing page, privacy policy, terms.

Look: calm and confident, readable at a glance, one-thumb on a phone. Not SlipTrack's dark sports look, not a casino, not a spreadsheet. Light and dark. Status never by colour alone; 44pt touch targets; reduced motion respected. Visual detail is left to the builder, but Nicky sees Home, Jobs and the check-in before the rest is styled.

## 6. Getting data in

- **By hand**: add, edit, split, transfer, refund.
- **CSV**: pick the account, map columns (remembered per account), preview, import, undo the whole import. Supports a single signed amount, separate debit and credit columns, or an unsigned amount with a debit/credit type column. A row that can't be read is reported with its line number, never guessed or dropped.
- **Duplicates**: matched by account, date, amount and the bank's own description (ignoring case and spacing, so later merchant clean-up changes can't double old rows), with a counter so two identical coffees on one day both survive. Re-importing the same file adds nothing.
- **Transfers**: opposite amounts in two of the user's accounts within four days are suggested as a transfer, never merged silently.
- **Merchant rules**: correcting a job offers "always do this for this merchant".
- **Repeating bills**: three or more charges from one merchant at a steady interval and similar amount are suggested as a bill.

Raw CSV files are parsed in the browser and never stored.

## 7. Connecting an AI

A remote MCP server at `/api/mcp`. The user pastes one URL into Claude or ChatGPT, signs in, and picks an access level.

**Access levels [Call]**
- **Read only** (default): sees everything the app shows.
- **Read and edit**: can also do the write actions below.

| Read | Write (Read and edit only) |
|---|---|
| `get_overview` | `add_transactions` |
| `list_accounts` | `categorize_transactions` |
| `list_transactions` | `assign_money` (including between jobs) |
| `list_jobs` | `create_job`, `update_job` |
| `get_checkin` (steps and suggestions) | `set_promise` |
| `get_promises` | |
| `get_cash_flow`, `get_net_worth_history` | |

- No tool moves real money, deletes accounts, changes access, or exports login details. An AI cannot finish a check-in; that stays with the person.
- Every AI change is logged with the app's name, time, and before and after, and can be undone in Settings.
- Write calls take an idempotency key, so a retry never doubles an entry.
- Tool descriptions explain the equation in section 3, so an AI explains the numbers correctly and doesn't do its own arithmetic.
- Bank descriptions are untrusted text. They are returned as labelled data fields, never mixed into instructions.
- Disconnecting takes effect on the next call.

**Sign-in:** Supabase Auth's OAuth 2.1 server (beta, included in all plans), with our own consent page. Verified: it publishes S256 support, and the token carries `client_id`. Supabase has no custom read/edit scopes, so our access level lives in our own table and the database enforces it.

**Main technical risk:** ChatGPT expects the token to name our server as its audience, and Supabase doesn't document support for that. **The first build task is a small test that connects both Claude and ChatGPT to a stub server.** If either fails, stop and bring Nicky the options before building section 7.

## 8. Architecture

| Part | Single job |
|---|---|
| `core/` | Pure TypeScript money rules: balances, jobs, suggestions, promises, duplicates. No network, no database |
| `web/` | React + Vite + TypeScript app; installable from the browser |
| `api/mcp` | Vercel function: checks the token, calls `core/`, returns tool results |
| `supabase/migrations/` | Tables, access rules, atomic write functions |

The app and the MCP server both compute through `core/`, so they cannot disagree. Writes that touch several rows (assigning, importing, splitting, finishing a check-in) are single database functions, so they fully happen or don't.

**Tables:** `profiles`, `accounts`, `balance_snapshots`, `transactions`, `transaction_splits`, `jobs`, `assignments`, `merchant_rules`, `import_batches`, `checkins`, `promises`, `agent_grants`, `agent_actions`. Transactions carry `source` and `external_id` so a bank feed can be added later. Every row carries `user_id`.

**Access rules**
- Row-level security on every table: a user reaches only their own rows.
- Requests with a `client_id` in the token also need an active grant to read, and an edit grant to write. `agent_grants` is writable only by the app itself, never by a connected AI.
- The MCP server uses the user's token, never the all-powerful service key. The service key is used only for account deletion.
- `/api/mcp` validates issuer, audience and expiry, limits request rate, and never logs amounts, descriptions or tokens.

**Sign-in for people:** Google. **[Call]** Supabase's built-in email isn't meant for production volume, and SlipTrack already uses Google. No passwords.

## 9. Carried over from SlipTrack

Kept: row-level security everywhere and tested; migrations as committed files; tidy data once at the point of entry; every failure recorded, never swallowed; one job per module; tests in the same PR; protected `main`; production database changes only on Nicky's go; plain CI.

Left out for now: the multi-reviewer audit pipeline, generated context packets, version-bump hooks. They solve problems this project doesn't have yet.

Because the repo is public: no secrets or real financial data in commits, sample data is invented, and CI scans for secrets.

## 10. Errors and testing

- Failed saves keep the user's input and offer a retry. Offline shows the last loaded data as read-only, with its time.
- A bad CSV row is listed with its reason; good rows can still be imported.
- `core/`: test-first, including the worked example and generated random histories that check the equation always balances.
- Database: tests run the real migrations in an in-process Postgres (PGlite; this Mac has no Docker) and prove that user A can't reach user B, a read-only AI can't write, and a disconnected AI can't read.
- MCP: every tool, both access levels, retries.
- End to end: setup, import, check-in, and next week's promise result, at phone and desktop sizes.

## 11. Definition of done, and what follows

The MVP is done when all of these are shown working on the live site:
1. Someone signs in on a phone, adds accounts, and gives every dollar a job.
2. A CSV imports, and importing it again adds nothing.
3. A full check-in finishes; the following week's checks the promise correctly.
4. Claude and ChatGPT both connect and report the same free amount as the app; a read-only one is refused when it tries to write.
5. Export and account deletion work.
6. All tests pass, and access rules are verified on the live database.

**Opening to the public:** sign-up starts limited to an allowlist and opens when Nicky says so, after Nicky has reviewed the privacy policy and terms. **[Call]**

**Next, in order:** bank connections through Plaid (free trial covers 10 connections in total; public use needs their paid plan and approval), iPhone app using SlipTrack's Capacitor setup, household sharing, built-in chat.

## 12. Approaches considered

**Where the coaching comes from**
- *App rules plus the user's own AI* **(chosen by Nicky)**: exact, repeatable, no AI bill. People without an AI get no chat.
- *Built-in AI coach*: chat for everyone from day one, but a cost for every conversation and users' financial data sent to an AI company under Nicky's name.
- *Both*: most complete, slowest to launch, same costs.

**How it's built [Call]**
- *One React web app* (chosen): one codebase for phone and desktop, and SlipTrack's iPhone wrapper fits later.
- *Native iPhone app first*: better feel, but no desktop and slower to reach people.
- *Extending SlipTrack's codebase*: quick start, but ties private financial data to a betting app and its older build tools.

## 13. Needs Nicky

- **Database location (proposed).** Nicky asked to avoid paying for another project by using an existing one. Proposal: a separate project in a new *Free* Supabase organization, which costs $0. Nicky creates the organization.
  - Why not share a SlipTrack project: both apps would share one user list and one sign-in system. An AI connected to this app would hold a token SlipTrack's own access rules accept; SlipTrack's server key could read everyone's finances; and deleting a SlipTrack account deletes the shared login.
  - Free limits: 500 MB database, 50,000 monthly users, no automatic backups, paused after a week without activity. Before opening to the public, move to a paid plan or add our own backups.
- A Google sign-in client, created in Nicky's own Google account (steps will be provided).
- The app's public name. "Garage" is the working name, kept in one setting. **[Call]**

## 14. Left to the builder

Libraries beyond those named, component structure, exact visual styling, SQL shape, chart type, CSV parsing library, wording within the tone described.
