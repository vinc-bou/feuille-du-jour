"""Rattrapage de la mémoire d'apprentissage (en-ligne/calib-rows-v2) : les analyses de plus de 14 jours
sont effacées du dossier mais restent dans l'historique git. Pour chaque jour de la fenêtre qui manque,
on relit l'analyse depuis git et on règle ses paris comme calib.py le fait chaque nuit.
Usage : python outils/calib_rattrapage.py   (puis python calib.py)"""
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import calib

def git(*a):
    return subprocess.run(['git', *a], cwd=calib.HERE, capture_output=True).stdout

def main():
    W = calib.window_days()
    t = time.time()
    limit = time.strftime('%Y%m%d', time.gmtime(t - W * 86400))
    d0 = os.path.join(calib.RES, 'calib-rows-v2')
    os.makedirs(d0, exist_ok=True)
    have = {f[:8] for f in os.listdir(d0)}
    sc, k = calib.api_scores(), 0
    while True:
        day = time.strftime('%Y%m%d', time.gmtime(t - k * 86400)); k += 1
        if day < limit:
            break
        if day in have or os.path.exists(os.path.join(calib.RES, day + '.json')):
            continue
        path = f'en-ligne/{day}.json'
        h = git('log', '--diff-filter=AM', '-1', '--format=%H', '--', path).decode().strip()
        if not h:
            print(day, ': pas d’analyse dans git'); continue
        try:
            data = json.loads(git('show', f'{h}:{path}').decode('utf-8'))
        except Exception as e:
            print(day, ': illisible', e); continue
        rows = calib.day_rows(day, data, sc)
        rec = {key: [g, p, y] for _, g, p, y, key in rows}
        if rec:
            json.dump(rec, open(os.path.join(d0, day + '.json'), 'w', encoding='utf-8'), sort_keys=True, separators=(',', ':'))
        print(day, ':', len(rec), 'paris réglés')

if __name__ == '__main__':
    main()
