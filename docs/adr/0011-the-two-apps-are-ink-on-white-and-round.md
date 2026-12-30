# ADR 0011 — The two apps are ink on white, and round

**Status**: Accepted
**Date**: 2026-12-30, amended on 2026-12-31 (beige, tables in a frame, titles in Jost, ink bars on a phone, a quieter red)

## Context

Admin and Staff were drawn as plain product screens: a neutral sans, grey lines around every block, small corners. They worked, and nobody wanted to spend time in them. Both are used on phones as much as on a computer, the Staff app at the door of an Event with many Guests to find.

`DESIGN.md` and `PRODUCT.md` describe the public site only. This is the look of the two apps.

## Decision

- **Ink, white, a beige and the photos.** No accent of their own: one used nowhere else in the brand was refused. The beige warms what was grey (the blocks, the fields, the lines, the head of a table): black and white alone read as a clinic. What waits for someone is said in ink, in a small outlined pill; red is a warm brick, kept for the words of what went wrong.
- **Jost everywhere, by weight; Gilda Display for the logo only.** The title of a page is bold, the title of a part a little less, the name that opens a row is medium, the rest is regular and what matters less is grey: what matters is seen first, by someone who discovers the app on the day. Jost is served from the site like the other fonts; it draws small, so each text size of the two apps is a little larger than Tailwind's.
- **Round, where the public site is square.** A button or a field is a pill, a block has a wide radius. A list is a table in a round frame: on a computer a beige head names the columns, so a row does not repeat them; a phone has no head and keeps one row a thing. The values are those of `.back-office` in `src/app.css` (`.table-frame`, `.table-head`, `.table-band`, `.pill`): a page changes none of them.
- **The menu is ink**, whatever the theme: a panel with words and no icons on a computer, its open page in a medium weight; on a phone, the bar at the top and the bar at the bottom.
- **A phone gives its height to the work.** The bar at the bottom stays docked, as it was: a floating one takes room. On the page of one Event, its name takes the line of the app's name. A list shows as many rows as it can, each with its one action.
- **A Day is set in a sheet on a phone**, over the calendar, with arrows to the Day before and after; beside the calendar on a computer.

## Considered Options

- **A deep colour with white** (bordeaux, fir green, midnight blue) — refused: none of them is in the brand.
- **Bright blocks of colour** — refused: childish for what the company does.
- **The square, lined look of the public site** — refused for the apps: round shapes are what sets them apart from it.
- **A floating bar at the bottom of a phone** — refused: it takes room from the list.
- **Titles in Gilda Display** — kept one day, then changed: too formal for a tool.
- **Lists as loose lines, in black and white only** — kept one day, then changed: no column heads and no levels, flat and cold.
- **A bright red for counts, banners and deletions** — changed: it shouted on a white page.

## Consequences

- A new page gets the look from the shared values; it needs no radius, font or grey of its own.
- The menu's icons are gone on a computer; they stay in the reduced menu and on a phone, where a word has no room.
- On a phone, the page of an Event has no « ☰ »: the bar at the bottom leads elsewhere.
