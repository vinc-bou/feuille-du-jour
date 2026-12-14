"""Calibrage mesuré des marchés (cerveau É10) : en-ligne/calib.json.

« Les deux équipes marquent » : pour chaque match de foot des 14 dernières analyses (en-ligne/AAAAMMJJ.json) suivi par ESPN
et terminé, chance donnée par l'app (le pari « Les deux équipes marquent » s'il est dans le fichier, sinon la grille de
Poisson des buts attendus) contre le résultat réel. Les matchs sont rangés en 4 tranches de chance égales en nombre ;
pour chaque tranche : chance moyenne prévue, fréquence réelle, nombre de matchs.
L'app (js/calib.js) corrige ensuite ses chances selon ces points, d'autant plus fort qu'il y a de matchs mesurés.
Lancé par .github/workflows/analyse.yml après l'analyse de nuit (et à la main : python calib.py).
"""
import glob
import tempfile
import json
import math
import os
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, 'en-ligne')
_cache = {}


def scoreboard(lg, day):
    k = (lg, day)
    if k not in _cache:
        try:
            u = f'https://site.api.espn.com/apis/site/v2/sports/soccer/{lg}/scoreboard?dates={day}'
            req = urllib.request.Request(u, headers={'User-Agent': 'analyste-calibrage'})
            _cache[k] = json.load(urllib.request.urlopen(req, timeout=20))
        except Exception:
            _cache[k] = {}
    return _cache[k]


def btts_rows():
    rows = []
    for f in sorted(glob.glob(os.path.join(RES, '2*.json')))[-14:]:
        day = os.path.basename(f)[:8]
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception:
            continue
        given = {}
        for _, b in unique_bets(d):
            if isinstance(b, dict) and (b.get('settle') or {}).get('k') == 'btts' and (b.get('settle') or {}).get('sel') is True:
                given[b.get('ai')] = b.get('p')
        for i, a in enumerate(d.get('analyses') or []):
            if not a or a.get('sport') != 'soccer' or not a.get('lh') or not a.get('la'):
                continue
            m = a.get('match') or {}
            lg, mid = str(m.get('lg') or ''), str(m.get('id') or '')
            if '.' not in lg or not mid.isdigit():
                continue
            ev = [e for e in scoreboard(lg, day).get('events', []) if e.get('id') == mid]
            if not ev or ev[0]['status']['type']['state'] != 'post':
                continue
            try:
                g = [int(c['score']) for c in ev[0]['competitions'][0]['competitors']]
            except Exception:
                continue
            p = given.get(i) or (1 - math.exp(-a['lh'])) * (1 - math.exp(-a['la']))
            rows.append((p, 1 if g[0] > 0 and g[1] > 0 else 0))
    return rows


def buckets(rows, k=4):
    rows = sorted(rows)
    n = len(rows)
    out = []
    for b in range(k):
        part = rows[b * n // k:(b + 1) * n // k]
        if part:
            out.append([round(sum(r[0] for r in part) / len(part), 4), round(sum(r[1] for r in part) / len(part), 4), len(part)])
    return out


# ---------------------------------------------------------------------------------------------------------------------
# Apprentissage de l'app : chaque pari des 14 dernières analyses (tous sports, types réglables d'après le score) est réglé
# contre le score final (API : en-ligne/scores-api.json + archives ; ESPN : tableau des scores). Pour chaque groupe
# « sport | type de pari », l'app apprend une correction de ses chances : p' = logistique(a + b·logit(p)).
# Garde-fou : apprise sur les jours les plus anciens (70 %), jugée sur les plus récents (30 %) qu'elle n'a jamais vus.
# Retenue seulement si elle y fait mieux (log-loss) et si le groupe a assez de paris ; réapprise alors sur tous les jours.
# Historique jour après jour dans calib.json (« hist ») pour la page « Ce que l'app a appris ».
ESPN_PATH = {'nba': 'basketball/nba', 'wnba': 'basketball/wnba', 'nhl': 'hockey/nhl', 'nfl': 'football/nfl', 'mlb': 'baseball/mlb'}
MIN_N = 300


def api_scores():
    out = {}
    for f in glob.glob(os.path.join(RES, 'archives', 'scores-*.json')) + [os.path.join(RES, 'scores-api.json')]:
        try:
            out.update(json.load(open(f, encoding='utf-8')))
        except Exception:
            pass
    return out


def espn_final(lg, mid, ts):
    path = ESPN_PATH.get(lg) or (f'soccer/{lg}' if '.' in lg else None)
    if not path:
        return None
    for d in sorted({time.strftime('%Y%m%d', time.gmtime(ts / 1000 + k * 3600)) for k in (-6, 0)}):
        k = (path, d)
        if k not in _cache:
            try:
                u = f'https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard?dates={d}&limit=300'
                _cache[k] = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'analyste-calibrage'}), timeout=20))
            except Exception:
                _cache[k] = {}
        for e in _cache[k].get('events', []):
            if e.get('id') != mid:
                continue
            if e['status']['type']['state'] != 'post':
                return None
            c = e['competitions'][0]['competitors']
            hm = next((x for x in c if x.get('homeAway') == 'home'), c[0])
            aw = next((x for x in c if x.get('homeAway') == 'away'), c[1])
            try:
                h, a = int(hm['score']), int(aw['score'])
                lh = [int(float(x.get('value', 0))) for x in hm.get('linescores') or []]
                la = [int(float(x.get('value', 0))) for x in aw.get('linescores') or []]
            except Exception:
                return None
            reg = path.startswith('hockey') and len(lh) > 3
            return {'h': h, 'a': a, 'extra': path.startswith('soccer') and len(lh) > 2, 'rh': sum(lh[:3]) if reg else h, 'ra': sum(la[:3]) if reg else a,
                    'h1': lh[0] if lh and path.startswith('soccer') else None, 'a1': la[0] if la and path.startswith('soccer') else None}
    return None


def outcome(b, e):
    """True / False / None (non réglable ici : buteur, corners, mi-temps sans score…)."""
    s = b.get('settle') or {}
    k, h, a, rh, ra = s.get('k'), e['h'], e['a'], e.get('rh', e['h']), e.get('ra', e['a'])
    over = lambda v: v > s['line'] if s.get('side') == 'o' else v < s['line']
    me = lambda x, y: (x, y) if s.get('who') == 'h' else (y, x)
    try:
        if k == '1x2':
            return ('1' if rh > ra else 'X' if rh == ra else '2') == s['sel']
        if k == 'dc':
            return ('1' if rh > ra else 'X' if rh == ra else '2') in s['sel']
        if k == 'win':
            x, y = me(h, a)
            return x > y
        if k == 'tot':
            return over(h + a)
        if k == 'team':
            return over(me(h, a)[0])
        if k == 'hcp':
            x, y = me(h, a)
            v = x - y + s['line']
            return None if v == 0 else v > 0
        if k == 'btts':
            return (h > 0 and a > 0) == bool(s.get('sel'))
        if k == 'htot' and s.get('half') in (1, 2):
            if e.get('extra') or rh is None or ra is None:
                return None
            h1, a1 = e.get('h1'), e.get('a1')
            if h1 is None or a1 is None or not (0 <= h1 <= rh and 0 <= a1 <= ra):
                return None
            return over(h1 + a1 if s['half'] == 1 else rh + ra - h1 - a1)
        if k == 'ht1x2' and e.get('h1') is not None:
            return ('1' if e['h1'] > e['a1'] else 'X' if e['h1'] == e['a1'] else '2') == s['sel']
    except Exception:
        return None
    return None


def unique_bets(data):
    """Le Top est aussi présent dans others. Une seule observation par pari."""
    seen = set()
    for b in (data.get('top') or []) + (data.get('others') or []):
        if not isinstance(b, dict) or not b.get('settle'):
            continue
        mid = (b.get('ref') or {}).get('id')
        if mid is None or not b.get('sport'):
            continue
        # Identifiant canonique indépendant de l'ordre des clés JSON.
        key = json.dumps([b['sport'], str(mid), b['settle']], sort_keys=True, separators=(',', ':'))
        if key not in seen:
            seen.add(key)
            yield key, b


def group_for(b):
    s = b['settle']
    k = s['k']
    if b['sport'] == 'soccer' and k == 'htot':
        k += str(s['half'])
    return f"{b['sport']}|{k}"


def learn_rows():
    sc, rows = api_scores(), []
    for f in sorted(glob.glob(os.path.join(RES, '2*.json')))[-14:]:
        day = os.path.basename(f)[:8]
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception:
            continue
        rows += day_rows(day, d, sc)
    return rows


def day_rows(day, d, sc):
    """Paris réglés d'une analyse (en-ligne/AAAAMMJJ.json) : (jour, groupe, p, résultat, clé). Sert aussi au rattrapage."""
    rows = []
    for key, b in unique_bets(d):
        p, r = b.get('pRaw') or b.get('p'), b.get('ref') or {}
        if not isinstance(p, (int, float)) or not 0.02 < p < 0.98 or not b.get('settle'):
            continue
        e = None
        if r.get('src') == 'api':
            x = sc.get(f"{r.get('apiSport')}|{r.get('apiId')}")
            if x and x.get('st') in ('FT', 'AOT', 'AP', 'AET', 'PEN') and x.get('h') is not None:
                e = {'h': x['h'], 'a': x['a'], 'extra': x['st'] != 'FT' and x.get('rh') is None, 'rh': x.get('rh', x['h']), 'ra': x.get('ra', x['a']), 'h1': x.get('h1'), 'a1': x.get('a1')}
        elif str(r.get('id') or '').isdigit() and r.get('ts'):
            e = espn_final(str(r.get('lg') or ''), str(r['id']), r['ts'])
        if not e:
            continue
        o = outcome(b, e)
        if o is not None:
            rows.append((day, group_for(b), float(p), int(o), key))
    return rows


def _lg(p):
    p = min(0.98, max(0.02, p))
    return math.log(p / (1 - p))


def _sig(x):
    return 1 / (1 + math.exp(-x))


def logloss(rows, a=0.0, b=1.0):
    return sum(-math.log(max(1e-9, _sig(a + b * _lg(p)) if y else 1 - _sig(a + b * _lg(p)))) for p, y in rows) / max(1, len(rows))


def fit(rows):
    """a, b (Newton), tirés vers (0, 1) = pas de correction : prudence quand il y a peu de paris."""
    a, b, lam = 0.0, 1.0, 20.0
    for _ in range(50):
        ga = gb = haa = hab = hbb = 0.0
        for p, y in rows:
            x = _lg(p)
            q = _sig(a + b * x)
            w = q * (1 - q)
            ga += q - y; gb += (q - y) * x; haa += w; hab += w * x; hbb += w * x * x
        ga += lam * a; gb += lam * (b - 1); haa += lam; hbb += lam
        det = haa * hbb - hab * hab
        if det <= 1e-12:
            break
        da, db = (hbb * ga - hab * gb) / det, (haa * gb - hab * ga) / det
        a, b = a - da, b - db
        if abs(da) + abs(db) < 1e-7:
            break
    return a, max(0.3, min(1.7, b))


# Mémoire qui s'allonge : 14 jours au départ (26/11/2026), puis +1 jour par jour écoulé, jusqu'à 365 jours.
# Les paris réglés de chaque jour sont rangés (en-ligne/calib-rows/AAAAMMJJ.json) car les analyses de plus de 14 jours sont effacées.
LEARN_START, LEARN_MAX = '20261126', 365


def window_days():
    t0 = time.mktime(time.strptime(LEARN_START, '%Y%m%d'))
    return min(LEARN_MAX, 14 + max(0, int((time.time() - t0) // 86400)))


def remembered(fresh):
    # Les anciennes archives [groupe, probabilité, résultat] sont conservées à
    # part. Sans identifiant, impossible de dédupliquer leurs lignes de façon sûre.
    directory = os.path.join(RES, 'calib-rows-v2')
    os.makedirs(directory, exist_ok=True)
    W = window_days()
    limit = time.strftime('%Y%m%d', time.gmtime(time.time() - W * 86400))
    by_day = {}
    for path in sorted(glob.glob(os.path.join(directory, '2*.json'))):
        day = os.path.basename(path)[:8]
        if day < limit:
            os.remove(path)
            continue
        with open(path, encoding='utf-8') as stream:
            by_day[day] = json.load(stream)
    changed = set()
    for day, group, p, y, key in fresh:
        if day < limit:
            continue
        records = by_day.setdefault(day, {})
        value = [group, p, y]
        if records.get(key) != value:
            records[key] = value
            changed.add(day)
    for day in sorted(changed):
        with tempfile.NamedTemporaryFile(mode='w', dir=directory, encoding='utf-8', delete=False) as out:
            json.dump(by_day[day], out, sort_keys=True, separators=(',', ':'))
        os.replace(out.name, os.path.join(directory, day + '.json'))
    # Un match décalé ne doit pas compter dans deux journées.
    distinct = {}
    for day in sorted(by_day):
        for key, (group, p, y) in by_day[day].items():
            distinct[key] = (day, group, p, y)
    return list(distinct.values()), W


def learn():
    rows, W = remembered(learn_rows())
    days = sorted({r[0] for r in rows})
    cut = days[int(len(days) * 0.7)] if len(days) >= 4 else None
    groups, out = {}, {}
    for d, g, p, y in rows:
        groups.setdefault(g, []).append((d, p, y))
    for g, L in sorted(groups.items()):
        n = len(L)
        allr = [(p, y) for _, p, y in L]
        res = {'n': n, 'prevu': round(sum(p for p, _ in allr) / n, 4), 'reel': round(sum(y for _, y in allr) / n, 4), 'ok': False}
        tr = [(p, y) for d, p, y in L if cut and d < cut]
        te = [(p, y) for d, p, y in L if cut and d >= cut]
        if g in ('soccer|1x2', 'soccer|dc', 'soccer|ht1x2'):
            res['why'] = 'probabilités normalisées ensemble, sans correction binaire indépendante'
        elif n >= MIN_N and len(tr) >= 150 and len(te) >= 50:
            a, b = fit(tr)
            l0, l1 = logloss(te), logloss(te, a, b)
            res.update({'test': len(te), 'll0': round(l0, 4), 'll1': round(l1, 4)})
            if l1 < l0 * 0.997:  # au moins 0,3 % de mieux sur les jours jamais vus
                a, b = fit(allr)
                res.update({'ok': True, 'a': round(a, 4), 'b': round(b, 4)})
            else:
                res['why'] = 'pas mieux sur les jours de contrôle'
        else:
            res['why'] = f'trop peu de paris ({n} sur {MIN_N})' if n < MIN_N else 'pas assez de jours'
        out[g] = res
    return {'schema': 2, 'n': len(rows), 'days': len(days), 'window': W, 'groups': out}


def main():
    rows = btts_rows()
    res = {'at': int(time.time() * 1000), 'btts': {'n': len(rows), 'pts': buckets(rows) if len(rows) >= 40 else [],
                                                   'prevu': round(sum(r[0] for r in rows) / len(rows), 4) if rows else None,
                                                   'reel': round(sum(r[1] for r in rows) / len(rows), 4) if rows else None}}
    try:
        old = json.load(open(os.path.join(RES, 'calib.json'), encoding='utf-8'))
    except Exception:
        old = {}
    L = learn()
    res['learn'] = L
    if not L['n'] and (old.get('learn') or {}).get('n'):
        print('Aucun résultat identifiable. Calibrage précédent conservé.')
        return
    ok = [g for g in L['groups'].values() if g.get('ok')]
    pt = {'at': res['at'], 'n': L['n'], 'corr': len(ok), 'gain': round(sum((g['ll0'] - g['ll1']) / g['ll0'] for g in ok) / len(ok), 4) if ok else 0}
    day = lambda h: time.strftime('%Y%m%d', time.gmtime(h['at'] / 1000))
    res['hist'] = ([h for h in old.get('hist', []) if day(h) != day(pt)] + [pt])[-3650:]
    # premier passage gardé pour toujours (point de comparaison) + archive complète de chaque nuit
    res['first'] = old.get('first') or {'at': res['at'], 'learn': L}
    arch = os.path.join(RES, 'calib-archive')
    os.makedirs(arch, exist_ok=True)
    json.dump({'at': res['at'], 'learn': L}, open(os.path.join(arch, day(pt) + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f"apprentissage : {L['n']} paris réglés sur {L['days']} jours (mémoire {L['window']} j), {len(ok)} corrections retenues sur {len(L['groups'])} groupes")
    json.dump(res, open(os.path.join(RES, 'calib.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f"calib.json : les deux marquent, {len(rows)} matchs, points {res['btts']['pts']}")


if __name__ == '__main__':
    main()
