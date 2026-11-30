# PROGRESS — L’Analyste (ex-« Feuille du jour » ; dossier, dépôt et tâches Windows gardent l’ancien nom)
## Structure : index.html + css/style.css (interface) ; js/config.js (compétitions, coefs, derbys) ; js/data.js (ESPN + cache
## clé `v2|`) ; js/soccer.js, tennis.js, basket.js (modèles) ; js/engine.js (orchestration, top 100, combinés, historique). Fait V1-V1.3 (06/11) :
## Analyse automatique + compositions (2026-11-06, V1.4)
  rattrapage si manquée) et « ouverture de session » (auto.py --si-besoin).
  attend resultats/dernier.json, notification Windows. Journal : resultats/auto.log.
  buteur remplaçant/absent, joueur clé (≥ 30 % des buts) remplaçant/absent + pari qui compte sur son équipe,
  ≥ 5 titulaires changés vs dernier match de la même compétition, forfait tennis. Pas de doublon.

## Version en ligne GitHub (2026-11-06, V1.5)
  https://vinc-bou.github.io/feuille-du-jour/ (lit en-ligne/dernier.json et en-ligne/alertes.json).
  cache actions pour cache/ et profil-auto/), compos.yml (toutes les 15 min, seulement si un match de la
  sélection est dans 80 min). Résultats en ligne dans en-ligne/ (FEUILLE_RESULTATS), jamais dans resultats/.
  abonnement-ntfy.txt). Premier essai sur GitHub : 100 paris, 44 matchs en 58 s, ESPN accepte GitHub.
## Tous les matchs des bookmakers : API-Football gratuit (2026-11-06, V1.6)
  dates hier-aujourd'hui-demain seulement, saison en cours bloquée pour classements/historique,
  odds?date limité à 3 pages (30 matchs) ; odds?fixture OK ; quota remis à 0 h UTC.
  match (priorité : non couverts par ESPN, D1, pays européens, sans jeunes/réserves) ; basket, hockey, handball,
  volley, rugby = matchs du jour + cotes match par match (compétitions prioritaires). Probabilités = moyenne
  des bookmakers marge retirée (Pinnacle ×3). Sortie privée cache/api/AAAAMMJJ.json (non publiée, conditions
  API) + en-ligne/scores-api.json (scores, pour l'historique).
  marché pour les matchs ESPN. Test 06/11 : 108 matchs analysés (44 avant), 6 sports.
## Sélection, recherche, direct (2026-11-06, V1.7-V1.11)
- Tri par colonne (2e clic = inverse), fourchette de cotes (nouveau top 100). Apostrophes JS : utiliser ’ ;
  vérifier avec `node -e "new Function(...)"`. Heredoc Python : écrire les regex en chaîne brute.
- js/pourquoi.js (App.why) : « Pourquoi ce pari », enregistré dans l'historique avec facteurs et heure.
- Recherche fixe en haut (équipe, joueur, compétition, date). Grosses cotes 5/10/15 (hardCombos, kind 'hard').
- Exclus (hors_winamax / marche.exclu) : Russie, Biélorussie, jeunes U15-U23, réserves, Primavera.
- Cote mini 1,03. Onglet « En direct » (ESPN chaque minute, engine.live ; suspendus jamais réglés, engine.paused).
  Tennis : heure « ≈ ». Case « Joué » → engine.togglePlayed (extra:true si hors top 100, exclu des stats).

## Bilans, calendrier, portefeuille + retards GitHub (2026-11-07, V1.12)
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

## Historique : fromages, tri (hsort), cartes par jour (équipes puis pari), cote mini + W (v.wx) ; fenêtre d’analyse (openSheet)
- Période « Aujourd’hui » ajoutée. Barres remplacées par 4 donuts SVG (pieHtml) : sport, fiabilité, type, cote mini
  (tranches 1,03-1,10 / 1,11-1,20 / 1,21-1,49 / 1,50-1,95 / 1,96+)
  (part = nb de paris, légende = réussite) ; clic part/légende → state.hv.pie → détail des paris (pieDetail).
  Palette catégorielle validée (dataviz) sur fond #0f1113, 6 couleurs + « Autres » gris.
- Nom « L’Analyste » + horloge LED 7 segments (SVG en JS, script inline index.html) (08/11, V1.16).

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
## Winamax, buteurs, compo, TV (2026-11-08, V2.1)
- winamax.json (liste fournie par l'utilisateur, winamax-competitions.md) : règles pays -> regex par sport ; js/winamax.js
  (compOk pour les analyses « marché », betOk : pas de groupe « Score », pas de « But dans chaque mi-temps ») ;
  collecte_api.hors_winamax(m, sport) l'utilise aussi (quota). Compétitions écartées listées dans Réglages.
- Onglet Buteurs (renderScorers) ; serialize garde les paris « Buteur ». Statut dans la compo (b.lineup).
- Compo officielle : surveillance.check_soccer écrit compos.json (joueurs clés/buteurs absents ou remplaçants, rotation)
  pour les 2 équipes, publié via gh api (PC) ; /api/compos. js/compo.js recalcule les paris du match (Poisson, delta
  sur la valeur de la nuit, b.p0 gardé, b.adj), reclasse le top, historique v.adj. Matchs « api: » ignorés (400 ESPN).
- TV : tv.py -> en-ligne/tv.json (France : footmercato.net/live, robots OK ; autres pays : TheSportsDB clé 123,
  très incomplet, 429 si > ~15 req/min). Étapes dans analyse.yml (nuit) et compos.yml (--sans-etranger --garder).
- NE PAS lire winamax.fr automatiquement : leurs CGU interdisent robots et récupération de données (risque de
  fermeture du compte de l'utilisateur). Essai du 08/11 abandonné. Cotes Winamax = estimations (VALUE_F, SAFE_F)
  ou saisie manuelle par l'utilisateur. Constaté sur une page : « X gagne sans concéder de but » existe (groupe Score gardé).
- Cotes Winamax par API (08/11, EN SERVICE) : cotes_api.py --releve (workflow cotes.yml, crons 03:30/04:30/05:00 UTC,
  le script attend 5 h 15 Paris ; 2e passage = sports manquants seulement). PulseScore (500 req/mois, budget du jour =
  reste/jours restants, max 20 ; sports tennis, ice-hockey, rugby-union, handball, volleyball, basketball, soccer ; pages
  jusqu'au dernier match analysé) puis The Odds API (championnats OA_LG dont des matchs à venir manquent, budget du jour).
  Sortie en-ligne/cotes.json {day, ids: idMatch -> index (ou [index,1] = joueurs inversés), ev[{s,h,a,t,src,o}]} ; clés
  ps_keys (1x2, dc, tot, team, btts, nil, hcp ,5, cs, ht1x2, htot, htft, sc:<nom>, win, set1, nsets, games, ghcp,
  setscore). Quota : en-ligne/cotes-quota.json. compos.yml relance --associer (sans requête). Modes --test,
  --echantillon, --noms (diagnostic). App : js/cotes.js (info(b) = {odd} | false = pas proposé | null), pastille
  « Winamax x,xx » (verte ≥ cote mini, orange ▼ dessous, grise « Pas sur Winamax »), betOk retire les paris absents,
  valueOf / appPicks / portefeuille de l'app au vrai prix (v.app.wx). Winamax paie « +0,5 but » ≈ 1,01. Pas fait : marge apprise.
- Cote de clôture (08/11) : cotes_api.py --cloture dans compos.yml (15 min) : paris suivis (top + app) qui commencent
  dans 35 min -> page 1-2 PulseScore (max 8 req/jour, réserve 14/jour pour le matin) -> en-ligne/clv.json {rec[mo, co]}.
  Historique : carte « Cote du matin contre cote finale » (conclure à partir de 200 paris).
- Actualité par IA (08/11) : routine cloud trig_01QCHJej1S7hKQSZDBnNvWzD (Sonnet, cron 0 7,15 UTC = 8 h/16 h l'hiver,
  9 h/17 h l'été) : actu.py --liste -> recherche web (absents, incertains, rotation, contexte, sources https ; jamais de
  site de paris) -> actu.py --ecrire -> en-ligne/actu.json (format compos, src 'actu') -> push main. js/compo.js l'applique
  (incertain = poids 0,4 ; buteur incertain p×0,6) jusqu'à la compo officielle. Gérer : claude.ai/code/routines.
- Absents titulaires (08/11) : actu.py ajoute poste + part de titularisations (effectif ESPN /teams/{id}/roster) ;
  compo.js : gardien def +6 %, défenseur +3,5 %, milieu att −1,5 %/def +1,5 %, attaquant non buteur att −2,5 % (× statut ×
  titularisations, plafonds ±15 %, estimation non validée). Marge Winamax apprise : cotes_api.marge -> en-ligne/marge.json
  (médiane cote Winamax × proba, par type, 30 j, n ≥ 30) ; App.cotes.factor remplace SAFE_F 0,91 / VALUE_F 0,875 (mesuré
  08/11 : sûrs 0,877, valeur 0,886).
  (App.compo.joint : grille des scores, corrélation) ; Réglages : partager l'app par QR code (icons/qr.svg, segno).
- Cote mini la plus basse acceptée = 1,15 (choix utilisateur 08/11) : config minOdd, plancher dans engine (réglage
  ne descend plus dessous), deserialize complète une sélection faite avec l'ancien seuil, filtre aussi à l'affichage.
- Banc d'essai foot 08/11 (4 165 matchs, 12 championnats) : K2 5 -> 15 ; possession ESPN lissée (buts dom ×exp(0,071 zH − 0,047 zA),
  ext ×exp(0,085 zA − 0,065 zH), z = (poss−50)/10) ; pas d'effet « transition contre possession ». Classements dom/ext affichés.
  Non testé : effet une fois mélangé aux bookmakers (MKW 0,7).
## Sources écartées (06/11) : API-Football blessés/entraîneurs : proposé, non intégré. Sackmann arrêté 25/06/2026, TML incomplet, ClubElo en panne.
## Limites connues / à faire
- Pas d'Euroligue / Betclic Élite, pas de changement d'entraîneur, arbitres seulement Angleterre/Écosse, pas de corners
  ni cartons dans les cotes API. Suivre « cote du matin contre cote finale » (200 paris) puis réajuster les modèles.
- FAIT (09/11) passage privé : Worker « analyste » (worker/, worker.yml) sert le dépôt privé, crons compos/cotes, KV
  analyste-donnees. Comptes : admin vinc + APP_PASSWORD, autres en KV (u:id PBKDF2), données d:id (backup.js sync),
  js/compte.js (Réglages, admin voit paris Joué via /api/joues). Pages coupé, compos cron 2 h. Surveiller minutes Actions.
  club ESPN) + bloc « Mon club » accueil (js/club.js ; prochain match, 5 résultats, classement, news ESPN via /api/espn).
- 09/11 : js/approfondi.js (ex-analyse.js, renommé le 20/11 : bloqué par les bloqueurs de pub sous ce nom) = analyse approfondie d'un pari (4 parties : pari en clair, rapport de force, forme/contexte, risques+verdict)
  affichée dans la fenêtre d'analyse (secondHtml/ui.js:360). TV : en-ligne/tv-droits.json (droits par compétition, 45 j, via actu.py).
- 09/11 : CGU (cgu.html, route publique /cgu du Worker), case obligatoire à la connexion, lien dans Réglages. À faire relire par un juriste.
- 09/11 : écusson de fond HD via TheSportsDB (clé test 123, js/ui.js badgeFor, cache local) ; ▶ streaming (ui.js STREAM) ; prompt IA TV renforcé (match précis, streaming, 6 recherches).
- 12/11 : rattrapage des jours où l'app n'a pas été ouverte (engine.catchUp, archives en-ligne/AAAAMMJJ.json, 7 jours) ; QR code corrigé ; CGU ; streaming officiel. Vraie cote Winamax gardée par pronostic (bet.wx, engine.fillOdds) + bloc « Et si l'app jouait tout » (ui allInHtml). Suivi cotes 0h30/17h (cotes_api.py --suivi, en-ligne/cotes-suivi.json, 3 req max, quota gratuit) + clôture 1h avant + section « Cotes en mouvement » (ui movesHtml, cotes.track).
- 20/11 CERVEAU validé (11 étages) : C:\Users\Vinc\ExportTelegram\CERVEAU_ANALYSTE.md + REGLES_WINAMAX.md (règlement officiel). 8 canaux, ne jamais brider les value bets.
- 20/11 PHASE 1 : js/valeur.js (règle Winamax, fiabilité, cote juste/mini, ×0,6, badges) ; tous les value bets ; journal CLV ; Worker /canal.
- 20/11 PHASE 2 : dossiers chiffrés foot/tennis/basket ; niveaux + mise (valeur.niveau) ; signe handicaps ext. corrigé ; enjeu calculé
  (cotes_api.py ; marge.json handicap se recale en 30 j) ; enjeu calculé (soccer ZONES/enjeuOf : lignes, acquis/impossible,
  match à six points + départage, rivaux le même jour) ; météo Open-Meteo (js/meteo.js) ; actu IA élargie (actu.py ctx :
  nouvel entraîneur, priorité, anciens, enjeu_texte, émotion ; routine cloud mise à jour). PHASE 2 TERMINÉE.
- 20/11 PHASE 3 : js/construits.js : MyMatch (grille des scores, « prends à partir de X »), paliers, fenêtres de temps, garantie 2 buts (case). Direct : js/direct.js + direct.py (direct.json) + Worker liveCheck cron */5 -> ntfy « prends en live à X ».
- 20/11 PHASE 4 : js/joueurs.js (fiche) : foot buteur/décisif/tirs (effectif ESPN) ; NBA minutes + lignes (65 % calcul + 35 % réussite).
- 20/11 PHASES 5-6 : conditions court tennis ; valeur.timing (⏱/⏸) ; Worker verdict() É11 : prono canal -> dernier.json -> Suivre/Non/À X -> KV + ntfy (secret NTFY_TOPIC).
- 20/11 PHASE 7 : valeur.calibrate (×0,6 recalculé sur clv.json : <300 gardé, 300-1000 mélange, ≥1000 mesuré) ; labo ui.labHtml (Historique) ; clôture suit tous les value bets. Canaux PC : canaux_pc.py (Telethon, lecture seule, NFKD pour titres stylisés) + anti-doublon Worker ; connecté et testé 20/11, 8/8 canaux ; canal officiel seul, sans fenêtre (pythonw). 21/11 buteurs : part lissée K=10 vers 8 % (contrôle 76 paris : prévu 22 %, réel 13 % ; lissé ≈19 %, reste = titularisation non modélisée, à revoir à 300 paris). gre.1 absent d'ESPN. Résultats revérifiés toutes les 15 min + retour sur l'onglet (avant : seulement à l'ouverture). 22/11 : lecteur des canaux refait, fichier commun js/lecteur.js (importé par le Worker, chargé par l'app) ; onglet Canaux (js/canaux.js) = comparaison canal/Analyste relue côté app avec l'analyse du jour de chaque message + résultats (engine.settleBet exporté). Relecture côté Worker abandonnée (limite de ressources). Mise canal en unités selon confiance (lecteur.miseOf). Les deux marquent : calib.py (nuit, 14 j, 4 tranches) -> en-ligne/calib.json -> js/calib.js corrige soccer.js (poids 0,5 <300, 0,75 <1000, 1 au-delà) ; liste du jour (bas de Sélection) ; ligne au labo. Recherche d'un match non analysé : js/recherche.js (onglet Matchs, championnats ESPN de la config, coupes non gérées). Sélection : principaux = cote ≥ 1,40 (Winamax sinon 1/p, reclassés parmi tous les paris), petites cotes en rubrique à part, pari phare ≥ 1,40. Écoute PC : reconnexion sans limite + relance, rattrapage 36 h (resultats/canaux-pc-etat.json, ?at= au Worker, muet si > 3 h), IPv4 forcé (IPv6 Cloudflare = 42 s sur ce PC). Quarts-temps NBA (lecteur.quarterBets : écart/4 sd 7, total/4 sd 8,5, égalité remboursée ; basket.settle qwin/qhcp/qtot), alias NBA FR, mise « 0.78U ». Alertes direct : toutes les issues + cote mini (direct.js = worker), odx réimporté (alertes cassées 22/11 12 h-15 h). Téléphone = seulement gros coups (cotes_api.gros_coups après chaque relevé, en-ligne/gros-coups.json ; verdict canal avantage 12-25 %) ; direct coupé (LIVE_NTFY=1 pour réactiver), surveillance.notify phone=False. 23/11 : Procureur settleAuto (score final ESPN pour id espn:<match>:<côté>, à l'ouverture + 15 min + Actualiser ; reporté > 4 j = annulé). Buteurs recontrôlés sur 612 paris : prévu ≈ réel → cote mini buteur = cote juste × 1,05 (avant × 1,17). Portefeuille : jour affiché si le match n'est pas aujourd'hui (NBA de la nuit). 24/11 : Sélection = ajoute les paris du portefeuille de l'app absents de la liste (portefeuille choisi au gain, Sélection à la fiabilité), étiquette « Joué par l'app ». Bouton « Je le joue » dans le tableau du portefeuille (paris à venir). Portefeuille 3 comptes (100 €, 3 % du solde du matin) : Mon compte (paris « Joué »), L'app avec la cote (inchangé), L'app sans la cote (engine.blindPicks : 5 plus fiables/jour, un par match, champ history.blind ; gain à la vraie cote sinon estimée ≈). ui.runWallet générique, clic data-acct, drapeau hist4. Mon compte : « Je le joue » sur les pronos des canaux (canaux.play, id m:<match>:<pari>, src canal) ; « Mon prono » lu par le lecteur (reconnu = résultat auto, sinon manual + boutons ✓ ✗ ↺) ; settleAll ignore manual. Page Portefeuille refaite (css .wal-*, tableau à colonnes fixes). 25/11 : « Mon compte » : prono avec date au choix (rattrapage marqué « ajouté après coup »), capture d'écran facultative (bet.shot, JPEG 1000 px), analyse de l'app via bet.an (canaux.js addOwn). Capture de pari : glisser/coller + lecture OCR dans le navigateur (js/ocr.js, tesseract.js 5.1.1 via jsDelivr), pré-remplit le champ Mon prono. 25/11 : onglet Buteurs -> « Décisifs » (but OU passe, règlement Winamax) avec mention Buteur ; courbe pDecisif mesurée sur 753 pronos (engine.pDecisif) ; combinés cote Winamax ≥ 3.
- 25/11 Joueurs NBA (fiche match) : modèle recalibré, validé sur 9 900 lignes réelles (prévu = réel ±1 pt) ; points/PRA signalés peu prévisibles. À faire : NHL, paris joueurs dans la sélection.
- 25/11 Lecteur : « X ou nul »/1/N/N/2, noms français (Bruges…), sigles (PSG), équipe collée au mot du pari ; joueur seul (Kimmich décisif, Ruiz buteur) rattaché via effectifs ESPN ; mise modifiable dans Mon compte.
- 25/11 Scores API-Football relevés dans la journée (collecte_api.py --scores dans compos.yml, réserve 15 req/sport le matin) : matchs hors ESPN réglés le jour même.
- 25/11 Résultats web gratuits : Flashscore (tous sports) en 1er dans collecte_api.py --scores + relais /api/fs (Worker, serveur.py) lu par marche.js ; testé 89/90 matchs, scores identiques à API-Football.
- 25/11 Noms qui apprennent (canaux.js avecEquipe/quelleEquipe) : mémoire kv noms-appris, effectifs du jour, recherche web ESPN, question si hésitation. Correctif marche.js (toks déclaré 2 fois).
- 25/11 Fiches équipe/joueur (js/fiche.js) : noms cliquables partout ; foot = FotMob via /api/fm (classement + xG/xPts, forme, centiles par poste) ; basket/hockey = ESPN (classement, moyennes).
- 25/11 Fiches v2 : noms cliquables aussi Historique/Portefeuille/tennis, tuiles + radar des centiles, photos joueurs et logos clubs, fiche tennis (classement ATP/WTA).
- 25/11 Audit sécurité appliqué : clés cle-*.txt ignorées, session admin sans fail-open, ids _ interdits, SESSION_SECRET optionnel, GH_TOKEN gardé en CI, serveur.py (chemin décodé + Origin sur POST), cotes_api robuste + quota compté, actu.py garde le matin, esc('), club.js sans cache d'erreur.
- 25/11 Backtest des poids : MKW 0,7 confirmé (356 matchs rejoués) ; effet compo coupé K=0 (174 matchs, dégradait 0,897->0,911) ; tennis ×0,95->×0,97 (3 150 paris).
- 25/11 Tennis « gagne au moins un set » ×0,95 (surestimé de 5 pts sur 209 paris, vérifié hors échantillon).
- 25/11 Pronos joueurs NHL (worker/sports.js nhlProps + serveur.py) : buteur, 1 point, 2/3 tirs ; validé sur 11 544 matchs-joueur, recalibré ; affiché sous chaque match NHL à venir (Matchs). Intégrée à l'analyse (js/nhl.js) : Sélection, Décisifs, analyse du match, règlement par feuille officielle.
- 25/11 Noms cliquables visibles (soulignés vert), sigles (PSG), joueurs des tableaux d'analyse et des analyses gardées du Portefeuille ; absents de la compo/actu retirés du tableau joueurs (joueurs.js).
- 25/11 Fiche joueur façon Data'Scout (fiche.js) : roue des centiles par poste, points forts/axes d'amélioration, terrain des postes, carrière, comparaison avec un autre joueur (FotMob). Pas d'historique des blessures (non fourni).
- 25/11 Roue NBA (fiche.js nbaWheel : centiles par poste, ESPN byathlete gratuit ; balldontlie gratuit inutile). Face-à-face foot : bouton dans l'analyse, roues FotMob (rang→0-100) + tableau dossier.ff (soccer.js faceStats), affichage seul. Absent → remplaçant probable (joueurs.js reps : même poste + profil offensif, compo si connue) + bouton « Comparer les profils » ; affichage seul. Scores : au-delà des 6 000 récents, archivés dans en-ligne/archives/scores-AAAAMM.json (12 468 rattrapés de l'historique git). Règlement : délai 1 h 40 (ESPN, statut terminé vérifié) au lieu de 2 h 30, vérif. dès l'ouverture/Rafraîchir (message en bas), puis toutes les 15 min.
- 26/11 Canaux : pronos non reconnus affichés (repliés, avec la raison, hors bilans) ; lecteur : texte gras Telegram (NFKC), buteur par NOM de famille (Suarez≠Luis Díaz), stats joueur NBA ≠ victoire. Date sous l'horloge ; « +1 » (hmJ, ui.js) pour les matchs du lendemain ; paris de canaux mal rattachés déplacés au bon match (load).
- 26/11 js/universel.js : prono sur n'importe quel match Winamax (Flashscore, tous sports) ; types : victoire (réglem./prolong.), nul, DC, +/- toute ligne, équipe, handicap, BTTS, mi-temps, corners/cartons (/api/fs?st=) ; question si doute ; settle k='fsx'. REPAIR_VER 6. Modèle simple (universel.modelOf : 10 derniers matchs Flashscore /api/fs?hh=, Poisson foot/hockey, normale basket/hand/rugby ; pas de chance si championnats différents). Test 26/11 sans fuite : log-loss 1X2 foot 1,033 (base 1,076, n=179), hockey 0,963 (1,007, n=193). Canaux : NR → Flashscore (strict).
- 26/11 Fiches tous sports : repli TheSportsDB (clé 123) si FotMob/ESPN échouent. Hockey KHL : API officielle khl.api.webcaster.pro (CORS ouvert, noms russes translittérés, équipe = nom×2+ville) → barres saison vs max ligue (joueur), top 10 marqueurs (équipe). Compos foot tout match : relais /api/fm accepte matchDetails ; fiche.compos() (fixtures équipe → matchDetails : onze officiel / dernier onze, absents motif+retour) dans le face-à-face, bouton aussi dans le détail historique des paris foot. Reste : suivi calibrage modèle simple. Canaux 26/11 : rubrique (BTTS/buteurs) jugée sur le début de ligne, ⚽ exclut les autres sports, « A vs B » exige les 2 équipes, alias FR (Fribourg→Freiburg…), 1 faute tolérée, abréviations « Din. » ; buteur/décisif hors analyse via universel, réglés par Flashscore df_sui (relais ?su=).

- 26/11 APPRENTISSAGE : calib.py (chaque nuit, analyse.yml) règle ~25 000 paris/14 j (scores API+archives, ESPN) par « sport|type », correction logistique a+b·logit(p) apprise sur 70 % des jours, gardée seulement si meilleure sur les 30 % récents (≥300 paris) ; calib.json « learn » + « hist ». App : App.calib.apply dans engine.rank et deserialize (pRaw gardé), carte « Ce que l'app a appris » (Historique), bouton désactiver (localStorage appris-off). 1er passage : 7/25 groupes corrigés (foot plus/moins trop prudent).
- 26/11 Écoute Telegram PC : images lues (ocr_image.ps1, OCR Windows fr), messages modifiés relus (seulement si texte changé), verrou 127.0.0.1:47831 (une seule écoute), canaux-en-plus.txt (Nom = mots). Workflows : push avec 5 essais (-X theirs). Téléphone : MacroDroid (TELEPHONE_CANAUX.md) en secours quand PC éteint, configuré 26/11 (filtre titre regex .*(canaux).*, POST text/plain, jeton en en-tête), réception à confirmer au premier post. 27/11 : onglet Canaux, 👑 roi semaine (depuis lundi) / mois / depuis le début = plus gros gain en unités (pronos avec cote réglés), survol = classement complet (canaux.kings) ; case ROI (gain / misé) dans le tableau par canal, les KPI et les rois ; rois à droite des totaux avec classement complet, explication déplacée en bas. Portefeuille : case ROI (gain / misé) + ROI sur chaque compte. Apprentissage : calib.json « first » = premier passage (26/11) gardé pour toujours, archive complète par nuit en-ligne/calib-archive/AAAAMMJJ.json, hist sans limite de 60 j. Mémoire d apprentissage grandissante : 14 j au 26/11 puis +1 j/jour, max 365 (calib.window_days) ; paris réglés rangés en-ligne/calib-rows/AAAAMMJJ.json. Détail d un match (clic, ex. cotes en mouvement) : bouton Je le joue en haut + sur chaque « Autre pari » (ui.detailHtml pBtn). Mises apprises (ui.stakeLearner) : quart de Kelly ajusté par réalisé/prévu des jours passés (prior 80), K 0,10-0,50, mise 1-6 % du solde ; Mon compte sans mise = mise apprise. 27/11 HABIT IVOIRE mise apprise. ENCRE : css/ivoire.css (après style.css, variables + surcharges, onglets en ligne au-dessus de 860 px, nom encadré) + js/ivoire.js (bandeau heure/date/cotes qui bougent, trait sous onglet, fondu de page, Jour/Nuit localStorage iv-theme). Maquettes : maquette-ivoire.html. Roues de fiabilité (bigRing/miniRing) remises sur pari phare, tableau, combinés ; visages ESPN soccer sur Décisifs (face(), pid) ; pleine largeur (.home2 grille 2 col dès 1500 px). Roues FotMob + tableau + compos affichés directement dans l analyse d un match de foot (fiche.autoFace, [data-faceauto]) ; visage de secours TheSportsDB (ui.faceFallback). Réglages en 2 colonnes à filets, Canaux/En direct restylés. Accueil en grille .h3wrap (max 1600, colonne principale + latérale 400 px, panneaux .pan) ; thème Jour doux (gris chaud, ardoise, bleu nuit pour actions, vert fiabilité, pastille couleur par sport) ; En direct groupé par match (.lvm) ; duel FotMob (fiche.face duel) au lieu des roues ; teamWheel essaie le nom sans préfixe ; photos FotMob (fiche.playerPhoto) puis TheSportsDB ; tableau NBA compact (joueurs.js .jc). 27/11 accueil refait comme la maquette (ui.renderHome : dayhead, hero2, tableau .hlt, .cols3 ; plus de cases : filets fins dans ivoire.css) ; A doré du logo ; renderMatches tolère a.fav absent. Sélection : compétitions + filtres en haut, cotes en mouvement sous le tableau principal.- 30/11 TÉLÉPHONE refait façon appli moderne : css/mobile.css (chargé en dernier, seulement ≤ 860 px). Cause du bug : tableaux trop larges (ex. « Les deux équipes marquent », table.mini) -> page dézoomée à 593 px ; corrigé (html/body overflow-x clip, tableaux défilants dans leur carte). Cartes arrondies, en-tête givré compact, Sélection en cartes, cases « Je le joue » rondes, menu Plus en feuille du bas, onglet actif en pastille. Vérifié sur les 10 onglets (375 px, jour/nuit). Ordinateur (≥ 861 px, fin de ivoire.css) : titres de section, barre de filtres et recherche en bandeau saumon (--band), onglets séparés par des traits. 30/11 Portefeuille : « L’app sans la cote » retiré (BLIND_N 0), remplacé par « Martingale » (ui.martWallet : +1 %/jour du solde du matin, 1er pari = le plus tôt, rattrapage (objectif + pertes)/(cote − 1) plafonné au solde, match suivant ≥ 2 h 30 après) ; candidats gardés avant match (engine.martPicks, drapeau v.mart, tous les paris, confiance ≥ 0,7, cote payée Winamax sinon estimée) ; Réglages > Martingale : cote mini/maxi, nb de paris (settings.mart, défaut 1,40 / sans maxi / 4). 30/11 Canaux : « Joueur décisif » (mot générique) n’est plus pris pour un nom (lecteur GENERIC) ; « DÉCISIF » en capitales reconnu ; messages sans cote ni pari (pub, alerte) ne sont plus listés comme non reconnus (canaux.js PICK) ; règlement décisif : match fini et joueur absent des effectifs (ou sans nom) = remboursé au lieu de « en attente » (engine.settleDecisif). Non testé sur les données réelles (elles sont sur l’appareil/Worker). 30/11 Sélection : clic sur une tuile de compétition = ne garder que ses matchs (2e clic = tout voir, state.filters.comp, data-surp). Tri par heure : déjà présent (en-tête « Heure » et menu « Trier : Heure »). 30/11 Canaux : corbeille sur chaque prono non reconnu (kv canaux-ignores) ; colonne « Avec cotes Winamax » (gain avec la cote Winamax relevée, sinon exclu) ; clic sur le nom d’un canal = ses paris des 30 derniers jours (canaux.monthHtml, App.canaux.openCanal) ; lecteur : « Joueur décisif » suivi du nom sur la ligne suivante. 30/11 Réglages : le navigateur remplissait l’identifiant dans la recherche (champ mot de passe de Mon compte) -> « Rien trouvé pour vinc » à la place des Réglages ; corrigé (champ identifiant caché dans compte.js, recherche lancée seulement si le curseur est dans la barre). 30/11 Classement par défaut (Sélection + Accueil, ui.selScore) : avantage (chance × cote Winamax − 1) + bonus paris simples (1N2, victoire, DC, BTTS, ±2,5 buts), < 50 % après, un pari par match ; avant, le seuil 1,40 mettait tout à ~71 %. 30/11 Lecteur : lignes avec prix/promo (€, $, eur, code promo, abonnement) ignorées (pub Black Friday Dorado lue comme Black Wings Linz @87,90). 30/11 Accueil « Mes paris du jour » : montre aussi les paris de Mon compte (Mon prono, canaux) du jour, pas seulement ceux de la sélection. 30/11 Historique vide chez l’utilisateur (non reproduit en local) : « Chargement… » immédiat et erreur affichée avec sa cause (ui.renderView oops) pour Historique, Portefeuille, Réglages. 30/11 js/tri.js : tri au clic (⇅) sur les tableaux simples + petits « ? » d’explication sur les titres connus (dictionnaire HELP), partout. Historique : liste des combinés/grosses cotes de la période, dépliables (matchs, chances, résultat).
