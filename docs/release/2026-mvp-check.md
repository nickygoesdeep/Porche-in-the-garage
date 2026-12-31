# MVP check on the live site

What section 11 of `docs/superpowers/specs/2026-12-26-money-coach-mvp-design.md` asks for, and what has been seen working on
the live site. Passing automated tests don't count here. No new features until every line is done or set aside by Nicky.

| | Done means | Live result |
| --- | --- | --- |
| 1 | Sign in on a phone, add accounts, give every dollar a job | Setup finished 2026-12-30, meant to be done on a phone. Open: the owner confirming the phone, and that no money was left without a job |
| 2 | A CSV imports, and importing it again adds nothing | **Done** 2026-12-30 with an invented file, on a computer. A file from a real bank is still open |
| 3 | A full check-in finishes, and the next one judges its promise | Open. Needs two check-ins a week apart |
| 4 | Claude and ChatGPT report the same free amount as the app, and one that may only look can't write | Claude: **done**. ChatGPT: open, no way to connect it was found on the plan in use |
| 5 | Export and account deletion | Deletion: **done** 2026-12-30, with data in the account. Export: the full file arrived on a phone. Open: the spreadsheet file, once there are transactions |
| 6 | Tests pass, and access rules hold on the live database | Tests pass. Reading: **done** 2026-12-30. Open: a second real person |

## 2026-12-30

**Import.** Five good rows and one with no readable amount. The preview kept both of two identical coffees, treated the row from
before the account started as history, and listed the bad row by its line. The balance after importing was the one it had
promised. The same file again: 0 new, 5 already there, nothing to import. Undoing the import put every figure back.

**Same figures.** After the import, the overview Claude's connection reads and Home showed the same free amount and net worth.

**Another person's view.** In a read-only transaction on the live database, as a signed-in person who doesn't exist, all 16
tables showed no rows. The same query as the owner showed theirs. This covers reading, not writing, which the automated tests
and the AI safety test cover.

**Supabase's security advisor.** Two kinds of warning, neither needing a change: `suggest`, `withdraw_suggestion` and
`decline_suggestion` run with their owner's rights on purpose and check who is asking first; and the leaked-password check is
off, but nobody signs in with a password.

**Deleting an account that holds data.** The owner deleted theirs. It held an account, a check-in, four AI connections, eight
suggestions and 22 rows of AI history. Afterwards no login, no identity and no row of theirs was left in any table counted, and
the sign-in service's own log was empty. The service answered 200 to the deletion and 404 to the lookup after it. The AI app's
registration with Supabase stays, as it belongs to no person.

**Export.** "Download everything" gave the owner a JSON file on their phone, before the deletion. They saw it arrive; its contents
weren't compared with the account.

**A fresh start.** The owner signed in again after the deletion and finished setup within eight minutes, with several kinds of
account, and jobs that all hold money. Checked by counts only; no names or amounts were read. No request failed during it.
