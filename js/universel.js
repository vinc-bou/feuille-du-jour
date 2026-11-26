/* Paris « universels » : n'importe quel match proposé par Winamax, même hors de l'analyse de l'app (KHL, petites ligues, D3…).
   Le match est cherché dans les matchs du jour publiés par Flashscore (tous sports, via le relais /api/fs), le type de pari est lu
   dans le texte (victoire, nul, double chance, plus/moins à n'importe quelle ligne, handicap, les deux marquent, mi-temps,
   corners, cartons). Quand l'app hésite (deux matchs possibles, temps réglementaire ou prolongation…), elle propose son choix.
   Pas de chance calculée pour ces paris : ils sont suivis et réglés automatiquement d'après le score et les statistiques du match. */
App.universel = (() => {
  const SPS = [[1, 'soccer', 'Foot'], [4, 'hockey', 'Hockey'], [3, 'basket', 'Basket'], [7, 'handball', 'Handball'], [12, 'volley', 'Volley'], [8, 'rugby', 'Rugby']];
  const DAY = 86400e3;
  const N = s => String(s || '').normalize('NFKC').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9.,+\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // mots du pari (pas des noms d'équipe)
  const STOP = new Set(['gagne', 'gagnant', 'victoire', 'vainqueur', 'win', 'nul', 'ou', 'match', 'buts', 'but', 'corners', 'corner', 'cartons', 'carton', 'jaunes',
    'plus', 'moins', 'over', 'under', 'handicap', 'hcp', 'les', 'deux', 'equipes', 'marquent', 'ldem', 'btts', 'oui', 'non', 'temps', 'mi', 'mi-temps', '1re', '2e',
    'premiere', 'seconde', 'total', 'points', 'pts', 'prolongation', 'incluse', 'inclus', 'avec', 'sans', 'reglementaire', 'double', 'chance', 'de', 'des', 'du', 'la',
    'le', 'et', 'en', 'dans', 'vs', 'contre', 'cote', 'pari', 'mise', 'fc', 'sc', 'cf', 'ac', 'club', 'the', 'hc', 'bc', 'vc', 'fk', 'sk', 'united', 'city']);
  const toks = s => N(s).split(/[\s.,+\-]+/).filter(w => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w));
  const YOUTH = /\b(u1\d|u2\d|women|w|ii|b|reserves?)\b/i;

  // matchs d'une journée (décalage en jours par rapport à aujourd'hui) pour un sport
  const feeds = new Map();
  async function feed(sp, off) {
    const k = `${sp}|${off}`, hit = feeds.get(k);
    if (hit && Date.now() - hit.t < 3 * 60e3) return hit.rows;
    const r = await fetch(`/api/fs?sp=${sp}&off=${off}`, { cache: 'no-store' }).catch(() => null);
    const txt = r && r.ok ? await r.text() : '', rows = [];
    let lg = '', ct = '';
    txt.split('¬~').forEach(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); });
      if (f.ZA) { lg = f.ZA; ct = f.ZY || ''; } if (f.AA && f.AE && f.AF) { f.lg = lg; f.ct = ct; rows.push(f); } });
    feeds.set(k, { t: Date.now(), rows });
    return rows;
  }
  const offOf = ts => { const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(ts); b.setHours(0, 0, 0, 0); return Math.round((b - a) / DAY); };

  // matchs dont les noms d'équipe sont écrits dans le texte, le jour choisi (et la nuit suivante)
  async function candidates(text, day) {
    const words = toks(text); if (!words.length) return [];
    const d0 = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8)).getTime(), off = offOf(d0);
    const youthAsked = YOUTH.test(text);
    const hitW = (name, w) => toks(name).some(x => x === w || (w.length >= 5 && x.startsWith(w)) || (x.length >= 5 && w.startsWith(x)));
    const out = [];
    for (const [sp, sport, sn] of SPS) {
      for (const o of [off, off + 1]) {
        if (o < -7 || o > 7) continue;
        for (const f of await feed(sp, o)) {
          const ts = +f.AD * 1000; if (ts < d0 + 3 * 3600e3 || ts > d0 + 30 * 3600e3) continue;
          const h = words.filter(w => hitW(f.AE, w)).length, a = words.filter(w => hitW(f.AF, w)).length;
          if (!h && !a) continue;
          const young = YOUTH.test(`${f.AE} ${f.AF}`) && !youthAsked;
          // après minuit (nuit suivante) : un peu moins probable qu'un match du jour choisi
          out.push({ f, sp, sport, sn, ts, h, a, sc: h + a + (sport === 'soccer' ? 0.2 : 0) - (young ? 1.5 : 0) - (ts >= d0 + DAY ? 0.4 : 0) });
        }
      }
    }
    const seen = new Set();
    return out.filter(c => !seen.has(c.f.AA) && seen.add(c.f.AA)).sort((x, y) => y.sc - x.sc);
  }

  // types de pari possibles pour ce texte et ce match ; plusieurs = l'app demande
  function readBet(text, c) {
    const t = N(text), H = c.f.AE, A = c.f.AF, ot = ['hockey', 'basket', 'handball'].includes(c.sport);
    const num = (t.match(/(\d+[.,]5)/) || [])[1], L = num ? parseFloat(num.replace(',', '.')) : null;
    const over = /\+\s*\d|plus de|over|\bo\s?\d/.test(t), under = /moins de|under|\bu\s?\d|(^|\s)-\s*\d/.test(t);
    const side = c.h && !c.a ? 'h' : c.a && !c.h ? 'a' : null, nm = side === 'h' ? H : side === 'a' ? A : '';
    const half = /1re mi|premiere mi|mi-temps 1|1ere mi|\bmt\b|\b1mt\b/.test(t) ? 1 : /2e mi|seconde mi|deuxieme mi/.test(t) ? 2 : 0;
    const hl = half ? ` (${half === 1 ? '1re' : '2e'} mi-temps)` : '';
    const o = (label, s) => ({ label, settle: { k: 'fsx', ...s, half } });
    const ou = (what, line, sd) => `${sd === 'o' ? 'Plus' : 'Moins'} de ${String(line).replace('.', ',')} ${what}`;
    // corners / cartons : total du match, ou d'une équipe si la ligne est plausible pour une seule équipe
    const stat = /corner/.test(t) ? ['Corner kicks', 'corners', 9.5] : /carton|card|jaune/.test(t) ? ['Yellow cards', 'cartons', 3.5] : null;
    if (stat && L != null && (over || under)) {
      const sd = over && !under ? 'o' : 'u', tot = o(`${ou(stat[1], L, sd)} dans le match${hl}`, { kind: 'stat', stat: stat[0], line: L, side: sd, who: null });
      if (!side || L > stat[2] + 1) return [tot];
      return [tot, o(`${nm} : ${ou(stat[1], L, sd)}${hl}`, { kind: 'stat', stat: stat[0], line: L, side: sd, who: side })];
    }
    if (/(deux|2) equipes marquent|ldem|btts/.test(t)) return [o(`Les deux équipes marquent : ${/\bnon\b|\bno\b/.test(t) ? 'non' : 'oui'}${hl}`, { kind: 'btts', yes: !/\bnon\b|\bno\b/.test(t) })];
    const unit = c.sport === 'soccer' ? 'buts' : c.sport === 'hockey' ? 'buts' : 'points';
    if (L != null && (over || under) && !/handicap|hcp/.test(t)) {
      const sd = over && !under ? 'o' : 'u', tot = o(`${ou(unit, L, sd)} dans le match${hl}`, { kind: 'tot', line: L, side: sd, who: null });
      if (!side) return [tot];
      const team = o(`${nm} : ${ou(unit, L, sd)}${hl}`, { kind: 'team', line: L, side: sd, who: side });
      const hcp = o(`${nm} ${sd === 'o' ? '+' : '-'}${String(L).replace('.', ',')} (handicap)${hl}`, { kind: 'hcp', line: sd === 'o' ? L : -L, who: side });
      // « Pau -2,5 buts » = buts de l'équipe ; « Lens -1,5 » sans unité = handicap ; ligne trop haute pour une équipe = total du match
      if (L > (c.sport === 'soccer' || c.sport === 'hockey' ? 4.5 : 160)) return [tot];
      return /buts?|points|pts/.test(t) ? [team, tot, hcp] : [hcp, team, tot];
    }
    if (L != null && side && /handicap|hcp|[+-]\s*\d/.test(t)) { const sg = (t.match(/([+-])\s*\d+[.,]5/) || [])[1] || '+'; return [o(`${nm} ${sg}${String(L).replace('.', ',')} (handicap)${hl}`, { kind: 'hcp', line: sg === '-' ? -L : L, who: side })]; }
    if (/ ou nul|nul ou |double chance|\b1x\b|\bx2\b/.test(t) && side) return [o(`${nm} ou nul${hl}`, { kind: 'dc', who: side })];
    if (/\bnul\b|\bdraw\b/.test(t)) return [o(`Match nul${ot ? ' (temps réglementaire)' : ''}${hl}`, { kind: 'x', ot: false })];
    if (side) {
      const reg = o(`Victoire ${nm}${ot ? ' (temps réglementaire)' : ''}${hl}`, { kind: 'win', who: side, ot: false });
      const inc = o(`Victoire ${nm} (prolongation incluse)${hl}`, { kind: 'win', who: side, ot: true });
      if (!ot) return [reg, o(`${nm} ou nul${hl}`, { kind: 'dc', who: side })];
      if (/prolongation|incluse|inclus|vainqueur/.test(t)) return [inc];
      if (/reglementaire|60 min|1n2|1x2/.test(t)) return [reg];
      return c.sport === 'basket' ? [inc] : [reg, inc];
    }
    return [];
  }

  /* text : le prono ; day : AAAAMMJJ ; choix : réponse à une question précédente
     -> { bets: [{ label, matchName, settle, ref, ts, sport, comp }] } ou { ask, q } ou {} (rien trouvé) */
  async function lire(text, day, choix) {
    if (choix && choix.kind === 'aucun') return {};
    let cs = await candidates(text, day);
    if (!cs.length) return {};
    if (choix && (choix.kind === 'fsm' || choix.kind === 'fsb')) cs = cs.filter(c => c.f.AA === choix.id);
    else {
      const best = cs[0].sc, close = cs.filter(c => c.sc >= best - 0.3);
      if (close.length > 1) return { ask: close.slice(0, 4).map(c => ({ kind: 'fsm', id: c.f.AA, n: `${c.f.AE} - ${c.f.AF}`, team: `${c.sn} · ${c.f.lg.split(':').pop().trim()} · ${new Date(c.ts).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` })), q: 'Quel match ? (l’app ne l’analyse pas : elle suivra seulement le résultat)' };
      cs = [cs[0]];
    }
    const c = cs[0]; if (!c) return {};
    let opts = readBet(text, c);
    if (choix && choix.kind === 'fsb') opts = opts.filter(x => x.label === choix.n);
    if (!opts.length) return {};
    if (opts.length > 1) return { ask: opts.map(x => ({ kind: 'fsb', n: x.label, mid: c.f.AA, id: c.f.AA })), q: `${c.f.AE} - ${c.f.AF} : quel pari exactement ?` };
    const x = opts[0];
    return { bets: [{ label: x.label, matchName: `${c.f.AE} - ${c.f.AF}`, settle: { ...x.settle, fsId: c.f.AA, sp: c.sp }, ref: { src: 'fs', id: `fs:${c.f.AA}`, fsId: c.f.AA, sp: c.sp, ts: c.ts },
      ts: c.ts, sport: c.sport, comp: `${c.sn} · ${c.f.lg.split(':').pop().trim()}` }] };
  }

  // règlement d'après le score final et les statistiques Flashscore
  const stats = new Map();
  async function statOf(sp, id, name) {
    let rows = stats.get(id);
    if (!rows) {
      const r = await fetch(`/api/fs?sp=${sp}&st=${id}`, { cache: 'no-store' }).catch(() => null);
      const txt = r && r.ok ? await r.text() : ''; rows = [];
      // premier bloc = match entier, puis 1re et 2e mi-temps
      let part = -1;
      txt.split('¬~').forEach(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); });
        if (f.SE) part++; if (f.SG) rows.push({ part: Math.max(0, part), n: f.SG, h: +f.SH, a: +f.SI }); });
      if (rows.length) stats.set(id, rows);
    }
    return rows;
  }
  async function settle(b) {
    const s = b.settle, now = Date.now(), off = offOf(b.ts);
    if (b.ts > now - 100 * 60e3) return null;
    if (off < -7) return 'void';
    const f = (await feed(s.sp, off)).find(x => x.AA === s.fsId) || (await feed(s.sp, off + 1)).find(x => x.AA === s.fsId);
    if (!f) return now - b.ts > 3 * DAY ? 'void' : null;
    if (f.AB !== '3') return /^(4|5)$/.test(f.AB) || now - b.ts > 3 * DAY ? 'void' : null; // 4/5 : reporté, annulé
    const g = k => /^-?\d+$/.test(f[k] || '') ? +f[k] : null;
    let h = g('AG'), a = g('AH');
    // temps réglementaire (hockey : 3 tiers ; foot : 90 min si prolongation) ; mi-temps : 1re période
    const per = [['BA', 'BB'], ['BC', 'BD'], ['BE', 'BF'], ['BG', 'BH']].map(([x, y]) => [g(x), g(y)]);
    if (s.half === 1) { if (per[0][0] == null) return 'void'; [h, a] = per[0]; }
    else if (s.half === 2) { if (per[1][0] == null) return 'void'; [h, a] = per[1]; }
    else if (!s.ot && b.sport === 'hockey' && per.slice(0, 3).every(p => p[0] != null)) { h = per[0][0] + per[1][0] + per[2][0]; a = per[0][1] + per[1][1] + per[2][1]; }
    if (h == null || a == null) return null;
    const me = s.who === 'h' ? h : a, op = s.who === 'h' ? a : h, side = (v, line, sd) => sd === 'o' ? v > line : v < line;
    switch (s.kind) {
      case 'win': return me > op;
      case 'x': return h === a;
      case 'dc': return me >= op;
      case 'btts': return (h > 0 && a > 0) === s.yes;
      case 'tot': return side(h + a, s.line, s.side);
      case 'team': return side(me, s.line, s.side);
      case 'hcp': return me + s.line > op ? true : me + s.line === op ? 'void' : false;
      case 'stat': {
        const r = (await statOf(s.sp, s.fsId)).filter(x => x.part === (s.half || 0) && x.n === s.stat);
        if (!r.length) return now - b.ts > 2 * DAY ? 'void' : null;
        const v = s.who === 'h' ? r[0].h : s.who === 'a' ? r[0].a : r[0].h + r[0].a;
        return side(v, s.line, s.side);
      }
    }
    return null;
  }
  return { lire, settle, candidates, readBet };
})();
