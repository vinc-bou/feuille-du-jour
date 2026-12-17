"""Petit serveur local de la Feuille du jour.

- Sert les fichiers de l'app sur http://localhost:8765
- Récupère les données ouvertes que le navigateur ne peut pas lire directement :
    /api/ping                       -> "ok"
    /api/fd?code=F1&season=2627     -> CSV football-data.co.uk (xG, arbitres, cotes moyennes)
    /api/fd-fixtures                -> CSV des prochains matchs avec cotes moyennes
    /api/euro?kind=results&code=E2026 -> Euroligue (E) / EuroCup (U), calendrier ou résultats
    /api/tm                         -> résumé Transfermarkt (clubs, matchs, joueurs contre leurs anciens clubs)
Aucune dépendance : Python 3 standard uniquement.
"""
import csv
import gzip
import io
import json
import os
import posixpath
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

from surveillance import Watcher

ROOT = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(ROOT, 'cache')
os.makedirs(CACHE, exist_ok=True)
RESULTS = os.path.join(ROOT, os.environ.get('FEUILLE_RESULTATS', 'resultats'))  # « en-ligne » pour la version GitHub
os.makedirs(RESULTS, exist_ok=True)
WATCHER = None
PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else int(os.environ.get('FEUILLE_PORT', '8765'))
FD = 'https://www.football-data.co.uk'
TM = 'https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data'
UA = {'User-Agent': 'feuille-du-jour/1.0 (usage personnel)'}
# Compétitions utilisées pour relier les clubs Transfermarkt aux équipes de l'app
TM_COMPS = {'FR1', 'GB1', 'ES1', 'IT1', 'L1', 'PO1', 'NL1', 'BE1', 'TR1', 'SC1', 'GR1', 'A1', 'DK1', 'CL', 'EL', 'UCOL',
            'FAC', 'CDR', 'CIT', 'DFB', 'MLS1', 'BRA1', 'ARG1', 'MEX1', 'SA1'}


def download(url, path, ttl):
    """Télécharge url vers path si absent ou plus vieux que ttl secondes."""
    if os.path.exists(path) and (ttl is None or time.time() - os.path.getmtime(path) < ttl):
        return path
    req = urllib.request.Request(url, headers=UA)
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
    except Exception as e:
        print(f'[téléchargement] ÉCHEC {url} après {time.time() - t0:.0f} s : {e}', flush=True)
        if os.path.exists(path):  # une copie plus ancienne vaut mieux que rien
            return path
        raise
    print(f'[téléchargement] {url} : {len(data) // 1024} Ko en {time.time() - t0:.1f} s', flush=True)
    with open(path + '.tmp', 'wb') as f:
        f.write(data)
    os.replace(path + '.tmp', path)
    return path


def read_gz_csv(name):
    path = download(f'{TM}/{name}.csv.gz', os.path.join(CACHE, f'tm_{name}.csv.gz'), None)
    with gzip.open(path, 'rt', encoding='utf-8', errors='replace', newline='') as f:
        yield from csv.DictReader(f)


def build_tm():
    """Résumé compact : matchs (pour relier les clubs) + bilan des joueurs contre leurs anciens clubs."""
    out = os.path.join(CACHE, 'tm_summary.json')
    if os.path.exists(out):
        return out
    print('Transfermarkt : préparation du résumé (une seule fois, ~1 minute)…', flush=True)
    games = {}
    game_rows = []
    for g in read_gz_csv('games'):
        if g.get('competition_type') == 'national_team_competition' or not g['date'] or g['date'] < '2019-07-01':
            continue
        try:
            hg, ag = int(float(g['home_club_goals'])), int(float(g['away_club_goals']))
        except ValueError:
            continue
        games[g['game_id']] = (g['home_club_id'], g['away_club_id'], g['date'])
        if g['competition_id'] in TM_COMPS:
            game_rows.append([g['date'], g['competition_id'], g['home_club_id'], g['away_club_id'], hg, ag])
    clubs = {c['club_id']: c['name'] for c in read_gz_csv('clubs')}
    # Bilan de chaque joueur contre chaque adversaire, et clubs fréquentés
    stats = {}   # player -> {opp: [matchs, buts, passes]}
    played = {}  # player -> {club: dernière date}
    for a in read_gz_csv('appearances'):
        g = games.get(a['game_id'])
        if not g:
            continue
        pid, club = a['player_id'], a['player_club_id']
        opp = g[1] if club == g[0] else g[0]
        p = played.setdefault(pid, {})
        if a['date'] > p.get(club, ''):
            p[club] = a['date']
        s = stats.setdefault(pid, {}).setdefault(opp, [0, 0, 0])
        s[0] += 1
        s[1] += int(a['goals'] or 0)
        s[2] += int(a['assists'] or 0)
    players = {}
    for p in read_gz_csv('players'):
        pid = p['player_id']
        if pid not in played or (p['last_season'] or '0') < '2024':
            continue
        cur = p['current_club_id']
        past = [c for c in played[pid] if c != cur]
        if not past:
            continue
        vs = {c: stats[pid][c] for c in past if c in stats.get(pid, {})}
        # buts/passes contre d'anciens clubs (joués après les avoir quittés ou non : bilan global)
        players[pid] = {'n': p['name'], 'cur': cur, 'past': past, 'vs': vs}
    data = {'snapshot': max(r[0] for r in game_rows), 'clubs': clubs, 'games': game_rows, 'players': players}
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('Transfermarkt : résumé prêt.', flush=True)
    return out


# ---------------------------------------------------------------- NHL (mêmes réponses que le Worker en ligne)
NHL = 'https://api-web.nhle.com/v1'
NHL_POS = {'g': {'C': 0.24, 'L': 0.24, 'R': 0.24, 'D': 0.07}, 'p': {'C': 0.62, 'L': 0.55, 'R': 0.55, 'D': 0.38}, 's': {'C': 2.2, 'L': 2.3, 'R': 2.3, 'D': 1.6}}
NHL_CAL = {'goal': (0.85, -0.2), 'point': (1, 0), 's2': (0.9, -0.1), 's3': (0.85, -0.2)}


def nhl_get(path):
    try:
        req = urllib.request.Request(NHL + path, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode('utf-8'))
    except Exception:
        return None


def nhl_matches(date):
    import datetime
    prev = (datetime.date.fromisoformat(date) - datetime.timedelta(days=1)).isoformat()
    out = {}
    for day in (prev, date):
        j = nhl_get(f'/score/{day}') or {}
        for g in j.get('games') or []:
            t = g.get('startTimeUTC')
            if not t:
                continue
            loc = datetime.datetime.fromisoformat(t.replace('Z', '+00:00')).astimezone().date().isoformat()
            if loc != date:
                continue
            side = lambda k: {'name': ((g.get(k) or {}).get('name') or {}).get('default') or (g.get(k) or {}).get('abbrev'),
                              'abbrev': (g.get(k) or {}).get('abbrev'), 'score': (g.get(k) or {}).get('score')}
            out[g['id']] = {'id': g['id'], 'date': t, 'status': g.get('gameState'), 'home': side('homeTeam'), 'away': side('awayTeam')}
    return {'source': 'NHL', 'date': date, 'matches': sorted(out.values(), key=lambda m: m['date'])}


def nhl_boxscore(gid):
    d = nhl_get(f'/gamecenter/{gid}/boxscore') or {}
    teams = d.get('playerByGameStats') or {}
    sk = []
    for side in ('homeTeam', 'awayTeam'):
        for grp in ('forwards', 'defense'):
            for p in (teams.get(side) or {}).get(grp) or []:
                sk.append({'id': p.get('playerId'), 'name': (p.get('name') or {}).get('default'), 'team': (d.get(side) or {}).get('abbrev'),
                           'goals': p.get('goals'), 'assists': p.get('assists'), 'shotsOnGoal': p.get('sog'), 'timeOnIce': p.get('toi')})
    return {'source': 'NHL', 'id': d.get('id'), 'date': d.get('gameDate'), 'status': d.get('gameState'), 'skaters': sk}


def nhl_props(h, a):
    import math
    y = time.localtime().tm_year if time.localtime().tm_mon >= 9 else time.localtime().tm_year - 1
    cur, prev, endp = f'{y}{y + 1}', f'{y - 1}{y}', f'{y}-04-15'
    ch, ca, ph, pa, st = (nhl_get(f'/club-stats/{h}/{cur}/2'), nhl_get(f'/club-stats/{a}/{cur}/2'), nhl_get(f'/club-stats/{h}/{prev}/2'),
                          nhl_get(f'/club-stats/{a}/{prev}/2'), nhl_get(f'/standings/{endp}'))
    if not ch or not ca:
        return None
    ga = {t['teamAbbrev']['default']: t['goalAgainst'] / max(1, t['gamesPlayed']) for t in (st or {}).get('standings', [])}
    lga = sum(ga.values()) / len(ga) if ga else 3

    def cal(p, ab):
        q = min(0.995, max(0.005, p))
        return 1 / (1 + math.exp(-(ab[0] * math.log(q / (1 - q)) + ab[1])))

    def atleast(l, k):
        return 1 - sum(math.exp(-l) * l ** i / math.factorial(i) for i in range(k))

    def side(c, pv, opp, ab):
        pv = {p['playerId']: p for p in (pv or {}).get('skaters', [])}
        of = 1 + 0.5 * (ga.get(opp, lga) / lga - 1)
        out = []
        for p in c.get('skaters', []):
            if p['gamesPlayed'] < 3:
                continue
            q = pv.get(p['playerId'])
            pos = p['positionCode'] if p['positionCode'] in NHL_POS['g'] else 'C'
            prior = lambda k, d: q[k] / q['gamesPlayed'] if q and q['gamesPlayed'] >= 20 else d
            rate = lambda k, K, d: (p[k] + K * prior(k, d)) / (p['gamesPlayed'] + K)
            lg, lp, ls = rate('goals', 12, NHL_POS['g'][pos]) * of, rate('points', 10, NHL_POS['p'][pos]) * of, rate('shots', 6, NHL_POS['s'][pos])
            out.append({'id': p['playerId'], 'n': p['firstName']['default'] + ' ' + p['lastName']['default'], 'team': ab, 'pos': pos, 'gp': p['gamesPlayed'],
                        'g': p['goals'], 'a': p['assists'], 'pts': p['points'], 'sh': p['shots'], 'toi': round((p.get('avgTimeOnIcePerGame') or 0) / 60, 1),
                        'img': p.get('headshot'), 'goal': round(cal(1 - math.exp(-lg), NHL_CAL['goal']), 4), 'point': round(cal(1 - math.exp(-lp), NHL_CAL['point']), 4),
                        's2': round(cal(atleast(ls, 2), NHL_CAL['s2']), 4), 's3': round(cal(atleast(ls, 3), NHL_CAL['s3']), 4)})
        return sorted(out, key=lambda x: -x['point'])[:12]
    return {'home': side(ch, ph, a, h), 'away': side(ca, pa, h, a), 'at': int(time.time() * 1000)}


def journal_sf(ligne):
    """Journal du relais StreamFlow : cache/sf-relais.log (une ligne par clic)."""
    try:
        with open(os.path.join(CACHE, 'sf-relais.log'), 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S') + ' ' + ligne + '\n')
    except Exception:
        pass


def demarrer_streamflow(delai=45):
    """Lance StreamFlow (vbs) s'il n'est pas joignable, et attend port.txt.

    Retourne True quand StreamFlow repond (ou repond enfin), False sinon.
    """
    import subprocess
    candidates = [
        os.path.join(os.path.expanduser('~'), 'Downloads', 'StreamFlow_Desktop_1.0', 'StreamFlow_Desktop', 'LANCER_STREAMFLOW_SANS_CONSOLE.vbs'),
    ]
    vbs = next((p for p in candidates if os.path.exists(p)), None)
    if vbs:
        try:
            subprocess.Popen(['wscript.exe', vbs], close_fds=True)
        except Exception:
            pass
    fin = time.time() + delai
    while time.time() < fin:
        time.sleep(3)
        dd = os.path.join(os.environ.get('FEUILLE_STREAMFLOW_DATA') or os.path.join(os.environ.get('LOCALAPPDATA') or os.path.expanduser('~'), 'StreamFlow'))
        try:
            with open(os.path.join(dd, 'port.txt'), encoding='ascii') as f:
                port = int(f.read().strip())
            with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=5) as r:
                if r.status == 200:
                    return True
        except Exception:
            continue
    return False


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, fmt, *args):
        pass

    def send_body(self, body, ctype, code=200):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def same_origin(self):
        """Écriture seulement depuis l'app elle-même : une page web ouverte ailleurs ne peut pas modifier les résultats."""
        o = self.headers.get('Origin') or ''
        return not o or o in (f'http://localhost:{PORT}', f'http://127.0.0.1:{PORT}')

    def do_POST(self):
        u = urlparse(self.path)
        if not self.same_origin():
            return self.send_body(b'interdit', 'text/plain', 403)
        n = int(self.headers.get('Content-Length') or 0)
        if n > 50_000_000:
            return self.send_body(b'trop gros', 'text/plain', 413)
        body = self.rfile.read(n)
        if u.path == '/api/save-analysis':
            try:
                data = json.loads(body.decode('utf-8'))
                key = str(data['W']['key'])
                if not re.fullmatch(r'\d{8}', key):
                    raise ValueError('clé')
            except Exception:
                return self.send_body(b'json invalide', 'text/plain', 400)
            for name in (f'{key}.json', 'dernier.json'):
                tmp = os.path.join(RESULTS, name + '.tmp')
                with open(tmp, 'wb') as f:
                    f.write(body)
                os.replace(tmp, os.path.join(RESULTS, name))
            return self.send_body(b'ok', 'text/plain')
        if u.path == '/api/auto-error':
            with open(os.path.join(RESULTS, 'erreur-auto.txt'), 'wb') as f:
                f.write(body[:100000])
            return self.send_body(b'ok', 'text/plain')
        return self.send_body(b'inconnu', 'text/plain', 404)

    def do_GET(self):
        u = urlparse(self.path)
        if not u.path.startswith('/api/'):
            # chemin DÉCODÉ (« /ca%63he/ » = « /cache/ ») : dossiers privés, code, clés et sessions jamais servis
            from urllib.parse import unquote
            path = posixpath.normpath(unquote(u.path)).lower()
            if (path.startswith(('/cache', '/resultats', '/profil-auto', '/.git', '/.claude')) or path.endswith(('.py', '.session', '.session-journal', '.bat'))
                    or os.path.basename(path) in ('telegram.txt', 'jeton-canal.txt', 'ntfy.txt', 'abonnement-ntfy.txt') or os.path.basename(path).startswith('cle-')):
                return self.send_body(b'interdit', 'text/plain', 403)
            return super().do_GET()
        q = parse_qs(u.query)
        try:
            if u.path == '/api/ping':
                return self.send_body(b'ok', 'text/plain')
            if u.path == '/api/stop' and os.environ.get('FEUILLE_CLOUD'):
                self.send_body(b'ok', 'text/plain')
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            if u.path == '/api/espn':
                # Relais vers l'API publique ESPN (utilisé par l'analyse automatique : ESPN refuse les navigateurs invisibles)
                target = q.get('u', [''])[0]
                if not target.startswith(('/apis/site/v2/sports/', '/apis/v2/sports/')) or '..' in target:
                    return self.send_body(b'interdit', 'text/plain', 403)
                req = urllib.request.Request('https://site.api.espn.com' + target, headers={**UA, 'Accept-Encoding': 'identity'})
                try:
                    with urllib.request.urlopen(req, timeout=20) as r:
                        return self.send_body(r.read(), 'application/json; charset=utf-8')
                except urllib.error.HTTPError as e:
                    return self.send_body(b'{}', 'application/json', e.code)
                except Exception:  # ESPN ne répond pas : on répond vite pour que l'analyse continue
                    return self.send_body(b'{}', 'application/json', 504)
            if u.path == '/api/marche':
                day = q.get('day', [''])[0]
                p = os.path.join(CACHE, 'api', f'{day}.json')
                if not re.fullmatch(r'\d{8}', day) or not os.path.exists(p):
                    return self.send_body(b'aucune', 'text/plain', 404)
                return self.send_body(open(p, 'rb').read(), 'application/json; charset=utf-8')
            if u.path == '/api/scores-api':
                p = os.path.join(RESULTS, 'scores-api.json')
                if not os.path.exists(p):
                    return self.send_body(b'aucun', 'text/plain', 404)
                return self.send_body(open(p, 'rb').read(), 'application/json; charset=utf-8')
            if u.path == '/api/last-analysis':
                p = os.path.join(RESULTS, 'dernier.json')
                if not os.path.exists(p):
                    return self.send_body(b'aucune', 'text/plain', 404)
                return self.send_body(open(p, 'rb').read(), 'application/json; charset=utf-8')
            if u.path == '/api/compos':
                body = json.dumps(WATCHER.compos() if WATCHER else [], ensure_ascii=False).encode('utf-8')
                return self.send_body(body, 'application/json; charset=utf-8')
            if u.path == '/api/alerts':
                body = json.dumps(WATCHER.alerts() if WATCHER else [], ensure_ascii=False).encode('utf-8')
                return self.send_body(body, 'application/json; charset=utf-8')
            if u.path == '/api/fd':
                code, season = q.get('code', [''])[0], q.get('season', [''])[0]
                if not re.fullmatch(r'[A-Z]{1,3}\d?', code) or not re.fullmatch(r'\d{4}', season):
                    return self.send_body(b'parametres', 'text/plain', 400)
                now = time.localtime()
                cur = f'{now.tm_year % 100:02d}{(now.tm_year + 1) % 100:02d}' if now.tm_mon >= 7 else f'{(now.tm_year - 1) % 100:02d}{now.tm_year % 100:02d}'
                ttl = 6 * 3600 if season == cur else None
                path = download(f'{FD}/mmz4281/{season}/{code}.csv', os.path.join(CACHE, f'fd_{code}_{season}.csv'), ttl)
                return self.send_body(open(path, 'rb').read(), 'text/csv; charset=utf-8')
            if u.path == '/api/fpl':  # état des joueurs de Premier League (Fantasy Premier League)
                req = urllib.request.Request('https://fantasy.premierleague.com/api/bootstrap-static/', headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(req, timeout=40) as r:
                    return self.send_body(r.read(), 'application/json; charset=utf-8')
            if u.path == '/api/pin':  # Pinnacle en direct : juste prix (même calcul que le Worker et outils/sources.py)
                sp = int(q.get('sp', ['0'])[0] or 0)
                if sp not in (29, 33, 4, 19, 18, 34, 10, 28, 27, 15):
                    return self.send_body(b'sport', 'text/plain', 400)
                sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'outils'))
                import sources as _src
                ev = [{k: v for k, v in e.items() if k in ('lg', 't', 'h', 'a', 'ml', 'c')} for e in _src.pinnacle({sp})]
                return self.send_body(json.dumps({'made': int(time.time()), 'ev': ev}, ensure_ascii=False).encode('utf-8'), 'application/json; charset=utf-8')
            if u.path == '/api/bourse':  # bourse Matchbook en direct (même calcul que le Worker)
                sp = int(q.get('sp', ['0'])[0] or 0)
                sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'outils'))
                import sources as _src
                if sp not in _src.MB_SPORT:
                    return self.send_body(b'sport', 'text/plain', 400)
                try:
                    ev = _src.bourse(sp)
                except Exception:
                    ev = []
                return self.send_body(json.dumps({'made': int(time.time()), 'ev': ev}, ensure_ascii=False).encode('utf-8'), 'application/json; charset=utf-8')
            if u.path == '/api/fm':  # relais FotMob (fiches équipes et joueurs)
                path = q.get('u', [''])[0]
                if not re.fullmatch(r'data/(search/suggest\?term=[^&]{1,60}|playerData\?id=\d{1,9}|teams\?id=\d{1,9}|leagues\?id=\d{1,9}|matchDetails\?matchId=\d{1,9})', path):
                    return self.send_body(b'parametres', 'text/plain', 400)
                # FotMob a fermé son API (401, interdite aux programmes par son robots.txt) : on lit ses PAGES publiques,
                # rendues telles quelles en texte ; l'app en tire les données. Seule la recherche passe encore par l'API.
                term = path.split('term=', 1)
                if len(term) == 2:
                    url, kind = 'https://www.fotmob.com/api/' + term[0] + 'term=' + urllib.parse.quote(urllib.parse.unquote(term[1])), 'application/json; charset=utf-8'
                else:
                    m = re.fullmatch(r'data/(\w+)\?\w+=(\d+)', path)
                    page = {'playerData': 'players/{}/x', 'teams': 'teams/{}/overview/x', 'leagues': 'leagues/{}/overview/x', 'matchDetails': 'match/{}'}[m.group(1)]
                    url, kind = 'https://www.fotmob.com/' + page.format(m.group(2)), 'text/plain; charset=utf-8'
                req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(req, timeout=40) as r:
                    return self.send_body(r.read(), kind)
            if u.path in ('/api/nhl/matches', '/api/nhl/boxscore', '/api/nhl/props'):
                if u.path == '/api/nhl/matches':
                    dt = q.get('date', [''])[0]
                    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', dt):
                        return self.send_body(b'{"err":"date"}', 'application/json', 400)
                    res = nhl_matches(dt)
                elif u.path == '/api/nhl/boxscore':
                    gid = q.get('id', [''])[0]
                    if not re.fullmatch(r'20\d{2}0[1-4]\d{4}', gid):
                        return self.send_body(b'{"err":"id"}', 'application/json', 400)
                    res = nhl_boxscore(gid)
                else:
                    h, a = q.get('h', [''])[0], q.get('a', [''])[0]
                    if not (re.fullmatch(r'[A-Z]{3}', h) and re.fullmatch(r'[A-Z]{3}', a)):
                        return self.send_body(b'{"err":"equipes"}', 'application/json', 400)
                    res = nhl_props(h, a)
                    if res is None:
                        return self.send_body('{"err":"Statistiques NHL indisponibles."}'.encode(), 'application/json', 502)
                return self.send_body(json.dumps(res).encode('utf-8'), 'application/json; charset=utf-8')
            if u.path == '/api/fs':  # relais des résultats Flashscore (tous sports)
                sp, off, st = q.get('sp', [''])[0], q.get('off', ['0'])[0], q.get('st', [''])[0]
                hh, su = q.get('hh', [''])[0], q.get('su', [''])[0]
                if su and not re.fullmatch(r'[A-Za-z0-9]{8}', su):
                    return self.send_body(b'parametres', 'text/plain', 400)
                if not re.fullmatch(r'1|3|4|5|7|8|12|14|15', sp) or not re.fullmatch(r'-?[0-7]', off) or (st and not re.fullmatch(r'[A-Za-z0-9]{8}', st)) or (hh and not re.fullmatch(r'[A-Za-z0-9]{8}', hh)):
                    return self.send_body(b'parametres', 'text/plain', 400)
                feed = f'df_sui_{sp}_{su}' if su else f'df_st_{sp}_{st}' if st else f'df_hh_{sp}_{hh}' if hh else f'f_{sp}_{off}_1_en_1'  # hh = derniers matchs des deux équipes  # st = statistiques d'un match (corners, cartons)
                req = urllib.request.Request(f'https://www.flashscore.com/x/feed/{feed}', headers={'User-Agent': 'Mozilla/5.0', 'x-fsign': 'SW9D1eZo'})
                with urllib.request.urlopen(req, timeout=40) as r:
                    return self.send_body(r.read(), 'text/plain; charset=utf-8')
            if u.path == '/api/sf/play':  # « regarder cette chaîne » : relais vers StreamFlow (appli IPTV locale)
                nom = q.get('channel', [''])[0].strip()[:60]
                ui = q.get('ui', ['0'])[0] == '1'  # page HTML (ouverture depuis l'app déployée)
                journal_sf(f"clic canal={nom!r} ui={int(ui)}")

                def envoi(dico, code=200):
                    if ui:
                        ok = bool(dico.get('ok'))
                        from html import escape
                        msg = escape(str(dico.get('channel') or dico.get('error') or ''))
                        proches = dico.get('proches') or []
                        html = ('<!doctype html><html lang="fr"><meta charset="utf-8">'
                                '<title>StreamFlow</title>'
                                '<body style="font-family:system-ui,Segoe UI,sans-serif;background:#141518;color:#f2ede3;'
                                'display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">'
                                '<div><div style="font-size:46px">%s</div>'
                                '<p style="font-size:19px;margin:14px 0 6px">%s</p>%s'
                                '<p style="opacity:.55;font-size:13px">Cet onglet se ferme tout seul.</p>'
                                '<script>setTimeout(function(){try{window.close()}catch(e){}},3000)</script></div></body>') % (
                                    '▶' if ok else '⚠️', msg,
                                    ('<p style="opacity:.7;font-size:14px">Proches : ' + ', '.join(escape(str(item)) for item in proches) + '</p>') if proches else '')
                        return self.send_body(html.encode('utf-8'), 'text/html; charset=utf-8', code)
                    return self.send_body(json.dumps(dico).encode('utf-8'), 'application/json; charset=utf-8', code)

                def _dejson(corps):
                    try:
                        return json.loads(corps.decode('utf-8', 'replace'))
                    except Exception:
                        return {'ok': False, 'error': 'Réponse illisible de StreamFlow'}

                if not nom:
                    return envoi({'ok': False, 'error': "Parametre 'channel' requis"}, 400)
                dd = os.environ.get('FEUILLE_STREAMFLOW_DATA') or os.path.join(
                    os.environ.get('LOCALAPPDATA') or os.path.expanduser('~'), 'StreamFlow')

                def streamflow_request():
                    with open(os.path.join(dd, 'port.txt'), encoding='ascii') as f:
                        port = int(f.read().strip())
                    with open(os.path.join(dd, 'token.txt'), encoding='ascii') as f:
                        token = f.read().strip()
                    if not 1 <= port <= 65535 or not re.fullmatch(r'[0-9a-f]{32}', token):
                        raise ValueError('Configuration StreamFlow invalide')
                    values = {'channel': nom, 'token': token}
                    for key, limit in [('home', 120), ('away', 120), ('day', 10), ('region', 2)]:
                        value = q.get(key, [''])[0].strip()
                        if value and len(value) <= limit:
                            values[key] = value
                    url = f'http://127.0.0.1:{port}/api/play?' + urllib.parse.urlencode(values)
                    return port, urllib.request.Request(url, headers={'User-Agent': 'analyste-relais'})

                try:
                    port, req = streamflow_request()
                except (OSError, ValueError):
                    port, req = None, None
                try:
                    if req is None:
                        raise ConnectionError('StreamFlow hors ligne')
                    with urllib.request.urlopen(req, timeout=150) as r:
                        corps = r.read()
                        journal_sf(f"reponse {r.status} port={port} corps={corps[:200]!r}")
                        return envoi(_dejson(corps))
                except urllib.error.HTTPError as e2:
                    try:
                        corps = e2.read()
                    except Exception:
                        corps = b'{"ok":false}'
                    journal_sf(f"erreur HTTP {e2.code} port={port} corps={corps[:200]!r}")
                    return envoi(_dejson(corps), e2.code)
                except Exception as exc:
                    journal_sf(f"port {port} muet ({type(exc).__name__}) : demarrage auto")
                if not demarrer_streamflow():
                    journal_sf("demarrage auto echoue (2e)")
                    return envoi({'ok': False, 'error': 'StreamFlow ne démarre pas : lance-le, puis reclique la chaîne'}, 502)
                journal_sf("demarrage auto ok (2e)")
                port, req = streamflow_request()
                def _relais():
                    with urllib.request.urlopen(req, timeout=150) as r:
                        return r.read(), r.getcode()

                # Le 409 « profil non connecte » est normal juste apres le
                # demarrage : la page se charge et reconnecte le dernier profil
                # en tache de fond. On laisse jusqu'a 60 s avant d'abandonner.
                for tentative in range(13):
                    try:
                        corps, code = _relais()
                        journal_sf(f"reponse (apres demarrage) {code} corps={corps[:200]!r}")
                        return envoi(_dejson(corps), code)
                    except urllib.error.HTTPError as e2:
                        corps = b'{"ok":false}'
                        try:
                            corps = e2.read()
                        except Exception:
                            pass
                        if e2.code == 409 and tentative < 12:
                            time.sleep(5)
                            continue
                        journal_sf(f"erreur HTTP (apres demarrage) {e2.code} corps={corps[:200]!r}")
                        return envoi(_dejson(corps), e2.code)
                    except Exception as exc:
                        if tentative < 12:
                            time.sleep(5)
                            continue
                        journal_sf(f"port muet (apres demarrage) : {type(exc).__name__}")
                        return envoi({'ok': False, 'error': 'StreamFlow ne répond pas après démarrage'}, 502)
            if u.path == '/api/euro':
                kind, code = q.get('kind', [''])[0], q.get('code', [''])[0]
                if kind not in ('schedules', 'results') or not re.fullmatch(r'[EU]\d{4}', code):
                    return self.send_body(b'parametres', 'text/plain', 400)
                y = time.localtime()
                cur_year = y.tm_year if y.tm_mon >= 8 else y.tm_year - 1
                ttl = 1800 if int(code[1:]) >= cur_year else None
                path = download(f'https://api-live.euroleague.net/v1/{kind}?seasonCode={code}', os.path.join(CACHE, f'eu_{kind}_{code}.xml'), ttl)
                return self.send_body(open(path, 'rb').read(), 'text/xml; charset=utf-8')
            if u.path == '/api/fd-fixtures':
                path = download(f'{FD}/fixtures.csv', os.path.join(CACHE, 'fd_fixtures.csv'), 3600)
                return self.send_body(open(path, 'rb').read(), 'text/csv; charset=utf-8')
            if u.path == '/api/tm':
                path = build_tm()
                return self.send_body(open(path, 'rb').read(), 'application/json; charset=utf-8')
        except Exception as e:  # source indisponible : l'app continue sans
            return self.send_body(str(e).encode('utf-8', 'replace'), 'text/plain', 502)
        return self.send_body(b'inconnu', 'text/plain', 404)


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--prepare':
        build_tm()
        sys.exit(0)
    class Server(ThreadingHTTPServer):
        allow_reuse_address = False  # sous Windows, évite que deux serveurs partagent le même port
    try:
        srv = Server(('127.0.0.1', PORT), Handler)
    except OSError:
        print(f"Le port {PORT} est déjà utilisé : l'app est sans doute déjà ouverte (http://localhost:{PORT}).", flush=True)
        sys.exit(1)
    WATCHER = Watcher(ROOT)
    if not os.environ.get('FEUILLE_CLOUD'):  # en ligne, la surveillance a sa propre automatisation (toutes les 15 min)
        WATCHER.start()
    print(f'L’Analyste : http://localhost:{PORT}  (fermez cette fenêtre pour arrêter)', flush=True)
    srv.serve_forever()
