"""Écoute des canaux Telegram depuis le PC (cerveau É11) — en attendant MacroDroid sur le téléphone.

Connecté à TON compte Telegram par l'interface officielle (Telethon), en LECTURE SEULE : le programme n'envoie jamais rien
sur Telegram. À chaque nouveau message d'un des 8 canaux, il transmet le texte au Worker (POST /canal), qui le contre-analyse
avec l'analyse du jour et envoie le verdict sur le téléphone (ntfy). Un même message reçu aussi par le téléphone n'est
traité qu'une fois (anti-doublon côté Worker).

Mise en route (une seule fois) :
  1. my.telegram.org -> « API development tools » -> crée une application -> note api_id et api_hash.
  2. Crée le fichier telegram.txt à côté de ce script (jamais publié) :
        api_id=1234567
        api_hash=0123456789abcdef0123456789abcdef
  3. Double-clique « Connexion Telegram.bat » : tape ton numéro (+33…) puis le code reçu dans Telegram.
     La session est gardée dans canaux_pc.session (jamais publiée).
Ensuite : « Canaux PC.bat » (fenêtre réduite) ou démarrage automatique avec Windows (voir TELEPHONE_CANAUX.md).

Options : --connexion (première connexion, fenêtre visible)  --liste (affiche les canaux reconnus et quitte)
"""
import asyncio
import json
import os
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

import socket

# Sur ce PC, l'IPv6 vers Cloudflare ne répond pas : chaque envoi attendait ~40 s avant de passer en IPv4.
# On demande directement les adresses IPv4 (le reste du PC n'est pas touché).
_gai = socket.getaddrinfo
def _gai4(host, *a, **k):
    r = _gai(host, *a, **k)
    v4 = [x for x in r if x[0] == socket.AF_INET]
    return v4 or r
socket.getaddrinfo = _gai4

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = 'https://analyste.igo-famille-relais.workers.dev/canal'
LOG = os.path.join(HERE, 'resultats', 'canaux-pc.log')

# Nom envoyé à l'Analyste -> mots qui reconnaissent le canal dans le titre Telegram
CANAUX = {
    'PronoVision': ['pronovision'],
    'ZE NOTORIOUS': ['ze notorious', 'notorious'],
    'BSM - Hotline': ['bsm'],
    'Team SHARP Dorado': ['dorado'],
    'SMART BET': ['smart bet', 'smartbet'],
    'PRONOS IA': ['pronos ia', 'prono ia'],
    'Prono World': ['prono world', 'pronoworld'],
    'YOUENN YA PRONOS': ['youenn'],
}

_extra = os.path.join(HERE, 'canaux-en-plus.txt')  # « Nom affiché = mot du titre Telegram, autre mot » (une ligne par canal)
if os.path.exists(_extra):
    for _l in open(_extra, encoding='utf-8'):
        if '=' in _l and not _l.lstrip().startswith('#'):
            _n, _k = _l.split('=', 1)
            CANAUX[_n.strip()] = [k.strip().lower() for k in _k.split(',') if k.strip()]


def norm(s):
    # NFKD : ramène aussi les lettres « stylisées » (𝑷𝒓𝒐𝒏𝒐 𝑾𝒐𝒓𝒍𝒅) à des lettres normales
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode().lower()
    return ' '.join(''.join(c if c.isalnum() else ' ' for c in s).split())


def canal_of(title):
    t = norm(title)
    for name, keys in CANAUX.items():
        if any(k in t for k in keys):
            return name
    return None


def log(msg):
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    line = time.strftime('%d/%m %H:%M:%S ') + msg
    print(line)
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def read_conf():
    p = os.path.join(HERE, 'telegram.txt')
    if not os.path.exists(p):
        sys.exit('Fichier telegram.txt absent : voir la mise en route en haut de canaux_pc.py.')
    conf = {}
    for line in open(p, encoding='utf-8'):
        if '=' in line:
            k, v = line.split('=', 1)
            conf[k.strip().lower()] = v.strip()
    if not conf.get('api_id', '').isdigit() or not conf.get('api_hash'):
        sys.exit('telegram.txt doit contenir api_id=… (chiffres) et api_hash=…')
    return int(conf['api_id']), conf['api_hash']


def token():
    p = os.path.join(HERE, 'jeton-canal.txt')
    if not os.path.exists(p):
        sys.exit('jeton-canal.txt absent (jeton du Worker).')
    return open(p, encoding='utf-8').read().strip()


def signaler(titre, detail=''):
    """Journal d'erreurs de l'app (Réglages, administrateur) : ne doit jamais gêner l'écoute."""
    try:
        req = urllib.request.Request(WORKER.rsplit('/', 1)[0] + '/erreur', method='POST',
                                     data=json.dumps({'source': 'canaux-pc', 'titre': titre[:160], 'detail': detail[:500]}).encode('utf-8'),
                                     headers={'X-Canal-Token': token(), 'Content-Type': 'application/json'})
        urllib.request.urlopen(req, timeout=10).read()
    except BaseException:
        pass


ETAT = os.path.join(HERE, 'resultats', 'canaux-pc-etat.json')  # dernier message transmis de chaque canal


def etat_lire():
    try:
        return json.load(open(ETAT, encoding='utf-8'))
    except Exception:
        return {}


def etat_ecrire(e):
    os.makedirs(os.path.dirname(ETAT), exist_ok=True)
    json.dump(e, open(ETAT, 'w', encoding='utf-8'))


def send(name, text, tok, at=None, message_id=None):
    """Texte brut vers le Worker (le plus robuste) ; 3 essais. at = heure du message (ms) pour un message rattrapé."""
    q = {'canal': name}
    if message_id:
        q['message_id'] = str(message_id)
    if at:
        q['at'] = str(int(at))
    url = WORKER + '?' + urllib.parse.urlencode(q)
    for i in range(3):
        try:
            req = urllib.request.Request(url, data=text.encode('utf-8'), method='POST',
                                         headers={'Content-Type': 'text/plain; charset=utf-8', 'X-Canal-Token': tok,
                                                  'User-Agent': 'analyste-canaux-pc'})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status
        except Exception as e:  # réseau coupé, Worker indisponible : on réessaie
            err = e
            time.sleep(5 * (i + 1))
    log(f'échec d’envoi ({name}) : {err}')
    return None


def send_ia(name, text, tok, at, message_id):
    """OBSERVATION : l'IA locale (Ollama) étiquette chaque ligne du message déjà transmis ; l'étiquette est jointe au message côté
    Worker (?ia_seul=1) et sert seulement à comparer avec la lecture par règles. Ollama éteint ou lent : rien n'est envoyé."""
    if not message_id or not at:
        return
    try:
        sys.path.insert(0, HERE)
        import canaux_ia
        et = canaux_ia.etiqueter(text)
    except Exception:
        return
    if not et:
        return
    q = {'canal': name, 'message_id': str(message_id), 'at': str(int(at)), 'ia_seul': '1'}
    try:
        req = urllib.request.Request(WORKER + '?' + urllib.parse.urlencode(q), data=json.dumps({'texte': text, 'ia': et}).encode('utf-8'), method='POST',
                                     headers={'Content-Type': 'application/json; charset=utf-8', 'X-Canal-Token': tok, 'User-Agent': 'analyste-canaux-pc'})
        urllib.request.urlopen(req, timeout=20).read()
    except Exception as e:
        log(f'étiquettes IA non envoyées ({name}) : {e}')


async def texte_de(m):
    """Texte du message + texte lu dans l'image (capture de pronos) avec la reconnaissance intégrée à Windows."""
    text = (m.raw_text or '').strip()
    if not getattr(m, 'photo', None):
        return text
    try:
        import subprocess
        import tempfile
        d = tempfile.mkdtemp(prefix='canal-img-')
        f = await m.download_media(file=os.path.join(d, 'img.jpg'))
        r = await asyncio.to_thread(subprocess.run, ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(HERE, 'ocr_image.ps1'), f],
                                    capture_output=True, timeout=90, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        lu = r.stdout.decode('utf-8', 'ignore').strip()
        try:
            os.remove(f); os.rmdir(d)
        except Exception:
            pass
        if len(lu) >= 8:
            log(f'image lue ({len(lu)} caractères)')
            return (text + '\n' if text else '') + lu
    except Exception as e:
        log(f'image non lue : {e!r}')
    return text


async def main():
    from telethon import TelegramClient, events
    api_id, api_hash = read_conf()
    tok = token()
    # reconnexion sans limite (mise en veille du PC, coupure internet) : sinon le programme s'arrête en silence
    client = TelegramClient(os.path.join(HERE, 'canaux_pc'), api_id, api_hash, connection_retries=None, retry_delay=15, auto_reconnect=True)
    if '--connexion' in sys.argv:
        await client.start()  # demande le numéro puis le code (dans cette fenêtre)
    else:
        await client.connect()
        if not await client.is_user_authorized():
            sys.exit('Pas encore connecté : lance d’abord « Connexion Telegram.bat ».')
    # canaux suivis parmi les discussions du compte
    # canal officiel (diffusion, icône mégaphone) en priorité : le groupe de discussion des abonnés, qui porte souvent le
    # même nom, n'est écouté que si le canal n'a pas de version diffusion (ex. BSM - Hotline, qui est un groupe)
    diff, grp = {}, {}
    async for d in client.iter_dialogs():
        name = canal_of(d.name)
        if not name or not (d.is_channel or d.is_group):
            continue
        (diff if getattr(d.entity, 'broadcast', False) else grp).setdefault(name, []).append(d.id)
    ids = {}
    for name in CANAUX:
        for i in diff.get(name) or grp.get(name) or []:
            ids[i] = name
    ignores = [n for n in grp if n in diff]
    if ignores:
        log('Groupes de discussion ignorés (on garde le canal officiel) : ' + ', '.join(sorted(ignores)))
    found = sorted(set(ids.values()))
    log(f'Canaux reconnus ({len(found)}/{len(CANAUX)}) : {", ".join(found) or "aucun"}')
    missing = [n for n in CANAUX if n not in found]
    if missing:
        log('Non trouvés (titre différent ou pas abonné) : ' + ', '.join(missing))
    if '--liste' in sys.argv:
        await client.disconnect()
        return

    etat = etat_lire()

    @client.on(events.NewMessage(chats=list(ids.keys())))
    async def on_msg(ev):
        vus[f'{ev.chat_id}:{ev.id}'] = (ev.message.raw_text or '').strip()
        text = await texte_de(ev.message)
        etat[str(ev.chat_id)] = max(ev.id, etat.get(str(ev.chat_id), 0)); etat_ecrire(etat)
        if len(text) < 4:  # image seule, autocollant : rien à analyser
            return
        name = ids.get(ev.chat_id) or canal_of(getattr(ev.chat, 'title', ''))
        st = await asyncio.to_thread(send, name, text, tok, ev.message.date.timestamp() * 1000, ev.id)
        log(f'{name} : message transmis ({st}) — {text[:70].replace(chr(10), " ")}')
        asyncio.create_task(asyncio.to_thread(send_ia, name, text, tok, ev.message.date.timestamp() * 1000, ev.id))

    vus = {}  # texte déjà transmis de chaque message (id) : pour ne renvoyer que les vraies modifications

    @client.on(events.MessageEdited(chats=list(ids.keys())))
    async def on_edit(ev):
        # une réaction ou un compteur de vues déclenche aussi « modifié » : on ne renvoie que si le TEXTE a changé
        cle, brut = f'{ev.chat_id}:{ev.id}', (ev.message.raw_text or '').strip()
        if vus.get(cle) == brut or (ev.message.edit_date is None):
            return
        vus[cle] = brut
        text = await texte_de(ev.message)
        if len(text) < 4:
            return
        name = ids.get(ev.chat_id) or canal_of(getattr(ev.chat, 'title', ''))
        at = ev.message.date.timestamp() * 1000 if ev.message.date else None
        st = await asyncio.to_thread(send, name, text, tok, at, ev.id)
        log(f'{name} : message modifié transmis ({st}) — {text[:70].replace(chr(10), " ")}')
        if at:
            asyncio.create_task(asyncio.to_thread(send_ia, name, text, tok, at, ev.id))

    # rattrapage : messages publiés pendant que l'écoute était arrêtée (PC éteint, veille), 36 h au plus, 40 par canal
    depuis = time.time() - 36 * 3600
    if not etat:  # première fois : on repart du dernier message transmis noté au journal (pas de doublons)
        try:
            for line in reversed(open(LOG, encoding='utf-8').read().splitlines()):
                if 'message transmis' in line:
                    t = time.mktime(time.strptime(f'{time.localtime().tm_year} {line[:14]}', '%Y %d/%m %H:%M:%S'))
                    depuis = max(depuis, t + 1)
                    break
        except Exception:
            pass
    n = 0
    file_ia = []  # messages rattrapés à étiqueter par l'IA locale, un par un en arrière-plan (Ollama traite une demande à la fois)
    for cid, name in ids.items():
        last = etat.get(str(cid), 0)
        msgs = []
        async for m in client.iter_messages(cid, limit=40, min_id=last):
            if m.date.timestamp() < depuis:
                break
            msgs.append(m)
        for m in reversed(msgs):
            text = await texte_de(m)
            etat[str(cid)] = max(m.id, etat.get(str(cid), 0))
            if len(text) < 4:
                continue
            st = await asyncio.to_thread(send, name, text, tok, m.date.timestamp() * 1000, m.id)
            n += 1
            file_ia.append((name, text, tok, m.date.timestamp() * 1000, m.id))
            log(f'{name} : message rattrapé ({st}) — {text[:60].replace(chr(10), " ")}')
        etat_ecrire(etat)
    if n:
        log(f'{n} message(s) rattrapé(s).')

    async def ia_file(items):
        for it in items:
            await asyncio.to_thread(send_ia, *it)
    if file_ia:
        asyncio.create_task(ia_file(file_ia))
        log(f'{len(file_ia)} message(s) rattrapé(s) à étiqueter par l’IA locale (en arrière-plan).')

    log('Écoute en cours (lecture seule). Pour arrêter : « Arreter canaux PC.bat ».')
    await client.run_until_disconnected()
    log('Connexion à Telegram perdue.')


if __name__ == '__main__':
    one_shot = '--connexion' in sys.argv or '--liste' in sys.argv
    if not one_shot:  # une seule écoute à la fois (double lancement au démarrage de Windows)
        _verrou = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            _verrou.bind(('127.0.0.1', 47831))
        except OSError:
            log('Écoute déjà lancée : cette copie s’arrête.')
            sys.exit(0)
    while True:
        try:
            asyncio.run(main())
        except KeyboardInterrupt:
            break
        except SystemExit as e:  # sans fenêtre (pythonw), le message ne se verrait pas : on l'écrit au journal
            if e.code not in (None, 0):
                log(f'Arrêt : {e.code}')
            raise
        except Exception as e:
            log(f'Erreur : {e!r}')
            signaler('Écoute des canaux interrompue', repr(e))
        if one_shot:
            break
        # la connexion a lâché (veille, coupure) : on relance l'écoute au lieu de s'arrêter
        log('Nouvelle tentative dans 30 secondes.')
        time.sleep(30)
