"""Calibrage mesuré des marchés (cerveau É10) : en-ligne/calib.json.

« Les deux équipes marquent » : pour chaque match de foot des 14 dernières analyses (en-ligne/AAAAMMJJ.json) suivi par ESPN
et terminé, chance donnée par l'app (le pari « Les deux équipes marquent » s'il est dans le fichier, sinon la grille de
Poisson des buts attendus) contre le résultat réel. Les matchs sont rangés en 4 tranches de chance égales en nombre ;
pour chaque tranche : chance moyenne prévue, fréquence réelle, nombre de matchs.
L'app (js/calib.js) corrige ensuite ses chances selon ces points, d'autant plus fort qu'il y a de matchs mesurés.
Lancé par .github/workflows/analyse.yml après l'analyse de nuit (et à la main : python calib.py).
"""
import glob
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
        for b in (d.get('top') or []) + (d.get('others') or []):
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


def main():
    rows = btts_rows()
    res = {'at': int(time.time() * 1000), 'btts': {'n': len(rows), 'pts': buckets(rows) if len(rows) >= 40 else [],
                                                   'prevu': round(sum(r[0] for r in rows) / len(rows), 4) if rows else None,
                                                   'reel': round(sum(r[1] for r in rows) / len(rows), 4) if rows else None}}
    json.dump(res, open(os.path.join(RES, 'calib.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f"calib.json : les deux marquent, {len(rows)} matchs, points {res['btts']['pts']}")


if __name__ == '__main__':
    main()
