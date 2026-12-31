# The look: clean

## What it is

White panels on a pale page, one typeface, thin lines and few colours, asked for so that "the app feels clean and we can build from there". The app is where someone gets a full picture of their money, so the figures are the loudest thing on the page. Heavy type, loud colours, thick dashed outlines, a card around every single item and several strong buttons competing on a screen are what it replaced.

Nicky approved it on 2026-12-29. The reasons and every screen are in [the design](../superpowers/specs/2026-12-29-clean-look-design.md), and the pictures, with invented figures, are in [`clean-look/`](clean-look/). Where a picture and the design differ, the design wins.

## Colours

They are in `web/src/styles/tokens.css` and nowhere else.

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
| `--progress` | `#1D5B63` | `#8FC9CF` | finished steps and promise parts, the same as `--action-text` |
| `--todo` | `#E9EDEB` | `#2D3534` | steps still to do, the same as `--track`, with a `--field` outline |

`--pad` is the space inside a panel: 18px, and 20px on desktop.

Rules:
- Colour carries meaning. Blue is bills, gold is spending, green is goals and debt. Teal is something to press. Red is a problem, always with an icon and words.
- "Short" is not a problem yet: grey, with a clock.
- Something to look at that isn't wrong ("Needs a job", "Not checked yet", Things to check) has an icon and ordinary ink or grey words, not red. Keeping red for real problems makes those easier to see.
- The promise's five parts are teal, like finished steps, not the job's colour.
- Success is ink with a tick, not green.
- Money in and out by month uses grey bars.
- Text is at least 4.5:1 against what is behind it. Step bars, fields, buttons and icons are at least 3:1.
- The light job bars are the one exception. On their track they measure 2.8 (green), 2.7 (blue) and 1.8 (gold). Dark enough to pass, gold turns brown. They are allowed because the amount and target are always written beside the bar, so nobody needs the bar to read the state.

## Type

Hanken Grotesk in three weights only, 400, 500 and 600, served by the app, falling back to the system's own font. Figures that line up under each other are tabular.

| Use | Size and weight |
|---|---|
| Large figure, one a screen | `min(2.125rem, 12vw)`, 600 |
| Front page headline | 2.125rem phone, 2.75rem desktop, 600 |
| Screen title | 1.25rem phone, 1.5rem desktop, 600 |
| App name, front page lead | 1.125rem, 600 and 400 |
| Panel heading, body | 1rem, 600 and 400 |
| Second lines, notes, labels, map words | .875rem |
| Phone tab words | `min(.75rem, 4.4vw)`, the only text this small |

Which function writes an amount:
- `exact` (`web/src/lib/amounts.ts`): amounts in lists, and large figures. Always two decimals, so columns line up: `$1,650.00`, `−$16.90`.
- `paid` (the same file): a purchase's own amount. Spending has no sign and money in has a plus: `$84.12`, `+$2,150.00`.
- `held` (the same file): what a job holds, beside its name in a choice: `$100`, `−$38`.
- `formatCents` (`core/src/money.ts`): sentences, map blocks, and the free-money figure, which is part of a sentence: `$1,650`.

Amounts in lists sit at the right and never wrap. A minus there is a real minus sign, next to the dollar sign.

## Parts

- **Panel** (`.card`): `--card`, 1px `--edge`, 10px corners, `--pad` inside, no shadow. It holds a group, never a single row of a list.
- **Inset** (`.inset`): a grey box, 8px corners, for a form or question that opens inside a panel.
- **Row** (`.rows`): 1px `--line` between rows, at least 44px high, name left, amount right, second line in `--muted`; the whole row is pressed when it leads somewhere or opens in place. It has an arrow on a line that leads to another screen and on a row that opens in place, but not in lists of jobs, bills and purchases.
- **Buttons** (`.button`, `.button.outline`, `.button.text`): filled, quiet and words only; 8px corners, 44px high, 600. When a form opens, the screen's other filled button turns quiet.
- **Fields** (`.field` around `.box`): label above, box 46px high, 8px corners, `--field` outline, `$` inside at the left. A press anywhere inside the outline reaches the field. An error has a red outline, an icon and words underneath.
- **Radio and tick** (`.choice`): a 20px mark in a 44px row, the whole row pressed. A thin line between the answers to one question, except the days of the week, which stand in two columns.
- **Large figure** (`.figure`): the amount on a line of its own, then the words that finish its sentence.
- **Job row** (`.job-line`): name and amount, bar, then status; one line where the list is at least 36rem wide. An overspent one has a second link, "Cover it", in the same row, unless it is archived.
- **Facts** (`.facts`): a name in `--muted` at the left and its value at the right, with a line between; with large text the value goes under its name.
- **Status** (`.words`): `warning` is red with a triangle, `soon` grey with a clock, `note` grey with a circled exclamation mark, `good` ink with a tick, `plain` grey without an icon.
- **Bar** (`.meter`): 6px, rounded, hidden from screen readers because the words beside it say the same. None when a job has no target.
- **Notice** (`.notice`): a panel under the title with an icon, words, and its actions as teal words.
- **Question in place** (`.inset`): opens under what it is about, in the same panel. No pop-up windows.
- **Icons** (`.icon`): one thin line style, sized in `rem`, all in `web/src/ui/Icon.tsx`.
- **Focus** (`:focus-visible`): a 2px `--action-text` outline, 2px away; on a field it is around the whole `.box`, on a row of the job lists it touches the row, and on a line of the accounts list it is drawn just inside the line, so that it never crosses the heading above.
- **Movement** (`.block`): only the map settling, and off when the device asks for reduced motion.

## Money map

Every amount is a block (`.block`), and the bigger the amount, the bigger the block. `web/src/lib/blockLayout.ts` works out where they go.

- **Tints**: a block has the tint of its kind, `--bill-tint`, `--spending-tint` or `--goal-tint` (debt too), with its name and then its amount in `--ink`, .875rem 500. An amount is never cut. A block whose words don't fit is drawn without any, and one that would be under 4px wide or high is left out.
- **Hatching**: "No job yet" has thin `--hatch` lines and an `--edge` outline, with a solid patch behind its words.
- **Key** (`.key`): under the map, a small square in the stronger bar colour for each kind present. "No job yet" joins it only when its block has no words.
- **Too small to label** (`.undrawn`): names the first three jobs without words, largest first, with their amounts, then "and N more in Jobs" as a link.
- With the device's high contrast on, the blocks and the key keep their colours, because a block without words is only its colour.
- Screen readers get a list of every amount instead.

## Rules

- Status is never by colour alone: always an icon and words. With the device's high contrast on, marks and steps still show.
- One large figure and one filled button a screen, at most.
- No panel in a panel.
- Every target is at least 44px each way.
- Text is sized in `rem`, so it grows with the person's own setting.
- It follows the device's light or dark setting. There is no switch.
- Plain and warm words. No guilt.
- Not Monarch's colours, icons, names or layouts: see [`monarch-notes.md`](monarch-notes.md).
