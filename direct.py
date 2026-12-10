"""Fichier léger pour les alertes en direct du Worker (cerveau É9) : en-ligne/direct.json.

Le Worker Cloudflare a très peu de temps de calcul : il ne peut pas relire dernier.json (près de 2 Mo) toutes les 5 minutes.
Ce script en extrait les matchs de la sélection et des paris de l'app suivis par ESPN (foot, tennis, NBA) avec ce qu'il faut
pour calculer la situation : buts attendus, part de 1re mi-temps, favori et sa chance, nombre de sets.
Lancé par .github/workflows/analyse.yml après l'analyse de nuit (et à la main : python direct.py).
"""
import json
import os

RES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'en-ligne')


def main():
    p = os.path.join(RES, 'dernier.json')
    if not os.path.exists(p):
        print('Pas de dernier.json')
        return
    d = json.load(open(p, encoding='utf-8'))
    idx = {b.get('ai') for b in (d.get('top') or []) if isinstance(b, dict)}
    for x in d.get('app') or []:
        b = x.get('bet') if isinstance(x, dict) else None
        if b:
            idx.add(b.get('ai'))
    out = []
    for i in sorted(k for k in idx if isinstance(k, int)):
        a = (d.get('analyses') or [None] * (i + 1))[i]
        if not a or not a.get('fav'):
            continue
        m = a.get('match') or {}
        sp, lg, mid = a.get('sport'), str(m.get('lg') or ''), str(m.get('id') or '')
        if not mid.isdigit():  # matchs hors ESPN (api-sports, Euroleague) : pas de direct gratuit
            continue
        if sp == 'basket' and lg != 'nba':
            continue
        if sp not in ('soccer', 'tennis', 'basket'):
            continue
        e = {'id': mid, 'sport': sp, 'lg': lg, 'ts': m.get('ts'), 'fav': a['fav'], 'p1': a.get('p1'), 'p2': a.get('p2')}
        if sp == 'tennis':
            e['players'] = [pl.get('name') for pl in (m.get('players') or [])]
            e['bestOf'] = a.get('bestOf') or 3
        else:
            e['h'] = {'short': (m.get('h') or {}).get('short')}
            e['a'] = {'short': (m.get('a') or {}).get('short')}
        if sp == 'soccer':
            e['lh'], e['la'], e['fh'] = a.get('lh'), a.get('la'), a.get('fh') or 0.45
        out.append(e)
    json.dump({'day': (d.get('W') or {}).get('key'), 'ranAt': d.get('ranAt'), 'm': out}, open(os.path.join(RES, 'direct.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    print(f'direct.json : {len(out)} matchs suivis en direct')


if __name__ == '__main__':
    main()
