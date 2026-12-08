#!/data/data/com.termux/files/usr/bin/bash
# Programme Winamax depuis le téléphone (adresse française) : relève, puis publie sur GitHub.
# Jeton GitHub (limité à ce dépôt, Contents : lecture/écriture) dans ~/.fdj_token
set -u
echo "== $(date "+%d/%m %H:%M") (relevé du téléphone)"
# journal d'erreurs de l'app (Réglages) : facultatif, actif si ~/.fdj_canal contient le jeton du Worker
signaler() { # $1 = titre, $2 = détail ; sans argument : tout va bien (marque les pannes réglées)
  [ -s "$HOME/.fdj_canal" ] || return 0
  if [ -n "${1:-}" ]; then CORPS=$(python3 -c 'import json,sys;print(json.dumps({"source":"programme-winamax","titre":sys.argv[1],"detail":sys.argv[2]}))' "$1" "${2:-}")
  else CORPS='{"source":"programme-winamax","ok":true}'; fi
  curl -s -m 20 -X POST -H "X-Canal-Token: $(cat "$HOME/.fdj_canal")" -H "Content-Type: application/json" -d "$CORPS" https://analyste.igo-famille-relais.workers.dev/erreur >/dev/null
}
python3 -c "import tzdata" 2>/dev/null || pip install -q tzdata
REPO="vinc-bou/feuille-du-jour"
API="https://api.github.com/repos/$REPO/contents"
TOK="$(cat "$HOME/.fdj_token" 2>/dev/null)"
[ -z "$TOK" ] && { echo "Jeton absent (~/.fdj_token)"; signaler "Jeton GitHub absent" "~/.fdj_token"; exit 1; }
H=(-H "Authorization: Bearer $TOK" -H "Accept: application/vnd.github.raw+json")
W="$HOME/fdj"; mkdir -p "$W/outils" "$W/en-ligne"
# toujours la dernière version du script et du dernier relevé
curl -sf "${H[@]}" "$API/outils/programme_winamax.py" -o "$W/outils/programme_winamax.py" || { echo "script introuvable"; signaler "Script introuvable sur GitHub" "jeton expiré ou refusé ?"; exit 1; }
curl -sf "${H[@]}" "$API/en-ligne/programme-winamax.json" -o "$W/en-ligne/programme-winamax.json" || rm -f "$W/en-ligne/programme-winamax.json"
cp "$W/en-ligne/programme-winamax.json" "$W/avant.json" 2>/dev/null
python3 "$W/outils/programme_winamax.py" || { echo "relevé en échec"; signaler "Relevé Winamax en échec" "le programme n'a pas pu lire Winamax (voir ~/pw.log)"; exit 1; }
if cmp -s "$W/avant.json" "$W/en-ligne/programme-winamax.json"; then echo "inchangé"; signaler
else
SHA=$(curl -sf -H "Authorization: Bearer $TOK" "$API/en-ligne/programme-winamax.json" | python3 -c "import sys,json;print(json.load(sys.stdin)['sha'])")
python3 - "$SHA" <<'PY' > "$W/put.json"
import sys, json, base64, os
d = open(os.path.expanduser("~/fdj/en-ligne/programme-winamax.json"), "rb").read()
print(json.dumps({"message": "Programme Winamax (téléphone)", "content": base64.b64encode(d).decode(), "sha": sys.argv[1]}))
PY
curl -sf -X PUT -H "Authorization: Bearer $TOK" -d @"$W/put.json" "$API/en-ligne/programme-winamax.json" -o /dev/null && { echo "publié"; signaler; } || { echo "publication refusée"; signaler "Publication sur GitHub refusée" "jeton sans droit d'écriture ou expiré ?"; exit 1; }
fi
# --- blessés Transfermarkt (refusés à GitHub, acceptés depuis le téléphone) ---
if curl -sf "${H[@]}" "$API/outils/sources.py" -o "$W/outils/sources.py"; then
  if python3 "$W/outils/sources.py" --tm >/dev/null; then
    SHA2=$(curl -sf -H "Authorization: Bearer $TOK" "$API/en-ligne/blesses-tm.json" | python3 -c "import sys,json;print(json.load(sys.stdin)['sha'])" 2>/dev/null)
    python3 - "$SHA2" <<'PY' > "$W/put2.json"
import sys, json, base64, os
d = open(os.path.expanduser("~/fdj/en-ligne/blesses-tm.json"), "rb").read()
o = {"message": "Blessés Transfermarkt (téléphone)", "content": base64.b64encode(d).decode()}
if sys.argv[1]: o["sha"] = sys.argv[1]
print(json.dumps(o))
PY
    curl -sf -X PUT -H "Authorization: Bearer $TOK" -d @"$W/put2.json" "$API/en-ligne/blesses-tm.json" -o /dev/null && echo "blessés publiés" || echo "blessés : publication refusée"
  else echo "blessés : Transfermarkt n'a pas répondu"; fi
fi
# le script se met à jour tout seul pour la prochaine fois
curl -sf "${H[@]}" "$API/outils/programme_telephone.sh" -o "$HOME/pw.sh.new" && mv "$HOME/pw.sh.new" "$HOME/pw.sh"
