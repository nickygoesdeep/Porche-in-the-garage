# The clean look: design

Status: approved by Nicky 2026-12-29, after a check by a fresh reviewer. Not built yet.

Replaces the look in `docs/design/look.md` ("Blocks") and the screen layouts in the first design. It changes how the app looks and some of its words. What the app does, stores and calculates stays the same.

Labels: **[Nicky]** = decided by Nicky. **[Call]** = the author's decision, open to correction.

Pictures, all with invented figures, in `docs/design/clean-look/`:

| File | Shows |
|---|---|
| `desktop.webp` | Home, Jobs, a job, Give, Activity, Accounts, Settings, front page |
| `phone-money.webp` | Home, Jobs, a job, editing a job, Give, Accounts |
| `phone-activity.webp` | Activity, a purchase, Things to check, import, AI suggestions, undo |
| `phone-rest.webp` | front page, setup, check-in, Settings, consent, deleting an account |
| `hard.webp` | 20 jobs, too much assigned, one huge job, long names at 320 wide with text at 100%, nothing needing attention, no money |
| `dark.webp` | four phone screens in the dark theme |
| `forms.webp`, `states-money.webp`, `states-activity.webp`, `states-rest.webp` | forms, errors, empty, loading, saved, offline |

`drawing.css` and `map-layout.ts` in the same folder are what the pictures were made with. They are the reference for exact spacing and the map's sums. They are not app code: don't import them.

If a picture and this document differ, this document wins. Known differences: Things to check and one Activity list still show purchases with a minus; the import picture gives the new balance as a sentence; "Too small to label" shows cents; the promise's parts are drawn gold; the "new card charges" heading in `states-money.webp` isn't the app's wording.

## 1. Intent and why

**[Nicky]** The app looks "AI coded" and needs cleaning up. Nicky was shown three directions, picked none, and asked for something inspired by Monarch, "so the app feels clean and we can build from there". They then approved a drawing of phone and desktop Home and Activity.

What made it look machine-made: heavy type, loud indigo and yellow, thick dashed outlines, large rounded cards around every single item, tiles that fill like tanks, and several strong buttons competing on a screen.

The app is where someone gets a full picture of their money. The figures should be the loudest thing on the page.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Calm, plain screens: white panels on a pale page, one typeface, thin lines, few colours.
2. Each screen has one large figure at most and one filled button at most.
3. The same thing looks the same everywhere: a job, a purchase, a form, a warning.
4. Every screen and state the app has today is still there and still works on a phone, on a desktop, in light and dark, at 320 wide, and with text at twice the size.
5. A base that charts and reports (playground parts b to e) can be added to without another redesign.

**Non-goals**: charts; listing purchases on a job's page; new steps for connecting ChatGPT (they wait until that connection has been tried); changes to rules, sums, database, or what connected AIs read; a theme switch; a new name or logo.

**Anti-goals**: this is a failure if
- it could be mistaken for Monarch: its colours, icons, names, wording and exact layouts are not used;
- something people can do or read today goes missing;
- a warning gets harder to notice, or depends on colour;
- the money map, which is this app's own idea, becomes decoration.

## 3. Constraints

- The project rules in `CLAUDE.md` hold: whole cents, 44pt targets, status never by colour alone, reduced motion, light and dark, `APP_NAME`, invented data only.
- The site's policy allows fonts only from the site itself, and no `data:` fonts.
- Text sizes are in `rem`, so they grow with the person's own setting.
- `overview()` in `core/` stays as it is, because connected AIs read it.
- `formatCents` stays as it is, because AI wording and exports use it.

## 4. Approaches

| | What it was | Trade-off |
|---|---|---|
| Statement | like a well set bank statement, almost no colour | clearest for figures, but plain and a little cold |
| Color field | the money map fills the screen edge to edge | most distinctive, but loud |
| One bar | all money as one divided bar with lists under it | compact, but small jobs disappear |
| **Clean** | white panels, thin lines, a soft money map, lists with small bars | familiar rather than striking |

**[Nicky]** picked Clean ("Yes, build from this"). It keeps the money map as the app's own signature, in quieter colours.

For building it, two ways were considered. **[Call]** One branch and one pull request, in the order in section 12, with each step reviewed and passing its tests. The other way, a pull request per step, would put a half-changed look on the live site for days, because everything merged to `main` goes live.

## 5. The look

### Colours

| Token | Light | Dark | Use |
|---|---|---|---|
| `--ground` | `#F3F5F4` | `#121615` | page |
| `--card` | `#FFFFFF` | `#1B201F` | panels, bars at the top and bottom |
| `--ink` | `#1B2321` | `#EDF1EF` | text |
| `--muted` | `#5D6865` | `#A3AEAA` | second line, notes |
| `--line` | `#E6EAE8` | `#2A3130` | lines between rows |
| `--edge` | `#DFE4E2` | `#2A3130` | panel outline |
| `--field` | `#7B8783` | `#7A8782` | outline of fields and quiet buttons |
| `--track` | `#E9EDEB` | `#2D3534` | empty part of a bar, disabled button |
| `--action` | `#1D5B63` | `#8FC9CF` | filled button |
| `--on-action` | `#FFFFFF` | `#0F2428` | words on it |
| `--action-text` | `#1D5B63` | `#8FC9CF` | links, selected tab |
| `--warning` | `#A63D2F` | `#F0A093` | overspent, overdue, too much assigned, failed |
| `--bill`, `--spending`, `--goal` | `#6D93C4`, `#D6A94F`, `#5B9A8B` | `#83A7D6`, `#D9B267`, `#6FAE9F` | bars, small squares, the map's key |
| `--bill-tint`, `--spending-tint`, `--goal-tint` | `#DAE5F3`, `#F5E8C9`, `#D5E7E2` | `#2C3D54`, `#51432A`, `#2A4841` | map blocks |
| `--hatch` | `#DDE3E0` | `#333C3A` | lines in the "No job yet" block |

`--progress` (finished steps) becomes the same as `--action-text`, and `--todo` the same as `--track`, with a `--field` outline on steps still to do. Existing token names are kept. `--selected`, `--good`, `--block-ink`, the `--*-fill` tokens and `--warning-on-fill` go once nothing uses them.

Rules:
- Colour carries meaning. Blue is bills, gold is spending, green is goals and debt. Teal is something to press. Red is a problem, always with an icon and words.
- "Short" is not a problem yet: grey, with a clock.
- Something to look at that isn't wrong ("Needs a job", "Not checked yet", Things to check) has an icon and ordinary ink or grey words, not red. **[Call]** Today these use the warning colour. Keeping red for real problems makes those easier to see; every icon and word stays.
- The promise's five parts are teal, like finished steps, not the job's colour.
- Success is ink with a tick, not green.
- Money in and out by month uses grey bars.
- **[Call]** The light job bars keep the approved colours. On their track they measure 2.8 (green), 2.7 (blue) and 1.8 (gold), under the 3 that `look.md` asks for. Dark enough to pass, gold turns brown. The amount and target are always written beside the bar, so nobody needs the bar to read the state. The 3:1 rule stays for step bars, fields, buttons and icons. Text stays at 4.5 or more.

### Type

Hanken Grotesk in 400, 500 and 600 only, served by the app.

| Use | Size and weight |
|---|---|
| Large figure, one a screen | `min(2.125rem, 12vw)`, 600 |
| Front page headline | 2.125rem phone, 2.75rem desktop, 600 |
| Screen title | 1.25rem phone, 1.5rem desktop, 600 |
| Panel heading, body | 1rem, 600 and 400 |
| Second lines, notes, labels, map words | .875rem |
| Phone tab words | `min(.75rem, 4.4vw)`, the only text this small |

Lists always show cents (`$1,650.00`) so columns line up. Sentences, map blocks and the line under the map keep the short form (`$1,650`). This needs a second function for lists; amounts sit at the right and never wrap. A minus is a real minus sign next to the dollar sign.

### Parts

- **Panel** (`.card`): `--card`, 1px `--edge`, 10px corners, 18px padding (20 on desktop), no shadow. It holds a group, never a single row of a list. The lone figures on Home (net worth, next check-in) are the exception. No panel inside a panel; a form or question that opens in place may be a grey inset.
- **Row**: 1px `--line` between rows, at least 44 high. Name left, amount right, second line in `--muted`. When a row leads somewhere or opens in place, the whole row is pressed. An arrow says so on a line that leads to another screen and on a row that opens in place; rows in lists of jobs, bills and purchases have none, as in the pictures.
- **Buttons**: 8px corners, 44 high, 600. Filled (one a screen at most), quiet (white with a `--field` outline) and words only. Disabled is `--track` with `--muted` words. When a form opens, the screen's other filled button turns quiet.
- **Fields**: label above in .875rem 500, box 46 high, 8px corners, `--field` outline, `$` inside at the left. An error has a red outline, an icon and words underneath.
- **Radio and tick**: 20px mark in a 44px row, the whole row pressed.
- **Bar**: 6px, rounded, hidden from screen readers because the words beside it say the same. No bar when a job has no target.
- **Notice** (offline, save not confirmed, timezone): a panel under the title with an icon, words, and its actions as teal words.
- **Question in place** (undo, delete, archive, disconnect): opens under what it is about, in the same panel. No pop-up windows.
- **Icons**: one thin line style, sized in `rem`. New ones needed: search, arrow down and up, plus, minus, and a circled exclamation mark for notes that aren't problems. Redrawn: jobs, activity, accounts, settings, warning.
- **Focus**: 2px `--action-text` outline, 2px away.
- **Movement**: only the map settling, as today, and off when the device asks for that.

### Frame

- **Phone**: four tabs at the bottom, no filled pill. The selected one is teal, in 600 and `aria-current`. Settings is the icon at the top right of Home.
- **Desktop, from 56.25em**: the side rail becomes a white bar at the top with the app's name, the four places, and Settings at the right. The selected one has a line under it. Content is 1200 wide at most and centred, with a wide column and a 360 column (300 below 1100px). Screens that are one list or form are a single 720 column.
- There is still one `<nav aria-label="Main">` in the page.
- Check-in and setup have no tabs: "Step 4 of 6" and a bar at the top left; Close at the right in the check-in, Settings and Sign out in setup.

## 6. The money map

Used on Home, Give, check-in step 4, setup step 3 and the front page.

- Blocks are tints with 5px corners and 3px gaps. All words are .875rem 500: name, then amount.
- **Every amount is drawn**, down to the smallest size below. "N others" goes. A block whose words don't fit is drawn plain. Words are tried whole, then cut to one line with dots if at least 56px is free, then left off. An amount is never cut.
- Under the map, "Too small to label:" names the first three unlabelled jobs with amounts, largest first, then "and N more in Jobs" as a link.
- **[Call]** A block is never drawn smaller than 0.4% of the map, so tiny jobs look slightly larger than their true share. No block may have a width or height below 4px after the gap; one that would is left out and named under the map.
- "No job yet" is a hatched block, no dashes, with a solid patch behind its words. It shows no amount where the large figure is directly above. The front page has no large figure, so there it shows its amount.
- A key says Bills, Spending, Goals, using the stronger bar colours, and only the kinds present. "Goals and debt" when there is a debt job. "No job yet" joins the key when its block is too small for words, and is never in the "too small" line.
- Height: 14.375rem on a phone (18.75rem with more than 10 blocks); 13.5rem when wider than 37.5rem (16.5rem with more than 10); 12rem on Give on a phone; 23.75rem on the front page on desktop.
- The list for screen readers stays, with every job.
- `map-layout.ts` is the worked version of `web/src/lib/blockLayout.ts`, with each change marked. Three things are still to add to it: the 4px limit; room for the amount in the free block where it shows one (front page); and two letter widths that are slightly low, `#` to .72 and `Q` to .80.

## 7. The money screens

**Home, phone.** In order:
1. The large figure, "has no job yet", Give it a job, and the map. The heading stays the whole sentence, "$3,821.88 has no job yet", for screen readers and for where focus lands. The word "Home" above it is plain text.
2. What is waiting: check-in, AI suggestions, the promise with its five parts, and, for a week, the note when a settled promise's number has changed since. "Nothing happens until you decide." stays under one suggestion as well as several.
3. Needs attention: every overspent job, largest first (archived ones too, as today), then up to three overdue or short bills by date. "See all jobs" at the right. When nothing needs attention it becomes "Next bills" with the next three. With neither, no panel.
4. Net worth.

**Home, desktop.** Wide column: figure and map, then Jobs. Up to eight jobs are all listed, plus any archived job that is overspent. From nine, the list is headed "Jobs to look at", with See all jobs, and holds: every overspent job (archived too), every overdue bill, then the next three bills by date whether short or ready. If that makes fewer than six, `homeTiles`' order fills it up to six. So nothing Home warns about or lists today is lost. 360 column: net worth, what is waiting, Latest purchases (the newest five, with See all).

Latest purchases is new on Home, and in the picture Nicky approved. It uses data already loaded. It is hidden when there are none.

**Home, other states.**
- Nothing free: "All your money has a job", a tick, no button.
- Too much assigned: one panel with a red icon, the sentence, where to take it back from, and Take it all back (filled). The map goes in the panel below.
- No money: "No money to give a job yet", no map. No jobs: the map is one hatched block.

**Jobs.** One panel, grouped Bills, Spending, Goals and debt, with empty groups left out. A job on a phone is name and amount, bar, status. On desktop it is one line: name, bar, amount, status; it folds when narrow. An overspent row has a second link, "Cover it", beside the link that opens the job; both go to the job's page. Free money is a line at the top on a phone and in the 360 column on desktop. Archived jobs come last. With no jobs, Add a job is the filled button. New job opens at the top.

**A job.** Name with Edit and Archive. First panel: large figure, "in this job", bar, status, Put money in (filled) and Take money out. When overspent, Cover $X is the filled one. Any form opens straight under this panel. Then Next due, the facts, Money moved lately. On desktop, Next due and facts are in the 360 column.

**Give your money jobs.** Large figure and map, suggestions, Choose for yourself, Leave $X for later. Each suggestion is one full-width row: reason, amount, plus (minus when taking back). "Place them all for me" is quiet **[Call]**, so nobody presses it before reading the list. From and To are always stacked, so the amount in each can be read.

**Accounts.** Two groups, Money to give jobs and Net worth only. A row opens in place for a new balance, renaming or archiving, replacing the Change button on each; screen readers still hear "Change Everyday". Money owed is negative; screen readers hear "You owe". Net worth is first on a phone and in the 360 column on desktop. Net worth over time stays a list.

## 8. The activity screens

**Activity.** Things to check and the month's money in and out come first, then search and filters, then one panel of purchases with the date in a left column, shown once a day. On a phone the month line opens the full months. On desktop: filters and a table with Date, Name, Job, Account, Amount; Things to check, Past imports, rules and Money in and out in the 360 column. In the markup each day keeps its own section and heading, and `content-visibility` stays, for long lists.

**[Call]** Purchases lose their minus sign, and money in gets a plus. Screen readers hear "paid" or "money in". This holds wherever a purchase or a shop's total is a figure of its own: Activity, a purchase's page, Latest purchases, Things to check, import. Sentences written by the app ("Added -$12.50 at Shop") keep their words, and so do balances and differences, where a minus means below zero.

**One purchase.** Large amount, facts, then Edit, Delete and "It's a move between my accounts". Edit replaces the facts in place. The "Always put Bakery in Groceries?" offer sits above, after a change. The Things to check link stays at the bottom.

**Things to check, import, past imports, rules.** One 720 column, one panel per kind of question. Things to check has no filled button, because every answer is equal. Import keeps its steps, with "Choose a file" in place of the browser's own button; the new balance is shown as Now and After.

**AI suggestions.** Grouped by AI and piece of work, as today, with later groups closed behind "Look at N suggestions". One panel per suggestion, with the reason, the changes, and an "Altogether" table of Now and After. Each group with several has its own "All N together": last in the group on a phone; on desktop beside its group in the 360 column, staying in view while that group is on screen. Only the first open group has a filled button: Approve when it holds one suggestion, "Approve all N" when it holds several. Every other Approve is quiet.

**What AIs have changed.** Same grouping and order as today: one panel per piece of work, newest first, with the AI, its title, how many were approved, "Undo all N" and its progress in the heading; under it each change with its own Undo. Questions about one change open under that change, and questions about the whole group open under the heading, as a grey inset, not another panel. "Undo anyway" is quiet **[Call]**, because it leaves jobs holding more than the person has.

## 9. The other screens

**Front page.** Headline, one line, Continue with Google, the reassurance, the example map, Privacy and Terms. On desktop, words left and map right.

**Setup and check-in.** Title and one line of explanation on the page, then panels. The step's main button and Back come at the end of the page, not stuck to the bottom. One 720 column on desktop, so the width never jumps between steps. Accounts to compare are one panel; starter jobs are one panel per kind, with fields opening under each tick; the promise's fields open under the chosen idea.

**Settings.** Order, on every size: Connected AIs, Your data, Check-in day, Timezone, Leaving, then Privacy and Terms. On desktop the first two are in the wide column. **[Call]** This puts the AIs, which people come back to, before the check-in day, which is set once. An account that isn't set up yet shows only the parts it has today.

**Consent.** One panel for who is asking, one for what it may do, then Let it look and Don't connect. Every line of today's text stays.

**Deleting an account.** As today, in panels. The button is teal, not red: typing the word is the safeguard.

**Privacy and Terms.** Plain text on the page, 720 wide, line height 1.5.

**Every screen**: loading, offline, couldn't load, save not confirmed and "Back to your check-in" keep today's words and rules. What is off while offline stays off.

## 10. Words that change

Everything not listed keeps today's words.

| Today | New | Why |
|---|---|---|
| Give every dollar a job (front page) | Know what your money is for | too close to YNAB's slogan **[Call]** |
| Give every dollar a job (Give, check-in, setup) | Give your money jobs | same |
| Every dollar has a job | All your money has a job | same |
| "to give every dollar a job" (Terms) | to give your money jobs | same |
| Give every dollar a job, and check in once a week. (`index.html`) | Know what your money is for, and check in once a week. | same |
| Give every dollar a job. (manifest) | Know what your money is for. | same |
| See what your money is for, find what's still free, and check in once a week for about three minutes. | Find what's still free, and check in once a week for about three minutes. | the headline says the first part |
| Start your check-in, 3 min | Your check-in is ready, About 3 minutes | approved picture |
| Claude left 1 suggestion | Claude has a suggestion, then what it is | approved picture |
| Your AIs left 4 suggestions | Your AIs have 4 suggestions | same |
| Dining is overspent by $16.90 (Home) | a job row: Dining, −$16.90, Overspent, Cover it | |
| $80 short, Jan 18 | $80 short, due Jan 18 | |
| (new heading in import) | If you import | heads the Now and After table |
| Over time. An account counts from the day you added it. | Net worth over time, An account counts from the day you added it. | as in the pictures |
| Import a bank file (button on a phone) | Import; screen readers still hear the whole name | as in the pictures |
| Too small to draw | Too small to label | they are drawn now |
| Tap a block to place it. | Tap one to place it. | they are rows now |
| You owe $2,205.10 (on screen) | −$2,205.10 | one rule for money owed |

The instructions connected AIs read (`api/_lib/tools.ts`) keep their words.

On Home and Jobs an overdue bill uses the same words: "Overdue since Jan 2, $39 short".

## 11. Files, tests and proof

**Styles.** `web/src/theme.css` (1,673 lines) is split into files by job, loaded from `theme.css` in the same order. A trial split built to an identical file. Tests find things by class name in many places: `.card`, `.txn`, `.block`, `.parts .done`, `.suggestion`, `.standing`, `.change`, `.decide`, `.notice`, `.facts`, `.cards`, `.hint`, `.undrawn` and more. Keep a name wherever its part survives; search the tests before renaming or removing any. `.bar`, `.row`, `.day` and `.job` are already used for other things, so new parts need new names, such as `.job-line` and `.meter`.

**Font.** Replace the Bricolage package with the Hanken Grotesk one from the same maker (`@fontsource-variable/hanken-grotesk`; confirm it exists and its licence when installing). Write the app's own `@font-face` rules for Latin, extended Latin and Vietnamese. The package's own stylesheet also includes a 1.6 KB file that the build would turn into a `data:` font, which the site's policy blocks. `sw.js` keeps a font only once it has been asked for, not when it stores the build, and never deletes old ones; fix both, with a test.

**Also**: `theme-color` in `index.html`, the manifest, `icon.svg` and its four PNGs; `look.md` rewritten for this look, and the old `blocks-*.png` pictures removed.

**Code that changes shape**: `JobTile` becomes a row; `jobWords` gains a `soon` tone for short; Home needs its own small picker for "needs attention"; `blockLayout` returns every block, with a list of those without words; a list-only money format.

**Tests to change on purpose**, in the same commit as what they cover: `contrast.test.ts` (new tokens, and it must read every css file), `blockLayout.test.ts`, `jobs.test.ts`, `noMoney.spec.ts`, `screens.spec.ts` (dark page colour), and every spec that expects a word, sign or class this document changes. Known: `daily`, `checkin`, `suggestions`, `activity`, `accounts`, `figures`, `setup`, `layout`, `settling`, and `said`, whose "You owe" check becomes a check of what screen readers hear. Before each step, search the tests for the words and classes it touches. No test is loosened or removed to make a change pass.

**A trap**: `tests/e2e/faults.ts` finds things by class name. After a rename it would still pass while checking less. Its lists are updated with each new part, and its exception for tiles is removed. Its check for amounts cut in two only knows `$` and `-$`; it must also know the real minus sign and the plus. `layout.spec.ts` has its own copy of these checks, which needs the same.

**Done means**
1. `npm run typecheck && npm test && npm run build` and every browser test pass.
2. The existing checks for sideways scrolling, cut words, 44px targets and contrast run on every screen in sections 7 to 9, in light and dark, at 320, 390, 900 and 1280 wide, and at twice the text size.
3. The app is opened with invented data and compared with the pictures, screen by screen.
4. The states in the four state pictures can each be reached and look right.
5. An unused-class check finds nothing left of the old look.

## 12. Order

The branch starts from the AI suggestions work (`test/ai-connection`), because it redraws those screens. Its pull request opens after that one is merged.

1. Split the css. Nothing looks different.
2. Font and weights.
3. Colours, buttons, fields, panels, icons, `look.md`.
4. Top bar and tabs.
5. The map.
6. Job rows, Jobs, a job.
7. Home, Give.
8. Activity and its screens.
9. Accounts, AI suggestions, what AIs changed.
10. Setup and check-in.
11. Settings, consent, front page, legal, deleting.
12. A last look through every screen, removing what is no longer used.

No database change. Going live needs Nicky's go, as always.

## 13. Left to the builder

Class and component names; how rows fold between sizes; exact spacing where `drawing.css` and the page disagree by a pixel or two; how the closed selects show long values at twice the text size (they may be cut there today; the full value must be readable somewhere); how the map settles.

## 14. Not known yet

- The pictures are drawings, not working screens. They were measured by script for contrast, width and target size, but not with a keyboard, a screen reader or a real phone.
- "Not like Monarch" was checked against its public pages and one review video, not the product itself.
