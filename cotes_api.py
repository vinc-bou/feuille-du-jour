"""Cotes Winamax via des API de cotes (PulseScore, The Odds API) — jamais en lisant winamax.fr.

Étape 1 (ce fichier, --test) : vérifie chaque fournisseur avec la clé gratuite et affiche
  bookmaker renvoyé, compétitions et matchs, types de paris, requêtes consommées.
Les clés viennent des secrets GitHub (PULSESCORE_KEY, ODDS_API_KEY) et ne sont jamais affichées.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

UA = {'User-Agent': 'L-Analyste/1.0 (usage personnel)', 'Accept': 'application/json'}


def call(url, headers=None):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            body = r.read().decode('utf-8', 'replace')
            return r.status, dict(r.headers), body, time.time() - t0
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers or {}), e.read().decode('utf-8', 'replace')[:500], time.time() - t0
    except Exception as e:
        return 0, {}, str(e), time.time() - t0


def quota_headers(h):
    return {k: v for k, v in h.items() if any(w in k.lower() for w in ('remaining', 'used', 'limit', 'quota', 'credit', 'last'))}


def test_pulsescore(key):
    print('\n=== PulseScore ===')
    if not key:
        print('Clé PULSESCORE_KEY absente : test sauté.')
        return
    H = {'X-Secret': key}
    base = None
    for b in ('https://api.pulsescore.net/api', 'https://pulsescore.net/api'):
        st, h, body, dt = call(f'{b}/winamax/soccer/events?limit=30&page=1', H)
        print(f'{b} -> HTTP {st} ({dt:.1f} s) {quota_headers(h)}')
        if st == 200:
            base = b
            break
        print('   ', body[:200].replace('\n', ' '))
    if not base:
        print('PulseScore : aucune adresse ne répond avec la clé (voir la documentation).')
        return
    d = json.loads(body)
    ev = d.get('events') or d.get('data') or []
    print(f"Foot : total={d.get('total')} pages={d.get('totalPages')} limite={d.get('limit')} reçus={len(ev)}")
    leagues, markets, books = {}, {}, set()
    for e in ev:
        lg = e.get('league') or e.get('competition') or {}
        leagues[(lg.get('name') if isinstance(lg, dict) else lg) or '?'] = 1
        books.add(str(e.get('bookmaker') or d.get('bookmaker') or '?'))
        for m in e.get('markets') or []:
            k = f"{m.get('canonicalMarket')}|{m.get('period')}"
            markets[k] = markets.get(k, 0) + 1
    print('Bookmaker indiqué :', books)
    print('Compétitions (extrait) :', list(leagues)[:15])
    print('Types de paris (nombre de matchs) :', dict(sorted(markets.items(), key=lambda x: -x[1])[:25]))
    if ev:
        e = ev[0]
        print('Exemple :', json.dumps({k: e.get(k) for k in ('id', 'home', 'away', 'homeTeam', 'awayTeam', 'name', 'startTime', 'commenceTime', 'league')}, ensure_ascii=False)[:400])
        m = (e.get('markets') or [{}])[0]
        print('Exemple de pari :', json.dumps(m, ensure_ascii=False)[:500])
    # Winamax France ou autre pays ? on compare avec les flux Espagne / Allemagne s'ils existent
    for other in ('winamax-es', 'winamax_es', 'winamax-de', 'winamax_de'):
        st, h, b2, _ = call(f'{base}/{other}/soccer/events?limit=5&page=1', H)
        print(f'flux {other} -> HTTP {st}')
        if st == 200:
            break
    st, h, b3, _ = call(f'{base}/bookmakers', H)
    if st == 200:
        print('Liste des bookmakers (extrait winamax) :', [x for x in b3.replace('"', ' ').split() if 'inamax' in x][:10])
    for sport in ('tennis', 'basketball', 'icehockey', 'rugby', 'handball', 'volleyball'):
        st, h, b4, _ = call(f'{base}/winamax/{sport}/events?limit=30&page=1', H)
        try:
            dd = json.loads(b4) if st == 200 else {}
        except Exception:
            dd = {}
        print(f"{sport} : HTTP {st} total={dd.get('total')} pages={dd.get('totalPages')}")
        time.sleep(1.1)
    print('Quota après le test :', quota_headers(h))


def test_odds_api(key):
    print('\n=== The Odds API ===')
    if not key:
        print('Clé ODDS_API_KEY absente : test sauté.')
        return
    B = 'https://api.the-odds-api.com/v4'
    st, h, body, _ = call(f'{B}/sports?apiKey={urllib.parse.quote(key)}')  # gratuit (ne consomme pas de crédit)
    print(f'Liste des sports -> HTTP {st} {quota_headers(h)}')
    if st != 200:
        print('   ', body[:200])
        return
    sports = [s['key'] for s in json.loads(body) if s.get('active')]
    soccer = [s for s in sports if s.startswith('soccer_')]
    print(f'Sports actifs : {len(sports)} (foot : {len(soccer)}) ex. {soccer[:12]}')
    for sk in ('soccer_france_ligue_one', 'soccer_epl'):
        if sk not in sports:
            continue
        st, h, body, _ = call(f'{B}/sports/{sk}/odds?regions=fr&markets=h2h,totals&bookmakers=winamax_fr&oddsFormat=decimal&apiKey={urllib.parse.quote(key)}')
        print(f'{sk} (1N2 + buts, Winamax FR) -> HTTP {st} {quota_headers(h)}')
        if st == 200:
            ev = json.loads(body)
            with_wx = [e for e in ev if any(b.get('key') == 'winamax_fr' for b in e.get('bookmakers', []))]
            print(f'   matchs : {len(ev)}, avec winamax_fr : {len(with_wx)}')
            if with_wx:
                e = with_wx[0]
                bk = next(b for b in e['bookmakers'] if b['key'] == 'winamax_fr')
                print('   exemple :', e['home_team'], '-', e['away_team'], json.dumps(bk['markets'], ensure_ascii=False)[:400])
        break


def echantillon(key):
    """Affiche un exemple de chaque type de pari (structure des sélections), pour écrire la correspondance."""
    H = {'X-Secret': key}
    B = 'https://api.pulsescore.net/api'
    for sport in ('soccer', 'basketball', 'tennis', 'ice-hockey', 'rugby-union', 'rugby-league'):
        st, h, body, _ = call(f'{B}/winamax/{sport}/events?limit=30&page=1', H)
        print(f'
##### {sport} HTTP {st}')
        time.sleep(1.2)
        if st != 200:
            continue
        ev = json.loads(body).get('events') or []
        if ev:
            print('cles evenement :', {k: (v if not isinstance(v, (list, dict)) else type(v).__name__) for k, v in ev[0].items()})
        seen = set()
        for e in ev:
            for m in e.get('markets') or []:
                k = (m.get('canonicalMarket'), m.get('period'))
                if k in seen or k[0] == 'OTHER':
                    continue
                seen.add(k)
                sel = [{kk: vv for kk, vv in x.items() if kk not in ('selectionId', 'isActive')} for x in (m.get('selections') or [])[:4]]
                extra = {kk: vv for kk, vv in m.items() if kk not in ('selections', 'canonicalMarket', 'period', 'isActive')}
                print(k, extra, json.dumps(sel, ensure_ascii=False)[:420])
        oth = [m.get('rawName') for e in ev[:3] for m in (e.get('markets') or []) if m.get('canonicalMarket') == 'OTHER']
        print('OTHER (noms) :', sorted(set(oth))[:80])


if __name__ == '__main__':
    if '--echantillon' in sys.argv:
        echantillon(os.environ.get('PULSESCORE_KEY', '').strip())
    if '--test' in sys.argv:
        test_pulsescore(os.environ.get('PULSESCORE_KEY', '').strip())
        test_odds_api(os.environ.get('ODDS_API_KEY', '').strip())
