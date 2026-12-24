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
- Near-monochrome palette (ink / paper / grayscale surfaces) with two functional accents (amber, crimson) held in reserve, not decorative
- Serif-forward typography pairing a display serif (headlines) with a text serif (body) — no grotesque/geometric sans anywhere in the core voice
- Flat by default: no shadows, no rounded corners, depth conveyed by whitespace and a single grayscale→color image treatment on hover

## 2. Colors

Almost monochrome: ink and paper carry the entire resting-state palette, with grayscale surface steps for structure and two small functional accents held in reserve.

### Primary
- **Ink** (#171717): the near-black used for all primary text and, inverted, as the background for access-gated (threshold) content. Carries the brand's authority — it is used, not merely available.
- **Paper** (#ffffff): the resting background for nearly every surface. Public pages are built on white, not off-white — there is no cream/sand tint anywhere in the system.

### Secondary
- **Ink Soft** (#525252): secondary/alt body text (`--foreground-alt`) and the button hover state for primary actions — a controlled step down from full ink, never a light gray.

### Tertiary (functional accents, used sparingly)
- **Amber** (#f59e0b): the `--tertiary` token. Reserved for a single functional signal — e.g. a countdown/urgency moment (checkout timer) — never used decoratively across sections. Outside the pages it has one other meaning: an amber icon is staging's (`docs/brand/logo/README.md`).
- **Crimson** (#e21d48): the `--destructive` token. Errors and destructive actions only.
- **Pale Sky** (#e1f3fe) with **Pale Sky Ink** (#082f49) as its paired text color: a soft accent pairing reserved for low-emphasis informational tags. Currently under-used relative to its definition in the token set — treat as available, not as a call to introduce blue accents broadly.

### Neutral
- **Surface** (#ededed) / **Surface Hover** (#e0e0e0) / **Surface Active** (#d4d4d4): the grayscale step used for subtle section backgrounds, image placeholders, and interactive-state layering — never a substitute for the ink/paper contrast that carries text.
- **Muted** (#f4f4f5): background for the softest UI chrome (e.g. hover states in navigation drawers).

### Named Rules
**The No-Warmth Rule.** Every neutral in this system is a true gray (near-zero saturation), never tinted warm or cool. Paper is `#ffffff`, not a cream or sand approximation — that warm-neutral drift is the default AI reads as "safe," and it is explicitly rejected here.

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
- **Poster** (400, 1.65rem on phones / 3.4rem from `lg`, line-height 1.18 / 1.12, Gilda Display): the Manifesto's six sentences set as one running paragraph. Between Headline and Display on purpose: the whole poster has to fit one pinned screen, at every width.
- **Mono/Data** (500, 0.875rem, Source Code Pro): prices, reservation codes, countdown timers, ticket tokens. Signals "this is a real, exact value," distinct from editorial prose.

### Named Rules
**The Hair-Space Rule.** Gilda Display sets an apostrophe over the accent of the letter after it (« n’êtes »). Where Gilda sets running French at poster size, a hair space (U+200A) goes between them (`apostrophes()` in `#lib/components/manifesto/manifesto.ts`).

**The One Serif Family Per Role Rule.** Display text is always Gilda Display; body and label text are always Newsreader. Never substitute a sans-serif into either role — the sans imports present in the codebase (Inter) are reserved for non-brand system chrome (e.g. install prompts) and must not leak into public-facing pages.

## 4. Elevation

The resting system is flat by default: no box-shadows, no rounded corners on interactive elements, no card chrome. Structure is conveyed through whitespace, thin 1px dividers (`border-border-card` at 10% opacity), and — for imagery — a grayscale-to-full-color transition on hover, which is the system's only "reveal" gesture at rest. The Manifesto's poster is the one place scrolling itself composes the page (see Components).

### Named Rules
**The Flat-By-Default Rule.** No component may introduce a shadow or non-zero border-radius on public pages without a specific, stated reason (the ticket confirmation card's `rounded-xl`/`shadow-mini` is the one existing exception, justified by its receipt-like, physical-object framing — not a precedent for general use).

**The Visible-Continuation Rule.** A section that pins under the navigation while scrolling drives it must show from its first screen that more follows: lines still to come in faint proof (ink at 12%), never one finished-looking slide replaced by the next. Each step stays set once read, the last step shows the whole, and it holds for one more step before scrolling away with the page. A visitor must never have to guess that scrolling does something. Text inside the staging is `aria-hidden`, with the same text for screen readers beside it, and nothing inside it takes keyboard focus.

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
- **Image treatment:** grayscale by default, transitions to full color on hover/focus (500ms) — this is the primary "liveliness" cue for browsing, replacing any card-lift or shadow interaction.
- **Divider:** a single 1px horizontal rule (`border-border-card` at ~40% opacity) between image and text block, standing in for a card boundary.
- **Internal spacing:** text block sits 16–24px below the divider; title (medium weight body), location (small, muted), date (label style, uppercase, tracked).

### Event page (announcement and Portfolio project)
- **Layout — the photographs are the page:** on desktop a still left column (4–5 of 12 columns, its own scroll when it runs long) holds the title, dates and venue, the price and « Réserver », the text and credits, the Menus and the booking list; the photographs stream down the right at full width and their own proportions, each with a small mono count (« 03 / 16 »). On phones: the head, the photographs, then the rest, with a fixed « Réserver » bar at the bottom while booking is open.
- **Photographs:** full colour (grayscale is a listing treatment), no crop. Any photograph opens a full-screen viewer on paper: count, title, caption from its alt text, ← / → and swipe, Escape to close.
- **Booking list:** Days in display type, each Service's price once (mono), the Deposit note under it, then Seatings as flat rows separated by hairlines, in time order: time (mono), optional title, the status in italic (« 9 places », « Il reste 3 places », « Complet — liste d'attente ouverte »), and the action. A VIP Seating is a Threshold Block. What is paid when, the Refund Policy and the dietary question close the list in small muted text.
- **Project page:** the same layout, with the Recap (first paragraph as the lead), credits, venue and « Projet suivant » in the column, and the Event Photos as the stream.

### « Projets » index
A typographic list, one row per project: year (mono), title in display type, venue and city. On desktop the cover of the row under the pointer floats in the right column at the pointer's height, easing after it as the pointer moves or the page scrolls; the other titles step back to muted. Keyboard focus brings the cover to the focused row. On phones each row carries its cover, grayscale.

### Home page
Top to bottom:
- **Hero:** one photograph, edge to edge and full height (`h-svh`), under a shade from 60% at the top (so the navigation reads) through 30% to 82% at the bottom (so the words read). With a Spotlight: its cover, « Prochainement » in italic over its title in display type, the dates (paper) and the place, and a paper « Réserver » button. Without one: the hero image or video chosen in Admin › Settings, else the latest project's cover with its title and year as an italic caption bottom right; the Manifesto's title as the h1, « Tous les projets » and « Lire le manifeste ». A hero video holds still under reduced motion.
- **The studio, always:** its title in display type on the left, the paragraph and « Lire le manifeste » on the right.
- **« Ce que nous avons fait »:** the Portfolio as panels side by side. One is always open (five times as wide, full colour, title, subtitle, place and year over a bottom gradient); the others are narrow, at 60% grayscale, with their title written up the edge. The pointer or keyboard focus opens a panel, and it stays open when the pointer leaves; focus draws a 2px paper ring inside the panel. On phones: a strip of 4:5 photographs to swipe. Hidden when there is no project.
- **« À notre table »:** the Talents as a frieze, photographs of uneven heights standing on one line, grayscale except the current one, name and craft beneath; the current Talent's quote set large under the row. On phones: a strip to swipe.
- **« Ce que nous faisons »:** the three disciplines as three ruled lines, the name in display type and its tagline in italic, each linking to its plate in the Manifesto.
- **« Écrivez-nous. »** (below).

### Manifesto
- **Poster:** the title and the intro, then the six sentences as one paragraph in the Poster style on a stage that pins under the navigation (see the Visible-Continuation Rule). Each scroll step (0.8 of the viewport) brings one sentence from proof to ink, opens a small photograph of a past project inside the line (after its first comma, or where the locale's `photoAfter` says), and shows its gloss beneath on the right; sentences already read step back to Ink Soft. The last step shows the poster complete with the signature.
- **« Ce que nous faisons » — plates:** each discipline as a plate in a monograph: a large photograph (square from `lg`, grayscale until hovered) on one side, the name in display type set across its edge with `mix-blend-mode: difference` (ink on the paper, paper on the photograph), the tagline in italic, the description and four points between hairlines on the other. The plates alternate sides; each carries the anchor the home page links to.
- **« Écrivez-nous. »** (below).

### « Écrivez-nous. » (closing letter)
Shared by the home page and the Manifesto. The title and a short paragraph on the left; on the right, what is needed to begin, as three lines in display type between hairlines (« Un lieu, si vous l’avez. »…), then the ink « Nous parler de votre projet » button (to the contact form with its subject chosen) and the email address, and the signature in italic. No rule above the section.

### Threshold Block
An inverted block (ink background, paper text, flat) around one item behind a threshold — today a VIP Seating's row in the booking list. Its button is the threshold variant (see Buttons). See §4 for when it applies.

### Inputs / Fields
- **Style:** flat, bordered with `border-input` (ink at 17% opacity), no fill color change at rest.
- **Focus:** border shifts to `border-input-hover` (ink at 40% opacity) plus a 2px offset ring in Ink — no glow, no color shift to an accent hue.
- **Height:** matches the `--spacing-input` (3rem) / `--spacing-input-sm` (2.5rem) tokens already defined in the theme scale.

### Logo
- **The logo:** « Germinal » in Gilda Display, set tight (−0.04 em), the dot of the i drawn as an upright seed (« La graine sur le i »). Always the outlined drawing (`src/lib/components/Logo.svelte`, sources in `docs/brand/logo/`), never the name retyped in a font. It takes the colour of the text around it: ink on paper, paper on ink or over photography.
- **The seed stays on the i.** Never as a full stop after the name: that version was set aside because it reads as a point and sits too close to another brand.
- **Icon:** GER / MI / NAL stacked in paper on an ink square, for the app, phone home screens and profile pictures. In browser tabs and bookmarks (16–32 px), where three lines can't be read, the capital G alone in the same lettering. The admin and staff sites use both turned over, ink on paper (the small G inside an ink keyline), so their tabs stand apart from the public site's. `docs/brand/logo-explorations/src/icons.mjs` writes them all to `static/`.

### Navigation
- **Style:** fixed header, transparent over the home page's hero imagery (white text/logo), crossfades to a solid paper background with a bottom border once scrolled; solid on every other page, the Event pages included.
- **Typography:** the logo, 24px tall (`h-6`); nav links in medium-weight body text; active link gets full ink weight (bold) rather than an underline or color accent.
- **Mobile:** slide-in drawer; active item gets a filled `surface-hover` background block with rounded corners (`rounded-lg`) — the one place rounded corners are standard, scoped to the mobile drawer's list-item affordance.

## 6. Do's and Don'ts

### Do:
- **Do** keep the resting state flat: paper background, ink text, thin dividers, zero shadow, zero radius on primary buttons and cards.
- **Do** use the grayscale→color image hover as the primary "alive" moment in listings, rather than introducing shadow-lift or scale-up hover effects.
- **Do** cap body copy at 65–75ch and keep the display heading ceiling at 6rem, per the house type scale.
- **Do** let a scroll-driven section show that more follows from its first screen (the Visible-Continuation Rule).
- **Do** use Source Code Pro exclusively for real data values (prices, codes, timers) so its appearance itself signals "this number is exact."

### Don't:
- **Don't** build generic ticketing/events-platform layouts: no dense thumbnail card grids, no marketplace-style badge clutter, no promotional ribbons on every listing (per PRODUCT.md's anti-references).
- **Don't** introduce the corporate SaaS aesthetic anywhere on public pages: no startup-cream backgrounds, no hero-metric stat blocks, no dashboard-style chrome.
- **Don't** add shadows or rounded corners to buttons or event cards outside the one stated ticket-confirmation exception — flatness is the default, not a placeholder waiting to be "finished."
- **Don't** use amber or crimson decoratively (section accents, badge fills, hover glows) — they are reserved, single-purpose functional colors.
- **Don't** substitute a sans-serif into the display or body role; Inter stays confined to non-brand system UI (e.g. the iOS install prompt).
