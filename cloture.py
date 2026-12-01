"""L'app contre la cote de clôture (foot) — tourne chaque nuit, mais ne MESURE que tous les 14 jours et jamais sur moins de
3 semaines de matchs (en dessous, c'est du bruit : consigne de l'utilisateur du 01/12/2026).

1. Chaque nuit : les prédictions foot du jour (en-ligne/AAAAMMJJ.json, publiées AVANT les matchs) sont ajoutées à
   en-ligne/predictions-foot.json (la mémoire des prédictions : les fichiers du jour ne sont pas gardés indéfiniment).
2. Tous les 14 jours : football-data.co.uk (saison en cours, 16 championnats) donne le résultat, la moyenne des cotes à
   l'ouverture et la clôture Betfair Exchange (la référence ; Pinnacle n'est plus fiable depuis juillet 2025).
   Mesures : log-loss app / bookmakers / clôture, par période ; CLV des « paris de valeur » de l'app contre « toujours le favori ».
   -> en-ligne/cloture.json (carte dans Réglages (admin)).
3. Poids des bookmakers dans le foot (MKW, 0,7 aujourd'hui) : appris sur les 2/3 les plus anciens des matchs où l'app a gardé sa
   part « modèle seul », puis VÉRIFIÉ sur le tiers le plus récent ; adopté seulement s'il y fait mieux, avec au moins 300 matchs
   de vérification. Sinon on garde 0,7. -> en-ligne/poids.json (lu par js/poids.js).

Usage : python cloture.py [--forcer] [--depuis-git]   (--depuis-git : reconstitue la mémoire à partir de l'historique git)"""
import csv, glob, io, json, math, os, random, re, subprocess, sys, time, unicodedata, urllib.request
from datetime import datetime, timezone

OUT = os.environ.get('FEUILLE_RESULTATS', 'resultats')
MEM, RES, POIDS = (os.path.join(OUT, f) for f in ('predictions-foot.json', 'cloture.json', 'poids.json'))
DIV = {'fra.1': 'F1', 'fra.2': 'F2', 'eng.1': 'E0', 'eng.2': 'E1', 'esp.1': 'SP1', 'esp.2': 'SP2', 'ita.1': 'I1', 'ita.2': 'I2',
       'ger.1': 'D1', 'ger.2': 'D2', 'por.1': 'P1', 'ned.1': 'N1', 'bel.1': 'B1', 'tur.1': 'T1', 'sco.1': 'SC0', 'gre.1': 'G1'}
STOP = {'fc', 'cf', 'sc', 'ac', 'afc', 'as', 'sv', 'fk', 'sk', 'club', 'de', 'la', 'cd', 'ud', 'rc', 'vfl', 'vfb', 'tsg', 'bsc', 'sd',
        'us', 'ss', 'calcio', 'the', 'and', 'city', 'united', 'utd', 'real', 'athletic', 'sporting', 'cp', 'ca', 'bv', '1', 'fsv'}
DEBUT_METHODE = '2026-11-18'   # méthode actuelle (dossier chiffré, calibrage, apprentissage) : le verdict principal part de là
MKW0 = 0.7


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    return [w for w in re.sub(r'[^a-z0-9 ]+', ' ', s).split() if w not in STOP]


def same(a, b):
    A, B = norm(a), norm(b)
    if not A or not B:
        return 0
    return sum(1 for w in A if any(w == x or (len(w) >= 4 and len(x) >= 4 and (w.startswith(x[:4]) or x.startswith(w[:4]))) for x in B)) / min(len(A), len(B))


def from_analyses(j):
    out = []
    for a in j.get('analyses', []):
        lg = (a.get('match') or {}).get('lg') or a.get('compId')
        if a.get('sport') != 'soccer' or lg not in DIV or a.get('p1') is None:
            continue
        m = a['match']
        out.append({'div': DIV[lg], 'ts': m['ts'], 'h': m['h'].get('name'), 'a': m['a'].get('name'),
                    'p': [round(a['p1'], 4), round(a['pX'], 4), round(a['p2'], 4)], 'pure': a.get('pure')})
    return out


def remember():
    mem = json.load(open(MEM, encoding='utf-8')) if os.path.exists(MEM) else {'p': {}}
    files = []
    if '--depuis-git' in sys.argv:
        names = sorted(set(x for x in subprocess.run(['git', 'log', '--all', '--pretty=format:', '--name-only', '--diff-filter=A', '--', 'en-ligne/2026*.json'],
                    capture_output=True, text=True).stdout.split() if re.fullmatch(r'en-ligne/20\d{6}\.json', x)))
        for fn in names:
            first = subprocess.run(['git', 'log', '--diff-filter=A', '--format=%H', '--', fn], capture_output=True, text=True).stdout.split()
            if first:
                try:
                    files.append(json.loads(subprocess.run(['git', 'show', f'{first[-1]}:{fn}'], capture_output=True, text=True, encoding='utf-8').stdout))
                except Exception:
                    pass
    for fn in sorted(glob.glob(os.path.join(OUT, '20[0-9][0-9][0-9][0-9][0-9][0-9].json')))[-3:]:
        try:
            files.append(json.load(open(fn, encoding='utf-8')))
        except Exception:
            pass
    add = 0
    for j in files:
        for x in from_analyses(j):
            k = f"{x['div']}|{x['h']}|{x['a']}|{x['ts'] // 86400000}"
            if k not in mem['p']:      # la PREMIÈRE prédiction publiée compte (jamais une version d'après-match)
                mem['p'][k] = x; add += 1
    json.dump(mem, open(MEM, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    return mem, add


def season_code(now):
    y = now.year if now.month >= 7 else now.year - 1
    return f'{y % 100:02d}{(y + 1) % 100:02d}'


def fd_rows():
    code, rows = season_code(datetime.now(timezone.utc)), []
    for d in sorted(set(DIV.values())):
        try:
            txt = urllib.request.urlopen(urllib.request.Request(f'https://www.football-data.co.uk/mmz4281/{code}/{d}.csv', headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read().decode('latin-1')
        except Exception:
            continue
        for r in csv.DictReader(io.StringIO(txt)):
            if r.get('Date') and r.get('FTR'):
                try:
                    rows.append((d, datetime.strptime(r['Date'], '%d/%m/%Y').replace(tzinfo=timezone.utc).timestamp() * 1000, r))
                except ValueError:
                    pass
        time.sleep(0.5)
    return rows


def fair(r, H, D, A):
    try:
        inv = [1 / float(r[H]), 1 / float(r[D]), 1 / float(r[A])]
    except (KeyError, ValueError, ZeroDivisionError, TypeError):
        return None
    s = sum(inv)
    return [x / s for x in inv]


def pois(l, k):
    return math.exp(-l) * l ** k / math.factorial(k)


def p1x2(lh, la, rho=-0.08, mx=10):
    """même calcul que soccer.scoreMatrix (Poisson + correction Dixon-Coles)"""
    p = [0, 0, 0]; s = 0
    for i in range(mx + 1):
        for j in range(mx + 1):
            q = pois(lh, i) * pois(la, j)
            if i == 0 and j == 0: q *= 1 - lh * la * rho
            elif i == 0 and j == 1: q *= 1 + lh * rho
            elif i == 1 and j == 0: q *= 1 + la * rho
            elif i == 1 and j == 1: q *= 1 - rho
            s += q; p[0 if i > j else 1 if i == j else 2] += q
    return [x / s for x in p]


def mix(pu, w):
    lh = math.exp((1 - w) * math.log(pu['lh']) + w * math.log(pu['mlh']))
    la = math.exp((1 - w) * math.log(pu['la']) + w * math.log(pu['mla']))
    return p1x2(lh, la)


def ll(L, f):
    return sum(-math.log(max(f(m)[m['y']], 1e-6)) for m in L) / len(L)


def boot(v, n=5000):
    random.seed(42)
    b = sorted(sum(random.choice(v) for _ in v) / len(v) for _ in range(n))
    return b[int(n * 0.025)], b[int(n * 0.975)]


def main():
    mem, add = remember()
    print(f'mémoire des prédictions foot : {len(mem["p"])} (+{add})')
    prev = json.load(open(RES, encoding='utf-8')) if os.path.exists(RES) else {}
    if '--forcer' not in sys.argv and time.time() - prev.get('made', 0) < 13.5 * 86400:
        print('mesure : pas encore 14 jours depuis la dernière, rien à faire'); return
    rows = fd_rows()
    M = []
    for x in sorted(mem['p'].values(), key=lambda x: x['ts']):
        best, bs = None, 0
        for d, ts, r in rows:
            if d != x['div'] or abs(ts - x['ts']) > 1.6 * 86400000:
                continue
            s = same(x['h'], r['HomeTeam']) + same(x['a'], r['AwayTeam'])
            if s > bs:
                best, bs = r, s
        if best is None or bs < 1.5:
            continue
        op, cl = fair(best, 'AvgH', 'AvgD', 'AvgA'), fair(best, 'BFECH', 'BFECD', 'BFECA') or fair(best, 'AvgCH', 'AvgCD', 'AvgCA')
        if not op or not cl:
            continue
        try:
            oo = [float(best['AvgH']), float(best['AvgD']), float(best['AvgA'])]
        except (ValueError, TypeError):
            continue
        M.append({'day': datetime.fromtimestamp(x['ts'] / 1000, timezone.utc).strftime('%Y-%m-%d'), 'p': x['p'], 'pure': x.get('pure'),
                  'op': op, 'cl': cl, 'oo': oo, 'y': {'H': 0, 'D': 1, 'A': 2}[best['FTR']]})
    out = {'made': int(time.time()), 'n': len(M), 'debut_methode': DEBUT_METHODE, 'periodes': [], 'source': 'football-data.co.uk, clôture Betfair Exchange'}
    cur = [m for m in M if m['day'] >= DEBUT_METHODE]
    days = sorted(set(m['day'] for m in cur))
    span = (datetime.fromisoformat(days[-1]) - datetime.fromisoformat(days[0])).days + 1 if days else 0
    for lab, L in (('Depuis le changement de méthode', cur), ('Depuis le début', M)):
        if len(L) < 50:
            continue
        out['periodes'].append({'lab': lab, 'n': len(L), 'du': L[0]['day'], 'au': L[-1]['day'],
                                'app': round(ll(L, lambda m: m['p']), 4), 'ouverture': round(ll(L, lambda m: m['op']), 4), 'cloture': round(ll(L, lambda m: m['cl']), 4)})
    # CLV : cote moyenne d'ouverture × chance à la clôture − 1, pour les paris de valeur de l'app et pour « toujours le favori »
    def clv(L, pick):
        v = [m['oo'][i] * m['cl'][i] - 1 for m in L for i in [pick(m)] if i is not None]
        if len(v) < 30:
            return None
        lo, hi = boot(v)
        return {'n': len(v), 'clv': round(sum(v) / len(v), 4), 'ic': [round(lo, 4), round(hi, 4)]}
    out['valeur'] = clv(cur, lambda m: max((i for i in range(3) if m['p'][i] - m['op'][i] >= 0.02), key=lambda i: m['p'][i] - m['op'][i], default=None))
    out['favori'] = clv(cur, lambda m: max(range(3), key=lambda i: m['op'][i]))
    out['assez'] = span >= 21 and len(cur) >= 150
    a, o = (out['periodes'][0]['app'], out['periodes'][0]['ouverture']) if out['periodes'] else (None, None)
    out['verdict'] = ('pas encore assez de matchs (au moins 3 semaines et 150 matchs)' if not out['assez'] else
                      "l'app fait mieux que les bookmakers" if a < o - 0.003 else "l'app fait jeu égal avec les bookmakers" if a <= o + 0.003 else
                      "l'app fait moins bien que les bookmakers")
    # poids des bookmakers : appris puis vérifié sur des jours non vus
    P = [m for m in M if m.get('pure') and all(m['pure'].get(k, 0) > 0 for k in ('lh', 'la', 'mlh', 'mla'))]
    poids = json.load(open(POIDS, encoding='utf-8')) if os.path.exists(POIDS) else {'mkw': MKW0, 'adopte': False}
    cur_w = poids.get('mkw', MKW0)
    pd = {'n': len(P), 'actuel': cur_w}
    if len(P) >= 450:
        k = len(P) * 2 // 3
        tr, va = P[:k], P[k:]
        grid = [round(0.5 + 0.05 * i, 2) for i in range(10)]
        w_best = min(grid, key=lambda w: ll(tr, lambda m: mix(m['pure'], w)))
        l_new, l_cur = ll(va, lambda m: mix(m['pure'], w_best)), ll(va, lambda m: mix(m['pure'], cur_w))
        pd.update({'propose': w_best, 'verif_n': len(va), 'verif_nouveau': round(l_new, 4), 'verif_actuel': round(l_cur, 4)})
        if len(va) >= 300 and w_best != cur_w and l_new < l_cur - 0.002:
            poids = {'mkw': w_best, 'adopte': True, 'depuis': out['made'], 'gain': round(l_cur - l_new, 4)}
            pd['decision'] = f'adopté : {w_best} (mieux sur {len(va)} matchs non vus)'
        else:
            pd['decision'] = 'gardé : pas de gain prouvé sur les matchs non vus'
    else:
        pd['decision'] = f'pas encore assez de matchs avec la part « modèle seul » ({len(P)} sur 450)'
    poids['made'] = out['made']
    out['poids'] = pd
    json.dump(poids, open(POIDS, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(out, open(RES, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False)[:900])


if __name__ == '__main__':
    main()
