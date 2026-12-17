"""Relais du téléphone : si le programme Winamax du jour n'a pas été publié depuis plus de 3 h (Termux fermé par Android),
le PC (IP française, non bloquée par Winamax) fait le relevé et le publie. Lancé toutes les heures par une tâche Windows
« Feuille du jour - relais Winamax ». Ne refait pas le programme si le téléphone a publié récemment.
Relève aussi, à chaque passage, la bourse Matchbook (en-ligne/bourse.json), qui refuse le serveur en ligne."""
import os, subprocess, sys, time, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.chdir(ROOT)
F = 'en-ligne/programme-winamax.json'
FB = 'en-ligne/bourse.json'
FV = 'en-ligne/valeurs.json'
FTM = 'en-ligne/blesses-tm.json'
FPB = ['en-ligne/parieurs.json', 'en-ligne/parieurs-brut.json']
LOG = os.path.join(ROOT, 'en-ligne', 'relais-winamax.log')
MAX_AGE = 3 * 3600


NOWIN = 0x08000000 if os.name == 'nt' else 0  # pas de fenêtre noire qui s'ouvre sur le PC
_co = subprocess.check_output
subprocess.check_output = lambda *a, **k: _co(*a, creationflags=NOWIN, **k)
# sur le PC, PowerShell met 13 à plus de 35 s par page (délai dépassé) ; curl (fourni avec Windows) répond en 2 s
import shutil
_which = shutil.which
shutil.which = lambda n, *a, **k: None if n == 'pwsh' else _which(n, *a, **k)


def git(*a):
    return subprocess.run(['git', *a], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120, creationflags=NOWIN)


def log(msg):
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(time.strftime('%d/%m %H:%M ') + msg + '\n')


def main():
    from auto import day_key
    jour = day_key()
    git('pull', '-q', '--rebase', '--autostash')
    fichiers, quoi = [], []
    # 1) bourse Matchbook : elle refuse le serveur en ligne (Cloudflare), le PC la relève à chaque passage (en-ligne/bourse.json)
    try:
        from outils import sources
        if sources.releve_bourse():
            fichiers.append(FB); quoi.append('bourse')
    except Exception as e:
        log(f'bourse : {e}')
    # 2) programme Winamax, seulement si le téléphone est muet
    try:
        day = json.load(open(F, encoding='utf-8')).get('day')
    except Exception:
        day = None
    last = git('log', '-1', '--format=%ct', '--', F).stdout.strip()
    age = time.time() - int(last) if last.isdigit() else 1e9
    if day != jour or age >= MAX_AGE or '--forcer' in sys.argv:
        from outils.programme_winamax import main as releve
        try:
            releve()
            fichiers.append(F); quoi.append(f'programme (téléphone muet depuis {age / 3600:.1f} h)')
        except Exception as e:
            log(f'programme : {e}')
    # 2 bis) blessés Transfermarkt (refusés à GitHub), toutes les 3 h comme le faisait le téléphone
    lt = git('log', '-1', '--format=%ct', '--', FTM).stdout.strip()
    if not lt.isdigit() or time.time() - int(lt) >= MAX_AGE:
        try:
            from outils import sources
            tm = sources.transfermarkt()
            if tm:
                sources.ecrire('blesses-tm.json', {'tm': tm}); fichiers.append(FTM); quoi.append('blessés Transfermarkt')
            else:
                log('blessés : Transfermarkt n’a pas répondu')
        except Exception as e:
            log(f'blessés : {e}')
    # 3) suivi des cotes au-dessus du juste prix (noter, suivre jusqu'au coup d'envoi, régler) : en-ligne/valeurs.json
    try:
        from outils import valeurs
        valeurs.main()
        fichiers += [FV] + [f for f in FPB if os.path.exists(f)]; quoi.append('suivi des valeurs et des parieurs')
    except Exception as e:
        log(f'valeurs : {e}')
    if not fichiers:
        return
    git('add', '--', *fichiers)
    if not git('diff', '--cached', '--quiet', '--', *fichiers).returncode:
        return  # rien de nouveau
    msg = 'Programme Winamax (PC, relais du téléphone)' if F in fichiers else 'Bourse Matchbook (PC)'
    git('commit', '-q', '-m', msg, '--', *fichiers)
    for _ in range(3):
        if git('push', '-q').returncode == 0:
            log('publié par le PC : ' + ', '.join(quoi))
            return
        # conflit (GitHub a publié entre-temps) : la version du PC, plus récente, l'emporte ; jamais de rebase laissé en plan
        if git('pull', '-q', '--rebase', '-X', 'theirs', '--autostash').returncode:
            git('rebase', '--abort')
    log('échec de publication')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log(f'erreur : {e}')
