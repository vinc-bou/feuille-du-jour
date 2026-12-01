"""Snooker : notes Elo PAR MANCHE, calculées chaque nuit sur tout l'historique professionnel (SnookerDB, mis à jour chaque nuit,
données CueTracker, https://github.com/obrienjoey/snookerdb, licence GPL-3.0) -> en-ligne/snooker-elo.json, lu par js/snooker.js.

Méthode (validée le 01/12/2026 sur 6 333 matchs jamais vus pendant le réglage, juil. 2024 -> nov. 2026) :
  chance de gagner une manche = Elo (1 / (1 + 10^((Rb - Ra)/400))) ; chance de gagner le match = course binomiale « premier à
  (N // 2 + 1) manches » pour un match en N manches ; mise à jour par manches gagnées (K = 18, plus fort pour les joueurs peu vus) ;
  puis « rétrécissement » vers 50 % (le modèle brut était trop sûr des favoris, ~4 points).
  Log-loss test : 0,613 (Elo par match 0,619, hasard 0,693).

Usage : python snooker_elo.py [chemin/snookerdb.db]   (sans chemin : télécharge la base, ~60 Mo)"""
import json, math, os, re, sqlite3, sys, tempfile, time, unicodedata, urllib.request
from math import comb

URL = 'https://raw.githubusercontent.com/obrienjoey/snookerdb/main/Database/snookerdb.db'
OUT = os.path.join(os.environ.get('FEUILLE_RESULTATS', 'resultats'), 'snooker-elo.json')
K, PRIOR = 18, 30
CATS = ('Ranking', 'Non-ranking', 'Invitational', 'Tour Qualifier', 'League')


def p_match(pf, bo):
    if not bo or bo < 2:
        return pf
    w = bo // 2 + 1
    return sum(comb(w - 1 + k, k) * pf ** w * (1 - pf) ** k for k in range(w))


def num(x):
    try:
        return int(x)
    except (TypeError, ValueError):
        return None


def slug(u):
    """« https://cuetracker.net/Players/mark-allen » et « .../players/mark-allen » -> « mark-allen » (la casse varie selon les tables)"""
    return str(u or '').rstrip('/').split('/')[-1].lower()


def norm(s):
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9 ]+', ' ', s).strip()


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else None
    if not path:
        path = os.path.join(tempfile.gettempdir(), 'snookerdb.db')
        if not os.path.exists(path) or time.time() - os.path.getmtime(path) > 6 * 3600:
            urllib.request.urlretrieve(URL, path)
    c = sqlite3.connect(path)
    rows = c.execute(f"""select m.date, m.best_of, m.player_1_url, m.player_2_url, m.player_1_score, m.player_2_score
      from matches m join tournament t using(tourn_id)
      where cast(m.walkover as text) in ('0','False','false') and m.date >= '2005-01-01' and t.category in {CATS}
      order by m.date, m.match_id""").fetchall()
    R, N, last, pred = {}, {}, {}, []
    for d, bo, a, b, sa, sb in rows:
        bo, sa, sb = num(bo), num(sa), num(sb)
        if not a or not b or sa is None or sb is None or sa == sb:
            continue
        a, b = slug(a), slug(b)
        ra, rb = R.get(a, 1500.0), R.get(b, 1500.0)
        pf = 1 / (1 + 10 ** ((rb - ra) / 400))
        pred.append((d, p_match(pf, bo), 1 if sa > sb else 0))
        n = sa + sb
        ka = min(K * 3, K * max(0.35, PRIOR / (PRIOR + N.get(a, 0)) * 3))
        kb = min(K * 3, K * max(0.35, PRIOR / (PRIOR + N.get(b, 0)) * 3))
        e = (sa - n * pf) / max(1, n) ** 0.5
        R[a], R[b] = ra + ka * e, rb - kb * e
        N[a], N[b] = N.get(a, 0) + n, N.get(b, 0) + n
        last[a] = last[b] = d
    # rétrécissement vers 50 % réglé sur la saison 2023-24 (validation), mesuré ensuite sur juil. 2024 -> aujourd'hui (test,
    # jamais utilisé pour régler quoi que ce soit) ; les prédictions sont toujours faites AVANT le match
    val = [x for x in pred if '2023-07-01' <= x[0] < '2024-07-01']
    recent = [x for x in pred if x[0] >= '2024-07-01']

    def ll(s, L):
        t = 0
        for _, p, y in L:
            q = min(max(0.5 + s * (p - 0.5), 1e-4), 1 - 1e-4)
            t -= y * math.log(q) + (1 - y) * math.log(1 - q)
        return t / len(L)
    shrink = min((x / 100 for x in range(70, 101)), key=lambda s: ll(s, val))
    base = ll(1.0, recent)
    # noms : « Allen M. » (Flashscore) -> slug CueTracker ; homonymes gardés à part (on ne devine pas)
    # Les noms chinois sont rangés à l'envers dans la base (prénom = nom de famille) : on essaie les deux ordres.
    # Homonymes (« Trump J. » : Judd, Jack, Jamie…) : le plus actif l'emporte s'il a joué au moins 3 fois plus de manches.
    cand = {}
    for url, fn, sn in c.execute('select url, first_name, surname from players'):
        url = slug(url)
        if url not in R or N.get(url, 0) < 20:
            continue
        for key in {f"{norm(sn)} {norm(fn)[:1]}".strip(), f"{norm(fn)} {norm(sn)[:1]}".strip()}:
            cand.setdefault(key, set()).add(url)
    names = {}
    for key, us in cand.items():
        us = sorted(us, key=lambda u: -N.get(u, 0))
        if len(us) == 1 or N.get(us[0], 0) >= 3 * N.get(us[1], 0):
            names[key] = us[0]
    # longueur des matchs : dernière valeur connue par tournoi de la saison (le tour suivant a souvent la même)
    fmt = {}
    for name, bo, d in c.execute("""select t.name, m.best_of, m.date from matches m join tournament t using(tourn_id)
        where m.date >= date('now', '-60 day') order by m.date"""):
        if num(bo):
            fmt[norm(re.sub(r'^\d{4}(/\d{2,4})?\s*', '', name or ''))] = num(bo)
    out = {'made': int(time.time()), 'src': 'SnookerDB (CueTracker), github.com/obrienjoey/snookerdb', 'K': K, 'shrink': shrink,
           'test': {'n': len(recent), 'logloss': round(ll(shrink, recent), 4), 'brut': round(base, 4), 'hasard': 0.6931},
           'players': {u: [round(R[u], 1), N[u], last.get(u)] for u in R if N.get(u, 0) >= 20 and (last.get(u) or '') >= '2022-01-01'},
           'names': names, 'formats': fmt}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f"snooker-elo : {len(out['players'])} joueurs, rétrécissement {shrink}, log-loss {out['test']['logloss']} "
          f"(brut {out['test']['brut']}, hasard 0,6931, n={len(recent)}) -> {OUT}")


if __name__ == '__main__':
    main()
