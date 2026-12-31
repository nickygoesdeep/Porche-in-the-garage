# Clean Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every screen of the app gets the clean, calm look Nicky approved, and everything a person can do today still works.

**Architecture:** The one stylesheet is split by area first, with nothing looking different. Then the shared parts change (font, colours, buttons, bar, map, rows), then the screens one group at a time, so the app works and every test passes after each task. No figure is worked out differently: `core/`, `data/`, `api/` and the database are not touched.

**Tech Stack:** TypeScript (strict), React 19, Vite, plain css, Vitest, Playwright. One new package, `@fontsource-variable/hanken-grotesk`, in place of `@fontsource-variable/bricolage-grotesque`.

**Spec:** `docs/superpowers/specs/2026-12-29-clean-look-design.md`. It wins over this plan and over the pictures. Pictures and exact spacing: `docs/design/clean-look/`.

## Global Constraints

- Everything in `CLAUDE.md`, in particular: integer cents; every caught error recorded or shown; the repo is public, so sample data is invented; 44pt touch targets; status never by colour alone; reduced motion respected; light and dark.
- Words change only where section 10 of the design says so.
- Text contrast is at least 4.5:1, and 3:1 for buttons, fields, icons, step bars and promise parts. The coloured bars on job rows are exempt, because the words beside them say the same.
- Colours are six-digit hex in `tokens.css` and nowhere else. Text is sized in rem. Weights are 400, 500 and 600.
- One filled button on a screen at a time. Red is only for something wrong.
- Nothing may be cut off, overlap or scroll sideways at 320, 390, 900 or 1280 wide, with ordinary text and with text at twice the size.
- Nothing from `docs/design/clean-look/` is imported by the app.
- Never loosen or delete a check to make it pass. A check changes only where a task says so.
- Line numbers are those of commit `658254c`. Earlier tasks move them, so find the quoted text, and css by its selector.
- `<Notices />` stays straight after the title row on every screen a task rebuilds.
- Before a task is done: `npm run typecheck && npm test && npm run build`, and the browser tests it names. The build needs `VITE_SUPABASE_URL=https://invented.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_invented` in front of it.
- Work stays on `redesign/clean-look`. Pushing, the pull request, merging and going live each need Nicky's go. The pull request opens only after the one for `test/ai-connection` is merged.

## Review Focus

1. Someone who already uses the app opens it offline after the update. The new font must be there, and a half-finished update must leave the last whole copy working. (Task 2)
2. Someone reads with text at twice the size on the narrowest phone. No word, amount or button may be cut or lost, setup included. (Task 12a, and each screen's own task)
3. One account or job is huge and the rest are small. The small ones must still be named, and a seven-figure amount must stay in one piece. (Tasks 5 and 9a)
4. Someone turns their tablet or widens the window half way through a form. What they typed must still be there. (Task 6b)
5. A notice such as "You're offline" appears while someone reads a screen. It must be in sight, read out, and never cover the figure or the button they are using. (Tasks 4b and 7a)

## Files

```
web/src/theme.css                 only @import lines, in this order:
web/src/styles/fonts.css          @font-face rules
               tokens.css         every colour, light and dark
               base.css           resets, page, titles, notices, .unseen, .columns
               controls.css       buttons, links, forms
               lists.css          panels, rows, facts, words, meters
               map.css            the money map and its key
               shell.css          top bar, tabs, check-in and setup top
               money.css          Home, Jobs, a job, Give, Accounts
               activity.css       Activity, a purchase, Things to check, import, rules
               steps.css          setup and check-in
               ai.css             AI suggestions, what AIs changed
               settings.css       Settings, consent, front page, legal, deleting
web/src/ui/JobLine.tsx            replaces ui/JobTile.tsx
web/src/ui/Meter.tsx, Figure.tsx, KindDot.tsx, Balance.tsx, Paid.tsx, FigureTable.tsx, Notices.tsx
web/src/lib/amounts.ts            exact, paid (amounts in lists)
web/src/lib/homeJobs.ts           replaces lib/homeTiles.ts
web/src/lib/useIsWide.ts, notices.ts, mapKey.ts
```

## Shared names

Every task uses exactly these. The task named makes them.

- **`exact(cents: Cents): string`** in `lib/amounts.ts` (Task 3c): always two decimals, real minus U+2212 before the dollar sign: `exact(165000)` is `$1,650.00`, `exact(-1690)` is `−$16.90`, `exact(0)` is `$0.00`. For amounts in lists and large figures. `formatCents` stays for sentences, map blocks and names read aloud. It is not changed.
- **`paid(cents: Cents): string`** in `lib/amounts.ts` (Task 3c): a purchase's own amount: `paid(-8412)` is `$84.12`, `paid(215000)` is `+$2,150.00`.
- **Tones** in `lib/jobWords.ts` (Task 6a): `Words['tone']` is `'warning' | 'soon' | 'note' | 'good' | 'plain'`. Icons: warning `warning` (triangle), soon `clock`, note `note` (circled exclamation mark), good `check`, plain none. Only `warning` is red.
- **`IconName`** gains `search`, `down`, `up`, `plus`, `minus`, `note` (Task 3b). `warning` becomes a triangle; its old drawing becomes `note`.
- **`<Meter level={number | null} kind={Job['kind']} />`** (Task 6a): `<span class="meter bill" aria-hidden="true"><i style="width: N%"></i></span>`; nothing when `level` is null.
- **`<KindDot kind={Job['kind']} />`** (Task 5): `<i class="dot bill" aria-hidden="true">`.
- **`<Figure amount={string}>words</Figure>`** (Task 6a): `<p class="figure"><strong class="amount">$60.00</strong> <span>in this job</span></p>`, with a real space between. Takes `heading?: boolean`: then it is the page's `<Title>`, so that Home's h1 reads "$3,821.88 has no job yet". In a heading the amount is `formatCents`, so `heading()` in the browser tests still matches.
- **`<JobLine job={Job} />`** (Task 6a): one `<li class="job-line">` holding the link to the job (name, `exact` amount, `Meter`, `Words`) and, when overspent, a second link `Cover it` with `aria-label="Cover <name>"`.
- **`homeJobs(l: Ledger, today: string): { attention: Job[]; nextBills: Job[]; wide: Job[]; isPart: boolean }`** (Task 7a).
- **`useIsWide(): boolean`** (Task 4a): `matchMedia('(min-width: 56.25em)')` through `useSyncExternalStore`. Used only where the order on a desktop differs from a phone, or where code needs a size, so nothing is in the page twice and the reading order is always the seen order. A form must keep its place in the tree when it changes, so nothing typed is lost.
- **`.columns`** (Task 4a): from 56.25em two columns, `minmax(0, 1fr) 22.5rem` (18.75rem below 68.75em), 16px apart, holding `.column` children; one column below. `.narrow`: at most 45rem.
- **Buttons**: `.button` filled, `.button.outline` quiet, `.button.text` words only. Class names do not change.
- **`.card`** stays the class of a panel, **`.inset`** (Task 3b) is the grey box for a form or question inside one (`<Panel title inset>`, Task 3b), **`.rows`** a list with lines between.
- **`tests/e2e/faults.ts`** keeps its name and exports. The task that makes a part adds its class to the lists there. Task 3c makes its amount check know `−` and `+`, and has `layout.spec.ts` import `faults` in place of its own copy.
- **`<Balance>`** (Task 6a), **`<Paid>`** (Task 7a), **`<FigureTable>`** (Task 8c), **`<Notices />`** (Task 4b): signatures are in the task that makes them.
- During Tasks 1 to 11 four short-lived files hold rules that sit between others today: `words.css`, `networth.css`, `landing.css` and `wide.css`. Each task takes its own rules out; none is left after Task 11.

---

### Task 1: Split the css

Nothing looks different. The built site is the same, byte for byte.

**Files:**
- Create: `web/src/styles/` with the 16 files in the table below, `tests/web/css.ts`
- Modify: `web/src/theme.css` (all 1,673 lines become imports)
- Test: `tests/web/contrast.test.ts:4`, `tests/web/css.test.ts` (new)

**Interfaces:**
- Consumes: nothing.
- Produces: `appCss(): string` in `tests/web/css.ts`, the text of every file that `theme.css` imports, in that order. Four files that exist only until their rules can move: `words.css`, `networth.css`, `landing.css` and `wide.css`.

Changing the order of rules changes the built file, so this task keeps today's order. Task 3b moves `controls.css` before `lists.css`; Task 4 moves `shell.css` before `money.css`. The last task to take a rule out of a short-lived file deletes it and its `@import`:

| File | Lines of today's `theme.css` | Until |
|---|---|---|
| `fonts.css` | 1-2 | stays |
| `tokens.css` | 3-50 | stays |
| `base.css` | 51-219 | stays |
| `lists.css` | 220-279 | stays |
| `controls.css` | 280-432 | stays |
| `map.css` | 433-483 | stays |
| `words.css` | 484-509 | Task 6a, all of it into `lists.css` |
| `money.css` | 510-871 | stays |
| `activity.css` | 872-1155 | stays |
| `steps.css` | 1156-1315 | stays |
| `networth.css` | 1316-1349 | Task 9a, all of it into `money.css` |
| `shell.css` | 1350-1385 | stays |
| `landing.css` | 1386-1399 | Task 11b, all of it into `settings.css` |
| `wide.css` | 1400-1486 | Task 11b takes the last rule |
| `ai.css` | 1487-1565 | stays |
| `settings.css` | 1566-1673 | stays |

`wide.css` is the whole `@media (min-width: 56.25em)` block. It must stay after every file whose rules it overrides, so it keeps this place. A rule that is still wanted moves to a `@media (min-width: 56.25em)` block at the end of the file that holds the ordinary rule. Each selector in it has one owner:

| Selectors in `wide.css` | Taken out by | Goes to |
|---|---|---|
| `.page`, `.title` | Task 4 | `base.css` |
| `.shell`, `.shell .page`, `nav`, `nav .brand`, `.tab`, `nav .rail-only` | Task 4 | `shell.css` |
| `.home` | Task 4 | nowhere: `.columns` replaces it |
| `.job` | Task 6b | nowhere: `.columns` replaces it |
| `.tiles`, `.tiles.six` (and the `80em` block for `.tiles.six` in `ai.css`) | Task 7a | nowhere |
| `.phone-only` | Task 4a | `base.css`, with `.wide-only` from `money.css`; Task 8a deletes both |
| `.activity`, `.flow-months`, `.filters`, `.filters:not(.wide-only)` | Task 8a | `activity.css`, where still used |
| `.accounts` | Task 9a | nowhere: `.columns` replaces it |
| `.two-wide` | Task 10b, whose `CatchUpStep.tsx:68` is its last user | nowhere |
| `.landing`, and `.landing .title` from Task 2 | Task 11b | `settings.css` |

Tasks 2 and 3 change values inside the short-lived files and take no rule out of them.

- [ ] **Step 1: Keep a build from before.** Run from the repo root:

```sh
export VITE_SUPABASE_URL=https://backend.test VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_invented_for_tests
npx vite build --outDir ../test-results/before
cp web/src/theme.css test-results/theme.before.css
```

`test-results/` is ignored by git.

- [ ] **Step 2: Write the failing test.** `tests/web/css.ts`:

```ts
import { readFileSync } from 'node:fs'

const theme = new URL('../../web/src/theme.css', import.meta.url)

/** The files theme.css loads, in order, such as "./styles/tokens.css". */
export const cssFiles = (): string[] =>
  [...readFileSync(theme, 'utf8').matchAll(/^@import '(\.\/styles\/[\w-]+\.css)';$/gm)].map((found) => found[1]!)

/** Every rule of the app's own, in the order the browser gets them. */
export const appCss = (): string => cssFiles().map((file) => readFileSync(new URL(file, theme), 'utf8')).join('\n')
```

`tests/web/css.test.ts`:

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { cssFiles } from './css.js'

it('theme.css only loads the other files, each of them once', () => {
  const theme = readFileSync('web/src/theme.css', 'utf8')
  expect(theme.trim().split('\n').filter((line) => !line.startsWith('@import '))).toEqual([])
  expect(cssFiles().toSorted()).toEqual(readdirSync('web/src/styles').map((name) => `./styles/${name}`).toSorted())
})
```

In `contrast.test.ts`, replace line 4 with `const css = appCss()`, import `appCss` from `./css.js`, and drop the unused `readFileSync` import. Change no check.

- [ ] **Step 3: Run it.** `npx vitest run tests/web/css.test.ts tests/web/contrast.test.ts`. Expect `css.test.ts` to fail because `web/src/styles` doesn't exist, and the contrast tests to fail because `appCss()` is empty.

- [ ] **Step 4: Split.** Cut by line number, so nothing is retyped:

```sh
mkdir -p web/src/styles
cut_css() { sed -n "$2,$3p" test-results/theme.before.css > "web/src/styles/$1.css"; }
cut_css fonts 1 2;        cut_css tokens 3 50;      cut_css base 51 219;      cut_css lists 220 279
cut_css controls 280 432; cut_css map 433 483;      cut_css words 484 509;    cut_css money 510 871
cut_css activity 872 1155; cut_css steps 1156 1315; cut_css networth 1316 1349; cut_css shell 1350 1385
cut_css landing 1386 1399; cut_css wide 1400 1486;  cut_css ai 1487 1565;     cut_css settings 1566 1673
```

`theme.css` becomes 16 lines of the form `@import './styles/fonts.css';`, in the order of the table, with nothing else. `main.tsx` still imports `./theme.css`.

- [ ] **Step 5: Prove that nothing changed.**

```sh
(cd web/src/styles && cat fonts.css tokens.css base.css lists.css controls.css map.css words.css money.css activity.css steps.css networth.css shell.css landing.css wide.css ai.css settings.css) | diff - test-results/theme.before.css
npx vite build --outDir ../test-results/after
diff -r test-results/before test-results/after && echo same
```

Expect no output from the first `diff`, then `same`. The css file's name holds a hash of its content, so an equal name already says it. Any difference means a wrong cut or a wrong order: fix that, never accept the difference.

- [ ] **Step 6: Run everything, then commit.** `npm run typecheck && npm test && npm run build && npx playwright test`. All pass, with no expectation changed.

```sh
git add web/src/theme.css web/src/styles tests/web && git commit -m "Split the styles into files by job" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 2: Hanken Grotesk, and calmer weights

**Files:**
- Modify: `package.json`, `package-lock.json`, `web/src/styles/fonts.css`, `web/public/sw.js:14-32,62-69`, `web/src/lib/blockLayout.ts:46-56`, and every `font-weight` and the sizes named below in `web/src/styles/*.css`
- Test: `tests/web/css.test.ts`, `tests/web/siteBuild.test.ts`, `tests/web/serviceWorker.test.ts`, `tests/web/blockLayout.test.ts`, `tests/e2e/loading.spec.ts:54-60`

**Interfaces:**
- Consumes: `appCss()` (Task 1).
- Produces: the font family `'Hanken Grotesk'`. In `sw.js`, `keepBuild(page, again = false)`.

The package is `@fontsource-variable/hanken-grotesk` 6.0.1, licence OFL-1.1, checked on the registry on 2026-12-29. Don't import its own `wght.css`: that also loads a 1.2 KB Cyrillic file, which the build turns into a `data:` font, and the site's policy blocks those.

- [ ] **Step 1: Failing tests for weights and for the built fonts.** Add to `css.test.ts` (import `appCss`):

```ts
it('uses three weights only, and says so for what a browser makes bold by itself', () => {
  // The @font-face rules give the whole range the file holds.
  const css = appCss().replaceAll(/@font-face \{[^}]*\}/g, '')
  const weights = [...css.matchAll(/font-weight: ([^;]+);|font: (\d+) /g)].map((found) => found[1] ?? found[2])
  expect([...new Set(weights)].toSorted()).toEqual(['400', '500', '600'])
  expect(css).toMatch(/h1,\s*h2,\s*h3,\s*h4,\s*strong,\s*b \{\s*font-weight: 600;/)
})
```

In `siteBuild.test.ts`, split `buildPage` into `buildSite()`, which returns `output`, and `buildPage()`, which finds the page in it as today. Add:

```ts
it('serves its own fonts, and puts none inside the css, where the policy would stop it', { timeout: 30_000 }, async () => {
  const output = await buildSite()
  const css = output.flatMap((file) => (file.type === 'asset' && file.fileName.endsWith('.css') ? [String(file.source)] : [])).join()
  expect(css).toContain('Hanken Grotesk')
  expect(css).not.toContain('data:font')
  const fonts = output.map((file) => file.fileName).filter((name) => name.endsWith('.woff2'))
  expect(fonts.map((name) => /^assets\/hanken-grotesk-(.+)-wght-normal-/.exec(name)?.[1]).toSorted()).toEqual(['latin', 'latin-ext', 'vietnamese'])
})
```

- [ ] **Step 2: Failing tests for the offline copy.** In `serviceWorker.test.ts`, `publish` takes an optional font. Without one it does exactly what it does today, so the three existing tests stay as they are:

```ts
const publish = (build: string, font?: string) => {
  site.clear()
  site.set('/', `${font ? `<link rel="stylesheet" href="/assets/${build}.css">` : ''}<script src="/assets/${build}.js"></script>`)
  site.set(`/assets/${build}.js`, build)
  if (!font) return
  site.set(`/assets/${build}.css`, `@font-face{src:url(/assets/${font}.woff2)format("woff2")}`)
  site.set(`/assets/${font}.woff2`, font)
}
```

```ts
it("keeps a build's fonts from the start, and lets the last build's go", async () => {
  const app = start()
  app.publish('one', 'old')
  await app.install()
  expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/old.woff2', '/assets/one.css', '/assets/one.js'])
  app.publish('two', 'new')
  await app.open('/')
  expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/new.woff2', '/assets/two.css', '/assets/two.js'])
})

it('keeps a font that both builds use', async () => {
  const app = start()
  app.publish('one', 'same')
  await app.install()
  app.publish('two', 'same')
  await app.open('/')
  expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/same.woff2', '/assets/two.css', '/assets/two.js'])
})

it('adds the fonts to a build that an earlier worker stored without them', async () => {
  const app = start()
  app.publish('one', 'new')
  await app.install()
  app.stored.delete('/assets/new.woff2')
  await app.install()
  expect([...app.stored.keys()]).toContain('/assets/new.woff2')
})

it('keeps the last whole copy when a font of the new build is missing', async () => {
  const app = start()
  app.publish('one', 'old')
  await app.install()
  app.publish('two', 'new')
  app.site.delete('/assets/new.woff2')
  await app.open('/')
  expect([...app.stored.keys()].toSorted()).toEqual(['/', '/assets/old.woff2', '/assets/one.css', '/assets/one.js'])
})
```

In `loading.spec.ts`, at the end of "the app opens without a connection after a single visit":

```ts
const hasFont = () => document.fonts.load('1rem "Hanken Grotesk"').then((faces) => faces.length > 0, () => false)
expect(await page.evaluate(hasFont)).toBe(true)
```

- [ ] **Step 3: Failing test for the map's words.** Two letters are wider in this font than the map allows for. In `blockLayout.test.ts`:

```ts
it('leaves enough room for the widest signs of the font', () => {
  const [block] = layoutBlocks([item('#'.repeat(20), 100_000)], { width: 206, height: 200 }).blocks
  expect(block!.cut).toBe(true)
})
```

- [ ] **Step 4: Run them.** `npx vitest run tests/web/css.test.ts tests/web/siteBuild.test.ts tests/web/serviceWorker.test.ts tests/web/blockLayout.test.ts`. Expect failures: weights 700 and 800 are found; the css has no Hanken Grotesk; no font is stored in any of the four offline tests; `cut` is false.

- [ ] **Step 5: Install and declare the font.**

```sh
npm uninstall @fontsource-variable/bricolage-grotesque && npm install @fontsource-variable/hanken-grotesk@^6.0.1
```

`fonts.css` becomes three rules like this one, in the order `latin-ext`, `vietnamese`, `latin`, so that the Latin file wins where they overlap:

```css
@font-face {
  font-family: 'Hanken Grotesk';
  font-style: normal;
  font-display: swap;
  font-weight: 100 900;
  src: url('@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2') format('woff2');
  unicode-range: /* copied from the rule for the same file in the package's wght.css */;
}
```

Copy each `unicode-range` unchanged from `node_modules/@fontsource-variable/hanken-grotesk/wght.css`. Leave out `cyrillic-ext` and `extra`. Above the rules, one comment says why the package's own stylesheet isn't used.

- [ ] **Step 6: Weights and sizes.** In `base.css`:
  - `body`: `font: 400 1rem/1.4 'Hanken Grotesk', system-ui, sans-serif`.
  - Add, just after `button, input, select`: `h1, h2, h3, h4, strong, b { font-weight: 600; }`. Browsers draw these at 700 unless told.
  - `h2`: 1rem. `.title`: 1.25rem, `line-height: 1.3`, `letter-spacing: -0.01em`. `.brand`: 1.125rem.
  - `.amount.large`: `font-size: min(2.125rem, 12vw)`, `line-height: 1.15`, `letter-spacing: -0.02em`.

  In every file: `700` and `800` become `600`. `500` becomes `400` (`.hint`, `th, td`, `.was`). The seven rules at `600` today: `.warning`, `.problem`, `.block` and `.address` become `500`; `.words.plain`, `.suggestion > span` and `.tab` become `400`, and `.tab[aria-current]` gains `font-weight: 600`.

  Sizes elsewhere: in `wide.css`, `.title` is 1.5rem. In `landing.css` add `.landing .title { font-size: 2.125rem; }`, and inside the block in `wide.css` add `.landing .title { font-size: 2.75rem; }`. `.problem` is .875rem. Leave the sizes of tiles, tabs, chips and the map: those parts are replaced later.

- [ ] **Step 7: The map's letters.** In `textWidth` in `blockLayout.ts`, add as the first test in the loop: `if (/[#Q]/.test(char)) ems += 0.8`, with the present first `if` becoming `else if`.

- [ ] **Step 8: The offline copy.** In `sw.js`, replace `keepBuild` and the comment above it:

```js
const fontsIn = (css) => [...css.matchAll(/url\(["']?(\/assets\/[^"')]+\.woff2)["']?\)/g)].map((found) => found[1])

async function fetchAll(files) {
  const answers = await Promise.all(files.map((file) => fetch(file)))
  // A site part way through an update can answer a missing file with the page itself.
  if (answers.some((answer) => !answer.ok || isPage(answer))) throw new TypeError('a built file is missing')
  return answers
}

/**
 * Stores a build: its files, the fonts its styles name, then its page. Only when all are stored does the last build go.
 * `again` stores it even when the page is the one already kept, since an earlier worker may have kept it without its fonts.
 */
async function keepBuild(page, again = false) {
  const cache = await caches.open(CACHE)
  const html = await page.clone().text()
  const saved = await cache.match(PAGE, { ignoreVary: true })
  if (!again && saved && (await saved.text()) === html) return
  const before = await cache.keys()
  const named = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((found) => found[1])
  const first = await fetchAll(named)
  const styles = await Promise.all(first.filter((_, i) => named[i].endsWith('.css')).map((answer) => answer.clone().text()))
  const fonts = [...new Set(styles.flatMap(fontsIn))]
  const files = [...named, ...fonts]
  const answers = [...first, ...(await fetchAll(fonts))]
  await Promise.all(files.map((file, i) => cache.put(file, answers[i])))
  await cache.put(PAGE, page)
  for (const request of before) {
    const { pathname } = new URL(request.url)
    if (pathname !== PAGE && !files.includes(pathname)) await cache.delete(request)
  }
}
```

In the `install` listener, call `keepBuild(page, true)`.

- [ ] **Step 9: Run everything.** The four unit files pass. Then `npm run typecheck && npm test && npm run build && npx playwright test`. If a fault check reports a cut word or a spill, give the part room in the css. Don't touch the check.

- [ ] **Step 10: Commit.** `git add -A package.json package-lock.json web tests && git commit -m "Use Hanken Grotesk in three weights, and keep it for offline use" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`


### Task 3a: Colours and the app's icon

**Files:**
- Modify: `web/src/styles/tokens.css` (all), `base.css`, `controls.css`, `map.css`, `words.css`, `money.css`, `steps.css`, `web/index.html:7-8`, `web/public/manifest.webmanifest:8-9`, `web/public/icon.svg`
- Replace: `web/public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`
- Test: `tests/web/contrast.test.ts`, `tests/web/manifest.test.ts`, `tests/e2e/screens.spec.ts:57`

**Interfaces:**
- Consumes: `appCss()` (Task 1).
- Produces tokens: `--ground --card --ink --muted --line --edge --field --track --action --on-action --action-text --warning --progress --todo --bill --spending --goal --bill-tint --spending-tint --goal-tint --hatch --selected`, and `--pad` (space inside a panel: 18px, 20px from 56.25em).
- Removes tokens: `--good`, `--block-ink`, `--bill-fill`, `--bill-fill-short`, `--spending-fill`, `--goal-fill`, `--warning-on-fill`. `--selected` stays for the present tab, and Task 4 removes it.

- [ ] **Step 1: Failing tests.** In `contrast.test.ts`, keep `luminance`, `contrast`, the "what is done stands out" test and the rem test unchanged. Replace the tile test (lines 21-31, `text on a tile can be read over every fill`) with these:

```ts
const THEMES: [string, Record<string, string>][] = [['light', { ...light }], ['dark', { ...light, ...dark }]]
const TINTS = ['bill-tint', 'spending-tint', 'goal-tint']

it.each(THEMES)('text can be read on everything it stands on, in %s', (_name, colors) => {
  const pairs = {
    ink: ['card', 'ground', 'track', ...TINTS], muted: ['card', 'ground', 'track'], 'action-text': ['card', 'ground'],
    warning: ['card', 'ground', ...TINTS], 'on-action': ['action'],
  }
  for (const [text, behind] of Object.entries(pairs)) {
    for (const on of behind) expect(contrast(colors[text] ?? '#000000', colors[on] ?? '#000000'), `${text} on ${on}`).toBeGreaterThanOrEqual(4.5)
  }
})

it.each(THEMES)('fields, buttons and steps still to do can be seen, in %s', (_name, colors) => {
  for (const edge of ['field', 'action']) {
    for (const on of ['card', 'ground', 'track']) expect(contrast(colors[edge] ?? '#000000', colors[on] ?? '#000000'), `${edge} on ${on}`).toBeGreaterThanOrEqual(3)
  }
  for (const bar of ['progress', 'parts']) expect(css).toMatch(new RegExp(`\\.${bar} span \\{[^}]*box-shadow: inset 0 0 0 1px var\\(--field\\)`))
})

it.each(['light', 'dark'])('has every colour of the design, in %s', (name) => {
  const DESIGN = {
    light: { ground: '#f3f5f4', card: '#ffffff', ink: '#1b2321', muted: '#5d6865', line: '#e6eae8', edge: '#dfe4e2', field: '#7b8783', track: '#e9edeb', action: '#1d5b63', 'on-action': '#ffffff', 'action-text': '#1d5b63', warning: '#a63d2f', bill: '#6d93c4', spending: '#d6a94f', goal: '#5b9a8b', 'bill-tint': '#dae5f3', 'spending-tint': '#f5e8c9', 'goal-tint': '#d5e7e2', hatch: '#dde3e0' },
    dark: { ground: '#121615', card: '#1b201f', ink: '#edf1ef', muted: '#a3aeaa', line: '#2a3130', edge: '#2a3130', field: '#7a8782', track: '#2d3534', action: '#8fc9cf', 'on-action': '#0f2428', 'action-text': '#8fc9cf', warning: '#f0a093', bill: '#83a7d6', spending: '#d9b267', goal: '#6fae9f', 'bill-tint': '#2c3d54', 'spending-tint': '#51432a', 'goal-tint': '#2a4841', hatch: '#333c3a' },
  }
  expect(name === 'light' ? light : dark).toMatchObject(DESIGN[name as 'light' | 'dark'])
})

it('uses no colour that is not there', () => {
  const made = new Set([...css.matchAll(/(--[\w-]+):/g)].map((found) => found[1]))
  expect([...css.matchAll(/var\((--[\w-]+)/g)].map((found) => found[1]).filter((name) => !made.has(name))).toEqual([])
})
```

The light job bars get no contrast check: the design accepts them under 3 because the amount and target are written beside them.

In `manifest.test.ts`:

```ts
it('the frame around the app has the colour of the page', () => {
  const manifest = JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8'))
  expect([manifest.background_color, manifest.theme_color]).toEqual(['#f3f5f4', '#f3f5f4'])
  const page = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8')
  expect([...page.matchAll(/theme-color" content="([^"]+)" media="\(prefers-color-scheme: (\w+)/g)].map((found) => [found[2], found[1]])).toEqual([['light', '#f3f5f4'], ['dark', '#121615']])
})

it('each picture of the icon has the size the manifest says', () => {
  const sizeOf = (name: string) => (({ buffer, byteOffset }) => new DataView(buffer, byteOffset))(readFileSync(file(name)))
  const pictures = { 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512, 'apple-touch-icon.png': 180 }
  for (const [name, size] of Object.entries(pictures)) expect([sizeOf(name).getUint32(16), sizeOf(name).getUint32(20)], name).toEqual([size, size])
})
```

`screens.spec.ts:57`: `rgb(16, 18, 41)` becomes `rgb(18, 22, 21)`.

- [ ] **Step 2: Run them.** `npx vitest run tests/web/contrast.test.ts tests/web/manifest.test.ts`. Expect the new colour tests and the page colour test to fail. The size test passes already: it is there for Step 5.

- [ ] **Step 3: The tokens.** Rewrite `tokens.css` with the values in the test, in lower case hex, in this shape: `:root`, then `@media (min-width: 56.25em) { :root { --pad: 20px; } }`, then the dark block last. Also in `:root`: `color-scheme: light dark`, `--pad: 18px`, `--progress: #1d5b63`, `--todo: #e9edeb`, `--selected: #e9edeb`. In dark: `--progress: #8fc9cf`, `--todo: #2d3534`, `--selected: #2d3534`. Write these as hex, not `var()`, because the test reads hex. The comment at the top still points to `docs/design/look.md`.

- [ ] **Step 4: Where the old ones were used.**
  - `controls.css`: `.button` colour is `var(--on-action)`.
  - `map.css`: `.block` is `color: var(--ink)`; `.block.bill`, `.spending`, and `.goal, .debt` use the three tints; the white text goes.
  - `money.css`: `.level` uses `--goal-tint`, `.bill .level` `--bill-tint`, `.spending .level` `--spending-tint`. Delete `.bill.short .level`. `.tile.warned` words use `var(--warning)`.
  - `words.css`: `.words.good` is `color: inherit`. `steps.css`: `.standing:not(.warning) .icon` is `var(--action-text)`.
  - `money.css` `.parts span` and `steps.css` `.progress span`: `height: 6px; border: 0; border-radius: 3px; background: var(--todo); box-shadow: inset 0 0 0 1px var(--field)`. Their `.done` rules: `background: var(--progress); box-shadow: none`. `.parts` gap is 4px.
  - `base.css` `:focus-visible`: `outline: 2px solid var(--action-text)`, offset 2px.

- [ ] **Step 5: The icon.** Same drawing, new colours, since a new logo is not part of this work. In `icon.svg` the background is `#f3f5f4`, the tall block `#5b9a8b`, the top right one `#6d93c4`, the bottom right one `#d6a94f`. `index.html` and the manifest take the two page colours in the test. Leave their descriptions: Task 11b changes the words.

Make the PNGs with the Chrome that Playwright already uses. Run from the repo root and don't commit the script:

```sh
node --input-type=module -e '
import { readFileSync } from "node:fs"
import { chromium } from "@playwright/test"
const round = readFileSync("web/public/icon.svg", "utf8")
// A phone cuts its own corners, so these two fill the whole square.
const square = round.replace(` rx="112"`, "")
if (square === round) throw new Error("the background has no corners to take away")
const browser = await chromium.launch({ channel: "chrome" })
for (const [name, size, svg] of [["icon-192", 192, round], ["icon-512", 512, round], ["icon-maskable-512", 512, square], ["apple-touch-icon", 180, square]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: `web/public/${name}.png`, omitBackground: svg === round })
}
await browser.close()'
sips -g pixelWidth -g pixelHeight -g hasAlpha web/public/*.png
```

Expect 180, 192, 512 and 512, with `hasAlpha: no` for `apple-touch-icon` and `icon-maskable-512`, and `yes` for the other two. Open all four and compare with `icon.svg`.

- [ ] **Step 6: Run everything, then commit.** `npm run typecheck && npm test && npm run build && npx playwright test`, then `git add web tests && git commit -m "Use the quiet colours, in light and dark" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`


### Task 3b: Buttons, fields, panels and icons

**Files:**
- Modify: `web/src/theme.css`, `web/src/styles/{base,controls,lists,money,activity,steps,wide}.css`, `web/src/ui/fields.tsx`, `web/src/ui/Panel.tsx`, `web/src/ui/Icon.tsx`, `web/src/ui/MoveMoney.tsx:66-77,105`, `web/src/ui/TimezoneForm.tsx:33`, `web/src/ui/DataNotice.tsx:23`, `web/src/ui/SaveNotice.tsx:32`, `web/src/ui/TimezoneNotice.tsx:42`
- Test: `tests/e2e/accounts.spec.ts`, `tests/e2e/screens.spec.ts`, `tests/web/css.test.ts`, `tests/web/panel.test.ts` (new)

**Interfaces:**
- Consumes: tokens and `--pad` (Task 3a).
- Produces: `.inset`; `Panel({ title, inset, children }: { title: string; inset?: boolean; children: ReactNode })`, whose class is `card panel`, or `panel inset` with `inset`; `.box`, the outlined field around an input or select; `TextField` prop `end?: ReactNode`, a button inside the box at the right; `SelectField` shows a choice that its box cuts whole in a `.hint` under it; `IconName` with `search`, `down`, `up`, `plus`, `minus`, `note`. Removes `.aside`. `.button`, `.button.outline`, `.button.text`, `.card`, `.notice`, `.choice` and `.problem` keep their names.

Look at `docs/design/clean-look/forms.webp` first.

- [ ] **Step 1: Failing tests.** In `accounts.spec.ts`, adding `signIn` to its import from `./fixtures.js`:

```ts
test('a field says what is wrong with an outline, an icon and words', async ({ page }) => {
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  const name = page.getByLabel('Name', { exact: true })
  const box = page.locator('.box', { has: name })
  const edge = () => box.evaluate((e) => getComputedStyle(e).borderTopColor)
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await edge()).toBe('rgb(123, 135, 131)')
  expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(46)
  await page.getByRole('button', { name: 'Add account' }).click()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(await edge()).toBe('rgb(166, 61, 47)')
  await expect(page.locator('.problem').first().locator('svg')).toBeVisible()
})
```

In `screens.spec.ts`:

```ts
test('a choice too long for its box can be read whole under it', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await w.job('Emergency fund for the whole of my family', 'goal', { target: usd(10000) }, usd(6200))
  await clock.to('2027-01-10T18:00:00Z', w)
  await page.setViewportSize({ width: 320, height: 640 })
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await open(page)
  await page.goto('/give')
  const from = page.getByLabel('From', { exact: true })
  const whole = page.locator('.field', { has: from }).locator('.hint')
  await from.selectOption({ label: 'Emergency fund for the whole of my family ($6,200)' })
  await expect(whole).toBeVisible()
  await expect(whole).toHaveText('Emergency fund for the whole of my family ($6,200)')
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 16 } })
  await page.setViewportSize({ width: 1280, height: 844 })
  await from.selectOption('free')
  await expect(whole).toHaveCount(0)
})
```

`tests/web/panel.test.ts`:

```ts
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Panel } from '../../web/src/ui/Panel.js'

it('is a panel of its own, or a grey inset inside one', () => {
  const drawn = (inset?: boolean) => renderToStaticMarkup(createElement(Panel, { title: 'Undo?', inset, children: 'Words' }))
  expect(drawn()).toContain('<section class="card panel"')
  expect(drawn(true)).toContain('<section class="panel inset"')
})
```

In `css.test.ts`:

```ts
it('loads what is general before what is for one part', () => {
  const at = (name: string) => cssFiles().indexOf(`./styles/${name}.css`)
  expect(at('controls')).toBeLessThan(at('lists'))
  expect(appCss()).not.toMatch(/\.aside\b/)
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/web/css.test.ts tests/web/panel.test.ts` and `npx playwright test tests/e2e/accounts.spec.ts tests/e2e/screens.spec.ts`. Expect: the order is wrong, the inset panel has class `card panel`, no `.box` is found, and the long choice has no hint.

- [ ] **Step 3: Order.** In `theme.css`, move `controls.css` before `lists.css`. Move the `.picked` rule from `controls.css` to `lists.css`, after `.card`: `PromiseStep` has an element with both classes, and `.picked`'s 16px gap must still win.

- [ ] **Step 4: Buttons** (`controls.css`).
  - `.button`: `min-height: 44px; padding: 8px 18px; gap: 8px; border: 1px solid var(--action); border-radius: 8px; background: var(--action); color: var(--on-action); font-weight: 600; line-height: 1.2`.
  - `.button.outline`: `background: var(--card); border-color: var(--field); color: var(--ink)`, with no height of its own.
  - `.button.text`: `min-width: 44px; padding: 8px 12px; background: none; border-color: transparent; color: var(--action-text)`. The 12px stays, because many rows pull these buttons out by exactly that.
  - `button:disabled`: `color: var(--muted); cursor: not-allowed`, and no opacity. `.button:disabled`: background and border `var(--track)`, colour `var(--muted)`. `.button.text:disabled`: background none, border transparent. Put these after the other button rules.
  - `.icon-link` and the file button have 8px corners. The file button's border is `1px solid var(--field)`, its words `var(--ink)`.
  - In `money.css`, `.free-money .button` and `.job-actions .button` lose their own height and padding.

- [ ] **Step 5: Fields** (`fields.tsx`, `controls.css`). In `TextField`, the `div` around the input has class `box`, plus `money-input` or `percent-input` as today, and holds the input, then `{end}`. In `SelectField`, a new `<div className="box">` holds the select, then `<Icon name="down" />`. The local `Problem` gains `<Icon name="warning" />` and puts its words in a `span`. Ids, labels and `aria-*` stay. The file input in `ImportFile.tsx` is not in a box: keep its outline with a rule for `.field input[type='file']`.

  - `.box`: `position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; min-height: 46px; padding: 0 12px; border: 1px solid var(--field); border-radius: 8px; background: var(--card)`.
  - `.box input, .box select`: `flex: 1 1 6rem; min-width: 0; min-height: 44px; padding: 0; border: 0; background: none; outline: 0; appearance: none; text-overflow: ellipsis`. The select has `padding-right: 28px`; its icon is `position: absolute; right: 12px; pointer-events: none; color: var(--muted)`. Its `option` and `optgroup` have the card as background.
  - `$` and `%` stay `::before` and `::after`, now ordinary flex items in `--muted`, 400. Delete their positions, the inputs' side padding for them, and the drawn gradient arrow. Keep `tabular-nums`.
  - `.box .button.text`: `margin-right: -12px; white-space: nowrap`.
  - `.box:has(input:focus-visible, select:focus-visible)`: `outline: 2px solid var(--action-text); outline-offset: 2px`.
  - `.box:has([aria-invalid])`: `border-color: var(--warning); box-shadow: 0 0 0 1px var(--warning)`.
  - `.field > label:not(.choice), legend`: `.875rem`, 500. `.problem`: flex, 8px gap, `.875rem`, 500, `--warning`, icon 1rem.

  A select cut at large text must still be readable somewhere (design section 13). Its `scrollWidth` never exceeds its `clientWidth` in Chrome, whatever the words, so `SelectField` measures them:

```tsx
/** The chosen words when their box is too narrow for them, or ''. A select's own scrollWidth never tells. */
function cutChoice(select: HTMLSelectElement): string {
  const words = select.selectedOptions[0]?.text ?? ''
  const { fontWeight, fontSize, fontFamily, paddingRight } = getComputedStyle(select)
  const pen = document.createElement('canvas').getContext('2d')!
  pen.font = `${fontWeight} ${fontSize} ${fontFamily}`
  return pen.measureText(words).width > select.clientWidth - parseFloat(paddingRight) ? words : ''
}
```

```tsx
const select = useRef<HTMLSelectElement>(null)
const [cut, setCut] = useState('')
useLayoutEffect(() => {
  const look = () => setCut(cutChoice(select.current!))
  look()
  const watch = new ResizeObserver(look)
  watch.observe(select.current!)
  return () => watch.disconnect()
}, [value, children])
```

  The select takes `ref={select}`. Between the `.box` and `Problem`: `{cut && <p className="hint" aria-hidden="true">{cut}</p>}`. It is hidden from screen readers because the select already says it.

  In `MoveMoney`, "All of it" moves from `actions` into the amount's `end`. Cancel stays in `actions`.

- [ ] **Step 6: Radio and tick** (`controls.css`). `.choice`: gap 12px, `padding: 11px 0`. `.choice input`: `appearance: none; display: grid; place-items: center; width: 1.25rem; height: 1.25rem; margin: 0.0625rem 0; border: 1px solid var(--field); background: var(--card)`, 4px corners, or 50% for a radio. Checked: `border: 2px solid var(--action)`. A checked radio has an `::after` disc of .625rem in `--action`. A checked tick box has `--action` behind it and an `::after` tick: .375 by .6875rem, right and bottom edges 2px `var(--on-action)`, `transform: translateY(-1px) rotate(45deg)`. Then `@media (forced-colors: active) { .choice input { appearance: auto; } }`, because that mode takes the marks' colours away.

- [ ] **Step 7: Panels** (`lists.css`, `base.css`, `activity.css`, `Panel.tsx`).
  - `.card`: `padding: var(--pad); border: 1px solid var(--edge); border-radius: 10px`. No shadow.
  - `.card .card`: `padding: 0; border: 0; border-radius: 0; background: none`. In `activity.css`, `.card .panel` becomes `.card .panel:not(.inset)` in both of its rules, so an inset keeps its grey and its padding, and any other panel in a card still has a line above.
  - `Panel`: `className={inset ? 'panel inset' : 'card panel'}`. No screen passes `inset` yet.
  - `.inset`: `display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 12px; padding: 14px; border-radius: 8px; background: var(--ground)`; `.inset > form { justify-self: stretch; }`. It replaces `.aside`, whose only use is `TimezoneForm.tsx:33`.
  - Side padding of 16px becomes `var(--pad)` in `.rows`, `.facts`, `.card.txns`, `.starters .card` and `.card:has(> .suggestion) > .warning`. Their top and bottom padding stays.
  - `.notice`: `padding: 14px var(--pad); border: 1px solid var(--edge); border-radius: 10px; font-size: 0.875rem`. Its actions are teal words: the outline button in `DataNotice`, `SaveNotice` and `TimezoneNotice` becomes `button text`, with the same words.

- [ ] **Step 8: Icons** (`Icon.tsx`). `note` is today's `warning` path, unchanged. The rest:

```ts
jobs: 'M3.5 3.5h6v13h-6zM12.5 3.5h4v6h-4zM12.5 12.5h4v4h-4z',
activity: 'M3 5.5h14M3 10h14M3 14.5h9',
accounts: 'M4 4.5h12A1.5 1.5 0 0 1 17.5 6v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 14V6A1.5 1.5 0 0 1 4 4.5zM2.5 8.5h15',
settings: 'M3 6.5h7.5M14.5 6.5H17M12.5 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3 13.5h2.5M9.5 13.5H17M7.5 11.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
warning: 'M10 3 2.5 16.5h15zM10 8v4M10 14.2v.1',
search: 'M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4',
down: 'M4.5 7.5l5.5 5.5 5.5-5.5',
up: 'M4.5 12.5 10 7l5.5 5.5',
plus: 'M10 4v12M4 10h12',
minus: 'M4 10h12',
```

Nothing uses `note` yet: Tasks 6 to 11 use it for what isn't a problem.

- [ ] **Step 9: Run everything.** `npm run typecheck && npm test && npm run build && npx playwright test`. Then open Accounts, a job, Settings and the import screen at 320, 390 and 1280 wide, light and dark, and compare the fields with `forms.webp`. The boxes and buttons match; layouts don't yet.

- [ ] **Step 10: Commit.** `git add web tests && git commit -m "Draw buttons, fields, panels and icons in the clean look" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`


### Task 3c: Amounts for lists, stricter checks, and look.md

**Files:**
- Create: `web/src/lib/amounts.ts`, `tests/web/amounts.test.ts`
- Modify: `tests/e2e/faults.ts:12,32,39,54`, `tests/e2e/layout.spec.ts:1-24`, `docs/design/look.md` (all)
- Delete: `docs/design/blocks-light.png`, `blocks-desktop.png`, `blocks-dark.png`

**Interfaces:**
- Consumes: `formatCents(cents: Cents): string` from `core/src/money.ts`, unchanged; `.inset` and `.box` (Task 3b).
- Produces: `exact(cents: Cents): string`, `paid(cents: Cents): string`. `faults(page)` keeps its name, and also checks insets, field boxes, real minus and plus signs, and targets outside `main`.

- [ ] **Step 1: Failing test.** `tests/web/amounts.test.ts`:

```ts
import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { exact, paid } from '../../web/src/lib/amounts.js'

it.each([
  [165_000, '$1,650.00'], [-1690, '\u2212$16.90'], [0, '$0.00'], [-0, '$0.00'], [5, '$0.05'], [-220_510, '\u2212$2,205.10'], [123_456_789, '$1,234,567.89'],
])('writes %i cents in a list as %s', (cents, text) => expect(exact(cents)).toBe(text))

it.each([[-8412, '$84.12'], [215_000, '+$2,150.00'], [0, '$0.00']])('writes a purchase of %i cents as %s', (cents, text) => {
  expect(paid(cents)).toBe(text)
})

it('always shows two decimals, and never loses a cent', () => {
  fc.assert(
    fc.property(fc.integer({ min: -1e11, max: 1e11 }), (cents) => {
      expect(exact(cents)).toMatch(/^\u2212?\$\d{1,3}(,\d{3})*\.\d\d$/)
      expect(Number(exact(cents).replace('\u2212', '-').replaceAll(/[$,.]/g, ''))).toBe(cents === 0 ? 0 : cents)
    }),
  )
})
```

- [ ] **Step 2: Run it.** `npx vitest run tests/web/amounts.test.ts`. Expect: the module is not found.

- [ ] **Step 3: Write `amounts.ts`.** Both use `formatCents(Math.abs(cents))` for the grouping, adding `.00` when it has no point, so grouping lives in one place. `exact` puts `\u2212` before it when `cents < 0`; `paid` puts `+` before it when `cents > 0`. Each has a one-line comment: `exact` is for amounts in lists and large figures, and `formatCents` stays for sentences; `paid` is for a purchase's own amount, where spending is negative. No screen uses them yet. Run again: passes.

- [ ] **Step 4: A failing test for the checks themselves.** In `layout.spec.ts`, delete its own `faults` (lines 7-24) and the `Page` import, and import `faults` from `./faults.js`. Add:

```ts
/** Without it a phone lays the page out 980 wide. */
const PHONE = '<meta name="viewport" content="width=device-width">'

test('the checks see an amount cut in two, whatever its sign', async ({ page }) => {
  const amounts = ['$1,234.56', '-$1,234.56', '\u2212$1,234.56', '+$1,234.56']
  await page.setContent(PHONE + amounts.map((a) => `<p style="width: 40px; font: 16px Arial; overflow-wrap: anywhere">${a}</p>`).join(''))
  expect(await faults(page)).toEqual(amounts.map((a) => `an amount cut in two: ${a}`))
})

test('the checks see a small target and a spill outside the main part too', async ({ page }) => {
  await page.setContent(PHONE + '<nav><a href="/" style="display: block; width: 20px; height: 20px">A</a></nav><div class="inset" style="width: 60px"><p style="width: 90px">Words</p></div>')
  const found = await faults(page)
  expect(found.some((f) => f.startsWith('small target: <a'))).toBe(true)
  expect(found).toContain('spills: Words')
})
```

Run `npx playwright test tests/e2e/layout.spec.ts`. Expect both to fail: only the first two amounts are found, and neither the link nor the inset is.

- [ ] **Step 5: Change `faults.ts`.**
  - Line 12: add `.inset, .box, .notice` to the list.
  - Line 32, amounts: the pattern becomes `/^[-\u2212+]?\$[\d,.]+$/`.
  - Line 39, cut words: add `.inset` to the list.
  - Line 54, targets: `button, a:not(p a), select, input`, no longer only in `main`, as in the copy that goes.
  - From that copy, add: for each `.block:not(.cut) > *`, when `clientWidth > 0` and `scrollWidth > clientWidth + 1`, push `spills: <the block's words>`.
  - Leave every `.tile` entry, including the exception in `faint`. They go with the tiles, in Task 7a.

- [ ] **Step 6: Run every browser test.** `npx playwright test`. The wider target check now also covers sign-in, consent and the legal pages. If it finds a small target, make the target bigger.

- [ ] **Step 7: Rewrite `look.md`,** titled "The look: clean". Its sections:
  - **What it is**: three sentences from section 1 of `docs/superpowers/specs/2026-12-29-clean-look-design.md`, that Nicky approved it on 2026-12-29, and links to that document and to `clean-look/`.
  - **Colours**: the table in section 5 copied in full, plus `--progress`, `--todo` and `--pad`, and every colour rule under it. Give the light bars their measured 2.8, 2.7 and 1.8 and the reason they are allowed. The 3:1 rule for step bars, fields, buttons and icons and 4.5:1 for text stay.
  - **Type**: the table, the three weights, and which function goes where: `exact` for amounts in lists and large figures, `paid` for a purchase's own amount, `formatCents` for sentences, map blocks and the free-money figure, which is part of a sentence.
  - **Parts**: panel, inset, row, buttons, fields, radio and tick, bar, notice, question in place, icons, focus, movement, each in one line with its class name. The row's line says when it has an arrow: on a line that leads to another screen and on a row that opens in place, but not on rows in lists of jobs, bills and purchases.
  - **Rules**: status never by colour alone; one large figure and one filled button a screen; no panel in a panel; 44px targets; `rem` text; follows the device's light or dark setting; plain, warm, no guilt; not Monarch's colours, icons, names or layouts (link `monarch-notes.md`).

  Delete the three `blocks-*.png` files. `grep -rn "blocks-\|Bricolage" docs/design web/src README.md` finds nothing.

- [ ] **Step 8: Run everything, then commit.** `npm run typecheck && npm test && npm run build`, then `git add -A docs/design web/src/lib/amounts.ts tests && git commit -m "Write list amounts in full, check them for cuts, and describe the clean look" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`

---

### Task 4a: Top bar, tabs and page width

**Files:**
- Create: `web/src/lib/useIsWide.ts`, `tests/web/useIsWide.test.ts`, `tests/e2e/shell.spec.ts`
- Modify: `web/src/ui/Shell.tsx:24,34`, `web/src/screens/Home.tsx:42-43,69`
- Modify: `web/src/theme.css` (order), `web/src/styles/base.css`, `shell.css` (all), `money.css`, `tokens.css` (`--selected` goes, light and dark), `wide.css`
- Test: `tests/web/css.test.ts`, `tests/e2e/faults.ts:39`

Out of `wide.css`, each replaced by a rule in the file named in Step 7: `.page`, `.title`, `.shell`, `.shell .page`, `nav`, `nav .brand`, `.tab`, `nav .rail-only`, `.phone-only`, `.home`. It keeps `.two-wide`, `.accounts`, `.activity`, `.flow-months`, `.filters`, `.job`, `.tiles` and `.landing`. `words.css`, `networth.css` and `landing.css` are not touched.

**Interfaces:**
- Consumes: the tokens of design section 5 (Task 3a); `faults(page)` as Task 3c left it, which already checks the size of `nav a`; `cssFiles()` (Task 1).
- Produces: `useIsWide(): boolean`; css classes `.columns`, `.column`, `.narrow` (a width only: a wrapper that isn't the `.page` is `column narrow`); class `bar-only` (was `rail-only`). Removes `rail-only`, `.home`, `.home-side`, `--selected`.

No word changes. The `aria-current` values (`page` on the tab's own screen, `true` on a screen under it) stay. Each screen's own task puts `.columns` or `.narrow` on it; here only Home moves to `.columns`, because its order is already right.

- [ ] **Step 1: Write the failing browser tests.** Create `tests/e2e/shell.spec.ts`:

```ts
import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { expect, signIn, test } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const TEAL = 'rgb(29, 91, 99)'
const INK = 'rgb(27, 35, 33)'
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const place = (page: Page, name: string) => menu(page).getByRole('link', { name })
const style = (page: Page, name: string) =>
  place(page, name).evaluate((e) => {
    const { color, fontWeight, backgroundColor, borderBottomColor } = getComputedStyle(e)
    return { color, fontWeight, backgroundColor, borderBottomColor }
  })

async function open(page: Page, where: Where, width: number, height = 844) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(3000))
  // Enough to scroll.
  for (let i = 0; i < 24; i++) await w.job(`Bill ${i}`, 'bill', { target: usd(100) }, usd(50))
  await w.ready()
  await page.setViewportSize({ width, height })
  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page)
  await expect(menu(page)).toBeVisible()
}

test('a phone has four tabs along the bottom, and the selected one has no pill', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 390)
  await expect(menu(page).getByRole('link')).toHaveText(['Home', 'Jobs', 'Activity', 'Accounts'])
  const bar = (await menu(page).boundingBox())!
  expect(bar.y + bar.height).toBeCloseTo(844, 0)
  expect(await style(page, 'Home')).toMatchObject({ color: TEAL, fontWeight: '600', backgroundColor: 'rgba(0, 0, 0, 0)' })
  expect((await style(page, 'Jobs')).fontWeight).toBe('500')
  await expect(place(page, 'Home')).toHaveAttribute('aria-current', 'page')
  await page.getByRole('main').evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await page.locator('.columns').evaluate((e) => e.getBoundingClientRect().bottom)
  expect(last).toBeLessThanOrEqual((await menu(page).boundingBox())!.y)
})

test('a desktop has a bar along the top with Settings at the right, and it stays in view', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 1280, 600)
  await expect(menu(page)).toHaveCount(1)
  await expect(menu(page).getByRole('link')).toHaveText(['Home', 'Jobs', 'Activity', 'Accounts', 'Settings'])
  expect(await menu(page).boundingBox()).toMatchObject({ x: 0, y: 0, width: 1280 })
  const settings = (await place(page, 'Settings').boundingBox())!
  expect(settings.x + settings.width).toBeCloseTo(1240, 0)
  expect(await style(page, 'Home')).toMatchObject({ color: INK, fontWeight: '600', borderBottomColor: TEAL })
  expect((await style(page, 'Jobs')).borderBottomColor).toBe('rgba(0, 0, 0, 0)')
  expect(await page.getByRole('main').boundingBox()).toMatchObject({ x: 40, width: 1200 })
  await place(page, 'Jobs').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible()
  expect(await page.evaluate(() => (window.scrollTo(0, 200), window.scrollY))).toBeGreaterThan(0)
  expect((await menu(page).boundingBox())!.y).toBe(0)
})

for (const [width, side] of [[1280, 360], [1100, 360], [1099, 300], [900, 300]] as const) {
  test(`${width} wide has a side column of ${side}`, async ({ page, backend, person }) => {
    await open(page, { backend, person }, width)
    const [main, aside] = await page.locator('.columns > .column').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()))
    expect(aside.width).toBeCloseTo(side, 0)
    expect(aside.left - main.right).toBeCloseTo(16, 0)
  })
}

test('899 wide is still one column with tabs at the bottom', async ({ page, backend, person }) => {
  await open(page, { backend, person }, 899)
  const [main, aside] = await page.locator('.columns > .column').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()))
  expect(aside.left).toBe(main.left)
  expect(aside.top).toBeGreaterThanOrEqual(main.bottom)
  await expect(menu(page).getByRole('link')).toHaveCount(4)
})

for (const width of [320, 390, 900, 1280]) {
  test(`every place can be pressed and read at ${width} wide, at both sizes of text`, async ({ page, backend, person }) => {
    await open(page, { backend, person }, width)
    expect(await faults(page)).toEqual([])
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
    await page.reload()
    await expect(menu(page)).toBeVisible()
    // The screens themselves are checked at this size once they are redrawn.
    const small = await menu(page).getByRole('link').evaluateAll((all) =>
      all.filter((e) => e.clientWidth < 44 || e.clientHeight < 44 || e.scrollWidth > e.clientWidth).map((e) => e.textContent),
    )
    expect(small).toEqual([])
  })
}
```

- [ ] **Step 2: Make `faults` read the bar's words.** In `tests/e2e/faults.ts` add `nav a` to the list of the loop that finds words cut in two (line 39 today, the one with `.lead, .title`). Leave the targets as they are.

- [ ] **Step 3: Write the failing unit tests.** In `tests/web/css.test.ts`, in "loads what is general before what is for one part", add `expect(at('shell')).toBeLessThan(at('money'))`. Create `tests/web/useIsWide.test.ts`:

```ts
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useIsWide } from '../../web/src/lib/useIsWide.js'

it('is the phone order where there is no window to measure', () => {
  const Probe = () => (useIsWide() ? 'wide' : 'phone')
  expect(renderToStaticMarkup(createElement(Probe))).toBe('phone')
})
```

- [ ] **Step 4: Run them and see them fail.** `npx vitest run tests/web/useIsWide.test.ts tests/web/css.test.ts` fails because the module does not exist and `shell.css` comes after `money.css`. `npx playwright test tests/e2e/shell.spec.ts` fails on the pill's background, on the desktop bar's width (the rail is 200 wide) and on `.columns`, which matches nothing.

- [ ] **Step 5: Write `useIsWide`** in `web/src/lib/useIsWide.ts`, in the shape of `web/src/lib/useOnline.ts`: `useSyncExternalStore(subscribe, getSnapshot, () => false)`. The query is the constant `'(min-width: 56.25em)'`. `subscribe` adds and removes a `change` listener on `window.matchMedia(query)`, and the snapshot is its `.matches`. Call `matchMedia` inside those functions, never when the file loads. The third argument is needed: without it, `renderToStaticMarkup` in `tests/web/screens.test.ts` throws on any screen that uses the hook. Doc comment: "Whether the screen is wide enough for two columns. For when the order or a size differs, not for hiding things: css does that."

- [ ] **Step 6: Change the markup.**
  - `Shell.tsx:34`: `'tab rail-only'` becomes `'tab bar-only'`. The comment on line 24 becomes `/** Four tabs along the bottom of a phone, or a bar along the top from 900 wide. */`. The tabs, icons, brand and banner stay as they are.
  - `Home.tsx:42` `className="home"` becomes `"columns"`; line 43 `"home-main"` becomes `"column home-main"`; line 69 `"home-side"` becomes `"column"`.

- [ ] **Step 7: Write the css.**

  In `theme.css`, move `shell.css` to just before `money.css`.

  In `base.css`, replacing today's `.page` rule. `.narrow` must come after `.page`:

```css
.page { display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: 12px; max-width: 75rem; padding: 12px 14px 24px; }
.columns, .column { display: grid; align-content: start; grid-template-columns: minmax(0, 1fr); gap: 12px; }
@media (min-width: 56.25em) {
  .page { width: calc(100% - 48px); margin: 0 auto; padding: 20px 0 32px; gap: 16px; }
  .columns { grid-template-columns: minmax(0, 1fr) 18.75rem; gap: 16px; }
  .column { gap: 16px; }
}
@media (min-width: 68.75em) {
  .columns { grid-template-columns: minmax(0, 1fr) 22.5rem; }
}
.narrow { max-width: 45rem; margin-inline: auto; }
.narrow:not(.page) { width: 100%; }
/* Two classes, so that no part's own display wins over them. */
@media (min-width: 56.25em) { .page .phone-only { display: none; } }
@media (max-width: 56.1875em) { .page .wide-only { display: none; } }
```

  `.title` stays as Task 2 left it, 1.25rem. Its 1.5rem from 56.25em moves here from `wide.css`.

  In `shell.css`, replacing every `.shell`, `nav` and `.tab` rule:

| Part | Phone | From 56.25em |
|---|---|---|
| `html` | | `scroll-padding-top: 4.75rem`, so that the bar never covers what has focus |
| `.shell .page` | `padding-bottom: calc(5.5rem + env(safe-area-inset-bottom))` | `padding-bottom: 32px` |
| `nav` | fixed to the bottom, `z-index: 1`, grid of 4 equal columns, no gap, `padding: 6px 6px max(16px, env(safe-area-inset-bottom))`, `--card`, 1px `--edge` line on top | `position: sticky; inset: 0 auto auto`, flex, wrapping, `align-items: center`, `gap: 0 32px`, `padding: 0 max(24px, calc((100% - 75rem) / 2))`, no top line, 1px `--edge` line below |
| `nav .brand` | hidden | shown, `--ink`, 1.125rem, 600, `margin-right: 12px` |
| `nav .bar-only` | hidden | flex, `margin-left: auto` |
| `.tab` | grid, centred, `gap: 3px`, `min-height: 46px`, `min-width: 0`, `min(0.75rem, 4.4vw)`, 500, `--muted`, no underline | flex, centred, `min-width: 44px`, `min-height: 60px`, 1rem, 2px see-through border at the top and at the bottom |
| `.tab .icon` | shown | hidden |
| `.tab[aria-current]` | `--action-text`, 600, no background | `--ink`, 600, `border-bottom-color: var(--action)` |

  In `money.css`, take `.home`, `.home-main` and `.home-side` out of the list they share with `.job`, and delete the `.wide-only` rule with its media query; `.home-main > .button { width: 100% }` stays. Delete the ten selectors listed under Files from `wide.css`. Then run `grep -rn "var(--selected)" web/src`: it finds nothing, so delete `--selected` from `tokens.css`, both themes.

- [ ] **Step 8: Run.** `npx vitest run tests/web/useIsWide.test.ts tests/web/css.test.ts` and `npx playwright test tests/e2e/shell.spec.ts` pass on both projects. Then `npm run typecheck && npm test && npm run build && npx playwright test`: all pass. No existing assertion changes, because the tests find the menu by role. `activity.spec.ts:134` (two purchases above the tabs) and `accounts.spec.ts:77` (`aria-current`) are the two to look at first if something fails.

- [ ] **Step 9: Commit.**

```bash
git add web/src tests && git commit -m "Move the places to a bar along the top, and set the page widths

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4b: Notices under the title

**Files:**
- Create: `web/src/lib/notices.ts`, `web/src/ui/Notices.tsx`, `tests/e2e/notices.spec.ts`
- Modify: `web/src/App.tsx:125-216`, `web/src/ui/Shell.tsx:25,43`, `web/src/screens/Setup.tsx:30,56`, `web/src/screens/CheckIn.tsx:22,41,46,52`, `web/src/screens/checkin/{CheckinTop,CheckinSteps,CheckinWait,CheckinDone}.tsx` (the `notice` prop goes from all of these)
- Modify, to place `<Notices />`: every file in the table of Step 4
- Test: `tests/e2e/fixtures.ts:165` (comment)

**Interfaces:**
- Consumes: `DataNotice`, `SaveNotice`, `TimezoneNotice`, unchanged.
- Produces: `NoticeContext: React.Context<ReactNode>` in `lib/notices.ts`; `<Notices />`, no props. Every signed-in screen, setup step and check-in step places `<Notices />` once, straight after its title row, or after the lead when the lead comes straight after the title. `Shell({ route, children })`, `Setup({ kept })`, `CheckIn({ ticks })`, `CheckinTop({ step, of })`.

No word and no css changes. "Back to your check-in" stays above the title. Nothing goes on the front page, consent or the legal pages.

- [ ] **Step 1: Write the failing tests.** Create `tests/e2e/notices.spec.ts`:

```ts
import type { Page } from '@playwright/test'
import { DAY0, test } from './clock.js'
import { expect, heading, notices, signIn } from './fixtures.js'
import { usd, World } from './world.js'

/** Changes screen without loading the page, which can't be done offline. */
const go = (page: Page, path: string) =>
  page.evaluate((to) => {
    window.history.pushState(null, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)

const places = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect()
    const all = [...document.querySelectorAll('.notices[role=status]')]
    const notice = box(all[0]!)
    const rest = [...document.querySelectorAll('main .card, main .money-map')].map(box).filter((r) => r.width > 0)
    return { count: all.length, isUnderTitle: notice.top >= box(document.querySelector('h1')!).bottom, isAboveTheRest: rest.every((r) => r.top >= notice.bottom) }
  })
const RIGHT = { count: 1, isUnderTitle: true, isAboveTheRest: true }

test('a notice stands under the title and above the first panel, on every screen', async ({ page, backend, person, clock, network }) => {
  const w = new World({ backend, person })
  w.today = DAY0
  await w.account('Everyday', 'checking', usd(1000))
  const rent = await w.job('Rent', 'bill', { target: usd(500) }, usd(400))
  const [bought] = await w.spend('Rent', usd(12))
  await w.ready()
  await clock.to('2027-01-10T18:00:00Z', w)
  await signIn(page)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  // The code for this one is fetched when first wanted.
  await go(page, '/activity/import')
  await expect(heading(page, 'Import a bank file')).toBeVisible()
  await go(page, '/')
  // There before it has anything to say, so that a change in it is read out.
  await expect(notices(page)).toHaveText('')
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  // Home's title may stand in its first panel, so only what follows is checked.
  expect(await places(page)).toMatchObject({ count: 1, isAboveTheRest: true })

  const paths = [
    '/give', '/suggestions', '/jobs', `/jobs/${rent}`, '/jobs/00000000-0000-4000-8000-000000000000', '/activity', `/activity/${bought}`,
    '/activity/00000000-0000-4000-8000-000000000000', '/activity/check', '/activity/import', '/activity/imports', '/activity/rules', '/accounts',
    '/settings', '/settings/ai-log', '/settings/delete-account', '/check-in',
  ]
  for (const path of paths) {
    await go(page, path)
    await expect(page.getByRole('heading', { level: 1 }), path).toBeFocused()
    await expect(notices(page), path).toContainText("You're offline.")
    expect(await places(page), path).toEqual(RIGHT)
  }
  await expect(heading(page, 'Catch up with your bank')).toBeVisible()
})

test('in setup too, and in its settings', async ({ page, network }) => {
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  expect(await places(page)).toEqual(RIGHT)
  await go(page, '/settings')
  await expect(heading(page, 'Settings')).toBeFocused()
  expect(await places(page)).toEqual(RIGHT)
})
```

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/notices.spec.ts`. Expect both to fail with `isUnderTitle: false`, the first at `/give`.

- [ ] **Step 3: Write the two files.** `lib/notices.ts` is `export const NoticeContext = createContext<ReactNode>(null)`, with the comment "What the app itself has to say, drawn by each screen under its title." `ui/Notices.tsx`:

```tsx
/** Always there while its screen is, even with nothing to say, so that a change in it is read out. */
export const Notices = () => (
  <div role="status" className="notices">
    {useContext(NoticeContext)}
  </div>
)
```

  In `App.tsx`:
  - The loaded app is wrapped in `<NoticeContext value={...}>` inside `AppContext`. The value holds `DataNotice`, `saveNotices`, then `<TimezoneNotice />` only when `isSetUp && route !== '/check-in' && route !== '/settings'`. The comment on line 192 moves with that condition. The function `notices`, `notice` and every `notice` prop go, with `{notice}` on line 181.
  - When loading failed, the `main` is wrapped in `<NoticeContext value={saveNotices}>`, lines 137-139 go, and `<Notices />` follows `<Title>Something went wrong</Title>`.

  `fixtures.ts:165` becomes `/** What the app says under the title of every screen. A screen can have words of its own about what was just saved. */`.

- [ ] **Step 4: Place it.** Once in each row, always before `Said`, `DidDo` and any other status:

| Right after | In |
|---|---|
| `.title-row` | `Home`, `Jobs`, `Accounts`, `Activity`, `Imports` |
| `<Title>` | `Give`, `Check`, `Settings` (`Settings` and `AccountOnly`), `AiLog`, `JobPage` (`JobDetails`), `TxnPage` (`TxnDetails`), `ui/PartMissing`, `setup/GiveJobsStep`, `checkin/ConfirmStep`, `AssignStep`, `ReviewStep`, `PromiseStep`, `CheckinDone` |
| the `.lead` under the title | `JobPage` and `TxnPage` when it isn't there, `AiSuggestions`, `Rules`, `DeleteAccount`, `setup/AccountsStep`, `JobsStep`, `DayStep`, `checkin/CatchUpStep`, `CoverStep`, `CheckinWait` |

  In `ImportFile`, `Page` takes `lead: string` and draws `<p className="lead">{lead}</p>` and `<Notices />` after its title; both calls pass their lead that way.

- [ ] **Step 5: Run.** `npx playwright test tests/e2e/notices.spec.ts` passes on both projects. Then `npm run typecheck && npm test && npm run build && npx playwright test`: all pass, with no other test changed. `daily.spec.ts:343` takes the first status on Accounts, which is why the notice comes before `Said`. `said.spec.ts:122` checks that focus survives closing notices one by one. `grep -rn "notice={" web/src` finds nothing.

- [ ] **Step 6: Commit.**

```bash
git add web/src tests && git commit -m "Show the app's own notices under the title

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5: The money map

**Files:**
- Modify: `web/src/lib/blockLayout.ts` (whole file), `web/src/ui/MoneyMap.tsx` (whole file), `web/src/ui/GiveMoney.tsx:20`, `web/src/screens/Landing.tsx:90`
- Create: `web/src/lib/mapKey.ts`, `web/src/ui/KindDot.tsx`, `tests/web/mapKey.test.ts`, `tests/e2e/map.spec.ts`
- Modify: `web/src/styles/map.css` (all), `web/src/styles/money.css` (`.undrawn a` moves to `map.css`), `web/src/styles/lists.css` (`.dot`). Nothing of the map is in `wide.css` or the other short-lived files.
- Test: `tests/web/blockLayout.test.ts` (whole file), `tests/e2e/noMoney.spec.ts:27`, `tests/e2e/faults.ts:12,39`
- Reference, to read and never import: `docs/design/clean-look/map-layout.ts`

**Interfaces:**
- Consumes: `useIsWide()` (Task 4a); the `--*-tint`, `--bill`, `--spending`, `--goal`, `--hatch`, `--edge`, `--card`, `--ink`, `--muted` tokens (Task 3a); `formatCents`.
- Produces, in `lib/blockLayout.ts`:
  - `interface BlockItem` unchanged
  - `interface Block extends BlockItem { x; y; width; height: number; said: { padding: number; cut: boolean } | null; radius: number }`
  - `layoutBlocks(given: BlockItem[], size: { width: number; height: number }, freeAmount?: boolean): { blocks: Block[]; unsaid: BlockItem[] }`
  - `type MapPlace = 'home' | 'give' | 'front'`
  - `mapHeight(place: MapPlace, width: number, count: number, isWide: boolean): number`
  - `textWidth(text: string): number`, `GAP = 3`
- Produces: `mapKey(items: BlockItem[], blocks: Block[]): { kind: 'bill' | 'spending' | 'goal' | 'free'; name: string }[]`; `<KindDot kind={Job['kind']} />`; `<MoneyMap items overspent? place? jobsLink? />`.
- Removes: `LABEL_LINE`, `Block.labelSize`, `Block.amountSize`, `Block.padding`, `Block.cut`, `undrawn` in the result, "N others", the `compact` prop. The css class `.undrawn` stays.

All sizes here are sixteenths of a rem, as today: pixels at the usual text size. `lib/moneyBlocks.ts` does not change, and neither do Home's or setup's calls: Home takes the default `place`, and setup and the check-in go through `GiveMoney`. On these the free block shows no amount, because the sentence with it is right beside the map.

- [ ] **Step 1: Rewrite `tests/web/blockLayout.test.ts`.** Every test in it reads something that goes, so each is replaced:

| Today | Now |
|---|---|
| line 10, "4 others" | "draws every job" |
| line 23, `b.cut` | the same case, reading `b.said` |
| line 29, `undrawn` | same amounts, reading `unsaid` |
| line 35, free money in `undrawn` | the free money is in neither list |
| line 41, `{ blocks: [], undrawn: [] }` | `{ blocks: [], unsaid: [] }` |
| line 45, area equals the exact share, label at least 13 | the property test below |
| "leaves enough room for the widest signs of the font", from Task 2 | the test of `textWidth` below |

```ts
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { formatCents } from '../../core/src/money.js'
import { GAP, layoutBlocks, mapHeight, textWidth, type Block, type BlockItem } from '../../web/src/lib/blockLayout.js'

const item = (label: string, amount: number, kind: BlockItem['kind'] = 'spending'): BlockItem => ({ id: label, label, amount, kind })
/** 322 by 230, with the gap that hangs over the edge. */
const PHONE = { width: 325, height: 233 }
const labels = (items: BlockItem[]) => items.map((i) => i.label)
const share = (b: Block, { width, height }: { width: number; height: number }) => (b.width * b.height) / (width * height)

describe('layoutBlocks', () => {
  it('draws every job, and lists the ones without words, largest first', () => {
    const { blocks, unsaid } = layoutBlocks(
      [
        item('Electric', 6_000, 'bill'), item('Emergency fund', 620_000, 'goal'), item('Rent', 165_000, 'bill'), item('Trip to Lisbon', 140_000, 'goal'),
        item('Groceries', 26_305), item('Gas', 10_770), item('No job yet', 382_188, 'free'),
      ],
      PHONE,
    )
    expect(labels(blocks)).toEqual(['Emergency fund', 'No job yet', 'Rent', 'Trip to Lisbon', 'Groceries', 'Gas', 'Electric'])
    expect(labels(blocks.filter((b) => b.said))).toEqual(['Emergency fund', 'No job yet', 'Rent', 'Trip to Lisbon'])
    expect(labels(unsaid)).toEqual(['Groceries', 'Gas', 'Electric'])
  })

  it('cuts a long name rather than leave out words that have room for the amount', () => {
    const { blocks, unsaid } = layoutBlocks([item('Rent or mortgage', 140_000, 'bill'), item('No job yet', 494_300, 'free')], { width: 364, height: 220 })
    expect(blocks.map((b) => [b.label, b.said?.cut])).toEqual([['No job yet', false], ['Rent or mortgage', true]])
    expect(unsaid).toEqual([])
  })

  it('leaves out what would be under 4 wide, and still names it', () => {
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 10), item('Fun', 5)], PHONE)
    expect(labels(blocks)).toEqual(['Fund'])
    expect(labels(unsaid)).toEqual(['Gas', 'Fun'])
  })

  it('draws tiny jobs once enough of them stand side by side', () => {
    const tiny = [70, 60, 50, 40, 30, 20, 10].map((amount) => item(`Job ${amount}`, amount))
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), ...tiny], PHONE)
    expect(blocks).toHaveLength(8)
    expect(labels(unsaid)).toEqual(labels(tiny))
    for (const b of blocks.slice(1)) expect(share(b, PHONE)).toBeCloseTo(0.004, 6)
  })

  it('never puts the free money among the ones without words', () => {
    const { blocks, unsaid } = layoutBlocks([item('Fund', 1_000_000), item('Gas', 9_000), item('No job yet', 10, 'free')], PHONE)
    expect(labels(blocks)).toEqual(['Fund'])
    expect(labels(unsaid)).toEqual(['Gas'])
  })

  it('needs room for the free amount only where it is shown', () => {
    // A fifth of the map: 62 wide, where the name fits on three lines and $100,000.25 on none.
    const given = [item('Fund', 40_000_100, 'goal'), item('No job yet', 10_000_025, 'free')]
    const free = (shown: boolean) => layoutBlocks(given, PHONE, shown).blocks.find((b) => b.kind === 'free')!
    expect(free(false).said).toEqual({ padding: 10, cut: false })
    expect(free(true).said).toBeNull()
  })

  it('keeps at least half the map for true shares however many jobs there are', () => {
    const many = Array.from({ length: 299 }, (_, i) => item(`Job ${i}`, 1))
    const { blocks } = layoutBlocks([item('Fund', 100_000_000), ...many], PHONE)
    expect(share(blocks[0]!, PHONE)).toBeGreaterThan(0.5)
  })

  it('has nothing to draw without money', () => {
    expect(layoutBlocks([], PHONE)).toEqual({ blocks: [], unsaid: [] })
  })

  it('fills the map, in proportion above the smallest size, with every block wide enough to see', () => {
    const rows = fc.array(fc.tuple(fc.string({ minLength: 1, maxLength: 40 }), fc.integer({ min: 1, max: 1e8 })), { minLength: 1, maxLength: 40 })
    const heights = fc.constantFrom(192, 216, 230, 264, 300, 380)
    fc.assert(
      fc.property(rows, fc.integer({ min: 120, max: 1200 }), heights, fc.boolean(), (rows, width, height, freeAmount) => {
        const given = rows.map(([label, amount], i) => ({ ...item(label, amount), id: String(i), kind: i === 0 ? ('free' as const) : ('bill' as const) }))
        const { blocks, unsaid } = layoutBlocks(given, { width, height }, freeAmount)
        const left = given.filter((i) => !blocks.some((b) => b.id === i.id))
        const said = new Set(blocks.filter((b) => b.said).map((b) => b.id))

        // Every amount is a block with words, or is named under the map. Only the free money can be neither.
        expect(blocks.length + left.length).toBe(given.length)
        expect(unsaid.map((i) => i.id).toSorted()).toEqual(given.filter((i) => i.kind !== 'free' && !said.has(i.id)).map((i) => i.id).toSorted())
        expect(unsaid.map((i) => i.amount)).toEqual(unsaid.map((i) => i.amount).toSorted((a, b) => b - a))
        // What is left out is never larger than something drawn.
        expect(Math.max(0, ...left.map((i) => i.amount))).toBeLessThanOrEqual(Math.min(...blocks.map((b) => b.amount)))

        // The largest is never raised, so it gives the scale. The others are at that scale, or at exactly 0.4%.
        const perCent = share(blocks[0]!, { width, height }) / blocks[0]!.amount
        expect(blocks.reduce((sum, b) => sum + share(b, { width, height }), 0)).toBeCloseTo(1, 6)
        for (const b of blocks) {
          expect(share(b, { width, height })).toBeCloseTo(Math.max(0.004, b.amount * perCent), 6)
          expect(Math.min(b.width, b.height) - GAP).toBeGreaterThanOrEqual(4)
          expect(b.x).toBeGreaterThanOrEqual(-0.01)
          expect(b.y).toBeGreaterThanOrEqual(-0.01)
          expect(b.x + b.width).toBeLessThanOrEqual(width + 0.01)
          expect(b.y + b.height).toBeLessThanOrEqual(height + 0.01)
          if (!b.said) continue
          const room = b.width - GAP - 2 * b.said.padding
          if (b.kind !== 'free' || freeAmount) expect(textWidth(formatCents(b.amount))).toBeLessThanOrEqual(room)
          if (b.said.cut) {
            expect(b.kind).not.toBe('free')
            expect(room).toBeGreaterThanOrEqual(56)
          }
        }
      }),
    )
  })
})

it('allows for the two widest letters that are easy to miss', () => {
  expect(textWidth('#')).toBeCloseTo(0.72 * 14)
  expect(textWidth('Q')).toBeCloseTo(0.8 * 14)
})

it.each([
  ['home', 362, 10, false, 230], ['home', 362, 11, false, 300],
  ['home', 600, 10, false, 230], ['home', 601, 10, true, 216], ['home', 824, 11, true, 264],
  ['give', 362, 7, false, 192], ['give', 362, 11, false, 192], ['give', 680, 7, true, 216], ['give', 680, 11, true, 264],
  ['front', 362, 4, false, 230], ['front', 800, 4, false, 216], ['front', 560, 4, true, 380],
] as const)('on %s, %i wide with %i amounts, the map has the height the design gives it', (place, width, count, isWide, height) => {
  expect(mapHeight(place, width, count, isWide)).toBe(height)
})
```

- [ ] **Step 2: Write `tests/web/mapKey.test.ts`.**

```ts
import { expect, it } from 'vitest'
import { layoutBlocks, type BlockItem } from '../../web/src/lib/blockLayout.js'
import { mapKey } from '../../web/src/lib/mapKey.js'

const item = (label: string, amount: number, kind: BlockItem['kind']): BlockItem => ({ id: label, label, amount, kind })
const names = (items: BlockItem[]) => mapKey(items, layoutBlocks(items, { width: 325, height: 233 }).blocks).map((k) => k.name)
const FUND = item('House deposit', 8_640_000, 'goal')

it('names only the kinds on the map, in one order', () => {
  expect(names([item('Trip', 900, 'goal'), item('Gas', 800, 'spending'), item('Rent', 700, 'bill')])).toEqual(['Bills', 'Spending', 'Goals'])
  expect(names([item('Rent', 700, 'bill')])).toEqual(['Bills'])
  expect(names([item('Trip', 900, 'goal'), item('Visa debt', 800, 'debt')])).toEqual(['Goals and debt'])
})

it('names the free money only when its block has no room for words, or is not drawn', () => {
  expect(names([item('Rent', 700, 'bill'), item('No job yet', 700, 'free')])).toEqual(['Bills'])
  const small = [item('Rent', 165_000, 'bill'), item('Trip', 140_000, 'goal'), item('No job yet', 41_206, 'free'), item('Gas', 10_770, 'spending')]
  expect(names([FUND, ...small])).toEqual(['Bills', 'Spending', 'Goals', 'No job yet'])
  expect(names([FUND, item('No job yet', 5, 'free')])).toEqual(['Goals', 'No job yet'])
})
```

- [ ] **Step 3: Write `tests/e2e/map.spec.ts`,** and change `noMoney.spec.ts:27` from `toHaveText('No job yet$50')` to `toHaveText('No job yet')` (line 26 still checks `$50` in the heading).

```ts
import type { Page } from '@playwright/test'
import { faults } from './faults.js'
import { expect, signIn, test } from './fixtures.js'
import { usd, World, type Where } from './world.js'

const tall = async (page: Page) => Math.round((await page.locator('.blocks').boundingBox())!.height)
const key = (page: Page) => page.locator('.key li')

async function open(page: Page, where: Where, first: [string, number], free: number) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(first[1] + 1650 + 1400 + 263.05 + 107.7 + 60 + free))
  await w.job(first[0], 'goal', {}, usd(first[1]))
  await w.job('Rent', 'bill', {}, usd(1650))
  await w.job('Trip to Lisbon', 'goal', {}, usd(1400))
  await w.job('Groceries', 'spending', {}, usd(263.05))
  await w.job('Gas', 'spending', {}, usd(107.7))
  await w.job('Electric', 'bill', {}, usd(60))
  await w.ready()
  await signIn(page)
  await expect(page.locator('.block').first()).toBeVisible()
}

test('every job is a block, and the ones too small for words are named under the map', async ({ page, backend, person }, { project }) => {
  await open(page, { backend, person }, ['Emergency fund', 6200], 3821.88)
  await expect(page.locator('.block')).toHaveCount(7)
  // Its amount is in the heading.
  await expect(page.locator('.block.free')).toHaveText('No job yet')
  await expect(page.locator('.block', { hasText: 'Rent' })).toHaveText('Rent$1,650')
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals'])
  await expect(page.locator('.undrawn')).toHaveText('Too small to label: Groceries $263.05, Gas $107.70, Electric $60')
  await expect(page.getByRole('list', { name: 'Where your money is' }).getByRole('listitem')).toHaveCount(7)
  expect(await tall(page)).toBe(project.name === 'phone' ? 230 : 216)
  expect(await faults(page)).toEqual([])
  await page.goto('/give')
  await expect(page.locator('.block.free')).toHaveText('No job yet')
  await expect.poll(() => tall(page)).toBe(project.name === 'phone' ? 192 : 216)
  expect(await faults(page)).toEqual([])
})

test('one huge job leaves the others small, with the rest a link away', async ({ page, backend, person }) => {
  await open(page, { backend, person }, ['House deposit', 86_400], 412.06)
  await expect(page.locator('.block')).toHaveCount(7)
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals', 'No job yet'])
  await expect(page.locator('.undrawn')).toHaveText('Too small to label: Rent $1,650, Trip to Lisbon $1,400, Groceries $263.05, and 2 more in Jobs')
  expect(await faults(page)).toEqual([])
  await page.getByRole('link', { name: 'and 2 more in Jobs' }).click()
  await expect(page).toHaveURL(/\/jobs$/)
})

test('the front page shows the free amount, and a taller map on a desktop', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.block.free')).toHaveText('No job yet$412')
  await expect(key(page)).toHaveText(['Bills', 'Spending', 'Goals'])
  await page.setViewportSize({ width: 1280, height: 844 })
  await expect.poll(() => tall(page)).toBe(380)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => tall(page)).toBe(230)
  expect(await faults(page)).toEqual([])
})
```

- [ ] **Step 4: Teach `faults` the new parts.** In `tests/e2e/faults.ts` add `.money-map` to the list for words cut in two (line 39 today), keeping `.block` in both lists. Leave it out of the list of boxes that text may not spill from (line 12): the link under the map is 44 high with a negative margin, so it reaches below the map on purpose. The check from Task 3c for words wider than their block leaves out cut blocks; there only the name may be too wide, so its selector `.block:not(.cut) > *` becomes `.block:not(.cut) > *, .block.cut > strong`.

- [ ] **Step 5: Run and see them fail.** `npx vitest run tests/web/blockLayout.test.ts tests/web/mapKey.test.ts`: `mapHeight`, `textWidth` and `mapKey` do not exist. `npx playwright test tests/e2e/map.spec.ts tests/e2e/noMoney.spec.ts`: too few blocks, no `.key`, and `$50` still in the block.

- [ ] **Step 6: Write `lib/blockLayout.ts`.** Start from `docs/design/clean-look/map-layout.ts`, which is this file already changed, with imports as they are today and in the repo's formatting. Keep its constants: `LABEL` 14, `LINE` 1.3, `PADDINGS` 10 then 6, `GAP` 3, `RADIUS` 5, `LEAST_CUT_WIDTH` 56. Take its `linesNeeded`, `worstShape` and `squarify` unchanged. Drop the words "CHANGED" and "NEW" from its comments. Then differ from it in five ways:

  1. **Letters.** In `textWidth`, before the capitals: `Q` is 0.8 and `#` is 0.72, in place of Task 2's one line for both. Export it.
  2. **Free amount.** `wordsFor` takes `freeAmount: boolean`. The free block counts a line and a width for its amount only when it is true. Its name is never cut, with or without the amount.
  3. **Smallest size.** The reference raises each small amount to 0.4% of the plain total. That makes the total grow, so the blocks come out under 0.4%. Use this instead of its `weight`:

```ts
/** Never so many raised that they take more than half the map. This matters from 126 amounts. */
const LEAST_SHARE = 0.004

/** Largest first, in and out. The smallest are raised until each has its least share of the whole, with what was added counted in. */
function weigh(items: BlockItem[]): Weighed[] {
  const least = Math.min(LEAST_SHARE, 0.5 / items.length)
  let own = items.reduce((sum, i) => sum + i.amount, 0)
  let raised = 0
  while (raised < items.length - 1) {
    const { amount } = items[items.length - 1 - raised]!
    if (amount >= (least * own) / (1 - raised * least)) break
    own -= amount
    raised++
  }
  const floor = (least * own) / (1 - raised * least)
  return items.map((item, i) => ({ ...item, weight: i < items.length - raised ? item.amount : floor }))
}
```

  4. **4 across.** Sort the items largest first. For `kept` from all of them down to one: weigh and `squarify` the first `kept`; if any rectangle has `Math.min(width, height) - GAP < 4`, try again with one fewer; otherwise these are the blocks. The smallest goes first, so nothing left out is larger than something drawn, and the map is always full. `weight` is not in the returned blocks.
  5. **`unsaid`** is every item, drawn or not, that has no words and is not the free money, largest first.

  Add `mapHeight`. `isWide` counts only for `'front'`, which is 380 when it is true. Otherwise, wider than 600: 264 with more than 10 amounts, else 216. At 600 or less: 192 for `'give'` whatever the count, else 300 with more than 10, else 230.

- [ ] **Step 7: Write `lib/mapKey.ts` and `ui/KindDot.tsx`.** `mapKey` returns, in this order: `Bills` if a `bill` is in `blocks`; `Spending` if a `spending` is; `Goals and debt` if a `debt` is, else `Goals` if a `goal` is (both with `kind: 'goal'`); `No job yet` with `kind: 'free'` if `items` has the free money and no free block in `blocks` has words. `KindDot` returns `<i className={`dot ${kind}`} aria-hidden="true" />`.

- [ ] **Step 8: Rewrite `ui/MoneyMap.tsx`.** Keep the frame, its `ResizeObserver` measuring, `rem()`, the list for screen readers and the overspent lines. Change:
  - `compact?: boolean` becomes `place?: MapPlace`, default `'home'`. `height = mapHeight(place, width, items.length, useIsWide())`. `freeAmount` is `place === 'front'`, passed to `layoutBlocks`.
  - A block: `className` is `block ${kind}`, plus ` cut` when `said?.cut`. Style: `left`, `top`, `width - GAP`, `height - GAP`, `borderRadius: rem(b.radius)`, and `padding` only when `said`: `rem(said.padding)`, or `calc(${rem(said.padding)} - 1px)` for the free block, whose edge is 1px. Children only when `said`: `<span>{label}</span>`, then `<strong>{formatCents(amount)}</strong>` unless it is the free block and `place` isn't `'front'`. No font size or line height in the markup.
  - The key, under the frame, once `width > 0` and there are items: `<ul className="key" aria-hidden="true">`, one `<li>` each: `<KindDot kind={kind} />`, or `<i className="dot free" aria-hidden="true" />` for the free money, then the name. It is hidden from screen readers because it only explains colours.
  - The line, when `unsaid` isn't empty. The link sits in the same line, in a `div` and not a `p`, so that `faults` still measures it:

```tsx
<div className="undrawn hint">
  {/* The list above already has every one of these for screen readers. */}
  <span aria-hidden="true">
    Too small to label: {unsaid.slice(0, NAMED).map((i) => `${i.label} ${formatCents(i.amount)}`).join(', ')}
    {more > 0 && (jobsLink ? ', ' : `, and ${more} more`)}
  </span>
  {more > 0 && jobsLink && <a {...linkTo('/jobs')}>and {more} more in Jobs</a>}
</div>
```

  `GiveMoney.tsx:20`: `compact` becomes `place="give"`. `Landing.tsx:90`: `<MoneyMap items={EXAMPLE} place="front" />`.

- [ ] **Step 9: Write the css.** In `lists.css`: `.dot` is an inline block that never shrinks, 0.625rem square, 2px corners; `.dot.bill`, `.dot.spending` and `.dot.goal, .dot.debt` have `--bill`, `--spending` and `--goal`; `.dot.free` has `repeating-linear-gradient(135deg, var(--muted) 0 1px, transparent 1px 4px)` and a 1px `--muted` border. In `map.css`, replacing the old rules:
  - `.money-map`: gap 8px. `.blocks`: relative.
  - `.block`: absolute, flex column, `align-items: flex-start`, `justify-content: flex-start`, overflow hidden, `--ink`, `0.875rem`, line height 1.3, weight 500. `.block > *` has `max-width: 100%`. `.block strong`: weight 500, tabular figures.
  - `.block.cut span` keeps its three rules. Tints: `.block.bill`, `.block.spending`, and `.block.goal, .block.debt`, each its `--*-tint`.
  - `.block.free`: `--card` under `repeating-linear-gradient(135deg, var(--hatch) 0 1px, transparent 1px 8px)`, 1px `--edge` border. Its `span` and `strong` have a `--card` background, `box-shadow: 0 0 0 3px var(--card)` and 2px corners: the solid patch behind the words.
  - `.key`: flex, wrapping, `gap: 4px 16px`, `margin-top: 4px`, 0.875rem, `--muted`; its `li` is flex, centred, 6px gap.
  - `.undrawn a`: `display: inline-block; padding: 13px 0; margin: -13px 0; color: var(--action-text); font-weight: 600`.
  - The movement rule for `.block` under `prefers-reduced-motion: no-preference` stays as it is.

- [ ] **Step 10: Run.** The two unit files, then `npx playwright test tests/e2e/map.spec.ts tests/e2e/noMoney.spec.ts tests/e2e/layout.spec.ts tests/e2e/screens.spec.ts tests/e2e/daily.spec.ts`: all pass. `daily.spec.ts:659-664` (40 jobs) keeps its checks: the link's name, the line under 180 high, and 20 in the list. `grep -rnE "Too small to draw|others|LABEL_LINE|labelSize|amountSize|compact" web/src/lib/blockLayout.ts web/src/ui` finds nothing about the map. Then `npm run typecheck && npm test && npm run build && npx playwright test`.

- [ ] **Step 11: Look.** Open Home and the front page with the figures from `map.spec.ts`, light and dark, and compare with `phone-money.webp`, `hard.webp` (third phone) and `dark.webp`. The panel around the map comes in Task 7, and the front page's words in Task 11.

- [ ] **Step 12: Commit.**

```bash
git add web/src tests && git commit -m "Draw every job on the money map, in tints, with a key

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 6a: Meter, Figure, JobLine, tones and Jobs

`ui/JobTile.tsx` and its CSS stay until Task 7a, because Home still draws them.

**Files:**
- Create: `web/src/ui/Meter.tsx`, `web/src/ui/Figure.tsx`, `web/src/ui/JobLine.tsx`, `web/src/ui/Balance.tsx`, `tests/web/jobParts.test.ts`
- Modify: `web/src/lib/jobWords.ts:6-54`, `web/src/ui/Words.tsx`, `web/src/ui/Title.tsx`, `web/src/ui/JobTile.tsx:5,16` (import only), `web/src/screens/Jobs.tsx`, `web/src/screens/checkin/AssignStep.tsx:34`, `web/src/theme.css`, `web/src/styles/base.css`, `lists.css`, `money.css`
- Delete: `web/src/styles/words.css`
- Test: `tests/web/jobs.test.ts`, `tests/e2e/daily.spec.ts`, `tests/e2e/screens.spec.ts`, `tests/e2e/faults.ts`

**Interfaces:**
- Consumes: `exact` (Task 3), `KindDot` (Task 5), `useIsWide`, `.columns`, `.column` (Task 4), icons `note`, `clock`
- Produces:
  - `Words['tone']: 'warning' | 'soon' | 'note' | 'good' | 'plain'`
  - `jobWords(job: Job, s: Standing, today: string): Words`, which is `tileWords` renamed. `billWords(s: Standing): Words` keeps its signature.
  - `Meter({ level, kind }: { level: number | null; kind: Job['kind'] })`
  - `Figure({ amount, heading, children }: { amount: string; heading?: boolean; children: ReactNode })`
  - `JobLine({ job }: { job: Job })`
  - `Title({ children, className }: { children: ReactNode; className?: string })`
  - `Balance({ kind, balance }: { kind: AccountKind; balance: Cents }): ReactNode`, a fragment, so the caller owns the element
  - in `screens.spec.ts`, the list `redrawn`: screens checked at 320, 900 and 1280 wide with text twice the size

- [ ] **Step 1: Write the failing unit tests.** In `tests/web/jobs.test.ts` import `jobWords` in place of `tileWords` (lines 5 and 16), rename the block at line 19 to `what a job's status says`, and change two expectations:

```ts
// line 21
expect(say(bill())).toEqual({ text: '$100 short, due Feb 1', tone: 'soon' })
// line 27
expect(sayBill(bill())).toEqual({ text: '$100 short', tone: 'soon' })
```

Create `tests/web/jobParts.test.ts`:

```ts
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Balance } from '../../web/src/ui/Balance.js'
import { Figure } from '../../web/src/ui/Figure.js'
import { Meter } from '../../web/src/ui/Meter.js'
import { Words } from '../../web/src/ui/Words.js'

it('a meter shows how full a job is, and nothing when there is nothing to measure against', () => {
  expect(renderToStaticMarkup(createElement(Meter, { level: 42, kind: 'bill' }))).toBe('<span class="meter bill" aria-hidden="true"><i style="width:42%"></i></span>')
  expect(renderToStaticMarkup(createElement(Meter, { level: 0, kind: 'goal' }))).toContain('width:0%')
  expect(renderToStaticMarkup(createElement(Meter, { level: null, kind: 'bill' }))).toBe('')
})

it('a figure reads as one sentence, and can be the heading of the page', () => {
  expect(renderToStaticMarkup(createElement(Figure, { amount: '$60.00', children: 'in this job' }))).toBe('<p class="figure"><strong class="amount">$60.00</strong> <span>in this job</span></p>')
  expect(renderToStaticMarkup(createElement(Figure, { amount: '$600', heading: true, children: 'has no job yet' }))).toMatch(/^<h1 class="title figure" tabindex="-1"><strong class="amount">\$600<\/strong> <span>has no job yet<\/span><\/h1>$/)
})

it('every tone but the plain one comes with an icon', () => {
  const draw = (tone: 'warning' | 'soon' | 'note' | 'good' | 'plain') => renderToStaticMarkup(createElement(Words, { said: { text: 'x', tone } }))
  for (const tone of ['warning', 'soon', 'note', 'good'] as const) expect(draw(tone), tone).toContain('<svg')
  expect(draw('plain')).not.toContain('<svg')
  expect(new Set((['warning', 'soon', 'note', 'good'] as const).map((t) => draw(t).replace(/class="[^"]*"/g, ''))).size).toBe(4)
})

it('money owed is a minus to the eye and "You owe" to a screen reader', () => {
  const draw = (kind: 'card' | 'checking', balance: number) => renderToStaticMarkup(createElement(Balance, { kind, balance }))
  expect(draw('card', -50_000)).toBe('<span class="unseen">You owe $500</span><span aria-hidden="true">\u2212$500.00</span>')
  expect(draw('card', 500)).toBe('$5.00 in credit')
  expect(draw('checking', 500)).toBe('$5.00')
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/web/jobs.test.ts tests/web/jobParts.test.ts`. Expected: FAIL, `jobWords` is not exported and `Meter.js` is not found.

- [ ] **Step 3: Write the parts.**
  - `jobWords.ts`: add `soon` beside `warning`. A short bill is ``soon(`${short} short, due ${day}`)``; in `billWords`, ``soon(`${formatCents(short)} short`)``. Overspent and everything overdue stay `warning`. No other words change.
  - `Words.tsx`: icons warning `warning`, soon `clock`, note `note`, good `check`.
  - `AssignStep.tsx:34`: tone is `due < today ? 'warning' : 'soon'`.
  - `Balance.tsx`: below zero, `<span className="unseen">You owe {formatCents(-balance)}</span><span aria-hidden="true">{exact(balance)}</span>`. When `isOwed(kind) && balance > 0`, `{exact(balance)} in credit`. Otherwise `exact(balance)`. `balanceWords` stays, for sentences.
  - `words.css`: move all of it (`.words`, `.words > span`, `.words .icon`, `.words.good`, `.words.warning`, `.words.plain`) to the end of `lists.css`. Delete the file and its line in `theme.css`.
  - `lists.css`: `.words.warning` uses `--warning`; `.words.good` stays `color: inherit`; `.words.soon`, `.words.note` and `.words.plain` use `--muted`. `.meter` is a block 6px high, radius 3px, overflow hidden, track colour behind, `margin: 7px 0 6px`; its `i` is a full-height block in `--bill`, `--spending` or `--goal` (debt too). It has no transition.
  - `money.css`: `.figure` has `margin: 0`; its `.amount` is a block, `font-size: min(2.125rem, 12vw)`, line height 1.15, weight 600, letter spacing -.02em; its `span` is 1rem and weight 400.

- [ ] **Step 4: Run them.** Same command. Expected: PASS.

- [ ] **Step 5: Write the failing browser tests.** In `tests/e2e/faults.ts` add `.job-line, .figure` to the two lists of boxes (lines 12 and 39). In `tests/e2e/daily.spec.ts`:
  - line 429: `` `$20 short, ${day(due)}` `` becomes `` `$20 short, due ${day(due)}` ``
  - line 669: `.locator('.tile')` becomes `.locator('.job-line')`
  - line 672: `.locator('.tile').first()` becomes `.locator('.job-line a').first()`

  Add to `an overspent job`:

```ts
test('in Jobs has a way to cover it beside the way to open it', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.spend('Dining', usd(138))
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: /^Dining −\$38\.00 Overspent$/ })).toBeVisible()
  await expect(main.getByRole('link', { name: /^Groceries \$300\.00 of \$480 a month$/ })).toBeVisible()
  await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Spending'])
  await expect(main.getByText('$562 has no job yet')).toHaveCount(1)
  expect(await faults(page)).toEqual([])
  await main.getByRole('link', { name: 'Cover Dining' }).click()
  await expect(heading(page, 'Dining')).toBeFocused()
})
```

  At the end of the file:

```ts
test('Jobs with no jobs asks for one first, and the new job opens above everything else', async ({ page, backend, person }) => {
  const w = new World({ backend, person })
  await w.account('Everyday', 'checking', usd(500))
  await w.ready()
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs' }).click()
  await expect(button(page, 'Add a job')).toHaveClass('button')
  const give = page.getByRole('main').getByRole('link', { name: 'Give it a job' })
  await expect(give).toHaveClass('button outline')
  await button(page, 'Add a job').click()
  const form = (await page.locator('.panel').boundingBox())!
  expect(form.y + form.height).toBeLessThanOrEqual((await give.boundingBox())!.y)
})
```

  In `screens.spec.ts`, after the test at line 86:

```ts
/** Checked at every width of the design with text twice the size, too. */
const redrawn: ((w: World) => string)[] = [() => '/jobs']

for (const width of [320, 900, 1280]) {
  test(`the redrawn screens fit ${width} wide with text twice the size`, async ({ page, backend, person, clock }) => {
    const w = await world({ backend, person })
    await clock.to('2027-01-10T18:00:00Z', w)
    await page.setViewportSize({ width, height: 844 })
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
    await open(page)
    for (const path of redrawn.map((of) => of(w))) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await faults(page), path).toEqual([])
    }
  })
}
```

- [ ] **Step 6: Run them.** `npx playwright test tests/e2e/daily.spec.ts tests/e2e/screens.spec.ts`. Expected: FAIL in the `daily` tests changed or added above. The new `screens` test may pass already: it guards Step 7.

- [ ] **Step 7: Write JobLine and Jobs.**
  - `JobLine`: the link holds, in this order with real spaces between, `<strong class="job-name">`, `<span class="amount">` with `exact(available)`, `Meter`, `Words`. When overspent, a second link after it: `className="button text cover"`, `aria-label={`Cover ${job.name}`}`, text `Cover it`, same address.
  - `.job-line` CSS in `money.css`. The list is a size container (`container-type: inline-size`). The `li` is a grid and both links share its one cell. The job's link is a wrapping flex row with 12px above and below: the name (`flex: 1 1 8rem; min-width: 0; overflow-wrap: anywhere`), the amount (`flex: none; margin-left: auto`), a full-width bar, then the status. With large text the amount so goes under the name instead of cutting it. `Cover it` sits at the bottom right, 44px high, and the status beside it keeps 5.5rem free on its right. In a list under 14rem, `Cover it` drops to its own row. From 36rem the job's link is one line: columns `minmax(0, 11.875rem) minmax(0, 1fr) minmax(6.25rem, max-content) 13.75rem` for name, bar, amount and status, gap `4px 20px`, `min-height: 44px`, 8px above and below, no bar margin. Set `grid-column` on each part, so a job without a bar still lines up. Rows have no arrow.
  - `Jobs.tsx`: the title row, `Notices`, `Said`, the `New job` panel (still above everything), then `.columns`. The first column has the lead for no jobs (words unchanged) and one `.card` with a `section` per group: `h2` with a `KindDot` (`bill`, `spending`, `goal`) and a `ul` of `JobLine`. Archived is the last `section`: name, then `$45.00 still in it` or `−$38.00, overspent`, using `exact`. A 1px line in the panel's edge colour goes between sections, which have `padding: 14px 0 6px`.
  - `FreeMoney` renders once: first in the first column on a phone, in the second column when `useIsWide()`. It keeps `.free-money`. On a phone it is a line on the page, amount 1.25rem, without `.card`; drop its dashed border, background and side padding. In the second column it has `.card`, and free money is `<Figure amount={formatCents(noJobYet)}>has no job yet</Figure>`. Too much assigned and all placed keep their icon and words at both widths. The good state takes its words from `freeMoneyTitle(ledger)`, not a second copy.
  - `Add a job` is `button outline`, or `button` when there are no jobs. `Give it a job` and `Sort it out` turn `button outline` when there are no jobs or the form is open.
  - `base.css`, below 56.25em: `.title-row .button.outline` has no visible border and the action text colour, so it reads as words. `Add an account` (Task 9a) uses the same rule.
  - `wide.css` keeps `.tiles` and `.tiles.six` until 7a.

- [ ] **Step 8: Run everything.** `npx playwright test tests/e2e/daily.spec.ts tests/e2e/said.spec.ts tests/e2e/screens.spec.ts && npm run typecheck && npm test && npm run build`. Expected: PASS.

- [ ] **Step 9: Commit.**

```bash
git add web/src tests && git commit -m "Show jobs as rows, with a bar and a status

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 6b: A job's page

**Files:**
- Modify: `web/src/screens/JobPage.tsx:39-149`, `web/src/screens/job/{ArchiveJob,BillDates,JobFacts,RecentMoves}.tsx`, `web/src/ui/MoveMoney.tsx:80-103`, `web/src/styles/{money,wide}.css`
- Test: `tests/e2e/daily.spec.ts`, `tests/e2e/said.spec.ts`, `tests/e2e/screens.spec.ts`

**Interfaces:**
- Consumes: `Figure`, `Meter`, `Words`, `jobWords`, `Balance` (6a), `exact` (Task 3), `useIsWide`, `.columns`, `<Notices />` (Task 4)
- Produces: nothing new. Removes `.job`, `.job-side`, `.job-main`.

- [ ] **Step 1: Write the failing tests.** In `daily.spec.ts`, inside `moving money`:

```ts
test('opens its form straight under the job, and leaves one filled button', async ({ page, backend, person }) => {
  await everyday({ backend, person })
  await signIn(page)
  await openJob(page, 'Groceries')
  await expect(page.locator('.figure')).toHaveText('$300.00 in this job')
  await expect(button(page, 'Put money in')).toHaveClass('button')
  await expect(button(page, 'Take money out')).toHaveClass('button outline')
  await button(page, 'Put money in').click()
  await expect(button(page, 'Put money in')).toHaveClass('button outline')
  await expect(page.locator('.card:has(.figure) + .panel')).toBeVisible()
  const [from, to] = [await page.getByLabel('From', { exact: true }).boundingBox(), await page.getByLabel('To', { exact: true }).boundingBox()]
  expect(to!.y).toBeGreaterThan(from!.y + from!.height)
  expect(await faults(page)).toEqual([])
})

test('keeps what was typed when the window changes width', async ({ page, backend, person }) => {
  await everyday({ backend, person })
  await signIn(page)
  await openJob(page, 'Groceries')
  await button(page, 'Put money in').click()
  await page.getByLabel('Amount', { exact: true }).fill('12.50')
  for (const width of [1280, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('12.50')
  }
})

test('says what moved in and out with a sign', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.assign('Groceries', 'Dining', usd(20))
  await signIn(page)
  await openJob(page, 'Groceries')
  await expect(page.getByRole('listitem').filter({ hasText: 'Out to Dining' })).toContainText('−$20.00')
})
```

  In `covered only in part` (line 90), after `openJob`, add `await expect(button(page, 'Put money in')).toHaveClass('button outline')`. In `said.spec.ts`, line 177 can no longer fail once the minus is a real one, so it becomes the line below. Line 176 stays: `You owe $500` is now what a screen reader hears.

```ts
await expect(page.locator('dd [aria-hidden=true]').filter({ hasText: '\u2212$500.00' })).toHaveCount(1)
```

  In `screens.spec.ts`, add ``(w) => `/jobs/${w.jobs.Groceries!}` `` to `redrawn`.

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/daily.spec.ts tests/e2e/said.spec.ts`. Expected: FAIL, no `.figure` on the page.

- [ ] **Step 3: Write the page.**
  - Title row: the name, then `Edit` and `Archive` (outline). Neither shows for an archived job.
  - `Notices`, then the `p[role=status]`, unchanged and always in the page, with no margin while empty.
  - `.columns`, first column: a `.card` with `<Figure amount={exact(available)}>in this job</Figure>`, `Meter`, `Words` of `jobWords`, the need sentence, then the buttons. Straight after it, one slot for whichever form is open. Then the spent-goal card (still hidden while archiving), then the rest.
  - The need sentence shows only when the job is not a bill, because a bill's status already says it.
  - `Cover $X` is filled when overspent, otherwise `Put money in` is. `Take money out` is outline. While any form is open, all of them are outline.
  - `BillDates` then `JobFacts` go in the second column when `useIsWide()`, otherwise after the form slot. `RecentMoves` is last in the first column. The form slot has the same place in the tree at both widths, so nothing typed is lost.
  - `BringBack` keeps its words and quiet buttons, straight under the figure's panel.
  - `BillDates`: `Mark X as not paid` becomes `button text`. `RecentMoves`: the `h2` moves inside the card, amounts use `exact`. `JobFacts`: amounts use `exact`. The card balance is `<Balance kind={account.kind} balance={...} />`, so a fact's value becomes a `ReactNode`.
  - `MoveMoney`: `From` and `To` leave `.field-row`, so they stack at every width. `All of it` is already in the amount's field (Task 3b).
  - CSS: delete `.job`, `.job-side` and `.job-main` from `money.css`, and `.job` from `wide.css`.

- [ ] **Step 4: Run everything.** `npx playwright test tests/e2e/daily.spec.ts tests/e2e/said.spec.ts tests/e2e/screens.spec.ts tests/e2e/setup.spec.ts tests/e2e/settling.spec.ts tests/e2e/checkin.spec.ts && npm run typecheck && npm test && npm run build`. Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add web/src tests && git commit -m "Lay out a job around what it holds, with its forms under that

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 7a: Home

**Files:**
- Create: `web/src/lib/homeJobs.ts`, `web/src/lib/latestPurchases.ts`, `web/src/ui/Paid.tsx`, `web/src/screens/home/HomeJobs.tsx`, `web/src/screens/home/LatestPurchases.tsx`
- Delete: `web/src/lib/homeTiles.ts`, `web/src/ui/JobTile.tsx`
- Modify: `web/src/screens/Home.tsx`, `web/src/screens/home/{AiSuggestionsCard,ChangedPromise,CheckinCard,NextBills,PromiseCard}.tsx`, `web/src/lib/moneyBlocks.ts:17`, `web/src/styles/{ai,money,steps,wide}.css`
- Test: `tests/web/{jobs,screens,jobParts}.test.ts`, `tests/e2e/{daily,suggestions,checkin,figures,journeys,loading,settings,settling,setup,shell,timezone,screens}.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/faults.ts`

**Interfaces:**
- Consumes: `JobLine`, `Figure`, `Words` (Task 6), `KindDot` (Task 5), `exact`, `paid` (Task 3), `useIsWide`, `.columns`, `<Notices />` (Task 4)
- Produces:
  - `homeJobs(l: Ledger, today: string): { attention: Job[]; nextBills: Job[]; wide: Job[]; isPart: boolean }`
  - `latestPurchases(l: Ledger): Txn[]`
  - `Paid({ cents, strong }: { cents: Cents; strong?: boolean })`: the only way a purchase's own amount is drawn
- Removes: `homeTiles`, `JobTile`, classes `.tile*`, `.tiles`, `.level`

- [ ] **Step 1: Write the failing unit tests.** In `tests/web/jobs.test.ts` replace the import at line 7 and the test at lines 100-108 with:

```ts
describe('the jobs on Home', () => {
  const due = (id: string, dueDate: string) => job(id, { kind: 'bill', target: usd(100), dueDate, repeat: 'monthly' })
  const spent = [jobTxn('checking', 'dining', usd(-38)), jobTxn('checking', 'gone', usd(-50))]
  const jobs = [
    job('dining'), job('gone', { archived: true }), due('water', '2026-01-10'), due('rent', '2026-02-01'),
    due('phone', '2026-01-25'), due('power', '2026-02-10'), due('gas', '2026-02-12'),
  ]
  const ids = (list: Job[]) => list.map((j) => j.id)

  it('on a phone are the overspent ones, largest first, then three late or short bills by date', () => {
    const { attention, nextBills } = homeJobs(world({ jobs, txns: spent }), TODAY)
    expect(ids(attention)).toEqual(['gone', 'dining', 'water', 'phone', 'rent'])
    expect(nextBills).toEqual([])
  })

  it('on a phone are the next bills when nothing needs attention, and none without bills', () => {
    const funded = [due('rent', '2026-02-01'), due('phone', '2026-01-25')]
    const l = world({ jobs: [...funded, job('dining')], assignments: funded.map((j) => assign(null, j.id, usd(100))) })
    expect(homeJobs(l, TODAY)).toMatchObject({ attention: [], nextBills: [{ id: 'phone' }, { id: 'rent' }] })
    expect(homeJobs(world({ jobs: [job('dining')] }), TODAY)).toMatchObject({ attention: [], nextBills: [] })
  })

  it('on a desktop are all of up to eight, and an archived one that is overspent', () => {
    const { wide, isPart } = homeJobs(world({ jobs, txns: spent }), TODAY)
    expect([ids(wide), isPart]).toEqual([['gas', 'phone', 'power', 'rent', 'water', 'dining', 'gone'], false])
    const eight = Array.from({ length: 8 }, (_, i) => job(`s${i}`))
    expect(homeJobs(world({ jobs: [...eight, job('old', { archived: true })] }), TODAY).isPart).toBe(false)
    expect(homeJobs(world({ jobs: [...eight, job('s8')] }), TODAY).isPart).toBe(true)
  })

  it('from nine are the overspent, the overdue and the next three bills, short or ready', () => {
    const nine = [...jobs, due('insurance', '2026-01-22'), job('fun'), job('gifts')]
    const l = world({ jobs: nine, txns: spent, assignments: [assign(null, 'insurance', usd(100))] })
    expect(ids(homeJobs(l, TODAY).wide)).toEqual(['gone', 'dining', 'water', 'insurance', 'phone', 'rent'])
  })

  it('from nine are filled up to six with the smallest, which the map hides', () => {
    const many = [...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => job(id, { target: usd(10) })), bill(), job('gone', { archived: true })]
      .map((j, i) => ({ ...j, id: `${j.id}${i}` }))
    const l = world({ jobs: many, assignments: many.slice(0, 8).map((j, i) => assign(null, j.id, usd(i + 1))) })
    expect(ids(homeJobs(l, TODAY).wide)).toEqual(['b8', 'a0', 'b1', 'c2', 'd3', 'e4'])
  })
})

it('the latest purchases are the newest five, without money in, transfers or adjustments', () => {
  const l = world({
    txns: [
      ...Array.from({ length: 6 }, (_, i) => jobTxn('checking', null, usd(-1), { id: `p${i}`, date: `2026-01-0${i + 2}` })),
      jobTxn('checking', null, usd(9), { id: 'pay', date: '2026-01-19' }),
      jobTxn('checking', null, usd(-9), { id: 'moved', date: '2026-01-19', transferId: 't' }),
      jobTxn('checking', null, usd(-9), { id: 'fixed', date: '2026-01-19', adjustment: true }),
    ],
  })
  expect(latestPurchases(l).map((t) => t.id)).toEqual(['p5', 'p4', 'p3', 'p2', 'p1'])
})
```

  In `tests/web/jobParts.test.ts`, importing `Paid` from `../../web/src/ui/Paid.js`:

```ts
it('a purchase has no sign, and a screen reader is told which way the money went', () => {
  const draw = (cents: number, strong?: boolean) => renderToStaticMarkup(createElement(Paid, { cents, strong }))
  expect(draw(-1250)).toBe('<span class="unseen">paid </span><span class="amount">$12.50</span>')
  expect(draw(1250, true)).toBe('<span class="unseen">money in </span><strong class="amount">+$12.50</strong>')
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/web/jobs.test.ts tests/web/jobParts.test.ts`. Expected: FAIL, `homeJobs.js` and `Paid.js` are not found.

- [ ] **Step 3: Write them.** `latestPurchases` is `inNewestOrder` over rows with `amount < 0` and `hasJobs(l, t)` from core, cut to 5. `homeJobs`:

```ts
const MOST_BILLS = 3
const MOST_WHOLE = 8
const FEWEST = 6

export function homeJobs(l: Ledger, today: string) {
  const all = jobsInOrder(l.jobs).map((job) => ({ job, s: jobStanding(job, l, today) }))
  const open = all.filter(({ job }) => !job.archived)
  const overspent = all.filter(({ s }) => s.overspent).toSorted((a, b) => a.s.available - b.s.available)
  const bills = open
    .filter(({ job, s }) => job.kind === 'bill' && s.due !== null && !s.overspent)
    .toSorted((a, b) => (a.s.due! < b.s.due! ? -1 : a.s.due! > b.s.due! ? 1 : 0))
  const inState = (...states: State[]) => bills.filter(({ s }) => states.includes(s.state))

  const attention = [...overspent, ...inState('overdue', 'short').slice(0, MOST_BILLS)]
  const isPart = open.length > MOST_WHOLE
  const first = [...overspent, ...inState('overdue'), ...inState('short', 'ready').slice(0, MOST_BILLS)]
  const needs = ({ s }: (typeof all)[number]) => s.state === 'short' || s.state === 'overdue'
  const others = open
    .filter((j) => !first.includes(j))
    .toSorted((a, b) => Number(needs(b)) - Number(needs(a)) || a.s.available - b.s.available)
    .slice(0, Math.max(0, FEWEST - first.length))
  const wide = isPart ? [...first, ...others] : [...open, ...overspent.filter(({ job }) => job.archived)]
  const jobsOf = (list: typeof all) => list.map(({ job }) => job)
  return { attention: jobsOf(attention), nextBills: attention.length > 0 ? [] : jobsOf(bills.slice(0, MOST_BILLS)), wide: jobsOf(wide), isPart }
}
```

  `Paid.tsx`:

```tsx
/** What a purchase came to, or money in. No sign means paid, which a screen reader is told in words. */
export function Paid({ cents, strong }: { cents: Cents; strong?: boolean }) {
  const Amount = strong ? 'strong' : 'span'
  return (
    <>
      <span className="unseen">{cents < 0 ? 'paid' : 'money in'} </span>
      <Amount className="amount">{paid(cents)}</Amount>
    </>
  )
}
```

  The two are side by side, not nested: `faults` skips an amount that has an element inside it.

- [ ] **Step 4: Run them.** Same command. Expected: PASS.

- [ ] **Step 5: Change the words in the tests.** `Every dollar has a job` becomes `All your money has a job` at: `screens.test.ts:77`, `fixtures.ts:178`, `checkin.spec.ts:78,753`, `figures.spec.ts:130`, `daily.spec.ts:166,391`, `journeys.spec.ts:58`, `timezone.spec.ts:51,126,146`, `settling.spec.ts:87,201`, `loading.spec.ts:31,47,50,71,75,118`, `setup.spec.ts:32,38,47`. In `settings.spec.ts:1448` the pattern becomes `/\$0|All your money|Add your accounts/`. Leave every `Give every dollar a job` for 7b and 11b. Then:

| Where | Now |
|---|---|
| `daily.spec.ts:78` | `await expect(page.getByRole('link', { name: /^Dining −\$38\.00 Overspent$/ })).toBeVisible()` |
| `daily.spec.ts:499` | `/^Water \$0\.00 Overdue since .*, \$40 short$/` |
| `daily.spec.ts:612` | `/^Your check-in is ready/` |
| `checkin.spec.ts:46` | `/^(Your check-in is ready\|Carry on with your check-in)/` |
| `suggestions.spec.ts:60,373` | `/has (a\|\d+) suggestions?/` |
| `suggestions.spec.ts:886,888` | `/(has\|have) 2 suggestions/` |
| `suggestions.spec.ts:912` | `includes('has 200 suggestions')` |
| `suggestions.spec.ts:919` | `'Claude has 200 suggestions'` |
| `suggestions.spec.ts:951,954` | `'Claude has 130 suggestions'` |
| `screens.spec.ts:81` | comment: `Wide enough for the job rows on Home beside the side column, at this size of text too.` |
| `screens.spec.ts:86` | name: `the job rows on Home cut no word in two at the narrowest they are shown` |

  In `faults.ts` remove `.tile` from both lists of boxes and from the exception in `faint`, and the words about tiles in the comments above `faults` and above that exception.

  In `shell.spec.ts`, the test `899 wide is still one column with tabs at the bottom` measures a second column that Home no longer draws at that width. Its first three lines after `open` become `await expect(page.locator('.columns > .column')).toHaveCount(1)`. Its check of four links stays.

  In `screens.spec.ts`, add `() => '/'` to `redrawn`.

- [ ] **Step 6: Write the failing browser tests.** In `daily.spec.ts`, inside `Home`, importing `notices` from `./fixtures.js`:

```ts
const isWide = (page: Page) => page.viewportSize()!.width >= 900

test('puts a notice under the plain Home row on a phone, and above everything on a desktop', async ({ page, backend, person, network }) => {
  await everyday({ backend, person })
  await signIn(page)
  await expect(heading(page, '$600 has no job yet')).toBeVisible()
  await network.setOffline(true)
  await expect(notices(page)).toContainText("You're offline.")
  const notice = (await notices(page).boundingBox())!
  expect(notice.y + notice.height).toBeLessThanOrEqual((await page.locator('main .card').first().boundingBox())!.y)
  const row = page.getByRole('main').getByText('Home', { exact: true })
  if (isWide(page)) return expect(row).toHaveCount(0)
  const home = (await row.boundingBox())!
  expect(notice.y).toBeGreaterThanOrEqual(home.y + home.height)
})

test('shows what needs attention, and every job where there is room', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.job('Rent', 'bill', { target: usd(500), dueDate: addDays(today, 10), repeat: 'monthly' })
  await w.spend('Dining', usd(138))
  await signIn(page)
  const list = page.getByRole('region', { name: isWide(page) ? 'Jobs' : 'Needs attention' })
  await expect(list.locator('.job-line')).toHaveCount(isWide(page) ? 3 : 2)
  await expect(list).toContainText(`$500 short, due ${formatDay(addDays(today, 10), today)}`)
  await expect(list.getByRole('link', { name: 'See all jobs' })).toHaveCount(isWide(page) ? 0 : 1)
  await expect(page.getByRole('link', { name: 'Cover Dining' })).toHaveCount(1)
  expect(await faults(page)).toEqual([])
})

test('shows the next bills on a phone when nothing needs attention', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.job('Rent', 'bill', { target: usd(500), dueDate: addDays(today, 10), repeat: 'monthly' }, usd(500))
  await signIn(page)
  await expect(page.getByText('Net worth')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Needs attention' })).toHaveCount(0)
  if (isWide(page)) return expect(page.getByRole('region', { name: 'Next bills' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Next bills' }).getByRole('link', { name: /^Rent .* Ready$/ })).toBeVisible()
})

test('lists the latest purchases on a wide screen only, and not before there are any', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await signIn(page)
  await expect(page.getByText('Net worth')).toBeVisible()
  const latest = page.getByRole('region', { name: 'Latest purchases' })
  await expect(latest).toHaveCount(0)
  await w.spend('Dining', usd(12.5))
  await comeBack(page)
  await expect(page.getByText('$987.50', { exact: true })).toBeVisible()
  if (!isWide(page)) return expect(latest).toHaveCount(0)
  await expect(latest.getByRole('listitem')).toHaveCount(1)
  await expect(latest.getByRole('link', { name: /^Shop .*, Dining paid \$12\.50$/ })).toBeVisible()
  await latest.getByRole('link', { name: 'See all purchases' }).click()
  await expect(heading(page, 'Activity')).toBeFocused()
})

test('with all the money placed says so, with nothing to press', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await w.assign(null, 'Groceries', usd(600))
  await signIn(page)
  await expect(heading(page, 'All your money has a job')).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Give it a job' })).toHaveCount(0)
})
```

  In the test at line 384, after the heading that says $200 too much is assigned, add `expect(await faults(page)).toEqual([])`.

  In `suggestions.spec.ts`, replace line 78 with:

```ts
const link = page.getByRole('link', { name: /^Claude has a suggestion/ })
await expect(link).toContainText('Purchase: Corner Cafe, $12')
await expect(link).toContainText('Nothing happens until you decide.')
await link.click()
```

- [ ] **Step 7: Run them.** `npx playwright test tests/e2e/daily.spec.ts tests/e2e/suggestions.spec.ts tests/e2e/shell.spec.ts`. Expected: FAIL on the new words and regions, and on the second column at 899.

- [ ] **Step 8: Write Home.** `moneyBlocks.ts:17` returns `All your money has a job`. Home is `.columns`, with each part rendered once and placed by `useIsWide()`. The second `.column` is drawn only when that is true:

| | First column | Second column |
|---|---|---|
| Phone | figure and map, waiting, attention or next bills, net worth | |
| Desktop | figure and map, Jobs | net worth, waiting, Latest purchases |

  - Above it on a phone only, a row with `<p>Home</p>` (not a heading) and the Settings link as today. Then, at both widths, `<Notices />` and `Said`, so on a desktop notices are at the very top, above the first panel.
  - **Figure panel.** Free money: `<Figure heading amount={formatCents(noJobYet)}>has no job yet</Figure>`, `Give it a job` (filled) at its right, wrapping under it when narrow, then the map. All placed: the check icon and `<Title>`. No money: `<Title>` only, no map. In every state the words are those of `freeMoneyTitle`.
  - **Too much assigned.** One panel: the red `warning` icon and `<Title>`, today's `TooMuch` sentences unchanged, then `Suggestions`. The map is a panel of its own below.
  - **Waiting.** One `.card`, its parts with lines between, in this order: check-in, AI suggestions, promise, changed promise. The last two lose their own `.card`. The promise keeps its `section`, label, words and `.parts`; `.parts` gains `margin: 8px 0 6px` and is otherwise as Task 3a left it. The changed promise keeps `role="note"`, its words and its seven days.
  - **Check-in row.** `Your check-in is ready` over `About 3 minutes`; or `Carry on with your check-in`; or `Next check-in` and the day, each in its own element. All link to `/check-in`, with the `next` icon.
  - **AI row.** One suggestion: `{name} has a suggestion`, then what it is, then `Nothing happens until you decide.` Several from one AI: `{name} has 2 suggestions` and that sentence. From several AIs: `Your AIs have 2 suggestions`. Offline is unchanged. What it is comes from `toItems`, `around`, `lookAtEach`, `suggestionWords` and `headline`, as in `SuggestionCard.tsx`, in a `useMemo`, and only when there is exactly one. Leave the line out when this version can't read it.
  - **`HomeJobs`.** A `section.card` named by its `h2`. Phone: `Needs attention` with `JobLine`s, or `Next bills`, or nothing. Both have `See all jobs`, to `/jobs`, at the right of the heading. `NextBills` takes `{ bills: Job[] }`, keeps the class `bills` on its list, and each row links to the job: name, date under it, `Words` of `billWords(jobStanding(...))` at the right. Desktop: `Jobs`, or `Jobs to look at` with `See all jobs` when `isPart`; nothing when there are no jobs.
  - **Net worth.** One `.card` line, amount `exact`.
  - **`LatestPurchases`.** Rendered only when `useIsWide()` and there are any. Heading, and a link `See all` with `aria-label="See all purchases"` to `/activity`. Each row links to `/activity/<id>`: a `KindDot` when it has exactly one job, `nameOf(txn)`, then `Jan 3, Groceries` as a hint, and `<Paid cents={txn.amount} />` last, so that the link's name ends with it. No arrow. When the first of `txnWords` is not plain, the hint is the date alone and that status shows as `Words`.
  - Delete `homeTiles.ts` and `JobTile.tsx`. From `money.css` take out `.tiles`, `.tile` and every `.tile-*`, `.level` (with its `transition`), `.home-main`, `.button.start`, `.minutes`, `.net span`, and the rules that made `.bills` three cards in a row: it is now a list with lines between. From `steps.css` take out `.next-check-in`. From `wide.css` take out `.tiles` and `.tiles.six`, and from `ai.css` the `80em` block for `.tiles.six`. `.wide-only` and `.phone-only` stay for Activity (`CashFlow.tsx`, `FilterBar.tsx`), and Home no longer uses them.

- [ ] **Step 9: Run everything.** `grep -rnE 'homeTiles|JobTile|tileWords|\.tile|"level"|home-main|next-check-in|Every dollar has' web/src tests` prints nothing. Then `npm run typecheck && npm test && npm run build && npx playwright test`. Expected: PASS.

- [ ] **Step 10: Commit.**

```bash
git add -A web/src tests && git commit -m "Put free money, what is waiting and what needs attention first on Home

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 7b: Give your money jobs

**Files:**
- Modify: `web/src/screens/Give.tsx`, `web/src/screens/checkin/AssignStep.tsx:21`, `web/src/screens/setup/GiveJobsStep.tsx:12`, `web/src/ui/GiveMoney.tsx`, `web/src/ui/Suggestions.tsx`, `web/src/styles/{money,steps}.css`
- Test: `tests/e2e/{checkin,daily,journeys,layout,noMoney,said,screens,settling,setup}.spec.ts`

**Interfaces:**
- Consumes: `Figure` (6a), `KindDot` (Task 5), `exact`, icons `plus` and `minus` (Task 3), `.columns`, `<Notices />` (Task 4)
- Produces: `GiveMoney({ noJobs, jobsLink, leave }: { noJobs: ReactNode; jobsLink?: boolean; leave?: ReactNode })`. With `leave` it is laid out in `.columns`. Setup and check-in pass none and get one column.

- [ ] **Step 1: Write the failing tests.** `Give every dollar a job` becomes `Give your money jobs` at `checkin.spec.ts:16`, `daily.spec.ts:144`, `journeys.spec.ts:14`, `layout.spec.ts:40`, `noMoney.spec.ts:36`, `said.spec.ts:89`, `settling.spec.ts:185,515` and `setup.spec.ts:24,107,109`. The test at `setup.spec.ts:9` is now named `from nothing to all your money has a job`. Leave `loading.spec.ts:59` and `timezone.spec.ts:67,88`: they are the front page, which 11b changes. In `screens.spec.ts`, add `() => '/give'` to `redrawn`. In `daily.spec.ts`, in the test at line 137, after the line about Phone being short:

```ts
const row = button(page, /^Give \$65 to Phone/)
await expect(row).toHaveText(/^Phone is due .* and is \$65 short\s*\$65\.00$/)
await expect(page.getByText('Tap one to place it. Nothing moves until you do.')).toBeVisible()
expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56)
await expect(button(page, 'Place them all for me')).toHaveClass('button outline')
expect(await faults(page)).toEqual([])
```

  In the test at line 384, before the button is pressed, add `await expect(button(page, /^Take \$200 back from Trip/)).toContainText('$200.00')`.

- [ ] **Step 2: Run them.** `npx playwright test checkin daily journeys layout noMoney said screens settling setup`. Expected: FAIL on the title and the row.

- [ ] **Step 3: Write it.**
  - Title: `Give your money jobs` in `Give.tsx:14`, `AssignStep.tsx:21` and `GiveJobsStep.tsx:12`.
  - `Suggestions`: one `.card` with the heading, the hint (`Tap one to place it.` in place of `Tap a block to place it.`; the words for taking back stay), and a `.rows` list. Inside Home's and Give's red panel, `.card .card` (Task 3b) already takes its frame away. A row is `button.suggestion`, full width, at least 56px high, 8px above and below: `KindDot`, `{job.name} {suggestion.why}` (so taking back does not repeat the same first sentence on every row), `exact(amount)` in weight 600 and the action colour, then `plus`, or `minus` when taking back. The `aria-label`, focus after a tap, save errors and disabled states do not change. `Place them all for me` stays outline; `Take it all back` becomes filled.
  - `GiveMoney`: one panel with the figure and the map. Around the figure stays one `div.standing[aria-live=polite]` that is always in the page, holding `<Figure amount={formatCents(noJobYet)}>has no job yet</Figure>`, or the icon and words as today. When too much is assigned, that and `Suggestions` share the red panel and the map follows in its own.
  - With `leave`, the second column holds `Choose for yourself` and then `leave`. The rest is in the first.
  - `Give`: its `Leave $X for later` or `Back to Home` link is passed as `leave`, with today's words and classes.
  - From `steps.css` take out `.chip`, `.cards .card:has(> .suggestion)` and `.card:has(> .suggestion) > .warning`, and rewrite `.suggestion`, `.suggestion > span` and `.standing`. With large text a row wraps, so that no word or amount is cut. `Suggestions` no longer uses `.two-wide`. Its rule in `wide.css` stays for `CatchUpStep.tsx:68`, and 10b takes it out, so this task takes nothing from `wide.css`.

- [ ] **Step 4: Run everything.** `grep -rn "Give every dollar" web/src tests` finds only `Landing.tsx:66`, `loading.spec.ts:59` and `timezone.spec.ts:67,88`. Then `npm run typecheck && npm test && npm run build && npx playwright test`. Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add web/src tests && git commit -m "Show each suggestion as a row that says why, how much and which way

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 8a: The Activity list, its filters, its table, and money in and out

**Files:**
- Modify: `web/src/screens/Activity.tsx:38-122`, `web/src/screens/activity/CashFlow.tsx`, `web/src/screens/activity/FilterBar.tsx`, `web/src/ui/TxnRow.tsx`, `web/src/ui/ToCheckLink.tsx`, `web/src/ui/fields.tsx` (`TextField`, `SelectField`), `web/src/lib/txnWords.ts:23-25`, `web/src/screens/activity/TxnFacts.tsx:24`, `web/src/styles/{activity,base,wide}.css`
- Test: `tests/web/activity.test.ts`, `tests/e2e/activity.spec.ts`, `tests/e2e/faults.ts`, `tests/e2e/screens.spec.ts:17`

**Interfaces:**
- Consumes: `exact` (3c); icons `search`, `down`, `up`, `note`, and `.box` with `end` (3b); `useIsWide`, `.columns`, `.column`, `<Notices />` (4); `<KindDot>` (5); tones `note` and `soon` (6a); `Paid({ cents, strong }: { cents: Cents; strong?: boolean })` (7a).
- Produces:
  - `ToCheckLink({ asRow }: { asRow?: boolean })`: with `asRow` its class is `to-check` without `card`.
  - `CashFlow({ isWide }: { isWide: boolean })`.
  - `TextField` gains `hideLabel?: boolean`, `icon?: IconName`, `placeholder?: string`. `SelectField` gains `hideLabel?: boolean`. A hidden label has class `unseen`. The icon is the first thing inside `.box`, `end` stays the last.
  - `TxnRow` keeps its signature. Classes inside `.txn`: `txn-name`, `txn-about`, `txn-job`, `txn-comma`, `txn-account`, `txn-more`, `txn-amount`. New: `.activity-list`, `.txn-head`, `.line-links`.
  - In `tests/e2e/faults.ts`: `setTextSize(page: Page, size: 16 | 32): Promise<void>` and `faultsAtEveryWidth(page: Page): Promise<Record<number, string[]>>`.
  - Removed: `.txn-end`, `.card.txns`, `.activity`, `.activity-side`, `.activity-main`, `.flow-months`, `.bar.in`, `.bar.out`, `.phone-only`, `.wide-only`.

- [ ] **Step 1: Write the failing unit test.** Add to `tests/web/activity.test.ts`, after "says in words what each row is":

```ts
it('marks what is still to look at as a note, never as a problem', () => {
  const l = base()
  const part = txn('checking', -5, { splits: [{ jobId: 'dining', amount: -3 }, { jobId: null, amount: -2 }] })
  expect(txnWords(l, txn('checking', -5))).toEqual([{ text: 'Needs a job', tone: 'note' }])
  expect(txnWords(l, part)).toEqual([{ text: 'Part needs a job', tone: 'note' }])
  expect(txnWords(l, jobTxn('checking', 'dining', -5, { confirmed: false }))).toEqual([
    { text: 'Dining', tone: 'plain' }, { text: 'Not checked yet', tone: 'soon' },
  ])
})
```

- [ ] **Step 2: Run it.** `npx vitest run tests/web/activity.test.ts`. It fails: the tones are `warning` and `plain`.

- [ ] **Step 3: Change the tones.** In `txnWords`, "Needs a job" and "Part needs a job" get `note`, and "Not checked yet" gets `soon` (a clock, as drawn). The words stay. In `TxnFacts.tsx:24` change `said.tone === 'warning'` to `said.tone === 'note'` in the same commit. Without that, a purchase with only part of it in a job silently loses its Status line. Run the test again: it passes.

- [ ] **Step 4: Write the failing browser tests.** Add to `tests/e2e/faults.ts`:

```ts
/** The text size set in the browser. Set it before the app is opened. */
export async function setTextSize(page: Page, size: 16 | 32) {
  const browser = await page.context().newCDPSession(page)
  await browser.send('Page.setFontSizes', { fontSizes: { standard: size } })
}

/** What is wrong with the screen as it is now, at each width the design names. Nothing wrong is {}. */
export async function faultsAtEveryWidth(page: Page) {
  const all: Record<number, string[]> = {}
  for (const width of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    // The order can change with the width, a moment after it.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const found = await faults(page)
    if (found.length > 0) all[width] = found
  }
  return all
}
```

  Add to `test.describe('the list')` in `tests/e2e/activity.spec.ts`, importing both:

```ts
test('shows what was paid without a sign and money in with a plus, and says which', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
  await add(w, 'Payroll', 900)
  await signIn(page)
  await activity(page)
  await expect(row(page, 'Corner Cafe').locator('.amount')).toHaveText('$12.50')
  await expect(row(page, 'Corner Cafe')).toHaveAccessibleName(/paid\s+\$12\.50$/)
  await expect(row(page, 'Payroll').locator('.amount')).toHaveText('+$900.00')
  await expect(row(page, 'Payroll')).toHaveAccessibleName(/money in\s+\+\$900\.00$/)
  // The day is written once, however many rows it has.
  await expect(page.getByRole('heading', { level: 2, name: 'Today' })).toHaveCount(1)
  await expect(page.locator('.day')).toHaveCount(1)
})

test('says a purchase with only part of it in a job still needs one, on its own page too', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  const splits = [{ jobId: w.jobs.Dining!, amount: usd(-30) }, { jobId: null, amount: usd(-20) }]
  await addTxns(w.db, [{ accountId: w.accounts.Everyday!, date: today, amount: usd(-50), description: 'Greenleaf', merchant: 'Greenleaf', confirmed: true, counted: true, splits }], crypto.randomUUID())
  await signIn(page)
  await activity(page)
  await expect(row(page, 'Greenleaf').locator('.words.note')).toHaveText('Part needs a job')
  await openRow(page, 'Greenleaf')
  await expect(page.locator('.facts')).toContainText('Part needs a job')
})

test('is a table with a side column on a desktop, and one column on a phone', async ({ page, backend, person }, { project }) => {
  const w = await everyday({ backend, person })
  await add(w, 'Corner Cafe', -12.5)
  await signIn(page)
  await activity(page)
  const isWide = project.name === 'desktop'
  await expect(page.locator('.columns > .column')).toHaveCount(isWide ? 2 : 1)
  await expect(page.locator('.txn-head')).toBeVisible({ visible: isWide })
  for (const name of [/^Things to check/, 'Past imports', '"Always do this" rules']) await expect(page.getByRole('link', { name })).toHaveCount(1)
  // One filled button, also with the form open.
  const filled = page.locator('main .button:not(.outline, .text)')
  await expect(filled).toHaveText(['Add'])
  await button(page, 'Add').click()
  await expect(filled).toHaveText(['Add it'])
})

test('keeps the search, and the place in it, when the window is made narrow', async ({ page, backend, person }, { project }) => {
  test.skip(project.name !== 'desktop', 'a phone does not change width like this')
  const w = await everyday({ backend, person })
  await add(w, 'Corner Cafe', -12.5)
  await signIn(page)
  await activity(page)
  await page.getByLabel('Search').fill('cafe')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(button(page, 'Filters')).toBeVisible()
  await expect(page.getByLabel('Search')).toHaveValue('cafe')
  await expect(page.getByLabel('Search')).toBeFocused()
})

test('shows the whole focus ring on a row', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await add(w, 'Corner Cafe', -12.5)
  await signIn(page)
  await activity(page)
  await page.getByLabel('Search').focus()
  await page.keyboard.press('Tab')
  await row(page, 'Corner Cafe').focus()
  expect(await row(page, 'Corner Cafe').evaluate((e) => getComputedStyle(e).outlineOffset)).toBe('-2px')
})

for (const size of [16, 32] as const) {
  test(`fits every width with text of ${size}px`, async ({ page, backend, person }) => {
    const w = await everyday({ backend, person })
    await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
    await add(w, 'Greenleaf Grocery', -1234.56)
    await add(w, 'Payroll', 2150)
    await setTextSize(page, size)
    await signIn(page)
    await activity(page)
    await openFlow(page)
    expect(await faultsAtEveryWidth(page), 'Activity').toEqual({})
  })
}
```

- [ ] **Step 5: Change the existing assertions on purpose**, in `tests/e2e/activity.spec.ts`:
  - `:60` becomes `toContainText('$12.50')`, with a new line under it: `not.toContainText(/[-−]\$/)`.
  - `:99` `'In$900.00'`. `:100` and `:101` keep their text.
  - `:119` `'In$500.00'`, `:120` `'Out$1,000.00'`, `:128` `'In$0.00'`, `:129` `'Out$500.00'`.
  - `:221` `'+$250.00'`.
  - `:148` stays `'$975 in, $107.50 out'`: it is a sentence.

  In `tests/e2e/screens.spec.ts`, after line 17, add `await w.spend(null, usd(12))`, so a row that needs a job, and the link to check it, are measured at every size.

- [ ] **Step 6: Run them.** `npx playwright test tests/e2e/activity.spec.ts`. The new tests fail (no `.columns` in Activity, `-$12.50`), and so do the changed amounts.

- [ ] **Step 7: Rebuild `TxnRow`.** Inside the same `<li><a id className="txn">`, in this order:
  1. `<strong className="txn-name">`: `nameOf(txn)`.
  2. `<span className="txn-about">` holding `txn-job` (the first of `txnWords`, through `<Words>`), `<span className="txn-comma">, </span>`, and `txn-account` (`detail`, or the account's name).
  3. `<span className="txn-more">` with the other words, only when there are any.
  4. `<span className="txn-amount"><Paid cents={txn.amount} /></span>`, last, so that the link's name ends with it.

  No arrow: rows in lists of purchases have none.

  `txn-job` starts with `<KindDot>` only when `txn.transferId === null` and the row has exactly one split, whose job is in the ledger.

- [ ] **Step 8: Put the page together.** In `Activity.tsx`:
  - Title row: Import first, then Add. On a desktop Import is `button outline` and says `Import a bank file`. On a phone it is `button text` and says `<>Import<span className="unseen"> a bank file</span></>`, so its name for a screen reader, and for the tests, stays whole. Past imports and the check-in keep the whole name. Add is `button`, and `button outline` while its form is open.
  - `<Notices />` stays straight after the title row, then `DidDo`, then the Add form.
  - Below that: `<div className="columns">` with these children, always in these slots, so that `FilterBar` stays mounted when the width changes:

```tsx
<div className="column">
  {!isWide && <div className="card line-links"><ToCheckLink asRow /><CashFlow isWide={false} /></div>}
  {rows.length > 0 && <FilterBar filters={view.filters} onChange={filter} />}
  {/* the list, or "Nothing here yet"; then the status line; then Show more */}
  {!isWide && <div className="actions links">{/* the two links, as today */}</div>}
</div>
{isWide && (
  <div className="column">
    <div className="card line-links"><ToCheckLink asRow />{/* Past imports and rules: plain links, each ending in <Icon name="next" /> */}</div>
    <CashFlow isWide />
  </div>
)}
```
  - The list is `<div className="card activity-list">`, left out when nothing is found. It holds the column names, then `Days`. The names are `<div className="txn-head" aria-hidden="true"><span>Date</span><div><span>Name</span><span>Job</span><span>Account</span><span>Amount</span></div></div>`. They are hidden from screen readers because each row says it all.
  - `Days` keeps `<section className="day"><h2>` and "Today", "Yesterday". Its list is `<ul className="txns">`, without `card`.
  - The `role="status"` line keeps its words and moves under the list.

- [ ] **Step 9: `ToCheckLink`, `CashFlow`, `FilterBar`.**
  - `ToCheckLink`: its first icon becomes `note`.
  - `CashFlow`: a `<section aria-labelledby="cash-flow">`, with class `card cash-flow` when wide and `cash-flow` when not. The `h2` is `unseen` when not wide. When not wide, the `flow-line` button shows `<strong>January</strong>` (no colon), then the "in, out" sentence as a `hint`, then today's possible-transfer `hint`, and `<Icon name={open ? 'up' : 'down'} />`. What `.flow-months` held stands straight in the section, and is rendered when `isWide || open`. `Bar` loses `kind`. In and Out use `exact`. The difference is `` `${difference > 0 ? '+' : ''}${exact(difference)}` ``.
  - `FilterBar`: calls `useIsWide()`. Search has `hideLabel icon="search" placeholder="Search"`. The Filters button is rendered only when not wide. The choices are rendered when `isWide || open`, with class `filters` when wide and `filters card` when not. The three selects have `hideLabel={isWide}`: "All accounts", "All jobs" and "All months" say what each is.

- [ ] **Step 10: The css.**
  - `wide.css`: take out `.activity`, `.flow-months` and `.filters, .filters:not(.wide-only)`. Leave the rest for its own tasks.
  - `base.css`: take out the two media queries that hold `.page .phone-only` and `.page .wide-only`, with the comment above them (Task 4a put them there). First, `grep -rnE "phone-only|wide-only" web/src --include='*.tsx'` must print nothing: 7a took them out of Home, Step 9 out of here.
  - `activity.css`: take out `.activity`, `.activity-side` and `.activity-main` (from the first list of selectors), every `.day`, `.txn` and `.txn-end` rule, `.card.txns`, `.filters:not(.wide-only)`, `.flow-months:not(.wide-only)`, both `.flow-line .icon` rotations, `.bar.in`, `.bar.out`, and the old `.track`, `.bar` and `.to-check > .icon:first-child`. Keep `.txns` and `.txns > li`. `.flow-months p > .button.text` becomes `.cash-flow p > .button.text`, and `.flow-months > .button.text` becomes `.cash-flow > .button.text`. `.flow-line .icon` keeps `flex: none`. `.filters` is `display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px`.

  Then add to `activity.css`:

```css
.line-links { gap: 0; padding-block: 4px; }
.line-links:empty { display: none; }
.line-links > * + * { border-top: 1px solid var(--line); }
.line-links > a { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 50px; padding: 8px 0; color: inherit; text-decoration: none; }
.to-check > .icon:first-child { color: var(--muted); }

/* Rows elsewhere (Things to check, import) fold when narrow too, but only this list becomes a table. */
.txns:not(.day *) { container-type: inline-size; }
.activity-list { container: list / inline-size; gap: 0; padding-block: 4px; }
.day, .txn-head { grid-template-columns: 4.5rem minmax(0, 1fr); gap: 0 8px; }
.day { display: grid; content-visibility: auto; contain-intrinsic-size: auto 3.75rem; }
.day + .day { border-top: 1px solid var(--line); }
.day h2 { padding-top: 11px; color: var(--muted); font-size: 0.875rem; font-weight: 400; }
.txn { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; column-gap: 12px; min-height: 56px; padding: 9px 0; color: inherit; text-decoration: none; }
.txn > *, .txn-about > * { min-width: 0; overflow-wrap: anywhere; }
.txn-name { font-weight: 400; }
.txn-about, .txn-more { color: var(--muted); font-size: 0.875rem; }
.txn-about .words { display: inline; }
.txn-about .words .icon { margin-right: 4px; vertical-align: -2px; }
.txn-amount { grid-area: 1 / 2 / span 3; align-self: center; text-align: right; white-space: nowrap; }
.txn-amount > * { display: block; }
.txn .dot, .txn-head { display: none; }
/* A long list is drawn a day at a time, and a day cuts off what is outside it. */
.day .txn:focus-visible { outline-offset: -2px; }
@container (max-width: 18rem) { .day { grid-template-columns: minmax(0, 1fr); } }
@container (max-width: 14rem) { .txn { grid-template-columns: minmax(0, 1fr); } .txn-amount { grid-area: auto; text-align: left; } }
@container list (min-width: 40rem) {
  .txn-head { display: grid; padding: 8px 0; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 0.875rem; }
  .txn-head > div, .day .txn { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2.5fr) minmax(0, 2fr) 8rem; column-gap: 12px; }
  .txn-head span:last-child { text-align: right; }
  .day .txns > li + li { border-top: 1px solid var(--line); }
  .txn-about { display: contents; }
  .txn-job { color: var(--ink); font-size: 1rem; }
  .txn-comma { display: none; }
  .txn .dot { display: inline-block; margin-right: 6px; }
  .txn-more { grid-area: 2 / 2; }
  .txn-amount { grid-area: 1 / 4; }
}
.month { container-type: inline-size; }
/* With large text an amount goes under its name, not over it. */
@container (max-width: 12rem) {
  .month dl div { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .month dd { justify-content: start; }
}
.track { flex: 1 1 3.75rem; height: 6px; border-radius: 3px; background: var(--track); }
.bar { display: block; height: 100%; min-width: 2px; border-radius: 3px; background: var(--muted); }
```
  `.filter-bar` from 56.25em is a wrapping flex row, 8px apart: `.search-row` is `flex: 2 1 11rem`, and `.filters` is a flex row at `flex: 5 1 32rem`, each select `flex: 1 1 0`, the tick `flex: none`. An icon that comes first in `.box` is in `--muted`. This page's own `56.25em` rules go at the end of `activity.css`.

- [ ] **Step 11: Run.** `npm run typecheck && npx vitest run tests/web/activity.test.ts && npx playwright test tests/e2e/activity.spec.ts tests/e2e/importing.spec.ts tests/e2e/screens.spec.ts tests/e2e/journeys.spec.ts tests/e2e/checkin.spec.ts`. All pass. Fix any fault in the css, never in the check. Compare Activity with `phone-activity.webp` and `desktop.webp`.

- [ ] **Step 12: Commit.** `git add -A web tests && git commit -m "Draw Activity as one list, with a table on a desktop

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`


### Task 8b: One purchase and its forms

**Files:**
- Modify: `web/src/screens/TxnPage.tsx`, `web/src/screens/activity/TxnFacts.tsx:41-51`, `web/src/ui/RuleOffer.tsx:32`, `web/src/styles/activity.css`
- Test: `tests/e2e/activity.spec.ts`, `tests/e2e/screens.spec.ts:30`

**Interfaces:**
- Consumes: `Panel({ title, inset, children }: { title: string; inset?: boolean; children: ReactNode })`, with `.inset` and the rules `.card .panel:not(.inset)` (3b); `exact` (3c); `.column`, `.narrow`, `<Notices />` (4); `.figure` (6a); `Paid` (7a); `setTextSize`, `faultsAtEveryWidth` (8a).
- Produces: nothing for other tasks.

- [ ] **Step 1: Write the failing tests.** Add to `test.describe('changing')` in `tests/e2e/activity.spec.ts`:

```ts
test('is the amount and the facts, and Edit takes their place until it is closed', async ({ page, backend, person }) => {
  const w = await everyday({ backend, person })
  await add(w, 'Corner Cafe', -12.5, { job: 'Dining' })
  await signIn(page)
  await activity(page)
  await openRow(page, 'Corner Cafe')
  const details = page.getByRole('region', { name: 'Details' })
  await expect(details.locator('.figure')).toHaveText('paid $12.50')
  await expect(details.locator('.facts')).toContainText('Dining $12.50')
  await expect(details.getByRole('button')).toHaveText(['Edit', 'Delete', "It's a move between my accounts"])
  expect(await faults(page)).toEqual([])

  await button(page, 'Edit').click()
  await expect(page.getByRole('heading', { name: 'Edit', exact: true })).toBeFocused()
  await expect(page.locator('.facts')).toHaveCount(0)
  for (const name of ['Delete', "It's a move between my accounts"]) await expect(button(page, name)).toBeDisabled()
  await button(page, 'Cancel').click()
  await expect(details.locator('.facts')).toBeVisible()
  for (const name of ['Delete', "It's a move between my accounts"]) await expect(button(page, name)).toBeEnabled()
  await expect(button(page, 'Edit')).toBeFocused()

  // A question opens under what it is about, in the same panel.
  await button(page, 'Delete').click()
  await expect(details.locator('.inset').getByRole('heading', { name: 'Delete' })).toBeFocused()
  await expect(details.locator('.facts')).toBeVisible()
  await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Delete it'])
  expect(await faults(page)).toEqual([])
})
```
  At the end of 8a's "fits every width" test:

```ts
await openRow(page, 'Corner Cafe')
expect(await faultsAtEveryWidth(page), 'a purchase').toEqual({})
await button(page, 'Delete').click()
expect(await faultsAtEveryWidth(page), 'the question').toEqual({})
await button(page, 'Keep it').click()
await button(page, 'Edit').click()
expect(await faultsAtEveryWidth(page), 'the form').toEqual({})
```
  In the test 'a job, then "always do this", which can be taken back', after the heading "Always put Corner Cafe in Dining?" is seen (`:304` today), add `await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Always do this'])`.
  In `tests/e2e/screens.spec.ts:30`, add one more path to the loop: `` `/activity/${(await w.load()).txns[0]!.id}` ``.

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/activity.spec.ts`. The new test fails at `.figure`, which isn't there. The other one fails because no button is filled.

- [ ] **Step 3: Rebuild `TxnPage`.**
  - Everything goes in `<div className="column narrow">`, "That isn't here" included.
  - Order: `BackLink`, `Title`, `<Notices />`, `DidDo`, `RuleOffer`, then the details, then `<ToCheckLink />` (as a panel, at the bottom as today).
  - While `panel.open === 'edit'`, `<Panel title="Edit">` with today's form stands where the details were. The Edit button is off the page, because the form's own Cancel and Save close it. Delete and the move button (or "It's not a transfer") stay in a `job-actions` under the form, disabled: in `opener`, `disabled: readOnly || panel.open === 'edit'`. `usePanel` looks for `open-edit` after the form has gone, so focus still returns to Edit.
  - Otherwise `<section className="card" aria-label="Details">` holds, in order: `<p className="figure"><Paid cents={txn.amount} strong /></p>`; `<TxnFacts>`; `<div className="job-actions">` with Edit, Delete, then "It's a move between my accounts" or "It's not a transfer", under the same conditions as today, all `button outline`; and the open question (`move`, `separate` or `delete`) as `<Panel inset title="...">` with today's titles.
  - `opener` otherwise stays: opening anything clears `done`, which also takes the rule offer away. So there are never two filled buttons.

- [ ] **Step 4: Facts and the offer.** In `TxnFacts`, both amounts use `exact(Math.abs(...))`. Labels stay ("Jobs", "Comes out of"). In `RuleOffer`, "Always do this" becomes `className="button"`. "Not now" stays words only.

- [ ] **Step 5: The css**, in `activity.css`. Nothing here is in `wide.css`. A job's link among the facts has to be 44 high without making its line taller:

```css
.facts a { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; margin-block: -11px; color: var(--action-text); }
.card > .job-actions { margin-top: 4px; }
```
  The first replaces the old `.facts a` rule.

- [ ] **Step 6: Run.** `npm run typecheck && npx playwright test tests/e2e/activity.spec.ts tests/e2e/screens.spec.ts tests/e2e/journeys.spec.ts`. All pass, with no other existing assertion changed: "Saved.", "Delete it", "Keep it", "Separate them", "Save as a transfer" and every sentence in the forms keep their words.

- [ ] **Step 7: Commit.** `git add -A web tests && git commit -m "Put a purchase, its facts and its questions in one panel

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`


### Task 8c: Things to check, import, past imports and rules

**Files:**
- Create: `web/src/ui/FigureTable.tsx`
- Modify: `web/src/screens/Check.tsx`, `web/src/screens/check/{ToCheck,CheckBill,CheckMerchant,CheckPair}.tsx`, `web/src/screens/{ImportFile,Imports,Rules}.tsx`, `web/src/screens/import/{Preview,FileSummary,PlanSummary,RowChoices,DraftRow,RefusedRows,Imported}.tsx`, `web/src/lib/signed.ts:4-5` (remove `signed`), `web/src/styles/activity.css`, `web/src/styles/lists.css`, `web/src/styles/controls.css`
- Test: `tests/e2e/importing.spec.ts`, `tests/e2e/activity.spec.ts`, `tests/e2e/faults.ts`, `tests/e2e/screens.spec.ts:22`

**Interfaces:**
- Consumes: `Panel` with `inset`, icon `note` (3b); `exact`, `paid` (3c); `.column`, `.narrow`, `<Notices />` (4); tone class `words note` (6a); `Paid` (7a); the `.txn-*` classes, `setTextSize`, `faultsAtEveryWidth` (8a). `Form` has `quiet?: boolean` today.
- Produces: in `ui/FigureTable.tsx`, `interface MovedFigure { label: string; now: Cents; after: Cents }` and `FigureTable({ title, figures }: { title: string; figures: MovedFigure[] })`, null when there are none. 9b uses both. `RefusedRows` gains `panel: PanelState<string>`, and `Imported` gains `quiet: boolean`. CSS: `.asks` (a list of questions with lines between), `.file-choice`, and `.figures` with its variant `.figures.long` (in `lists.css`).
- Removes: `signed(cents)`. `count` stays in `lib/signed.ts`.

- [ ] **Step 1: Change the existing assertions on purpose**, in `tests/e2e/importing.spec.ts`. Add beside `fact`:

```ts
/** What the account holds now, and once this is imported. */
const nowAndAfter = (page: Page, account: string) => page.getByRole('row', { name: new RegExp(`^${account} balance`) })
```
  - `:42` `'$2,150.00'`; `:43` stays.
  - `:44` `await expect(nowAndAfter(page, 'Everyday')).toHaveText('Everyday balanceNow $1,000.00After $3,054.93')`
  - `:83` the same with `'Everyday balanceNow $994.00After $3,048.93'`; `:233` with `'Everyday balanceNow $1,000.00After $993.80'`.
  - `:115` `'$100.00'`, `:123` `'$100.00'`, `:137` `'$100.00'`, `:139` `'$12.00'`, `:140` `'$100.00'`.
  - `:117` `await expect(nowAndAfter(page, 'Visa')).toHaveCount(0)`. Left as it is, it would pass without checking anything. After `:123` add `await expect(nowAndAfter(page, 'Visa')).toHaveText('Visa balanceNow −$500.00After −$600.00')`.

- [ ] **Step 2: Add the new checks.** In `importing.spec.ts`:
  - In the first test, after `:46`:

```ts
const coffee = page.locator('.txn').filter({ hasText: 'Tidepool Coffee' })
await expect(coffee).toContainText('$4.75')
await expect(coffee).toContainText('Money out')
await expect(coffee).not.toContainText(/[-−]\$/)
await expect(page.getByText('bank.csv')).toBeVisible()
```
  - In the first test, after `:63`: `expect(await faults(page)).toEqual([])`. After `:65`: `await expect(page.getByRole('listitem').locator('.inset')).toHaveCount(1)`.
  - In "a refused row is added by hand", after `:75`: `await expect(page.locator('main .button:not(.outline, .text)')).toHaveText(['Add it'])`.
  - A new test:

```ts
test('the file is chosen with a button of our own, from the keyboard too', async ({ page, backend, person }) => {
  await start(page, { backend, person })
  const input = page.getByLabel('Bank file (CSV)')
  await expect(input).toHaveAccessibleName('Bank file (CSV) Choose a file')
  await page.getByLabel('Which account is it from?').focus()
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  expect(await page.locator('.file-choice .button').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid')
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.file-choice .button').click()
  await chooser
})
```
  And, importing `setTextSize` and `faultsAtEveryWidth` from `./faults.js`:

```ts
for (const size of [16, 32] as const) {
  test(`import and what follows it fit every width with text of ${size}px`, async ({ page, backend, person }) => {
    await setTextSize(page, size)
    const w = await start(page, { backend, person })
    await setRule(w.db, { merchant: 'Corner Cafe', jobId: w.jobs.Dining! })
    await choose(page, 'Everyday', bankFile('one-bad-row'))
    await expect(page.getByRole('heading', { name: '4 new' })).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'the preview').toEqual({})
    await button(page, 'Import 4 transactions').click()
    await expect(page.getByRole('heading', { name: 'Imported 4 transactions' })).toBeVisible()
    expect(await faultsAtEveryWidth(page), 'imported').toEqual({})
    for (const path of ['/activity/check', '/activity/imports', '/activity/rules']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await faultsAtEveryWidth(page), path).toEqual({})
    }
  })
}
```
  In `faults.ts` add `.figures [role=row] > *` to the first list of boxes, the one that starts with `.card` (line 12 today).
  In `activity.spec.ts`, in "a repeating payment becomes a bill" after its `:704`, add:

```ts
await expect(page.locator('main .button:not(.outline, .text)')).toHaveCount(0)
await expect(page.locator('main .card .card')).toHaveCount(0)
```
  In `tests/e2e/screens.spec.ts:22`, add `'/activity/check'` and `'/activity/imports'` to `SCREENS`.

- [ ] **Step 3: Run them.** `npx playwright test tests/e2e/importing.spec.ts tests/e2e/activity.spec.ts`. They fail on the figures without cents, the missing table, the missing `.file-choice`, and two filled buttons with a line being added by hand.

- [ ] **Step 4: Write `FigureTable`.** It uses roles, not `<table>`, because a table that is folded with css stops being one for a screen reader. It has no `<li>`, because tests count those. The `<i>` words are only heard and seen when the headings are folded away. Amounts over 10 characters, such as $12,345.67 with a minus, fold it earlier, so that names keep their room.

```tsx
const LONG = 10
const texts = figures.map(({ label, now, after }) => ({ label, now: exact(now), after: exact(after) }))
const isLong = texts.some((t) => t.now.length > LONG || t.after.length > LONG)

<div className={isLong ? 'figures long' : 'figures'}>
  <div role="table" aria-label={title}>
    <div role="row" className="heads">{/* three <span role="columnheader">: title, Now, After */}</div>
    {/* one of these for each of texts, its index as the key, because two accounts can share a name */}
    <div role="row">
      <span role="rowheader">{label}</span>
      <span role="cell" className="was"><i>Now </i><span>{now}</span></span>
      <span role="cell"><i>After </i><span>{after}</span></span>
    </div>
  </div>
</div>
```
  In `lists.css`:

```css
.figures { container-type: inline-size; padding-top: 12px; border-top: 1px solid var(--line); }
.figures [role='table'] { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; }
.figures [role='row'] { display: contents; }
.figures [role='row'] > * { min-width: 0; padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
.figures [role='row'] > :not(:first-child) { padding-left: 18px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.figures .heads > * { padding: 0 0 6px; border: 0; color: var(--muted); font-size: 0.875rem; }
.figures .heads > :first-child { color: var(--ink); font-size: 1rem; font-weight: 600; }
.figures i { display: none; font-style: normal; }
@container (max-width: 17rem) {
  .figures [role='table'] { display: block; }
  .figures .heads { display: block; }
  .figures .heads > :not(:first-child) { display: none; }
  .figures [role='row']:not(.heads) { display: flex; flex-wrap: wrap; justify-content: space-between; padding: 10px 0; border-top: 1px solid var(--line); }
  .figures [role='row']:not(.heads) > * { padding: 0; border: 0; }
  .figures [role='row'] > [role='rowheader'] { flex: 1 0 100%; }
  .figures [role='row'] > [role='cell'] { white-space: normal; }
  .figures [role='cell'] > span { white-space: nowrap; }
  .figures i { display: inline; color: var(--muted); }
}
```
  After it, a second block, `@container (max-width: 28rem)`, holds the same nine rules with `.figures.long` in place of `.figures`. A container can't be styled by its own width, so both blocks style only what is inside `.figures`.

- [ ] **Step 5: Things to check.** `Check` goes in `<div className="column narrow">`, with `<Notices />` where Task 4 put it. The same holds for the three screens below. The words stay.
  - In `ToCheck`, each `<section>` becomes `<section className="card">`, with its `h2`, its `hint`, then `<ul className="asks">`. The block about jobs already chosen loses `card` and becomes `<div className="chosen">`, above the list in the same panel. "Showing 20 of 180 groups." and "Show more" stay at the end of that panel.
  - `CheckPair`, `CheckMerchant` and `CheckBill`: the `<li>` loses `card`. Keep `data-question` and `tabIndex={-1}` on each `h3`: `ToCheck` moves focus with them.
  - Amounts: `<Paid cents={total} />` in `CheckMerchant` and `<Paid cents={-amount} />` in `CheckBill`, straight inside `.row`. The sentence in `CheckPair`'s heading keeps `formatCents`.
  - No button here is filled, except "Add this bill" in its own form. That form is `<Panel inset title="A new bill">`.

- [ ] **Step 6: Import.** `ImportFile` goes in `<div className="column narrow">`.
  - The file field, in place of the bare input:

```tsx
<div className="field">
  <label htmlFor="bank-file" id="bank-file-label">Bank file (CSV)</label>
  <div className="file-choice">
    <label className="button outline">
      <span id="bank-file-choose">Choose a file</span>
      {/* today's input, with aria-labelledby="bank-file-label bank-file-choose" added */}
    </label>
    {file && <span>{file.name}</span>}
  </div>
  {/* today's hint */}
</div>
```
  - Without an account: a panel with today's sentence and `<a {...linkTo('/accounts')} className="button outline">Add an account</a>`.
  - "We couldn't check what's already in X": keep `role="alert"`, but as `<p className="warning">` with its icon, then the quiet Try again. A `notice` is a panel, and this is inside one.
  - `Preview`: three things aren't problems, so they become `<p className="words note"><Icon name="note" /><span>...`: the older format, "Most of this is money in", and "These dates would fit". "No transactions could be read" and `ColumnChoices`' "We couldn't tell" stay warnings, because they stop the import.
  - `FileSummary`: its three totals use `exact`. `DraftRow` uses 8a's classes: `txn-name`; `txn-about` with the date and the bank's words; `txn-amount` with `<span className="amount">` and, when `knowsWay`, today's "Money out" or "Money in". The amount is `paid(row.amount)`, or `exact(Math.abs(row.amount))` when the way isn't known. Don't use `Paid` here: the words are already on screen, and would be said twice.
  - `PlanSummary`: when `knowsWay`, "The balance of X stays $Y." when nothing changes, as today. Otherwise ``<FigureTable title="If you import" figures={[{ label: `${account.name} balance`, now: before, after }]} />``.
  - `RowChoices`: one `<section className="card">` holds both groups, with a line between them, and is left out when both are empty. `Leftovers` becomes `<div className="leftover">`.
  - `Preview` owns `const byHand = usePanel<string>()`, and passes it to `RefusedRows` as `panel`. It gives its `Form` `quiet={byHand.open !== null}` and `Imported` `quiet={byHand.open !== null}`. In `Imported`, "Give jobs" is `button outline` when `quiet` or while Undo is open. The panels in `RefusedRows` and `Imported`'s Undo question become `inset`.

- [ ] **Step 7: Past imports and rules.** Both go in `<div className="column narrow">`. Each list becomes one `<ul className="card asks">`, rendered only when it has rows. The `<li>`s lose `card`. The Undo question is `<Panel inset>`, under its own row.

- [ ] **Step 8: Remove `signed`.** `grep -rnF "signed(" web/src --include='*.tsx'` must print nothing, and no file may still import it. In `lib/signed.ts` delete the function and its import of `formatCents` and `Cents`.

- [ ] **Step 9: The css**, in `activity.css`. Delete its `input[type='file']::file-selector-button` rule, and the rule for `.field input[type='file']` that 3b left in `controls.css`. Nothing here is in `wide.css`.

```css
.asks > li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 14px 0; }
.asks > li + li, .chosen + .asks, .leftover + .leftover { border-top: 1px solid var(--line); }
.chosen { display: grid; gap: 10px; justify-items: start; padding-bottom: 14px; }
.card.asks { gap: 0; padding-block: 4px; }
.file-choice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.file-choice > span { min-width: 0; overflow-wrap: anywhere; }
.file-choice .button { position: relative; }
.file-choice input[type='file'] { position: absolute; width: 1px; min-height: 0; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }
.file-choice .button:has(input:focus-visible) { outline: 2px solid var(--action-text); outline-offset: 2px; }
.refused code { padding: 6px 8px; border-radius: 6px; background: var(--ground); }
```
- [ ] **Step 10: Run.** `npm run typecheck && npm test && npx playwright test tests/e2e/importing.spec.ts tests/e2e/activity.spec.ts tests/e2e/checkin.spec.ts tests/e2e/screens.spec.ts`. All pass. The check-in shows the same Things to check, so its specs matter here. Compare with `phone-activity.webp` and `states-activity.webp`. The pictures give Things to check a minus and the import balance as a sentence; the design wins.

- [ ] **Step 11: Commit.** `git add -A web tests && git commit -m "Draw Things to check, import, past imports and rules as plain panels

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"`

---

### Task 9a: Accounts

One panel per group of accounts. Pressing a line opens it in place. Money owed shows as a minus and is heard as "You owe".

**Files:**
- Modify: `web/src/screens/Accounts.tsx` (all of it but `RenameForm`), `web/src/ui/AccountSummary.tsx:8-25`
- Modify: `web/src/styles/money.css`, `web/src/styles/lists.css` (`.account-summary`), `web/src/styles/wide.css` (`.accounts`), `web/src/theme.css`, `tests/e2e/faults.ts`
- Delete: `web/src/styles/networth.css`
- Test: `tests/e2e/accounts.spec.ts`, and the lines listed in Step 5

**Interfaces:**
- Consumes: `exact`, `Icon` names `down` and `up`, `.inset` (Task 3); `useIsWide`, `.columns`, `.column`, `<Notices />` (Task 4); `<Figure>`, `Balance({ kind, balance }: { kind: AccountKind; balance: Cents }): ReactNode` in `ui/Balance.tsx`, and the rule that draws `.title-row .button.outline` as words on a phone (Task 6). `KIND_NAMES`, `BalanceForm`, `useSaid`, `useSave` are there today.
- Produces: `AccountSummary({ account })` keeps its signature; setup and the check-in use it too, so their amounts change with it. Removes `AccountCard` (now `AccountRow`) from `Accounts.tsx`.

- [ ] **Step 1: Write the failing tests** at the end of `accounts.spec.ts`. Import `faint, faults` from `./faults.js`, `signIn` from `./fixtures.js`, and `usd, World, type Where` from `./world.js`.

```ts
async function several(page: Page, where: Where) {
  const w = new World(where)
  await w.account('Everyday', 'checking', usd(5757.73))
  await w.account('Travel card', 'card', usd(-2205.1), usd(1500))
  await w.account('Car loan', 'loan', usd(-9120))
  await w.account('Retirement', 'investment', usd(31240))
  await w.ready()
  await signIn(page)
  await page.getByRole('link', { name: 'Accounts' }).click()
  await expect(heading(page, 'Accounts')).toBeFocused()
}

test('a line opens in place from anywhere on it, and closes again', async ({ page, backend, person }) => {
  await several(page, { backend, person })
  const line = cardOf(page, 'Everyday').locator('.account-line')
  await line.click({ position: { x: 20, y: 20 } })
  await expect(page.getByRole('button', { name: 'Close Everyday' })).toHaveAttribute('aria-expanded', 'true')
  await expect(cardOf(page, 'Everyday').locator('.inset').getByLabel('What is the balance now?')).toBeVisible()
  await expect(page.locator('.card .card')).toHaveCount(0)
  await line.click({ position: { x: 20, y: 20 } })
  await expect(page.getByRole('button', { name: 'Change Everyday' })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('What is the balance now?')).toHaveCount(0)
})

test('money owed is a minus to see and "You owe" to hear', async ({ page, backend, person }) => {
  await several(page, { backend, person })
  const amount = cardOf(page, 'Travel card').locator('.amount')
  await expect(amount.locator('[aria-hidden=true]')).toHaveText('\u2212$2,205.10')
  await expect(amount.locator('.unseen')).toHaveText('You owe $2,205.10')
  const heard = await cardOf(page, 'Travel card').ariaSnapshot()
  expect(heard).toContain('You owe $2,205.10')
  expect(heard).not.toContain('\u2212$2,205.10')
  await expect(cardOf(page, 'Travel card')).toContainText('$1,500.00 of it over time')
})

test('net worth is first on a phone and beside the accounts on a desktop, and typing survives the change', async ({ page, backend, person }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await several(page, { backend, person })
  const parts = page.getByRole('main').getByRole('heading', { level: 2 })
  await expect(parts).toHaveText(['Net worth', 'Money to give jobs', 'Net worth only', 'Net worth over time'])
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('$25,672.63')
  await page.getByRole('button', { name: 'Change Everyday' }).click()
  await page.getByLabel('What is the balance now?').fill('5000')
  await page.setViewportSize({ width: 1280, height: 844 })
  await expect(parts).toHaveText(['Money to give jobs', 'Net worth only', 'Net worth', 'Net worth over time'])
  await expect(page.getByLabel('What is the balance now?')).toHaveValue('5000')
})

for (const text of [16, 32]) {
  test(`Accounts fits every width with text of ${text}px`, async ({ page, backend, person }) => {
    await several(page, { backend, person })
    const db = backend.db.client(person)
    const none = { startDate: today, startCarriedDebt: 0 }
    const old = await saveAccount(db, { ...none, name: 'Holiday savings', kind: 'savings', startBalance: 0 }, crypto.randomUUID())
    await updateAccount(db, old.id, { archived: true })
    await saveAccount(db, { ...none, name: 'House sale', kind: 'savings', startBalance: 123456789 }, crypto.randomUUID())
    await page.reload()
    await expect(page.getByRole('button', { name: 'Bring back Holiday savings' })).toBeVisible()
    await expect(page.getByText('$1,234,567.89', { exact: true }).first()).toBeVisible()
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await page.getByRole('button', { name: 'Change Travel card' }).click()
    for (const width of [320, 390, 900, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        expect([...(await faults(page)), ...(await faint(page))], `${width} ${colorScheme}`).toEqual([])
      }
    }
  })
}
```

  Import `addAccount as saveAccount` and `updateAccount` from `../../data/accounts.js` (the spec already has another `addAccount`), and `today` from `./world.js`. An amount never breaks in two: when it doesn't fit beside its name, it goes under it.

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/accounts.spec.ts`. The first three new tests fail: there is no `.account-line`, no `aria-hidden` amount, and "Net worth" comes last. The width tests may pass already.

- [ ] **Step 3: `AccountSummary`.** The amount becomes `<p className="amount"><Balance kind={kind} balance={balance} /></p>`, and the second line `{exact(overTime)} of it over time`. Leave `balanceWords` and `savedBalance` alone: they make sentences.

- [ ] **Step 4: Rebuild `Accounts.tsx`.** Title row, `<Notices />`, `Said` and the "New account" panel stay as they are, above everything. "Add an account" stays `button outline`, so it is quiet on a desktop and words only on a phone, as "Add a job" is. Below them, keep the order of these children, so that React keeps the forms when the width changes:

```tsx
<>
  {!isWide && <NetWorth />}
  <div className="columns">
    <div className="column">{/* groups, then Archived */}</div>
    {isWide ? <div className="column"><NetWorth withHistory /></div> : <div className="column"><History /></div>}
  </div>
</>
```

  - **Group:** `<section className="card">` with `<h2>` and `<ul className="account-rows">`. Empty groups stay out, as today.
  - **`AccountRow`:** `<li>` holding `<div className="account-line">`, then `Said`, then, when open, `<div className="changes inset">` with today's three parts (`BalanceForm`, `RenameForm`, Archive or the sentence about a zero balance).
  - **The line:** `AccountSummary`, then one button with class `account-open`. It holds only `<Icon name={changing ? 'up' : 'down'} />` and keeps today's `aria-label`, `aria-expanded`, `disabled` and `onClick`. Name and balance stay outside the button, because a heading inside a button is not a heading to a screen reader. Each row keeps its own `changing`, so several can be open, as today.
  - **Archived:** `<section className="card">`, `<h2>Archived</h2>`, `<ul className="account-rows">`; each `<li>` is an `.account-line` with `<h3>` and `ArchiveButton`.
  - **`NetWorth({ withHistory = false })`:** `<section className="card net-worth" aria-labelledby="net-worth">`, today's `<h2 id="net-worth">`, `<Figure amount={exact(summary(ledger).netWorth)}>Everything you have, less everything you owe.</Figure>`. With one entry of history it ends with today's "Its history starts today and grows from here." With more and `withHistory`, the history follows inside the panel in `<div className="net-worth-history">`.
  - **`History`:** null with one entry of history. Otherwise `<section className="card">` with no name, so that "Net worth" still finds one region.
  - **Both histories:** `<h2>Net worth over time</h2>` and today's table, amounts in `exact`, caption cut to "An account counts from the day you added it."

  The css:
  - Move `table`, `caption`, `th, td` and `td` from `networth.css` into `money.css`. Drop `.net-worth { align-self }` and `.accounts, .accounts > div`. Delete `networth.css` and its `@import` in `theme.css`.
  - Take `.accounts` out of `wide.css`. Nothing else in it is Task 9's.
  - Add to `money.css`:

```css
.account-rows > li + li { border-top: 1px solid var(--line); }
.account-line { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-height: 56px; padding: 8px 0; }
.account-line > :first-child { flex: 1; min-width: 0; }
.account-line h3 { font-weight: 500; overflow-wrap: anywhere; }
/* An archived one: its button, and what went wrong, go under a name that needs the room. */
.account-line > h3:first-child { flex: 1 1 6.5rem; }
.account-line > [role='alert'] { flex-basis: 100%; }
.account-open { display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin-right: -12px; border: 0; background: none; color: var(--muted); cursor: pointer; }
/* The whole line opens it. */
.account-open::after { content: ''; position: absolute; inset: 0; }
.account-open:focus-visible { outline: none; }
.account-open:focus-visible::after { outline: 2px solid var(--action-text); outline-offset: 2px; }
.account-rows .changes { margin-bottom: 14px; padding: 14px; border-top: 0; }
.net-worth .figure span { color: var(--muted); font-size: 0.875rem; }
.net-worth-history { padding-top: 14px; border-top: 1px solid var(--line); }
```

  `.account-summary .amount` gets `white-space: nowrap` and weight 500. In `faults.ts`, add `.account-summary` to the list of boxes that text may not spill from (line 12), so that a balance can't run under the arrow. `.card` already covers the rest of the line.

- [ ] **Step 5: Change the assertions that name the old look.** Exact matches need cents; nothing else changes.

| File:line | From | To |
|---|---|---|
| `accounts.spec.ts:46` | `'$1,100'` | `'$1,100.00'` |
| `figures.spec.ts:95` | `'$2,950'` | `'$2,950.00'` |
| `figures.spec.ts:105, 119` | `'$2,900'` | `'$2,900.00'` |
| `settling.spec.ts:101` | `'$2,950'` | `'$2,950.00'` |
| `settling.spec.ts:104, 233, 321, 380` | `'$3,120'` | `'$3,120.00'` |
| `setup.spec.ts:74` | `'$1,500 of it over time'` | `'$1,500.00 of it over time'` |
| `setup.spec.ts:126` | `'$3,000'` | `'$3,000.00'` |

  These pass untouched and must stay: `accounts.spec.ts:24, 42, 47`, `figures.spec.ts:144`, `noMoney.spec.ts:41`, `setup.spec.ts:14`, `said.spec.ts:19-55`, `timezone.spec.ts:155-162`, `loading.spec.ts:33-35`. "You owe" in them is now what a screen reader hears. In `checkin.spec.ts:806` the check for `'-$1,900'` stays; add one for the real minus beside it: `await expect(page.getByRole('status').filter({ hasText: '\u2212$1,900' })).toHaveCount(0)`.

- [ ] **Step 6: Run** `npx playwright test tests/e2e/accounts.spec.ts tests/e2e/said.spec.ts tests/e2e/figures.spec.ts tests/e2e/settling.spec.ts tests/e2e/setup.spec.ts tests/e2e/noMoney.spec.ts tests/e2e/timezone.spec.ts tests/e2e/checkin.spec.ts tests/e2e/screens.spec.ts`, then `npm run typecheck && npm test && npm run build`. All pass.

- [ ] **Step 7: Commit.**

```sh
git add -A web/src tests && git commit -m "Open an account where it stands, and show money owed as a minus

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 9b: AI suggestions

One panel per suggestion with a table of Now and After, one filled button on the screen, and "All N together" beside its group on a desktop.

**Files:**
- Modify: `web/src/lib/suggestionWords.ts:44-52`, `web/src/screens/AiSuggestions.tsx`, `web/src/screens/suggestions/Group.tsx`, `web/src/screens/suggestions/SuggestionCard.tsx`, `web/src/screens/AiLog.tsx:70` (class only), `web/src/styles/ai.css`
- Test: `tests/web/suggestionWords.test.ts`, `tests/e2e/suggestions.spec.ts`

**Interfaces:**
- Consumes: `Panel` with `inset` (Task 3); `.columns`, `.column`, `.narrow`, `<Notices />` (Task 4); `<Words>` with tone `note` (Task 6); `FigureTable({ title, figures }: { title: string; figures: MovedFigure[] })`, `interface MovedFigure { label: string; now: Cents; after: Cents }` and `.figures`, from `ui/FigureTable.tsx` and `lists.css` (Task 8c).
- Produces:
  - `movedFigures(w: Pick<Worked, 'after' | 'freeMoney' | 'balances' | 'jobs'>): MovedFigure[]` in `suggestionWords.ts`, which imports `type MovedFigure`. `figureFacts(w): Fact[]` keeps its signature and result.
  - `Group` gains `isWide: boolean`, `isFilled: boolean`, `isAsking: boolean`, `onAsk: (isAsking: boolean) => void`; `SuggestionCard` gains `isFilled: boolean`.
- `suggestionWords`, `onScreen`, `isAllShown`, `differing` and `useApprove` do not change: they decide what may be saved.

- [ ] **Step 1: Write the failing unit test** in `suggestionWords.test.ts`, in the first `describe`:

```ts
it('gives the figures that move in cents too, in the order they are listed', () => {
  const w = workOut([move(null, 'Rent', usd(150))], l, context)
  expect(movedFigures(w)).toEqual([
    { label: 'Free money', now: 71_750, after: 56_750 },
    { label: 'Rent holds', now: 0, after: 15_000 },
  ])
})
```

  Run `npx vitest run tests/web/suggestionWords.test.ts`: it fails, `movedFigures` is not a function. Move the body of `figureFacts` into `movedFigures`, and make `figureFacts` map it: `({ label, now, after }) => ({ label, before: formatCents(now), after: formatCents(after) })`. Run again: every test in the file passes.

- [ ] **Step 2: Write the failing browser tests** in `suggestions.spec.ts`. Put the helpers near the top:

```ts
/** A line of the table of figures. Its cells say Now and After themselves, for when it is folded. */
const figure = (label: string, now: string, after: string) => `${label}Now ${now}After ${after}`
const filled = (page: Page) => page.locator('.decide button.button:not(.outline):not(.text)')

test('what approving does to the figures is a table of now and after', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 62.5)])
  await ai.suggest('purchases', [buy(w, 1), buy(w, 2, 'Bakery')])
  await open(page)
  const one = card(page, 'Purchase: Corner Cafe, $62.50').getByRole('table', { name: 'If you approve' })
  await expect(one.getByRole('columnheader')).toHaveText(['If you approve', 'Now', 'After'])
  await expect(one).toContainText(figure('Dining holds', '$50.00', '\u2212$12.50'))
  await expect(card(page, '2 purchases').getByRole('table', { name: 'Altogether' })).toContainText(figure('Everyday balance', '$1,000.00', '$997.00'))
})

test('only the first open group has a filled button, and a form or question takes its place', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  await ai.suggest('purchases', [buy(w, 1)], 'June')
  await ai.suggest('purchases', [buy(w, 2, 'Bakery')], 'June')
  await ai.suggest('purchases', [buy(w, 3, 'Book Nook')])
  await open(page)
  await expect(filled(page)).toHaveText(['Approve all 2'])
  await button(page, /^Change it: .*Book Nook/).click()
  await expect(filled(page)).toHaveText(['Use these changes'])
  await button(page, 'Cancel').click()
  await button(page, 'Decline all 2').click()
  await expect(page.getByRole('region', { name: 'Decline all 2?' })).toHaveClass(/inset/)
  await expect(filled(page)).toHaveText(['Decline all 2'])
  await button(page, 'Keep them').click()
  await button(page, 'Approve: Purchase: Corner Cafe, $1').click()
  await expect(filled(page)).toHaveText(['Approve'])
  await expect(filled(page)).toHaveAccessibleName('Approve: Purchase: Bakery, $2')
})

test('the page is one narrow column until a piece of work has several, and then stays wide', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  const width = async () => Math.round((await page.locator('.decide').boundingBox())!.width)
  await page.setViewportSize({ width: 1280, height: 844 })
  await ai.suggest('purchases', [buy(w, 1)])
  await open(page)
  await expect(card(page, 'Purchase: Corner Cafe, $1')).toBeVisible()
  expect(await width()).toBe(720)
  await ai.suggest('purchases', [buy(w, 2, 'Bakery')], 'June')
  await ai.suggest('purchases', [buy(w, 3, 'Book Nook')], 'June')
  await page.reload()
  await expect(together(page, 2)).toBeVisible()
  expect(await width()).toBe(1200)
  await button(page, 'Approve: Purchase: Bakery, $2').click()
  await expect(together(page, 2)).toHaveCount(0)
  expect(await width()).toBe(1200)
})

test('on a desktop "All together" stays in view beside its own group only', async ({ page, backend, person }) => {
  const w = await world({ backend, person })
  const ai = await helper({ backend, person })
  for (const [i, shop] of ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir'].entries()) await ai.suggest('purchases', [buy(w, i + 1, shop)], 'June')
  for (const [i, shop] of ['Hazel', 'Ivy', 'Juniper', 'Larch', 'Maple'].entries()) await ai.suggest('purchases', [buy(w, i + 1, shop)], 'July')
  await page.setViewportSize({ width: 1280, height: 720 })
  await open(page)
  const [last, panel] = [card(page, 'Purchase: Elm, $5'), together(page, 6)]
  await last.evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await expect(panel).toBeInViewport({ ratio: 1 })
  // The bar at the top stays in view too, and must not cover it.
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  expect((await panel.boundingBox())!.x).toBeGreaterThan((await last.boundingBox())!.x + (await last.boundingBox())!.width)
  await card(page, 'Purchase: Larch, $4').evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await expect(panel).not.toBeInViewport()
  await expect(together(page, 5)).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await panel.boundingBox())!.y).toBeGreaterThan((await card(page, 'Purchase: Fir, $6').boundingBox())!.y)
})

for (const text of [16, 32]) {
  test(`fits every width with text of ${text}px`, async ({ page, backend, person }) => {
    const w = await world({ backend, person })
    await plan(await helper({ backend, person }), w)
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await open(page)
    for (const width of [320, 390, 900, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await faults(page), `${width}`).toEqual([])
    }
  })
}
```

  Run `npx playwright test tests/e2e/suggestions.spec.ts`. The first four fail: there is no table, every Approve is filled, the page is 680 wide, and the panel is under its group.

- [ ] **Step 3: `SuggestionCard`.**
  - Keep `suggestionWords` for its title and for `isShown`. `Changes` draws `changeWords(look.changes, look.worked, look.on, today, ctx.newJobs)` and ends with `<FigureTable title={isOne ? 'If you approve' : 'Altogether'} figures={movedFigures(worked)} />` in place of the "Altogether" block at 175-180.
  - The reason stays `.says`, in `--muted`.
  - A possible double is not a problem: `<p><Words said={{ tone: 'note', text: doubleWords(double, today) }} /></p>`. Problems (158-163) and "There is nothing to show for part of this" stay `.warning`.
  - Approve: class `button` when `isFilled`, otherwise `button outline`.

- [ ] **Step 4: `Group` and the page.**
  - `Open` renders `<div className={isWide ? 'columns' : 'column'}>` with a `.column` holding the list and the "more suggestions" line, and, when `shown.length > 1`, `<div className="column together">` holding `Together`. The order in the page is the same on a phone and a desktop, so `useIsWide` is not needed.
  - `Together` keeps its `<div className="card">`. Its figures are `<FigureTable title="If you approve" figures={movedFigures(total)} />`. "They can't be approved all at once until each one above can be." and the line about doubles become `Words` with tone `note`; "Together these don't fit" stays `.warning`.
  - `Together` loses its own `isAsking` state and uses `isAsking` and `onAsk`. The question is `<Panel inset ...>`, its button filled. "Approve all N" is `button` when `isFilled`, otherwise `button outline`.
  - `Open` gives cards `isFilled && shown.length === 1`, and `Together` gets `isFilled`.
  - The page keeps `<Notices />` where Task 4 put it. Its wrapper is `decide` when `isWide`, otherwise `decide column narrow`. Each `Group` gets `isWide`, `isFilled={group.id === filledAt}`, `isAsking={group.id === asking}` and `onAsk={(is) => setAsking(is ? group.id : null)}`. After `isChanging` it works out:

```ts
// Closed groups count, so that opening one doesn't widen the page. Once wide it stays so, and never jumps while they decide.
const [isWide, setIsWide] = useState(false)
if (!isWide && groups.some((g) => g.items.length > 1)) setIsWide(true)
/** The group asked about, one at a time. Opening a form ends the question. */
const [asking, setAsking] = useState<string | null>(null)
if (isChanging && asking !== null) setAsking(null)
const isAsking = groups.some((g) => g.isOpen && g.shown.length > 1 && g.id === asking)
/** One filled button on the screen: the first group's, or that of the form or question that is open. */
const filledAt = isChanging || isAsking ? null : groups.find((g) => g.isOpen)?.id
```

  - Trouble shown at the top of the page (line 90) is wrapped in `<div className="card">`.
  - In `ai.css`: `.decide` loses `max-width`, and its comment "kept narrow". The wrapper in `AiLog.tsx:70`, which is one list, becomes `decide column narrow`. Then:

```css
/* What several changes say of themselves, small and close together. */
.decide .change .facts { font-size: 0.875rem; }
.decide .change .facts div { flex-wrap: wrap; justify-content: flex-start; gap: 0 12px; padding: 2px 0; border: 0; }
.decide .change .facts dt { min-width: 5.5rem; }
.decide .change .facts dd { font-weight: 400; text-align: left; }
@media (min-width: 56.25em) {
  /* It follows as far as its group goes. The bar at the top stays in view, so it stops below that. */
  .together { align-self: start; position: sticky; top: 4.75rem; }
  .together > .card { max-height: calc(100vh - 5.75rem); overflow-y: auto; }
}
```

  The column is what sticks, not the panel: a panel in a grid can only move inside its own row.

- [ ] **Step 5: Change the assertions about figures.** Only figures moved into the table. `NameWas`, `AmountWas`, `JobWas` (228, 230, 234, 613, 614) and "To pay in all, with new charges$140" stay as they are.

| Line | New expectation (inside `toContainText`) |
|---|---|
| 105, 106 | `figure('Everyday balance', '$1,000.00', '$988.00')`, `figure('Dining holds', '$50.00', '$38.00')` |
| 141, 154 | Everyday balance, `$1,000.00` to `$961.00`; to `$979.00` |
| 212, 214 | Everyday balance, `$1,000.00` to `$968.00`; to `$980.00` |
| 244, 248 | Free money, `$950.00` to `$700.00`; `$850.00` to `$600.00` |
| 503 | Free money, `$950.00` to `$800.00` |
| 505, 555 | Free money, `$950.00` to `$550.00` |
| 602 | Free money, `$940.00` to `$540.00` |

- [ ] **Step 6: Run** `npx vitest run tests/web/suggestionWords.test.ts`, `npx playwright test tests/e2e/suggestions.spec.ts tests/e2e/settings.spec.ts tests/e2e/importing.spec.ts tests/e2e/checkin.spec.ts`, then `npm run typecheck && npm test && npm run build`. All pass, including "opens at once with as much waiting as an AI can leave", still under 2 seconds.

- [ ] **Step 7: Commit.**

```sh
git add web/src tests && git commit -m "Show each suggestion with now and after, and one filled button

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```


### Task 9c: What AIs have changed

One panel per piece of work, its changes as lines inside it, and every undo question a grey inset under what it is about.

**Files:**
- Modify: `web/src/screens/ailog/CallCard.tsx:50-60`, `web/src/screens/ailog/UndoGroup.tsx:32-64`, `web/src/screens/ailog/UndoQuestion.tsx:34-48`, `web/src/screens/ailog/UndoChoices.tsx:59`, `web/src/styles/ai.css`
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `Panel` with `inset` (Task 3); the narrow page (Task 9b).
- Produces: class `call` on the `<li>` of every `CallCard`, `calls` on the list inside a group, `work-head` on a group's heading. No function or prop changes. `data-call` and `data-undo` stay where they are: focus is found by them, through `closest('li')`.

- [ ] **Step 1: Write the failing tests** in `test.describe('undoing from the log')`:

```ts
test('a piece of work is one panel, and a question opens under what it is about', async ({ page, backend, person }) => {
  const where = { backend, person }
  const w = await world(where)
  await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' })])
  await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
  await open(page, LOG)
  await expect(page.locator('.cards > li.card')).toHaveCount(1)
  const group = page.getByRole('region', { name: 'From Claude' })
  await expect(group.locator('li.call')).toHaveCount(2)
  await expect(page.locator('.card .card')).toHaveCount(0)
  await expect(group.locator('.work-head').getByRole('button', { name: 'Undo all 2' })).toBeVisible()

  await button(page, 'Undo: Changed the job "Dining"').click()
  await expect(group.locator('li.call', { hasText: 'Changed the job "Dining"' }).locator('.inset')).toBeVisible()
  await expect(question(page)).toHaveClass(/inset/)
  await button(page, 'Cancel').click()

  await button(page, 'Undo all 2').click()
  await expect(question(page)).toHaveClass(/inset/)
  await expect(group.locator('li.call .inset')).toHaveCount(0)
  const [asked, first] = [await question(page).boundingBox(), await group.locator('li.call').first().boundingBox()]
  expect(asked!.y + asked!.height).toBeLessThanOrEqual(first!.y)
})

for (const text of [16, 32]) {
  test(`the log and its question fit every width with text of ${text}px`, async ({ page, backend, person }) => {
    const where = { backend, person }
    const w = await world(where)
    await plan(where, w, [move(w.jobs.Dining!, 5), change(w.jobs.Dining!, { name: 'Eating out' })])
    await updateJob(w.db, w.jobs.Dining!, { name: 'Food' }, { today: w.today })
    const browser = await page.context().newCDPSession(page)
    await browser.send('Page.setFontSizes', { fontSizes: { standard: text } })
    await open(page, LOG)
    await button(page, 'Undo all 2').click()
    await expect(question(page)).toBeVisible()
    for (const width of [320, 390, 900, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      expect([...(await faults(page)), ...(await faint(page))], `${width}`).toEqual([])
    }
  })
}
```

  In "asks before it leaves the jobs with more than there is", after the assertion on the two button names (line 393), add:

```ts
await expect(button(page, 'Undo anyway')).toHaveClass('button outline')
await expect(page.locator('.decide button.button:not(.outline):not(.text)')).toHaveCount(0)
```

- [ ] **Step 2: Run** `npx playwright test tests/e2e/settings.spec.ts`. The first new test fails at `li.card` (0 found), and "Undo anyway" has class `button`.

- [ ] **Step 3: `CallCard`.** The `<li>` has class `call` in a group and `card call` by itself. Nothing else in it changes: heading, facts, `DidDo`, `Problem`, question, Undo, in that order.

- [ ] **Step 4: `UndoGroup`.** The `<li>` gets class `card`. Its `<section>` keeps its name and holds, in this order:
  1. `<div className="work-head">`: the `.from` block as today, then "Undo all N" (or "Undoing 2 of 3...") under the same conditions as today, still `button outline`
  2. `DidDo`, `Problem`, the question, the two "not shown here" lines, each under today's conditions
  3. `<ul className="calls">` in place of `cards`

- [ ] **Step 5: The questions.** Add `inset` to the `Panel` in `UndoQuestion` and in `UndoChoices`. "Undo anyway" becomes `button outline`: it leaves jobs holding more than the person has. "Undo" in `UndoChoices` stays filled; it is the only filled button on the screen, because one undo runs at a time.

- [ ] **Step 6: Styles** in `ai.css`:

```css
.work-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 16px; }
.work-head > .from { flex: 1 1 10rem; min-width: 0; }
.work-head > .button { flex: none; max-width: 100%; }
.call { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.calls > .call { padding: 14px 0; border-top: 1px solid var(--line); }
.calls > .call:last-child { padding-bottom: 0; }
.calls h3 { color: var(--muted); font-size: 0.875rem; font-weight: 400; }
.calls > .call > .change:not(.change + .change) { padding-top: 0; border-top: 0; }
```

  Delete `.card [role='status'] > .card` (`theme.css:1517`): Task 3b's `.card .card` already takes the padding, border and background from what an undo did.

- [ ] **Step 7: Change the assertions that count panels.** In `settings.spec.ts`, `li.card` becomes `li.call` at 613, 635, 636 and 654; the counts and words stay. Lines 182, 218, 239, 669, 694, 733 and 1198 are about changes that stand alone, which are still `li.card`: leave them.

- [ ] **Step 8: Run** `npx playwright test tests/e2e/settings.spec.ts tests/e2e/suggestions.spec.ts`, then `npm run typecheck && npm test && npm run build`. All pass, with every focus assertion in "undoing from the log" untouched.

- [ ] **Step 9: Compare with the pictures.** Look at Accounts, AI suggestions (one, several, one that can't be approved) and the log (one, a group, both questions) at 390 and 1280, light and dark, beside `phone-money.webp`, `phone-activity.webp`, `states-activity.webp` and `desktop.webp`. Fix spacing only.

- [ ] **Step 10: Commit.**

```sh
git add web/src tests && git commit -m "Keep one piece of work in one panel, and ask about an undo where it stands

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 10a: Setup

Pictures: `phone-rest.webp` (Add your accounts, Pick some jobs). Spec section 9, "Setup and check-in".

**Files:**
- Modify: `web/src/screens/Setup.tsx:48`, `web/src/App.tsx:180`, `web/src/screens/setup/AccountsStep.tsx:30-109`, `JobsStep.tsx:76-190`, `GiveJobsStep.tsx:14-21`, `DayStep.tsx:38-56`
- Modify: `web/src/ui/Form.tsx` (`end`), `web/src/ui/DayChoice.tsx`
- Modify: `web/src/styles/steps.css`
- Test: `tests/e2e/setup.spec.ts`, `tests/e2e/faults.ts`

**Interfaces:**
- Consumes: `Panel({ title, inset?, children })`, `.inset`, `.button.outline`, `.button.text` (3b); `.narrow` (4a) and `<Notices />` (4b); `<KindDot kind />` (5); `GiveMoney({ noJobs, jobsLink, leave })`, in one column without `leave`, and the title "Give your money jobs" (7b); `AccountSummary` with `exact` amounts (9a).
- Produces:
  - `Form` gains `end?: boolean`: its buttons are the end of the page, class `actions end`.
  - css: `.end` (a page's last buttons), `.rows.stacked` (a list whose lines hold several things one under another), `.under` (fields under a tick or a chosen radio), `.days` (check-in days in two columns).
  - `tests/e2e/faults.ts`: `filled(page: Page): Promise<string[]>` and `panelWidths(page: Page): Promise<number[]>`.

- Removes from `steps.css`: `.setup { margin; max-width: 47.5rem }`, `.starters`, `.starters .card`, `.starters .picked`, `.starters .choice`, `.card .days`. `.setup` stays on `main` as a name with no rule of its own. This task takes nothing from `wide.css` or the other short-lived files.

No words change here.

- [ ] **Step 1: Add the two test helpers** to `tests/e2e/faults.ts`.

```ts
/** The words on each filled button that can be pressed. A screen has one at most. */
export const filled = (page: Page) =>
  page.locator('.button:not(.outline, .text, :disabled):visible').allTextContents()

/** How wide the panels are, leaving out any inside another. */
export const panelWidths = (page: Page) =>
  page.locator('main .card').evaluateAll((all) => [
    ...new Set(all.filter((e) => !e.parentElement!.closest('.card')).map((e) => Math.round(e.getBoundingClientRect().width))),
  ])
```

- [ ] **Step 2: Write the failing test** in `tests/e2e/setup.spec.ts`. Add `type Page` from `@playwright/test`, and `faults, filled, panelWidths` from `./faults.js`.

```ts
/** The page's last button is under its last panel, and every panel has one width. */
async function oneColumn(page: Page, width: number, way: string) {
  expect(await panelWidths(page)).toEqual([width])
  const last = (await page.locator('main .card').last().boundingBox())!
  const on = (await page.locator('.end').getByRole('button', { name: way }).boundingBox())!
  expect(on.y).toBeGreaterThanOrEqual(last.y + last.height)
  expect(await faults(page)).toEqual([])
}

test('setup is one column of panels, and each step ends with the way on', async ({ page }, info) => {
  const width = info.project.name === 'desktop' ? 720 : 362
  await signIn(page)
  await expect(heading(page, 'Add your accounts')).toBeVisible()
  // The new account's own panel, and no empty one for the accounts there aren't.
  await expect(page.locator('main .card')).toHaveCount(1)
  expect(await filled(page)).toEqual(['Add account'])
  await addAccount(page, 'Checking', 'Everyday', '3000')
  await addAccount(page, 'Savings', 'Rainy day', '200')
  await expect(page.locator('main .card')).toHaveCount(2)
  await oneColumn(page, width, next)
  expect(await filled(page)).toEqual([next])
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Pick some jobs')).toBeFocused()
  const bills = page.getByRole('region', { name: 'Bills', exact: true })
  const rent = bills.getByRole('checkbox', { name: 'Rent or mortgage' })
  await rent.check()
  // Its fields open under it, before the next job.
  const amount = (await bills.getByLabel('How much is it?').boundingBox())!
  expect(amount.y).toBeGreaterThan((await rent.boundingBox())!.y)
  expect(amount.y).toBeLessThan((await bills.getByRole('checkbox', { name: 'Phone' }).boundingBox())!.y)
  await expect(page.getByRole('region', { name: 'Goals and debt' }).getByRole('checkbox')).toHaveCount(2)
  await oneColumn(page, width, next)
  expect(await filled(page)).toEqual([next])
  await page.getByRole('button', { name: 'Add your own' }).click()
  expect(await filled(page)).toEqual(['Add job'])
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: next }).click()

  await expect(heading(page, 'Give your money jobs')).toBeFocused()
  await oneColumn(page, width, 'Leave $3,200 for later')
  await page.getByRole('button', { name: 'Leave $3,200 for later' }).click()
  await expect(heading(page, 'Pick your check-in day')).toBeFocused()
  await oneColumn(page, width, 'Finish setup')
  expect(await filled(page)).toEqual(['Finish setup'])
})
```

- [ ] **Step 3: Run it.** `npx playwright test tests/e2e/setup.spec.ts -g "one column of panels"`. Expected: fails at the count of 2, because each account is a card of its own (3).

- [ ] **Step 4: Add the shared parts.**
  - `Form.tsx`: add `end?: boolean` with the comment `/** Its buttons are the end of the page, not of a panel. */`. The buttons' class becomes `end ? 'actions end' : 'actions'`. Keep `actions`: the focus code at line 50 finds it.
  - `DayChoice.tsx`: the wrapper becomes `<div className="days">`. It loses `card`, so whoever shows it supplies the panel.
  - `steps.css`: in place of the rules listed under Removes. `.setup`'s width must go: this file loads after `base.css`, so it would win over `.narrow`.

```css
.end { display: grid; justify-items: center; gap: 10px; margin-top: 4px; }
.end > .button { width: 100%; }
.end > .button.text { width: auto; }
.rows.stacked > li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 14px 0; }
.under { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 2px 0 16px 2rem; }
/* With very large text the indent would cost whole words. */
@media (max-width: 15em) { .under { padding-left: 0; } }
.days fieldset { grid-template-columns: repeat(auto-fit, minmax(min(100%, 7.5rem), 1fr)); gap: 0 12px; }
.days legend { grid-column: 1 / -1; }
@media (min-width: 56.25em) {
  .end { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; }
  .end > .button { width: auto; min-width: 11.25rem; }
  .end > .button.text { min-width: 2.75rem; }
}
```

- [ ] **Step 5: Lay out the steps.** Order on every step: title, lead, `<Notices />` where 4b put it, `Said`, panels, `.end`.
  - `Setup.tsx:48` and the settings page before setup is finished, `App.tsx:180`: `<main className="page narrow setup">`. Without `.narrow` the second would lose its width with the `.setup` rule.
  - `AccountsStep`: only when `accounts.length > 0`, `<ul className="card rows stacked">` holding the `AccountRow`s, whose `<li>` loses `card`. "Change ..." opens in `<Panel inset>`. The form stays in its own `<section className="card" aria-label="New account">`. "Add another account" stays as it is. The buttons' class is `actions end`.
  - `JobsStep`: one `<div className="card">` holds the list of jobs (`<ul className="rows stacked">`, only when there are any) and then either the form or the "Add your own" button. Keep the form as `<section aria-label="Your own job">` without `card`, and always the second child, so a job arriving from elsewhere never remounts it. `JobRow`'s `<li>` loses `card`.
  - `JobsStep` starters: each group is `<section key={name} className="card" aria-labelledby={id}>` with `<h2 id={id}><KindDot kind={kinds[0]!} /> {name}</h2>` and `<ul className="rows stacked">`. Make `id` from the group's place: `` `starters-${i}` ``. Keep each `<li>` and the `<fieldset>` with its unseen legend: `layout.spec.ts:35`, `settling.spec.ts:38` and `journeys.spec.ts:11` find amounts through them. The fieldset's class becomes `under`.
  - `JobsStep`'s own `Form` gets `end` and `quiet={own !== null}`.
  - `GiveJobsStep`: class `actions end`; nothing else. When too much is assigned its button is already outline beside the filled "Take it all back".
  - `DayStep`: put `DayChoice` and both paragraphs in one `<div className="card">`; `Form` gets `end`. `CheckinDay.tsx` needs no change: Settings and the finished check-in already show it inside a panel.

- [ ] **Step 6: Run what touches setup.** `npx playwright test tests/e2e/setup.spec.ts tests/e2e/journeys.spec.ts tests/e2e/settling.spec.ts tests/e2e/layout.spec.ts tests/e2e/noMoney.spec.ts`. Expected: all pass. No existing assertion changes in this task.

- [ ] **Step 7: Check and commit.** `npm run typecheck && npm test && npm run build`, then `git add -A web tests` and commit:

```
Lay setup out as one column of panels

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```


### Task 10b: The check-in

Pictures: `phone-rest.webp` (Catch up, Give your money jobs, This week's promise, done), `dark.webp`, `states-rest.webp` ("Check-in: nothing to do", "Check-in done").

**Files:**
- Modify: `web/src/screens/CheckIn.tsx:40`; in `web/src/screens/checkin/`: `StepActions.tsx`, `AssignStep.tsx`, `CatchUpStep.tsx`, `CoverStep.tsx`, `ReviewStep.tsx`, `PromiseStep.tsx`, `CheckinDone.tsx`
- Modify: `web/src/ui/fields.tsx` (`RadioField`), `web/src/ui/GiveMoney.tsx`, `web/src/ui/CheckinReminder.tsx`, `web/src/styles/{steps,wide}.css`
- Modify: `web/src/screens/checkin/ConfirmStep.tsx`, `web/src/screens/check/ToCheck.tsx`, `web/src/screens/check/CheckBill.tsx`
- Test: `tests/e2e/checkin.spec.ts`

**Interfaces:**
- Consumes: from 10a `.end`, `.rows.stacked`, `.under`, `Form end`, `filled`, `panelWidths`; `Panel inset` (3b); `.narrow` (4a), `<Notices />` (4b); the `soon` tone and its class `words soon` (6a); `GiveMoney({ noJobs, jobsLink, leave }: { noJobs: ReactNode; jobsLink?: boolean; leave?: ReactNode })` and the filled "Take it all back" (7b); `ToCheck` and `CheckBill` as 8c leaves them, with the form in `<Panel inset title="A new bill">`.
- Produces:
  - `RadioField` options become `{ value: T; label: string; hint?: ReactNode; under?: ReactNode; id?: string }[]`. `under` shows below its option. `id` is the React key when it isn't `value`.
  - `GiveMoney` gains `bills?: ReactNode`, shown after the map's panel and before what was just said and the suggestions.
  - `StepActions({ nav, leave, quiet }: { nav: Nav; leave?: string | undefined; quiet?: boolean })`.
  - `ToCheck({ onAsking }: { onAsking?: (isOpen: boolean) => void })`: told when a new bill's form opens or closes. `CheckBill` gains `panel: PanelState<string>` and `name: string`.
- Removes from `steps.css`: `.checkin { margin; max-width: 76rem }`; the 42.5rem rule on `.checkin form`, `.promise-end`, `.smaller`, `.next-ready` and `.panel`; `.promise-end h2`, `.promise-end .words`, `.compare`, `.checkin .two-wide`, `.step-actions`, `.reminder`, `.done-cards`; and the whole `max-width: 56.1875em` block for `.step-actions` and `.checkin > form > .actions`. `.checkin .setup-top .icon-link` stays.
- Removes from `wide.css`: `.two-wide`. `CatchUpStep.tsx:68` is its last user.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/checkin.spec.ts`. Import `filled, panelWidths` beside `faults`.

```ts
test('the fields of a promise open under the one that is chosen', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 79)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await reaches(page, TITLES.promise)
  await expect(page.getByLabel('Spend no more than')).toHaveCount(0)
  const idea = page.getByRole('radio', { name: /^Dining under/ })
  const none = page.getByRole('radio', { name: 'No promise this week' })
  const top = async (it: Locator) => (await it.boundingBox())!.y
  await idea.check()
  expect(await top(page.getByLabel('Spend no more than'))).toBeGreaterThan(await top(idea))
  expect(await top(page.getByLabel('Spend no more than'))).toBeLessThan(await top(page.getByRole('radio', { name: 'Something else' })))
  await page.getByRole('radio', { name: 'Something else' }).check()
  expect(await top(page.getByLabel('Which job?'))).toBeGreaterThan(await top(page.getByRole('radio', { name: 'Something else' })))
  expect(await top(page.getByLabel('Which job?'))).toBeLessThan(await top(none))
  await expect(page.locator('main .card')).toHaveCount(1)
  expect(await faults(page)).toEqual([])
})

test('an amount being typed keeps its place when the idea it is under goes', async ({ page, backend, person, clock }) => {
  const w = await world({ backend, person })
  await clock.to('2027-01-10T18:00:00Z', w)
  await spend(w, 79)
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await page.getByRole('radio', { name: /^Dining under/ }).check()
  await page.getByLabel('Spend no more than').fill('75')
  // The rest of Dining is spent on another device, so there is nothing left to suggest a limit from.
  await spend(w, 321)
  await comeBack(page)
  await expect(page.getByRole('radio', { name: 'Choose a promise' })).toBeChecked()
  await expect(page.getByLabel('Spend no more than')).toBeFocused()
  await expect(page.getByLabel('Spend no more than')).toHaveValue('75')
})
```

  Import `type Locator` beside `Page`. Then add to the test at `:671`, "every step there is something for", without removing anything:
  - Give the test `info` as its second argument. After `:685` (step 1): `const width = [info.project.name === 'desktop' ? 720 : 362]`, `expect(await panelWidths(page)).toEqual(width)`, `await expect(page.locator('main .card')).toHaveCount(1)`, and `expect(await filled(page)).toEqual(['Continue'])`. Press "Add a transaction", expect `filled` to be `['Add it']`, and press Cancel.
  - After `:715` (Give your money jobs): the map, the bills and the suggestions are in that order:

```ts
  const y = async (it: Locator) => (await it.boundingBox())!.y
  const bills = page.getByRole('region', { name: 'Bills coming up' })
  expect(await y(bills)).toBeGreaterThan(await y(page.locator('.blocks')))
  expect(await y(bills)).toBeLessThan(await y(page.locator('.suggestion').first()))
  await expect(bills.locator('.words.soon')).toHaveText('$45 short')
```

  - Beside each `faults` check at `:718`, `:726`, `:729` and `:733`: `expect(await panelWidths(page)).toEqual(width)`.

  Last, the steps that can be the final one. A promise too young to look at leaves no promise step after them:

```ts
/** Each opens a form with a filled button of its own, on the step that also finishes the check-in. */
const LAST: { title: string; opens: string; filled: string; prepare: (w: World) => Promise<unknown> }[] = [
  {
    title: TITLES.confirm, opens: 'Make it a bill', filled: 'Add this bill',
    prepare: async (w) => {
      const row = (date: string) => ({
        accountId: w.accounts.Everyday!, date, amount: usd(-20), description: 'Gym', merchant: 'Gym', confirmed: true, counted: true,
        splits: [{ jobId: w.jobs.Dining!, amount: usd(-20) }],
      })
      await addTxns(w.db, ['2026-11-16', '2026-12-16', '2027-01-16'].map(row), crypto.randomUUID())
    },
  },
  {
    title: TITLES.cover, opens: 'Cover Fun', filled: 'Move money',
    prepare: async (w) => {
      await w.job('Fun', 'spending')
      await w.spend('Fun', usd(38))
      // The same amount comes in, so that no money is free or missing and there is no step after this one.
      await addTxns(w.db, [{
        accountId: w.accounts.Everyday!, date: w.today, amount: usd(38), description: 'Pay', merchant: 'Pay', confirmed: true, counted: true,
        splits: [{ jobId: null, amount: usd(38) }],
      }], crypto.randomUUID())
    },
  },
]
/** Someone whose promise carries on past this check-in. */
async function carriedOn(where: Where, clock: Clock) {
  const w = await world(where)
  await clock.to('2027-01-16T18:00:00Z', w)
  await finish(w, { dueDate: '2027-01-10', next: DINING_80(w) })
  await clock.to('2027-01-17T18:00:00Z', w)
  return w
}

for (const { title, opens, filled: strong, prepare } of LAST) {
  test(`"${opens}" on the last step has the only filled button`, async ({ page, backend, person, clock }) => {
    const w = await carriedOn({ backend, person }, clock)
    await prepare(w)
    await signIn(page)
    await openCheckin(page)
    await next(page)
    await reaches(page, title)
    await expect(progress(page)).toHaveText('Step 2 of 2')
    expect(await filled(page)).toEqual(['Finish check-in'])
    await button(page, opens).click()
    await expect(button(page, strong)).toBeVisible()
    expect(await filled(page)).toEqual([strong])
    await button(page, 'Cancel').click()
    expect(await filled(page)).toEqual(['Finish check-in'])
  })
}

test('"Take it all back" on the last step is the only filled button', async ({ page, backend, person, clock }) => {
  const w = await carriedOn({ backend, person }, clock)
  // More than Dining holds, so two jobs can give some back.
  await w.spend(null, usd(500))
  await signIn(page)
  await openCheckin(page)
  await next(page)
  await button(page, 'Leave 1 thing for later').click()
  await reaches(page, TITLES.assign)
  await expect(progress(page)).toHaveText('Step 3 of 3')
  expect(await filled(page)).toEqual(['Take it all back'])
})
```

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/checkin.spec.ts -g "fields of a promise|being typed keeps|every step there is|on the last step"`. Expected: the first fails because the amount is below every choice. The second already passes and must still pass at the end. The third fails on the width (1200 on a desktop). The last three fail with two filled buttons.

- [ ] **Step 3: `RadioField`.** Map each option to `<Fragment key={option.id ?? option.value}>` holding the `<label className="choice">` and then `{option.under && <div className="under">{option.under}</div>}`. `under` is after the label, never inside it: a field in a label would press the radio.

- [ ] **Step 4: `PromiseStep`.** Order: title, lead, `<Notices />` (it moves below the lead, which now comes straight after the title), last week's promise, form.
  - Last week is `<div className="last-week">` straight on the page, with the same two lines as today (`.hint` line, `Words`).
  - Move everything inside today's second card (lines 106 to 148) into `const fields = <>...</>` and put it under the chosen option: `under: shown === value ? fields : undefined`, for each idea and for `OWN`. Never for `NONE`.
  - The `OWN` option also gets `id: shown === OWN ? (draft.choice ?? OWN) : OWN`. When an idea stops standing, "their own" takes over its key, so React keeps the same input and its focus.
  - One `.card` holds the `RadioField`; `Form` gets `end`.

- [ ] **Step 5: The other steps.**
  - `CheckIn.tsx`: `<main className="page narrow checkin">`.
  - `StepActions`: class `actions end`. The button is outline when `(leave && !isLast) || quiet`. Who passes `quiet`:

| Step | `quiet` |
|---|---|
| `CatchUpStep` | `panel.open === 'add'`; the balance form is already quiet |
| `ConfirmStep` | `isAsking`, from `const [isAsking, setAsking] = useState(false)` and `<ToCheck onAsking={setAsking} />` |
| `CoverStep` | `panel.open !== null` |
| `AssignStep` | `noJobYet < 0` |

  - `ToCheck`: one `const panel = usePanel<string>()` for every bill's form, in place of the one in each `CheckBill`, so only one is open. `name` is the key each `CheckBill` has today, `` `${merchant} ${amount} ${repeat}` ``. `const isAsking = bills.some((b) => nameOf(b) === panel.open)`, and `useEffect(() => onAsking?.(isAsking), [isAsking, onAsking])`. Working it out from `bills` means an answered bill needs no closing, which would move focus away from the next question.
  - `CheckBill`: `panel.opener(name)`, and `panel.open === name` in place of `panel.open !== null`; the `SaveError` outside the form shows when `panel.open !== name`. `Check.tsx` passes no `onAsking`.
  - `CatchUpStep`: the two buttons at the top stay on the page and share a row evenly: `.job-actions` becomes `.even` in `steps.css`, `display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.75rem), 1fr)); gap: 10px`, with `.even > .button { width: 100% }`. Accounts are one `<ul className="card rows stacked">`, shown only when there are any, whose `<li>` loses `card`. `Compare` keeps its two controls on one wrapping line. "Correct ..." is `<Panel inset>`; "Add a transaction" stays a panel of its own.
  - `CoverStep`: one `<ul className="card rows stacked">`, only when something is overspent. The rest stays.
  - `AssignStep`: pass the bills to `GiveMoney` as `bills`: `<section className="card" aria-labelledby="short-bills">` with the heading, `<ul className="rows">` and, under it, today's note for when nothing is free. The tone is `due < today ? 'warning' : 'soon'`: a bill that was due is a problem, a coming one isn't. Words stay.
  - `ReviewStep`: keep both panels; remove `promise-end` and `smaller`.
  - `CheckinReminder`: the button becomes `button text start-line`, and its wrapper a plain `<div>`.

- [ ] **Step 6: `CheckinDone`.** Order: title; `<Notices />`, as 4b placed it; "It was finished on another device."; the "A new check-in" panel; then two panels.
  - Panel 1, `<div className="card rows stacked">`, holds last week's promise and then this week's, or `<p>No promise this week.</p>`, with a line between when there are both. Both keep their `<section aria-label>` without `card`.
  - Panel 2 is `<section className="card" aria-label="Next check-in">`: the sentence about money left over, a line, "Next check-in" with its day, the reminder, "Change the day" and what it opens. The width check at `:825` then still compares two panels.
  - "Back to Home" is in `actions end`, quiet when "Start it" shows.
  - `.rows.stacked` was written for `li`: widen both rules in `steps.css` to `.rows.stacked > *`, with `border-top: 1px solid var(--line)` on `> * + *`.

- [ ] **Step 7: Clear the css** listed under Removes, in both files. Before each, `grep -rn "<class>" web/src tests` must find no use. `.checkin`'s own width must go: `steps.css` loads after `base.css`, so it would win over `.narrow`.

- [ ] **Step 8: Run.** `npx playwright test tests/e2e/checkin.spec.ts tests/e2e/activity.spec.ts tests/e2e/timezone.spec.ts tests/e2e/settings.spec.ts tests/e2e/setup.spec.ts`. Expected: all pass. No existing assertion changes here.

- [ ] **Step 9: Check and commit.** `npm run typecheck && npm test && npm run build`, then `git add -A web tests` and commit:

```
Lay the check-in out as one column, with a promise's fields under it

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```


### Task 11a: Settings, connecting an AI, and deleting an account

Pictures: `desktop.webp` (Settings), `phone-rest.webp` (Settings, Connect an AI, Delete your account), `states-rest.webp`.

**Files:**
- Modify: `web/src/screens/Settings.tsx:14-67`, `web/src/screens/settings/ConnectedAis.tsx:36-130`, `HowToConnect.tsx:17-28`, `ExportMoney.tsx:36-43`, `web/src/screens/Consent.tsx:90-212`, `web/src/screens/DeleteAccount.tsx:76-135`, `web/src/App.tsx:135-154,219-237`
- Modify: `web/src/ui/Problem.tsx`, `PlaceLost.tsx`, `web/src/styles/settings.css`
- Test: `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `IconName` `note` (3b); `.columns`, `.column`, `.narrow` (4a), `<Notices />` (4b); `.end`, `filled`, `panelWidths` (10a); `.even` (10b).
- Produces:
  - `Problem({ children, isNote = false }: { children: ReactNode; isNote?: boolean })`: always `role="alert"`. As a note it is `<p role="alert" className="words note">` with the `note` icon, in ink.
  - css `.go-line`: a full-width line that leads somewhere, words left and arrow right.
- Removes from `settings.css`: `.consent` from the 47.5rem rule it shares with `.legal`, and `.consent .facts div { display: block }`. Takes nothing from `wide.css` or the other short-lived files.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/settings.spec.ts`; import `filled, panelWidths` beside `faults`.

```ts
test.describe('how Settings is laid out', () => {
  const parts = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 })

  test('has one order at every size, and two columns only when wide', async ({ page, backend, person }, info) => {
    await world({ backend, person })
    await connected({ backend, person }, 'Helper')
    await open(page)
    await expect(row(page, 'Helper')).toBeVisible()
    await expect(parts(page)).toHaveText(['Connected AIs', 'Your data', 'Your check-in day', 'Your timezone', 'Leaving'])
    const left = async (name: string) => Math.round((await page.getByRole('region', { name, exact: true }).boundingBox())!.x)
    expect(await left('Your data')).toBe(await left('Connected AIs'))
    expect(await left('Leaving')).toBe(await left('Your check-in day'))
    expect((await left('Your check-in day')) > (await left('Connected AIs'))).toBe(info.project.name === 'desktop')
    expect(await filled(page)).toEqual([])
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  })

  test('shows only what there is before setup is finished', async ({ page }) => {
    await signIn(page)
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(parts(page)).toHaveText(['Connected AIs', 'Your data', 'Leaving'])
  })
})
```

  Also add, in tests that are there:
  - `:160` "offline, says it cannot show them", before the link is followed: reload is not possible offline, so go to Home and back instead: `await page.getByRole('link', { name: 'Home' }).click()`, `await page.goBack()`, then `await expect(ais(page).getByRole('alert')).toHaveClass(/\bnote\b/)`. Allow it `SLOW`.
  - `:1307` "asks for a new sign-in first": where the alert about a more recent sign-in shows, `await expect(page.getByRole('alert')).toHaveClass(/\bnote\b/)`.
  - `:1527` "only lets an app look": after its `faults` check, `await expect(page.locator('main .card')).toHaveCount(2)`, `expect(await filled(page)).toEqual(['Let it look'])` and, with `info` as the test's second argument, `expect(await panelWidths(page)).toEqual([info.project.name === 'desktop' ? 720 : 362])`.

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/settings.spec.ts -g "laid out|cannot show them|new sign-in first|only lets an app look"`. Expected: the order test gets "Your check-in day" first; the others fail on `note` and on 3 panels.

- [ ] **Step 3: Notes and problems.** Add `isNote` to `Problem`. Use it for exactly these: "You're offline, so we can't show which AIs are connected..." (not the "couldn't load" one beside it), "This needs a more recent sign-in..." and "This name uses letters that can pass for others...". `PlaceLost` becomes `<p className="words note">` with the same icon and words, still without a role. Every other `Problem` stays red.

- [ ] **Step 4: Settings.**
  - When `isSetUp`: `<div className="columns">` with two `<div className="column">`. First: Connected AIs, Your data. Second: check-in day, timezone, Leaving, `LegalLinks`. That is the reading order at every size, so no `useIsWide`.
  - Otherwise one `.column`: Connected AIs, Your data, Leaving, `LegalLinks`.
  - Split `DataAndAccount` into `YourData` and `Leaving`, both taking `{ tools }`. `AccountOnly` uses the same parts in one `.column`.

- [ ] **Step 5: Inside Connected AIs and Your data.**
  - "Look over N suggestions" and "See what AIs have changed" become `<a className="go-line">` with the words in a `<span>` and `<Icon name="next" />`. css: `display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 2.75rem; padding: 8px 0; border-top: 1px solid var(--line); color: var(--ink); text-decoration: none`, arrow in `--muted`.
  - `HowToConnect`: "Copy the address" becomes `button text start-line`.
  - `ExportMoney`: `actions` becomes `actions even`, so its two buttons share the row.
  - `AgentRow` needs no change: its questions already open in the row through `Panel`.

- [ ] **Step 6: Connecting an AI.** `main` is `page narrow consent`, and the `.consent` width goes: `settings.css` loads after `base.css`, so it would win over `.narrow`.
  - `Address` returns a fragment, without its card. `Ask` puts it in the first card, after "That is the name it gave". `Returning` puts it in its own card with the text that follows, as one panel.
  - css, in place of `display: block`: `.consent .facts div { flex-wrap: wrap }` and `.consent .facts .address { flex-basis: 100%; text-align: left }`. "It will send you to" keeps its answer at the right; an address of any length goes under its label.
  - Both pairs of buttons are `actions end`. Every word stays, in today's order.

- [ ] **Step 7: Deleting, and money that didn't load.**
  - `DeleteAccount`: wrap what it returns in `<div className="column narrow">`. Its three cards, words and teal button stay.
  - `App.tsx`: the failed state's `main` is `page narrow`. `LoadFailed` puts its problem and button in a `<section className="card" aria-label="Loading your money">`. The link under it stays.
  - `DeletionUnsure`: "Find out" becomes `button text`, like the actions 3b changed in the other notices.

- [ ] **Step 8: Run.** `npx playwright test tests/e2e/settings.spec.ts tests/e2e/timezone.spec.ts tests/e2e/checkin.spec.ts tests/e2e/loading.spec.ts tests/e2e/signIn.spec.ts`. Expected: all pass, with no existing assertion changed.

- [ ] **Step 9: Check and commit.** `npm run typecheck && npm test && npm run build`, then `git add -A web tests` and commit:

```
Put Settings in order, and lay out consent and deleting an account

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```


### Task 11b: The front page, its new headline, and the legal pages

Pictures: `desktop.webp` (last), `phone-rest.webp` (first), `states-rest.webp` ("Landing").

**Files:**
- Create: `web/src/ui/BrandTop.tsx`
- Modify: `web/src/screens/Landing.tsx:47-94`, `web/src/screens/Consent.tsx:28`, `web/src/screens/Legal.tsx:18-32,153`, `web/index.html:9`, `web/public/manifest.webmanifest:4`, `web/src/styles/settings.css`, `web/src/theme.css`
- Delete: `web/src/styles/landing.css`, `web/src/styles/wide.css`
- Test: `tests/web/screens.test.ts`, `tests/web/manifest.test.ts`, `tests/e2e/signIn.spec.ts`, `tests/e2e/loading.spec.ts:59`, `tests/e2e/timezone.spec.ts:67,88`, `tests/e2e/settings.spec.ts:1676`

**Interfaces:**
- Consumes: `useIsWide(): boolean`, `.narrow` (4a); `filled`, `panelWidths` (10a); `<MoneyMap items={EXAMPLE} place="front" />`, already in `Landing.tsx`, with the front page's height and an amount in its free block (Task 5).
- Produces: `BrandTop(): JSX.Element`, `<header className="brand-top"><p className="brand">{APP_NAME}</p></header>`.
- Removes: from `landing.css`, all of it: `.landing`, `.landing > div`, `.landing figcaption`, `.landing .title`. From `wide.css`: `.landing`, `.landing .title`. From `settings.css`: `.legal`'s 47.5rem rule and `.legal section > p { max-width: 65ch }`.

New words, exactly:

| Where | Words |
|---|---|
| Front page title | Know what your money is for |
| Front page lead | Find what's still free, and check in once a week for about three minutes. |
| `index.html` description | Know what your money is for, and check in once a week. |
| Manifest description | Know what your money is for. |
| Terms, "What it is" | A place to write down what you have, and to give your money jobs. |

- [ ] **Step 1: Write the failing unit tests.** In `tests/web/screens.test.ts`:

```ts
it('the front page says what it is for once, in its headline', () => {
  const page = renderToStaticMarkup(createElement(Landing, { db: null, error: null }))
  expect(page).toMatch(/<h1[^>]*>Know what your money is for<\/h1>/)
  expect(page).toContain('Find what&#x27;s still free, and check in once a week for about three minutes.')
  expect(page).not.toContain('See what your money is for')
  // Its links are there once, wherever they are put.
  expect(page.match(/href="\/privacy"/g)).toHaveLength(1)
  expect(renderToStaticMarkup(createElement(Terms))).toContain('and to give your money jobs.')
})
```

  In `tests/web/manifest.test.ts`:

```ts
it('describes itself in the words of the front page', () => {
  expect(JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8')).description).toBe('Know what your money is for.')
  const page = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8')
  expect(page).toContain('content="Know what your money is for, and check in once a week."')
})
```

- [ ] **Step 2: Write the failing browser test** in `tests/e2e/signIn.spec.ts`; import `faint, faults, filled` from `./faults.js`.

```ts
test('the front page has the map beside the words when wide, and under them on a phone', async ({ page }, info) => {
  await page.goto('/')
  await expect(heading(page, 'Know what your money is for')).toBeVisible()
  const title = (await heading(page, 'Know what your money is for').boundingBox())!
  const map = (await page.locator('.blocks').boundingBox())!
  const wide = info.project.name === 'desktop'
  expect(map.x > title.x + title.width).toBe(wide)
  expect(map.y > title.y + title.height).toBe(!wide)
  expect(Math.round(map.height)).toBe(wide ? 380 : 230)
  await expect(page.locator('.block.free')).toContainText('$412')
  expect(await filled(page)).toEqual(['Continue with Google'])
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    expect([...(await faults(page)), ...(await faint(page))]).toEqual([])
  }
})
```

- [ ] **Step 3: Change the three assertions about the front page** from "Give every dollar a job" to "Know what your money is for": `loading.spec.ts:59`, `timezone.spec.ts:67` and `timezone.spec.ts:88`. All three are signed out. No other "Give every dollar a job" is left in the tests: 7b changed the ones inside the app.

  In `settings.spec.ts:1676` ("privacy and terms are public..."), give the test `info`, and after its `faults` check add, so that the legal pages have the width of the rest:

```ts
    const { width } = (await page.locator('main.legal').boundingBox())!
    expect(Math.round(width)).toBe(info.project.name === 'desktop' ? 720 : 390)
```

- [ ] **Step 4: Run.** `npx vitest run tests/web/screens.test.ts tests/web/manifest.test.ts` and `npx playwright test tests/e2e/signIn.spec.ts tests/e2e/loading.spec.ts tests/e2e/timezone.spec.ts`, then `npx playwright test tests/e2e/settings.spec.ts -g "privacy and terms"`. Expected: the new tests and the three changed lines fail on the old headline, and on a desktop the legal pages are 760 wide.

- [ ] **Step 5: Build the front page.** `Landing` returns `<BrandTop />` and then `<main className="page landing">`: a `<div>` of words, then the `<figure>`. In the words: notices, title, lead, button, failure, the reassurance. `const isWide = useIsWide()` puts `<LegalLinks />` last in the words when wide, and after the figure otherwise, so the order read is the order seen.
  The css goes in `settings.css`:
  - `.landing { gap: 32px }`, `.landing > div` and `.landing figcaption` move from `landing.css` as they are. Its `margin: 0 auto` does not: `.page` centres itself.
  - `.landing .title`: `2.125rem`, line height 1.15, letter spacing -.02em; `2.75rem` from 56.25em.
  - From 56.25em: `.landing { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 48px; max-width: 75rem; min-height: calc(100vh - 3.75rem); align-content: center; align-items: center }`.
  - `.brand`: 1.125rem, 600, `--ink`. `.brand-top`: on a phone, side padding as the page's and `min-height: 3.5rem`, words centred in its height, no background. From 56.25em: `min-height: 3.75rem; background: var(--card); border-bottom: 1px solid var(--edge); padding-inline: max(24px, (100% - 75rem) / 2)`.

  `Consent` uses `<BrandTop />` before its `main` in place of its own `p.brand`.

- [ ] **Step 6: Remove the last short-lived files.** Delete `landing.css` and its `@import`. Take `.landing` and `.landing .title` out of `wide.css`; that leaves nothing in it, so delete it and its `@import`. If a rule is still there, an earlier task left it: `grep -rn` its class in `web/src`, delete the rule if nothing uses it, and otherwise move it to a `56.25em` block at the end of the file that holds its ordinary rule. `ls web/src/styles` then shows twelve files, and `tests/web/css.test.ts` passes.

- [ ] **Step 7: Legal pages.** `main` is `page narrow legal`, `line-height: 1.5`. Remove the 47.5rem rule and the 65ch limits under `.legal`, for `.points` there too, so the text is 720 wide. No panels: the "Draft" line keeps its icon and words as a notice, but in ink with the `note` icon, because a draft isn't a failure. The gaps in brackets stay marked as they are. Change the Terms line.

- [ ] **Step 8: Change `index.html` and the manifest** to the words above. Leave `README.md` and `api/_lib/tools.ts` alone.

- [ ] **Step 9: Run** the commands of Step 4, and `npx vitest run tests/web/css.test.ts` and `npx playwright test tests/e2e/settings.spec.ts`. Expected: all pass.

- [ ] **Step 10: Check and commit.** `npm run typecheck && npm test && npm run build`, then `git add -A web tests` and commit:

```
Give the front page its new headline and layout

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```


### Task 12a: Checks that hold the whole look

**Files:**
- Create: `tests/web/styles.test.ts`
- Modify: `tests/e2e/screens.spec.ts`, `tests/e2e/faults.ts`, `tests/e2e/world.ts`, `tests/e2e/settings.spec.ts:36-47`
- Modify: whatever these checks find, in `web/src`

**Interfaces:**
- Consumes: `faults`, `faint`, `filled` (10a), `setTextSize(page: Page, size: 16 | 32)` (8a); `cssFiles()`, `appCss()` in `tests/web/css.ts` (1); everything built before.
- Produces, in `world.ts`: `screensOf(w: World, txnId: string): string[]`, and `connected(where: Where, name: string, access?: Access): Promise<{ who: Caller; clientId: string }>`, moved unchanged from `settings.spec.ts:36-47` to `world.ts` and imported back. `world.ts` may import `CLIENT_URL` from `fixtures.ts`, which doesn't import it.

- [ ] **Step 1: Write the unused-style check**, `tests/web/styles.test.ts`.

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { appCss, cssFiles } from './css.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const under = (dir: string, end: RegExp) =>
  readdirSync(new URL(dir, root), { recursive: true, encoding: 'utf8' }).filter((f) => end.test(f)).map((f) => read(`${dir}/${f}`)).join('\n')

const css = appCss().replace(/\/\*[\s\S]*?\*\//g, '')
const code = under('web/src', /\.tsx?$/)
const isIn = (text: string, name: string) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text)
/** The classes in what comes before each `{`, so that a decimal in a value is not taken for one. */
const classes = [...new Set([...css.matchAll(/([^{}]+)\{/g)].flatMap(([, rule]) => [...rule!.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!)))]
/** Put together in `fields.tsx` from the kind of field. */
const BUILT = ['money-input', 'percent-input']

it('has these files of css and no others, in this order', () => {
  const FILES = ['fonts', 'tokens', 'base', 'controls', 'lists', 'map', 'shell', 'money', 'activity', 'steps', 'ai', 'settings']
  expect(cssFiles()).toEqual(FILES.map((name) => `./styles/${name}.css`))
})

it('styles nothing that no screen has', () => {
  expect(classes.length).toBeGreaterThan(50)
  expect(classes.filter((c) => !BUILT.includes(c) && !isIn(code, c))).toEqual([])
})

it('defines no colour that nothing uses', () => {
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!))
  const used = new Set([...`${css}\n${code}`.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!))
  expect([...defined].filter((t) => !used.has(t))).toEqual([])
})

it('has nothing left of the old look', () => {
  const OLD = ['tile', 'tiles', 'tile-top', 'tile-foot', 'tile-name', 'tile-amount', 'tile-words', 'level', 'chip', 'rail-only', 'two-wide', 'done-cards', 'step-actions', 'starters', 'aside']
  expect(classes.filter((c) => OLD.includes(c))).toEqual([])
  expect(css).not.toMatch(/--(selected|good|block-ink|warning-on-fill|[\w-]+-fill)\b|Bricolage|px dashed var\(--action/)
  expect(read('package.json')).not.toContain('bricolage')
})

it('the browser checks look for parts that are really there', () => {
  // After a rename they would still pass, while looking at less.
  const lists = [...read('tests/e2e/faults.ts').matchAll(/(?:querySelectorAll(?:<\w+>)?|closest|querySelector|locator)\('([^']+)'\)/g)].map((m) => m[1]!)
  const names = [...new Set(lists.flatMap((l) => [...l.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]!)))]
  expect(names.length).toBeGreaterThan(5)
  expect(names.filter((n) => !isIn(code, n))).toEqual([])
})
```

- [ ] **Step 2: Run it.** `npx vitest run tests/web/styles.test.ts`. Expected: the files are right already; the others may list names. For each, `grep -rn "<name>" web/src tests`, then delete the dead rule or token, or correct the dead name in `faults.ts` to the part's new class. Only a name that code puts together may join `BUILT`, with its file in the comment. A class can hide here by being an ordinary word in the code (`day`, `row`, `job`), so also read each css file once and delete rules whose part is gone.

- [ ] **Step 3: Make the cut-word check cover whole pages.** In `faults.ts`, the list of boxes for words cut in two becomes `'main, nav, header'`. Its exceptions stay, and so does everything else in the file. Fix what it finds in the css.

- [ ] **Step 4: Give the person in `screens.spec.ts` something on every screen.** Move `connected` to `world.ts`. Extend `world()`, before `w.ready()`:
  - `await setRule(w.db, { merchant: 'Shop', jobId: w.jobs.Groceries! })`, from `data/rules.js`.
  - `await importTxns(w.db, w.accounts.Everyday!, [row], map, crypto.randomUUID())`: one row on `DAY0`, `-usd(5)`, "Bakery" as `description` and `merchant`, `fingerprint: fingerprinter(w.accounts.Everyday!)(DAY0, -usd(5), 'Bakery')`; the map is the one at `tests/db/activity.test.ts:152`.
  - `const { who } = await connected(where, 'Helper')`, then two suggestions through `sendSuggestion(where.backend.db.client(who), { kind: 'purchases', group: null, reason: null, changes: [...] }, aiKey())`, each one `add_transaction` as in `suggestions.spec.ts:43`, dated `DAY0`: Corner Cafe $12.50 and Bakery $4.25.

  `w.spend(null, usd(12))`, for Things to check, is there since 8a. Once signed in, the size check approves one suggestion by pressing the first "Approve" on `/suggestions`, so that `/settings/ai-log` has a change in it.

- [ ] **Step 5: Write the size check.** Replace `SCREENS`, with the paths 8b and 8c added, by a function, exported from `world.ts` because 12b uses it too. The list `redrawn` and its test, which Tasks 6 and 7 filled, go: the new test covers them. `visit` calls the function with `(await w.load()).txns[0]!.id`, so every existing test in the file uses it:

```ts
// in world.ts
export const screensOf = (w: World, txnId: string) => [
  '/', '/give', '/jobs', `/jobs/${w.jobs.Groceries!}`, `/jobs/${w.jobs['Rent or mortgage']!}`, '/accounts',
  '/activity', `/activity/${txnId}`, '/activity/check', '/activity/import', '/activity/imports', '/activity/rules',
  '/suggestions', '/settings/ai-log', '/settings', '/settings/delete-account', '/check-in', '/privacy', '/terms',
]

// in screens.spec.ts
for (const width of [320, 390, 900, 1280]) {
  for (const text of [16, 32] as const) {
    test(`every screen can be read ${width} wide with text at ${text}, in light and dark`, async ({ page, backend, person, clock }, info) => {
      test.skip((width < 900 ? 'phone' : 'desktop') !== info.project.name, 'Each width once, on the kind of device it belongs to.')
      test.setTimeout(120_000)
      const all: Record<string, string[]> = {}
      const look = async (path: string) => {
        const found = await faults(page)
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme })
          found.push(...(await faint(page)).map((f) => `${colorScheme}: ${f}`))
        }
        const strong = await filled(page)
        if (strong.length > 1) found.push(`more than one filled button: ${strong.join(', ')}`)
        if (found.length > 0) all[path] = found
      }
      // Set the size of the window and of the text, sign in, approve one suggestion, then visit every screen.
      expect(all).toEqual({})
    })
  }
}
```

  Set the text with 8a's `setTextSize(page, text)`. In the same test also `look` at:
  - the front page, before signing in;
  - `/oauth/consent?authorization_id=<askToConnect(...)>`, once "What may it do?" shows;
  - each step of the check-in, by pressing the button in `.end` until "Your check-in is done". On the promise step choose "No promise this week" first; look before and after.

- [ ] **Step 6: The same for setup**, at every width and with text at 16 and 32, for a person with nothing: look at each of the four steps, at the jobs step with Rent, Emergency fund and "Add your own" open, and at `/settings` before setup is finished. No combination is skipped here or in Step 5, apart from running each width on one device.

- [ ] **Step 7: Run.** `npx playwright test tests/e2e/screens.spec.ts`. Fix each fault in the css of the screen it is on, never in the check, and never by leaving out a width or a size. At 320 with text at twice the size, let the parts of a row go under one another. If "more than one filled button" is reported while a form is open, the button outside the form turns quiet.

- [ ] **Step 8: Check and commit.** `npm run typecheck && npm test && npm run build && npm run test:e2e`, then `git add -A web tests` and commit:

```
Check every screen at every size, and that nothing is left of the old look

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```


### Task 12b: Notices, loading, and the look through every screen

**Files:**
- Create: `tests/e2e/pictures.spec.ts`
- Modify: `web/src/ui/DataNotice.tsx:23-27`, `SaveNotice.tsx:32-34,41-43`, `TimezoneNotice.tsx:41-46`, `PartMissing.tsx`, `ErrorBoundary.tsx:15`, `web/src/App.tsx:229-237`, `web/src/ui/GiveMoney.tsx:12` (comment), `web/src/styles/base.css`; `docs/superpowers/specs/2026-12-29-clean-look-design.md` (status line)
- Test: `tests/e2e/loading.spec.ts`, `tests/e2e/noMoney.spec.ts:50`, `tests/e2e/importing.spec.ts:319`

**Interfaces:**
- Consumes: everything. 3b made the notices' buttons words only, and 4b put notices under the title: neither is done again here.
- Produces: css `.notice-actions`; nothing for later tasks.

- [ ] **Step 1: Write the failing checks.** Add to `loading.spec.ts`, importing `faults` from `./faults.js`:

```ts
test('the action in a notice is on its own line, under the first of its words', async ({ page, network }) => {
  await finishSetup(page)
  network.fail('GET', '/accounts', 'refused', TRIES)
  await page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))
  await expect(notices(page)).toContainText("Your money couldn't be loaded again.", GIVES_UP)
  const words = (await notices(page).locator('p').boundingBox())!
  const again = notices(page).getByRole('button', { name: 'Try again' })
  const action = (await again.boundingBox())!
  expect(action.y).toBeGreaterThanOrEqual(words.y + words.height - 1)
  // The button's own border and padding, 13 in all, hang to the left of its words.
  expect(Math.abs(action.x + 13 - words.x)).toBeLessThan(2)
  expect(await faults(page)).toEqual([])
  await again.click()
  await expect(notices(page)).toHaveText('')
})
```

  In `noMoney.spec.ts`, "a screen that breaks says so and offers to reload", and in `importing.spec.ts` after `:319`, add `await expect(page.locator('main .card').getByRole('button')).toHaveCount(1)`.

- [ ] **Step 2: Run them.** `npx playwright test tests/e2e/loading.spec.ts tests/e2e/noMoney.spec.ts tests/e2e/importing.spec.ts -g "own line|screen that breaks|the screen itself"`. Expected: the action is not where its words start, and neither page has a panel.

- [ ] **Step 3: Make every notice alike.**
  - `DataNotice`, both kinds in `SaveNotice`, `TimezoneNotice` and `DeletionUnsure` put their buttons in `<div className="notice-actions">`, after the words. Words, `aria-label`s and the class `dismiss` stay.
  - css: `.notice { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; align-items: start }` in place of its flex rules, and `.notice-actions { grid-column: 2; display: flex; flex-wrap: wrap; margin-left: -13px }`. Notices with no action, on the front page and the legal pages, keep an icon and words.
  - `ErrorBoundary`: `<main className="page narrow">`, with the problem and the button in one `.card` under the title. `PartMissing` is drawn inside the app's `main`, so it is `<div className="column narrow">` with the same `.card`. Words stay. "Loading..." stays plain text on the page.

- [ ] **Step 4: Write `pictures.spec.ts`**, which runs only when asked for, so that anyone can compare the app with the drawings:

```ts
test.skip(!process.env.PICTURES, 'Only to look at: PICTURES=1 npx playwright test tests/e2e/pictures.spec.ts')
```

  Import `test` from `./clock.js`. Set the clock to `2027-01-04T15:41:00Z` and `w.today` to `2027-01-03`. After every other screen, move the clock to `2027-01-10T18:00:00Z` for the check-in, which isn't due before. The person, all invented and the same as in the pictures:

| Accounts (kind, start) | |
|---|---|
| Everyday, checking | 6,214.38 |
| Savings, savings | 8,450.00 |
| Travel card, card | -2,140.60, of which 1,500 is paid over time |
| Car loan, loan | -9,120.00 |
| Retirement, investment | 31,240.00 |

| Job (kind) | Target, due | Give it |
|---|---|---|
| Rent, bill | 1,650, 2027-02-01, monthly | 1,650 |
| Electric, bill | 140, 2027-01-18, monthly | 60 |
| Phone, bill | 75, 2027-01-22, monthly | 75 |
| Groceries, spending | 520 | 520 |
| Dining, spending | 200 | 120 |
| Gas, spending | 160 | 160 |
| Emergency fund, goal | 10,000 | 6,200 |
| Trip to Lisbon, goal | 3,200, 2027-06-01 | 1,400 |

| Purchase | Date | Amount | Job, account |
|---|---|---|---|
| Corner Market | 2027-01-03 | 84.12 | Groceries, Everyday |
| Fuel Stop | 2027-01-02 | 52.30 | Gas, Everyday |
| Noodle House | 2027-01-02 | 38.50 | Dining, Travel card |
| Farm Stand | 2027-01-01 | 41.75 | Groceries, Everyday |
| Taqueria | 2026-12-31 | 26.00 | Dining, Travel card |
| Bakery | 2026-12-30 | 72.40 | Dining, Everyday |
| Corner Market | 2026-12-28 | 131.08 | Groceries, Everyday |
| Phone Company | 2026-12-27 | 75.00 | Phone, Everyday, `confirmed: false` |

  Add them with `addTxns`. Then assert the sums, so the comparison is of like with like: `expect(await w.free()).toBe(usd(3821.88))`, and that Dining holds `usd(-16.90)`. An AI called Claude suggests Corner Cafe, $12.50, in Dining. Photograph every address in 12a's `screensOf`, the front page, consent, all setup steps and all check-in steps with `page.screenshot({ path: 'test-results/pictures/<project>-<scheme>-<screen>.png', fullPage: true })`, in light and dark. `test-results` is already ignored by git; confirm with `git status`.

- [ ] **Step 5: Look.** Run `PICTURES=1 npx playwright test tests/e2e/pictures.spec.ts`, open each file beside its picture, and correct what differs. Where a picture and the design differ, the design wins; its list of known differences is at the top. Leave spacing that is within 2px.

| Compare | With |
|---|---|
| phone, light | `phone-money.webp`, `phone-activity.webp`, `phone-rest.webp` |
| desktop, light | `desktop.webp` |
| phone, dark: Home, Give, check-in step 4, AI suggestions | `dark.webp` |

- [ ] **Step 6: Reach each state** in `forms.webp`, `states-money.webp`, `states-activity.webp`, `states-rest.webp` and `hard.webp`. Go through their captions in order. For each, find the browser test that reaches it, put `await page.screenshot(...)` there without committing it, run that test and look. If no test reaches a state, add one that does, with a `faults` check, and commit that. Write each caption, the test that reaches it and "right" or what was corrected in the pull request.

- [ ] **Step 7: Search for old words.** `git grep -niE "every dollar|too small to draw|Tap a block" -- web tests` must find nothing. The comment at `GiveMoney.tsx:12` begins "Giving every dollar a job": change it to "Giving money jobs". Anything else it finds was missed by 7a, 7b or 11b: change it to the design's words.

- [ ] **Step 8: "Done means"**, from section 11 of the design. Tick each only with its proof in front of you.
  - [ ] 1. `npm run typecheck && npm test && npm run build && npm run test:e2e` pass.
  - [ ] 2. `screens.spec.ts` passes for every screen in sections 7 to 9, light and dark, at 320, 390, 900 and 1280 wide, each with ordinary text and with text at twice the size, setup included. No combination is skipped.
  - [ ] 3. The app was opened with invented data and compared with the pictures, screen by screen (Step 5).
  - [ ] 4. Every state in the four state pictures was reached and looks right (Step 6).
  - [ ] 5. `styles.test.ts` finds nothing left of the old look.
  - [ ] And from section 14, what no script can tell: go through Home, Give, one check-in and Settings with only the keyboard, and once with VoiceOver. Note whether a real phone was tried.

- [ ] **Step 9: Change the design's status line** to "Status: approved by Nicky 2026-12-29. Built; going live needs Nicky's go." Then `git add -A web tests docs` and commit:

```
Look through every screen, and make every notice alike

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```

- [ ] **Step 10: The pull request.** Nothing in this step is pushed, opened, merged or deployed without Nicky's go.
  - `gh pr view test/ai-connection --json state` must say `MERGED`. If it doesn't, stop here and tell Nicky the branch is ready and waiting for that one. Opened earlier, this pull request would carry the AI suggestions work too.
  - `git fetch origin && git merge origin/main` on `redesign/clean-look`. Settle any conflict, then run all of "Done means" 1 again.
  - With Nicky's go, push the branch and open one pull request into `main`. Its description has the list of captions from Step 6, what was corrected, and what was not tried, such as a real phone. It ends with a blank line and `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
  - Then stop. Merging puts it live, and that is Nicky's.
