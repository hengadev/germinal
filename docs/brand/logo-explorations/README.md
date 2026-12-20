# Germinal — logo explorations

Eight logo directions plus two context boards, built on the brand rules in `DESIGN.md` (ink `#171717` / paper `#ffffff`, Gilda Display, flat, no radius). Every logo is outlined from the real font files, so the SVGs need no web font.

## Look at it

**The decision page:** `choose.html`, the letter-spacing comparison that settled the logo, with a live preview on the site.

**To see every board in detail:**
Open `index.html` in a browser, or serve the repo root (`npx serve .`) and go to `/docs/brand/logo-explorations/`, so the hero photo (`static/hero/hero.webp`) resolves. The labels load Gilda Display, Newsreader and Source Code Pro from Google Fonts. Offline, only the labels fall back; the logos are paths.

## Files

- `choose.html`: the decision page (generated from `src/choose.template.html` by `src/choose.py`).
- `index.html`: all ten boards on one page (generated). Boards scale down to fit narrow screens.
- `svg/`: one file per logo. `*-ink.svg` is ink on transparent; `*-paper.svg` is white, for dark grounds. `05-seuil-icon*.svg` is the square app icon (512×512).
- `src/gen.py`: the logo geometry. It outlines glyphs with fontTools and draws the custom parts (seed, sprout, seal).
- `src/export.py`: lays out the boards and writes `index.html` + `svg/`.
- `src/choose.py`: fills the decision page with the outlined logos and writes `choose.html`.
- `src/icons.mjs`: renders `../logo/icon*.svg` into the site's favicons and PWA icons (`static/`).

Regenerate after editing `src/`:

```sh
pip install fonttools   # once
python3 docs/brand/logo-explorations/src/export.py   # boards, svg/, and the final files in ../logo/
python3 docs/brand/logo-explorations/src/choose.py    # the decision page
node docs/brand/logo-explorations/src/icons.mjs       # the favicons and PWA icons in static/
```

To build a self-contained copy of the decision page, with the hero photo next to it, for hosting outside the repo (as the claude.ai artifact is):

```sh
python3 docs/brand/logo-explorations/src/choose.py --artifact <dir>
```

The fonts come from `node_modules/@fontsource/gilda-display` and `node_modules/@fontsource-variable/newsreader`, so run `pnpm install` first.

## The variants

| # | Name | Idea | Meant for |
|---|---|---|---|
| 00 | Côte à côte | 01–04 at nav size, over the home hero and in the scrolled state | Comparing the wordmarks |
| 01 | Titre | Current uppercase nav wordmark, refined and tracked 0.30em | Nav, headers |
| 02 | La graine | « Germinal. »: the full stop is an almond seed lying on the baseline | Signature, social |
| 02a | Germinal, sans graine | La graine's letters with no seed | Variant of 02 |
| 02b | La graine sur le i | The seed stands upright as the dot of the i | Variant of 02 (**recommended**) |
| 02c | Ger·mi·nal | Small upright seeds mark the syllable breaks, echoing the GER MI NAL icon | Variant of 02 |
| 03 | Le germe | Lowercase « germinal »: the dot of the i becomes two opening cotyledons | **Primary logo (recommended)** |
| 04 | Monogramme | G in a seed (vesica) outline, locked up with the wordmark | Stamp, label |
| 05 | Seuil | Gilda lowercase g, paper on ink. The g's ear already reads as a shoot | Favicon, PWA icon (pairs with 03) |
| 06 | Syllabes | GER / MI / NAL stacked, justified to one measure | Poster, avatar |
| 07 | Définition | Dictionary-entry lockup: Latin *germen*, 7th month of the Republican calendar | Manifesto, email signature |
| 08 | Sceau | Circular seal: GERMINAL · STUDIO DE CURATION, g at the centre | Ticket, packaging |
| 09 | En situation | 03 + 05 on the site's hero with the nav, a browser tab, a ticket, a signature | — |

Name rationale: *Germinal* comes from Latin *germen* (seed, germ). It is also the seventh month of the French Republican calendar, the month of germination (about 21 March to 19 April).

## Outcome

Chosen in December 2026; the final files are in `../logo/` and wired into the app (see `../logo/README.md`).

- **Logo: 02b « La graine sur le i », tightest spacing (−0.04 em).** The seed as a full stop (02) was turned down: at the end of the name it reads as a point and sits too close to another brand. The client then asked for tighter spacing; `gen.GRAINE_I_SPACING` holds the levels compared and `gen.LOGO_SPACING` the one chosen.
- **Icon: 06 GER MI NAL**, with **the capital G alone** at 16–32 px (browser tabs, bookmarks), where three lines can't be read.
- The other directions (01, 03–05, 07, 08) were set aside. 07 still uses the full-stop seed; 08's « Studio de curation » is draft wording.
- `choose.html` is the last decision page (letter spacing), also the claude.ai artifact « Germinal logo: letter spacing ».
