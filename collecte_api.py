"""Collecte quotidienne API-Football / API-Sports (formule gratuite : 100 requêtes par jour et par sport).

Produit, pour une journée de paris D (heure de Paris) :
  cache/api/AAAAMMJJ.json   -> matchs du jour de tous les sports + probabilités du marché (moyenne des
                               bookmakers, marge retirée, Pinnacle compté triple). Données dérivées, non publiées.
  en-ligne/scores-api.json   -> scores finaux récents (faits publics) pour vérifier l'historique sur téléphone.

Clé : variable APIFOOTBALL_KEY (secret GitHub) ou fichier cle-api-football.txt (non publié).
Usage : python collecte_api.py [AAAAMMJJ]
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'cache', 'api')
PUB = os.path.join(ROOT, os.environ.get('FEUILLE_RESULTATS', 'resultats'))
TZ = 'Europe/Paris'
# requêtes gardées le matin pour relever dans la journée les scores des matchs déjà joués (mode --scores, toutes les 30 min)
RESERVE = int(os.environ.get('API_RESERVE', '15'))

SPORTS = {
    'soccer': 'v3.football.api-sports.io',
    'basketball': 'v1.basketball.api-sports.io',
    'hockey': 'v1.hockey.api-sports.io',
    'handball': 'v1.handball.api-sports.io',
    'volleyball': 'v1.volleyball.api-sports.io',
    'rugby': 'v1.rugby.api-sports.io',
}
# Compétitions prioritaires pour les cotes des autres sports (les plus proposées par les bookmakers français)
PRIO = {
    'basketball': ['euroleague', 'eurocup', 'lnb', 'pro a', 'betclic', 'acb', 'lega a', 'bbl', 'bsl', 'super league', 'nba', 'champions league', 'pro b', 'aba', 'nbl', 'lkl'],
    'hockey': ['nhl', 'khl', 'shl', 'liiga', 'del', 'national league', 'ligue magnus', 'extraliga', 'ice hockey league', 'champions hockey league', 'ahl'],
    'handball': ['starligue', 'lidl', 'champions league', 'bundesliga', 'liga asobal', 'ehf', 'proligue'],
    'volleyball': ['ligue a', 'marmara', 'superlega', 'plusliga', 'champions league', 'cev', 'serie a1', 'bundesliga'],
    'rugby': ['top 14', 'pro d2', 'premiership', 'united rugby', 'champions cup', 'challenge cup', 'super rugby', 'six nations', 'rugby championship'],
}
BOOK_W = {'Pinnacle': 3.0}
# Championnats déjà analysés en détail par l'app (ESPN) : cotes match par match en dernier
ESPN_LEAGUES = {113, 103, 244, 39, 61, 140, 135, 78, 94, 88, 144, 203, 179, 62, 40, 2, 3, 848, 45, 48, 66, 143, 137, 81,
                141, 136, 79, 197, 218, 119, 253, 71, 128, 262, 307}
# Ordre des pays pour choisir les matchs dont on demande les cotes (quota : ~80 matchs par jour)
# 30/11 : Croatie, Algérie, Maroc, Tunisie, Suède, Norvège, Finlande, Géorgie demandés par l'utilisateur -> placés juste après les grands championnats
COUNTRIES = ['France', 'England', 'Spain', 'Italy', 'Germany', 'Portugal', 'Netherlands', 'Belgium', 'Turkey', 'Croatia', 'Algeria', 'Morocco', 'Tunisia', 'Sweden', 'Norway', 'Finland', 'Georgia', 'Scotland', 'Switzerland', 'Austria', 'Ukraine', 'Greece', 'Denmark', 'Poland', 'Czech-Republic', 'Serbia', 'Romania', 'Israel', 'Cyprus', 'Bulgaria', 'Hungary', 'Slovakia', 'Slovenia', 'Bosnia-and-Herzegovina', 'Ireland', 'Wales', 'Northern-Ireland', 'Iceland', 'World', 'Brazil', 'Argentina', 'USA', 'Mexico', 'Colombia', 'Chile', 'Uruguay', 'Paraguay', 'Peru', 'Ecuador', 'Japan', 'South-Korea', 'Saudi-Arabia', 'Qatar', 'United-Arab-Emirates', 'Australia', 'China', 'Egypt']
# Jamais proposé par Winamax (ANJ) : compétitions russes et biélorusses (depuis 2022), équipes de jeunes et réserves
BANNED = ('russia', 'belarus')
YOUTH = re.compile(r'\bu ?-?(1[5-9]|2[0-3])\b|youth|junior|juvenil|reserve|primavera|\bsub-?(1[5-9]|2[0-3])\b', re.I)


def _norm(x):
    import unicodedata
    return ''.join(c for c in unicodedata.normalize('NFD', str(x or '')) if unicodedata.category(c) != 'Mn').lower().strip()


try:  # compétitions proposées par Winamax (même fichier que l'app)
    _WX = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'winamax.json'), encoding='utf-8'))
    WX = {sp: {k: re.compile(v, re.I) for k, v in d.items() if not k.startswith('_')}
          for sp, d in _WX.items() if not sp.startswith('_') and sp != 'bets'}
except Exception:
    WX = {}
WX_SPORT = {'soccer': 'soccer', 'basketball': 'basket', 'hockey': 'hockey', 'rugby': 'rugby', 'handball': 'handball', 'volleyball': 'volley'}


def hors_winamax(m, sport='soccer'):
    lg = m['league']
    # exception : la KHL est proposée par Winamax (vérifié par l'utilisateur le 30/11)
    if (lg.get('country') or '').lower() in BANNED and not re.search(r'\bkhl\b', lg.get('name') or '', re.I):
        return True
    if YOUTH.search(' '.join(str(x or '') for x in (lg.get('name'), m['h'].get('name'), m['a'].get('name')))):
        return True
    R = WX.get(WX_SPORT.get(sport, sport))
    if R:
        name, country = _norm(lg.get('name')), _norm(lg.get('country')).replace('-', ' ')
        if not ((country in R and R[country].search(name)) or ('*' in R and R['*'].search(name))):
            return True
    return False


SKIP = ('u17', 'u18', 'u19', 'u20', 'u21', 'u23', 'youth', 'women', 'reserve', 'friendlies', 'primavera', 'feminine', 'femenina', 'frauen')


def key():
    k = os.environ.get('APIFOOTBALL_KEY', '').strip()
    if not k:
        try:
            with open(os.path.join(ROOT, 'cle-api-football.txt'), encoding='utf-8') as f:
                k = f.read().strip()
        except OSError:
            pass
    return k


class Client:
    def __init__(self, host, k):
        self.host, self.k, self.remaining, self.used = host, k, 100, 0

    def get(self, path):
        if self.remaining <= RESERVE:
            return None
        req = urllib.request.Request(f'https://{self.host}{path}', headers={'x-apisports-key': self.k})
        for i in range(3):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    rem = r.headers.get('x-ratelimit-requests-remaining')
                    if rem is not None and rem.isdigit():
                        self.remaining = int(rem)
                    self.used += 1
                    d = json.loads(r.read().decode('utf-8'))
                    if d.get('errors'):
                        print(f'  {self.host}{path} : {d["errors"]}', flush=True)
                    time.sleep(6.5)  # formule gratuite : 10 requêtes par minute
                    return d
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    time.sleep(30)
                    continue
                print(f'  HTTP {e.code} {path}', flush=True)
                return None
            except Exception as e:
                print(f'  erreur {path} : {e}', flush=True)
                time.sleep(5)
        return None


# ---------------------------------------------------------------- probabilités du marché
def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def line_of(s):
    try:
        return float(str(s).split()[-1])
    except ValueError:
        return None


def soccer_groups(bet):
    """Transforme un marché bookmaker en groupes {clé: [(spec, cote), ...]} d'issues complémentaires."""
    name, vals = bet['name'], bet['values']
    g = {}
    side = lambda v: {'Home': 'h', 'Away': 'a'}.get(v)
    if name == 'Match Winner':
        m = {'Home': '1', 'Draw': 'X', 'Away': '2'}
        g['1x2'] = [({'k': '1x2', 'sel': m[v['value']]}, num(v['odd'])) for v in vals if v['value'] in m]
    elif name == 'First Half Winner':
        m = {'Home': '1', 'Draw': 'X', 'Away': '2'}
        g['ht1x2'] = [({'k': 'ht1x2', 'sel': m[v['value']]}, num(v['odd'])) for v in vals if v['value'] in m]
    elif name == 'Both Teams Score':
        g['btts'] = [({'k': 'btts', 'sel': v['value'] == 'Yes'}, num(v['odd'])) for v in vals if v['value'] in ('Yes', 'No')]
    elif name in ('Goals Over/Under', 'Goals Over/Under First Half', 'Goals Over/Under - Second Half', 'Total - Home', 'Total - Away'):
        for v in vals:
            parts = str(v['value']).split()
            ln = line_of(v['value'])
            if len(parts) != 2 or ln is None or ln % 1 != 0.5:
                continue
            sd = 'o' if parts[0] == 'Over' else 'u' if parts[0] == 'Under' else None
            if not sd:
                continue
            if name == 'Goals Over/Under':
                spec = {'k': 'tot', 'side': sd, 'line': ln}
            elif name.startswith('Goals Over/Under'):
                spec = {'k': 'htot', 'half': 1 if 'First' in name else 2, 'side': sd, 'line': ln}
            else:
                spec = {'k': 'team', 'who': 'h' if 'Home' in name else 'a', 'side': sd, 'line': ln}
            g.setdefault(f'{name}|{ln}', []).append((spec, num(v['odd'])))
    elif name == 'Asian Handicap':
        for v in vals:
            parts = str(v['value']).split()
            if len(parts) != 2 or side(parts[0]) is None:
                continue
            ln = num(parts[1])
            if ln is None or abs(ln) % 1 != 0.5:
                continue
            who = side(parts[0])
            hl = ln if who == 'h' else -ln  # ligne vue du domicile
            g.setdefault(f'ah|{hl}', []).append(({'k': 'hcp', 'who': who, 'line': ln}, num(v['odd'])))
    elif name == 'HT/FT Double':
        m = {'Home': '1', 'Draw': 'X', 'Away': '2'}
        out = []
        for v in vals:
            p = str(v['value']).split('/')
            if len(p) == 2 and p[0] in m and p[1] in m:
                out.append(({'k': 'htft', 'sel': m[p[0]] + '/' + m[p[1]]}, num(v['odd'])))
        g['htft'] = out
    return g


def other_groups(bet, sport):
    name, vals = bet['name'], bet['values']
    g = {}
    if name in ('3Way Result', 'Match Winner') and sport != 'volleyball':
        m = {'Home': '1', 'Draw': 'X', 'Away': '2'}
        if {v['value'] for v in vals} >= {'Home', 'Draw', 'Away'}:
            g['1x2'] = [({'k': '1x2', 'sel': m[v['value']]}, num(v['odd'])) for v in vals if v['value'] in m]
    elif name == 'Home/Away':
        m = {'Home': 'h', 'Away': 'a'}
        g['win'] = [({'k': 'win', 'who': m[v['value']]}, num(v['odd'])) for v in vals if v['value'] in m]
    elif name == 'Over/Under' and sport != 'volleyball':
        for v in vals:
            parts = str(v['value']).split()
            ln = line_of(v['value'])
            if len(parts) != 2 or ln is None or ln % 1 != 0.5 or parts[0] not in ('Over', 'Under'):
                continue
            g.setdefault(f'ou|{ln}', []).append(({'k': 'tot', 'side': 'o' if parts[0] == 'Over' else 'u', 'line': ln}, num(v['odd'])))
    elif name == 'Asian Handicap' and sport in ('basketball', 'rugby', 'handball'):
        for v in vals:
            parts = str(v['value']).split()
            if len(parts) != 2 or parts[0] not in ('Home', 'Away'):
                continue
            ln = num(parts[1])
            if ln is None or abs(ln) % 1 != 0.5:
                continue
            who = 'h' if parts[0] == 'Home' else 'a'
            g.setdefault(f'ah|{ln if who == "h" else -ln}', []).append(({'k': 'hcp', 'who': who, 'line': ln}, num(v['odd'])))
    return g


def consensus(bookmakers, sport):
    """Probabilité moyenne de chaque issue, marge retirée pour chaque bookmaker."""
    acc = {}
    for b in bookmakers:
        w = BOOK_W.get(b.get('name'), 1.0)
        for bet in b.get('bets', []):
            groups = soccer_groups(bet) if sport == 'soccer' else other_groups(bet, sport)
            for gk, outs in groups.items():
                outs = [(s, o) for s, o in outs if o and o > 1.0]
                need = 9 if gk == 'htft' else 3 if gk in ('1x2', 'ht1x2') else 2
                if len(outs) != need:
                    continue
                inv = [1 / o for _, o in outs]
                tot = sum(inv)
                if not 1.0 <= tot <= 1.25:  # marché incohérent
                    continue
                for (s, _), x in zip(outs, inv):
                    k = json.dumps(s, sort_keys=True)
                    a = acc.setdefault(k, [0.0, 0.0, set()])
                    a[0] += w * x / tot
                    a[1] += w
                    a[2].add(b.get('name'))
    out = []
    for k, (sp, sw, books) in acc.items():
        out.append({'s': json.loads(k), 'p': round(sp / sw, 4), 'n': len(books), 'pin': 'Pinnacle' in books})
    # Double chance déduite du 1N2
    if sport == 'soccer':
        one = {m['s']['sel']: m for m in out if m['s']['k'] == '1x2'}
        if len(one) == 3:
            for sel, a, b in (('1X', '1', 'X'), ('X2', 'X', '2'), ('12', '1', '2')):
                out.append({'s': {'k': 'dc', 'sel': sel}, 'p': round(one[a]['p'] + one[b]['p'], 4), 'n': one[a]['n'], 'pin': one[a]['pin']})
    return out


# ---------------------------------------------------------------- collecte
def team(t):
    return {'id': t.get('id'), 'name': t.get('name'), 'logo': t.get('logo')}


def soccer(c, day, prev):
    fx = c.get(f'/fixtures?date={day}&timezone={TZ}') or {}
    matches = {}
    for f in fx.get('response') or []:
        st = f['fixture']['status']['short']
        matches[f['fixture']['id']] = {
            'id': f['fixture']['id'], 'ts': f['fixture']['timestamp'] * 1000, 'status': st,
            'league': {'id': f['league']['id'], 'name': f['league']['name'], 'country': f['league']['country'],
                       'logo': f['league'].get('logo'), 'round': f['league'].get('round')},
            'h': team(f['teams']['home']), 'a': team(f['teams']['away']), 'markets': []}
    page, total = 1, 1
    while page <= min(total, 3):  # formule gratuite : 3 pages maximum (30 matchs)
        d = c.get(f'/odds?date={day}&timezone={TZ}&page={page}')
        if not d:
            break
        total = (d.get('paging') or {}).get('total') or 1
        for r in d.get('response') or []:
            m = matches.get(r['fixture']['id'])
            if m:
                m['markets'] = consensus(r.get('bookmakers') or [], 'soccer')
        page += 1
    # Scores d'hier d'abord (historique), puis cotes match par match avec le quota restant
    res = c.get(f'/fixtures?date={prev}&timezone={TZ}') or {}

    def prio(m):
        lg = m['league']
        name = (lg['name'] or '').lower()
        country = lg['country'] or ''
        rank = COUNTRIES.index(country) if country in COUNTRIES else 90
        second = 1 if any(k in name for k in ('2', ' ii', 'second', 'segunda', 'serie b', 'liga 2', 'championship', 'national', 'regional', '3')) else 0
        covered = 1 if lg['id'] in ESPN_LEAGUES else 0
        return (covered, second, rank, m['ts'])
    cands = [m for m in matches.values() if m['status'] == 'NS' and not m['markets'] and not hors_winamax(m)
             and not any(k in (m['league']['name'] or '').lower() for k in SKIP)]
    for m in sorted(cands, key=prio):
        d = c.get(f'/odds?fixture={m["id"]}')
        if d is None:
            break
        r = d.get('response') or []
        if r:
            m['markets'] = consensus(r[0].get('bookmakers') or [], 'soccer')
    return list(matches.values()), soccer_scores((res.get('response') or []) + (fx.get('response') or [])), total


def soccer_scores(resp):
    scores = {}
    for f in resp:
        st = f['fixture']['status']['short']
        if st in ('FT', 'AET', 'PEN'):
            ht = f['score'].get('halftime') or {}
            ft = f['score'].get('fulltime') or {}
            scores[f'soccer|{f["fixture"]["id"]}'] = {'st': st, 'h': ft.get('home', f['goals']['home']), 'a': ft.get('away', f['goals']['away']),
                                                      'h1': ht.get('home'), 'a1': ht.get('away')}
        elif st in ('PST', 'CANC', 'ABD', 'AWD', 'WO'):
            scores[f'soccer|{f["fixture"]["id"]}'] = {'st': st}
    return scores


def other(c, sport, day, prev):
    g = c.get(f'/games?date={day}&timezone={TZ}') or {}
    games = []
    for x in g.get('response') or []:
        lg = x.get('league') or {}
        games.append({'id': x['id'], 'ts': (x.get('timestamp') or 0) * 1000, 'status': (x.get('status') or {}).get('short'),
                      'league': {'id': lg.get('id'), 'name': lg.get('name'), 'country': (x.get('country') or {}).get('name'), 'logo': lg.get('logo')},
                      'h': team(x['teams']['home']), 'a': team(x['teams']['away']), 'markets': []})

    def prio(m):
        n = f"{m['league']['name']} {m['league']['country']}".lower()
        for i, k in enumerate(PRIO.get(sport, [])):
            if k in n:
                return i
        return 99
    todo = sorted([m for m in games if m['status'] == 'NS' and not hors_winamax(m, sport)], key=lambda m: (prio(m), m['ts']))
    for m in todo:
        if prio(m) == 99 and sport in ('basketball', 'hockey'):
            break  # beaucoup de petits matchs sans intérêt : on garde le quota
        d = c.get(f'/odds?game={m["id"]}')
        if d is None:
            break
        r = (d.get('response') or [])
        if r:
            m['markets'] = consensus(r[0].get('bookmakers') or [], sport)
    res = c.get(f'/games?date={prev}&timezone={TZ}') or {}
    return games, other_scores(sport, (res.get('response') or []) + (g.get('response') or []))


def other_scores(sport, resp):
    scores = {}
    for x in resp:
        st = (x.get('status') or {}).get('short')
        sc = x.get('scores') or {}

        def tot(s):
            v = sc.get(s)
            if isinstance(v, dict):
                return v.get('total')
            return v
        if st in ('FT', 'AOT', 'AP', 'AET', 'AW', 'PEN'):
            e = {'st': st, 'h': tot('home'), 'a': tot('away')}
            per = x.get('periods') or {}
            if sport == 'hockey' and per:  # score du temps réglementaire (pour le 1N2)
                try:
                    hs = sum(int(str(per[p]).split('-')[0]) for p in ('first', 'second', 'third') if per.get(p))
                    as_ = sum(int(str(per[p]).split('-')[1]) for p in ('first', 'second', 'third') if per.get(p))
                    e['rh'], e['ra'] = hs, as_
                except Exception:
                    pass
            scores[f'{sport}|{x["id"]}'] = e
        elif st in ('POST', 'CANC', 'ABD', 'AWD', 'WO', 'PST'):
            scores[f'{sport}|{x["id"]}'] = {'st': st}
    return scores


# ---------------------------------------------------------------- résultats Flashscore (gratuit, tous sports)
FS_SPORT = {'soccer': 1, 'basketball': 3, 'hockey': 4, 'handball': 7, 'volleyball': 12, 'rugby': 8}
FS_STOP = {'fc', 'cf', 'sc', 'ac', 'as', 'cd', 'club', 'de', 'la', 'le', 'the', 'fk', 'sk', 'bc', 'hc', 'vc', 'rc', 'ud', 'sv', 'if', 'bk',
           'women', 'utd', 'united', 'city', 'real', 'sporting', 'athletic', 'atletico', 'deportivo'}


def _toks(name):
    import unicodedata
    n = unicodedata.normalize('NFKD', str(name or '')).encode('ascii', 'ignore').decode().lower()
    n = ''.join(ch if ch.isalnum() else ' ' for ch in n)
    return {w for w in n.split() if w not in FS_STOP and len(w) >= 3}


def _same(a, b):
    """Même équipe ? part des mots en commun (« Fagiano Okayama » / « Okayama » = 1), sinon début commun de 5 lettres = 0,6."""
    ta, tb = _toks(a), _toks(b)
    if not ta or not tb:
        return 0
    if ta & tb:
        return len(ta & tb) / min(len(ta), len(tb))
    return 0.6 if any(x[:5] == y[:5] and len(x) >= 5 and len(y) >= 5 for x in ta for y in tb) else 0


def flashscore_feed(sp, off):
    req = urllib.request.Request(f'https://www.flashscore.com/x/feed/f_{sp}_{off}_1_en_1',
                                 headers={'User-Agent': 'Mozilla/5.0', 'x-fsign': 'SW9D1eZo'})
    with urllib.request.urlopen(req, timeout=40) as r:
        txt = r.read().decode('utf-8', 'ignore')
    out, lg = [], ''
    for blk in txt.split('¬~'):
        f = {}
        for kv in blk.split('¬'):
            if '÷' in kv:
                a, b = kv.split('÷', 1)
                f[a] = b
        if 'ZA' in f:
            lg = f['ZA']
        if 'AA' in f:
            f['lg'] = lg
            out.append(f)
    return out


def flashscore_scores(todo):
    """todo = {sport: {numéro: match}} -> {« sport|numéro »: score au format de scores-api.json}.
    Rapprochement : coup d'envoi à moins de 3 h ET les deux équipes reconnues (ou une seule, sûre, au même horaire à 15 min près)."""
    import datetime
    res = {}
    today = datetime.date.today()
    for sport, ids in todo.items():
        sp = FS_SPORT.get(sport)
        if not sp or not ids:
            continue
        offs = sorted({(datetime.date.fromtimestamp(m['ts'] / 1000) - today).days for m in ids.values()})
        rows = []
        for off in offs:
            if -7 <= off <= 0:
                try:
                    rows += flashscore_feed(sp, off)
                except Exception as e:
                    print(f'  Flashscore {sport} jour {off} : {e}', flush=True)
        fin = [f for f in rows if f.get('AB') == '3' and f.get('AG', '') != '' and f.get('AH', '') != '']
        for num, m in ids.items():
            ts = (m.get('ts') or 0) / 1000
            best, bs = None, 0
            for f in fin:
                dt = abs(int(f.get('AD') or 0) - ts)
                if dt > 3 * 3600:
                    continue
                sh, sa = _same(m['h']['name'], f.get('AE')), _same(m['a']['name'], f.get('AF'))
                sc = sh + sa - dt / 36000
                if ((sh >= 0.5 and sa >= 0.5) or (max(sh, sa) >= 1 and dt <= 900)) and sc > bs:
                    best, bs = f, sc
            if not best:
                continue

            def g(k):
                v = str(best.get(k, ''))
                return int(v) if v.lstrip('-').isdigit() else None
            ac = best.get('AC')
            e = {'st': 'FT' if ac == '3' else 'AOT' if ac == '10' else 'PEN' if ac == '11' else 'FT', 'h': g('AG'), 'a': g('AH'), 'src': 'flashscore'}
            if sport == 'soccer':
                if ac != '3':
                    continue  # prolongations : score du temps réglementaire pas sûr ici, on attend API-Football
                h2, a2 = g('BC'), g('BD')
                e['h1'] = g('BA') if g('BA') is not None else (e['h'] - h2 if h2 is not None else None)
                e['a1'] = g('BB') if g('BB') is not None else (e['a'] - a2 if a2 is not None else None)
            elif sport == 'hockey':
                ph, pa = [g(k) for k in ('BA', 'BC', 'BE')], [g(k) for k in ('BB', 'BD', 'BF')]
                if all(v is not None for v in ph + pa):
                    e['rh'], e['ra'] = sum(ph), sum(pa)  # temps réglementaire (pour le 1N2)
            res[f'{sport}|{num}'] = e
    return res


def refresh_scores(k):
    """Dans la journée : scores des matchs API-Football (hors ESPN) commencés depuis plus de 1 h 50 et encore sans score.
    Une requête par sport concerné au plus toutes les 50 minutes, sur la réserve gardée le matin (voir RESERVE)."""
    sc_path = os.path.join(PUB, 'scores-api.json')
    at_path = os.path.join(PUB, 'scores-api-at.json')
    try:
        with open(sc_path, encoding='utf-8') as f:
            scores = json.load(f)
    except Exception:
        scores = {}
    try:
        with open(at_path, encoding='utf-8') as f:
            last = json.load(f)
    except Exception:
        last = {}
    now = time.time() * 1000
    todo = {}
    for back in (0, 1):
        day = time.strftime('%Y%m%d', time.localtime(time.time() - back * 86400))
        try:
            with open(os.path.join(PUB, day + '.json'), encoding='utf-8') as f:
                an = json.load(f).get('analyses') or []
        except Exception:
            continue
        for a in an:
            m = (a or {}).get('match') or {}
            mid = str(m.get('id') or '')
            if m.get('src') != 'api' or not mid.startswith('api:'):
                continue
            _, sport, num = mid.split(':', 2)
            if sport not in SPORTS or f'{sport}|{num}' in scores or not (now - 30 * 3600e3 < (m.get('ts') or 0) < now - 110 * 60e3):
                continue
            todo.setdefault(sport, {})[num] = m
    n, had = 0, bool(todo)
    # 1) Flashscore d'abord : gratuit, sans quota, tous les sports
    if todo:
        try:
            got = flashscore_scores(todo)
            scores.update(got)
            n += len(got)
            print(f'Flashscore : {len(got)} scores trouvés sur {sum(len(v) for v in todo.values())} matchs sans score', flush=True)
        except Exception as e:
            print(f'Flashscore : échec {e}', flush=True)
        todo = {sp: {num: m for num, m in ids.items() if f'{sp}|{num}' not in scores} for sp, ids in todo.items()}
        todo = {sp: ids for sp, ids in todo.items() if ids}
    # 2) API-Football pour ce qui manque encore (réserve gardée le matin)
    for sport, ids in todo.items():
        if not k or time.time() - last.get(sport, 0) < 50 * 60:
            continue
        c = Client(SPORTS[sport], k)
        c.remaining = 99  # la réserve du matin est faite pour ça
        global RESERVE
        RESERVE = 0
        # offre gratuite : pas de recherche par numéro de match, une requête par jour concerné (tous les matchs du jour)
        days = sorted({time.strftime('%Y-%m-%d', time.localtime(m['ts'] / 1000)) for m in ids.values()})
        got = {}
        for dd in days:
            d = c.get(f'/fixtures?date={dd}&timezone={TZ}' if sport == 'soccer' else f'/games?date={dd}&timezone={TZ}')
            if d:
                r = d.get('response') or []
                got.update(soccer_scores(r) if sport == 'soccer' else other_scores(sport, r))
        last[sport] = time.time()
        new = {kk: v for kk, v in got.items() if kk not in scores}
        scores.update(got)
        n += len(new)
        print(f'{sport} : {len(ids)} matchs sans score, {len(new)} scores ajoutés ({c.used} requêtes, reste {c.remaining})', flush=True)
    if had:
        with open(sc_path, 'w', encoding='utf-8') as f:
            json.dump(scores, f, ensure_ascii=False, separators=(',', ':'))
        with open(at_path, 'w', encoding='utf-8') as f:
            json.dump(last, f)
    else:
        print('Aucun match API-Football en attente de score.')
    return n


def main():
    k = key()
    if '--scores' in sys.argv:
        refresh_scores(k)  # sans clé : Flashscore seul
        return
    if not k:
        print('Pas de clé API-Football : collecte ignorée.')
        return
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        d = sys.argv[1]
        day = f'{d[:4]}-{d[4:6]}-{d[6:]}'
        t0 = time.mktime(time.strptime(day, '%Y-%m-%d'))
    else:
        t0 = time.time()
        day = time.strftime('%Y-%m-%d', time.localtime(t0))
    prev = time.strftime('%Y-%m-%d', time.localtime(t0 - 86400))
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PUB, exist_ok=True)
    out = {'day': day.replace('-', ''), 'collected': int(time.time()), 'sports': {}}
    sc_path = os.path.join(PUB, 'scores-api.json')
    try:
        with open(sc_path, encoding='utf-8') as f:
            scores = json.load(f)
    except Exception:
        scores = {}
    # Chaque sport a son propre quota (100/jour, 10/minute) : on les interroge en parallèle
    import threading
    lock = threading.Lock()

    def run(sport, host):
        c = Client(host, k)
        t = time.time()
        try:
            if sport == 'soccer':
                ms, sc, _ = soccer(c, day, prev)
            else:
                ms, sc = other(c, sport, day, prev)
        except Exception as e:
            print(f'{sport} : échec {e}', flush=True)
            return
        with lock:
            scores.update(sc)
            out['sports'][sport] = ms
        print(f'{sport} : {len(ms)} matchs, {sum(1 for m in ms if m["markets"])} avec cotes, {len(sc)} scores, '
              f'{c.used} requêtes, reste {c.remaining} ({round(time.time() - t)} s)', flush=True)
    th = [threading.Thread(target=run, args=sp) for sp in SPORTS.items()]
    for x in th:
        x.start()
    for x in th:
        x.join()
    with open(os.path.join(OUT, out['day'] + '.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    # scores : on garde les 6 000 derniers ici ; les plus anciens partent dans l'archive du mois (jamais perdus : tests sur le passé)
    items = list(scores.items())
    archive_scores(dict(items[:-6000]))
    with open(sc_path, 'w', encoding='utf-8') as f:
        json.dump(dict(items[-6000:]), f, separators=(',', ':'))


def archive_scores(old):
    """Ajoute les scores sortis du fichier courant à en-ligne/archives/scores-AAAAMM.json (scores finaux seulement)."""
    old = {k: v for k, v in old.items() if isinstance(v, dict) and v.get('h') is not None}
    if not old:
        return
    d = os.path.join(PUB, 'archives')
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, 'scores-' + time.strftime('%Y%m') + '.json')
    try:
        with open(p, encoding='utf-8') as f:
            arc = json.load(f)
    except Exception:
        arc = {}
    arc.update(old)
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(arc, f, separators=(',', ':'))
    print(f'archive des scores : {len(old)} ajoutés, {len(arc)} dans {os.path.basename(p)}', flush=True)


if __name__ == '__main__':
    main()
