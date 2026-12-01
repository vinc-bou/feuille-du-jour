"""Test : le modèle foot de l'app contre la cote de clôture du marché (football-data.co.uk, saison 2026-27).
Prédictions = celles RÉELLEMENT publiées par l'app chaque matin (1re version de en-ligne/AAAAMMJJ.json dans git, avant les matchs).
Juge : clôture Betfair Exchange (BFEC*, marge retirée) ; ouverture = moyenne des bookmakers avant match (Avg*, marge retirée).
Mesures : log-loss / Brier (app, ouverture, clôture) ; CLV des « paris de valeur » de l'app = cote d'ouverture moyenne × proba
de clôture − 1 ; témoins : toujours le favori, les 10 % de choix les plus sûrs ; bootstrap 95 %."""
import csv, glob, json, math, os, random, re, subprocess, sys, unicodedata
from datetime import datetime, timezone

REPO, FD = sys.argv[1], sys.argv[2]
DIV = {'fra.1': 'F1', 'fra.2': 'F2', 'eng.1': 'E0', 'eng.2': 'E1', 'esp.1': 'SP1', 'esp.2': 'SP2', 'ita.1': 'I1', 'ita.2': 'I2',
       'ger.1': 'D1', 'ger.2': 'D2', 'por.1': 'P1', 'ned.1': 'N1', 'bel.1': 'B1', 'tur.1': 'T1', 'sco.1': 'SC0', 'gre.1': 'G1'}
STOP = {'fc', 'cf', 'sc', 'ac', 'afc', 'as', 'sv', 'fk', 'sk', 'club', 'de', 'la', 'cd', 'ud', 'rc', 'vfl', 'vfb', 'tsg', 'bsc', 'sd', 'us', 'ss', 'calcio', 'the', 'and', 'city', 'united', 'utd', 'real', 'athletic', 'sporting', 'cp', 'ca', 'bv', '1', 'fsv'}


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    return [w for w in re.sub(r'[^a-z0-9 ]+', ' ', s).split() if w not in STOP]


def same(a, b):
    A, B = norm(a), norm(b)
    if not A or not B:
        return 0
    c = sum(1 for w in A if any(w == x or (len(w) >= 4 and len(x) >= 4 and (w.startswith(x[:4]) or x.startswith(w[:4]))) for x in B))
    return c / min(len(A), len(B))


def git(*a):
    return subprocess.run(['git', '-C', REPO, *a], capture_output=True, text=True, encoding='utf-8').stdout


# 1) prédictions publiées par l'app (1re version de chaque fichier du jour)
preds = []
names = sorted(set(x for x in git('log', '--all', '--pretty=format:', '--name-only', '--diff-filter=A', '--', 'en-ligne/2026*.json').split() if re.fullmatch(r'en-ligne/2026\d{4}\.json', x)))
for fn in names:
    first = git('log', '--diff-filter=A', '--format=%H', '--', fn).split()[-1]
    try:
        j = json.loads(git('show', f'{first}:{fn}'))
    except Exception:
        continue
    for a in j.get('analyses', []):
        lg = (a.get('match') or {}).get('lg') or a.get('compId')
        if a.get('sport') != 'soccer' or lg not in DIV or a.get('p1') is None:
            continue
        m = a['match']
        preds.append({'div': DIV[lg], 'ts': m['ts'], 'h': m['h'].get('name'), 'a': m['a'].get('name'), 'p': (a['p1'], a['pX'], a['p2'])})
# une seule prédiction par match : la première publiée
seen, P = set(), []
for x in sorted(preds, key=lambda x: x['ts']):
    k = (x['div'], x['h'], x['a'], x['ts'] // 86400000)
    if k not in seen:
        seen.add(k); P.append(x)
print('prédictions foot publiées (16 championnats football-data) :', len(P), 'jours :', len(names))

# 2) matchs football-data
rows = []
for f in glob.glob(os.path.join(FD, '*.csv')):
    d = os.path.basename(f)[:-4]
    for r in csv.DictReader(open(f, encoding='latin-1')):
        if not r.get('Date') or not r.get('FTR'):
            continue
        try:
            dt = datetime.strptime(r['Date'], '%d/%m/%Y').replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        rows.append((d, dt.timestamp() * 1000, r))


def fair(r, H, D, A):
    try:
        inv = [1 / float(r[H]), 1 / float(r[D]), 1 / float(r[A])]
    except (KeyError, ValueError, ZeroDivisionError):
        return None
    s = sum(inv)
    return [x / s for x in inv]


# 3) rapprochement par championnat, date (± 1 jour) et noms
M = []
for x in P:
    best, bs = None, 0
    for d, ts, r in rows:
        if d != x['div'] or abs(ts - x['ts']) > 1.6 * 86400000:
            continue
        s = same(x['h'], r['HomeTeam']) + same(x['a'], r['AwayTeam'])
        if s > bs:
            best, bs = r, s
    if best is None or bs < 1.5:
        continue
    op, cl, avc = fair(best, 'AvgH', 'AvgD', 'AvgA'), fair(best, 'BFECH', 'BFECD', 'BFECA'), fair(best, 'AvgCH', 'AvgCD', 'AvgCA')
    if not op or not (cl or avc):
        continue
    try:
        oo = [float(best['AvgH']), float(best['AvgD']), float(best['AvgA'])]
    except ValueError:
        continue
    y = {'H': 0, 'D': 1, 'A': 2}[best['FTR']]
    M.append({'ts': x['ts'], 'div': x['div'], 'p': x['p'], 'op': op, 'cl': cl or avc, 'oo': oo, 'y': y})
print('matchs reliés aux fichiers football-data :', len(M))


def ll(key):
    return sum(-math.log(max(m[key][m['y']], 1e-6)) for m in M) / len(M)


def brier(key):
    return sum(sum((m[key][i] - (1 if i == m['y'] else 0)) ** 2 for i in range(3)) for m in M) / len(M)


print(f"\nQualité des chances 1N2 (plus bas = mieux), n={len(M)}")
for k, lab in (('p', "app (publiée le matin)"), ('op', 'bookmakers à l\'ouverture'), ('cl', 'clôture Betfair (le juge)')):
    print(f"  {lab:28} log-loss {ll(k):.4f}  Brier {brier(k):.4f}")


def boot(v, n=10000):
    random.seed(42)
    b = sorted(sum(random.choice(v) for _ in v) / len(v) for _ in range(n))
    return b[int(n * 0.025)], b[int(n * 0.975)]


def strat(name, pick):
    clv, roi = [], []
    for m in M:
        i = pick(m)
        if i is None:
            continue
        clv.append(m['oo'][i] * m['cl'][i] - 1)
        roi.append(m['oo'][i] - 1 if m['y'] == i else -1)
    if len(clv) < 20:
        print(f"  {name:42} trop peu de paris ({len(clv)})"); return
    lo, hi = boot(clv)
    print(f"  {name:42} n={len(clv):4}  CLV moyen {sum(clv)/len(clv)*100:+.2f} % [IC95 {lo*100:+.2f} ; {hi*100:+.2f}]  ROI réel {sum(roi)/len(roi)*100:+.1f} %")


print("\nCLV = cote moyenne d'ouverture × chance à la clôture − 1 (positif = le marché a fini par donner raison au pari)")
for edge in (0.02, 0.05):
    strat(f"paris de valeur de l'app (app > ouverture +{int(edge*100)} pts)", lambda m, e=edge: max((i for i in range(3) if m['p'][i] - m['op'][i] >= e), key=lambda i: m['p'][i] - m['op'][i], default=None))
strat('témoin : toujours le favori', lambda m: max(range(3), key=lambda i: m['op'][i]))
conf = sorted(M, key=lambda m: -max(m['p']))[:max(1, len(M) // 10)]
ids = set(id(m) for m in conf)
strat('témoin : les 10 % de choix les plus sûrs de l\'app', lambda m: max(range(3), key=lambda i: m['p'][i]) if id(m) in ids else None)
byd = {}
for m in M:
    byd.setdefault(m['div'], []).append(m)
print('\nPar championnat (log-loss app / clôture, n) :', ', '.join(f"{d} {sum(-math.log(max(x['p'][x['y']],1e-6)) for x in L)/len(L):.3f}/{sum(-math.log(max(x['cl'][x['y']],1e-6)) for x in L)/len(L):.3f} ({len(L)})" for d, L in sorted(byd.items())))

print("\nSi on mélangeait davantage avec les bookmakers (part gardée de l'app actuelle -> log-loss) :")
for w in (1.0, 0.75, 0.5, 0.25, 0.0):
    l = sum(-math.log(max(w * m['p'][m['y']] + (1 - w) * m['op'][m['y']], 1e-6)) for m in M) / len(M)
    vb = [m for m in M if max(w * m['p'][i] + (1 - w) * m['op'][i] - m['op'][i] for i in range(3)) >= 0.02]
    print(f"  app {int(w*100):3} % / bookmakers {int((1-w)*100):3} % : log-loss {l:.4f} ; « paris de valeur » restants : {len(vb)}")
half = len(M) // 2
for lab, L in (('1re moitié', M[:half]), ('2e moitié', M[half:])):
    print(f"  {lab} : app {sum(-math.log(max(m['p'][m['y']],1e-6)) for m in L)/len(L):.4f} / bookmakers {sum(-math.log(max(m['op'][m['y']],1e-6)) for m in L)/len(L):.4f}")

import datetime as _d
print("Avant / après les changements de méthode (date du match) :")
for lab, lo, hi in (("6-17 nov.", "2026-11-06", "2026-11-18"), ("18-25 nov.", "2026-11-18", "2026-11-26"), ("26 nov.-1 déc.", "2026-11-26", "2026-12-02")):
    L = [m for m in M if lo <= _d.datetime.utcfromtimestamp(m['ts']/1000).strftime('%Y-%m-%d') < hi]
    if L: print(f"  {lab:16} n={len(L):3}  app {sum(-math.log(max(m['p'][m['y']],1e-6)) for m in L)/len(L):.4f}  bookmakers {sum(-math.log(max(m['op'][m['y']],1e-6)) for m in L)/len(L):.4f}  clôture {sum(-math.log(max(m['cl'][m['y']],1e-6)) for m in L)/len(L):.4f}")
