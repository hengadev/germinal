---
name: Germinal
description: Editorial cultural-studio site for curated events and a standing artist roster — near-monochrome, serif-forward, flat by default.
colors:
  ink: "#171717"
  ink-soft: "#525252"
  paper: "#ffffff"
  surface: "#ededed"
  surface-hover: "#e0e0e0"
  surface-active: "#d4d4d4"
  muted: "#f4f4f5"
  pale-sky: "#e1f3fe"
  pale-sky-ink: "#082f49"
  crimson: "#e21d48"
  amber: "#f59e0b"
typography:
  display:
    fontFamily: "Gilda Display, serif"
    fontSize: "clamp(2.25rem, 6vw, 6rem)"
    fontWeight: 400
    lineHeight: 1.1
    letterSpacing: "normal"
  body:
    fontFamily: "Newsreader, serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "Newsreader, serif"
    fontSize: "0.625rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.15em"
  poster:
    fontFamily: "Gilda Display, serif"
    fontSize: "3.4rem"
    fontWeight: 400
    lineHeight: 1.12
    letterSpacing: "normal"
  poster-sm:
    fontFamily: "Gilda Display, serif"
    fontSize: "1.65rem"
    fontWeight: 400
    lineHeight: 1.18
    letterSpacing: "normal"
  mono:
    fontFamily: "Source Code Pro, monospace"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "normal"
rounded:
  none: "0px"
  button: "5px"
  input: "9px"
  card-sm: "10px"
  card-inner: "15px"
  card: "16px"
  card-lg: "20px"
  full: "9999px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    padding: "12px 24px"
  button-primary-hover:
    backgroundColor: "{colors.ink-soft}"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.none}"
    padding: "12px 24px"
  button-outline-hover:
    backgroundColor: "{colors.surface}"
  event-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
---

# Design System: Germinal

## 1. Overview

**Creative North Star: "The Editorial Sanctuary"**

Germinal reads like a magazine profiling a studio, not a platform selling tickets. The default register is calm and restrained: near-black ink on white paper, a display serif carrying the emotional weight of headlines, generous whitespace, and thin dividers standing in for card chrome. Nothing about the resting state raises its voice — no shadows, no rounded softness, no color noise. That calm is deliberate, not timid: the confidence is in what's left out.

The one deliberate exception to that flatness is the Threshold Rule (§4): a VIP Seating inverts to an ink block, marking it as behind a threshold.

This system explicitly rejects two things named in PRODUCT.md: the generic ticketing-platform look (thumbnail card grids, marketplace density, badges scattered everywhere) and the corporate SaaS aesthetic (startup-cream backgrounds, hero-metric sections, dashboard chrome bleeding into public pages). Germinal is a cultural brand being read, not a product being adopted.

**Key Characteristics:**
- Near-monochrome surfaces (ink / paper / grays) with two functional accents (amber, crimson) held in reserve; colour comes from the projects: their photographs in full colour, and one deep tint per project on the home page (see the Project-Colour Rule)
- Serif-forward typography pairing a display serif (headlines) with a text serif (body) — no grotesque/geometric sans anywhere in the core voice
- Flat by default: no shadows, no rounded corners, depth conveyed by whitespace; photographs in full colour at rest

## 2. Colors

Almost monochrome: ink and paper carry the entire resting-state palette, with grayscale surface steps for structure and two small functional accents held in reserve.

### Primary
- **Ink** (#171717): the near-black used for all primary text and, inverted, as the background for access-gated (threshold) content. Carries the brand's authority — it is used, not merely available.
- **Paper** (#ffffff): the resting background for nearly every surface. Public pages are built on white, not off-white — there is no cream/sand tint anywhere in the system.

### Secondary
- **Ink Soft** (#525252): secondary/alt body text (`--foreground-alt`) and the button hover state for primary actions — a controlled step down from full ink, never a light gray.
- **Label Gray** (#767676, `--muted-foreground` on the public site): the lightest text allowed on white: small labels, mono facts, placeholders, a link that is not the current one. Sentences use Ink Soft or ink. It was ink at 40% until January 2027, too faint to read; Admin and Staff set their own value under `.back-office`.

### Tertiary (functional accents, used sparingly)
- **Amber** (#f59e0b): the `--tertiary` token. Reserved for a single functional signal — e.g. a countdown/urgency moment (checkout timer) — never used decoratively across sections. Outside the pages it has one other meaning: an amber icon is staging's (`docs/brand/logo/README.md`).
- **Crimson** (#e21d48): the `--destructive` token. Errors and destructive actions only.
- **Pale Sky** (#e1f3fe) with **Pale Sky Ink** (#082f49) as its paired text color: a soft accent pairing reserved for low-emphasis informational tags. Currently under-used relative to its definition in the token set — treat as available, not as a call to introduce blue accents broadly.

### Neutral
- **Surface** (#ededed) / **Surface Hover** (#e0e0e0) / **Surface Active** (#d4d4d4): the grayscale step used for subtle section backgrounds, image placeholders, and interactive-state layering — never a substitute for the ink/paper contrast that carries text.
- **Muted** (#f4f4f5): background for the softest UI chrome (e.g. hover states in navigation drawers).

### Named Rules
**The No-Warmth Rule.** Every neutral in this system is a true gray (near-zero saturation), never tinted warm or cool. Paper is `#ffffff`, not a cream or sand approximation — that warm-neutral drift is the default AI reads as "safe," and it is explicitly rejected here.

**The Project-Colour Rule.** Surfaces stay black, white and gray so that very different projects fit side by side. Colour enters only through a project: its photographs, and its tint, a deep colour chosen in Admin › Portfolio and used as the background of its band on the home page (ink when none). The text on a tint is computed so it always reads: a warm off-white on a dark tint, ink on a light one, hairlines at 30% of the text colour. Never a bright tint, never a tint on anything but a project's own band.

**The Reserve Rule.** Amber and crimson each serve exactly one functional purpose (urgency, error) and must never be introduced as decorative accents, section dividers, or badge-filling colors. Their rarity is what makes them legible as signals.

## 3. Typography

**Display Font:** Gilda Display (serif)
**Body Font:** Newsreader (serif)
**Label/Mono Font:** Source Code Pro (monospace) — reserved for data: prices, codes, timers, IDs

**Character:** A serif-on-serif pairing, deliberately not serif+sans. Gilda Display is a high-contrast, decorative display face used exclusively for headlines and the logo; Newsreader is a low-contrast, highly readable text serif carrying body copy and UI labels. The contrast is in weight and register — display vs. text — not in typeface family, which keeps the voice singular and literary rather than "corporate-serif-plus-utility-sans."

### Hierarchy
- **Display** (400, `clamp(2.25rem, 6vw, 6rem)`, line-height 1.1, Gilda Display): hero headlines and top-of-page h1/h2s. Never exceeds a 6rem ceiling — the system is confident, not shouting.
- **Headline** (400, 1.75–3rem, Gilda Display): section headings within a page (manifesto service titles, event page section titles).
- **Body** (400, 1rem–1.25rem, line-height 1.6, Newsreader): running copy, capped at 65–75ch (`max-w-prose`). Primary body copy uses Ink Soft (#525252), not full ink — a deliberate softening for long reads.
- **Label** (500, 0.625rem, letter-spacing 0.15em, uppercase, Newsreader): the "eyebrow" register — section labels, dates, category tags. Always uppercase, always widely tracked, always small. This is the one recurring structural device in the system; use it for genuine section labels, not as a decorative flourish on every block.
- **Mono/Data** (500, 0.875rem, Source Code Pro): prices, reservation codes, countdown timers, ticket tokens. Signals "this is a real, exact value," distinct from editorial prose.

### Named Rules
**The Hair-Space Rule.** Gilda Display sets an apostrophe over the accent of the letter after it (« n’êtes »). Where Gilda sets French in a title, a hair space (U+200A) goes between them (`apostrophes()` in `#lib/components/manifesto/manifesto.ts`).

**The One Serif Family Per Role Rule.** Display text is always Gilda Display; body and label text are always Newsreader. Never substitute a sans-serif into either role — the sans imports present in the codebase (Inter) are reserved for non-brand system chrome (e.g. install prompts) and must not leak into public-facing pages.

## 4. Elevation

The resting system is flat by default: no box-shadows, no rounded corners on interactive elements, no card chrome. Structure is conveyed through whitespace, thin 1px dividers (`border-border-card` at 10% opacity); imagery is in full colour at rest, with no filter and no reveal on hover. The Manifesto's poster is the one place scrolling itself composes the page (see Components).

### Named Rules
**The Flat-By-Default Rule.** No component may introduce a shadow or non-zero border-radius on public pages without a specific, stated reason (the ticket confirmation card's `rounded-xl`/`shadow-mini` is the one existing exception, justified by its receipt-like, physical-object framing — not a precedent for general use).

**The Threshold Rule.** Content behind a threshold flips to an inverted block: ink background (#171717), paper text, still flat, with padding of its own (16px+). Today the one trigger is a VIP-badged Seating, in the Event page's booking list; restrictive Admission Info (e.g. "Members only") will join it once the model can say an Event is restricted. Never invert open content for emphasis or decoration: the block's meaning depends on its rarity. Other Seating badges (featured, popular, best value) are not shown publicly; Limited reads as its status line ("Il reste 3 places"), not as a badge.

## 5. Components

### Buttons
- **Shape:** sharp corners, no radius (`rounded-none`) — the deliberate break from the softer `--radius-button` (5px) token defined in the theme scale but not used on public-facing buttons.
- **Primary:** ink background (#171717), paper text, 12–16px vertical / 24–32px horizontal padding, medium weight label.
- **Hover:** background steps to Ink Soft (#525252); no scale, no shadow — a color-only transition.
- **Outline/Secondary:** paper background, 1px border in `border-input` (ink at 17% opacity), Ink Soft text; hover fills to Surface (#ededed).
- **Threshold variant:** same sharp geometry, inside an inverted block (see §4): the ink button becomes a paper button with ink text, to stay legible on the dark surface.

### Cards (Event / Talent listings)
- **Corner Style:** none — flat rectangular image with no radius.
- **Background:** paper; no border, no shadow.
- **Image treatment:** photographs are in full colour at rest, everywhere: listings, the home gallery, the Talents frieze, the row under the Manifesto’s card. No grayscale filter, and no grayscale→colour hover. The one exception is the home page's hero photograph, kept in grayscale under its title. (The 1797 engraving at the head of the Manifesto is not a photograph: it is printed in black and white.) A listing comes alive through its type (an underline on the title) and its colour, never through card-lift, shadow or a filter.
- **Divider:** a single 1px horizontal rule (`border-border-card` at ~40% opacity) between image and text block, standing in for a card boundary.
- **Internal spacing:** text block sits 16–24px below the divider; title (medium weight body), location (small, muted), date (label style, uppercase, tracked).

### Event page (announcement and Portfolio project)
- **Layout — the photographs are the page:** on desktop a still left column (4–5 of 12 columns, its own scroll when it runs long) holds the title, dates and venue, the price and « Réserver », the text and credits, the Menus and the booking list; the photographs stream down the right at full width and their own proportions, each with a small mono count (« 03 / 16 »). On phones: the head, the photographs, then the rest, with a fixed « Réserver » bar at the bottom while booking is open.
- **Photographs:** full colour, no crop. Any photograph opens a full-screen viewer on paper: count, title, caption from its alt text, ← / → and swipe, Escape to close.
- **Booking list:** Days in display type, each Service's price once (mono), the Deposit note under it, then Seatings as flat rows separated by hairlines, in time order: time (mono), optional title, the status in italic (« 9 places », « Il reste 3 places », « Complet — liste d'attente ouverte »), and the action. A VIP Seating is a Threshold Block. What is paid when, the Refund Policy and the dietary question close the list in small muted text.
- **Project page:** its own page, not this layout: see below.

### Project page (a Portfolio Event)
White, everything centred, read top to bottom:
- **Head:** « ← Tous les projets » (label), the title in display type (120px desktop, 52px phone, balanced), then the facts in one row of columns (two columns on phones): dates, place, one column per credit, the curator. A black hairline closes the head.
- **« Sur cette page »:** only when the page has three parts (Le récit, La carte, Photographies): a bar of numbered links (mono numbers) between a black and a gray hairline, which sticks under the navigation, slides sideways on phones and marks the part in view.
- **Photographs:** every Event Photo is on the page, full colour, each opening the full-screen viewer. They are dealt between the parts: a row of five before the Recap, a row of four after the Recap or the card, one more plain row when what is left fits in one, else a part « Photographies » (title, « N · chaque photo s'ouvre en grand » in mono) in rows of one height that fill the width, each photograph at its own proportions. A landscape cover makes the rows three wide at 3/2; otherwise 4/5.
- **The Recap:** the first paragraph in display type (38px), a short black rule, the other paragraphs in body text (21px), in a narrow centred measure.
- **« La carte »:** the Menus and Drinks cards set on the page in a Double Frame (below): two columns split by a hairline, course names as labels, dishes in display type, descriptions small and muted, no prices.
- **The end, two separate parts, never side by side:** a Double Frame « Le vôtre » (« Confiez-nous votre intention. », the ink button to the contact page), then the next project as a full band over its darkened cover (« Projet suivant », title, dates, an outlined « Voir le projet → »), which meets the footer.

### Double Frame
Two 1px ink borders 10px apart (6px on phones) around centred content, 1040px wide at most: the printed-card gesture of the project page (« La carte », « Le vôtre »). Flat, no fill.

### « Projets » index
A register in ink on white (board P1 « Le registre »), under the usual white bar. The title « Projets » very large (136px desktop, 68px phone), with the count and the span of years in mono and one sentence in Ink Soft. Per project, under an ink hairline: a header row (year in mono, title in display type at 64px / 36px, dates and place at the right), then the first sentence of the Recap in display italic in Ink Soft beside up to three credits, then ONE row of photographs in full colour (three at 3:2 for a landscape cover, four squares otherwise; on a phone one at 3:2, or two at 4:5; never more than four), then « Voir le projet → N photographies ». Text comes before the photographs. Upcoming Events keep a plain list above. The register ends on two more lines under the same hairlines: « La lettre » (the title in gray display type, the newsletter form in its plain tone at the right) and « Le vôtre » (« Confiez-nous votre intention. » and the ink button).

### « À venir », Talents and a Talent's page (white pages)
White pages with very little black: the footer and the box « La lettre » are the only ink surfaces. Photographs are in full colour, never filtered to grayscale.

- **A row read left to right:** both lists are one row per item under a black hairline (gray ones between rows), on a `280px 1fr 300px` grid: a large display figure at the left (the days of an Event and its month in small capitals; a Talent's trade and city), the name in display type with its italic line and a mono line of facts in the middle, a 3/2 photograph at the right. On phones: the figure on one line, the photograph, then the text. The whole row is one link, ending on « Découvrir → ».
- **« À venir »:** the title very large, the count and the span of months in mono (« 3 rendez-vous · février – mai 2027 »). The mono line of a row gives the price in gray, then the booking state in ink, in the words of the Event's own page. With nothing to come: one sentence in display type, two links and « La lettre ».
- **Talents:** the count of people and trades in mono, then the trades as a line of mono words that filter the rows (the chosen one underlined). The mono line of a row counts the Talent's projects and names up to three.
- **Portrait:** a portrait slot shows a person. Without a portrait, the initials in display type on gray (light on a white page, a deeper gray under white text), never another picture.
- **A Talent's page:** the portrait as a poster, edge to edge under the navigation (white logo and links over it, the usual bar once it has scrolled away), with the trade and city in small capitals, the name very large and the Talent's words in display italic. Then the biography set large beside a short list of facts, « Avec Germinal » (the Events to come with their booking state, then the past projects), the other photographs (each opens the viewer), the Double Frame « Un projet avec … ? », and the next Talent as a full band over their darkened portrait.
- **Ending of a list:** a black hairline, then a mono label, one sentence in display type and a filled link, beside « La lettre » (`ClosingAside`).

### Home page
Top to bottom:
- **Hero:** one photograph in black and white, edge to edge and full height (`h-svh`), under a shade from 60% at the top through 30% to 82% at the bottom. With a Spotlight: « Prochainement » in italic over its title, the dates and the place, a paper « Découvrir » button. Without one: the label « Studio culturel · Paris », « Une table, un lieu, un moment. » on three lines in display type (116px), and at the bottom right a paper « Voir les projets → » button and « Lire le manifeste ». A hero video stays in colour.
- **« À venir »**, when there are upcoming Events.
- **« Le studio »:** a label, « Lire le manifeste → », and the studio's sentence set large in display type (66px desktop, 34px phone), its middle clause in gray (#767676). The same space above it and below it (128px desktop, 96px phone), between the hero and the first project.
- **The projects:** with one or two, each is a full band (see the Project-Colour Rule): a mono line with its number, dates and place, the title (88px), the first sentence of the Recap in display italic, the rest of that paragraph, up to three credits as ruled rows, up to four dishes under « À la carte » when it has a Menu, « Voir les N photographies → », the cover large beside the text and a row of three or four photographs below. Odd bands put the text left, even ones right. From three projects: the Portfolio as panels side by side, one always open.
- **« À notre table »:** the Talents as a frieze, when there are published Talents.
- **« Ce que nous faisons »:** the three disciplines as three ruled rows read left to right: the name in display type, the tagline in display italic over its text, and four points, each after an em dash (a list looks like a list; no hairlines between points). Not links.
- **« Écrivez-nous. »** (below).

### Manifesto
One invitation card on white (board 13 B), under the usual white bar. No page of the site sits on a black ground: black is kept for the footer, a photograph's own ground and small blocks.
- **The card:** 920px at most, in a Double Frame (two ink hairlines, 10px apart on desktop, 6px on a phone), everything centred. At its head a detail of the 1797 engraving of the month Germinal (Tresca after Lafitte, Musée Carnavalet, CC0; 16:9 on desktop, 4:3 on a phone, black and white) and its caption in small italic. Then: the definition of the name in italic, the label « Manifeste », the title « L’art de recevoir, selon Germinal. » in display type (56px desktop, 30px phone), the studio's sentence, the motto « La même exigence, sous toutes les formes. » in display italic (same sizes); an ink hairline; six numbered lines read left to right (the number in mono, the title in display type at 32px, its text at the right in gray with the key words in ink, medium weight, so that a point reads at a glance; on a phone the three stack, the title at 27px), with space and no rule between them; an ink hairline; « R.S.V.P. » in mono, the address in display type, « Une première idée suffit pour engager la conversation. », the ink button « Nous parler de votre projet → » and the signature « Germinal, Paris » in display italic.
- **Under the card:** four photographs of the projects in full colour (4:5; four across on desktop, two on a phone), dealt one project at a time, each a link to its project, with the projects named once in small gray italic; then « La lettre » as one line between two ink hairlines, as at the end of the list of projects (its title in gray display type, its sentence, the form in its plain tone at the right).
- No scroll-driven staging, and no list of services: the disciplines are on the home page.
- **The Two-Line Rule:** a text set large (a title, a motto, a point's title) holds on two lines at most, on desktop and on a phone: write it short, give it a measure wide enough and balance it (`text-balance`). Three lines read as a block.
- **Its wording:** a composed, professional register; no word used twice on the page when a synonym exists; the studio's adaptability is stated in general, without examples of styles.

### « Écrivez-nous. » (closing letter)
The ending of the home page. On the left: the title, « Une première idée suffit pour engager la conversation : », three lines in display type between hairlines (« Une intention. », « Des invités. », « Une date. »), the ink « Nous parler de votre projet » button, the email address and the signature in italic. On the right: « La lettre » in its ink tone.

### « La lettre » (newsletter box)
A box: the label « La lettre », « Suivez nos actualités. » in display type, one sentence, the address field and a paper « S'inscrire » button on one line, the consent checkbox under it. Two tones: ink fill with paper text on a white page, a 25% white outline on a black page. Its error and thank-you sentences take a place kept for them: the box never changes height. A third tone, plain, is the form alone in ink on white, for a line that carries its own title (the list of projects, the Manifesto).

### Contact
White, left-aligned, very few things to click. « Écrivez-nous. » very large, « Une première idée suffit pour engager la conversation. », then the form on seven columns: the message first, under its label in display type (« Votre intention, vos invités, votre date. »), in a bordered area; name and e-mail side by side and the house or brand across, each a label over a field with only a bottom line; the ink « Envoyer → » button. No subject to pick, no asterisks: only the optional field says so. Aside, under a black hairline: « Directement », the address in display type, Instagram, « Germinal, Paris ». Each field keeps a line for its error and the result shows beside the button: nothing moves.

### Threshold Block
An inverted block (ink background, paper text, flat) around one item behind a threshold — today a VIP Seating's row in the booking list. Its button is the threshold variant (see Buttons). See §4 for when it applies.

### Inputs / Fields
- **Style:** flat, bordered with `border-input` (ink at 17% opacity), no fill color change at rest.
- **Focus:** border shifts to `border-input-hover` (ink at 40% opacity) plus a 2px offset ring in Ink — no glow, no color shift to an accent hue.
- **Height:** matches the `--spacing-input` (3rem) / `--spacing-input-sm` (2.5rem) tokens already defined in the theme scale.

### Logo
- **The logo:** « Germinal » in Gilda Display, set tight (−0.04 em), the dot of the i drawn as an upright seed (« La graine sur le i »). Always the outlined drawing (`src/lib/components/Logo.svelte`, sources in `docs/brand/logo/`), never the name retyped in a font. It takes the colour of the text around it: ink on paper, paper on ink or over photography.
- **The seed stays on the i.** Never as a full stop after the name: that version was set aside because it reads as a point and sits too close to another brand.
- **Icon:** GER / MI / NAL stacked in paper on an ink square, for the app, phone home screens and profile pictures. In browser tabs and bookmarks (16–32 px), where three lines can't be read, the capital G alone in the same lettering. The Staff app wears both as they are, like the public site; the Admin app adds its name under the first and a line under the G. `docs/brand/logo-explorations/src/icons.mjs` writes them all to `static/`.

### Navigation
- **Style:** fixed header, transparent over the home page's hero imagery (white text/logo), crossfades to a solid paper background with a bottom border once scrolled; solid on every other page, the Event pages included. A page on black (none today) would ask for the dark state through its page data (`darkPage: true`): an ink bar, paper logo and links, no border, at every scroll.
- **Typography:** the logo, 24px tall (`h-6`); nav links in medium-weight body text, in full ink on the white bar and full white over a photograph or on black (never gray: a muted link was too faint to read); the active link is bold rather than underlined or coloured; hover lowers the opacity. The language switch is plain mono type (« EN » / « FR », the language it switches to), without a frame or an icon.
- **Mobile:** slide-in drawer; active item gets a filled `surface-hover` background block with rounded corners (`rounded-lg`) — the one place rounded corners are standard, scoped to the mobile drawer's list-item affordance.

### Footer
On ink, paper text: the logo, the tagline at 66%, the address and Instagram as underlined links; the columns « Explorer » and « Légal » (labels at 66%, links without underline, 18px); a hairline, then the copyright line in small text. A page that ends on a dark band (a project, a page on black) meets it without a white gap.

## 6. Do's and Don'ts

### Do:
- **Do** keep the resting state flat: paper background, ink text, thin dividers, zero shadow, zero radius on primary buttons and cards.
- **Do** show photographs in full colour at rest (only the home hero stays in grayscale); mark the hovered item of a listing with an underline on its title, rather than a filter, a shadow-lift or a scale-up.
- **Do** cap body copy at 65–75ch and keep the display heading ceiling at 6rem, per the house type scale.
- **Do** use Source Code Pro exclusively for real data values (prices, codes, timers) so its appearance itself signals "this number is exact."

### Don't:
- **Don't** build generic ticketing/events-platform layouts: no dense thumbnail card grids, no marketplace-style badge clutter, no promotional ribbons on every listing (per PRODUCT.md's anti-references).
- **Don't** introduce the corporate SaaS aesthetic anywhere on public pages: no startup-cream backgrounds, no hero-metric stat blocks, no dashboard-style chrome.
- **Don't** add shadows or rounded corners to buttons or event cards outside the one stated ticket-confirmation exception — flatness is the default, not a placeholder waiting to be "finished."
- **Don't** use amber or crimson decoratively (section accents, badge fills, hover glows) — they are reserved, single-purpose functional colors.
- **Don't** substitute a sans-serif into the display or body role; Inter stays confined to non-brand system UI (e.g. the iOS install prompt).
