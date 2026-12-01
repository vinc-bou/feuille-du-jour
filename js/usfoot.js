/* Football américain (NFL, NCAA 1re division) : matchs du jour lus sur ESPN, chances tirées des notes Elo avec écart de points
   (nfl_elo.py, chaque nuit -> en-ligne/nfl-elo.json et ncaa-elo.json). Test 01/12/2026 sur les saisons 2024-2026 jamais vues au
   réglage : log-loss NFL 0,622, NCAA 0,540 (hasard 0,693). Victoire (prolongation incluse), handicap et total de points :
   écart attendu = différence Elo / 25, total attendu = attaques/défenses des 8 derniers matchs, loi normale (écarts-types mesurés).
   Règlement et direct par le score Flashscore (sport 5), comme les matchs « hors ESPN ». */
App.usfoot = (() => {
  const LG = { nfl: ['football/nfl', 'NFL', ''], ncaa: ['football/college-football', 'NCAA', '&groups=80'] };
  const files = {};
  const load = async lg => { if (files[lg]) return files[lg]; try { const r = await fetch(`en-ligne/${lg}-elo.json`, { cache: 'no-store' }); files[lg] = r.ok ? await r.json() : null; } catch (e) { files[lg] = null; } return files[lg]; };
  // fonction de répartition de la loi normale (approximation d'Abramowitz-Stegun, erreur < 1e-7)
  const Phi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
  const half = x => Math.round(x - 0.5) + 0.5; // ligne en « ,5 » (pas de remboursement)
  const ymd = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };
  const fmt = x => String(x).replace('.', ',');

  async function analyses(W) {
    const out = [];
    for (const lg of Object.keys(LG)) {
      const E = await load(lg); if (!E || !E.teams) continue;
      const [path, name, extra] = LG[lg], seen = new Set();
      for (const day of new Set([ymd(W.start), ymd(W.start + 86400e3)])) {
        const j = await App.data.getJSON(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${day}${extra}&limit=300`).catch(() => null);
        for (const e of (j && j.events) || []) {
          const ts = Date.parse(e.date); if (seen.has(e.id) || ts < W.start || ts >= W.end || ts < Date.now()) continue; seen.add(e.id);
          const c = e.competitions[0], T = {}; c.competitors.forEach(x => { T[x.homeAway] = x.team; });
          if (!T.home || !T.away) continue;
          const H = T.home.displayName, A = T.away.displayName, h = E.teams[H], a = E.teams[A];
          if (!h || !a || h[3] < 3 || a[3] < 3) continue; // équipe sans assez de matchs récents : on ne devine pas
          const d = h[0] + (c.neutralSite ? 0 : E.hfa) - a[0], pH = 1 / (1 + 10 ** (-d / 400)), m = d / 25;
          const tot = (h[1] + a[2]) / 2 + (a[1] + h[2]) / 2, sdM = E.sdMargin || 13, sdT = E.sdTotal || 13;
          const conf = Math.min(h[3], a[3]) >= 6 ? 0.7 : 0.6;
          const bets = [
            { group: 'Vainqueur', label: `Victoire ${H} (prolongation incluse)`, p: pH, conf, settle: { k: 'win', who: 'h' }, notes: [] },
            { group: 'Vainqueur', label: `Victoire ${A} (prolongation incluse)`, p: 1 - pH, conf, settle: { k: 'win', who: 'a' }, notes: [] },
          ];
          // handicaps autour de l'écart attendu : l'équipe couvre si écart + ligne > 0
          for (const off of [-7, -3.5, 0, 3.5, 7]) {
            const L = half(-m + off); // ligne donnée à l'équipe à domicile
            const p = Phi((m + L) / sdM);
            if (p < 0.2 || p > 0.92) continue;
            bets.push({ group: 'Handicap', label: `${H} ${L > 0 ? '+' : ''}${fmt(L)} points`, p, conf: conf - 0.05, settle: { k: 'hcp', who: 'h', line: L }, notes: [] });
            bets.push({ group: 'Handicap', label: `${A} ${-L > 0 ? '+' : ''}${fmt(-L)} points`, p: 1 - p, conf: conf - 0.05, settle: { k: 'hcp', who: 'a', line: -L }, notes: [] });
          }
          for (const off of [-7, -3.5, 0, 3.5, 7]) {
            const L = half(tot + off), po = 1 - Phi((L - tot) / sdT);
            if (po < 0.2 || po > 0.92) continue;
            bets.push({ group: 'Points', label: `+${fmt(L)} points (match)`, p: po, conf: conf - 0.05, settle: { k: 'tot', side: 'o', line: L }, notes: [] });
            bets.push({ group: 'Points', label: `-${fmt(L)} points (match)`, p: 1 - po, conf: conf - 0.05, settle: { k: 'tot', side: 'u', line: L }, notes: [] });
          }
          out.push({
            match: { id: `usf:${lg}:${e.id}`, ts, sp: lg, src: 'api', apiSport: 'americanfootball', apiId: e.id, h: { name: H, short: T.home.shortDisplayName || H, logo: T.home.logo }, a: { name: A, short: T.away.shortDisplayName || A, logo: T.away.logo } },
            sport: lg, comp: `Foot US · ${name}`, compId: `espn|${lg}`, country: 'États-Unis', conf, bets, analysisType: 'modele',
            factors: [`Notes Elo : ${H} ${Math.round(h[0])}, ${A} ${Math.round(a[0])}${c.neutralSite ? ' (terrain neutre)' : ` (+${E.hfa} à domicile)`}`,
              `Écart attendu : ${H} ${m >= 0 ? '+' : ''}${fmt(Math.round(m * 2) / 2)} points ; total attendu ${fmt(Math.round(tot * 2) / 2)} points (8 derniers matchs)`,
              `Modèle vérifié sur les saisons 2024 à 2026 jamais vues au réglage (log-loss ${lg === 'nfl' ? '0,622' : '0,540'}, hasard 0,693). Pas de comparaison au marché : prendre seulement à la cote minimum ou au-dessus.`],
            tags: ['Foot US', 'Elo avec écart'],
            fav: { side: pH >= 0.5 ? 'h' : 'a', name: pH >= 0.5 ? H : A, pWin: Math.max(pH, 1 - pH), fragility: Math.min(pH, 1 - pH), isFav: true },
          });
        }
      }
    }
    return out;
  }
  return { analyses };
})();
