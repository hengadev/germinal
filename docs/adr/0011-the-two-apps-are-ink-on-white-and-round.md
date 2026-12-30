# ADR 0011 — The two apps are ink on white, and round

**Status**: Accepted
**Date**: 2026-12-30

## Context

Admin and Staff were drawn as plain product screens: a neutral sans, grey lines around every block, small corners. They worked, and nobody wanted to spend time in them. Both are used on phones as much as on a computer, the Staff app at the door of an Event with many Guests to find.

`DESIGN.md` and `PRODUCT.md` describe the public site only. This is the look of the two apps.

## Decision

- **Black, white and the photos.** No colour of their own: an accent used nowhere else in the brand was refused. Colour is left to what has gone wrong or needs an answer (a refused save, money to give back, a count to deal with).
- **The letters of the logo for titles, Jost for the rest.** Page and section titles are in Gilda Display, in its one weight. Everything else is in Jost, served from the site like the other fonts. Jost draws small, so each text size of the two apps is a little larger than Tailwind's.
- **Round, where the public site is square.** A button or a field is a pill, a block has a wide radius and a pale ground in place of a line around it. The values are those of `.back-office` in `src/app.css`: a page changes none of them.
- **The menu of a computer is a panel of ink**, whatever the theme, with words and no icons; its open page is in the letters of the titles.
- **A phone gives its height to the work.** The bar at the bottom stays docked, as it was: a floating one takes room. On the page of one Event, its name takes the line of the app's name. A list shows as many rows as it can, each with its one action.
- **A Day is set in a sheet on a phone**, over the calendar, with arrows to the Day before and after; beside the calendar on a computer.

## Considered Options

- **A deep colour with white** (bordeaux, fir green, midnight blue) — refused: none of them is in the brand.
- **Bright blocks of colour** — refused: childish for what the company does.
- **The square, lined look of the public site** — refused for the apps: round shapes are what sets them apart from it.
- **A floating bar at the bottom of a phone** — refused: it takes room from the list.

## Consequences

- A new page gets the look from the shared values; it needs no radius, font or grey of its own.
- The menu's icons are gone on a computer; they stay in the reduced menu and on a phone, where a word has no room.
- On a phone, the page of an Event has no « ☰ »: the bar at the bottom leads elsewhere.
