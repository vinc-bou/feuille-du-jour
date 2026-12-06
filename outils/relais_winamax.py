"""Relais du téléphone : si le programme Winamax du jour n'a pas été publié depuis plus de 3 h (Termux fermé par Android),
le PC (IP française, non bloquée par Winamax) fait le relevé et le publie. Lancé toutes les heures par une tâche Windows
« Feuille du jour - relais Winamax ». Ne fait rien si le téléphone a publié récemment."""
import os, subprocess, sys, time, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.chdir(ROOT)
F = 'en-ligne/programme-winamax.json'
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
    try:
        day = json.load(open(F, encoding='utf-8')).get('day')
    except Exception:
        day = None
    last = git('log', '-1', '--format=%ct', '--', F).stdout.strip()
    age = time.time() - int(last) if last.isdigit() else 1e9
    if day == jour and age < MAX_AGE and '--forcer' not in sys.argv:
        return  # le téléphone fait son travail
    from outils.programme_winamax import main as releve
    releve()
    if not git('diff', '--quiet', '--', F).returncode:
        log(f'relevé sans changement (téléphone muet depuis {age / 3600:.1f} h)')
        return
    git('commit', '-q', '-m', 'Programme Winamax (PC, relais du téléphone)', '--', F)
    for _ in range(3):
        if git('push', '-q').returncode == 0:
            log(f'publié par le PC (téléphone muet depuis {age / 3600:.1f} h)')
            return
        git('pull', '-q', '--rebase', '--autostash')
    log('échec de publication')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log(f'erreur : {e}')
