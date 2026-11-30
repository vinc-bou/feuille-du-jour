/* Snooker (demandé le 30/11) : matchs du jour lus sur Flashscore (relais /api/fs, sport 15), chance calculée par un modèle simple :
   taux de victoire de chaque joueur sur ses 10 derniers matchs (lissé vers 50 %), combinés « log5 », puis rapprochés des
   face-à-face. Pas de cote des bookmakers ici : confiance volontairement basse. Règlement par le score Flashscore (marche.settle). */
App.snooker = (() => {
  const SP = 15;
  const parse = txt => txt.split('¬~').map(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }); return f; });
  const get = async q => { const r = await fetch(`/api/fs?sp=${SP}&${q}`, { cache: 'no-store' }).catch(() => null); return r && r.ok ? r.text() : ''; };

  // derniers matchs des deux joueurs (onglet « Overall » du face-à-face Flashscore), avant ce match seulement
  async function form(f) {
    const txt = await get(`hh=${f.AA}`); if (!txt) return null;
    const lists = []; let sec = -1, tab = 0;
    parse(txt).forEach(x => {
      if (x.KA) tab++; if (tab > 1) return; // onglet « Overall » (le snooker n'a parfois qu'un onglet)
      if (x.KB) { sec++; lists[sec] = []; return; }
      if (x.KC && sec >= 0 && sec < 3 && +x.KC < +f.AD - 3600 && x.KP !== f.AA && lists[sec].length < 10) {
        if (x.KU === '' || x.KT === '' || x.KU === undefined) return; // forfait, match sans score
        const H = +x.KU, A = +x.KT; if (!isFinite(H) || !isFinite(A)) return;
        // vainqueur d'après le score et le nom (le drapeau WIS n'est pas toujours fourni pour le snooker)
        const who = sec === 0 ? ln(f.AE) : sec === 1 ? ln(f.AF) : '', hn = (x.KJ || '').toLowerCase(), an = (x.KK || '').toLowerCase();
        const meHome = who ? hn.includes(who) : null;
        lists[sec].push({ w: x.WIS ? /^w/i.test(x.WIS) : meHome === null ? false : (meHome ? H > A : A > H), H, A, hn, an });
      }
    });
    return lists.length >= 2 ? { h: lists[0] || [], a: lists[1] || [], h2h: lists[2] || [] } : null;
  }
  const ln = n => String(n || '').split(' ')[0].toLowerCase(); // « Carter A. » -> « carter »
  const rate = l => (l.filter(x => x.w).length + 2) / (l.length + 4); // lissé : 2 victoires et 2 défaites fictives
  const log5 = (a, b) => (a * (1 - b)) / (a * (1 - b) + b * (1 - a));

  async function analyses(W) {
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const wd = new Date(W.start); wd.setHours(0, 0, 0, 0);
    const off = Math.round((wd - day0) / App.d.DAY);
    if (off < -7 || off > 7) return [];
    const rows = []; let lg = '';
    parse(await get(`off=${off}`)).forEach(f => { if (f.ZA) lg = f.ZA; if (f.AA && f.AE && f.AF) rows.push({ ...f, lg }); });
    const now = Date.now(), out = [];
    for (const f of rows.filter(x => x.AB === '1' && +x.AD * 1000 > now && +x.AD * 1000 < W.end + 6 * 3600e3)) {
      const F = await form(f).catch(() => null);
      if (!F || F.h.length < 4 || F.a.length < 4) continue;
      let p = log5(rate(F.h), rate(F.a));
      // face-à-face : léger glissement vers le bilan direct (au plus ±6 points)
      if (F.h2h.length) { const me = ln(f.AE); const w = F.h2h.filter(x => (x.H > x.A ? x.hn : x.an).includes(me)).length;
        p += Math.max(-0.06, Math.min(0.06, (w / F.h2h.length - 0.5) * 0.12 * Math.min(1, F.h2h.length / 5))); }
      p = Math.max(0.08, Math.min(0.92, p));
      const ts = +f.AD * 1000, [country, ...rest] = String(f.lg).split(': ');
      const comp = rest.length ? rest.join(': ') : String(f.lg);
      const H = f.AE, A = f.AF, conf = Math.min(0.55, 0.3 + 0.02 * (F.h.length + F.a.length) / 2 + 0.03 * Math.min(F.h2h.length, 3));
      const bets = [
        { group: 'Vainqueur', label: `Victoire ${H}`, p, conf, settle: { k: 'win', who: 'h' }, notes: [] },
        { group: 'Vainqueur', label: `Victoire ${A}`, p: 1 - p, conf, settle: { k: 'win', who: 'a' }, notes: [] },
      ];
      const fs = l => l.slice(0, 5).map(x => x.w ? 'V' : 'D').join('');
      out.push({
        match: { id: `fs15:${f.AA}`, ts, sp: 'snooker', src: 'api', apiSport: 'snooker', apiId: f.AA, h: { name: H, short: H }, a: { name: A, short: A } },
        sport: 'snooker', comp: `Snooker · ${comp}`, compId: `fs|snooker|${comp}`, country: country || '', conf, bets,
        analysisType: 'modele',
        factors: [`Forme : ${H} ${fs(F.h)} (${Math.round(rate(F.h) * 100)} % lissé), ${A} ${fs(F.a)} (${Math.round(rate(F.a) * 100)} %)`,
          F.h2h.length ? `${F.h2h.length} face-à-face récents pris en compte` : 'Pas de face-à-face récent',
          'Modèle simple (forme récente, Flashscore) : pas de cote des bookmakers pour le snooker, confiance limitée.'],
        tags: ['Snooker', 'Modèle simple'],
        fav: { side: p >= 0.5 ? 'h' : 'a', name: p >= 0.5 ? H : A, pWin: Math.max(p, 1 - p), fragility: Math.min(p, 1 - p), isFav: true },
      });
    }
    return out;
  }
  return { analyses };
})();
