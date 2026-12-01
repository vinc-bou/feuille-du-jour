"""Football américain (NFL et NCAA) : notes Elo avec écart de points, calculées sur les scores ESPN -> en-ligne/<ligue>-elo.json,
lu par js/usfoot.js pour la victoire, le handicap (écart) et le total de points.

Méthode (type FiveThirtyEight) : chance de victoire = 1 / (1 + 10^(-(Ra - Rb + avantage du terrain) / 400)) ;
mise à jour K × multiplicateur d'écart ln(|écart| + 1) × 2,2 / (0,001 × écart Elo du vainqueur + 2,2) ;
retour d'un tiers vers la moyenne entre deux saisons. Écart attendu = différence Elo / 25 points.
Total attendu : moyennes attaque/défense des 8 derniers matchs, rapprochées de la moyenne de la ligue.
Réglages et mesure : saisons passées en ordre chronologique, chaque match prédit AVANT de servir à la mise à jour.

Usage : python nfl_elo.py [nfl|ncaa] [--test]"""
import json, math, os, sys, time, urllib.request

LIG = {'nfl': ('football/nfl', ''), 'ncaa': ('football/college-football', '&groups=80')}  # 80 = FBS (1re division)
OUT_DIR = os.environ.get('FEUILLE_RESULTATS', 'resultats')
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', 'usfoot')


def get(u, tries=3):
    for i in range(tries):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40))
        except Exception:
            time.sleep(2 + 3 * i)
    return None


def season_games(lg, season, final=True):
    """matchs d'une saison (saison régulière + phases finales). Saisons terminées gardées en cache disque."""
    path, extra = LIG[lg]
    fn = os.path.join(CACHE, f'{lg}-{season}.json')
    if final and os.path.exists(fn):
        return json.load(open(fn, encoding='utf-8'))
    out = {}
    for stype, weeks in ((2, range(1, 19 if lg == 'nfl' else 17)), (3, range(1, 6 if lg == 'nfl' else 2))):
        for w in weeks:
            j = get(f'https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard?dates={season}&seasontype={stype}&week={w}{extra}&limit=300')
            for e in (j or {}).get('events', []):
                c = e['competitions'][0]
                t = {x['homeAway']: x for x in c['competitors']}
                if 'home' not in t or 'away' not in t:
                    continue
                st = e['status']['type']['state']
                out[e['id']] = {'id': e['id'], 'date': e['date'], 'st': st, 'neutral': bool(c.get('neutralSite')),
                                'h': t['home']['team']['displayName'], 'a': t['away']['team']['displayName'],
                                'hs': int(t['home'].get('score') or 0), 'as': int(t['away'].get('score') or 0)}
    games = sorted(out.values(), key=lambda g: g['date'])
    if final:
        os.makedirs(CACHE, exist_ok=True)
        json.dump(games, open(fn, 'w', encoding='utf-8'))
    return games


def run(games, K=20, HFA=48, REG=1 / 3, MOVM=2.2):
    R, season_of, pred, pts = {}, {}, [], {}
    for g in games:
        if g['st'] != 'post':
            continue
        s = g['season']
        for tm in (g['h'], g['a']):
            if season_of.get(tm) is not None and season_of[tm] != s:  # nouvelle saison : retour partiel vers 1500
                R[tm] = 1500 + (R[tm] - 1500) * (1 - REG)
            season_of[tm] = s
        rh, ra = R.get(g['h'], 1500.0), R.get(g['a'], 1500.0)
        hfa = 0 if g['neutral'] else HFA
        d = rh + hfa - ra
        p = 1 / (1 + 10 ** (-d / 400))
        mov = g['hs'] - g['as']
        pred.append((g['date'], s, p, 1 if mov > 0 else 0 if mov < 0 else 0.5, d / 25, mov, g))
        if mov == 0:
            y = 0.5
        else:
            y = 1 if mov > 0 else 0
        wd = d if mov > 0 else -d
        mult = math.log(abs(mov) + 1) * MOVM / (0.001 * wd + MOVM) if mov else 1
        R[g['h']] = rh + K * mult * (y - p)
        R[g['a']] = ra - K * mult * (y - p)
        for tm, f, a in ((g['h'], g['hs'], g['as']), (g['a'], g['as'], g['hs'])):
            pts.setdefault(tm, []).append((f, a))
    return R, pred, pts


def logloss(pred, lo, hi):
    L = [x for x in pred if lo <= x[1] < hi and x[3] != 0.5]
    ll = -sum(y * math.log(min(max(p, 1e-4), 1 - 1e-4)) + (1 - y) * math.log(1 - min(max(p, 1e-4), 1 - 1e-4)) for _, _, p, y, *_ in L) / len(L)
    br = sum((p - y) ** 2 for _, _, p, y, *_ in L) / len(L)
    sd = (sum((m - e) ** 2 for *_, e, m, g in L) / len(L)) ** 0.5
    return ll, br, len(L), sd


def main():
    lg = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in LIG else 'nfl'
    test = '--test' in sys.argv
    now = time.gmtime()
    cur = now.tm_year if now.tm_mon >= 8 else now.tm_year - 1   # saison NFL/NCAA : septembre -> février
    first = cur - (11 if test else 4)
    games = []
    for s in range(first, cur + 1):
        for g in season_games(lg, s, final=s < cur):
            g['season'] = s
            games.append(g)
    print(f'{lg} : {len(games)} matchs, saisons {first}-{cur}')
    if test:
        best = None
        for K in (32, 40, 48, 60):
            for HFA in (60, 75, 90, 110):
                _, pred, _ = run(games, K, HFA)
                ll = logloss(pred, cur - 6, cur - 2)[0]
                if not best or ll < best[0]:
                    best = (ll, K, HFA)
        print('réglage (saisons', cur - 6, '->', cur - 3, ') : log-loss %.4f K=%d avantage terrain=%d' % best)
        _, pred, _ = run(games, best[1], best[2])
        ll, br, n, sd = logloss(pred, cur - 2, cur + 1)
        print(f'TEST saisons {cur - 2}-{cur} (jamais vues au réglage) : log-loss {ll:.4f} Brier {br:.4f} n={n} | hasard 0,6931 | écart réel vs prévu : sd {sd:.1f} points')
        return
    K, HFA = (16, 20) if lg == 'nfl' else (40, 60)  # NFL réglé le 01/12/2026 (test 2024-26 : log-loss 0,622) ; NCAA FBS : 0,540
    R, pred, pts = run(games, K, HFA)
    _, _, n, sd = logloss(pred, cur - 2, cur + 1)
    allp = [f + a for tm in pts for f, a in pts[tm][-30:]]
    avg = sum(allp) / max(1, len(allp)) / 2
    teams = {}
    for tm, r in R.items():
        last = pts.get(tm, [])[-8:]
        if not last:
            continue
        n8 = len(last)
        att = (sum(f for f, _ in last) + avg * 4) / (n8 + 4)
        de = (sum(a for _, a in last) + avg * 4) / (n8 + 4)
        teams[tm] = [round(r, 1), round(att, 1), round(de, 1), n8]
    tot = [g['hs'] + g['as'] for g in games if g['st'] == 'post' and g['season'] >= cur - 1]
    mt = sum(tot) / len(tot)
    sdt = (sum((x - mt) ** 2 for x in tot) / len(tot)) ** 0.5
    out = {'made': int(time.time()), 'league': lg, 'K': K, 'hfa': HFA, 'sdMargin': round(sd, 1), 'sdTotal': round(sdt * 0.9, 1),
           'avgTeam': round(avg, 1), 'teams': teams}
    os.makedirs(OUT_DIR, exist_ok=True)
    fn = os.path.join(OUT_DIR, f'{lg}-elo.json')
    json.dump(out, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{fn} : {len(teams)} équipes, écart-type écart {sd:.1f}, total {sdt:.1f}')


if __name__ == '__main__':
    main()
