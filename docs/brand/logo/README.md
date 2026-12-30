# Germinal — logo

The chosen logo and icons (December 2026). How they were reached is in `../logo-explorations/`.

| File | What | Use |
|---|---|---|
| `germinal-ink.svg` | The logo, ink `#171717` | On paper |
| `germinal-paper.svg` | The logo, white | On ink or over photography |
| `germinal-currentcolor.svg` | The logo, `fill="currentColor"` | Inline in code; source of `src/lib/components/Logo.svelte` |
| `icon.svg` | GER / MI / NAL, paper on an ink square, 512×512 | The Staff app's home-screen icon, the public site's bookmarks, profile pictures |
| `icon-admin.svg` | The same with « le bandeau »: ADMIN on a reversed line under it | The Admin app's home-screen icon |
| `icon-small.svg` | The capital G alone, paper on ink, 512×512 | The browser tabs of the public site and of the staff site (16–32 px) |
| `icon-admin-small.svg` | The G with a line under it | The admin site's browser tabs |
| `staging/` | The same four icons, ink on amber `#f59e0b` | Staging, and only staging |

**The logo** is « La graine sur le i »: « Germinal » in Gilda Display, set tight (−0.04 em, with the r–m pair opened back up by hand), the dot of the i drawn as an upright seed. It is outlined, so it needs no font. Its box is cropped to the ink, from the top of the seed to the overshoot of the round letters under the baseline.

**Rules**

- Use the drawing, never the name retyped in a font.
- The seed belongs on the i. Never as a full stop after the name: that version was set aside because it reads as a point and sits too close to another brand.
- Ink on paper, paper on ink or photography. No other colours (see `DESIGN.md`). One exception: an icon on amber is staging's. The amber says which environment it is, so it never goes on anything in production.
- On an app's icon, Germinal comes first and the app's name second. Most people only have the Staff app, so it wears the plain icon; the Admin app is the one that says its name. The browser tabs follow the same rule: the plain G for the public site and Staff, a line under it for Admin. Never another letter: alone in a tab, an A reads as another application.
- `icon.svg` and `icon-admin.svg` keep their drawing inside the maskable safe circle (radius 40%), so Android can crop them to any shape. The `-small` icons have one larger capital with slightly thickened strokes, so it still reads at 16 px. Don't use them larger than 48 px; use `icon.svg` or `icon-admin.svg` there.

**In the app**

- `src/lib/components/Logo.svelte`: the nav (24 px tall, `h-6`), the loading screen, the maintenance page, the printed gift card.
- `static/favicon.ico`, `favicon-admin.ico` (16, 32, 48 each): from the two `-small` icons. `favicon-16x16.png` and `favicon-32x32.png` are the G again.
- `static/pwa-192x192.png` (also the apple-touch icon) and `pwa-512x512.png` (also the maskable icon): from `icon.svg`. `pwa-admin-192x192.png` and `pwa-admin-512x512.png`: the same from `icon-admin.svg`.
- `static/staging/`: the same names, from `staging/`.
- `src/lib/server/site-head.ts` picks them by site and environment, for the page head and for the manifest. Only the Admin and Staff apps have a manifest: the public site is not an app.
- A phone reads the icon when the app is installed. On an iPhone, an app already installed keeps its old icon until it is removed and added again.

**Regenerate** (after changing `../logo-explorations/src/gen.py`):

```sh
python3 docs/brand/logo-explorations/src/export.py   # writes this folder
node docs/brand/logo-explorations/src/icons.mjs       # writes the favicons and PWA icons in static/
```

Then paste the new `viewBox` and path from `germinal-currentcolor.svg` into `src/lib/components/Logo.svelte`.
