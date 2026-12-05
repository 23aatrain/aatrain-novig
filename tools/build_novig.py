#!/usr/bin/env python3
"""Build the Novig edition of AAtrain Sports from a prop-card checkout.

    python3 tools/build_novig.py <prop-card checkout> <this repo>

Copies every page and file of prop-card (not its workflows, scripts or the golf DFS tracker), puts novig-only.js first on
every page, and makes the small per-page changes below so each page shows Novig only. Run nightly by .github/workflows/sync.yml,
so changes made to the main site carry over. A change that no longer matches the main site's code is reported, not fatal.
"""
import os, re, shutil, sys

SRC, OUT = sys.argv[1], sys.argv[2]
SKIP_TOP = {'.git', '.github', 'tools', 'README.md', 'golf-live.html', 'golf-data', 'golfers'}   # golf = FanDuel DFS: dropped
OWN = {'novig-only.js', 'tools', '.github', '.git', 'README.md', '.nojekyll'}                     # this repo's own files

# AN sportsbook odds on these pages are swapped for Novig's prices by novig-only.js
NOVIG_AN = {'lines.html', 'cfb.html', 'cbb.html', 'cfb-week.html', 'cfb-grades.html', 'cfb-history.html', 'cbb-grades.html'}

BOOKS4 = 'FanDuel, BetMGM, Caesars and Fanatics'
EDITS = {
    'site-nav.js': [
        (re.compile(r"\n\s*\{ id: 'golf'.*?\] \},", re.S), ''),
        ("desc: 'Best price across your books, Novig and Kalshi'", "desc: 'Novig lines, model edges and analyst picks'"),
        ("alt=\"AAtrain Sports\" width=\"110\" height=\"36\">'", "alt=\"AAtrain Sports\" width=\"110\" height=\"36\"><span style=\"font-size:13px;color:#3ddc97;letter-spacing:.1em\">NOVIG</span>'"),
        ("'propcard:last'", "'novigcard:last'"),
    ],
    'index.html': [
        ('<title>AAtrain Sports</title>', '<title>AAtrain Sports · Novig</title>'),
        ('Every live bet card, team-grades model and betting tool in one place.', 'The Novig edition: every bet card, model and tool, priced at Novig only.'),
        ("'propcard:last'", "'novigcard:last'"),
    ],
    'lines.html': [
        ("const AN_BOOKS = {69:'FanDuel', 75:'BetMGM', 49:'Caesars', 2988:'Fanatics'};", "const AN_BOOKS = {69:'Novig'};   // Novig edition: the 69 slot carries Novig's prices (novig-only.js)"),
        ("const PER_BOOKS = Object.assign({}, AN_BOOKS, {4616:'theScore'});", "const PER_BOOKS = {69:'Novig'};"),
        ("const UFC_FALLBACK = { 69: [69, 1006], 75: [75], 49: [49, 123, 1005, 3120], 2988: [2988], 4616: [4616] };", "const UFC_FALLBACK = {};   // Novig edition: no sportsbook UFC prices (Novig's come from its own feed)"),
        ("  if (isMethod(bet.market)) return novigMethodOffers(nv, g, bet);\n", "  if (isMethod(bet.market)) return novigMethodOffers(nv, g, bet);\n  return [];   // Novig edition: game lines already arrive as Novig in the book slot\n"),
        (BOOKS4 + ' (from Action Network', 'Novig (from Novig'),
    ],
    'cbb-grades.html': [
        ("const BOOKN={69:'FanDuel',75:'BetMGM',49:'Caesars',2988:'Fanatics',4616:'theScore Bet',4620:'theScore Bet'};", "const BOOKN={69:'Novig'};"),
        ("function novigOffers(x){", "function novigOffers(x){return [];"),
        ("function kalshiOffers(x){", "function kalshiOffers(x){return [];"),
        ("const BOOKS_ALL=['FanDuel','DraftKings','BetMGM','Caesars','Fanatics','theScore Bet','bet365','BetRivers','Hard Rock Bet','Novig','Kalshi'];", "const BOOKS_ALL=['Novig'];"),
        ("{book:'FanDuel',line:ln(x0.side_line),odds:'-110'", "{book:'Novig',line:ln(x0.side_line),odds:'-110'"),
    ],
    'nfl.html': [
        ("const MKT_BOOKS = { 69: 'FanDuel', 75: 'BetMGM', 49: 'Caesars', 2988: 'Fanatics', 4620: 'theScore Bet' }", "const MKT_BOOKS = {}"),
        ("const MYB = { 69: 'FanDuel', 75: 'BetMGM', 49: 'Caesars', 2988: 'Fanatics', 4620: 'theScore Bet' }", "const MYB = {}"),
        # profitable only at a live Novig price (not the -110 grade)
        ("Math.max(x.grade && x.grade.edge != null && !x.grade.over_limit ? x.grade.edge : -9, x.live ?", "Math.max(-9, x.live ?"),
        ("'no price': ['', 'No price at your books']", "'no price': ['', 'No price at Novig']"),
    ],
}
for f in ('cfb-week.html', 'cfb-grades.html', 'cfb-history.html'):
    EDITS[f] = [(BOOKS4, 'Novig')]


def main():
    os.makedirs(OUT, exist_ok=True)
    for name in os.listdir(OUT):          # clear the last copy (keep this repo's own files)
        if name in OWN: continue
        p = os.path.join(OUT, name)
        shutil.rmtree(p) if os.path.isdir(p) and not os.path.islink(p) else os.remove(p)
    for name in os.listdir(SRC):
        if name in SKIP_TOP: continue
        s, d = os.path.join(SRC, name), os.path.join(OUT, name)
        shutil.copytree(s, d, symlinks=True) if os.path.isdir(s) else shutil.copy2(s, d)
    warn = []
    for f, edits in EDITS.items():
        p = os.path.join(OUT, f)
        if not os.path.exists(p): warn.append(f'{f}: missing'); continue
        t = open(p, encoding='utf-8').read()
        for old, new in edits:
            if isinstance(old, re.Pattern):
                t, n = old.subn(new, t)
            else:
                n = t.count(old); t = t.replace(old, new)
            if not n: warn.append(f'{f}: no match for {str(getattr(old, "pattern", old))[:70]!r}')
        open(p, 'w', encoding='utf-8').write(t)
    for f in os.listdir(OUT):
        if not f.endswith('.html'): continue
        p = os.path.join(OUT, f); t = open(p, encoding='utf-8').read()
        tag = ('<script>window.NOVIG_AN=true</script>' if f in NOVIG_AN else '') + '<script src="novig-only.js"></script>'
        t, n = re.subn(r'(<head[^>]*>)', lambda m: m.group(1) + '\n' + tag, t, count=1, flags=re.I)
        if not n: warn.append(f'{f}: no <head>')
        # analyst lists change weekly: always the main site's copy
        t = t.replace('<script src="experts.js"></script>', '<script src="/prop-card/experts.js"></script>')
        open(p, 'w', encoding='utf-8').write(t)
    print('\n'.join(['WARN ' + w for w in warn]) or 'all edits applied')


main()
