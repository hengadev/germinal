# Germinal — logo

The chosen logo and icons (December 2026). How they were reached is in `../logo-explorations/`.

| File | What | Use |
|---|---|---|
| `germinal-ink.svg` | The logo, ink `#171717` | On paper |
| `germinal-paper.svg` | The logo, white | On ink or over photography |
| `germinal-currentcolor.svg` | The logo, `fill="currentColor"` | Inline in code; source of `src/lib/components/Logo.svelte` |
| `icon.svg` | GER / MI / NAL, paper on an ink square, 512×512 | App icon, phone home screen, profile pictures |
| `icon-small.svg` | The capital G alone, paper on ink, 512×512 | Browser tabs and bookmarks (16–32 px) |
| `icon-admin.svg` | `icon.svg` turned over: ink on paper | The admin and staff apps' home-screen icon |
| `icon-admin-small.svg` | `icon-small.svg` turned over, with an ink keyline | The admin and staff sites' browser tabs |

**The logo** is « La graine sur le i »: « Germinal » in Gilda Display, set tight (−0.04 em, with the r–m pair opened back up by hand), the dot of the i drawn as an upright seed. It is outlined, so it needs no font. Its box is cropped to the ink, from the top of the seed to the overshoot of the round letters under the baseline.

**Rules**

- Use the drawing, never the name retyped in a font.
- The seed belongs on the i. Never as a full stop after the name: that version was set aside because it reads as a point and sits too close to another brand.
- Ink on paper, paper on ink or photography. No other colours (see `DESIGN.md`).
- `icon.svg` keeps GER MI NAL inside the maskable safe circle (radius 40%), so Android can crop it to any shape. `icon-small.svg` has a larger G with slightly thickened strokes, so it still reads at 16 px. Don't use it larger than 48 px; use `icon.svg` there.

**In the app**

- `src/lib/components/Logo.svelte`: the nav (24 px tall, `h-6`), the loading screen, the maintenance page, the printed gift card.
- `static/favicon.ico` (16, 32, 48), `favicon-16x16.png`, `favicon-32x32.png`: from `icon-small.svg`.
- `static/pwa-192x192.png` (also the apple-touch icon), `pwa-512x512.png` (also the maskable icon): from `icon.svg`.
- The admin and staff sites turn both over, so their tabs and installed apps stand apart from the public site's: `static/favicon-admin.ico` (16, 32, 48) from `icon-admin-small.svg`, `pwa-admin-192x192.png` (also their apple-touch icon) and `pwa-admin-512x512.png` (also their maskable icon) from `icon-admin.svg`. `src/hooks.server.ts` swaps them in by domain (on localhost, every page gets them), and `src/routes/manifest.webmanifest` lists them.

**Regenerate** (after changing `../logo-explorations/src/gen.py`):

```sh
python3 docs/brand/logo-explorations/src/export.py   # writes this folder
node docs/brand/logo-explorations/src/icons.mjs       # writes the favicons and PWA icons in static/
```

Then paste the new `viewBox` and path from `germinal-currentcolor.svg` into `src/lib/components/Logo.svelte`.
