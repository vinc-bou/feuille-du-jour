"""Fléchettes : base de résultats qui grossit chaque nuit (Flashscore, sport 14 : matchs de ± 7 jours + historique de chaque joueur
via le face-à-face) -> en-ligne/darts-results.json, puis notes Elo avec écart de legs (ou de sets) -> en-ligne/darts-elo.json,
lu par js/darts.js. Simples seulement (les doubles « A./B. » sont écartés).

Elo : chance de gagner le match = 1 / (1 + 10^((Rb - Ra) / 400)) ; mise à jour K × (part des legs gagnés - chance attendue),
plus forte pour les joueurs peu vus. Mesure : ordre chronologique, chaque match prédit AVANT la mise à jour ; réglage sur les
60 % les plus anciens, test sur les 25 % les plus récents (jamais utilisés pour régler).

Usage : python darts_elo.py [--appels N]   (N = nombre maximum de face-à-face lus, 250 par défaut)"""
import json, math, os, sys, time, urllib.request

OUT = os.environ.get('FEUILLE_RESULTATS', 'resultats')
DB = os.path.join(OUT, 'darts-results.json')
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


def single(n):
    return n and '/' not in n


def collect(db, calls):
    """matchs terminés des 7 derniers jours + historique des joueurs des matchs à venir (et des derniers joués)"""
    todo, add = [], 0
    for off in range(-7, 8):
        lg = ''
        for f in parse(feed(f'f_14_{off}_1_en_1')):
            if f.get('ZA'):
                lg = f['ZA']
            if not f.get('AA') or not single(f.get('AE')) or not single(f.get('AF')):
                continue
            if f.get('AB') == '3' and num(f.get('AG')) is not None and num(f.get('AH')) is not None and f['AA'] not in db:
                db[f['AA']] = [int(f['AD']), f['AE'], f['AF'], num(f['AG']), num(f['AH']), lg]
                add += 1
            if off >= -1:
                todo.append(f['AA'])
    for mid in todo[:calls]:
        for x in parse(feed('df_hh_14_' + mid)):
            k = x.get('KP')
            if not k or k in db or num(x.get('KU')) is None or num(x.get('KT')) is None:
                continue
            a, b = (x.get('KJ') or '').lstrip('*'), (x.get('KK') or '').lstrip('*')
            if not single(a) or not single(b) or not x.get('KC'):
                continue
            db[k] = [int(x['KC']), a, b, num(x['KU']), num(x['KT']), x.get('KF') or '']
            add += 1
        time.sleep(0.3)
    return add


def run(M, K, PRIOR=15):
    R, N, pred = {}, {}, []
    for ts, a, b, sa, sb, lg in M:
        ra, rb = R.get(a, 1500.0), R.get(b, 1500.0)
        p = 1 / (1 + 10 ** ((rb - ra) / 400))
        pred.append((ts, p, 1 if sa > sb else 0, N.get(a, 0), N.get(b, 0)))
        share = sa / (sa + sb)
        # part des legs/sets gagnés, ramenée sur l'échelle d'une chance de victoire (un 6-0 vaut plus qu'un 6-5)
        y = 0.5 + (share - 0.5) * 1.6 if sa != sb else 0.5
        y = min(1, max(0, (y + (1 if sa > sb else 0)) / 2))
        ka = K * max(0.5, min(3, PRIOR / (PRIOR + N.get(a, 0)) * 3))
        kb = K * max(0.5, min(3, PRIOR / (PRIOR + N.get(b, 0)) * 3))
        R[a], R[b] = ra + ka * (y - p), rb - kb * (y - p)
        N[a], N[b] = N.get(a, 0) + 1, N.get(b, 0) + 1
    return R, N, pred


def ll(pred, lo, hi, minn=0):
    L = [x for x in pred[lo:hi] if min(x[3], x[4]) >= minn]
    if not L:
        return None, 0
    s = -sum(y * math.log(min(max(p, 1e-4), 1 - 1e-4)) + (1 - y) * math.log(1 - min(max(p, 1e-4), 1 - 1e-4)) for _, p, y, *_ in L)
    return s / len(L), len(L)


def main():
    calls = 250
    if '--appels' in sys.argv:
        calls = int(sys.argv[sys.argv.index('--appels') + 1])
    db = {}
    if os.path.exists(DB):
        db = json.load(open(DB, encoding='utf-8')).get('m', {})
    add = collect(db, calls)
    M = sorted((v for v in db.values() if v[3] is not None and v[4] is not None and v[3] + v[4] > 0), key=lambda v: v[0])
    n = len(M)
    best = None
    for K in (16, 24, 32, 40, 56):
        _, _, pred = run(M, K)
        s, cnt = ll(pred, int(n * 0.4), int(n * 0.75), minn=3)
        if s is not None and (best is None or s < best[0]):
            best = (s, K)
    K = best[1] if best else 32
    R, N, pred = run(M, K)
    test, nt = ll(pred, int(n * 0.75), n, minn=3)
    os.makedirs(OUT, exist_ok=True)
    json.dump({'made': int(time.time()), 'm': db}, open(DB, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    out = {'made': int(time.time()), 'K': K, 'test': {'n': nt, 'logloss': round(test, 4) if test else None, 'hasard': 0.6931},
           'players': {p: [round(r, 1), N[p]] for p, r in R.items() if N.get(p, 0) >= 3}}
    json.dump(out, open(os.path.join(OUT, 'darts-elo.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'fléchettes : {n} matchs ({add} nouveaux), {len(out["players"])} joueurs, K={K}, test log-loss {out["test"]["logloss"]} (n={nt}, hasard 0,6931)')


if __name__ == '__main__':
    main()
