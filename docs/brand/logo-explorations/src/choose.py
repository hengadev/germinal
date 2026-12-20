"""Build the decision page: compare letter-spacing levels for the chosen logo, see them on the site.

    python3 docs/brand/logo-explorations/src/choose.py                  # writes choose.html next to index.html
    python3 docs/brand/logo-explorations/src/choose.py --artifact DIR   # self-contained copy: DIR/index.html + DIR/hero.webp

The page itself is src/choose.template.html; this script only fills in the outlined logos (from gen.py) and the photo path.
"""
import json, os, shutil, sys
import gen

SRC = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(SRC)                                   # docs/brand/logo-explorations
HERO = '../../../static/hero/hero.webp'                      # relative to choose.html
INK, PAPER = '#171717', '#ffffff'

def spaced(key):
    track, kern = gen.GRAINE_I_SPACING[key]
    return gen.graine_i(track=track, kern=kern)[0]


DATA = {
    # chosen: 02b « La graine sur le i »; the icon GER MI NAL, with the capital G alone in browser tabs.
    # Open question: the client asked for tighter letter spacing on the logo.
    'logos': [
        {'id': 'actuel', 'name': 'As drawn', 'label': 'spacing as drawn', 'svg': spaced('actuel'),
         'idea': 'The spacing Gilda Display comes with. For comparison.',
         'good': 'The most open, and the easiest to read at small sizes.',
         'watch': 'Airy at large sizes: the spacing that was found too loose.'},
        {'id': 'serre', 'name': 'Tighter', 'label': 'tighter spacing (−2.5 %)', 'svg': spaced('serre'),
         'idea': 'Every gap closed by 2.5 % of the type size. The r is held back from the m by hand.',
         'good': 'Visibly tighter without changing the character. Nothing touches, even in the email signature.',
         'watch': 'A moderate change: it shows side by side, less so on its own.'},
        {'id': 'tres-serre', 'name': 'Tightest', 'rec': True, 'label': 'tightest spacing (−4 %)', 'svg': spaced('tres-serre'),
         'idea': 'Every gap closed by 4 % of the type size. The serifs at the foot of the letters nearly meet.',
         'good': 'Compact and dense, like a magazine masthead: the clearest answer to the request.',
         'watch': 'The furthest Gilda goes: tighter, the letters run into each other. At the smallest sizes the serifs start to merge.'},
    ],
    'icon': {'name': 'GER MI NAL', 'svg': gen.syllabes()[0], 'k': 0.6, 'bg': INK, 'fg': PAPER},
    'tab': {'name': 'G', 'svg': gen.initiale()[0], 'k': 0.62, 'bg': INK, 'fg': PAPER},
}


def page(hero=HERO):
    tpl = open(os.path.join(SRC, 'choose.template.html')).read()
    data = json.dumps(DATA, ensure_ascii=False).replace('</', '<\\/')
    return tpl.replace('__DATA__', data).replace('__HERO__', hero)


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--artifact':
        dest = sys.argv[2]
        os.makedirs(dest, exist_ok=True)
        open(os.path.join(dest, 'index.html'), 'w').write(page('hero.webp'))
        shutil.copy(os.path.normpath(os.path.join(OUT, HERO)), os.path.join(dest, 'hero.webp'))
        print('wrote', os.path.join(dest, 'index.html'), 'and hero.webp')
    else:
        open(os.path.join(OUT, 'choose.html'), 'w').write(page())
        print('wrote', os.path.join(OUT, 'choose.html'))
