# Repasse le dépôt GitHub en privé (lancé une fois par la tâche Windows « Feuille du jour - dépôt privé », le 1er janvier 2027).
# Il avait été mis en public le 18/12/2026 : minutes GitHub Actions gratuites du mois épuisées (illimitées en public).
$log = Join-Path $PSScriptRoot '..\en-ligne\relais-winamax.log'
$out = gh repo edit vinc-bou/feuille-du-jour --visibility private --accept-visibility-change-consequences 2>&1
$vis = gh repo view vinc-bou/feuille-du-jour --json visibility --jq .visibility 2>&1
Add-Content -Path $log -Encoding utf8 -Value ("{0} dépôt GitHub : {1} {2}" -f (Get-Date -Format 'dd/MM HH:mm'), $vis, $out)
if ("$vis" -eq 'PRIVATE') { Unregister-ScheduledTask -TaskName 'Feuille du jour - depot prive' -Confirm:$false }
