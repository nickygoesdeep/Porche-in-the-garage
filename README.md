# Money coach

A budgeting app that shows what your money is for, with a weekly check-in, that your own AI assistant can connect to. It can look, and suggest changes, and nothing changes until you approve it. Early build: only people on a short list can sign up.

## Run it

Needs Node 22.

```sh
npm install
cp .env.example .env.local   # fill in your own values
npm run dev                  # web app only; api/ runs on Vercel
npm run typecheck && npm test && npm run build
```

`npm run dev` works without any settings, but then has no sign-in. A build needs both `VITE_` settings, and refuses any key but a publishable one.

## Layout

- `web/` React app
- `api/` Vercel functions, including the MCP server at `/api/mcp`
- `core/` money rules shared by both
- `docs/` design, plan and decisions

To run it for real, follow `docs/setup.md`. Do its steps in order: that is what keeps strangers from signing up in between.

No real financial data or secrets belong in this repository.
