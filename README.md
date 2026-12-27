# Money coach

A budgeting app where every dollar gets a job, with a weekly check-in, that your own AI assistant can connect to. Early build: today it has a sign-in consent page and a test MCP server.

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

To run it for real, follow `docs/setup.md`. Until its step 2 is done, anyone can sign up.

No real financial data or secrets belong in this repository.
