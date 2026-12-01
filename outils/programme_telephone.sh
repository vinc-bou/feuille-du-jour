#!/data/data/com.termux/files/usr/bin/bash
# Programme Winamax depuis le téléphone (adresse française) : relève, puis publie sur GitHub.
# Jeton GitHub (limité à ce dépôt, Contents : lecture/écriture) dans ~/.fdj_token
set -u
python3 -c "import tzdata" 2>/dev/null || pip install -q tzdata
REPO="vinc-bou/feuille-du-jour"
API="https://api.github.com/repos/$REPO/contents"
TOK="$(cat "$HOME/.fdj_token" 2>/dev/null)"
[ -z "$TOK" ] && { echo "Jeton absent (~/.fdj_token)"; exit 1; }
H=(-H "Authorization: Bearer $TOK" -H "Accept: application/vnd.github.raw+json")
W="$HOME/fdj"; mkdir -p "$W/outils" "$W/en-ligne"
# toujours la dernière version du script et du dernier relevé
curl -sf "${H[@]}" "$API/outils/programme_winamax.py" -o "$W/outils/programme_winamax.py" || { echo "script introuvable"; exit 1; }
curl -sf "${H[@]}" "$API/en-ligne/programme-winamax.json" -o "$W/en-ligne/programme-winamax.json" || rm -f "$W/en-ligne/programme-winamax.json"
cp "$W/en-ligne/programme-winamax.json" "$W/avant.json" 2>/dev/null
python3 "$W/outils/programme_winamax.py" || { echo "relevé en échec"; exit 1; }
cmp -s "$W/avant.json" "$W/en-ligne/programme-winamax.json" && { echo "inchangé"; exit 0; }
SHA=$(curl -sf -H "Authorization: Bearer $TOK" "$API/en-ligne/programme-winamax.json" | python3 -c "import sys,json;print(json.load(sys.stdin)['sha'])")
python3 - "$SHA" <<'PY' > "$W/put.json"
import sys, json, base64, os
d = open(os.path.expanduser("~/fdj/en-ligne/programme-winamax.json"), "rb").read()
print(json.dumps({"message": "Programme Winamax (téléphone)", "content": base64.b64encode(d).decode(), "sha": sys.argv[1]}))
PY
curl -sf -X PUT -H "Authorization: Bearer $TOK" -d @"$W/put.json" "$API/en-ligne/programme-winamax.json" -o /dev/null && echo "publié" || { echo "publication refusée"; exit 1; }
