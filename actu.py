"""Actualité des matchs lue par une IA (tâche Claude planifiée dans le cloud, 8 h et 16 h).

1. python actu.py --liste            -> matchs de foot du jour à étudier (sélection et paris de l'app), avec les buteurs clés
2. l'IA cherche sur le web : absents, incertains, rotation annoncée, contexte -> écrit un fichier brut (format ci-dessous)
3. python actu.py --ecrire brut.json -> vérifie strictement le fichier, relie les joueurs aux buteurs de l'analyse
                                       et écrit en-ligne/actu.json (même format que compos.json, lu par js/compo.js)

Format brut attendu (liste JSON) :
[{"match_id": "401876424",
  "h": {"absents": [{"nom": "Esteban Lepaul", "statut": "absent", "raison": "blessure"}], "rotation": false},
  "a": {"absents": [], "rotation": true},
  "contexte": "phrase courte, factuelle", "sources": ["https://..."],
  "tv_france": {"chaines": ["beIN Sports 6"], "sources": ["https://...", "https://..."], "source_officielle": false}}]
tv_france : chaîne(s) qui diffusent le match EN FRANCE ; gardée seulement si 2 sites différents concordent ou si la
source est le diffuseur lui-même (source_officielle true). Si deux sources disent qu'il n'y a pas de diffusion :
{"aucune_diffusion": true, "sources": [...]}. Sinon, ne pas mettre tv_france.
Champs facultatifs (foot, cerveau É2), seulement si une page lue le dit :
  par camp "h"/"a" : "entraineur_nouveau": {"nom": "...", "depuis": "2026-11-02", "matchs": 2} (arrivé il y a moins de 6 semaines),
  "priorite": "joue la Ligue des champions mardi, l'entraîneur a parlé de faire tourner",
  "ancien_club": [{"nom": "Prénom Nom", "info": "a joué 3 saisons chez l'adversaire"}] ;
  pour le match : "enjeu_texte" (enjeu quand le championnat n'est pas calculé par l'app : coupe, play-offs, Europe),
  "emotion" (derby, hommage, retour d'un ancien, crise au club, supporters interdits).
statut : "absent" (forfait sûr) ou "incertain". rotation : true seulement si l'entraîneur ou la presse annonce
un turnover important. Ne rien inventer : sans information fiable, listes vides et rotation false.
"""
import json
import os
import re
import sys
import time
import unicodedata
from datetime import datetime
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(ROOT, os.environ.get('FEUILLE_RESULTATS', 'en-ligne'))
OUT = os.path.join(RES, 'actu.json')
MAX_MATCHES = 60


DROITS = os.path.join(RES, 'tv-droits.json')
DROITS_TTL = 45 * 86400  # les droits TV changent rarement : on les revérifie tous les 45 jours


def droits_load():
    return load(DROITS, {})


def droit_valide(dr, comp):
    e = dr.get(comp)
    return bool(e) and time.time() - e.get('at', 0) < DROITS_TTL


def norm(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    return re.sub(r'[^a-z0-9 ]+', ' ', ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()).split()


def same_player(a, b):
    a, b = norm(a), norm(b)
    return bool(a and b) and a[-1] == b[-1] and a[0][0] == b[0][0]


def load(p, default):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


def nom_match(x):
    if x.get('h'):
        return f"{x['h'].get('name') or x['h'].get('short')} - {x['a'].get('name') or x['a'].get('short')}"
    p = x.get('players') or []
    return ' - '.join(str(q.get('name') or q.get('short') or '?') for q in p[:2])


def targets(d):
    now = time.time() * 1000
    tvj = load(os.path.join(RES, 'tv.json'), {})
    tvnow = {k: (v.get('fr') or ([v['frp'] + ' (probable)'] if v.get('frp') else [])) for k, v in (tvj.get('matches') or {}).items()} if tvj.get('day') == d['W']['key'] else {}
    ids = {b['ai'] for b in d.get('top', [])} | {x['bet']['ai'] for x in d.get('app') or [] if 'ai' in x['bet']}
    out = []
    for i in sorted(ids, key=lambda i: d['analyses'][i]['match']['ts']):
        a = d['analyses'][i]
        x = a['match']
        if x['ts'] < now + 20 * 60000:
            continue
        if a['sport'] != 'soccer' or not x.get('h'):
            # tennis, basket… : seulement la chaîne TV en France (pas d'absents ni de buteurs)
            out.append({'match_id': str(x['id']), 'match': nom_match(x), 'sport': a['sport'], 'competition': a.get('comp'),
                        'coup_envoi_paris': datetime.fromtimestamp(x['ts'] / 1000, ZoneInfo('Europe/Paris')).strftime('%d/%m %H:%M'),
                        'tv_actuelle_france': tvnow.get(str(x['id']), []), 'seulement_tv': True})
            continue
        out.append({'match_id': str(x['id']), 'match': f"{x['h']['name']} - {x['a']['name']}", 'sport': 'soccer', 'competition': a.get('comp'),
                    'coup_envoi_paris': datetime.fromtimestamp(x['ts'] / 1000, ZoneInfo('Europe/Paris')).strftime('%d/%m %H:%M'),
                    'tv_actuelle_france': tvnow.get(str(x['id']), []),
                    'buteurs_cles': [{'equipe': s['team'], 'nom': s['name'], 'part_des_buts': round(s.get('share') or 0, 2)}
                                     for s in (a.get('scorers') or [])[:6]]})
    return out[:MAX_MATCHES]


def liste():
    d = load(os.path.join(RES, 'dernier.json'), None)
    if not d:
        print('[]')
        return
    old_out = load(OUT, {})
    recs = {r['match_id']: r for r in old_out.get('rec', [])} if old_out.get('day') == d['W']['key'] else {}
    deja = set(recs)
    t = targets(d)
    dr = droits_load()
    for m in t:
        m['deja_etudie'] = m['match_id'] in deja
        rr = recs.get(m['match_id']) or {}
        m['verifie_pour_ce_match'] = bool((rr.get('tv') or {}).get('match') or rr.get('introuvable') or rr.get('tente'))  # false = À CHERCHER pour CE match précis
        e = dr.get(m.get('competition'))
        m['habituel_competition'] = ({'france': e.get('fr', []), 'etranger': [o['ch'] + ' (' + o['country'] + ')' for o in e.get('other', [])]}
                                     if e and droit_valide(dr, m.get('competition')) else None)  # simple indice : à CONFIRMER pour le match
        m['streaming_connu'] = droit_valide(dr, m.get('competition')) and time.time() - dr[m.get('competition')].get('stream_at', 0) < DROITS_TTL
        m['droits_tv_connus'] = droit_valide(dr, m.get('competition'))  # true : la chaîne de cette compétition est déjà en mémoire, ne pas la rechercher
    if '--lot' in sys.argv:
        # Travail par LOTS : seulement les prochains matchs encore à chercher (par heure de coup d'envoi). L'IA traite le lot,
        # écrit, publie, puis redemande un lot, jusqu'à une liste vide : un passage d'un seul bloc s'arrêtait après ~11 matchs.
        n = int(sys.argv[sys.argv.index('--lot') + 1])
        reste = [m for m in t if not m['verifie_pour_ce_match']]
        print(json.dumps({'lot': reste[:n], 'restent_apres_ce_lot': max(0, len(reste) - n), 'total_du_jour': len(t)}, ensure_ascii=False, indent=1))
        return
    print(json.dumps(t, ensure_ascii=False, indent=1))


_ROSTERS = {}


def roster(lg, team_id):
    """Effectif ESPN d'une équipe : {nom: (poste G/D/M/F, part des matchs commencés comme titulaire)}."""
    k = (lg, team_id)
    if k in _ROSTERS:
        return _ROSTERS[k]
    out = {}
    try:
        import urllib.request, gzip
        req = urllib.request.Request(f'https://site.api.espn.com/apis/site/v2/sports/soccer/{lg}/teams/{team_id}/roster',
                                     headers={'User-Agent': 'L-Analyste/1.0', 'Accept-Encoding': 'gzip'})
        raw = urllib.request.urlopen(req, timeout=20).read()
        try:
            raw = gzip.decompress(raw)
        except Exception:
            pass
        rows = []
        for x in json.loads(raw).get('athletes', []):
            st = {s['name']: s.get('value') or 0 for c in (x.get('statistics') or {}).get('splits', {}).get('categories', []) for s in c['stats']}
            rows.append((x.get('displayName'), (x.get('position') or {}).get('abbreviation', '?'), st.get('appearances', 0) - st.get('subIns', 0), st.get('appearances', 0)))
        games = max([r[3] for r in rows] + [1])
        out = {r[0]: (r[1], round(max(0, r[2]) / games, 2)) for r in rows if r[0]}
        time.sleep(0.5)
    except Exception as e:
        print('effectif ESPN indisponible', lg, team_id, e)
    _ROSTERS[k] = out
    return out


def clean_str(s, n):
    return re.sub(r'\s+', ' ', str(s or '')).strip()[:n]


def ecrire(path):
    d = load(os.path.join(RES, 'dernier.json'), None)
    raw = load(path, None)
    if not d or not isinstance(raw, list):
        sys.exit('Fichier brut ou analyse absent / invalide.')
    an = {str(a['match']['id']): a for a in d['analyses']}
    old = load(OUT, {})
    rec = {r['match_id']: r for r in old.get('rec', [])} if old.get('day') == d['W']['key'] else {}
    now = time.time()
    n = 0
    for m in raw[:MAX_MATCHES]:
        if not isinstance(m, dict):
            continue
        mid = str(m.get('match_id', ''))
        a = an.get(mid)
        if not a:
            print('match inconnu, ignoré :', mid)
            continue
        x = a['match']
        foot = a['sport'] == 'soccer' and bool(x.get('h'))
        r = {'match_id': mid, 'match': f"{x['h']['short']} - {x['a']['short']}" if foot else nom_match(x), 'kickoff': x['ts'] / 1000, 'at': now,
             'src': 'actu', 'sides': {}, 'players': {}, 'notes': [], 'sources': []}
        for s in (('h', 'a') if foot else ()):
            S = m.get(s) if isinstance(m.get(s), dict) else {}
            team = x[s]['short']
            scorers = [sc for sc in (a.get('scorers') or []) if sc.get('team') == team]
            ros = roster(x.get('lg'), x[s].get('id')) if x.get('lg') and '.' in str(x.get('lg')) and x[s].get('id') else {}
            out = []
            for p in (S.get('absents') or [])[:12]:
                if not isinstance(p, dict):
                    continue
                st = {'absent': 'Absent', 'incertain': 'Incertain'}.get(str(p.get('statut', '')).lower())
                nom = clean_str(p.get('nom'), 60)
                if not st or not nom:
                    continue
                sc = next((sc for sc in scorers if same_player(sc['name'], nom)), None)
                pn = sc['name'] if sc else nom
                rk = next((n for n in ros if same_player(n, nom)), None)
                pos, start = ros[rk] if rk else (None, None)
                out.append({'pn': pn, 'st': st, 'share': round(sc.get('share') or 0, 4) if sc else 0,
                            'raison': clean_str(p.get('raison'), 60), 'pos': pos, 'start': start})
                r['players'][pn] = st
            r['sides'][s] = {'team': team, 'out': out, 'changes': 4 if S.get('rotation') is True else None}
            # contexte élargi (cerveau É2) : nouvel entraîneur, priorité ailleurs, anciens du club adverse
            cx = {}
            en = S.get('entraineur_nouveau') if isinstance(S.get('entraineur_nouveau'), dict) else None
            if en and clean_str(en.get('nom'), 60):
                cx['coach'] = {'nom': clean_str(en.get('nom'), 60), 'depuis': clean_str(en.get('depuis'), 20), 'matchs': en.get('matchs') if isinstance(en.get('matchs'), int) else None}
            pr = clean_str(S.get('priorite'), 160)
            if pr:
                cx['prio'] = pr
            anc = [{'nom': clean_str(p.get('nom'), 60), 'info': clean_str(p.get('info'), 100)} for p in (S.get('ancien_club') or [])[:3]
                   if isinstance(p, dict) and clean_str(p.get('nom'), 60)]
            if anc:
                cx['anciens'] = anc
            if cx:
                r.setdefault('ctx', {})[s] = cx
        ctx = clean_str(m.get('contexte'), 200)
        if ctx:
            r['notes'].append(ctx)
        for k_in, k_out in (('enjeu_texte', 'enjeu'), ('emotion', 'emotion')):
            v = clean_str(m.get(k_in), 200) if foot else ''
            if v:
                r.setdefault('ctx', {})[k_out] = v
        r['sources'] = [clean_str(u, 200) for u in (m.get('sources') or [])[:5] if str(u).startswith('https://')]
        # chaîne TV en France vérifiée : 2 sources concordantes, ou le diffuseur lui-même
        tv = m.get('tv_france') if isinstance(m.get('tv_france'), dict) else {}
        ch = [clean_str(c, 60) for c in (tv.get('chaines') or [])[:5] if clean_str(c, 60)]
        ts = [clean_str(u, 200) for u in (tv.get('sources') or [])[:4] if str(u).startswith('https://')]
        if ch and (len(set(u.split('/')[2] for u in ts)) >= 2 or tv.get('source_officielle') is True and ts):
            r['tv'] = {'fr': ch, 'sources': ts, 'comp': tv.get('par_competition') is True}
        elif tv.get('aucune_diffusion') is True and len(ts) >= 2:
            r['tv'] = {'fr': [], 'none': True, 'sources': ts}
        # pas de chaîne en France : chaîne du pays du championnat, mêmes règles de vérification
        te = m.get('tv_etranger') if isinstance(m.get('tv_etranger'), dict) else {}
        tch = [clean_str(c, 60) for c in (te.get('chaines') or [])[:4] if clean_str(c, 60)]
        tsr = [clean_str(u, 200) for u in (te.get('sources') or [])[:4] if str(u).startswith('https://')]
        if tch and clean_str(te.get('pays'), 30) and (len(set(u.split('/')[2] for u in tsr)) >= 2 or te.get('source_officielle') is True and tsr):
            r.setdefault('tv', {'fr': [], 'sources': []})
            r['tv']['other'] = [{'country': clean_str(te.get('pays'), 30), 'ch': c} for c in tch]
            r['tv']['comp'] = bool(r['tv'].get('comp')) or te.get('par_competition') is True
            r['tv']['sources'] = list(dict.fromkeys(r['tv'].get('sources', []) + tsr))
        # streaming officiel (YouTube/Twitch du club ou de la ligue, web-TV, flux du tournoi…) : mêmes règles de vérification
        st = m.get('streaming') if isinstance(m.get('streaming'), dict) else {}
        sch = [clean_str(c, 60) for c in (st.get('flux') or [])[:4] if clean_str(c, 60)]
        sts = [clean_str(u, 200) for u in (st.get('sources') or [])[:4] if str(u).startswith('https://')]
        if sch and (len(set(u.split('/')[2] for u in sts)) >= 2 or st.get('source_officielle') is True and sts):
            r.setdefault('tv', {'fr': [], 'sources': []})
            pays = clean_str(st.get('pays'), 30)
            if not pays or pays.lower() == 'france':
                r['tv']['fr'] = list(dict.fromkeys(r['tv'].get('fr', []) + sch))
            else:
                r['tv']['other'] = r['tv'].get('other', []) + [{'country': pays, 'ch': c} for c in sch]
            r['tv']['comp'] = bool(r['tv'].get('comp')) or st.get('par_competition') is True
            r['tv']['sources'] = list(dict.fromkeys(r['tv'].get('sources', []) + sts))
            r['tv']['stream_ok'] = True
        elif st.get('aucun') is True:  # cherché sans rien trouver d'officiel : inutile de recommencer avant 45 jours
            r.setdefault('tv', {'fr': [], 'sources': []})['stream_ok'] = True
            r['tv']['comp'] = bool(r['tv'].get('comp')) or st.get('par_competition') is True
        if r.get('tv') and (ch or tch or sch or (tv.get('aucune_diffusion') is True)):
            r['tv']['match'] = True  # chaîne / flux cherché et vérifié pour CE match précis
        intr = m.get('tv_introuvable') if isinstance(m.get('tv_introuvable'), dict) else {}
        qs = [clean_str(q, 120) for q in (intr.get('recherches') or [])[:12] if clean_str(q, 120)]
        if not r.get('tv', {}).get('match') and len(qs) >= 5:
            r['introuvable'] = {'recherches': qs}  # vraiment rien après au moins 5 recherches différentes (listées)
        elif not r.get('tv', {}).get('match') and qs:
            r['tente'] = {'recherches': qs}  # cherché moins de 5 fois (seulement les recherches vraiment faites) : passé pour ce passage
        if 'tv' not in r and rec.get(mid, {}).get('tv'):
            r['tv'] = rec[mid]['tv']
        if not r.get('introuvable') and rec.get(mid, {}).get('introuvable') and not r.get('tv', {}).get('match'):
            r['introuvable'] = rec[mid]['introuvable']
        if not r.get('introuvable') and not r.get('tente') and rec.get(mid, {}).get('tente') and not r.get('tv', {}).get('match'):
            r['tente'] = rec[mid]['tente']
        # 2e passage (16 h) : ce qui a été trouvé le matin (absents, buteurs, infos…) est gardé si la nouvelle recherche revient vide
        for k, v in (rec.get(mid) or {}).items():
            if k not in ('tv', 'introuvable', 'tente') and (k not in r or r[k] in (None, '', [], {})):
                r[k] = v
        rec[mid] = r
        n += 1
    appliquer(d, rec, now)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'day': d['W']['key'], 'made': now, 'rec': list(rec.values())}, f, ensure_ascii=False, indent=0)
    print(f'actu.json : {n} matchs écrits ({len(rec)} au total pour la journée).')


def appliquer(d, rec, now):
    """1) mémorise comme « droits de la compétition » toute chaîne vérifiée marquée par_competition ;
       2) applique ces droits (encore valables) à TOUS les matchs de la compétition qui n'ont pas de chaîne."""
    dr = droits_load()
    by_comp = {}
    for a in d['analyses']:
        by_comp.setdefault(a.get('comp'), []).append(str(a['match']['id']))
    for comp, ids in by_comp.items():  # 1) apprendre (on regarde TOUS les matchs de la compétition, pas seulement le premier)
        tvs = [(rec.get(mid) or {}).get('tv') for mid in ids]
        tvs = [t for t in tvs if t and t.get('comp') and (t.get('fr') or t.get('other') or t.get('none') or t.get('stream_ok'))]
        if not tvs:
            continue
        old = dr.get(comp) if droit_valide(dr, comp) else {}
        fr = list(dict.fromkeys((old.get('fr') or []) + [c for t in tvs for c in t.get('fr', [])]))
        oth = list({(o['country'], o['ch']): o for o in (old.get('other') or []) + [o for t in tvs for o in t.get('other', [])]}.values())
        src = list(dict.fromkeys((old.get('sources') or []) + [u for t in tvs for u in t.get('sources', [])]))[:6]
        none = any(t.get('none') for t in tvs) and not fr and not oth
        if fr or oth or none or not old:
            dr[comp] = {'fr': fr, 'other': oth, 'none': none, 'sources': src,
                        'at': old.get('at', now) if old else now, 'stream_at': old.get('stream_at', 0) if old else 0}
        if any(t.get('stream_ok') for t in tvs):
            dr.setdefault(comp, {'fr': [], 'other': [], 'none': False, 'sources': [], 'at': now})['stream_at'] = now
    k = 0
    for a in d['analyses']:  # 2) appliquer
        mid = str(a['match']['id'])
        e = dr.get(a.get('comp'))
        if not e or not droit_valide(dr, a.get('comp')):
            continue
        r = rec.get(mid)
        if r and r.get('tv') and (r['tv'].get('match') or not r['tv'].get('comp')):
            continue
        x = a['match']
        if r is None:
            foot = a['sport'] == 'soccer' and bool(x.get('h'))
            r = {'match_id': mid, 'match': f"{x['h']['short']} - {x['a']['short']}" if foot else nom_match(x), 'kickoff': x['ts'] / 1000,
                 'at': now, 'src': 'actu', 'sides': {}, 'players': {}, 'notes': [], 'sources': []}
            rec[mid] = r
        r['tv'] = {'fr': e.get('fr', []), 'other': e.get('other', []), 'sources': e.get('sources', []), 'comp': True}
        if e.get('none'):
            r['tv']['none'] = True
        k += 1
    with open(DROITS, 'w', encoding='utf-8') as f:
        json.dump(dr, f, ensure_ascii=False, indent=0)
    print(f'droits TV : {len(dr)} compétitions en mémoire, {k} matchs complétés.')


def controle():
    """Liste les matchs du jour dont la chaîne / le streaming n'a pas été cherché pour CE match (ni marqué introuvable après 5 recherches)."""
    d = load(os.path.join(RES, 'dernier.json'), None)
    if not d:
        print('Aucune analyse.')
        return
    o = load(OUT, {})
    recs = {r['match_id']: r for r in o.get('rec', [])} if o.get('day') == d['W']['key'] else {}
    manque = [m for m in targets(d) if not ((recs.get(m['match_id']) or {}).get('tv', {}).get('match') or (recs.get(m['match_id']) or {}).get('introuvable') or (recs.get(m['match_id']) or {}).get('tente'))]
    for m in manque:
        print(f"A FAIRE : {m['match_id']} | {m['match']} | {m['competition']} | {m['coup_envoi_paris']}")
    print(f'{len(manque)} match(s) sans verification propre sur {len(targets(d))}.')
    sys.exit(1 if manque else 0)


def appliquer_seul():
    d = load(os.path.join(RES, 'dernier.json'), None)
    if not d:
        sys.exit('Analyse absente.')
    old = load(OUT, {})
    rec = {r['match_id']: r for r in old.get('rec', [])} if old.get('day') == d['W']['key'] else {}
    now = time.time()
    appliquer(d, rec, now)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'day': d['W']['key'], 'made': old.get('made', now), 'rec': list(rec.values())}, f, ensure_ascii=False, indent=0)


if __name__ == '__main__':
    if '--appliquer' in sys.argv:
        appliquer_seul()
    elif '--controle' in sys.argv:
        controle()
    elif '--liste' in sys.argv:
        liste()
    elif '--ecrire' in sys.argv:
        ecrire(sys.argv[sys.argv.index('--ecrire') + 1])
    else:
        print(__doc__)
