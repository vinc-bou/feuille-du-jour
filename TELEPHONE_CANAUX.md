# Envoyer les pronos de tes canaux Telegram à L'Analyste (téléphone Android)

Le téléphone lit la notification Telegram d'un de tes 8 canaux et l'envoie à ton app privée.
Ta session Telegram ne quitte jamais le téléphone. Pour l'instant (phase 1), L'Analyste range simplement les messages
dans son journal ; la contre-analyse viendra plus tard.

## 1. Telegram
- Notifications ACTIVÉES pour les 8 canaux : PronoVision (groupe privé), ZE NOTORIOUS, BSM - Hotline, Team SHARP Dorado,
  SMART BET, PRONOS IA, Prono World, YOUENN YA PRONOS.
- Paramètres > Notifications : « Aperçu du message » activé (sinon la notification dit seulement « Nouveau message »).

## 2. MacroDroid (Play Store, gratuit)
Nouvelle macro :
- **Déclencheur** : Notification > Notification reçue > application **Telegram** > « Tout contenu ».
- **Contrainte** : Notification > Titre de la notification > **correspond (regex)** :
  `PronoVision|ZE NOTORIOUS|BSM|SHARP|Dorado|SMART BET|PRONOS IA|Prono World|YOUENN`
- **Action** : Web > Requête HTTP
  - Méthode : **POST**
  - Adresse : `https://<adresse de ton app>/canal?canal=[notification_title]`
    (l'adresse que tu ouvres pour L'Analyste, suivie de /canal)
  - En-tête : `X-Canal-Token` = le jeton du fichier `jeton-canal.txt` (sur le PC, jamais publié)
  - Type de contenu : **text/plain**
  - Corps : `[notification]`
- Désactive l'optimisation de batterie pour MacroDroid (Paramètres Android > Applications > MacroDroid > Batterie).

## 3. Vérifier
Attends un prono d'un des canaux, puis ouvre `https://<adresse de ton app>/api/canaux` en étant connecté avec le
compte admin : les messages reçus s'affichent (les plus récents d'abord). Réponse « refusé » = jeton faux ; « texte vide » = aperçu désactivé dans Telegram.

## Limites connues (V1)
- Un message très long peut être coupé par Android.
- Les images (pronos en capture d'écran) ne passent pas.
- Un message modifié après coup n'est pas renvoyé.
Si ces limites gênent : V2 avec Termux + Telethon (texte complet, modifications, rattrapage).

## En attendant le téléphone : écoute depuis le PC
Fonctionne seulement quand le PC est allumé. Lecture seule : rien n'est jamais envoyé sur Telegram.
1. Va sur https://my.telegram.org, connecte-toi avec ton numéro, ouvre « API development tools » et crée une application
   (nom et description libres). Note **api_id** et **api_hash**.
2. Dans le dossier de l'app, crée le fichier `telegram.txt` (jamais publié) :
   ```
   api_id=1234567
   api_hash=colle_ici_ton_api_hash
   ```
3. Double-clique **Connexion Telegram.bat** : tape ton numéro (+33…), puis le code que Telegram t'envoie. La fenêtre affiche
   les canaux reconnus (8 attendus) ; ferme-la.
4. Ensuite, double-clique **Canaux PC.bat** (fenêtre réduite) : chaque prono part à l'Analyste, le verdict arrive sur ntfy.
   Pour le démarrage automatique : touche Windows + R, tape `shell:startup`, et copie un raccourci de « Canaux PC.bat » dedans.
Journal : `resultats/canaux-pc.log`. Si le téléphone envoie aussi le même message, il n'est traité qu'une fois.
