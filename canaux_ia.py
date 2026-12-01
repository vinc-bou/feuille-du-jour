"""Lecture des lignes d'un message de canal par une IA LOCALE (Ollama, sur ce PC : gratuit, rien ne sort).
Phase d'OBSERVATION : l'étiquette de chaque ligne (prono / rappel / combiné / pub / commentaire / titre) est seulement enregistrée
avec le message ; elle ne change aucun prono. L'app compare ensuite avec la lecture par règles (Réglages > suivi, admin).
Si Ollama est éteint ou lent, on n'étiquette pas : le message est traité normalement par les règles."""
import json
import time
import urllib.request

MODELE = 'qwen2.5:7b'
URL = 'http://localhost:11434/api/chat'
MAX_LIGNES, MAX_SECONDES = 40, 150
EX = [
    ('⚽️ Sinayoko décisif @1.85 🇲🇱 (Paris FC) - décisif 13 fois en 9 matchs', 'prono'),
    ('⚽️ Fullkrug @2.60 🇩🇪 (Werder) - 8 buts sur ses 5 derniers matchs.', 'prono'),
    ('🎾 Victoire Arthur Fils @3.00 🇫🇷 (20h30)', 'prono'),
    ('Plus de 21,5 jeux entre Medvedev et Cobolli à 1,51.', 'prono'),
    ('⚽️ Auxerre vs Paris FC @1.65 🇫🇷 - comme dans 8 des 9 matchs d’Auxerre', 'prono'),
    ('⚽️ Victoire Brighton @1.80 ✅', 'rappel'),
    ('Ça a failli passer pour Archer @3.50 et le combiné @12.95 🥵', 'rappel'),
    ('Kecmanovic gagne un set ✅ il a même gagné le match contre Rinderknech 💪', 'rappel'),
    ('👉 Combiné @3.55 😎', 'combine'),
    ('Combiné @12.95', 'combine'),
    ('Shelton a gagné en 2 sets, ce qui implique deux choses :', 'commentaire'),
    ('Vous êtes chauds pour aujourd’hui l’équipe ?! 🔥', 'commentaire'),
    ('⚠️ À 3.00, la cote est intéressante MAIS le plus sage reste d’attendre', 'commentaire'),
    ('⚡ ➡️ LIEN D’INSCRIPTION BETWINNER', 'pub'),
    ('SUPER FUN 1XBET 🚀', 'pub'),
    ('Play and win 🤩🤩', 'pub'),
    ('CAGLIARI - MILAN AC', 'titre'),
    ('_BUTEURS', 'titre'),
]
SYS = ("Tu classes UNE ligne d'un message de canal de pronostics sportifs (français), avec la ligne précédente comme contexte.\n"
       "Types : prono = pari NOUVEAU à jouer (avec ou sans cote) ; rappel = résultat d'un pari déjà joué (✅, validé, gagné, perdu, « ça a failli passer ») ; "
       "combine = cote d'un combiné (plusieurs pronos multipliés) ; pub = bookmaker, lien, bonus, abonnement ; commentaire = explication, conseil, salutation, "
       "sans pari nouveau ; titre = nom de rubrique ou de match sans pari.\n"
       'Réponds UNIQUEMENT par {"type":"...","cote":<nombre écrit dans la ligne ou null>}.\nExemples réels :\n'
       + '\n'.join(f'« {l} » -> {{"type":"{t}"}}' for l, t in EX))
TYPES = {'prono', 'rappel', 'combine', 'pub', 'commentaire', 'titre'}


def _classe(ligne, prev):
    corps = {'model': MODELE, 'stream': False, 'format': 'json', 'keep_alive': '30m',
             'options': {'temperature': 0, 'num_ctx': 4096, 'num_predict': 40},
             'messages': [{'role': 'system', 'content': SYS},
                          {'role': 'user', 'content': f'Ligne précédente : « {(prev or "")[:120]} »\nLigne à classer : « {ligne[:300]} »'}]}
    req = urllib.request.Request(URL, data=json.dumps(corps).encode('utf-8'), headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(req, timeout=30) as r:
        v = json.loads(json.loads(r.read().decode('utf-8'))['message']['content'])
    t = v.get('type') if isinstance(v, dict) else None
    return t if t in TYPES else None


def etiqueter(texte):
    """[{'l': début de la ligne, 't': type}] pour chaque ligne utile, ou None si Ollama ne répond pas."""
    lignes = [s.strip() for s in str(texte).split('\n') if s.strip() and any(c.isalnum() for c in s)][:MAX_LIGNES]
    if not lignes:
        return None
    t0, out = time.time(), []
    for i, l in enumerate(lignes):
        if time.time() - t0 > MAX_SECONDES:
            return None  # trop lent : on n'étiquette pas à moitié
        try:
            t = _classe(l, lignes[i - 1] if i else '')
        except Exception:
            return None  # Ollama éteint
        if t:
            out.append({'l': l[:60], 't': t})
    return out or None
