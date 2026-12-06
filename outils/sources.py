"""Sources complémentaires de l'app, relevées plusieurs fois par jour (tâche GitHub « Sources complémentaires »).

Écrit dans en-ligne/ :
  marche.json      cotes Pinnacle (bookmaker de référence) de tous les sports, en probabilités sans marge ; + Kalshi (Premier League)
  blesses.json     blessés (Transfermarkt), blessés et suspendus (Sportsgambler), blessures NFL (nflverse)
  tennis-ta.json   classement Elo ATP et WTA par surface (Tennis Abstract)
  moneypuck.json   NHL : part des buts attendus (xG) par équipe (MoneyPuck)
Chaque source est indépendante : une source en panne n'empêche pas les autres ; un fichier n'est réécrit que si sa source a répondu.
Affichage seulement (« observation ») : rien ici ne change les chances calculées par l'app.
"""
import csv, gzip, html, io, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'en-ligne')
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36',
      'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8'}
pannes = []


def get(url, accept='*/*', timeout=40):
    req = urllib.request.Request(url, headers={**UA, 'Accept': accept, 'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        b = r.read()
        if r.headers.get('Content-Encoding') == 'gzip':
            b = gzip.decompress(b)
        return b.decode('utf-8', 'ignore')


def ecrire(nom, data):
    data = {'made': int(time.time()), **data}
    with open(os.path.join(OUT, nom), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{nom} : écrit')


def texte(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))).strip()


# ---------------- Pinnacle : 2 appels par sport (rencontres + cotes principales) ----------------
PIN = {29: 'soccer', 33: 'tennis', 4: 'basket', 19: 'hockey', 18: 'handball', 34: 'volley', 10: 'darts', 28: 'snooker', 27: 'rugby', 15: 'nfl'}


def dec(us):  # cote américaine -> décimale
    return round(1 + (us / 100 if us > 0 else 100 / -us), 3)


def sans_marge(cotes):
    inv = [1 / c for c in cotes]
    s = sum(inv)
    return [round(x / s, 4) for x in inv]


def pinnacle(seulement=None):
    base = 'https://guest.api.arcadia.pinnacle.com/0.1/sports/{}/{}'
    ev = []
    for sp, nom in PIN.items():
        if seulement and sp not in seulement:
            continue
        try:
            M = json.loads(get(base.format(sp, 'matchups?withSpecials=false'), 'application/json'))
            P = json.loads(get(base.format(sp, 'markets/straight?primaryOnly=true&withSpecials=false'), 'application/json'))
        except Exception as e:
            print('Pinnacle', nom, e)
            continue
        par = {}
        for m in P:
            if m.get('period') != 0 or m.get('isAlternate'):
                continue
            par.setdefault(m['matchupId'], []).append(m)
        for x in M:
            if x.get('type') != 'matchup' or x.get('parentId') or x.get('isLive'):  # parentId : variantes (jeux, corners…) écartées
                continue
            parts = {p['alignment']: p['name'] for p in x.get('participants', [])}
            if 'home' not in parts or 'away' not in parts:
                continue
            e = {'sp': nom, 'lg': x['league']['name'], 't': int(datetime.fromisoformat(x['startTime'].replace('Z', '+00:00')).timestamp() * 1000),
                 'h': parts['home'], 'a': parts['away']}
            for m in par.get(x['id'], []):
                pr = {p['designation']: p for p in m.get('prices', [])}
                if m['type'] == 'moneyline' and 'home' in pr and 'away' in pr:
                    keys = ['home', 'draw', 'away'] if 'draw' in pr else ['home', 'away']
                    c = [dec(pr[k]['price']) for k in keys]
                    e['ml'] = dict(zip([k[0] for k in keys], sans_marge(c)))
                    e['c'] = dict(zip([k[0] for k in keys], c))
                elif m['type'] == 'total' and 'over' in pr and 'under' in pr:
                    c = [dec(pr['over']['price']), dec(pr['under']['price'])]
                    e['tot'] = {'l': pr['over'].get('points'), 'o': sans_marge(c)[0]}
                elif m['type'] == 'spread' and 'home' in pr and 'away' in pr:
                    c = [dec(pr['home']['price']), dec(pr['away']['price'])]
                    e['hcp'] = {'l': pr['home'].get('points'), 'h': sans_marge(c)[0]}
            if 'ml' in e:
                ev.append(e)
        print(f'Pinnacle {nom} : {sum(1 for e in ev if e["sp"] == nom)} matchs')
    return ev


# Bourse Matchbook (API publique, sans compte) : prix entre parieurs, sans marge du bookmaker. Clé = numéro de sport Pinnacle.
# 1N2 (foot, hockey hors prolongation, rugby, handball) ou vainqueur (autres sports), comme le pari principal Winamax.
MB_SPORT = {29: '15', 33: '9', 4: '4', 19: '6', 18: '1326054153540017', 34: '1939998342510016', 10: '116', 28: '120', 27: '18', 15: '1'}
MB_1N2 = {29, 19, 27, 18}


def bourse(sp):
    """Juste prix de la bourse : milieu entre la cote pour parier et la cote pour contrer, seulement si l'écart est serré
    (marché liquide : total des probabilités ≤ 105 % côté parier et ≥ 95 % côté contrer). Même calcul que bourseLive du Worker."""
    fin = int((time.time() + 36 * 3600) * 1000)
    d = json.loads(get(f'https://api.matchbook.com/edge/rest/events?sport-ids={MB_SPORT[sp]}&states=open&per-page=500'
                       f'&include-prices=true&price-depth=1&market-types=one_x_two,money_line&before={fin}', 'application/json'))
    ev = []
    for e in d.get('events', []):
        if e.get('in-running-flag'):
            continue
        mk = [m for m in e.get('markets', []) if m.get('market-type') in ('one_x_two', 'money_line') and m.get('status') == 'open']
        mk.sort(key=lambda m: (m['market-type'] == 'one_x_two') != (sp in MB_1N2))
        if not mk or not (mk[0].get('back-overround') or 999) <= 105 or not (mk[0].get('lay-overround') or 0) >= 95:
            continue
        if ' vs ' in e['name']:
            h, _, a = e['name'].partition(' vs ')
        elif ' at ' in e['name']:  # sports américains : « extérieur at domicile »
            a, _, h = e['name'].partition(' at ')
        else:
            continue
        p, autres = {}, []
        for r in mk[0]['runners']:
            b = [x['odds'] for x in r.get('prices', []) if x['side'] == 'back']
            l = [x['odds'] for x in r.get('prices', []) if x['side'] == 'lay']
            if not b or not l:
                break
            v = (1 / b[0] + 1 / l[0]) / 2
            if r['name'].lower() == 'draw':
                p['d'] = v
            elif r['name'] == h:
                p['h'] = v
            elif r['name'] == a:
                p['a'] = v
            else:
                autres.append(v)
        else:
            for k in ('h', 'a'):  # noms différents de l'intitulé : ordre de la bourse (domicile puis extérieur)
                if k not in p and autres:
                    p[k] = autres.pop(0)
            if 'h' in p and 'a' in p and not autres:
                s = sum(p.values())
                lg = next((t['name'] for t in e.get('meta-tags', []) if t.get('type') == 'COMPETITION'), '')
                ev.append({'lg': lg, 't': int(datetime.fromisoformat(e['start'].replace('Z', '+00:00')).timestamp() * 1000),
                           'h': h, 'a': a, 'ml': {k: round(v / s, 4) for k, v in p.items()}, 'v': round(mk[0].get('volume') or 0)})
    return ev


def releve_bourse():
    """Tous les sports de la bourse dans en-ligne/bourse.json (secours de /api/bourse). Renvoie le nombre de matchs."""
    ev = []
    for sp, nom in PIN.items():
        try:
            ev += [{'sp': nom, **e} for e in bourse(sp)]
        except Exception as e:
            print('Bourse', nom, e)
    if ev:
        ecrire('bourse.json', {'ev': ev})
    print(f'Bourse Matchbook : {len(ev)} matchs')
    return len(ev)


def kalshi():
    out = []
    try:
        M = json.loads(get('https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXEPLGAME&status=open&limit=200', 'application/json'))
        ev = {}
        for m in M.get('markets', []):
            p = float(m.get('last_price_dollars') or m.get('yes_bid_dollars') or 0)
            if p > 0:
                ev.setdefault(m['event_ticker'], {})[m.get('yes_sub_title') or m.get('title')] = round(p, 3)
        out = [{'id': k, 'issues': v} for k, v in ev.items()]
        print(f'Kalshi : {len(out)} matchs')
    except Exception as e:
        print('Kalshi', e)
    return out


# ---------------- Blessés ----------------
TM = {'FR1': 'Ligue 1', 'FR2': 'Ligue 2', 'GB1': 'Premier League', 'ES1': 'Liga', 'IT1': 'Serie A', 'L1': 'Bundesliga', 'NL1': 'Eredivisie', 'PO1': 'Liga Portugal', 'BE1': 'Belgique', 'TR1': 'Turquie', 'SC1': 'Écosse'}


def transfermarkt():
    out = []
    for code, nom in TM.items():
        try:
            t = get(f'https://www.transfermarkt.fr/x/verletztespieler/wettbewerb/{code}')
        except Exception as e:
            print('Transfermarkt', nom, e)
            continue
        n = 0
        for r in re.split(r'<tr class="(?:odd|even)">', t)[1:]:
            joueur = re.search(r'class="hauptlink">\s*<a title="([^"]+)"', r)
            club = re.search(r'class="tiny_wappen"[^>]*title="([^"]+)"|<a title="([^"]+)" href="/[^"]+/startseite/verein/', r)
            if not joueur or not club:
                continue
            tds = re.findall(r'<td class="([^"]*)">(.*?)</td>', r, re.S)
            poste = texte((re.search(r'</tr>\s*<tr>\s*<td>(.*?)</td>', r, re.S) or [None, ''])[1])
            blessure = next((texte(v) for c, v in tds if c == 'links'), '')
            dates = [texte(v) for c, v in tds if c == 'zentriert' and re.search(r'\d', texte(v))]
            valeur = next((texte(v) for c, v in tds if c == 'rechts'), '')
            out.append({'lg': nom, 'eq': html.unescape(club.group(1) or club.group(2)), 'j': html.unescape(html.unescape(joueur.group(1))), 'poste': poste,
                        'quoi': blessure, 'retour': dates[-1] if dates else '', 'val': valeur, 'src': 'Transfermarkt'})
            n += 1
        print(f'Transfermarkt {nom} : {n}')
        time.sleep(2)  # discret : une page toutes les 2 s
    return out


SG = {'france-ligue-1': 'Ligue 1', 'france-ligue-2': 'Ligue 2', 'england-premier-league': 'Premier League', 'spain-la-liga': 'Liga', 'italy-serie-a': 'Serie A',
      'germany-bundesliga': 'Bundesliga', 'netherlands-eredivisie': 'Eredivisie', 'portugal-primeira-liga': 'Liga Portugal', 'belgium-pro-league': 'Belgique',
      'turkey-super-lig': 'Turquie', 'scottish-premiership': 'Écosse', 'uefa-champions-league': 'Ligue des champions', 'uefa-europa-league': 'Ligue Europa'}
SGT = lambda t: 'suspendu' if 'red' in t or 'yellow' in t or 'susp' in t else 'incertain' if 'question' in t or 'doubt' in t else 'blessé' if 'injur' in t else 'absent'


def sportsgambler():
    out = []
    for slug, nom in SG.items():
        try:
            t = get(f'https://www.sportsgambler.com/injuries/football/{slug}/')
        except Exception as e:
            print('Sportsgambler', nom, e)
            continue
        n = 0
        for bloc in re.split(r'<h3 class="injuries-title"', t)[1:]:
            eq = texte((re.search(r'>(.*?)</h3>', bloc, re.S) or [None, ''])[1])
            for r in re.findall(r'<div class="inj-container">(.*?)</div>', bloc, re.S):
                typ = (re.search(r'inj-type ([a-z-]+)', r) or [None, ''])[1]
                f = lambda c: texte((re.search(rf'class="{c}[^"]*">(.*?)</span>', r, re.S) or [None, ''])[1])
                j = f('inj-player')
                if not j or j == 'Name':
                    continue
                out.append({'lg': nom, 'eq': eq, 'j': j, 'poste': f('inj-position'), 'matchs': f('inj-game'), 'etat': SGT(typ),
                            'quoi': f('inj-info'), 'retour': f('inj-return').replace('-', '').strip(), 'src': 'Sportsgambler'})
                n += 1
        print(f'Sportsgambler {nom} : {n}')
        time.sleep(2)
    return out


def nfl():
    an = datetime.now().year if datetime.now().month >= 8 else datetime.now().year - 1
    try:
        t = get(f'https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_{an}.csv')
    except Exception as e:
        print('nflverse', e)
        return []
    rows = list(csv.DictReader(io.StringIO(t)))
    if not rows:
        return []
    sem = max(int(r['week'] or 0) for r in rows)
    out = [{'eq': r['team'], 'j': r['full_name'], 'poste': r['position'], 'etat': r.get('report_status') or r.get('practice_status') or '',
            'quoi': r.get('report_primary_injury') or r.get('practice_primary_injury') or '', 'sem': sem} for r in rows if int(r['week'] or 0) == sem and (r.get('report_status') or '').strip()]
    print(f'nflverse semaine {sem} : {len(out)}')
    return out


# ---------------- Tennis Abstract (Elo) et MoneyPuck (NHL) ----------------
def tennis_abstract():
    res = {}
    for tour in ('atp', 'wta'):
        try:
            t = get(f'https://tennisabstract.com/reports/{tour}_elo_ratings.html')
        except Exception as e:
            print('Tennis Abstract', tour, e)
            continue
        L = []
        for r in re.findall(r'<tr>(.*?)</tr>', t, re.S):
            c = [texte(x) for x in re.findall(r'<td[^>]*>(.*?)</td>', r, re.S)]
            if len(c) < 10 or not c[0].isdigit():
                continue
            num = lambda s: float(s) if re.fullmatch(r'[\d.]+', s or '') else None
            # rang, joueur, âge, Elo, rang dur, Elo dur, rang terre, Elo terre, rang gazon, Elo gazon, ...
            # colonnes : rang, joueur, âge, Elo, (vide), rang dur, Elo dur, rang terre, Elo terre, rang gazon, Elo gazon, …
            L.append({'n': c[1], 'elo': num(c[3]), 'dur': num(c[6]), 'terre': num(c[8]), 'gazon': num(c[10])})
        if L:
            res[tour] = L
            print(f'Tennis Abstract {tour} : {len(L)} joueurs')
    return res


def moneypuck():
    an = datetime.now().year if datetime.now().month >= 9 else datetime.now().year - 1
    for a in (an, an - 1):
        try:
            t = get(f'https://moneypuck.com/moneypuck/playerData/seasonSummary/{a}/regular/teams.csv')
        except Exception as e:
            print('MoneyPuck', a, e)
            continue
        eq = {}
        for r in csv.DictReader(io.StringIO(t)):
            if r.get('situation') == 'all':
                eq[r['team']] = {'xg': round(float(r['xGoalsPercentage']), 3), 'mj': int(float(r['games_played'])), 'nom': r.get('name')}
        if eq:
            print(f'MoneyPuck {a} : {len(eq)} équipes')
            return {'saison': a, 'eq': eq}
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    # Transfermarkt refuse les serveurs de GitHub : le téléphone (adresse française) lance « --tm » et publie blesses-tm.json
    if '--tm' in sys.argv:
        tm = transfermarkt()
        if not tm:
            print('PANNES : Transfermarkt'); sys.exit(2)
        ecrire('blesses-tm.json', {'tm': tm}); return
    # bourse Matchbook : refuse les serveurs Cloudflare (429) ; relevé publié par le PC (toutes les heures) et ici (toutes les 3 h)
    bx = releve_bourse()
    if '--bourse' in sys.argv:
        if not bx:
            print('PANNES : bourse Matchbook'); sys.exit(2)
        return
    ev = pinnacle()
    if ev:
        ecrire('marche.json', {'ev': ev, 'kalshi': kalshi()})
    else:
        pannes.append('Pinnacle')
    b = {'sg': sportsgambler(), 'nfl': nfl()}
    tm = transfermarkt()
    if tm:  # rarement depuis GitHub (bloqué) ; sinon c'est le téléphone qui s'en charge
        ecrire('blesses-tm.json', {'tm': tm})
    if b['sg']:
        ecrire('blesses.json', b)
    else:
        pannes.append('Blessés (Transfermarkt et Sportsgambler)')
    ta = tennis_abstract()
    if ta:
        ecrire('tennis-ta.json', ta)
    else:
        pannes.append('Tennis Abstract')
    mp = moneypuck()
    if mp:
        ecrire('moneypuck.json', mp)
    else:
        pannes.append('MoneyPuck')
    if pannes:
        print('PANNES : ' + ', '.join(pannes))
        sys.exit(2)


if __name__ == '__main__':
    main()
