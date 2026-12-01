"""Petits championnats (hockey, handball, volley, basket) : notes Elo de chaque équipe, pour donner l'avis PROPRE de l'app à côté de
celui des bookmakers (là où Winamax est le moins précis). Résultats Flashscore : matchs de ± 7 jours + historique des équipes des
matchs à venir (face-à-face), base qui grossit chaque nuit -> en-ligne/<sport>-results.json, notes -> en-ligne/<sport>-elo.json.

Elo : chance que l'équipe à domicile gagne = 1 / (1 + 10^(-(Rd + avantage terrain - Re) / 400)) ; mise à jour K × écart
(multiplicateur ln(1 + écart / échelle)). Réglage K et avantage du terrain sur les 40-75 % des matchs (ordre chronologique),
mesure sur les 25 % les plus récents, jamais utilisés au réglage. Match nul (prolongation non jouée) : compté 0,5.

Usage : python teams_elo.py [hockey|handball|volley|basket ...] [--appels N]"""
import json, math, os, sys, time, urllib.request

SPORTS = {'hockey': (4, 1.5), 'handball': (7, 4.0), 'volley': (12, 1.0), 'basket': (3, 8.0)}  # n° Flashscore, échelle d'écart
OUT = os.environ.get('FEUILLE_RESULTATS', 'resultats')
H = {'User-Agent': 'Mozilla/5.0', 'x-fsign': 'SW9D1eZo'}


def feed(f):
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request('https://www.flashscore.com/x/feed/' + f, headers=H), timeout=30).read().decode('utf-8', 'replace')
        except Exception:
            time.sleep(2 + 2 * i)
    return ''


def parse(t):
    out = []
    for b in t.split('¬~'):
        f = {}
        for kv in b.split('¬'):
            i = kv.find('÷')
            if i > 0:
                f[kv[:i]] = kv[i + 1:]
        out.append(f)
    return out


def num(x):
    try:
        return int(x)
    except (TypeError, ValueError):
        return None


def collect(sp, db, calls):
    todo, add = [], 0
    for off in range(-7, 8):
        lg = ''
        for f in parse(feed(f'f_{sp}_{off}_1_en_1')):
            if f.get('ZA'):
                lg = f['ZA']
            if not f.get('AA') or not f.get('AE') or not f.get('AF'):
                continue
            if f.get('AB') == '3' and num(f.get('AG')) is not None and num(f.get('AH')) is not None and f['AA'] not in db:
                db[f['AA']] = [int(f['AD']), f['AE'], f['AF'], num(f['AG']), num(f['AH']), lg]
                add += 1
            if 0 <= off <= 2 and f.get('AB') == '1':
                todo.append(f['AA'])
    for mid in todo[:calls]:
        for x in parse(feed(f'df_hh_{sp}_{mid}')):
            k = x.get('KP')
            if not k or k in db or num(x.get('KU')) is None or num(x.get('KT')) is None or not x.get('KC'):
                continue
            db[k] = [int(x['KC']), (x.get('KJ') or '').lstrip('*'), (x.get('KK') or '').lstrip('*'), num(x['KU']), num(x['KT']), x.get('KF') or '']
            add += 1
        time.sleep(0.25)
    return add


def run(M, K, HFA, scale):
    R, N, pred = {}, {}, []
    for ts, h, a, sh, sa, lg in M:
        rh, ra = R.get(h, 1500.0), R.get(a, 1500.0)
        p = 1 / (1 + 10 ** (-(rh + HFA - ra) / 400))
        y = 1.0 if sh > sa else 0.0 if sh < sa else 0.5
        pred.append((ts, p, y, N.get(h, 0), N.get(a, 0)))
        mult = 1 + math.log(1 + abs(sh - sa) / scale)
        R[h], R[a] = rh + K * mult * (y - p), ra - K * mult * (y - p)
        N[h], N[a] = N.get(h, 0) + 1, N.get(a, 0) + 1
    return R, N, pred


def ll(pred, lo, hi, minn=5):
    L = [x for x in pred[lo:hi] if x[2] != 0.5 and min(x[3], x[4]) >= minn]
    if not L:
        return None, 0
    return -sum(y * math.log(min(max(p, 1e-4), 1 - 1e-4)) + (1 - y) * math.log(1 - min(max(p, 1e-4), 1 - 1e-4)) for _, p, y, *_ in L) / len(L), len(L)


def do(name, calls):
    sp, scale = SPORTS[name]
    fn = os.path.join(OUT, f'{name}-results.json')
    db = json.load(open(fn, encoding='utf-8')).get('m', {}) if os.path.exists(fn) else {}
    add = collect(sp, db, calls)
    M = sorted((v for v in db.values() if v[1] and v[2]), key=lambda v: v[0])
    n = len(M)
    best = None
    for K in (12, 20, 30, 45):
        for HFA in (0, 30, 60, 90):
            s, _ = ll(run(M, K, HFA, scale)[2], int(n * 0.4), int(n * 0.75))
            if s is not None and (best is None or s < best[0]):
                best = (s, K, HFA)
    _, K, HFA = best
    R, N, pred = run(M, K, HFA, scale)
    test, nt = ll(pred, int(n * 0.75), n)
    base, _ = ll([(t, 1 / (1 + 10 ** (-HFA / 400)), y, a, b) for t, p, y, a, b in pred], int(n * 0.75), n)  # « domicile seulement »
    os.makedirs(OUT, exist_ok=True)
    json.dump({'made': int(time.time()), 'm': db}, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    out = {'made': int(time.time()), 'K': K, 'hfa': HFA, 'test': {'n': nt, 'logloss': round(test, 4), 'domicile': round(base, 4), 'hasard': 0.6931},
           'teams': {t: [round(r, 1), N[t]] for t, r in R.items() if N.get(t, 0) >= 5}}
    json.dump(out, open(os.path.join(OUT, f'{name}-elo.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{name} : {n} matchs (+{add}), {len(out["teams"])} équipes, K={K}, terrain={HFA} ; test log-loss {test:.4f} '
          f'(n={nt}) contre {base:.4f} « l\'équipe à domicile » et 0,6931 hasard')


def main():
    calls = int(sys.argv[sys.argv.index('--appels') + 1]) if '--appels' in sys.argv else 120
    names = [a for a in sys.argv[1:] if a in SPORTS] or list(SPORTS)
    for nm in names:
        do(nm, calls)


if __name__ == '__main__':
    main()
