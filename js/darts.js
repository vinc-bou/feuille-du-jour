/* Fléchettes : matchs du jour lus sur Flashscore (relais /api/fs, sport 14, simples seulement), chances tirées des notes Elo
   avec écart de legs (darts_elo.py, chaque nuit -> en-ligne/darts-elo.json, base qui grossit chaque nuit). Test 01/12/2026 sur
   les 713 matchs les plus récents jamais utilisés au réglage : log-loss 0,625 (hasard 0,693).
   Règlement et direct par le score Flashscore (marche.settle / marche.live). */
App.darts = (() => {
  const SP = 14;
  let EL = null;
  const elo = async () => { if (EL) return EL; try { const r = await fetch('en-ligne/darts-elo.json', { cache: 'no-store' }); EL = r.ok ? await r.json() : {}; } catch (e) { EL = {}; } return EL; };
  const parse = txt => txt.split('¬~').map(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }); return f; });

  async function analyses(W) {
    const E = await elo(); if (!E || !E.players) return [];
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const wd = new Date(W.start); wd.setHours(0, 0, 0, 0);
    const off0 = Math.round((wd - day0) / App.d.DAY), now = Date.now(), out = [], seen = new Set();
    for (const off of [off0, off0 + 1]) {
      if (off < -7 || off > 7) continue;
      const r = await fetch(`/api/fs?sp=${SP}&off=${off}`, { cache: 'no-store' }).catch(() => null);
      let lg = '';
      parse(r && r.ok ? await r.text() : '').forEach(f => {
        if (f.ZA) lg = f.ZA;
        if (!f.AA || f.AB !== '1' || !f.AE || !f.AF || f.AE.includes('/') || f.AF.includes('/') || seen.has(f.AA)) return;
        const ts = +f.AD * 1000; if (ts < now || ts < W.start || ts >= W.end) return; seen.add(f.AA);
        const A = E.players[f.AE], B = E.players[f.AF]; if (!A || !B) return;
        const nmin = Math.min(A[1], B[1]); if (nmin < 8) return; // joueur trop peu vu : on ne devine pas
        const p = 1 / (1 + 10 ** ((B[0] - A[0]) / 400)), conf = nmin >= 20 ? 0.65 : 0.55;
        const [country, ...rest] = String(lg).split(': '), comp = rest.length ? rest.join(': ') : String(lg);
        out.push({
          match: { id: `fs14:${f.AA}`, ts, sp: 'darts', src: 'api', apiSport: 'darts', apiId: f.AA, h: { name: f.AE, short: f.AE }, a: { name: f.AF, short: f.AF } },
          sport: 'darts', comp: `Fléchettes · ${comp}`, compId: `fs|darts|${comp}`, country: country || '', conf, analysisType: 'modele',
          bets: [
            { group: 'Vainqueur', label: `Victoire ${f.AE}`, p, conf, settle: { k: 'win', who: 'h' }, notes: [] },
            { group: 'Vainqueur', label: `Victoire ${f.AF}`, p: 1 - p, conf, settle: { k: 'win', who: 'a' }, notes: [] },
          ],
          factors: [`Notes Elo : ${f.AE} ${Math.round(A[0])} (${A[1]} matchs), ${f.AF} ${Math.round(B[0])} (${B[1]} matchs)`,
            `Modèle vérifié sur ${(E.test && E.test.n) || 713} matchs récents jamais vus (log-loss ${String((E.test && E.test.logloss) || 0.625).replace('.', ',')}, hasard 0,693). Ne tient pas encore compte de la longueur du match (legs ou sets).`,
            'Pas de comparaison au marché : prendre seulement à la cote minimum ou au-dessus.'],
          tags: ['Fléchettes', 'Elo'],
          fav: { side: p >= 0.5 ? 'h' : 'a', name: p >= 0.5 ? f.AE : f.AF, pWin: Math.max(p, 1 - p), fragility: Math.min(p, 1 - p), isFav: true },
        });
      });
    }
    return out;
  }
  return { analyses };
})();
