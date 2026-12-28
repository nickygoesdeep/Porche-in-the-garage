# The look: Blocks

Chosen by Nicky on 2026-12-26 from three options. Money is drawn as shapes: the bigger the amount, the bigger the block. Money with no job is an empty dashed outline waiting to be filled.

Pictures (invented figures): `blocks-light.png` (phone Home, Jobs, check-in; desktop Home), `blocks-desktop.png` (desktop Jobs, check-in), `blocks-dark.png` (phone, dark).

## Colours

| Token | Light | Dark | Use |
|---|---|---|---|
| ground | `#EDF0F8` | `#101229` | page |
| card | `#FFFFFF` | `#1D2044` | cards, tab bar, side rail |
| ink | `#191B3A` | `#F1F2FB` | text |
| muted | `#525673` | `#B0B5D2` | secondary text |
| line | `#D3D8E8` | `#2E3358` | hairlines |
| action | `#3347D6` | `#3347D6` | filled buttons, white text on it |
| action text | `#3347D6` | `#A9B5FF` | links, dashed outlines, selected tab |
| selected | `#E4E8FB` | `#2C3270` | selected tab background |
| step to do | `#C5CCE4` | `#3A3F6B` | unfinished check-in and setup steps |
| done | `#3347D6` | `#A9B5FF` | finished steps and filled promise parts, at least 3:1 against "to do" and the card |
| warning | `#B83A1E` | `#FF9F8A` | short or overspent: outline, icon and words |
| good | `#0C6650` | `#86DCC2` | ready: icon and words |
| block: bill | `#FFCB47` | same | always with text `#191B3A` |
| block: spending | `#9ADBC5` | same | always with text `#191B3A` |
| block: goal, debt | `#3347D6` | same | always with white text |
| fill: bill | `#FFCB47` (short: `#FFE7A8`) | `#6A5214` (short: `#57430F`) | level behind text in a job tile |
| fill: spending | `#9ADBC5` | `#1E5C4D` | same |
| fill: goal, debt | `#C9CFF5` | `#3A4388` | same |

## Type

Bricolage Grotesque, weights 500 to 800, served with the app (no request to a font company), falling back to system sans. Tabular figures for money. Page title 26 on a phone, 36 to 44 on desktop, weight 800. Body 16 to 17. These are at the browser's usual text size: they are written in `rem`, and grow when the person chooses larger text. Nothing under 12, and only tab labels are that small.

## Shapes

- Corner radius: 12 blocks, 14 buttons, 16 cards and tiles.
- Buttons are at least 54 high for the main action, and every target at least 44.
- "No job yet" is always a 3px dashed outline in the action text colour on a card background. Nothing else uses that outline except a suggestion not placed yet.
- Job tile: name at the top, amount and one line of status at the bottom, a level filling from the bottom. The warning outline sits on top of the fill.
- The money map sizes blocks by amount. Any block too small for its label joins "N others"; a label never spills or shrinks below 13. A negative job has no area, so it is listed below the map with its warning. The map has a text equivalent for screen readers.

## Rules

- Status is never colour alone: always an icon and words.
- Four tabs on a phone, a side rail with the same four plus Settings on desktop (from 900 wide). The check-in is full-screen with its own progress bar and a close button that keeps progress.
- Follows the device's light or dark setting. Movement is brief and off when the device asks for reduced motion.
- Tone: plain and warm. No guilt.
