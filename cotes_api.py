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
        print(f'##### {sport} HTTP {st}')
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


# ===================== Relevé quotidien (5 h 30, heure de Paris) =====================
import difflib
import html as _html
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(ROOT, os.environ.get('FEUILLE_RESULTATS', 'en-ligne'))
OUT = os.path.join(RES, 'cotes.json')
QUOTA = os.path.join(RES, 'cotes-quota.json')
PARIS = ZoneInfo('Europe/Paris')
PS = 'https://api.pulsescore.net/api/winamax'
OA = 'https://api.the-odds-api.com/v4'
PS_MONTH, PS_RESERVE = 500, 12          # 500 requêtes par mois, on garde une petite réserve
OA_RESERVE = 6
# sport de l'app -> sport PulseScore
PS_SPORT = {'soccer': 'soccer', 'basket': 'basketball', 'tennis': 'tennis', 'hockey': 'ice-hockey',
            'rugby': 'rugby-union', 'handball': 'handball', 'volley': 'volleyball',
            'snooker': 'snooker', 'nfl': 'american-football', 'ncaa': 'american-football'}  # NFL et NCAA : même flux, séparés par le nom de la ligue (lab_sport)
# ligue de l'app (ESPN) -> championnat The Odds API (complément pour les matchs que PulseScore n'a pas)
OA_LG = {'fra.1': 'soccer_france_ligue_one', 'fra.2': 'soccer_france_ligue_two', 'eng.1': 'soccer_epl', 'eng.2': 'soccer_efl_champ',
         'esp.1': 'soccer_spain_la_liga', 'ita.1': 'soccer_italy_serie_a', 'ger.1': 'soccer_germany_bundesliga',
         'uefa.champions': 'soccer_uefa_champs_league', 'uefa.europa': 'soccer_uefa_europa_league',
         'uefa.europa.conf': 'soccer_uefa_europa_conference_league', 'por.1': 'soccer_portugal_primeira_liga',
         'ned.1': 'soccer_netherlands_eredivisie', 'bel.1': 'soccer_belgium_first_div', 'tur.1': 'soccer_turkey_super_league',
         'sco.1': 'soccer_spl', 'eng.fa': 'soccer_fa_cup', 'nba': 'basketball_nba', 'nhl': 'icehockey_nhl'}
# noms français -> noms usuels (PulseScore donne les noms de Winamax, en français)
FR = {'naples': 'napoli', 'seville': 'sevilla', 'munich': 'munchen', 'athenes': 'athens', 'lisbonne': 'lisbon', 'rome': 'roma',
      'genes': 'genoa', 'turin': 'torino', 'milan': 'milan', 'londres': 'london', 'barcelone': 'barcelona', 'bale': 'basel',
      'cologne': 'koln', 'mayence': 'mainz', 'breme': 'bremen', 'moscou': 'moscow', 'varsovie': 'warsaw', 'prague': 'praha',
      'belgrade': 'beograd', 'copenhague': 'copenhagen', 'salonique': 'thessaloniki', 'bruges': 'brugge', 'anvers': 'antwerp',
      'gand': 'gent', 'fribourg': 'freiburg', 'saragosse': 'zaragoza', 'majorque': 'mallorca', 'gerone': 'girona',
      'leverkusen': 'leverkusen', 'hambourg': 'hamburg', 'francfort': 'frankfurt', 'dortmund': 'dortmund', 'glasgow': 'glasgow',
      'angleterre': 'england', 'ecosse': 'scotland', 'irlande': 'ireland', 'galles': 'wales', 'allemagne': 'germany',
      'espagne': 'spain', 'italie': 'italy', 'australie': 'australia', 'nouvelle zelande': 'new zealand', 'afrique sud': 'south africa',
      'argentine': 'argentina', 'japon': 'japan', 'suisse': 'switzerland', 'suede': 'sweden', 'finlande': 'finland',
      'republique tcheque': 'czechia', 'tchequie': 'czechia', 'pays bas': 'netherlands', 'belgique': 'belgium', 'bresil': 'brazil',
      'etats unis': 'usa', 'canada': 'canada', 'grece': 'greece', 'turquie': 'turkey', 'croatie': 'croatia', 'pologne': 'poland',
      'danemark': 'denmark', 'norvege': 'norway', 'autriche': 'austria', 'hongrie': 'hungary', 'roumanie': 'romania',
      'serbie': 'serbia', 'portugal': 'portugal', 'mexique': 'mexico', 'colombie': 'colombia', 'chili': 'chile', 'perou': 'peru'}


GENERIC = {'santa', 'santo', 'real', 'sporting', 'united', 'city', 'athletic', 'atletico', 'deportivo', 'union', 'olympique',
           'racing', 'dynamo', 'dinamo', 'inter', 'saint', 'sport', 'sports', 'basket', 'basketball', 'hapoel', 'maccabi', 'ironi',
           'volley', 'town', 'county', 'rovers', 'wanderers', 'stade', 'unido', 'juniors', 'academico', 'nacional', 'club'}


def norm(s):
    s = unicodedata.normalize('NFD', _html.unescape(str(s or '')))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    s = re.sub(r'\((f|w)\)|\bwomen\b|\bfeminin\w*', ' w ', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    s = re.sub(r'\b(fc|cf|ac|as|sc|afc|ssc|club|de|du|la|le|les|sv|vfb|vfl|rc|us|ca|cd|ud|sd|fk|sk|bk|if|cp|the|of|and|et|d)\b', ' ', s)
    s = ' '.join(s.split())
    for k, v in FR.items():
        s = re.sub(rf'\b{k}\b', v, s)
    return s


def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0
    if a == b:
        return 1
    if min(len(a), len(b)) >= 4 and (a in b or b in a):
        return 0.92
    ta, tb = set(a.split()), set(b.split())
    common = {x for x in ta & tb if len(x) >= 4 and x not in GENERIC}
    r = difflib.SequenceMatcher(None, a, b).ratio()
    return max(r, 0.88 if common else 0)


def person_sim(a, b):
    """Joueurs : « E. Ymer » ~ « Elias Ymer » (nom de famille + initiale)."""
    a, b = norm(a).split(), norm(b).split()
    if not a or not b:
        return 0
    if a[-1] != b[-1] and difflib.SequenceMatcher(None, a[-1], b[-1]).ratio() < 0.85:
        return 0
    return 1 if a[0][0] == b[0][0] else 0.7


def lab_sport(sp, e):
    """Le flux « football américain » mélange NFL et NCAA : on les sépare d'après le nom de la ligue."""
    if sp in ('nfl', 'ncaa'):
        return 'ncaa' if 'ncaa' in norm(str(e.get('league') or '')).replace(' ', '') or 'college' in norm(str(e.get('league') or '')) else 'nfl'
    return sp


def snooker_sim(a, b):
    """Flashscore écrit « Allen M. » / « Zhao X. » ; Winamax « Mark Allen » / « Zhao Xintong » : nom de famille présent + initiale d'un autre mot."""
    A, B = norm(a).split(), norm(b).split()
    if not A or not B:
        return 0
    ini = [w for w in A if len(w) == 1]
    fam = [w for w in A if len(w) > 1]
    if not fam:
        return 0
    if not all(any(w == x or difflib.SequenceMatcher(None, w, x).ratio() >= 0.85 for x in B) for w in fam):
        return 0
    rest = [x for x in B if not any(x == w for w in fam)]
    return 1 if (not ini or any(x[0] == ini[0] for x in rest)) else 0.3


def fl(x):
    return ('%g' % round(float(x), 2))


def ps_keys(sport, ev):
    """Paris PulseScore -> clés de l'app (voir js/cotes.js)."""
    o = {}
    mk = ev.get('markets') or []
    names = {}  # nom court Winamax -> 1/X/2 (pour mi-temps / fin)
    for m in mk:
        if m.get('canonicalMarket') == 'MATCH_RESULT' and m.get('period') in ('FULL_TIME', 'REGULAR_TIME'):
            for s in m.get('selections') or []:
                names[norm(s.get('rawName'))] = {'HOME': '1', 'DRAW': 'X', 'AWAY': '2'}.get(s.get('canonicalOutcome'))
    names[norm('Match nul')] = 'X'
    foot = sport == 'soccer'
    for m in mk:
        cm, per = m.get('canonicalMarket'), m.get('period')
        if m.get('isActive') is False:  # pari fermé ou suspendu
            continue
        sels = [s for s in (m.get('selections') or []) if s.get('odds') and s.get('isActive') is not False]
        three = any(s.get('canonicalOutcome') == 'DRAW' for s in sels)
        for s in sels:
            try:
                odd = float(s['odds'])
            except (TypeError, ValueError):
                continue  # cote illisible : on saute cette sélection, pas tout le relevé
            oc, raw = s.get('canonicalOutcome'), s.get('rawName') or ''
            line = s.get('line', m.get('line'))
            k = None
            side = {'OVER': 'o', 'UNDER': 'u'}.get(oc)
            ha = {'HOME': 'h', 'AWAY': 'a'}.get(oc)
            full = per in ('FULL_TIME', 'REGULAR_TIME')
            if cm == 'MATCH_RESULT' and full:
                if three and (per == 'FULL_TIME' or sport == 'hockey'):
                    k = '1x2:' + {'HOME': '1', 'DRAW': 'X', 'AWAY': '2'}.get(oc, '?')
                elif not three and ha:
                    k = 'win:' + ha
            elif cm == 'MATCH_RESULT' and per == 'FIRST_HALF' and ha and sport == 'basket':
                k = 'h1win:' + ha
            elif cm == 'MATCH_RESULT' and per == 'FIRST_SET' and ha:
                k = 'set1:' + ha
            elif cm == 'DOUBLE_CHANCE' and full:
                k = 'dc:' + {'HOME_DRAW': '1X', 'DRAW_AWAY': 'X2', 'HOME_AWAY': '12'}.get(oc, '?')
            elif cm == 'OVER_UNDER' and side and line is not None:
                if full:
                    k = f'tot:{side}:{fl(line)}'
                elif foot and per in ('FIRST_HALF', 'SECOND_HALF'):
                    k = f"htot:{1 if per == 'FIRST_HALF' else 2}:{side}:{fl(line)}"
                elif sport == 'basket' and per == 'FIRST_HALF':
                    k = f'h1tot:{side}:{fl(line)}'
            elif cm == 'HALF_TIME_OVER_UNDER' and side and line is not None and foot:
                k = f'htot:1:{side}:{fl(line)}'
            elif cm in ('HOME_OVER_UNDER', 'AWAY_OVER_UNDER') and full and side and line is not None:
                k = f"team:{'h' if cm.startswith('HOME') else 'a'}:{side}:{fl(line)}"
            elif cm == 'BOTH_TEAMS_TO_SCORE' and per == 'FULL_TIME' and oc in ('YES', 'NO'):
                k = 'btts:' + ('1' if oc == 'YES' else '0')
            elif cm in ('HOME_WIN_TO_NIL', 'AWAY_WIN_TO_NIL') and oc == 'YES':
                k = 'nil:' + ('h' if cm.startswith('HOME') else 'a')
            elif cm == 'ASIAN_HANDICAP' and full and ha and line is not None:
                # la ligne de chaque sélection est déjà vue du côté de l'équipe (vérifié le 20/11 : « Pau +1,5 » à 1,21 était
                # rangé en « Pau −1,5 », et l'inverse) -> on ne l'inverse plus pour l'extérieur
                L = float(line)
                if abs(L * 2) % 2 == 1:  # lignes en ,5 seulement (identiques au handicap européen)
                    k = f'hcp:{ha}:{fl(L)}'
            elif cm == 'GAME_HANDICAP' and per == 'FULL_TIME' and ha and line is not None:
                k = f"ghcp:{ha}:{fl(float(line))}"  # même correction que le handicap (ligne déjà vue du côté du joueur)
            elif cm == 'TOTAL_GAMES' and per == 'FULL_TIME' and side:
                k = f'games:{side}:{fl(line)}'
            elif cm == 'TOTAL_SETS' and side:
                k = f'nsets:{side}:{fl(line)}'
            elif cm == 'SET_BETTING':
                k = 'setscore:' + raw.replace(' ', '')
            elif cm == 'CORRECT_SCORE' and per == 'FULL_TIME' and foot:
                k = 'cs:' + raw.replace(' ', '')
            elif cm == 'HALF_TIME_RESULT' and per == 'FIRST_HALF':
                k = 'ht1x2:' + {'HOME': '1', 'DRAW': 'X', 'AWAY': '2'}.get(oc, '?')
            elif cm == 'HALF_TIME_FULL_TIME' and '/' in raw:
                p = [names.get(norm(x)) for x in raw.split('/', 1)]
                if all(p):
                    k = 'htft:' + '/'.join(p)
            elif cm == 'ANYTIME_GOALSCORER' and per == 'FULL_TIME' and raw.strip():
                k = 'sc:' + norm(raw)
            if k and '?' not in k:
                o[k] = round(odd, 2)
    return o


def oa_keys(sport, ev, bk):
    o = {}
    for m in bk.get('markets', []):
        for s in m.get('outcomes', []):
            if m['key'] == 'h2h':
                three = any(x['name'] == 'Draw' for x in m['outcomes'])
                c = 'X' if s['name'] == 'Draw' else '1' if s['name'] == ev['home_team'] else '2'
                k = f'1x2:{c}' if three else 'win:' + ('h' if c == '1' else 'a')
            elif m['key'] == 'totals' and s.get('point') is not None:
                k = f"tot:{'o' if s['name'] == 'Over' else 'u'}:{fl(s['point'])}"
            else:
                continue
            o[k] = round(float(s['price']), 2)
    return o


def window():
    """Journée de l'app : 6 h -> 6 h (heure de Paris). Avant 6 h, c'est la journée qui commence à 6 h."""
    now = datetime.now(PARIS)
    start = now.replace(hour=6, minute=0, second=0, microsecond=0)
    if now.hour < 4:  # entre minuit et 4 h : on est encore dans la journée de la veille
        start -= timedelta(days=1)
    return start, start + timedelta(days=1)


def load_json(p, default):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


def analysis_for(day):
    d = load_json(os.path.join(RES, 'dernier.json'), {})
    return d if d.get('W', {}).get('key') == day else None


def sides(a):
    x = a['match']
    if x.get('players'):
        return x['players'][0]['name'], x['players'][1]['name'], True
    if x.get('h'):
        return x['h'].get('name') or x['h'].get('short'), x['a'].get('name') or x['a'].get('short'), False
    return None, None, False


def associate(d, events):
    """Relie chaque match de l'analyse (son id) à un événement des API (même sport, même heure, mêmes équipes)."""
    ids = {}
    if not d:
        return ids
    for a in d['analyses']:
        h, aw, person = sides(a)
        if not h:
            continue
        ts = a['match']['ts']
        tol = 8 * 3600000 if a['sport'] == 'tennis' else 100 * 60000
        best, score = None, 0
        for i, e in enumerate(events):
            if e['s'] != a['sport'] or abs(e['t'] - ts) > tol:
                continue
            f = snooker_sim if a['sport'] == 'snooker' else person_sim if person else sim
            if a['sport'] == 'snooker':
                person = True
            sh, sa = f(h, e['h']), f(aw, e['a'])
            swap = False
            if person:  # tennis : l'ordre des joueurs peut être inversé
                xh, xa = f(h, e['a']), f(aw, e['h'])
                if xh + xa > sh + sa:
                    sh, sa, swap = xh, xa, True
            same_t = abs(e['t'] - ts) <= 5 * 60000
            ok = (min(sh, sa) >= 0.6) or (max(sh, sa) >= 0.88 and min(sh, sa) >= (0.45 if same_t else 0.55))
            s = sh + sa + (0.2 if same_t else 0) + (0.05 if e['src'] == 'ps' else 0)
            if ok and s > score:
                best, score, bswap = i, s, swap
        if best is not None:
            ids[str(a['match']['id'])] = [best, 1] if bswap else best
    return ids


def month_quota(now):
    q = load_json(QUOTA, {})
    m = now.strftime('%Y-%m')
    if q.get('month') != m:
        q = {'month': m, 'ps': 0, 'oa_left': None}
    return q


def days_left(now):
    nxt = (now.replace(day=28) + timedelta(days=4)).replace(day=1)
    return (nxt.date() - now.date()).days


def releve(force=False):
    now = datetime.now(PARIS)
    start, end = window()
    day = start.strftime('%Y%m%d')
    old = load_json(OUT, {})
    if old.get('day') == day and old.get('complete') and not force:
        print(f'Relevé du {day} déjà complet : rien à faire.')
        return
    if not force and (now.hour < 5 or (now.hour == 5 and now.minute < 15)):
        print(f"Il est {now:%H:%M} à Paris : trop tôt (relevé à partir de 5 h 15).")
        return
    d = analysis_for(day)
    need = {}
    if d:
        for a in d['analyses']:
            need[a['sport']] = max(need.get(a['sport'], 0), a['match']['ts'])
    else:
        print('Analyse de la nuit absente : relevé de tous les sports.')
        need = {s: end.timestamp() * 1000 for s in PS_SPORT}
    if 'ncaa' in need:  # NCAA et NFL sont relevés ensemble (un seul flux)
        need['nfl'] = max(need.get('nfl', 0), need.pop('ncaa'))
    q = month_quota(now)
    events, log, complete = [], [], True
    done = set(old.get('done', [])) if old.get('day') == day and not force else set()
    if done:  # 2e passage (6 h) : on garde les sports déjà relevés en entier
        events = [e for e in old.get('ev', []) if e['src'] == 'oa' or e['s'] in done]
    t0, t1 = start.timestamp() * 1000, end.timestamp() * 1000

    # ---------- PulseScore (source principale) ----------
    key = os.environ.get('PULSESCORE_KEY', '').strip()
    allow = max(0, int((PS_MONTH - PS_RESERVE - q['ps']) / max(1, days_left(now))))
    allow = min(allow, 20)
    used = 0
    try:
      if key:
        H = {'X-Secret': key}
        order = [s for s in ('tennis', 'hockey', 'rugby', 'handball', 'volley', 'basket', 'snooker', 'nfl', 'soccer') if s in need]
        order = order[:-1] + ['soccer'] if 'soccer' in order else order
        for sp in order:
            if sp in done:
                continue
            page, last = 1, need[sp] + 3600000
            while True:
                if used >= allow:
                    log.append(f'PulseScore : budget du jour atteint ({allow} requêtes), {sp} incomplet')
                    complete = False
                    break
                st, h, body, _ = call(f'{PS}/{PS_SPORT[sp]}/events?limit=30&page={page}', H)
                used += 1
                time.sleep(1.2)
                if st != 200:
                    log.append(f'PulseScore {sp} page {page} : HTTP {st}')
                    if st == 404:
                        done.add(sp)
                    else:
                        complete = False
                    break
                try:
                    j = json.loads(body)
                except ValueError:
                    log.append(f'PulseScore {sp} page {page} : réponse illisible')
                    complete = False
                    break
                ev = j.get('events') or []
                for e in ev:
                  try:
                    t = datetime.fromisoformat(e['startTime'].replace('Z', '+00:00')).timestamp() * 1000
                    if max(t0 - 3600000, time.time() * 1000) <= t < t1 and e.get('home') and e.get('away') and not e.get('live'):
                        o = ps_keys(sp, e)
                        if o:
                            events.append({'s': lab_sport(sp, e), 'h': e['home'], 'a': e['away'], 't': int(t), 'lg': e.get('league'),
                                           'c': e.get('country'), 'src': 'ps', 'o': o})
                  except Exception as x:  # un match mal formé ne fait pas perdre les autres
                    log.append(f'PulseScore {sp} : match ignoré ({x})')
                try:
                    lt = max((datetime.fromisoformat(e['startTime'].replace('Z', '+00:00')).timestamp() * 1000 for e in ev if e.get('startTime')), default=t1)
                except ValueError:
                    lt = t1
                if not j.get('hasNextPage') or lt > min(t1, last):
                    done.add(sp)
                    break
                page += 1
      else:
        log.append('PulseScore : clé absente')
        complete = False
    finally:
        q['ps'] += used  # quota mensuel : compté même si le relevé s'arrête en route
    complete = complete and all(sp in done for sp in need if sp in PS_SPORT)
    log.append(f'PulseScore : {used} requêtes, {sum(1 for e in events if e["src"] == "ps")} matchs')

    # ---------- The Odds API (complément : championnats dont des matchs n'ont pas été trouvés) ----------
    okey = os.environ.get('ODDS_API_KEY', '').strip()
    ids = associate(d, events)
    oa_used = 0
    if okey and d:
        miss = {}
        for a in d['analyses']:
            lg = OA_LG.get(a['match'].get('lg'))
            if lg and str(a['match']['id']) not in ids and max(t0, time.time() * 1000) <= a['match']['ts'] < t1:
                miss[lg] = miss.get(lg, 0) + 1
        left = q.get('oa_left')
        budget = 16 if left is None else max(0, int((left - OA_RESERVE) / max(1, days_left(now))))
        iso = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        for lg, n in sorted(miss.items(), key=lambda x: -x[1]):
            if oa_used + 2 > budget:
                log.append(f'The Odds API : budget du jour atteint ({budget} crédits)')
                break
            u = (f'{OA}/sports/{lg}/odds?regions=fr&markets=h2h,totals&bookmakers=winamax_fr&oddsFormat=decimal'
                 f'&commenceTimeFrom={iso(t0)}&commenceTimeTo={iso(t1)}&apiKey={urllib.parse.quote(okey)}')
            st, h, body, _ = call(u)
            hl = {k.lower(): v for k, v in h.items()}
            if 'x-requests-last' in hl:
                oa_used += int(float(hl['x-requests-last']))
            if 'x-requests-remaining' in hl:
                q['oa_left'] = int(float(hl['x-requests-remaining']))
            if st != 200:
                log.append(f'The Odds API {lg} : HTTP {st}')
                continue
            for e in json.loads(body):
                bk = next((b for b in e.get('bookmakers', []) if b.get('key') == 'winamax_fr'), None)
                if not bk:
                    continue
                sp = 'soccer' if lg.startswith('soccer') else 'basket' if lg.startswith('basketball') else 'hockey'
                o = oa_keys(sp, e, bk)
                if o:
                    t = datetime.fromisoformat(e['commence_time'].replace('Z', '+00:00')).timestamp() * 1000
                    events.append({'s': lab_sport(sp, e), 'h': e['home_team'], 'a': e['away_team'], 't': int(t), 'lg': lg, 'src': 'oa', 'o': o})
        ids = associate(d, events)
    log.append(f"The Odds API : {oa_used} crédits, reste {q.get('oa_left')}")
    json.dump(q, open(QUOTA, 'w', encoding='utf-8'))
    n_an = len(d['analyses']) if d else 0
    out = {'day': day, 'made': time.time(), 'complete': complete, 'src': 'PulseScore (Winamax FR), The Odds API (winamax_fr)',
           'done': sorted(done), 'log': log, 'ids': ids, 'ev': events}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('\n'.join(log))
    print(f"Matchs de l'analyse reliés à une cote Winamax : {len(out['ids'])} / {n_an}")
    try:
        marge(d, out)
    except Exception as e:
        print('Marge Winamax : calcul impossible', e)
    try:
        gros_coups(d, out)
    except Exception as e:
        print('Gros coups : calcul impossible', e)


# ===================== Gros coups : la seule notification téléphone =====================
# L'utilisateur ne veut être dérangé que pour les très gros coups : un pari de l'Analyste que la VRAIE cote Winamax
# relevée paie nettement plus que sa chance. Avantage affiché p × cote − 1 entre 12 % et 25 % (au-delà : erreur
# probable de cote, cerveau É6), cote de 1,40 à 6, match dans plus de 30 min, pas de buteur (modèle encore trop
# optimiste). Trois au plus, une seule fois chacun (en-ligne/gros-coups.json).
GROS = os.path.join(RES, 'gros-coups.json')


def gros_coups(d, cot):
    topic = os.environ.get('NTFY_TOPIC', '').strip()
    if not d or not cot.get('ids'):
        return
    sent = load_json(GROS, {})
    now = time.time() * 1000
    an, picks = d['analyses'], []
    for b in d.get('top', []) + d.get('others', []):
        s = b.get('settle') or {}
        if s.get('k') in ('scorer', 'player') or not b.get('ts') or b['ts'] < now + 30 * 60e3:
            continue
        v = cot['ids'].get(str((b.get('ref') or {}).get('id')))
        if v is None:
            continue
        i, sw = v if isinstance(v, list) else [v, 0]
        o = odd_in(cot['ev'][i]['o'], key_of(s, sw))
        if not o or not 1.40 <= o <= 6:
            continue
        raw = b['p'] * o - 1
        bid = str(b.get('id') or f"{b['ref']['id']}|{json.dumps(s, sort_keys=True)}")
        if 0.12 <= raw < 0.25 and bid not in sent:
            picks.append((raw, o, b, bid))
    picks.sort(key=lambda x: -x[0])
    picks = picks[:3]
    if not picks:
        return
    lines = []
    for raw, o, b, bid in picks:
        a = an[b['ai']] if 0 <= b.get('ai', -1) < len(an) else {}
        hm = time.strftime('%H:%M', time.localtime(b['ts'] / 1000))
        f2 = lambda x: f'{x:.2f}'.replace('.', ',')
        lines.append(f"{b.get('matchName') or ''} ({hm}) : {b['label']} à {f2(o)} sur Winamax. Chance {round(b['p'] * 100)} %, "
                     f"cote juste {f2(1 / b['p'])}, avantage {round(raw * 100)} % (≈ {round(raw * 60)} % réel)")
        sent[bid] = int(now)
    sent = dict(sorted(sent.items(), key=lambda x: x[1])[-300:])
    with open(GROS, 'w', encoding='utf-8') as f:
        json.dump(sent, f)
    print('Gros coups :', len(lines))
    if topic:
        body = json.dumps({'topic': topic, 'title': f"🔥 Gros coup{'s' if len(lines) > 1 else ''} du jour", 'priority': 4,
                           'message': '\n'.join(lines) + '\nVérifie la cote juste avant de jouer : elle a pu bouger.', 'tags': ['fire']}).encode('utf-8')
        try:
            urllib.request.urlopen(urllib.request.Request('https://ntfy.sh/', data=body, headers={'Content-Type': 'application/json', 'User-Agent': 'analyste'}), timeout=20).read()
        except Exception as e:
            print('ntfy :', e)


# ===================== Marge de Winamax apprise =====================
# Pour les matchs sans cote relevée, l'app estime la cote Winamax : cote juste × facteur. Les facteurs étaient fixés
# à la main (0,875 et 0,91). Ici on les mesure chaque matin sur les vraies cotes, par type de pari, sur 30 jours.
MARGE = os.path.join(RES, 'marge.json')


def marge(d, cot):
    if not d or not cot.get('ids'):
        return
    import statistics
    an = d['analyses']
    samp = {'value': {}, 'safe': {}}
    def add(kind, k, v):
        if 0.5 < v < 1.2:
            samp[kind].setdefault(k, []).append(round(v, 4))
    for b in d.get('top', []) + d.get('others', []):
        a = an[b['ai']] if 0 <= b.get('ai', -1) < len(an) else None
        v = cot['ids'].get(str(b['ref']['id']))
        if not a or v is None:
            continue
        i, sw = v if isinstance(v, list) else [v, 0]
        o = odd_in(cot['ev'][i]['o'], key_of(b['settle'], sw))
        if not o:
            continue
        s, m = b['settle'], a.get('market') or {}
        pm = None
        if a['sport'] == 'soccer' and m.get('p1') is not None:
            if s['k'] == '1x2': pm = {'1': m['p1'], 'X': m['pX'], '2': m['p2']}[s['sel']]
            elif s['k'] == 'dc': pm = {'1X': m['p1'] + m['pX'], 'X2': m['pX'] + m['p2'], '12': m['p1'] + m['p2']}[s['sel']]
            elif s['k'] == 'tot' and s.get('line') == 2.5 and m.get('pO') is not None: pm = m['pO'] if s['side'] == 'o' else 1 - m['pO']
        if pm:
            add('value', s['k'], o * pm)
        if 0.4 <= b['p'] <= 0.8:
            add('safe', s['k'], o * b['p'])
    M = load_json(MARGE, {'days': {}})
    M['days'][cot['day']] = samp
    M['days'] = dict(sorted(M['days'].items())[-30:])
    fac = {}
    for kind in ('value', 'safe'):
        pool = {}
        for dd in M['days'].values():
            for k, l in dd.get(kind, {}).items():
                pool.setdefault(k, []).extend(l)
        allv = [x for l in pool.values() for x in l]
        fac[kind] = {k: {'f': round(statistics.median(l), 3), 'n': len(l)} for k, l in pool.items() if len(l) >= 30}
        if len(allv) >= 30:
            fac[kind]['*'] = {'f': round(statistics.median(allv), 3), 'n': len(allv)}
    M['fac'] = fac
    with open(MARGE, 'w', encoding='utf-8') as f:
        json.dump(M, f, ensure_ascii=False, separators=(',', ':'))
    print('Marge Winamax apprise :', {k: {kk: vv['f'] for kk, vv in v.items()} for k, v in fac.items()})


def reassocier():
    """Sans aucune requête : relie à nouveau les cotes à la dernière analyse (si elle a changé)."""
    c = load_json(OUT, {})
    if not c.get('ev'):
        return
    d = analysis_for(c['day'])
    ids = associate(d, c['ev'])
    if ids != c.get('ids'):
        c['ids'] = ids
        with open(OUT, 'w', encoding='utf-8') as f:
            json.dump(c, f, ensure_ascii=False, separators=(',', ':'))
        print(f'Cotes reliées à nouveau : {len(ids)} matchs')


# ===================== Cote juste avant le match (« cote de clôture ») =====================
# Le vrai test d'un parieur : si la cote Winamax baisse entre le matin et le coup d'envoi sur les paris choisis,
# c'est que le marché finit par donner raison à l'app (« battre la cote de clôture »).
CLV = os.path.join(RES, 'clv.json')
CLOSE_MAX_DAY = 8          # requêtes PulseScore par jour au plus pour ce relevé
MORNING_NEED = 14          # requêtes réservées pour chaque relevé du matin à venir


def L2(x):
    return fl(x)


def key_of(s, sw=False):
    """Clé d'un pari de l'app (copie de keyOf dans js/cotes.js)."""
    flip = lambda v: ''.join('2' if c == '1' else '1' if c == '2' else c for c in v)
    hw = lambda who: 'h' if ((who in (0, 'h')) != bool(sw)) else 'a'
    k = s.get('k')
    if k == '1x2': return f"1x2:{flip(s['sel']) if sw else s['sel']}"
    if k == 'dc': return f"dc:{flip(s['sel'])[::-1] if sw else s['sel']}"
    if k == 'tot': return f"tot:{s['side']}:{L2(s['line'])}"
    if k == 'team': return f"team:{hw(s['who'])}:{s['side']}:{L2(s['line'])}"
    if k == 'btts': return f"btts:{1 if s['sel'] else 0}"
    if k == 'nil': return f"nil:{hw(s['who'])}"
    if k == 'hcp': return f"hcp:{hw(s['who'])}:{L2(s['line'])}"
    if k == 'cs': return f"cs:{s['a']}-{s['h']}" if sw else f"cs:{s['h']}-{s['a']}"
    if k == 'ht1x2': return f"ht1x2:{flip(s['sel']) if sw else s['sel']}"
    if k == 'htot': return f"htot:{s['half']}:{s['side']}:{L2(s['line'])}"
    if k == 'htft': return f"htft:{flip(s['sel']) if sw else s['sel']}"
    if k in ('win', 'h1win', 'set1'): return f"{k}:{hw(s['who'])}"
    if k in ('h1tot', 'nsets', 'games'): return f"{k}:{s['side']}:{L2(s['line'])}"
    if k == 'ghcp': return f"ghcp:{hw(s['who'])}:{L2(s['line'])}"
    if k == 'setscore': return 'setscore:' + ('-'.join(s['sel'].split('-')[::-1]) if sw else s['sel'])
    if k == 'scorer': return 'sc:' + norm(s.get('pn', ''))
    return None


def odd_in(o, key):
    if not key:
        return None
    if key.startswith('sc:'):  # buteur : nom de famille + initiale
        p = key[3:].split()
        for k, v in o.items():
            q = k[3:].split() if k.startswith('sc:') else None
            if q and p and q[-1] == p[-1] and q[0][0] == p[0][0]:
                return v
        return None
    return o.get(key)


def morning_odd(morning, b):
    v = morning['ids'].get(str(b['ref']['id']))
    i, sw = v if isinstance(v, list) else [v, 0]
    return odd_in(morning['ev'][i]['o'], key_of(b['settle'], sw))


def cloture():
    now = datetime.now(PARIS)
    ms = time.time() * 1000
    start, end = window()
    day = start.strftime('%Y%m%d')
    d = analysis_for(day)
    morning = load_json(OUT, {})
    if not d or morning.get('day') != day:
        print('Pas d\'analyse ou pas de relevé du matin pour aujourd\'hui.')
        return
    clv = load_json(CLV, {'rec': []})
    done = {(r['day'], r['id']) for r in clv['rec']}
    # paris suivis : la sélection et les paris de l'app
    bets = {}
    for b in d.get('top', []):
        bets[b['id']] = b
    for x in d.get('app') or []:
        bets.setdefault(x['bet']['id'], x['bet'])
    # labo (cerveau É10) : aussi tous les value bets du matin, outsiders compris (même coût : relevé par sport, pas par pari)
    for b in d.get('others') or []:
        try:
            if b and b.get('settle') and str(b['ref']['id']) in morning.get('ids', {}):
                mo = morning_odd(morning, b)
                if mo and b['p'] * mo > 1:
                    bets.setdefault(b['id'], b)
        except (KeyError, IndexError, TypeError):
            continue
    soon =[b for b in bets.values() if ms + 20 * 60000 <= b['ts'] <= ms + 75 * 60000 and (day, b['id']) not in done
            and str(b['ref']['id']) in morning.get('ids', {}) and morning_odd(morning, b)]
    if not soon:
        print('Aucun pari suivi ne commence dans l’heure.')
        return
    q = month_quota(now)
    today_close = q.get('close', {}).get(day, 0)
    spare = PS_MONTH - PS_RESERVE - q['ps'] - MORNING_NEED * max(0, days_left(now) - 1)
    key = os.environ.get('PULSESCORE_KEY', '').strip()
    if not key or spare < 1 or today_close >= CLOSE_MAX_DAY:
        print(f'Relevé de clôture sauté (budget : reste {spare}, déjà {today_close} aujourd\'hui).')
        return
    fam = lambda s: 'nfl' if s == 'ncaa' else s  # NFL et NCAA : un seul flux
    sports = sorted({fam(b['sport']) for b in soon})
    events, used = [], 0
    for sp in sports:
        last = max(b['ts'] for b in soon if fam(b['sport']) == sp)
        for page in (1, 2):
            if used >= min(spare, CLOSE_MAX_DAY - today_close):
                break
            st, h, body, _ = call(f'{PS}/{PS_SPORT[sp]}/events?limit=30&page={page}', {'X-Secret': key})
            used += 1
            time.sleep(1.2)
            if st != 200:
                break
            j = json.loads(body)
            ev = j.get('events') or []
            for e in ev:
                t = datetime.fromisoformat(e['startTime'].replace('Z', '+00:00')).timestamp() * 1000
                if not e.get('live') and e.get('home'):
                    o = ps_keys(sp, e)
                    if o:
                        events.append({'s': lab_sport(sp, e), 'h': e['home'], 'a': e['away'], 't': int(t), 'src': 'ps', 'o': o})
            lt = max((datetime.fromisoformat(e['startTime'].replace('Z', '+00:00')).timestamp() * 1000 for e in ev), default=0)
            if lt >= last or not j.get('hasNextPage'):
                break
    q['ps'] += used
    q.setdefault('close', {})[day] = today_close + used
    q['close'] = {k: v for k, v in q['close'].items() if k >= (now - timedelta(days=3)).strftime('%Y%m%d')}
    json.dump(q, open(QUOTA, 'w', encoding='utf-8'))
    sub = dict(d)
    ids = associate(sub, events)
    n = 0
    for b in soon:
        mid = str(b['ref']['id'])
        mv, cv = morning['ids'].get(mid), ids.get(mid)
        if mv is None or cv is None:
            continue
        mi, msw = (mv if isinstance(mv, list) else [mv, 0])
        ci, csw = (cv if isinstance(cv, list) else [cv, 0])
        mo = odd_in(morning['ev'][mi]['o'], key_of(b['settle'], msw))
        co = odd_in(events[ci]['o'], key_of(b['settle'], csw))
        if mo and co:
            clv['rec'].append({'day': day, 'id': b['id'], 'm': b.get('matchName'), 'l': b['label'], 'g': b.get('group'),
                               'sp': b['sport'], 'p': round(b['p'], 4), 'mo': mo, 'co': co, 'ts': b['ts'],
                               'app': any(x['bet']['id'] == b['id'] for x in d.get('app') or [])})
            n += 1
    clv['rec'] = clv['rec'][-5000:]
    with open(CLV, 'w', encoding='utf-8') as f:
        json.dump(clv, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Cote de clôture : {used} requête(s), {n} paris enregistrés (total {len(clv["rec"])}).')


# ===================== Suivi des cotes dans la journée (0 h 30 et 17 h) =====================
# Quota gratuit PulseScore (500 requêtes / mois) : au plus 3 requêtes par relevé, et seulement s'il reste de quoi
# faire les relevés du matin jusqu'à la fin du mois. Avec 5 h 30 (cotes.json) et 1 h avant le match (clv.json),
# l'app voit l'évolution de la cote : 0 h 30 → 5 h 30 → 17 h → 1 h avant.
SUIVI = os.path.join(RES, 'cotes-suivi.json')
SNAP_MAX = 3


def prune(ids, events):
    """Ne garde que les matchs reliés à l'analyse (fichier léger)."""
    keep, out, nid = {}, [], {}
    for mid, v in ids.items():
        i, sw = v if isinstance(v, list) else [v, 0]
        if i not in keep:
            keep[i] = len(out)
            out.append(events[i])
        nid[mid] = [keep[i], sw] if sw else keep[i]
    return nid, out


def suivi():
    now = datetime.now(PARIS)
    if now.hour < 4:  # 0 h 30 : cotes de la journée qui commence à 6 h (analyse pas encore faite)
        start = now.replace(hour=6, minute=0, second=0, microsecond=0)
        lab = '0 h 30'
    else:
        start = window()[0]
        lab = f'{now.hour} h'
    end = start + timedelta(days=1)
    day = start.strftime('%Y%m%d')
    S = load_json(SUIVI, {})
    if S.get('day') != day:
        S = {'day': day, 'snaps': []}
    if any(x['lab'] == lab for x in S['snaps']):
        print(f'Relevé {lab} déjà fait.')
        return
    q = month_quota(now)
    spare = PS_MONTH - PS_RESERVE - q['ps'] - MORNING_NEED * max(0, days_left(now) - 1)
    key = os.environ.get('PULSESCORE_KEY', '').strip()
    allow = min(SNAP_MAX, spare)
    if not key or allow < 1:
        print(f'Suivi {lab} sauté (quota gratuit : reste {spare}).')
        return
    d = analysis_for(day)
    ms = time.time() * 1000
    if d:  # sports des paris suivis (sélection + portefeuille) qui restent à jouer
        cnt = {}
        for b in d.get('top', []) + [x['bet'] for x in d.get('app') or []]:
            if b['ts'] > ms + 30 * 60000:
                cnt[b['sport']] = cnt.get(b['sport'], 0) + 1
        order = list(dict.fromkeys('nfl' if sp == 'ncaa' else sp for sp, _ in sorted(cnt.items(), key=lambda x: -x[1]) if sp in PS_SPORT))
    else:
        order = ['soccer', 'basket', 'tennis']
    t0, t1 = max(start.timestamp() * 1000 - 3600000, ms), end.timestamp() * 1000
    events, used = [], 0
    for sp in order:
        for page in (1, 2):
            if used >= allow:
                break
            st, h, body, _ = call(f'{PS}/{PS_SPORT[sp]}/events?limit=30&page={page}', {'X-Secret': key})
            used += 1
            time.sleep(1.2)
            if st != 200:
                break
            j = json.loads(body)
            for e in j.get('events') or []:
                t = datetime.fromisoformat(e['startTime'].replace('Z', '+00:00')).timestamp() * 1000
                if t0 <= t < t1 and e.get('home') and e.get('away') and not e.get('live'):
                    o = ps_keys(sp, e)
                    if o:
                        events.append({'s': lab_sport(sp, e), 'h': e['home'], 'a': e['away'], 't': int(t), 'lg': e.get('league'), 'c': e.get('country'), 'src': 'ps', 'o': o})
            if not j.get('hasNextPage'):
                break
    q['ps'] += used
    json.dump(q, open(QUOTA, 'w', encoding='utf-8'))
    snap = {'lab': lab, 't': time.time(), 'programme': [
        {k: e[k] for k in ('s', 'h', 'a', 't', 'lg')} for e in events
    ]}
    if d:
        snap['ids'], snap['ev'] = prune(associate(d, events), events)
    else:
        snap['ids'], snap['ev'] = {}, events  # reliés plus tard (--associer), une fois l'analyse faite
    S['snaps'].append(snap)
    with open(SUIVI, 'w', encoding='utf-8') as f:
        json.dump(S, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Suivi {lab} : {used} requête(s), {len(snap["ev"])} matchs, {len(snap["ids"])} reliés à l’analyse.')


def suivi_associer():
    S = load_json(SUIVI, {})
    d = analysis_for(S.get('day', ''))
    if not d or not S.get('snaps'):
        return
    ch = False
    for snap in S['snaps']:
        if not snap.get('ids') and snap.get('ev'):
            snap['ids'], snap['ev'] = prune(associate(d, snap['ev']), snap['ev'])
            ch = True
    if ch:
        with open(SUIVI, 'w', encoding='utf-8') as f:
            json.dump(S, f, ensure_ascii=False, separators=(',', ':'))
        print('Suivi des cotes relié à l’analyse.')


def noms(key):
    """1 requête : noms Winamax des paris « plus / moins » du foot (pour vérifier la correspondance)."""
    st, h, body, _ = call(f'{PS}/soccer/events?limit=30&page=3', {'X-Secret': key})
    import collections
    cnt = collections.Counter()
    for e in (json.loads(body).get('events') or [])[:12]:
        for m in e.get('markets') or []:
            if 'OVER_UNDER' in (m.get('canonicalMarket') or ''):
                sel = {x.get('canonicalOutcome'): x.get('odds') for x in m.get('selections') or []}
                cnt[(m.get('canonicalMarket'), m.get('period'), m.get('rawName'), m.get('marketId', '').split('|')[0])] += 1
                if e is (json.loads(body).get('events') or [None])[0]:
                    pass
        print(e['home'], e['away'], [(m.get('rawName'), m.get('line'), m.get('isActive'), [x.get('odds') for x in m.get('selections') or []]) for m in e.get('markets') or [] if m.get('canonicalMarket') == 'OVER_UNDER' and m.get('period') == 'FULL_TIME'])
        break
    for k, v in cnt.most_common(40):
        print(v, k)


def sports(key):
    """Quels sports Winamax PulseScore connaît-il ? 1 requête par sport candidat (404 = sport inconnu). À lancer rarement : ~25 requêtes sur 500/mois."""
    if not key:
        print('Clé PULSESCORE_KEY absente.')
        return
    cand = ['squash', 'badminton', 'table-tennis', 'darts', 'snooker', 'cricket', 'baseball', 'american-football', 'aussie-rules', 'boxing',
            'mma', 'futsal', 'beach-volleyball', 'water-polo', 'golf', 'cycling', 'motorsport', 'formula-1', 'esports', 'floorball',
            'bandy', 'rugby-league', 'netball', 'lacrosse', 'handball', 'rugby-union']
    for s in cand:
        st, h, body, _ = call(f'{PS}/{s}/events?limit=3&page=1', {'X-Secret': key})
        time.sleep(1.2)
        info = ''
        if st == 200:
            try:
                j = json.loads(body)
                ev = j.get('events') or []
                info = f"total={j.get('total')} ex: " + '; '.join(f"{e.get('home')} - {e.get('away')} ({e.get('league')})" for e in ev[:2])
            except ValueError:
                info = 'réponse illisible'
        else:
            info = body[:80].replace('\n', ' ')
        print(f'{s:20} HTTP {st}  {info}')


if __name__ == '__main__':
    if '--sports' in sys.argv:
        sports(os.environ.get('PULSESCORE_KEY', '').strip())
    if '--releve' in sys.argv:
        releve(force='--force' in sys.argv)
    if '--cloture' in sys.argv:
        cloture()
    if '--associer' in sys.argv:
        reassocier()
        suivi_associer()
    if '--suivi' in sys.argv:
        suivi()
    if '--auto' in sys.argv:  # appel planifié : 0 h 30 et l'après-midi = suivi ; le matin = relevé complet
        hh = datetime.now(PARIS).hour
        if hh < 4 or 12 <= hh <= 22:
            suivi()
        else:
            releve()
    if '--noms' in sys.argv:
        noms(os.environ.get('PULSESCORE_KEY', '').strip())
    if '--echantillon' in sys.argv:
        echantillon(os.environ.get('PULSESCORE_KEY', '').strip())
    if '--test' in sys.argv:
        test_pulsescore(os.environ.get('PULSESCORE_KEY', '').strip())
        test_odds_api(os.environ.get('ODDS_API_KEY', '').strip())
