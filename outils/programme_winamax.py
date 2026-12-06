"""Relevé des rencontres affichées par sport. Journée de l'app : 6 h à 6 h, Paris."""
import json
import re
import shutil
import subprocess
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
DEST = Path(__file__).resolve().parents[1] / "en-ligne" / "programme-winamax.json"


def page(sport):
    url = f"https://www.winamax.fr/paris-sportifs/sports/{int(sport)}"
    # La même requête publique que celle vérifiée avec Invoke-WebRequest.
    if shutil.which("pwsh"):
        command = f"[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); (Invoke-WebRequest -ErrorAction Stop -TimeoutSec 20 '{url}').Content"
        body = subprocess.check_output(["pwsh", "-NoProfile", "-Command", command], encoding="utf-8", timeout=35)
    else:  # téléphone (Termux) : curl avec le même identifiant de navigateur
        body = subprocess.check_output(["curl", "-s", "-f", "-m", "25", "-A", "Mozilla/5.0", url], encoding="utf-8", timeout=35)
    marker = re.search(r"\bvar\s+PRELOADED_STATE\s*=\s*", body)
    if not marker:
        raise ValueError("programme introuvable")
    return json.JSONDecoder().raw_decode(body, marker.end())[0]


def main(target_day=None):
    now = datetime.now(PARIS)
    start = now.replace(hour=6, minute=0, second=0, microsecond=0)
    if target_day:
        start = datetime.strptime(target_day, "%Y%m%d").replace(hour=6, tzinfo=PARIS)
    elif now < start:
        start -= timedelta(days=1)
    day = start.strftime("%Y%m%d")
    end = start + timedelta(days=1)
    previous = json.loads(DEST.read_text(encoding="utf-8")) if DEST.exists() else {}
    if not target_day and previous.get("day", "") > day:
        return  # Le relevé de pré-analyse a déjà ouvert la journée suivante.
    rows = {e["id"]: e for e in previous.get("ev", []) if previous.get("day") == day}
    first = page(1)
    failed = []
    sports = first.get("sportIds") or list((first.get("sports") or {}).keys())
    if not sports:
        diag = {k: str(first.get(k))[:300] for k in ("cc", "terms", "notifications", "browser")}
        diag["events"] = type(first.get("events")).__name__ + ":" + str(len(first.get("events") or []))
        raise RuntimeError("Réponse Winamax sans catalogue de sports (champs : "
                           + ", ".join(sorted(first)[:40]) + "). Détail : " + json.dumps(diag, ensure_ascii=False))
    for sport in map(int, sports):
        try:
            data = first if sport == 1 else page(sport)
            for m in data["matches"].values():
                ts = m.get("matchStart") or 0
                if m.get("isOutright") or not m.get("competitor1Name") or not m.get("competitor2Name"):
                    continue
                mid = str(m["matchId"])
                if not start.timestamp() <= ts < end.timestamp():
                    rows.pop(mid, None)
                    continue
                row = dict(id=mid, h=m["competitor1Name"], a=m["competitor2Name"], t=ts*1000,
                           s=data["sports"].get(str(m["sportId"]), {}).get("sportName", ""),
                           lg=data["tournaments"].get(str(m.get("tournamentId")), {}).get("tournamentName", ""))
                # Cotes du pari principal (« Résultat » 1N2 ou « Vainqueur ») et part des parieurs Winamax sur chaque issue,
                # déjà présentes dans la page : o = [dom, (nul), ext], pc = mêmes positions en %. Comparées à Pinnacle par l'app.
                # oh = historique de la cote du pari principal dans la journée : [[heure, cotes], …], un point à chaque changement
                # (rubrique « Cotes en mouvement », sans quota). Match commencé : on garde les dernières cotes d'avant-match.
                prev = rows.get(mid) or {}
                now = int(time.time())
                oh = prev.get("oh") or ([[prev["ot"], prev["o"]]] if prev.get("o") and prev.get("ot") else [])
                bet = (data.get("bets") or {}).get(str(m.get("mainBetId")))
                if ts > now and bet and bet.get("betTitle") in ("Résultat", "Vainqueur") and len(bet.get("outcomes") or []) in (2, 3):
                    oc = [str(o) for o in bet["outcomes"]]
                    odds = [(data.get("odds") or {}).get(o) for o in oc]
                    if all(isinstance(x, (int, float)) and x > 1 for x in odds):
                        row["o"] = odds
                        row["pc"] = [((data.get("outcomes") or {}).get(o) or {}).get("percentDistribution") for o in oc]
                        row["ot"] = now
                        if not oh or oh[-1][1] != odds:
                            oh = oh + [[now, odds]]
                            if len(oh) > 16:  # au plus 16 points : le premier de la journée + les 15 derniers
                                oh = oh[:1] + oh[-15:]
                elif ts <= now and prev.get("o"):
                    row.update({k: prev[k] for k in ("o", "pc", "ot") if k in prev})
                if oh:
                    row["oh"] = oh
                rows[mid] = row
        except (ValueError, KeyError, subprocess.SubprocessError) as err:
            failed.append(sport)
            print(f"Sport {sport} indisponible : {err}", flush=True)
    if not rows:
        raise RuntimeError("Aucune rencontre confirmée, relevé précédent conservé.")
    out = dict(day=day, ev=sorted(rows.values(), key=lambda e: (e["t"], e["id"])), failed=failed)
    tmp = DEST.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(DEST)
    print(f"{day} : {len(rows)} rencontres distinctes, {len(failed)} pages indisponibles.")


if __name__ == "__main__":
    main()
