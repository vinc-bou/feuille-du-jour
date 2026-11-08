# PROGRESS — L’Analyste (ex-« Feuille du jour » ; dossier, dépôt et tâches Windows gardent l’ancien nom)

## État : V1 fonctionnelle et testée (2026-11-06)

## Structure
- `index.html` + `css/style.css` : interface (Sélection, Combinés, Matchs, Historique, Réglages).
- `js/config.js` : compétitions, coefficients de championnat, derbys, surfaces tennis, réglages.
- `js/core.js` : stockage IndexedDB, maths (Poisson, binomiale négative, loi normale), dates.
- `js/data.js` : téléchargement ESPN + cache (clé préfixée `v2|`, à changer si le format évolue).
- `js/soccer.js`, `js/tennis.js`, `js/basket.js` : modèles et vérification des résultats.
- `js/engine.js` : orchestration, top 100, combinés, historique.
- `Lancer.bat` : ouverture via un petit serveur local (python) si besoin.

## Fait
- Source gratuite ESPN validée (sans clé, CORS ouvert). Requêtes : `dates=AAAA&limit=1000` (foot),
  `dates=AAAAMM` (tennis, NBA), `dates=AAAAMMJJ` (jour).
- Foot : Poisson pondéré + Dixon-Coles, dom/ext, corners/cartons (binomiale négative), buteurs,
  revenants, trous d'air (saisons passées), enjeu de fin de saison, fatigue, trêve, derbys, séries,
  surprises par journée + matchs pièges.
- Tennis : Elo global + surface, face-à-face, fatigue, modèle jeu par jeu (sets, jeux, handicaps).
- NBA : forces att/déf, dos-à-dos, blessés, écart/total en loi normale.
- Cote juste minimale réglable (défaut 1,15) ; max 2 paris par match (assoupli si < 100).
- Backtest 6 semaines (foot 466 matchs, tennis 1491, NBA 107) : bien calibré
  (ex. foot 74,7 % annoncé / 77 % réel ; tennis 87 % / 87,6 %).
- Correctif : saisons ESPN identifiées par année + slug (certaines ligues : « regular-season »).

## Données ouvertes (2026-11-06, V1.1)
- `serveur.py` (Python standard) : sert l'app + /api/fd (football-data.co.uk), /api/fd-fixtures, /api/tm
  (résumé Transfermarkt construit une fois dans `cache/`, ~55 Mo de fichiers bruts). Lancer.bat l'utilise.
- `js/extras.js` : liaison des noms par date + score ; xG, arbitres (Angleterre/Écosse), cotes moyennes,
  revenants Transfermarkt confirmés par l'effectif ESPN (roster).
- Cotes du jour ESPN (DraftKings) en secours si football-data n'a pas publié (marché sur 16/19 matchs testés).
- Backtest : bookmakers poids 0,7 → Brier 1N2 0,580 → 0,567 ; xG poids 0,5 → léger gain. Réglés dans soccer.js (XGW, MKW).

## Euroligue + EuroCup (2026-11-06, V1.2)
- API officielle publique `api-live.euroleague.net/v1/schedules|results?seasonCode=E2026|U2026` (XML, 3 saisons).
- Autorisation navigateur (CORS) instable côté Euroligue → passage par `serveur.py` (/api/euro), lecture directe en secours.
- Heures données en heure d'Europe centrale. Pas de score par quart-temps → pas de paris mi-temps.
- Backtest 6 semaines : Euroligue 66,6 % annoncé / 66,8 % réel (60-75 %), EuroCup légèrement prudente.

## Test à l'aveugle (2026-11-06, V1.3)
- Boutons « Avant-hier » / « Hier » : l'app se place au jour J à 6 h, n'utilise que les matchs joués avant
  (cotes d'avant-match archivées football-data, pas d'effectifs ni de blessés actuels), puis note la sélection.
- Résultats : 5/11 → 79/100 (79 % réel / 83 % annoncé) ; 6/11 → 86/99 (87 % / 84 %).
- App déplacée sur le Bureau (OneDrive) : `Feuille du jour`. `serveur.py [port]` refuse un port déjà pris.

## Analyse automatique + compositions (2026-11-06, V1.4)
- Tâches Windows (installer-tache.ps1 / desinstaller-tache.ps1) : « analyse 00h10 » (quotidienne, réveil du PC,
  rattrapage si manquée) et « ouverture de session » (auto.py --si-besoin).
- auto.py : démarre serveur.py caché (pythonw), ouvre l'app dans Edge invisible (?auto=1, profil `profil-auto/`),
  attend resultats/dernier.json, notification Windows. Journal : resultats/auto.log.
- ESPN refuse les navigateurs invisibles (403) → en mode auto, requêtes ESPN relayées par /api/espn.
- Toute analyse (auto ou manuelle) est enregistrée sur le serveur ; l'app la recharge à l'ouverture.
- surveillance.py (dans le serveur) : compo ESPN (summary, ~1 h avant), alerte seulement si un pari est touché :
  buteur remplaçant/absent, joueur clé (≥ 30 % des buts) remplaçant/absent + pari qui compte sur son équipe,
  ≥ 5 titulaires changés vs dernier match de la même compétition, forfait tennis. Pas de doublon.
- Alertes : notification Windows + bandeau dans l'app (/api/alerts). Basket : pas de surveillance des compos.

## Version en ligne GitHub (2026-11-06, V1.5)
- Dépôt public github.com/vinc-bou/feuille-du-jour (identité git anonyme noreply), page :
  https://vinc-bou.github.io/feuille-du-jour/ (lit en-ligne/dernier.json et en-ligne/alertes.json).
- Workflows : analyse.yml (cron 22:10 et 23:10 UTC, ne tourne que s'il est 00-01 h à Paris ; Chrome invisible ;
  cache actions pour cache/ et profil-auto/), compos.yml (toutes les 15 min, seulement si un match de la
  sélection est dans 80 min). Résultats en ligne dans en-ligne/ (FEUILLE_RESULTATS), jamais dans resultats/.
- Alertes téléphone : application ntfy, sujet dans le secret NTFY_TOPIC (copie locale non publiée :
  abonnement-ntfy.txt). Premier essai sur GitHub : 100 paris, 44 matchs en 58 s, ESPN accepte GitHub.
- Fichiers de l'app versionnés (?v=5 dans index.html) : augmenter à chaque mise à jour.

## Tous les matchs des bookmakers : API-Football gratuit (2026-11-06, V1.6)
- Clé dans le secret GitHub APIFOOTBALL_KEY (jamais en clair). Formule Free : 100 req/jour/sport, 10/min,
  dates hier-aujourd'hui-demain seulement, saison en cours bloquée pour classements/historique,
  odds?date limité à 3 pages (30 matchs) ; odds?fixture OK ; quota remis à 0 h UTC.
- collecte_api.py (avant l'analyse de nuit) : foot = matchs du jour + 3 pages de cotes + ~80 cotes match par
  match (priorité : non couverts par ESPN, D1, pays européens, sans jeunes/réserves) ; basket, hockey, handball,
  volley, rugby = matchs du jour + cotes match par match (compétitions prioritaires). Probabilités = moyenne
  des bookmakers marge retirée (Pinnacle ×3). Sortie privée cache/api/AAAAMMJJ.json (non publiée, conditions
  API) + en-ligne/scores-api.json (scores, pour l'historique).
- js/marche.js : analyses « marché » pour les matchs non analysés en détail ; Pinnacle sert aussi d'avis du
  marché pour les matchs ESPN. Test 06/11 : 108 matchs analysés (44 avant), 6 sports.
- PC sans clé : pas de données marché en local ; l'app du PC affiche la version en ligne si plus complète.

## Sélection, recherche, direct (2026-11-06, V1.7-V1.11)
- Tri par colonne (2e clic = inverse), fourchette de cotes (nouveau top 100). Apostrophes JS : utiliser ’ ;
  vérifier avec `node -e "new Function(...)"`. Heredoc Python : écrire les regex en chaîne brute.
- js/pourquoi.js (App.why) : « Pourquoi ce pari », enregistré dans l'historique avec facteurs et heure.
- Recherche fixe en haut (équipe, joueur, compétition, date). Grosses cotes 5/10/15 (hardCombos, kind 'hard').
- Exclus (hors_winamax / marche.exclu) : Russie, Biélorussie, jeunes U15-U23, réserves, Primavera.
- Cote mini 1,03. Onglet « En direct » (ESPN chaque minute, engine.live ; suspendus jamais réglés, engine.paused).
  Tennis : heure « ≈ ». Case « Joué » → engine.togglePlayed (extra:true si hors top 100, exclu des stats).

## Bilans, calendrier, portefeuille + retards GitHub (2026-11-07, V1.12)
- 7/11 : crons GitHub retardés de 3 h → analyse sautée (contrôle « minuit »). analyse.yml : crons de secours
  jusqu'à 4 h 25 UTC, lance si 0-7 h Paris et en-ligne/AAAAMMJJ.json absent ; workflow_dispatch toujours.
- Historique refait : Hier / semaine / mois / année / depuis le début (texte simple + barre empilée + SVG par
  sport, fiabilité, type, jour par jour), calendrier mensuel cliquable, « Mes paris joués » par période.
- Portefeuille de l'app (V1.13) : engine.appPicks à chaque analyse (r.app, sérialisé) → jusqu'à 3 « bonnes cotes »
  (foot 1N2/DC, p calcul ≥ p marché + 3 pts, cote estimée 1/(p marché × 1,05), 1,4-3,5) + 3 « sûrs » (1,30-2,30,
  cote mini × 0,91 : Winamax ≈ 1,18 pour 1,30) ; jamais marché seul, piège, conf < 0,6, match commencé. Historique : v.app {odd, kind, pm}.
  100 € au départ, mise 3 % du solde du matin. Analyse sans r.app (ancienne) : choix fait au chargement (hist2|).

## Paris qui rapportent (2026-11-07, V1.14)
- engine.valueOf(b) : foot 1N2 / DC / ±2,5 buts avec avis du marché ; cote Winamax = 0,875 / p marché (relevés 7/11),
  ev = p × cote ; gardé si p ≥ 0,40, conf ≥ 0,6, ev ≤ 1,25. Filtre Sélection « Paris qui rapportent » (ev ≥ 1,02,
  tri par ev). appPicks « bonnes cotes » = même calcul (ev ≥ 1,03, cote 1,4-3,5). serialize garde aussi ces paris.
- Constat 6/11 : 2 € × 100 paris (cotes 1,15-1,29) → 82 G / 12 P ; +9,9 € à la cote mini, −7,9 € à la cote Winamax.

## Historique en « fromages » (2026-11-07, V1.15)
- Période « Aujourd’hui » ajoutée. Barres remplacées par 4 donuts SVG (pieHtml) : sport, fiabilité, type, cote mini
  (tranches 1,03-1,10 / 1,11-1,20 / 1,21-1,49 / 1,50-1,95 / 1,96+)
  (part = nb de paris, légende = réussite) ; clic part/légende → state.hv.pie → détail des paris (pieDetail).
  Palette catégorielle validée (dataviz) sur fond #0f1113, 6 couleurs + « Autres » gris.

## Nom + horloge (2026-11-08, V1.16)
- Nom « L’Analyste » (titre, en-tête, notifications). Horloge LED 7 segments (SVG dessiné en JS, script inline index.html, jaune doré var(--accent)).

## Refonte « premium » V2 (2026-11-08, V2.0)
- Logo « A qui monte » (A blanc #f2efe9, courbe vert pelouse) ; accent vert #2fbf71 partout (plus de doré : « fait IA »).
  icons/ (logo.svg, PNG 180/192/512 + maskable faits avec PIL), manifest.webmanifest : installable plein écran.
- Coque : menu latéral (#tabs, PC), barre d'onglets en bas + menu « Plus » (#tabbar, #moresheet, ≤ 860 px),
  en-tête : salutation + date, horloge LED au centre, recherche, jours + Analyser (cachés sur téléphone).
- Onglet « Accueil » (state.tab 'home', renderHome dans ui.js) : pari phare (1er du top pas commencé, anneau animé,
  pourquoi, compte à rebours), chiffres d'hier, 6 cartes de paris, direct, grosse cote, portefeuille, « bientôt ».
  Onglet « Portefeuille » à part (renderWallet). data-openbet / data-gohist / data-play sur boutons. Pastille direct.
- Sélection sur téléphone : filtres repliés derrière « Filtres et tri ». maquette.html / logos.html gardés pour mémoire.
- Alertes compo (8/11) : celles du PC (serveur.py) n'arrivaient pas sur le site → surveillance.publish_online
  (gh api PUT en-ligne/alertes.json, auteur noreply, actif au prochain redémarrage du serveur local) ; un match
  en erreur ne bloque plus les autres ; app : sameMatch (numéro OU équipes + heure), carte d'alerte sur l'Accueil.
  Crons GitHub « */15 » très irréguliers (toutes les ~3-7 h) : la surveillance du PC reste la plus fiable.
- À faire : cartes pour Combinés/Matchs, finitions éventuelles selon l'avis de l'utilisateur.

## Sources étudiées et écartées (2026-11-06)
- API-Football (blessés, entraîneurs) : gratuit avec compte + clé personnelle → proposé, non intégré.
- Archive tennis Sackmann (miroir) : arrêtée au 25/06/2026. TML-Database : 2026 incomplet. ClubElo : en panne.

## Limites connues
- Pas d'Euroligue / Betclic Élite (absentes de la source), pas de changement d'entraîneur (aucune source
  gratuite à jour : Transfermarkt arrêté au 6/07/2026), arbitres seulement Angleterre/Écosse,
  pas de compositions, pas de cotes Winamax. Tennis : pas de source ouverte joignable (JeffSackmann introuvable).
- Accès téléphone : nécessite d'héberger les fichiers (ex. GitHub Pages, gratuit) — non fait.

## À faire / idées
- Nom définitif de l'app.
- Hébergement gratuit pour le téléphone.
- Suivre l'historique réel quelques semaines puis réajuster les modèles.
