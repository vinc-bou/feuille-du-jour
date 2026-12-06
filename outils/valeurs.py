"""Suivi des cotes Winamax au-dessus du juste prix (en-ligne/valeurs.json) : est-ce qu'elles rapportent vraiment ?

À chaque passage (PC toutes les heures via outils/relais_winamax.py, GitHub toutes les 3 h via sources.yml) :
1. NOTER : mêmes règles que l'écran « Journée Winamax » (js/journee.js) : cote du pari principal Winamax (relevé de moins
   de 90 min) comparée au juste prix Pinnacle et/ou bourse Matchbook, pari identique seulement ; « valeur » si la cote bat
   chaque juste prix et que l'écart est entre 0 et 25 %. Chaque valeur est notée une fois (première vue = moment où on l'aurait jouée).
2. SUIVRE jusqu'au coup d'envoi : dernier juste prix vu avant le match (pf) et dernière cote Winamax (of). Si la cote notée
   reste au-dessus du dernier juste prix (« prix de clôture battu »), c'est le signe le plus fiable d'un gain sur la durée.
3. RÉGLER après le match avec les résultats Flashscore (tous sports) : gagné / perdu / annulé ; hockey, handball, rugby et
   foot = temps réglementaire (match allé en prolongation = nul).
Mise de 1 par pari : gain = cote − 1 si gagné, −1 si perdu.
"""
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sources  # noqa: E402

OUT = os.path.join(HERE, '..', 'en-ligne')
FV = os.path.join(OUT, 'valeurs.json')
PARIS = ZoneInfo('Europe/Paris')

# --- mêmes tables que js/journee.js ---
SPW = {'Football': 'soccer', 'Basketball': 'basket', 'Hockey sur glace': 'hockey', 'Volley-ball': 'volley', 'Tennis': 'tennis',
       'Handball': 'handball', 'Snooker': 'snooker', 'Rugby à XV': 'rugby', 'Rugby à 7': 'rugby', 'Rugby à XIII': 'rugby',
       'Football américain': 'nfl', 'Fléchettes': 'darts'}
COMPARABLE = {'soccer': 3, 'basket': 2, 'volley': 2, 'tennis': 2, 'nfl': 2, 'darts': 2, 'snooker': 2}
ALIAS = {'bale': 'basel', 'cologne': 'koln', 'salonique': 'thessaloniki', 'vallette': 'valletta', 'kiev': 'kyiv', 'seville': 'sevilla',
         'naples': 'napoli', 'rome': 'roma', 'turin': 'torino', 'genes': 'genoa', 'lisbonne': 'lisbon', 'varsovie': 'warsaw',
         'athenes': 'athens', 'moscou': 'moscow', 'gand': 'gent', 'bruges': 'brugge', 'anvers': 'antwerp', 'mayence': 'mainz',
         'francfort': 'frankfurt', 'brunswick': 'braunschweig', 'hanovre': 'hannover', 'nuremberg': 'nurnberg', 'fribourg': 'freiburg',
         'copenhague': 'copenhagen', 'saragosse': 'zaragoza', 'corogne': 'coruna', 'tchornomorets': 'chornomorets', 'etoile': 'red',
         'angleterre': 'england', 'allemagne': 'germany', 'espagne': 'spain', 'italie': 'italy', 'suede': 'sweden', 'norvege': 'norway',
         'danemark': 'denmark', 'pologne': 'poland', 'hongrie': 'hungary', 'roumanie': 'romania', 'croatie': 'croatia', 'serbie': 'serbia',
         'slovenie': 'slovenia', 'tchequie': 'czech', 'autriche': 'austria', 'suisse': 'switzerland', 'grece': 'greece', 'turquie': 'turkey',
         'bresil': 'brazil', 'argentine': 'argentina', 'japon': 'japan', 'chine': 'china', 'australie': 'australia', 'fidji': 'fiji',
         'ecosse': 'scotland', 'irlande': 'ireland', 'galles': 'wales', 'nouvelle': 'new', 'zelande': 'zealand', 'afrique': 'south',
         'sud': 'africa', 'etats': 'usa'}
STOP = set('fc sc ac as cf cd ud sd club de la le les the sk fk bk if hc hk bc vc kk rc us cs afc ssc volley basket team women femmes '
           'f u21 u23 ii b calcio sport sporting city united real'.split())
# Flashscore : numéro de sport
FS = {'soccer': 1, 'tennis': 2, 'basket': 3, 'hockey': 4, 'nfl': 5, 'handball': 7, 'rugby': 8, 'volley': 12, 'darts': 14, 'snooker': 15}


def toks(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    s = ''.join(c for c in s if not unicodedata.combining(c)).lower()
    out = [ALIAS.get(w, w) for w in re.sub(r'[^a-z0-9]+', ' ', s).split() if w not in STOP]
    return [w for w in out if len(w) >= 3]


def near(A, B):
    return any(a == b or (len(a) >= 4 and len(b) >= 4 and a.startswith(b[:4]) and b.startswith(a[:4])) for a in A for b in B)


def mots(s):  # tous les mots (même « city », « united »…) : pour départager domicile / extérieur
    s = unicodedata.normalize('NFD', str(s or ''))
    s = ''.join(c for c in s if not unicodedata.combining(c)).lower()
    return [ALIAS.get(w, w) for w in re.sub(r'[^a-z0-9]+', ' ', s).split() if len(w) >= 2]


def ressemble(A, B):  # mot identique = 2, même début (4 lettres) = 1
    return sum(2 if a in B else 1 if any(len(a) >= 4 and len(b) >= 4 and a.startswith(b[:4]) and b.startswith(a[:4]) for b in B) else 0 for a in A)


def inverse(eh, ea, ph, pa):
    """Les deux sens possibles (noms qui se ressemblent : « Young Africans » / « Club Africain ») : le plus ressemblant gagne."""
    E, F, P, Q = mots(eh), mots(ea), mots(ph), mots(pa)
    return ressemble(E, Q) + ressemble(F, P) > ressemble(E, P) + ressemble(F, Q)


def femmes(s):
    return bool(re.search(r'\(f\)|femmes|women|feminin|\bw\b', str(s or ''), re.I))


def match_in(lst, e, sp, key_t='t', key_h='h', key_a='a', fen=2 * 3600e3):
    """Même match (même sport, ±2 h, mêmes équipes, même genre). Renvoie (événement, inversé) ou None."""
    h, a, fem = toks(e['h']), toks(e['a']), femmes(e.get('lg')) or femmes(e['h'])
    best = None
    for p in lst:
        if p.get('sp', sp) != sp or abs(p[key_t] - e['t']) > fen or (femmes(p.get('lg')) or femmes(p[key_h])) != fem:
            continue
        ph, pa = toks(p[key_h]), toks(p[key_a])
        droit, envers = near(h, ph) and near(a, pa), near(h, pa) and near(a, ph)
        if not droit and not envers:
            continue
        sw = envers and (not droit or inverse(e['h'], e['a'], p[key_h], p[key_a]))
        d = abs(p[key_t] - e['t'])
        if not best or d < best[2]:
            best = (p, sw, d)
    return best[:2] if best else None


def probas(m):
    p, sw = m
    ml = p['ml']
    H, A = (ml['a'], ml['h']) if sw else (ml['h'], ml['a'])
    return [H, ml['d'], A] if ml.get('d') is not None else [H, A]


def justes(e, sp, pin, bx):
    """Liste des justes prix comparables au pari Winamax : [('pin', [..]), ('xch', [..])]."""
    n, fr = len(e['o']), []
    m = match_in(pin, e, sp)
    if m and len(probas(m)) == n and COMPARABLE.get(sp) == n:
        fr.append(('pin', probas(m)))
    m = match_in(bx, e, sp)
    if m and len(probas(m)) == n:
        fr.append(('xch', probas(m)))
    return fr


def charger(f, defaut):
    try:
        return json.load(open(f, encoding='utf-8'))
    except Exception:
        return defaut


def donnees(now):
    """Programme Winamax, Pinnacle et bourse du passage en cours (lus une seule fois)."""
    prog = charger(os.path.join(OUT, 'programme-winamax.json'), {})
    pin = sources.pinnacle()
    old = charger(os.path.join(OUT, 'bourse.json'), {})
    bx = old.get('ev', []) if now - old.get('made', 0) < 15 * 60 else []  # relevé du passage en cours (relais PC)
    if not bx:
        for sp_id, nom in sources.PIN.items():
            try:
                bx += [{'sp': nom, **e} for e in sources.bourse(sp_id)]
            except Exception:
                pass
    if not bx and now - old.get('made', 0) < 2 * 3600:  # bourse refusée (serveurs de GitHub ?) : relevé du PC s'il a moins de 2 h
        bx = old.get('ev', [])
    return prog, pin, bx


def noter(V, now, prog, pin, bx):
    if not pin and not bx:
        return 0, 0
    par_cle = {f"{v['id']}|{v['k']}": v for v in V}
    nouveaux = suivis = 0
    for e in prog.get('ev', []):
        sp, o = SPW.get(e.get('s')), e.get('o')
        if not sp or not o or e['t'] <= now * 1000 + 2 * 60e3:
            continue  # match commencé : plus rien à noter ni à suivre
        frais = now - (e.get('ot') or 0) <= 90 * 60
        fr = justes(e, sp, pin, bx)
        if not fr:
            continue
        fair = [sum(f[i] for _, f in fr) / len(fr) for i in range(len(o))]
        # suivi jusqu'au coup d'envoi des valeurs déjà notées sur ce match
        for k in range(len(o)):
            v = par_cle.get(f"{e['id']}|{k}")
            if v and 'r' not in v:
                v['pf'], v['pt'] = round(fair[k], 4), int(now)
                if frais:
                    v['of'] = o[k]
                suivis += 1
        if not frais:
            continue
        edge = [o[i] * fair[i] - 1 for i in range(len(o))]
        k = max(range(len(o)), key=lambda i: edge[i])
        if not (0 < edge[k] < 0.25 and all(o[k] * f[k] > 1 for _, f in fr)):
            continue
        cle = f"{e['id']}|{k}"
        if cle in par_cle:
            continue
        noms = [e['h'], 'Nul', e['a']] if len(o) == 3 else [e['h'], e['a']]
        v = {'id': e['id'], 'k': k, 'day': prog.get('day'), 't': e['t'], 'sp': sp, 'lg': e.get('lg', ''), 'h': e['h'], 'a': e['a'],
             'issue': noms[k], 'n': len(o), 'o': o[k], 'p': round(fair[k], 4), 'src': '+'.join(x for x, _ in fr),
             'edge': round(edge[k], 4), 'vu': int(now), 'ot': e.get('ot'), 'pf': round(fair[k], 4), 'pt': int(now), 'of': o[k]}
        V.append(v)
        par_cle[cle] = v
        nouveaux += 1
    return nouveaux, suivis


_feeds = {}


def feed(fs, off):
    k = (fs, off)
    if k not in _feeds:
        rows = []
        try:
            req = urllib.request.Request(f'https://www.flashscore.com/x/feed/f_{fs}_{off}_1_en_1',
                                         headers={'User-Agent': 'Mozilla/5.0', 'x-fsign': 'SW9D1eZo'})
            txt = urllib.request.urlopen(req, timeout=40).read().decode('utf-8', 'ignore')
            for blk in txt.split('¬~'):
                f = {}
                for kv in blk.split('¬'):
                    i = kv.find('÷')
                    if i > 0:
                        f[kv[:i]] = kv[i + 1:]
                if f.get('AA') and f.get('AE') and f.get('AF') and f.get('AD', '').isdigit():
                    f['t'] = int(f['AD']) * 1000
                    rows.append(f)
        except Exception as err:
            print('Flashscore', fs, off, err)
        _feeds[k] = rows
    return _feeds[k]


def resultat(v, now):
    """'g' gagné, 'p' perdu, 'a' annulé, None = pas encore connu."""
    r = issue_reelle(v, now)
    return r if r in ('a', None) else 'g' if r == v['k'] else 'p'


def issue_reelle(v, now):
    """Issue gagnante du pari principal (0 = domicile, 1 = nul ou extérieur en 2 issues, 2 = extérieur), 'a' annulé, None inconnu."""
    jour = datetime.fromtimestamp(v['t'] / 1000, PARIS).date()
    off = (jour - datetime.fromtimestamp(now, PARIS).date()).days
    if off < -7:
        return 'a'  # trop ancien pour Flashscore : exclu du bilan
    rows = feed(FS[v['sp']], off) + (feed(FS[v['sp']], off + 1) if off < 7 else [])
    m = match_in(rows, {'h': v['h'], 'a': v['a'], 't': v['t'], 'lg': v['lg']}, v['sp'], key_h='AE', key_a='AF', fen=3 * 3600e3)
    if not m:
        return 'a' if now * 1000 - v['t'] > 3 * 86400e3 else None
    f, sw = m
    if f.get('AB') in ('4', '5'):
        return 'a'  # reporté ou annulé
    if f.get('AB') != '3' or not f.get('AG', '').isdigit() or not f.get('AH', '').isdigit():
        return 'a' if now * 1000 - v['t'] > 3 * 86400e3 else None
    h, a = int(f['AG']), int(f['AH'])
    if sw:
        h, a = a, h
    if v['n'] == 3:  # 1N2 du temps réglementaire
        if f.get('AC') in ('10', '11'):  # après prolongation / tirs au but
            if v['sp'] == 'soccer':
                return 'a'  # coupe : score à 90 min pas toujours nul (matchs aller-retour), exclu
            issue = 1  # hockey, handball, rugby : prolongation seulement si égalité à la fin du temps réglementaire
        else:
            issue = 0 if h > a else 2 if a > h else 1
    else:
        if h == a:
            return 'a'
        issue = 0 if h > a else 1
    return issue


def regler(V, now):
    n = 0
    for v in V:
        if 'r' in v or v['t'] > now * 1000 - 2 * 3600e3 or v['sp'] not in FS:
            continue
        r = resultat(v, now)
        if r:
            v['r'], v['rt'] = r, int(now)
            n += 1
    return n


# ===================== Parieurs Winamax contre bookmaker : qui a raison ? =====================
# Pour chaque match Winamax : part des parieurs Winamax sur chaque issue (dernier relevé avant le coup d'envoi) contre la chance
# donnée par le bookmaker (juste prix Pinnacle et/ou bourse ; à défaut, cote Winamax sans marge), puis le résultat.
FP = os.path.join(OUT, 'parieurs-brut.json')  # données brutes (90 jours), non lues par l'app
FPS = os.path.join(OUT, 'parieurs.json')      # bilan lu par l'app


def ecrire_json(chemin, data):
    tmp = chemin + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, chemin)


def avis_bookmaker(e, sp, pin, bx):
    fr = justes(e, sp, pin, bx)
    if fr:
        return [round(sum(f[i] for _, f in fr) / len(fr), 4) for i in range(len(e['o']))], '+'.join(x for x, _ in fr)
    inv = [1 / x for x in e['o']]
    s = sum(inv)
    return [round(x / s, 4) for x in inv], 'wx'


def fiche_parieurs(e, sp, pin, bx, vu):
    pc, o = e.get('pc'), e.get('o')
    if not sp or not o or not pc or len(pc) != len(o) or any(x is None for x in pc) or sum(pc) < 50:
        return None
    f, fs = avis_bookmaker(e, sp, pin, bx)
    return {'t': e['t'], 'sp': sp, 'lg': e.get('lg', ''), 'h': e['h'], 'a': e['a'], 'n': len(o), 'pc': pc, 'o': o, 'f': f, 'fs': fs, 'vu': int(vu)}


def parieurs(now, prog, pin, bx, D=None):
    D = D or charger(FP, {'depuis': datetime.now(PARIS).strftime('%d/%m/%Y'), 'm': {}})
    M = D.setdefault('m', {})
    for e in prog.get('ev', []):
        if e['t'] <= now * 1000 + 2 * 60e3 or now - (e.get('ot') or 0) > 90 * 60:
            continue  # commencé (on garde le dernier relevé d'avant-match) ou relevé trop ancien
        x = fiche_parieurs(e, SPW.get(e.get('s')), pin, bx, now)
        if x:
            M[e['id']] = {**M.get(e['id'], {}), **x}
    reg = 0
    for m in M.values():
        if 'r' in m or m['t'] > now * 1000 - 2 * 3600e3 or m['sp'] not in FS:
            continue
        r = issue_reelle(m, now)
        if r is not None:
            m['r'] = r
            reg += 1
    lim = (now - 90 * 86400) * 1000
    D['m'] = {k: v for k, v in M.items() if v['t'] >= lim}
    D['made'] = int(now)
    ecrire_json(FP, D)
    ecrire_json(FPS, bilan_parieurs(D))
    return reg


def bilan_parieurs(D):
    S = [m for m in D['m'].values() if isinstance(m.get('r'), int)]
    b = {'made': D.get('made'), 'depuis': D.get('depuis'), 'n': len(S), 'pub_ok': 0, 'book_ok': 0, 'accord': 0, 'accord_ok': 0,
         'desaccord': 0, 'des_pub': 0, 'des_book': 0, 'des_aucun': 0}
    LAB = ['parieurs bien plus confiants (+20 pts ou plus)', 'parieurs plus confiants (+10 à +20 pts)', 'd’accord (écart de moins de 10 pts)',
           'parieurs moins confiants (−10 à −20 pts)', 'parieurs bien moins confiants (−20 pts ou plus)']
    T = [[0, 0.0, 0.0, 0] for _ in LAB]
    rec = []
    for m in S:
        n, r, f, pc = m['n'], m['r'], m['f'], [x / 100 for x in m['pc']]
        pf, bf = max(range(n), key=lambda i: pc[i]), max(range(n), key=lambda i: f[i])
        b['pub_ok'] += pf == r
        b['book_ok'] += bf == r
        if pf == bf:
            b['accord'] += 1
            b['accord_ok'] += pf == r
        else:
            b['desaccord'] += 1
            b['des_pub'] += pf == r
            b['des_book'] += bf == r
            b['des_aucun'] += pf != r and bf != r
            noms = [m['h'], 'Nul', m['a']] if n == 3 else [m['h'], m['a']]
            rec.append({'t': m['t'], 'sp': m['sp'], 'm': f"{m['h']} – {m['a']}", 'pub': [noms[pf], round(pc[pf] * 100)],
                        'book': [noms[bf], round(f[bf] * 100)], 'res': noms[r], 'fs': m['fs']})
        for i in range(n):
            g = (pc[i] - f[i]) * 100
            k = 0 if g >= 20 else 1 if g >= 10 else 2 if g > -10 else 3 if g > -20 else 4
            T[k][0] += 1
            T[k][1] += pc[i]
            T[k][2] += f[i]
            T[k][3] += r == i
    b['ecarts'] = [{'lab': LAB[k], 'n': t[0], 'pub': round(t[1] / t[0] * 100, 1), 'book': round(t[2] / t[0] * 100, 1), 'reel': round(t[3] / t[0] * 100, 1)}
                   for k, t in enumerate(T) if t[0]]
    b['recents'] = sorted(rec, key=lambda x: -x['t'])[:20]
    return b


def rattrapage(now):
    """Matchs déjà joués aujourd'hui : relevés Winamax et Pinnacle d'avant le coup d'envoi, retrouvés dans l'historique git."""
    import subprocess
    racine = os.path.join(HERE, '..')
    debut = datetime.now(PARIS).replace(hour=6, minute=0, second=0, microsecond=0)

    def versions(chemin):
        out = subprocess.run(['git', 'log', f'--since={debut.isoformat()}', '--format=%H %ct', '--', chemin], cwd=racine,
                             capture_output=True, text=True, encoding='utf-8').stdout.split()
        vs = []
        for h, ct in zip(out[::2], out[1::2]):
            try:
                txt = subprocess.run(['git', 'show', f'{h}:{chemin}'], cwd=racine, capture_output=True, text=True, encoding='utf-8').stdout
                vs.append((int(ct), json.loads(txt)))
            except Exception:
                pass
        return sorted(vs, key=lambda x: x[0])

    progs, marches = versions('en-ligne/programme-winamax.json'), versions('en-ligne/marche.json')
    D = charger(FP, {'depuis': datetime.now(PARIS).strftime('%d/%m/%Y'), 'm': {}})
    M = D.setdefault('m', {})
    ajout = 0
    for ct, prog in progs:
        for e in prog.get('ev', []):
            if e['id'] in M and M[e['id']].get('vu', 0) > ct:
                continue
            if e['t'] <= ct * 1000 + 2 * 60e3 or ct - (e.get('ot') or 0) > 90 * 60:
                continue
            pin = next((mk.get('ev', []) for mt, mk in reversed(marches) if mt <= ct and ct - mt < 4 * 3600), [])
            x = fiche_parieurs(e, SPW.get(e.get('s')), pin, [], ct)
            if x:
                ajout += e['id'] not in M
                M[e['id']] = {**M.get(e['id'], {}), **x}
    print(f'Rattrapage : {ajout} match(s) retrouvé(s) dans {len(progs)} relevé(s)')
    return D


def main():
    now = time.time()
    data = charger(FV, {'depuis': datetime.now(PARIS).strftime('%d/%m/%Y'), 'v': []})
    V = data.setdefault('v', [])
    prog, pin, bx = donnees(now)
    nouveaux, suivis = noter(V, now, prog, pin, bx)
    regles = regler(V, now)
    data['made'] = int(now)
    ecrire_json(FV, data)
    print(f'Valeurs : {nouveaux} nouvelle(s), {suivis} suivie(s), {regles} réglée(s), {len(V)} au total')
    try:
        rp = parieurs(now, prog, pin, bx, rattrapage(now) if '--rattrapage' in sys.argv else None)
        print(f'Parieurs contre bookmaker : {rp} match(s) réglé(s)')
    except Exception as err:
        print('Parieurs :', err)
    return nouveaux + suivis + regles


if __name__ == '__main__':
    main()
