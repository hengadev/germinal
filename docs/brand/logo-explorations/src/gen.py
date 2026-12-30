"""Generate Germinal logo variants as outlined SVG (Gilda Display / Newsreader)."""
import json, math, re, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

# fonts come from the app's own node_modules (@fontsource packages)
NM = str(Path(__file__).resolve().parents[4] / 'node_modules') + '/'
FONTS = {
    'gilda': TTFont(NM + '@fontsource/gilda-display/files/gilda-display-latin-400-normal.woff2'),
    'news': TTFont(NM + '@fontsource-variable/newsreader/files/newsreader-latin-standard-normal.woff2'),
    'newsi': TTFont(NM + '@fontsource-variable/newsreader/files/newsreader-latin-standard-italic.woff2'),
}
INK = 'currentColor'
PAPER = '#ffffff'
SOFT = '#525252'


def r(v):
    return f'{v:.2f}'.rstrip('0').rstrip('.')


class Font:
    def __init__(self, key):
        self.f = FONTS[key]
        self.gs = self.f.getGlyphSet()
        self.cmap = self.f.getBestCmap()
        self.hm = self.f['hmtx']
        self.upm = self.f['head'].unitsPerEm

    def gname(self, ch):
        return self.cmap[ord(ch)] if len(ch) == 1 else ch

    def adv(self, g):
        return self.hm[g][0]

    def bounds(self, g):
        bp = BoundsPen(self.gs)
        self.gs[g].draw(bp)
        return bp.bounds


def rot_t(s, deg, x, y):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    # rotation (clockwise on screen for +deg) applied after flip
    # u,v font units; screen: X = s*u, Y = -s*v ; then rotate by deg
    # X' = X*ca - Y*sa ; Y' = X*sa + Y*ca
    # => X' = s*ca*u + s*sa*v ; Y' = s*sa*u - s*ca*v
    return (s * ca, s * sa, s * sa, -s * ca, x, y)


def glyph_d(font, g, x, y, size, deg=0.0):
    s = size / font.upm
    pen = SVGPathPen(font.gs, ntos=lambda v: r(v))
    font.gs[g].draw(TransformPen(pen, rot_t(s, deg, x, y)))
    return pen.getCommands()


def layout(font, text, size, track_em=0.0, kern=None):
    """Return list of (glyphname, x_offset_px) and total advance (without trailing tracking)."""
    kern = kern or {}
    s = size / font.upm
    out, x = [], 0.0
    names = text if isinstance(text, list) else list(text)
    for i, ch in enumerate(names):
        g = font.gname(ch)
        out.append((g, x))
        x += font.adv(g) * s + track_em * size
        if i + 1 < len(names):
            x += kern.get(ch + names[i + 1], 0) * s
    width = x - track_em * size
    return out, width


def ink_bounds(font, glyphs, size):
    s = size / font.upm
    xs = []
    for g, ox in glyphs:
        b = font.bounds(g)
        if b:
            xs += [ox + b[0] * s, ox + b[2] * s]
    return min(xs), max(xs)


def text_d(font, text, size, x, y, track_em=0.0, kern=None, align='left'):
    glyphs, w = layout(font, text, size, track_em, kern)
    lo, hi = ink_bounds(font, glyphs, size)
    if align == 'center':
        x0 = x - (lo + hi) / 2
    elif align == 'right':
        x0 = x - hi
    else:
        x0 = x - lo
    d = ''.join(glyph_d(font, g, x0 + ox, y, size) for g, ox in glyphs)
    return d, (x0 + lo, x0 + hi), glyphs, x0


def seed_d(cx, cy, length, width, deg):
    """An almond (vesica) seed centred at cx,cy, long axis rotated deg from vertical."""
    # vesica from two circular arcs: half-length L, half-width W
    L, W = length / 2, width / 2
    R = (L * L + W * W) / (2 * W)
    a = math.radians(deg)
    def p(u, v):  # u along width, v along length (up = -)
        return (cx + u * math.cos(a) - v * math.sin(a), cy + u * math.sin(a) + v * math.cos(a))
    top, bot = p(0, -L), p(0, L)
    return (f'M{r(top[0])} {r(top[1])}A{r(R)} {r(R)} {r(deg)} 0 1 {r(bot[0])} {r(bot[1])}'
            f'A{r(R)} {r(R)} {r(deg)} 0 1 {r(top[0])} {r(top[1])}Z')


def svg(w, h, body, label):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {r(w)} {r(h)}" '
            f'role="img" aria-label="{label}">{body}</svg>')


G = Font('gilda')
N = Font('news')
NI = Font('newsi')
out = {}

# ---------------------------------------------------------------- 01 Titre
def titre(color=INK, size=100):
    d, (lo, hi), _, _ = text_d(G, 'GERMINAL', size, 0, size * 0.70, track_em=0.30)
    w = hi - lo
    return svg(w, size * 0.70, f'<path fill="{color}" d="{d}"/>', 'Germinal'), w, size * 0.70

# ---------------------------------------------------------------- 02 La graine
def graine(color=INK, size=100):
    kern = {}
    d, (lo, hi), glyphs, x0 = text_d(G, 'Germinal', size, 0, size * 0.892, kern=kern)
    cap = size * 0.70
    base = size * 0.892
    # seed sits where a full stop would: after the l, resting on the baseline
    s = size / 1000
    sx = hi + 150 * s
    seed = seed_d(sx, base - 62 * s, 190 * s, 88 * s, 62)
    w = sx + 95 * s
    return svg(w, size * 0.902, f'<path fill="{color}" d="{d}"/><path fill="{color}" d="{seed}"/>', 'Germinal'), w, size * 0.902

# ---------------------------------------------------------------- 02 variants: the seed away from the end
# The client turned down the seed as a full stop: at the end of the name it reads as a point and
# sits too close to another brand. Each variant keeps « Germinal » in Gilda and moves the seed.
GRAINE_BASE = 0.892   # baseline, as a fraction of size; the headroom above holds the l's ascender


def _wordmark(color, size, parts, track=0.0, kern=None):
    """Set parts (list of glyph lists) one after another, with a gap (font units) between them.
    track is in em (negative = tighter); kern maps a pair of glyph names to extra font units."""
    s = size / 1000
    base = size * GRAINE_BASE
    d, x, placed = '', 0.0, []
    for i, (glyphs, gap_before) in enumerate(parts):
        x += gap_before * s
        gl, adv = layout(G, glyphs, size, track, kern)
        adv += track * size              # layout leaves out the tracking after the last glyph
        lo, _ = ink_bounds(G, gl, size)
        if i == 0:
            x -= lo                      # first ink starts at x = 0
        d += ''.join(glyph_d(G, g, x + ox, base, size) for g, ox in gl)
        placed.append((gl, x))
        x += adv
    last_gl, last_x = placed[-1]
    w = last_x + ink_bounds(G, last_gl, size)[1]
    return d, w, base, s, placed


def graine_nue(color=INK, size=100):
    """V1: the wordmark alone, no seed. The seed lives in the icon and the other pieces."""
    d, w, base, s, _ = _wordmark(color, size, [(list('Germinal'), 0)])
    return svg(w, size * 0.902, f'<path fill="{color}" d="{d}"/>', 'Germinal'), w, size * 0.902


# Letter spacing for 02b, which the client asked to tighten. Gilda has no kerning for these pairs and only
# 30 units of side margin at the serifs, so past -0.025 em the r's ear meets the m: each level opens that
# pair back up by hand, and closes the G's open side a little. Past -0.04 em the foot serifs run together.
GRAINE_I_SPACING = {
    'actuel': (0.0, {}),
    'serre': (-0.025, {'rm': 12, 'Ge': -10}),
    'tres-serre': (-0.04, {'rm': 30, 'Ge': -15}),
}


LOGO_SPACING = 'tres-serre'   # the client's pick (December 2026)


def graine_i(color=INK, size=100, track=None, kern=None):
    """V2: the dot of the i is the seed, standing upright (leaning, it reads as an accent).
    Spacing defaults to the chosen level; pass track and kern to draw another."""
    if track is None:
        track, kern = GRAINE_I_SPACING[LOGO_SPACING]
    d, w, base, s, placed = _wordmark(color, size, [(['G', 'e', 'r', 'm', 'dotlessi', 'n', 'a', 'l'], 0)], track, kern)
    gl, x = placed[0]
    ox = gl[4][1]
    # Gilda's own dot is centred at (163, 643) in the glyph; the seed takes its place, large enough
    # to read as a seed in the logo, still a plain dot at nav size
    seed = seed_d(x + ox + 163 * s, base - 667 * s, 220 * s, 104 * s, 0)
    body = f'<path fill="{color}" d="{d}"/><path fill="{color}" d="{seed}"/>'
    return svg(w, size * 0.902, body, 'Germinal'), w, size * 0.902


def graine_syllabes(color=INK, size=100):
    """V3: Ger·mi·nal, the syllable breaks marked by small seeds, as the GER MI NAL icon splits the name."""
    gap = 120
    d, w, base, s, placed = _wordmark(color, size, [(list('Ger'), 0), (list('mi'), gap), (list('nal'), gap)])
    seeds = ''
    for (pgl, px), (gl, x) in zip(placed, placed[1:]):
        prev_end = px + ink_bounds(G, pgl, size)[1]
        start = x + ink_bounds(G, gl, size)[0]
        cx = (prev_end + start) / 2               # centred in the white between the two syllables
        seeds += f'<path fill="{color}" d="{seed_d(cx, base - 290 * s, 128 * s, 74 * s, 0)}"/>'
    return svg(w, size * 0.902, f'<path fill="{color}" d="{d}"/>{seeds}', 'Germinal'), w, size * 0.902


# ---------------------------------------------------------------- the final logo and icons
def logo(color=INK, size=100):
    """The logo: 02b at the chosen spacing, as one path, its box cropped to the ink
    (from the top of the seed to the overshoot of the round letters under the baseline)."""
    s = size / 1000
    full, w, _ = graine_i(color, size)
    d = ''.join(re.findall(r' d="([^"]+)"', full))
    top, bottom = size * GRAINE_BASE - 777 * s, size * GRAINE_BASE + 10 * s
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {r(top)} {r(w)} {r(bottom - top)}" role="img" aria-label="Germinal">'
            f'<path fill="{color}" d="{d}"/></svg>'), w, bottom - top


def icone(mark, k, px=512, fg=PAPER, bg=INK, bold=0.0, label='Germinal'):
    """A square app icon: mark (an SVG from this file, drawn in currentColor) centred at k of the height.
    bold thickens the strokes by that many mark units (for 16-32 px, where Gilda's hairlines fade)."""
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', mark).group(1).split()]
    scale = px * k / vb[3]
    tx = (px - vb[2] * scale) / 2 - vb[0] * scale
    ty = (px - vb[3] * scale) / 2 - vb[1] * scale
    inner = re.search(r'<svg[^>]*>(.*)</svg>', mark, re.S).group(1).replace('currentColor', fg)
    if bold:
        inner = inner.replace('<path ', f'<path stroke="{fg}" stroke-width="{r(bold)}" stroke-linejoin="round" ')
    body = (f'<rect width="{px}" height="{px}" fill="{bg}"/>'
            f'<g transform="translate({r(tx)} {r(ty)}) scale({r(scale)})">{inner}</g>')
    return svg(px, px, body, label), px, px


def icone_soulignee(mark, fg=PAPER, bg=INK, label='Germinal'):
    """The same for 16-32 px, with a line under the mark. The line sits on whole pixels at 16 px
    (14 wide, 2 tall, 1 from the edges), so it stays sharp there."""
    px, pixel = 512, 32
    square, _, _ = icone(mark, 0.65, px, fg, bg, bold=3, label=label)
    # the mark, centred by icone(), moves up to one pixel from the top
    up = (px - 0.65 * px) / 2 - 1.2 * pixel
    line = f'<rect x="{pixel}" y="{px - 3 * pixel}" width="{px - 2 * pixel}" height="{2 * pixel}" fill="{fg}"/>'
    return (square.replace('<g ', f'<g transform="translate(0 {r(-up)})"><g ', 1)
            .replace('</g></svg>', f'</g></g>{line}</svg>')), px, px


def initiale(color=INK, size=100):
    """The capital G alone, where three lines can't be read (16-32 px)."""
    g = G.gname('G')
    b = G.bounds(g)
    k = size / 1000
    d = glyph_d(G, g, -b[0] * k, b[3] * k, size)
    w, h = (b[2] - b[0]) * k, (b[3] - b[1]) * k
    return svg(w, h, f'<path fill="{color}" d="{d}"/>', 'Germinal'), w, h


def bandeau(role='ADMIN', color=INK, size=100):
    """GER / MI / NAL, and under it the app's name as one reversed line: the word cut out of a
    bar as wide as the measure. Germinal leads, the role is the smaller of the two. One colour,
    so it sits on any ground: the ground shows through the letters."""
    brand, w, h = syllabes(color, size)
    k = size / 100
    gap, pad, inset = 32 * k, 13 * k, 12 * k      # under NAL; above and under the word; at its sides
    # the word set solid (no letter spacing), as large as fits between the side margins
    gl, _ = layout(G, role, size)
    lo, hi = ink_bounds(G, gl, size)
    rs = size * (w - 2 * inset) / (hi - lo)
    cap = rs * 0.70
    top = h + gap
    bottom = top + cap + 2 * pad
    word, _, _, _ = text_d(G, role, rs, inset, top + pad + cap)
    bar = f'M0 {r(top)}H{r(w)}V{r(bottom)}H0Z'
    lines = re.search(r'<svg[^>]*>(.*)</svg>', brand, re.S).group(1)
    # even-odd: the letters are holes in the bar, their counters (A, D) bar again
    body = f'{lines}<path fill="{color}" fill-rule="evenodd" d="{bar}{word}"/>'
    return svg(w, bottom, body, f'Germinal {role.capitalize()}'), w, bottom


# ---------------------------------------------------------------- 03 Le germe (lowercase i sprouts)
def germe(color=INK, size=100):
    s = size / 1000
    asc = 0.80 * size  # headroom for the sprout
    base = asc + 0  # baseline y
    text = ['g', 'e', 'r', 'm', 'dotlessi', 'n', 'a', 'l']
    glyphs, w = layout(G, text, size, 0.0)
    lo, hi = ink_bounds(G, glyphs, size)
    x0 = -lo
    d = ''.join(glyph_d(G, g, x0 + ox, base, size) for g, ox in glyphs)
    # dotless i stem centre
    gi, ox = glyphs[4]
    b = G.bounds('dotlessi')
    cx = x0 + ox + (b[0] + b[2]) / 2 * s
    # in place of the tittle: two cotyledons opening from the seed, on a short shoot
    def fu(u, v):  # font units relative to glyph origin -> px
        return (x0 + ox + u * s, base - v * s)
    bx, by = 163, 585
    leaves = ''
    for sgn in (-1, 1):
        a = math.radians(52)
        L, W = 158, 70
        cxu = bx + sgn * math.sin(a) * L / 2
        cyu = by + math.cos(a) * L / 2
        px, py = fu(cxu, cyu)
        leaves += f'<path fill="{color}" d="{seed_d(px, py, L * s, W * s, sgn * 52)}"/>'
    sx0, sy0 = fu(bx, 548)
    sx1, sy1 = fu(bx, 600)
    stem = (f'<path d="M{r(sx0)} {r(sy0)}L{r(sx1)} {r(sy1)}" stroke="{color}" '
            f'stroke-width="{r(24*s)}" fill="none"/>')
    stem_top = base - 0.70 * size
    hgt = base + 0.285 * size
    body = f'<path fill="{color}" d="{d}"/>{stem}{leaves}'
    # crop the top to the sprout
    top = base - 0.892 * size
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {r(top)} {r(hi-lo)} {r(hgt-top)}" role="img" aria-label="germinal">{body}</svg>',
            hi - lo, hgt - top)

# ---------------------------------------------------------------- 04 Monogramme (G in a seed)
def monogramme(color=INK, size=100, stroke=1.4):
    # vesica outline, G centred
    H = size * 1.5
    W = size * 0.98
    cx, cy = W / 2 + stroke, H / 2 + stroke
    seed = seed_d(cx, cy, H, W, 0)
    gs = size * 0.92
    d, (lo, hi), _, _ = text_d(G, 'G', gs, cx, cy + gs * 0.35, align='center')
    body = f'<path d="{seed}" fill="none" stroke="{color}" stroke-width="{stroke}"/><path fill="{color}" d="{d}"/>'
    return svg(W + 2 * stroke, H + 2 * stroke, body, 'Germinal'), W + 2 * stroke, H + 2 * stroke

# ---------------------------------------------------------------- 05 Seuil (app icon)
def seuil(px=512, fg=PAPER, bg=INK):
    size = px * 0.78
    s = size / 1000
    # lowercase g, optically centred (ink box), plus a seed for a tittle-like accent? keep g alone
    b = G.bounds('g')
    gw, gh = (b[2] - b[0]) * s, (b[3] - b[1]) * s
    x = (px - gw) / 2 - b[0] * s
    y = (px - gh) / 2 + b[3] * s
    d = glyph_d(G, 'g', x, y, size)
    body = f'<rect width="{px}" height="{px}" fill="{bg}"/><path fill="{fg}" d="{d}"/>'
    return svg(px, px, body, 'Germinal'), px, px

# ---------------------------------------------------------------- 06 Syllabes (stacked, justified)
def syllabes(color=INK, size=100):
    cap = size * 0.70
    lead = size * 0.92
    target = None
    lines = ['GER', 'MI', 'NAL']
    # natural widths with modest tracking; the widest sets the measure
    nat = []
    for t in lines:
        gl, _ = layout(G, t, size, 0.12)
        lo, hi = ink_bounds(G, gl, size)
        nat.append(hi - lo)
    target = max(nat)
    body = ''
    for i, t in enumerate(lines):
        # solve tracking so ink width == target
        gl0, _ = layout(G, t, size, 0.0)
        lo0, hi0 = ink_bounds(G, gl0, size)
        n = len(t) - 1
        tr = (target - (hi0 - lo0)) / n / size
        d, _, _, _ = text_d(G, t, size, 0, cap + i * lead, track_em=tr)
        body += f'<path fill="{color}" d="{d}"/>'
    h = cap + 2 * lead
    return svg(target, h, body, 'Germinal'), target, h

# ---------------------------------------------------------------- 08 Sceau (circular seal)
def sceau(color=INK, R=200):
    pad = 2
    C = R + pad
    body = f'<circle cx="{C}" cy="{C}" r="{R}" fill="none" stroke="{color}" stroke-width="1.5"/>'
    body += f'<circle cx="{C}" cy="{C}" r="{r(R*0.68)}" fill="none" stroke="{color}" stroke-width="1"/>'
    size = R * 0.17
    rt = R * 0.80  # baseline radius for the top arc text (text upright, reading clockwise)

    def arc_text(font, text, size, radius, centre_deg, track_em, outward=True):
        gl, w = layout(font, text, size, track_em)
        lo, hi = ink_bounds(font, gl, size)
        span = (hi - lo) / radius  # radians
        res = ''
        sgn = 1 if outward else -1
        start = math.radians(centre_deg) - sgn * span / 2
        for g, ox in gl:
            adv = font.adv(g) * size / font.upm
            mid = ox - lo + adv / 2
            ang = start + sgn * mid / radius
            # point on circle (angle measured clockwise from 12 o'clock)
            px = C + radius * math.sin(ang)
            py = C - radius * math.cos(ang)
            deg = math.degrees(ang) if outward else math.degrees(ang) + 180
            # glyph origin is at its left edge: shift back by half advance along tangent
            t = math.radians(deg)
            gx = px - (adv / 2) * math.cos(t)
            gy = py - (adv / 2) * math.sin(t)
            res += glyph_d(font, g, gx, gy, size, deg)
        return res, span

    Rm = R * 0.84                 # middle of the lettering band
    ts, bs = size * 1.25, size * 0.66
    top, span_t = arc_text(G, 'GERMINAL', ts, Rm - ts * 0.35, 0, 0.30, True)
    bot, span_b = arc_text(N, 'STUDIO DE CURATION', bs, Rm + bs * 0.33, 180, 0.30, False)
    body += f'<path fill="{color}" d="{top}{bot}"/>'
    for deg in (90, 270):
        a = math.radians(deg)
        x = C + Rm * math.sin(a)
        y = C - Rm * math.cos(a)
        body += f'<path fill="{color}" d="{seed_d(x, y, size*0.42, size*0.20, 0)}"/>'
    # centre: lowercase g
    gsz = R * 0.66
    d, _, _, _ = text_d(G, 'g', gsz, C, C + gsz * 0.15, align='center')
    body += f'<path fill="{color}" d="{d}"/>'
    return svg(2 * C, 2 * C, body, 'Germinal'), 2 * C, 2 * C
