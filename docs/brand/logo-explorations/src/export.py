"""Build the Germinal logo explorations: index.html (all boards) + svg/ (one file per logo).

Run from anywhere:  python3 docs/brand/logo-explorations/src/export.py
Needs: python3 + fontTools, and the app's node_modules installed (fonts come from @fontsource).
"""
import json, math, os, re
import gen

OUT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # docs/brand/logo-explorations
HERO = '../../../static/hero/hero.webp'  # the site's own hero photo, relative to index.html
# boards write __HERO__ wherever the photo goes; page() swaps in the real path
INK, PAPER, SOFT = '#171717', '#ffffff', '#525252'
AMBER = '#f59e0b'  # DESIGN.md's reserved signal colour. On an icon it says one thing: this is staging
HAIR = 'rgba(23,23,23,0.12)'
FONTS = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gilda+Display'
         '&amp;family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400'
         '&amp;family=Source+Code+Pro:wght@500&amp;display=swap">')


def sized(svg, width=None, height=None, ratio=None):
    """Give an outlined SVG an explicit px box from its viewBox ratio."""
    vb = re.search(r'viewBox="([^"]+)"', svg).group(1).split()
    w, h = float(vb[2]), float(vb[3])
    if width is not None:
        height = width * h / w
    else:
        width = height * w / h
    return svg.replace('<svg ', f'<svg width="{width:.1f}" height="{height:.1f}" style="display: block; flex: none" ', 1)


def label(text, color=SOFT):
    return (f'<p style="margin: 0; font-family: Newsreader, serif; font-size: 10px; font-weight: 500; '
            f'letter-spacing: 0.15em; text-transform: uppercase; color: {color}">{text}</p>')


def mono(text, color=SOFT):
    return (f'<span style="font-family: \'Source Code Pro\', monospace; font-size: 11px; font-weight: 500; '
            f'color: {color}">{text}</span>')


def doc(title, body, w, h):
    return {'title': title, 'body': body, 'w': w, 'h': h}


def board(num, name, hero_html, rev_html, small_items, use):
    """Standard 720x540 logo board: logo on paper, reversed on ink, small sizes."""
    smalls = ''.join(
        f'<div style="display: flex; flex-direction: column; align-items: center; gap: 10px">{s}{mono(l)}</div>'
        for s, l in small_items)
    body = f'''<div style="width: 720px; height: 540px; box-sizing: border-box; background: {PAPER}; color: {INK}; display: flex; flex-direction: column">
<div style="flex: 1; position: relative; display: flex; align-items: center; justify-content: center; padding: 64px 48px 48px">
<div style="position: absolute; top: 28px; left: 32px; right: 32px; display: flex; justify-content: space-between; gap: 16px">{label(f'{num} — {name}', INK)}{label(use)}</div>
{hero_html}
</div>
<div style="height: 150px; flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-top: 1px solid {HAIR}">
<div style="background: {INK}; color: {PAPER}; display: flex; align-items: center; justify-content: center; padding: 24px">{rev_html}</div>
<div style="display: flex; align-items: flex-end; justify-content: center; gap: 36px; padding: 20px 24px 24px">{smalls}</div>
</div>
</div>'''
    return body


files = {}
boards = {}

# 01 Titre ------------------------------------------------------------------
s = gen.titre()[0]
files['01-titre'] = doc('01 Titre', board(
    '01', 'Titre', sized(s, 520), sized(s, 230),
    [(sized(s, height=14), '20 px'), (sized(s, height=8.4), '12 px')],
    'Navigation · en-tête'), 720, 540)

# 02 La graine -----------------------------------------------------------------
s = gen.graine()[0]
files['02-graine'] = doc('02 La graine', board(
    '02', 'La graine', sized(s, 470), sized(s, 200),
    [(sized(s, height=22), '24 px'), (sized(s, height=13), '14 px')],
    'Signature · réseaux'), 720, 540)

# 03 Le germe ------------------------------------------------------------------
s = gen.germe()[0]
files['03-germe'] = doc('03 Le germe', board(
    '03', 'Le germe', sized(s, 460), sized(s, 200),
    [(sized(s, height=34), '24 px'), (sized(s, height=20), '14 px')],
    'Logo principal'), 720, 540)

# 04 Monogramme ----------------------------------------------------------------
m = gen.monogramme()[0]
t = gen.titre()[0]
lockup = (f'<div style="display: flex; align-items: center; gap: 36px">{sized(m, height=190)}'
          f'<div style="width: 1px; height: 120px; background: {HAIR}"></div>{sized(t, 300)}</div>')
files['04-monogramme'] = doc('04 Monogramme', board(
    '04', 'Monogramme', lockup, sized(m, height=96),
    [(sized(m, height=48), '48 px'), (sized(m, height=24), '24 px')],
    'Tampon · étiquette'), 720, 540)

# 05 Seuil (icon) ----------------------------------------------------------------
ic = gen.seuil()[0]
ic_rev = gen.seuil(fg=INK, bg=PAPER)[0]
icons = ''.join(
    f'<div style="display: flex; flex-direction: column; align-items: center; gap: 10px">{sized(ic, px)}{mono(f"{px} px")}</div>'
    for px in (64, 32, 16))
hero = (f'<div style="display: flex; align-items: center; gap: 56px">{sized(ic, 220)}'
        f'<div style="display: flex; align-items: flex-end; gap: 28px">{icons}</div></div>')
rev = f'<div style="outline: 1px solid rgba(255,255,255,0.0)">{sized(ic_rev, 88)}</div>'
body = board('05', 'Seuil', hero, rev, [], 'Favicon · icône d’app')
# the right cell: favicon in a browser tab
tab = (f'<div style="display: flex; align-items: center; gap: 10px; background: {PAPER}; border: 1px solid {HAIR}; '
       f'border-bottom: none; padding: 10px 16px; width: 220px; box-sizing: border-box">{sized(ic, 16)}'
       f'<span style="font-family: Newsreader, serif; font-size: 13px; color: {INK}">Germinal</span></div>')
body = body.replace('<div style="display: flex; align-items: flex-end; justify-content: center; gap: 36px; padding: 20px 24px 24px"></div>',
                    f'<div style="display: flex; align-items: flex-end; justify-content: center; padding: 24px 24px 0; background: #ededed">{tab}</div>')
files['05-seuil'] = doc('05 Seuil', body, 720, 540)

# 06 Syllabes ----------------------------------------------------------------
s = gen.syllabes()[0]
sq = (f'<div style="width: 44px; height: 44px; background: {INK}; color: {PAPER}; display: flex; '
      f'align-items: center; justify-content: center">{sized(s, height=26)}</div>')
files['06-syllabes'] = doc('06 Syllabes', board(
    '06', 'Syllabes', sized(s, height=250), sized(s, height=96),
    [(sized(s, height=48), '48 px'), (sq, 'avatar')],
    'Affiche · avatar'), 720, 540)

# 07 Définition ----------------------------------------------------------------
g = gen.graine()[0]
defn = f'''<div style="width: 470px; display: flex; flex-direction: column; gap: 18px">
<div style="display: flex; align-items: baseline; gap: 16px">{sized(g, 300)}<span style="font-family: Newsreader, serif; font-style: italic; font-size: 20px; color: {SOFT}">n. m.</span></div>
<p style="margin: 0; font-family: Newsreader, serif; font-size: 17px; line-height: 1.55; color: {SOFT}">Du latin <i>germen</i>, le germe. Septième mois du calendrier républicain, du 21&nbsp;mars au 19&nbsp;avril&nbsp;: celui où les graines lèvent.</p>
<div style="height: 1px; background: {HAIR}"></div>
{label('Studio de curation · dîners, performances, ateliers')}
</div>'''
rev = f'''<div style="display: flex; flex-direction: column; gap: 10px; width: 260px">{sized(g, 150)}<p style="margin: 0; font-family: Newsreader, serif; font-size: 12px; line-height: 1.5; color: rgba(255,255,255,0.72)">Du latin <i>germen</i>, le germe.</p></div>'''
sig = f'''<div style="display: flex; flex-direction: column; gap: 6px; font-family: Newsreader, serif; font-size: 13px; line-height: 1.45; color: {SOFT}; align-self: center"><span style="color: {INK}">[Prénom Nom]</span><span>[Rôle]</span>{sized(g, 92)}</div>'''
body = board('07', 'Définition', defn, rev, [], 'Manifeste · signature e-mail')
body = body.replace('<div style="display: flex; align-items: flex-end; justify-content: center; gap: 36px; padding: 20px 24px 24px"></div>',
                    f'<div style="display: flex; align-items: center; justify-content: center; padding: 24px">{sig}</div>')
files['07-definition'] = doc('07 Définition', body, 720, 540)

# 08 Sceau --------------------------------------------------------------------
s = gen.sceau()[0]
files['08-sceau'] = doc('08 Sceau', board(
    '08', 'Sceau', sized(s, 268), sized(s, 100),
    [(sized(s, 76), '76 px'), (sized(s, 52), '52 px')],
    'Billet · emballage · cachet'), 720, 540)

# 09 En situation -------------------------------------------------------------
germe_svg = gen.germe()[0]
links = ''.join(f'<a href="#" style="color: rgba(255,255,255,0.82); text-decoration: none; font-family: Newsreader, serif; font-size: 16px; font-weight: 500">{t}</a>'
                for t in ('À venir', 'Projets', 'Talents', 'Manifeste', 'Contact'))
seal = gen.sceau()[0]
ticket = f'''<div style="display: flex; border: 1px solid {HAIR}; background: {PAPER}; width: 100%; box-sizing: border-box">
<div style="flex: 1; padding: 22px 24px; display: flex; flex-direction: column; gap: 8px">{label('Billet')}<span style="font-family: 'Gilda Display', serif; font-size: 22px; line-height: 1.2; color: {INK}">[Titre de l’événement]</span><span style="font-family: Newsreader, serif; font-size: 13px; color: {SOFT}">[Jour] · [Séance]</span>{mono('[CODE]', INK)}</div>
<div style="width: 116px; border-left: 1px dashed {HAIR}; display: flex; align-items: center; justify-content: center">{sized(seal, 84)}</div>
</div>'''
body = f'''<div style="width: 1280px; height: 800px; box-sizing: border-box; background: {PAPER}; color: {INK}; display: flex; flex-direction: column">
<div style="height: 560px; position: relative; overflow: hidden; flex: none">
<img src="__HERO__" alt="Table dressée, nappe blanche et couverts" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover">
<div style="position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(0,0,0,0.6), rgba(0,0,0,0.3) 45%, rgba(0,0,0,0.82))"></div>
<div style="position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between; padding: 30px 48px; color: {PAPER}">{sized(germe_svg, 150)}<nav style="display: flex; gap: 48px">{links}</nav></div>
<div style="position: absolute; left: 48px; bottom: 44px; display: flex; flex-direction: column; gap: 10px; color: {PAPER}">
<span style="font-family: Newsreader, serif; font-style: italic; font-size: 20px">Prochainement</span>
<span style="font-family: 'Gilda Display', serif; font-size: 64px; line-height: 1.1">[Titre de l’événement]</span>
</div>
</div>
<div style="flex: 1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid {HAIR}">
<div style="padding: 32px 40px; display: flex; flex-direction: column; gap: 20px; border-right: 1px solid {HAIR}">{label('Onglet · navigation au défilement', INK)}
<div style="display: flex; flex-direction: column; background: #ededed; padding: 14px 14px 0">
<div style="display: flex; align-items: center; gap: 10px; background: {PAPER}; padding: 10px 14px; width: 210px">{sized(ic, 16)}<span style="font-family: Newsreader, serif; font-size: 13px">Germinal</span></div>
<div style="background: {PAPER}; border-top: 1px solid {HAIR}; display: flex; align-items: center; justify-content: space-between; padding: 18px 20px">{sized(germe_svg, 104)}<span style="font-family: Newsreader, serif; font-size: 13px; color: {SOFT}">Projets&nbsp;&nbsp;·&nbsp;&nbsp;Manifeste</span></div>
</div></div>
<div style="padding: 32px 40px; display: flex; flex-direction: column; gap: 20px; border-right: 1px solid {HAIR}">{label('Billet', INK)}{ticket}</div>
<div style="padding: 32px 40px; display: flex; flex-direction: column; gap: 20px">{label('Icône · signature', INK)}
<div style="display: flex; align-items: flex-end; gap: 24px">{sized(ic, 96)}{sized(ic, 60)}<div style="display: flex; flex-direction: column; gap: 6px">{sized(gen.graine()[0], 120)}<span style="font-family: Newsreader, serif; font-size: 13px; color: {SOFT}">[adresse e-mail]</span></div></div>
</div>
</div>
</div>'''
files['09-situation'] = doc('09 En situation', body, 1280, 800)

# Côte à côte: the four wordmarks in the nav, at the size they would ship -------------
def nav_bar(logo, dark):
    """One nav bar: over the home hero (dark) or in the scrolled, paper state."""
    link_c = 'rgba(255,255,255,0.82)' if dark else SOFT
    links = ''.join(f'<span style="font-family: Newsreader, serif; font-size: 16px; font-weight: 500; color: {link_c}">{t}</span>'
                    for t in ('Projets', 'Talents', 'Manifeste'))
    ground = ('background: linear-gradient(rgba(0,0,0,0.6), rgba(0,0,0,0.45)), url(__HERO__) center 30% / cover; color: #ffffff'
              if dark else f'background: {PAPER}; color: {INK}; box-shadow: inset 0 0 0 1px {HAIR}')
    return (f'<div style="height: 88px; {ground}; display: flex; align-items: center; justify-content: space-between; '
            f'gap: 24px; padding: 0 32px">{logo}<div style="display: flex; gap: 28px">{links}</div></div>')


t, m = gen.titre()[0], gen.monogramme()[0]
cands = [('01', 'Titre', sized(t, 149)),
         ('02', 'La graine', sized(gen.graine()[0], 140)),
         ('03', 'Le germe', sized(gen.germe()[0], 150)),
         ('04', 'Monogramme', f'<div style="display: flex; align-items: center; gap: 14px">{sized(m, height=40)}{sized(t, 120)}</div>')]
grid = 'display: grid; grid-template-columns: 150px minmax(0, 1fr) minmax(0, 1fr); gap: 20px; align-items: center'
rows = ''.join(f'<div style="{grid}">{label(f"{n} — {name}", INK)}{nav_bar(l, True)}{nav_bar(l, False)}</div>'
               for n, name, l in cands)
body = f'''<div style="width: 1280px; height: 600px; box-sizing: border-box; background: {PAPER}; color: {INK}; position: relative; display: flex; flex-direction: column; justify-content: center; gap: 20px; padding: 72px 48px 48px">
<div style="position: absolute; top: 28px; left: 32px; right: 32px; display: flex; justify-content: space-between; gap: 16px">{label('Côte à côte', INK)}{label('Navigation · taille réelle')}</div>
<div style="{grid}"><span></span>{label('Sur la photo d’accueil')}{label('Au défilement')}</div>
{rows}
</div>'''
files = {'00-cote-a-cote': doc('Côte à côte', body, 1280, 600), **files}


# outputs ------------------------------------------------------------------------
NOTES = {
    '00-cote-a-cote': 'The four wordmark candidates at nav size, over the home hero and once scrolled. Compare these first.',
    '01-titre': 'Refined version of the current uppercase nav wordmark, tracked wide.',
    '02-graine': 'The full stop is an almond seed lying on the baseline.',
    '03-germe': 'The tittle of the i is replaced by two opening cotyledons. Recommended primary logo.',
    '04-monogramme': 'G inside a seed (vesica) outline, locked up with the tracked wordmark.',
    '05-seuil': "Gilda's lowercase g, paper on ink: favicon / PWA icon. Its ear reads as a shoot.",
    '06-syllabes': 'GER / MI / NAL stacked and justified to one measure.',
    '07-definition': 'Dictionary-entry lockup for long-form contexts. Copy is a draft.',
    '08-sceau': 'Circular seal for tickets, packaging, stamps. Descriptor is a draft.',
    '09-situation': 'Recommended pair (03 + 05) in context: hero + nav, tab, ticket, signature.',
}


INTRO = ('Eight directions for the Germinal logo, plus two boards that show them in use. Two things to choose: '
         'the primary logo (01–04, 06–08) and the app icon (05). The recommendation is 03 « Le germe » with 05 « Seuil ». '
         'One caveat: at nav size the sprout in 03 can read as an accent (ĭ), so it would get a heavier sprout for small sizes. '
         'Text in [brackets] is a placeholder; « Studio de curation » and the definition in 07 are draft copy.')
SEARCH = ('A board of logo explorations for Germinal, a studio that curates dinners, performances and workshops. '
          'Each board shows one wordmark, monogram, icon or seal in black on white, reversed, and at small sizes, '
          'plus a side-by-side nav comparison and a mock-up over a hero photo. Also called a brand board or logo sheet.')
# boards are drawn at a fixed size; on narrow screens they scale down to fit, never up
FIT = ("<script>{const ro=new ResizeObserver(es=>{for(const e of es){const f=e.target;"
       "f.firstElementChild.style.transform=`scale(${Math.min(1,f.clientWidth/f.dataset.w)})`}});"
       "document.querySelectorAll('.fit').forEach(f=>ro.observe(f))}</script>")


def page(hero=HERO):
    cards = ''
    for key, f in files.items():
        w, h = f['w'], f['h']
        cards += (f'<section style="display: flex; flex-direction: column; gap: 12px; width: min(100%, {w}px)">'
                  f'<header style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 24px">'
                  f'<h2 style="margin: 0; font-family: \'Gilda Display\', serif; font-weight: 400; font-size: 22px">{f["title"]}</h2>'
                  f'<p style="margin: 0; font-family: Newsreader, serif; font-style: italic; font-size: 14px; color: {SOFT}">{NOTES[key]}</p></header>'
                  f'<div class="fit" data-w="{w}" style="position: relative; width: 100%; aspect-ratio: {w} / {h}; overflow: hidden; box-shadow: 0 0 0 1px {HAIR}">'
                  f'<div style="position: absolute; top: 0; left: 0; width: {w}px; height: {h}px; transform-origin: 0 0">{f["body"]}</div></div></section>')
    html = f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Germinal — pistes de logo</title>
<meta name="claude:search" content="{SEARCH}">
{FONTS}
<style>body{{margin:0;background:#f4f4f5;color:{INK};overflow-x:clip}}a{{color:{SOFT}}}</style>
</head>
<body>
<main style="padding: clamp(16px, 5vw, 64px); display: flex; flex-direction: column; gap: 56px">
<div style="display: flex; flex-direction: column; gap: 16px; max-width: 720px">
<h1 style="margin: 0; font-family: 'Gilda Display', serif; font-weight: 400; font-size: clamp(34px, 6vw, 56px); line-height: 1.05">Germinal — pistes de logo</h1>
<p style="margin: 0; font-family: Newsreader, serif; font-size: 17px; line-height: 1.55; color: {SOFT}">{INTRO}</p>
</div>
<div style="display: flex; flex-wrap: wrap; gap: 56px 48px">
{cards}
</div>
</main>
{FIT}
</body>
</html>
"""
    return html.replace('__HERO__', hero)


def svg_files():
    """Standalone SVGs: ink on transparent, paper on transparent (for dark grounds)."""
    out = {}
    plain = {'01-titre': gen.titre, '02-graine': gen.graine,
             '02a-graine-nue': gen.graine_nue, '02b-graine-i': gen.graine_i, '02c-graine-syllabes': gen.graine_syllabes,
             '03-germe': gen.germe,
             '04-monogramme': gen.monogramme, '06-syllabes': gen.syllabes, '08-sceau': gen.sceau}
    for key, fn in plain.items():
        s = fn()[0]
        out[f'{key}-ink.svg'] = s.replace('currentColor', INK)
        out[f'{key}-paper.svg'] = s.replace('currentColor', PAPER)
    out['05-seuil-icon.svg'] = gen.seuil(bg=INK)[0]
    out['05-seuil-icon-reversed.svg'] = gen.seuil(fg=INK, bg=PAPER)[0]
    return out


def final_files():
    """The chosen logo (02b, tightest spacing) and the icons of the two environments: paper on
    ink in production, and the same drawings in ink on amber on staging (in staging/)."""
    lg = gen.logo()[0]
    files = {
        'germinal-ink.svg': lg.replace('currentColor', INK),
        'germinal-paper.svg': lg.replace('currentColor', PAPER),
        'germinal-currentcolor.svg': lg,
    }
    files.update(icons(PAPER, INK))
    files.update({f'staging/{name}': s for name, s in icons(INK, AMBER).items()})
    return files


def icons(fg, bg):
    """The icons of one environment. Germinal comes first on every one of them: the Staff app,
    the one most people have, takes GER MI NAL alone, as the site does; the Admin app adds
    its name under it on a reversed line. In a tab, where neither can be read, one capital each."""
    # the icons take a colour, not gen.INK (currentColor): a standalone file has none to inherit, so it renders black
    syllabes = gen.syllabes()[0]
    bandeau, bw, bh = gen.bandeau('ADMIN')
    g_height = gen.initiale()[2]

    def tab(letter, label):
        """A capital for 16-32 px: large, its strokes slightly thickened so it holds up at 16 px.
        Every letter at the G's scale (the G is the tallest: it overshoots the line)."""
        mark, _, h = gen.initiale(letter=letter)
        return gen.icone(mark, 0.72 * h / g_height, fg=fg, bg=bg, bold=3, label=label)[0]

    return {
        # 0.58, not 0.6: keeps the block inside the maskable safe circle (radius 0.4) on Android
        'icon.svg': gen.icone(syllabes, 0.58, fg=fg, bg=bg)[0],
        'icon-admin.svg': gen.icone(bandeau, safe(bw, bh), fg=fg, bg=bg, label='Germinal Admin')[0],
        'icon-small.svg': tab('G', 'Germinal'),
        'icon-admin-small.svg': tab('A', 'Germinal Admin'),
        'icon-staff-small.svg': tab('S', 'Germinal Staff'),
    }


def safe(w, h, across=0.76):
    """The share of an icon's height a w x h mark can take with its corners on a circle `across`
    of the icon wide. Android crops an icon to a circle 0.8 across: 0.76 stays clear of its edge."""
    return across * h / math.hypot(w, h)


if __name__ == '__main__':
    # the chosen logo and icons, ready to use, in docs/brand/logo/
    final = os.path.join(os.path.dirname(OUT), 'logo')
    os.makedirs(os.path.join(final, 'staging'), exist_ok=True)
    for name, s in final_files().items():
        open(os.path.join(final, name), 'w').write(s.replace('<svg ', '<?xml version="1.0" encoding="UTF-8"?>\n<svg ', 1) + '\n')
    os.makedirs(os.path.join(OUT, 'svg'), exist_ok=True)
    open(os.path.join(OUT, 'index.html'), 'w').write(page())
    for name, s in svg_files().items():
        open(os.path.join(OUT, 'svg', name), 'w').write(s.replace('<svg ', '<?xml version="1.0" encoding="UTF-8"?>\n<svg ', 1) + '\n')
    print('wrote', os.path.join(OUT, 'index.html'), 'and', len(svg_files()), 'SVGs')
