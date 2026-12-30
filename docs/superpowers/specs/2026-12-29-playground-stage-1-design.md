# Playground, stage 1: design

Status: approved by Nicky 2026-12-29, after a check by three reviewers. Not built yet.

Builds on `2026-12-26-money-coach-mvp-design.md` (the "first design"). Where the two differ, this one wins.

Labels: **[Nicky]** = decided by Nicky. **[Call]** = the author's decision, open to correction.

## 1. Intent and why

People already use an AI for their money: they link accounts, upload statements, and ask where most of it went over the year, where to cut back, how to rework budgets to clear debt with every penny given a job, and when a card closes so they pay less interest. The answers stay in a chat, and a spreadsheet doesn't show the whole picture.

- **[Nicky]** The app is "the CFO of your household", similar to Monarch, and a playground where a person's own AI can work with data that is already there.
- **[Nicky]** An AI proposes, the app checks the math, the person approves.
- **[Nicky]** The app stands on its own for people who never connect an AI. AI makes it better.
- **[Nicky]** An AI collects information, such as from statements, with the person's permission, and gives a comprehensive report.

The order of the whole playground: **1** this document; **2** warnings, and which card to use or pause; **3** investments and possible write-offs; **4** optional bank links. Stages 2 to 4 each get their own design.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Someone with a year of statements sees where the money went, by category, merchant and month, with what is missing said plainly.
2. They get a debt plan with a finish date and the interest it costs, and it feeds the jobs and the check-in.
3. Everything in goals 1 and 2 works with no AI connected, from files the bank lets you download or rows you paste.
4. A connected AI can do the slow parts: read statements, sort merchants, draft a plan, write a report.
5. Nothing an AI sends changes the person's money records until the person approves it in the app, and one step undoes it.

**Non-goals for stage 1**: bank links, warnings and card-timing advice (stage 2; the facts they need are collected now), holdings, tax write-offs, reading PDF files ourselves, storing any document, built-in chat, several interest rates on one card, custom categories, email or push.

**Anti-goals**: this is a failure if
- an AI can change money records without the person's approval;
- the app says a statement is right when it only adds up;
- someone without an AI meets a dead end or a feature that nags them to connect one;
- a year looks complete when months are missing;
- sorting purchases becomes a second bookkeeping job on top of jobs.

## 3. With and without an AI

| To do this | On your own | With your AI |
|---|---|---|
| Bring in history | Import CSV files (exists today), or paste rows copied from a statement | It reads statements in its own chat and sends the rows |
| Add a statement's facts | A short form | It fills them in |
| Check nothing is missing | The app compares rows with the statement | The same check |
| Sort spending | Sort by merchant, biggest first, one tap each | It proposes a category for every merchant |
| See the year | The app draws it | It can explain it |
| Find cuts | The app lists fixed facts: repeating charges, what grew, interest and fees | It proposes changes to targets, with reasons |
| Plan the debt | The app works it out | It compares options with the app's calculator and proposes one |
| Report | The app builds one from its own figures | It adds its own words |

An AI is mentioned in one place on each of these screens at most, as a quiet link, and never when one is connected already.

## 4. Suggestions from an AI

### What changes
Access levels become **Look** (default) and **Look and suggest**. "Read and edit" goes away: an existing edit grant becomes suggest. **The database refuses every write by an AI except to suggestions and reports.** The rule lives there and not only in the tools, because Claude's "Always allow" can switch off its own confirmation.

The present write tools (`add_transactions`, `categorize_transactions`, `assign_money`, `create_job`, `update_job`, `set_promise`) keep their names and inputs, and now leave a suggestion. Their answers say that it is waiting for the person and has not happened. Older direct changes stay in the AI log and can still be undone.

### A suggestion
Belongs to one person and one connected app. It has a kind, a one-line reason in the AI's words, its content, and a state: `draft` (still being sent), `waiting`, `approved`, `declined`, `withdrawn`, `undone`.

**An AI can change only a draft.** Once waiting, the content is frozen: the AI can withdraw it and send a new one, nothing else. Approving also sends a fingerprint of what was on the screen, and is refused if it differs. So a suggestion can't change while someone is reading it. Withdrawn and declined ones are kept, without their content, so a late repeat of the same call can't bring one back.

| Kind | Holds |
|---|---|
| `account` | Name, kind, last four digits, rate |
| `statement` | One statement's facts and rows (section 5) |
| `purchases` | Purchases or money received, as `add_transactions` takes today |
| `sorting` | Categories for merchants, or jobs for purchases |
| `plan` | Any of: new jobs, job targets, money moved between jobs, a debt plan |
| `promise` | One promise |

Suggestions made for one piece of work share a group, so they can be reviewed, approved and undone together.

### Approving
- The app shows before and after for every change. The person can change or leave out any part, then approve or decline.
- At approval the app works out the final changes with `core/` from freshly loaded figures, by the same rules as a change made by hand, and sends them with the figures it saw. The database checks that those still hold, then writes everything or nothing. If something changed, the app says what.
- For anything that changes a balance or the free money, the screen shows both before and after.
- Each suggestion is saved completely or not at all. "Approve all" goes through a group one at a time and says which were saved. **[Call]**
- An account must be approved before anything that needs it. The app does this in the right order.
- Purchases that count toward today's balances arrive not confirmed, so the check-in still asks about them.
- Assigning money keeps the rule that only money the person has can be assigned.

### Undo
Approving stores what each touched record was before and after. Undo removes what was added and puts back what was changed. Anything the person has changed since is listed first, and they choose to keep their version or put the old one back. If an added purchase has since been linked as half of a move, the other half is unlinked and kept.

Undoing is never refused because of what it leaves. If it would leave the jobs with more than there is, and by more than now, the app says by how much and asks first. Nothing is undone without a yes to that amount.

A group is undone one suggestion at a time, newest first, from one button. If it stops, the app says how far it got. An undone suggestion can't be approved again; the AI can send a new one.

Older direct AI changes must still be undoable after new columns are added, which today's exact comparison of rows would break. That is tested with an entry in the old shape.

### Where it shows
A card on Home when something is waiting ("Claude left 12 suggestions"), and a Suggestions page reached from there and from Settings. Statement example, with invented figures:

```
From Claude · today · "Your 2026 statements for Card A"
  11 balance to the cent
   1 is off by $14.20            [ Look at it ]
  412 purchases · 3 may be here already
  March is missing
  [ Review ]   [ Approve the 11 ]   [ Decline ]
```

### Limits **[Call]**
At most 100 rows a call, 1,000 rows a statement, 200 open suggestions a person. The 1,000 is confirmed by timing it (section 12) and lowered if needed. Draft rows get a higher call allowance than today's 60 a minute, because 32 statements need well over 100 calls. A call that would pass a limit is refused with the reason. Drafts and waiting suggestions stay until the person or the app that made them removes them. All limits are enforced in the database, because an AI's token can reach it without our tools. An AI sees only the suggestions it made itself, and can withdraw one that is not decided. Disconnecting an AI declines nothing: its waiting suggestions stay for the person to decide.

## 5. Statements

### Facts kept
For each statement: account, first day, closing day, opening balance, closing balance, and where printed: payment due day, minimum payment, interest charged, fees charged, purchase rate. Anything not printed stays empty and is shown as "not known". Each says who entered it.

Accounts gain the last four digits. The file itself, full account numbers and addresses are never stored. In every piece of free text an AI sends (purchase words, names, reasons, reports), anything that looks like an account, card or Social Security number is cut to its last four digits before it is saved, including when it is written with spaces, dots or dashes. Dates and amounts are left alone. The database does this, not only the tool. We say "we remove what looks like an account number", not that none can get through.

### The check
```
opening balance + money in - money out = closing balance
```
in whole cents, on our server. The result is one of:
- **Balances**: it adds up. The app never says "correct" or "verified", because two mistakes can cancel out.
- **Off by $X**: the exact gap. The app never adds a row to close it, and a tool never offers to.
- **Can't check**: a balance is missing.

The result is always worked out when shown. An AI can't send one.

**The opening balance** and first day come from the previous statement when there is one, and are asked for otherwise.

**Rows near the edges.** Bank files often give the day of a purchase, and statements go by the day it posted. When rows that came from a file make a statement off, the app looks within four days of either end for rows that would close the gap exactly, and offers "these belong to the next statement". That changes which statement a row belongs to, never its date, and never without asking.

It also says when the opening balance isn't the previous statement's closing balance, when there is a gap between statements, and when two cover the same days.

A statement that is off can't be part of "Approve all". The person can fix a row, decline it so the AI can send a corrected one, or add it anyway, in which case it stays marked "off by $X". **[Call]**

### Rows already in the app
A row may match one already in that account when the amount is the same and the dates are within four days, one to one, closest first. A bank words the same purchase differently in a file and on a statement, so different wording doesn't rule a match out:
- same words: listed as "here already" and not added;
- different words: both are shown side by side and the person decides. Until then the statement isn't part of "Approve all".

A row that already belongs to one statement never matches a row on another statement for different days: a bank prints a purchase once, so a $6 coffee on January 30 and another on February 2 are both kept. Two rows that look the same within one statement are both kept too.

**The same matching protects the other direction.** A CSV imported after statements were approved is checked against those rows, in the existing import preview. Two CSV files are still compared by the bank's exact words, as today.

A statement approved twice adds nothing: the same account and closing day is recognised, and the person chooses whether to replace the facts.

### How it meets the starting balance
The first design's rule stands: rows on or before an account's start date are history and change no balance or job.
- **An account an AI proposes** starts on the day it is approved, with the balance the person types in from their bank that day, exactly as setup works now. The statement's closing balance is shown beside it with its date, never filled in as the answer, because it may be weeks old. So every statement up to that day is history, in whatever order they arrive, and nothing is counted twice. For a card, approving also asks how much is being paid now and how much over time. An AI can't answer either question.
- **An account that exists:** rows from before it started are history. Later rows count, and change today's balance.
- **If the balance was corrected since.** When someone has matched a balance to the bank, a late row may be the very thing that correction covered. The app then asks: "Keep today's balance?" (suggested), which reduces the correction by the same amount in the same step, or "Add them on top". Such a statement isn't part of "Approve all".

**Loans** take a statement's facts only, not rows. Approving saves the closing balance as the loan's balance for that day, with the rate, minimum and due day. If a newer balance is already there, it stays. Investments and property wait for stage 3.

### How an AI sends one
Claude can't pass a file to a server added by its address, and 32 statements don't fit in one Claude chat (20 files). So the AI reads the file itself and sends rows, and the work in progress lives in our app:

| Tool | Does |
|---|---|
| `start_statement` | Opens a draft with the facts. Balances as printed; the app works out the sign for cards |
| `add_statement_rows` | Adds numbered rows, each with a date, words, a positive amount and `in` or `out`. Sending a number again replaces that row |
| `check_statement` | Gives the result above, the gap, possible matches, and what is missing |
| `send_suggestion` | Moves a draft, or a group, to waiting |
| `list_suggestions` | What is done, waiting and missing, by account and month, so a new chat can carry on |
| `withdraw_suggestion` | Removes one of its own that isn't approved |

Every write takes a key, so a repeated call never doubles anything (ChatGPT is reported to send slow calls again). Every call answers within a few seconds, and says how many rows it holds. No tool tells an AI to search its chats, memory or files, or to use another connector.

### Without an AI
A card or account page has "Add a statement": the same facts in a form, with only the closing day and balance required. If the rows were imported, the app runs the same check on them. For a bank that only gives PDFs, "Paste rows" takes text copied from a statement into the existing import preview. It reads what it can, lists every line it couldn't, and guesses nothing. **[Call]** Statements are listed by month, with the gaps shown.

## 6. Sorting: what the money went on

Jobs can't answer "where did my money go?", because history has no jobs. So money also gets a **category**. A job is a plan for money you have. A category is what a purchase was.

To keep this from becoming a second chore, a category is worked out, in this order:
1. set on the purchase itself;
2. from its job, if the job has a category (chosen once, on the job);
3. from its merchant (chosen once, for every purchase there, past and future);
4. otherwise "Not sorted".

A split purchase follows its parts for step 2. A merchant is recognised by the bank's own name for it when a row has one, as merchant rules do today, so renaming one doesn't lose its category. Statement rows keep the bank's name too.

**The list [Call]**, fixed in stage 1: Housing, Utilities and phone, Groceries, Eating out, Transport, Health, Insurance, Shopping, Subscriptions, Entertainment, Travel, Family and kids, Pets, Education, Personal care, Home upkeep, Gifts and giving, Taxes, Business, Interest and fees, Other. Plus **Income**, and **Not spending** for money moving in or out that is neither, such as a payment to a card that isn't in the app.

**Sorting page:** merchants not sorted yet, largest total first, with a running "you've sorted 82% of the money". A category is one tap. Leaving some unsorted is fine. Plain wording such as "interest charge" or "late fee" is preselected as Interest and fees, for the person to accept.

**Money in is never assumed to be a refund.** It lowers spending only when it is given a spending category, or comes from a merchant that also has purchases. Money into a card with no other match is listed as "probably a payment". Until sorted, money in is left out of spending and shown on its own line.

**Moves between accounts.** A payment from checking to a card shows on both statements. Pairs like that are found as today. Those where both sides are history change no balance or job, so they are offered together, "Link these 14 moves", and don't add to the check-in. Pairs that count today are still confirmed one at a time.

## 7. Your year

A page under Activity. It covers the last 12 full months, or any calendar year with data.

```
Your year · Jan to Dec 2026                    (invented figures)
  $41,280 spent · 82% sorted
  Not complete: Card A has nothing for March.
  Paid to cards that aren't here: $6,000

  [ Housing 14,400 ][ Groceries 7,150 ][ Eating out 4,900 ]
  [ Transport 3,600 ][ Interest and fees 1,120 ][ 9 others ]

  Month by month      ▁▃▃▅▃▃▄▅▃▄▆█
  What grew           Eating out: $310 a month, up to $470
  Repeating charges   11, about $214 a month
  Interest and fees   $1,120
```

- Blocks sized by amount, as in the Blocks look, each opening its merchants, then its purchases.
- Spending is purchases less refunds (as section 6 decides them), in everyday accounts and cards. Income, "Not spending", balance corrections, and moves among checking, savings, cash and cards are left out.
- **Payments to a loan in the app count as spending [Call]**, with a category, so a mortgage shows under Housing whether or not the loan is an account here. Money moved to investments is shown separately as "saved or invested".
- **What grew** compares the last three full months with the three before, by category, and only when every account is covered for all six. It shows a category when it rose by at least 20% and $25 a month. **[Call]**
- **Repeating charges** uses the rules that find bills today, with a yearly total.
- **Interest and fees** counts the rows sorted that way, and every total on the page comes from rows only. If a statement printed more than its rows show, the difference is noted beside the total ("$62 printed but not found") with the likely rows to sort. It is never added in.
- **What's covered** is tracked by day, not by month. A statement covers its days when its rows are here and it balances. A file covers the days the person confirms at import. Anything else is "not complete", such as "Card A: nothing after Dec 10", or a statement with facts but no rows.
- An account's cover starts at its first row or statement. Cash accounts and closed accounts aren't asked about. "Nothing happened then" is one tap.
- Payments to cards that aren't in the app are totalled on their own line, because what they bought isn't in the year.
- These are facts. The app never tells someone what to give up. From a category, "Set a target" opens the matching job, or a new one.

## 8. The debt plan

**What it needs** for each card or loan: what is owed on old balances, the rate, the minimum payment and the due day. They come from statements or are typed in. Any that are missing are asked for. The app never guesses a rate.

**What the person chooses:** how much a month in total, and which debt gets the extra: **highest rate first** (default, least interest) or **smallest balance first** (quicker first win). The app shows both side by side, with the finish month and total interest, next to paying only the minimums.

**How it works it out**, month by month: add interest (balance x rate / 12, rounded to the cent), pay each minimum, give what's left to the first debt in order, and when one is paid off its money moves to the next. It assumes the minimum stays as it is today, no new borrowing and no rate change, and says so. If the monthly amount doesn't cover the minimums, or a balance would never fall, it says that in place of a date. Whole cents only, never floating point. Interest is always labelled an estimate.

**Interest and the money rules.** The monthly amount is the whole payment toward old debt, interest included, but not this month's new purchases. In the first design interest on a card is a new charge, and a payment covers new charges before old debt. That rule stays, so the plan shows two parts:

```
$5,000 at 24%, paying $200 a month            (invented figures)
  $100  interest           held in a bill job, "Interest on Card A"
  $100  off the old debt   held in the card's debt job
  Next month: $4,900
```

Saving the plan offers to make the interest job. The promise is for the $100 that comes off the debt, and the check-in shows the full amount to pay the bank, new purchases included, as it does today. A loan has no such split: its payment is one amount.

**What the plan does once saved.** One plan at a time. It works by **payment**, from one due date to the next, not by calendar month, so the end of a month never asks for the same money twice:
- for each payment, the need is the plan's amount, less what its jobs already hold and what was already paid toward it;
- the part up to the minimum joins bills that are short once it is due within 14 days (step 2 of the suggestions in the first design);
- the rest sits with goals and debts that have a date (step 5).

A debt in the plan uses this in place of its own target. The plan is worked out again from today's balances whenever it is shown, treating money already held for a debt as on its way, and says if the finish month has moved. Nothing is assigned until the person says so, as today.

**For an AI:** `work_out_debt_plan` is a read-only calculator with the same options. It proposes a plan with a `plan` suggestion.

## 9. Reports

**The app's report** needs no AI: the year, what grew, repeating charges, interest and fees, debts and the plan, net worth, and what's missing. It can be saved, printed, or saved as a PDF from the browser. A saved report keeps the figures as they were that day.

**An AI's report** is saved with `save_report`: a title and up to 20 sections, each a heading, plain text, and optionally one of the app's own figures, named by the AI and filled in by the app. So every chart and table is ours. It changes no money, so it needs no approval; it appears as "From Claude", and the person can delete it.

- The AI's words are shown as its own: "Written by Claude. Amounts in its text aren't checked by the app."
- Plain text only. No links, pictures or HTML, so a report can't lead anyone to another site.
- At most 20,000 characters, and 50 saved reports a person. **[Call]**

**New read tools:** `get_spending` (by category, merchant or month, with what's missing), `list_statements`, `get_debts`, `work_out_debt_plan`. Existing read tools stay. Every answer that totals something says which months or accounts it lacks.

## 10. Advice and the law

- The app states facts and does math. An AI's suggestions are shown as that AI's, never as ours.
- No text of ours, and no tool description, suggests buying, selling or holding an investment.
- Nothing here moves real money.
- The privacy policy and consent page say what an AI can send, what is kept, and that deleting it here doesn't delete the AI company's copy.
- **Before the public opening, a lawyer looks at** privacy duties for statement data (FTC Safeguards Rule, state law) and the line on advice. Not needed for Nicky's own use.
- **Before asking for a listing with Anthropic**, ask how its rule against taking data from people's uploaded files applies when the person asked for it.

## 11. How it is built

- Money rules go in `core/`: the statement check, matching, categories, the year, the debt plan. The app and the AI's tools use the same code.
- New tables, each with row-level security and tested: suggestions, suggestion rows, statements, merchant categories, debt plan, reports. Accounts gain last four digits, minimum payment and due day; jobs and transactions gain a category; transactions gain a link to their statement and suggestion.
- An AI's token can change only its own drafts, withdraw its own waiting suggestions, and add reports. Approving, declining and undoing are for the person only, in single database functions.
- An AI writes only through functions that trim, count and check, with no direct insert on the new tables. Suggestions and reports join the list of records whose keys are remembered.
- Approved statement rows carry their own source and a link to the statement, not an import batch, so later imports see them.
- New tables are in the export and are removed with the account.
- The live safety test is updated: every direct write by an AI is refused at both access levels, it can't approve its own suggestion, and it can't change one that is waiting, even in the moment before approval.
- Amounts, descriptions and tokens are never logged.

**Built in this order**, each usable when it ships: **(a)** suggestions replace direct edits; **(b)** statements and categories; **(c)** your year; **(d)** the debt plan; **(e)** reports. Database changes go live only on Nicky's go.

## 12. Testing, and what done means

- `core/` test-first, with invented statements: one that balances, one with a missing row, a swapped sign, two identical purchases, two errors that cancel, a missing month, overlapping months. Random histories check that approve then undo leaves everything as it was. A CSV before and after the same statement adds nothing twice.
- The cases the design review found are tests: card statements alone don't turn spending into zero; a paycheck isn't a refund; the $6 coffees; a purchase that posts in the next statement; a late row after a balance correction; a minimum due January 3 set aside on December 22; the $200 payment in section 8, through jobs, free money and promise.
- The debt plan is checked against answers worked out separately, including one that never pays off.
- With 10,000 purchases, loading, drawing, and approving and undoing a 1,000-row statement each stay inside the database's 8-second limit.
- A purchase whose words contain instructions to an AI changes nothing without approval.

**Done when, on the live site:**
1. With no AI: import a year of CSV files, sort most of it, see the year, make a debt plan, save a report.
2. With Claude: it reads at least 12 invented PDF statements over two chats, one with a deliberate error. The error is shown, the rest are approved, and one button undoes them.
3. Claude proposes categories and a debt plan; the person changes one part and approves.
4. Claude saves a report whose figures match the app.
5. The safety test passes again.

We write down how many rows Claude misread. ChatGPT is tested when there is a way to connect it.

## 13. Approaches considered

**Where statements are read**
- *The person's AI proposes, the app checks, the person approves* **(chosen by Nicky)**: no new paid service, no documents stored, closest to the playground. Needs an AI that can connect, so section 3 gives everyone else another way.
- *The app reads uploaded files*: works for everyone, but we'd pay for each page and hold bank documents. Could be added later behind the same check.
- *Bank links first*: least work for the person, but ongoing cost, an approval process, Plaid's written permission to share data with an AI, and no statement-only facts.

**How an AI's changes are held [Call]**
- *Every AI change is a suggestion* (chosen): one rule, enforced in the database, easy to explain.
- *Keep direct edits as a third access level*: faster for a trusted AI, but two sets of rules, and a mistake lands in the records.

**How spending is sorted [Call]**
- *Categories worked out from purchase, job, then merchant* (chosen): covers history and needs few taps.
- *Give history jobs*: one idea in place of two, but old purchases would change what jobs have available.

## 14. Left to the builder

Table and column names, SQL shape, tool input details beyond the above, component structure, chart drawing, exact wording within the tone of the first design, and layout within `docs/design/look.md`.
