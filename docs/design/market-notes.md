# The market, December 2026

Read on 2026-12-30 from public pages, each important claim then checked by a second reader. Monarch's help pages wouldn't open, so
those points rest on other sources. Nothing here was tried in the products themselves. Goes with [`monarch-notes.md`](monarch-notes.md).

## Monarch

**What it has:** three bank-link providers a person can switch between, rules, flexible or category budgets, recurring bills, goals
with debt payoff, investments, net worth, receipts, households at no extra cost, forecasting on the dearer plan, its own AI
("Goldi", December 2026) and a connector for outside AIs (October 2026). $99.99 or $199.99 a year.

**Why people seem to stay (opinion; no retention figures are public):** years of set-up, rules and history; one shared household
record; working bank links; a clean interface without ads. Mint closing brought many of them.

**Where it is weak:**
- Wrong, duplicate or missing rows and broken bank links lead the complaints seen. The sample is small.
- It reportedly imports CSV only, not PDF, and can't undo an import.
- Its outside-AI connector works on what is already in Monarch. No way was found for an AI to bring in accounts or statements.
- Changes by an outside AI reportedly can't be undone, and permission is given once, not for each change.
- Partners see everything; nothing can be private.

## Not special any more

Connecting an outside AI (Monarch, YNAB, Copilot, Era, PocketSmith, Tiller). Reading PDF statements (Era, Lunch Money). Approving
an AI's changes in the app (FYN, for four kinds of change). Finances is built into ChatGPT and Claude, through Plaid.

## What nobody was found doing together

1. Any AI brings in what it knows, and every change waits in the app for the person.
2. A statement is checked against its own opening and closing balances, and a gap is shown.
3. Card payoff that uses closing day, due day and interest rate together.
4. A weekly promise that is checked the week after.

Not finding it isn't proof that it doesn't exist.

## Bringing data from an AI

- ChatGPT's Finances and Claude's Personal Finance have no documented way to pass bank data to another app, and no rule found for or
  against it. Trying it is the only way to know. The AI would be retyping rows, so mistakes are possible.
- An AI can read a statement PDF in its chat and send rows to us. Claude can't send the file itself to an app added by address.
- OpenAI's price page lists developer mode for ChatGPT Plus, and staff say the separate switch is gone: **Plugins, +, Add custom MCP
  server**, on the web. A help page still names only business plans.

## Plaid

- **Sandbox:** free, invented data. It proves our side works, not that a real bank does.
- **Trial:** up to 10 real bank logins, free, for teams made since 2026-04-15. A removed login still uses its place.
- **After that:** billed monthly for each login. Prices show only in Plaid's dashboard.
- Statement PDFs cover bank accounts, not cards. Card data has the last closing date, not the next.
- Its policy bars passing data on without written permission. Ask whether a person's own AI counts before building on it.

## Main sources

monarch.com/blog/monarch-mcp, /blog/meet-goldi, /blog/shared-views, /pricing; getfinny.app/blog/monarch-money-mcp (a rival);
era.app/articles/bank-statement-pdf-to-excel; fyn.fyi/docs/mcp; support.ynab.com (MCP);
chatgpt.com/pricing; help.openai.com/en/articles/20001222; developers.openai.com/api/docs/guides/developer-mode;
support.claude.com/en/articles/18185620 and 18534325; plaid.com/docs/account/billing, /docs/sandbox, /docs/statements,
/docs/api/products/liabilities, /developer-policy.
