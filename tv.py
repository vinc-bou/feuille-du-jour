"""Chaînes TV des matchs de foot du jour -> en-ligne/tv.json (lu par l'app).

- Chaîne(s) française(s) : page « live » de Foot Mercato (programme du jour, match par match ; robots.txt l'autorise).
- Deux autres chaînes : TheSportsDB (clé gratuite), en priorité le pays de la compétition.
Une seule lecture par nuit, avec des pauses entre les requêtes pour ne pas surcharger les sites.
"""
import difflib
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.error
import urllib.request
from datetime import datetime

ROOT = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(ROOT, os.environ.get('FEUILLE_RESULTATS', 'en-ligne'))
UA = {'User-Agent': 'Mozilla/5.0 (L-Analyste, usage personnel)'}
TSDB = 'https://www.thesportsdb.com/api/v1/json/123'
# pays de la compétition (code de ligue ESPN) pour choisir la chaîne étrangère
LG_COUNTRY = {'eng': 'United Kingdom', 'sco': 'United Kingdom', 'esp': 'Spain', 'ita': 'Italy', 'ger': 'Germany', 'fra': 'France',
              'por': 'Portugal', 'ned': 'Netherlands', 'bel': 'Belgium', 'tur': 'Turkey', 'usa': 'United States', 'mex': 'Mexico',
              'bra': 'Brazil', 'arg': 'Argentina', 'aut': 'Austria', 'sui': 'Switzerland', 'gre': 'Greece', 'den': 'Denmark',
              'swe': 'Sweden', 'nor': 'Norway', 'ksa': 'Saudi Arabia', 'jpn': 'Japan'}
# autres pays proposés par Winamax (ordre de préférence quand le pays de la compétition n'a rien)
PREF = ['United Kingdom', 'Belgium', 'Switzerland', 'Spain', 'Italy', 'Germany', 'Portugal', 'Netherlands', 'United States', 'Canada']


def norm(s):
    s = unicodedata.normalize('NFD', html.unescape(str(s or '')))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    s = re.sub(r'\b(fc|cf|ac|as|sc|afc|ssc|club|de|du|la|le|1\.|sv|vfb|vfl|rc|us|ca|cd|ud|sd)\b', ' ', s)
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def get(url, retry=2):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        if e.code == 429 and retry:  # trop de requêtes : on attend une minute
            time.sleep(65)
            return get(url, retry - 1)
        raise


def footmercato():
    """[{h, a, hm, chans}] pour le jour (heure de Paris)."""
    s = get('https://www.footmercato.net/live/')
    out = []
    for block in s.split('<div class="matchFull"')[1:]:
        names = re.findall(r'class="matchTeam__name">([^<]+)<', block)
        if len(names) < 2:
            continue
        hm = re.search(r'matchFull__(?:dateTime|infosDate|time)[^>]*>\s*(\d{1,2}:\d{2})', block) or re.search(r'>(\d{1,2}:\d{2})<', block)
        bc = block.split('matchFull__broadcasts', 1)
        chans = [html.unescape(a).replace('Logo ', '').strip() for a in re.findall(r'alt="([^"]+)"', bc[1])] if len(bc) > 1 else []
        chans = [c for c in chans if c and not c.lower().startswith('logo') and 'winamax' not in c.lower()]
        out.append({'h': html.unescape(names[0]), 'a': html.unescape(names[1]), 'hm': hm.group(1) if hm else None, 'chans': list(dict.fromkeys(chans))})
    return out


def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0
    if min(len(a), len(b)) >= 4 and (a in b or b in a):
        return 0.95
    return difflib.SequenceMatcher(None, a, b).ratio()


def find_fm(fm, x):
    hm = time.strftime('%H:%M', time.localtime(x['ts'] / 1000))
    best, score = None, 0
    for m in fm:
        if m['hm'] and m['hm'] != hm:
            continue
        sh, sa = sim(m['h'], x['h'].get('name') or x['h']['short']), sim(m['a'], x['a'].get('name') or x['a']['short'])
        sh = max(sh, sim(m['h'], x['h']['short']))
        sa = max(sa, sim(m['a'], x['a']['short']))
        s = max(sh, sa) + 0.3 * min(sh, sa)
        if ((max(sh, sa) >= 0.85 and min(sh, sa) >= 0.35) or min(sh, sa) >= 0.6) and s > score:
            best, score = m, s
    return best


def foreign(x, lg):
    """Deux chaînes étrangères via TheSportsDB (pays de la compétition d'abord)."""
    q = f"{x['h'].get('name') or x['h']['short']}_vs_{x['a'].get('name') or x['a']['short']}".replace(' ', '_')
    try:
        d = json.loads(get(f'{TSDB}/searchevents.php?e={urllib.parse.quote(q)}'))
        time.sleep(4)
        day = time.strftime('%Y-%m-%d', time.localtime(x['ts'] / 1000))
        ev = next((e for e in (d.get('event') or []) if e.get('dateEvent') == day or e.get('dateEventLocal') == day), None)
        if not ev:
            return []
        tv = json.loads(get(f"{TSDB}/lookuptv.php?id={ev['idEvent']}")).get('tvevent') or []
        time.sleep(4)
    except Exception as e:
        print('TheSportsDB :', e, flush=True)
        return []
    home = LG_COUNTRY.get(str(lg).split('.')[0])
    order = ([home] if home else []) + PREF
    seen, out = set(), []
    for c in order + sorted({t.get('strCountry') for t in tv if t.get('strCountry')}):
        if not c or c == 'France' or c in seen:
            continue
        chans = [t['strChannel'] for t in tv if t.get('strCountry') == c and t.get('strChannel')]
        if chans:
            seen.add(c)
            out.append({'country': c, 'ch': ', '.join(dict.fromkeys(chans))[:60]})
        if len(out) >= 2:
            break
    return out


LIG = os.path.join(RES, 'tv-ligues.json')


def family(c):
    """« Bein Sports 4 » -> « beIN Sports », « Canal+ Foot » -> « Canal+ » : la chaîne « mère » d'un diffuseur."""
    c = re.sub(r'\s*(max\s*)?\d+$', '', str(c).strip(), flags=re.I)
    n = c.lower()
    if 'bein' in n: return 'beIN Sports'
    if n.startswith('canal+') or n.startswith('canal +'): return 'Canal+'
    if 'dazn' in n: return 'DAZN'
    if 'ligue 1+' in n or 'ligue1+' in n: return 'Ligue 1+'
    if 'eurosport' in n: return 'Eurosport'
    if 'rmc' in n: return 'RMC Sport'
    return c


def learn(d, res):
    """Retient, championnat par championnat, les diffuseurs français annoncés (30 derniers jours)."""
    L = {}
    try:
        L = json.load(open(LIG, encoding='utf-8'))
    except Exception:
        pass
    day = d['W']['key']
    seen = {}
    for a in d['analyses']:
        r = res.get(str(a['match']['id']))
        lg = a['match'].get('lg')
        if a['sport'] != 'soccer' or not lg or lg == 'soccer' or not r or not r.get('fr'):
            continue
        for f in {family(c) for c in r['fr']}:
            seen.setdefault(lg, {}).setdefault(f, 0)
            seen[lg][f] += 1
    for lg, fams in seen.items():
        L.setdefault(lg, {})[day] = fams
        L[lg] = dict(sorted(L[lg].items())[-30:])
    with open(LIG, 'w', encoding='utf-8') as f:
        json.dump(L, f, ensure_ascii=False)
    return L


def probable(L, lg):
    """Diffuseur habituel d'un championnat : au moins 80 % des matchs annoncés vont chez lui."""
    tot = {}
    for fams in (L.get(lg) or {}).values():
        for f, n in fams.items():
            tot[f] = tot.get(f, 0) + n
    if not tot:
        return None
    f, n = max(tot.items(), key=lambda x: x[1])
    return f if n / sum(tot.values()) >= 0.8 else None


def main():
    try:
        d = json.load(open(os.path.join(RES, 'dernier.json'), encoding='utf-8'))
    except Exception as e:
        print('Pas d\'analyse :', e)
        return
    try:
        fm = footmercato()
    except Exception as e:
        print('Foot Mercato :', e)
        fm = []
    print(f'Foot Mercato : {len(fm)} matchs', flush=True)
    top_ai = {b['ai'] for b in d.get('top', [])}
    old = {}
    try:  # --garder : on conserve les chaînes étrangères déjà trouvées dans la nuit
        o = json.load(open(os.path.join(RES, 'tv.json'), encoding='utf-8'))
        if o.get('day') == d['W']['key']:
            old = o.get('matches', {})
    except Exception:
        pass
    res = {}
    for i, a in enumerate(d['analyses']):
        x = a['match']
        if a['sport'] != 'soccer' or not x.get('h'):
            continue
        m = find_fm(fm, x)
        rec = {'fr': m['chans'] if m else []}
        if i in top_ai and not str(x['id']).startswith('api:') and '--sans-etranger' not in sys.argv:
            rec['other'] = foreign(x, x.get('lg', ''))
        elif '--garder' in sys.argv and old.get(str(x['id']), {}).get('other'):
            rec['other'] = old[str(x['id'])]['other']
        if '--garder' in sys.argv and not rec['fr'] and old.get(str(x['id']), {}).get('fr'):
            rec['fr'] = old[str(x['id'])]['fr']
        if rec['fr'] or rec.get('other'):
            res[str(x['id'])] = rec
    L = learn(d, res)
    for a in d['analyses']:  # pas de chaîne annoncée : diffuseur habituel du championnat, marqué « probable »
        x = a['match']
        if a['sport'] != 'soccer' or not x.get('h'):
            continue
        rec = res.get(str(x['id']))
        if rec and rec.get('fr'):
            continue
        f = probable(L, x.get('lg'))
        if f:
            rec = res.setdefault(str(x['id']), {'fr': []})
            rec['frp'] = f
    out = {'day': d['W']['key'], 'made': time.time(), 'source': 'Foot Mercato (France), TheSportsDB (autres pays)', 'matches': res}
    with open(os.path.join(RES, 'tv.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"TV : {len(res)} matchs avec au moins une chaîne ({sum(1 for r in res.values() if r['fr'])} en France)")


if __name__ == '__main__':
    main()
