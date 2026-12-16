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
  const FRA = { fribourg: 'freiburg', cologne: 'koln', munich: 'munchen', mayence: 'mainz', breme: 'bremen', hambourg: 'hamburger', seville: 'sevilla', lisbonne: 'lisbon', anvers: 'antwerp',
    bruges: 'brugge', gand: 'gent', naples: 'napoli', turin: 'torino', genes: 'genoa', florence: 'fiorentina', prague: 'praha', varsovie: 'warszawa', belgrade: 'belgrade', copenhague: 'copenhagen',
    athenes: 'athens', moscou: 'moscow', kiev: 'kyiv', bale: 'basel', lucerne: 'luzern', salzbourg: 'salzburg', vienne: 'wien', glasgow: 'glasgow', eindhoven: 'psv', leverkusen: 'leverkusen',
    francfort: 'frankfurt', dortmund: 'dortmund', saragosse: 'zaragoza', majorque: 'mallorca', 'la coruna': 'coruna', sporting: 'sporting', bilbao: 'bilbao', saint: 'st', besiktas: 'besiktas' };
  const withFr = w => FRA[w] && FRA[w] !== w ? [w, FRA[w]] : [w];
  const YOUTH = /\b(u1\d|u2\d|women|w|ii|b|reserves?)\b/i;

  // matchs d'une journée (décalage en jours par rapport à aujourd'hui) pour un sport
  const feeds = new Map();
  async function feed(sp, off, maxAge = 3 * 60e3) {
    const k = `${sp}|${off}`, hit = feeds.get(k);
    if (hit && Date.now() - hit.t < maxAge) return hit.rows;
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
    const words = toks(text).flatMap(withFr); if (!words.length) return [];
    const ball = /⚽/.test(text) || /buteur|decisif|marque\b|corner|carton|ldem|equipes marquent/.test(N(text));
    const d0 = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8)).getTime(), off = offOf(d0);
    const youthAsked = YOUTH.test(text);
    // une faute de frappe tolérée sur les noms de 6 lettres ou plus (« Toreense » pour Torreense)
    const near = (x, w) => { if (Math.min(x.length, w.length) < 6 || Math.abs(x.length - w.length) > 1) return false; let i = 0, j = 0, e = 0; while (i < x.length && j < w.length) { if (x[i] === w[j]) { i++; j++; continue; } if (++e > 1) return false; if (x.length > w.length) i++; else if (w.length > x.length) j++; else { i++; j++; } } return e + (x.length - i) + (w.length - j) <= 1; };
    // abréviation Flashscore (« Din. Zagreb ») : « din. » vaut pour « dinamo »
    const abbr = (name, w) => (String(name).match(/[A-Za-z]{3,}\./g) || []).some(a => w.startsWith(N(a).replace('.', '')));
    const hitW = (name, w) => abbr(name, w) || toks(name).some(x => x === w || (w.length >= 5 && x.startsWith(w)) || (x.length >= 5 && w.startsWith(x)) || near(x, w));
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
          out.push({ f, sp, sport, sn, ts, h, a, sc: h + a + (sport === 'soccer' ? (ball ? 1 : 0.2) : 0) - (young ? 1.5 : 0) - (ts >= d0 + DAY ? 0.4 : 0) });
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
    if (c.sport === 'soccer' && /buteur|decisif|marque\b|marque un but/.test(t) && !/equipes marquent/.test(t)) {
      // nom du joueur : les mots avant « décisif / buteur / marque » qui ne sont pas l'équipe
      const pre = t.split(/\b(?:decisif|buteur|marque)\b|\(| - /)[0].split(' ').filter(w => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w) && !toks(`${H} ${A}`).some(x => x === w || w.startsWith(x) || x.startsWith(w)));
      const pn = pre.slice(-2).join(' ').replace(/\b\w/g, x => x.toUpperCase()); if (!pn) return [];
      const dec = /decisif/.test(t);
      return [o(dec ? `${pn} décisif (but ou passe)` : `${pn} buteur`, { kind: dec ? 'dec' : 'scr', pn })];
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
      if (!ot) return /gagne|victoire|vainqueur|win/.test(t) ? [reg] : [reg, o(`${nm} ou nul${hl}`, { kind: 'dc', who: side })];
      if (/prolongation|incluse|inclus|vainqueur/.test(t)) return [inc];
      if (/reglementaire|60 min|1n2|1x2/.test(t)) return [reg];
      return c.sport === 'basket' ? [inc] : [reg, inc];
    }
    return [];
  }

  /* text : le prono ; day : AAAAMMJJ ; choix : réponse à une question précédente
     -> { bets: [{ label, matchName, settle, ref, ts, sport, comp }] } ou { ask, q } ou {} (rien trouvé) */
  async function lire(text, day, choix, strict) {
    if (choix && choix.kind === 'aucun') return {};
    let cs = await candidates(text, day);
    // messages de canaux (strict) : les deux équipes nommées, ou une équipe + un vrai mot de pari ; jamais de question
    if (strict) cs = cs.filter(c => (c.h && c.a) || /gagne|victoire|vainqueur|\bnul\b|buts?\b|corner|carton|handicap|marquent|buteur|decisif|marque|plus de|moins de|over|under/.test(N(text)));
    if (strict && /^total de buts\s*[•:]/i.test(text) && /\s(?:vs?\.?|contre)\s/i.test(text)) cs = cs.filter(c => c.h && c.a);
    if (!cs.length) return {};
    if (choix && (choix.kind === 'fsm' || choix.kind === 'fsb')) cs = cs.filter(c => c.f.AA === choix.id);
    else {
      const best = cs[0].sc, close = cs.filter(c => c.sc >= best - 0.3);
      if (close.length > 1 && strict) return {};
      if (close.length > 1) return { ask: close.slice(0, 4).map(c => ({ kind: 'fsm', id: c.f.AA, n: `${c.f.AE} - ${c.f.AF}`, team: `${c.sn} · ${c.f.lg.split(':').pop().trim()} · ${new Date(c.ts).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` })), q: 'Quel match ? (l’app ne l’analyse pas : elle suivra seulement le résultat)' };
      cs = [cs[0]];
    }
    const c = cs[0]; if (!c) return {};
    let opts = readBet(text, c);
    if (choix && choix.kind === 'fsb') opts = opts.filter(x => x.label === choix.n);
    if (!opts.length) return {};
    if (opts.length > 1 && strict) opts = [opts[0]];
    if (opts.length > 1) return { ask: opts.map(x => ({ kind: 'fsb', n: x.label, mid: c.f.AA, id: c.f.AA })), q: `${c.f.AE} - ${c.f.AF} : quel pari exactement ?` };
    const x = opts[0], M = await modelOf(c).catch(() => null), p = pOf(M, x.settle);
    return { bets: [{ p: p != null && p > 0.01 && p < 0.99 ? p : null, model: modelTxt(M, c), label: x.label, matchName: `${c.f.AE} - ${c.f.AF}`, settle: { ...x.settle, fsId: c.f.AA, sp: c.sp }, ref: { src: 'fs', id: `fs:${c.f.AA}`, fsId: c.f.AA, sp: c.sp, ts: c.ts },
      ts: c.ts, sport: c.sport, comp: `${c.sn} · ${c.f.lg.split(':').pop().trim()}` }] };
  }

  /* Une ligne d'un ticket combiné : le match est donné (« A - B »), la sélection dit quelle équipe. -> pari suivi, ou null */
  async function jambe(match, label, sel, pari, day) {
    const [eh, ea] = String(match).split(/\s+-\s+/); if (!ea) return null;
    // les deux équipes reconnues ; sinon une seule (« Paris SG » écrit par Winamax, « PSG » chez Flashscore), si elle ne laisse aucun doute
    const all = await candidates(match, day), both = all.filter(c => c.h && c.a), cs = both.length ? both : all.filter(c => c.h || c.a);
    if (!cs.length || (cs[1] && cs[1].sc >= cs[0].sc - 0.3)) return null; // introuvable ou douteux : résultat mis à la main
    const c = cs[0], hits = name => { const n = toks(name).flatMap(withFr); return toks(sel).flatMap(withFr).filter(w => n.some(x => x === w || (w.length >= 5 && x.startsWith(w)) || (x.length >= 5 && w.startsWith(x)))).length; };
    const h = Math.max(hits(c.f.AE), hits(eh)), a = Math.max(hits(c.f.AF), hits(ea));
    const marche1 = /r[ée]sultat|vainqueur|1n2/i.test(label);
    const texte = marche1 ? `${/nul/i.test(sel) ? 'match nul' : 'victoire'} ${/vainqueur/i.test(label) ? 'vainqueur' : 'reglementaire'}` : pari;
    if (marche1 && !/nul/i.test(sel) && h === a) return null;
    const x = readBet(texte, { ...c, h: h > a ? 1 : 0, a: a > h ? 1 : 0 })[0];
    return x ? { label: x.label, matchName: `${c.f.AE} - ${c.f.AF}`, settle: { ...x.settle, fsId: c.f.AA, sp: c.sp }, ref: { src: 'fs', id: `fs:${c.f.AA}`, fsId: c.f.AA, sp: c.sp, ts: c.ts }, ts: c.ts, sport: c.sport } : null;
  }

  /* Face-à-face (Flashscore) : les derniers matchs des deux équipes et leurs confrontations, avant le match demandé */
  async function faceAFace(hName, aName, ts) {
    const d = new Date(ts || Date.now()), day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const c = (await candidates(`${hName} - ${aName}`, day)).filter(x => x.sport === 'soccer' && x.h && x.a)[0];
    return c ? form(c) : null;
  }

  /* ---------- Modèle simple pour n'importe quel match : 10 derniers matchs de chaque équipe (Flashscore) ----------
     Foot, hockey : buts attendus (Poisson) = attaque de l'un × défense de l'autre, au niveau du championnat (moyenne des matchs lus),
     lissés vers cette moyenne quand une équipe a peu joué. Basket, handball, rugby : points attendus et écart (loi normale).
     Volley : taux de victoires. Pas de compos ni de blessés : badge « modèle simple », vérifié ensuite sur les résultats réels. */
  const SD = { basket: [12.5, 18], handball: [5.2, 6.5], rugby: [14, 16] }; // écart-type de l'écart et du total
  const models = new Map();
  async function form(c) {
    const r = await fetch(`/api/fs?sp=${c.sp}&hh=${c.f.AA}`, { cache: 'no-store' }).catch(() => null);
    const txt = r && r.ok ? await r.text() : ''; if (!txt) return null;
    const lists = []; let sec = -1, tab = 0;
    txt.split('¬~').forEach(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); });
      if (f.KA) tab++; if (tab !== 1) return; // onglet « Overall » seulement
      if (f.KB) { sec++; lists[sec] = []; return; }
      if (f.KC && sec >= 0 && sec < 3 && +f.KC < +c.f.AD - 3600 && f.KP !== c.f.AA) { // seulement les matchs AVANT celui-ci (jamais son propre résultat)
        const reg = /^\d+$/.test(f.KX || '') && /^\d+$/.test(f.KY || ''), H = +(reg && c.sport !== 'basket' ? f.KX : f.KU), A = +(reg && c.sport !== 'basket' ? f.KY : f.KT);
        if (!isFinite(H) || !isFinite(A) || f.KU === undefined) return;
        const away = f.KS === 'away'; if (lists[sec].length < 10) lists[sec].push({ n: [f.KJ, f.KK].map(x => String(x || '').replace(/^\*/, '')), lg: f.KF || '', ts: +f.KC * 1000, gf: away ? A : H, ga: away ? H : A, home: !away, hS: H, aS: A, w: /^w/.test(f.WIS || '') });
      } });
    return lists.length >= 2 ? { h: lists[0] || [], a: lists[1] || [], h2h: lists[2] || [] } : null;
  }
  const pois = (l, k) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };
  const ncdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
  async function modelOf(c) {
    if (models.has(c.f.AA)) return models.get(c.f.AA);
    const F = await form(c).catch(() => null); let M = null;
    // championnat principal de chaque équipe : s'ils diffèrent (coupe d'Europe…), les buts ne se comparent pas → pas de chance
    const main = l => { const n = {}; l.forEach(x => { n[x.lg] = (n[x.lg] || 0) + 1; }); return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0]; };
    if (F && F.h.length >= 3 && F.a.length >= 3 && main(F.h) === main(F.a)) {
      const all = [...F.h, ...F.a], K = 4;
      const bh = all.reduce((s, x) => s + x.hS, 0) / all.length, ba = all.reduce((s, x) => s + x.aS, 0) / all.length, b = (bh + ba) / 2;
      const avg = (l, f) => l.reduce((s, x) => s + f(x), 0) / l.length, sh = (v, n) => (v * n + b * K) / (n + K);
      const hA = sh(avg(F.h, x => x.gf), F.h.length) / b, hD = sh(avg(F.h, x => x.ga), F.h.length) / b;
      const aA = sh(avg(F.a, x => x.gf), F.a.length) / b, aD = sh(avg(F.a, x => x.ga), F.a.length) / b;
      const lh = bh * hA * aD, la = ba * aA * hD;
      M = { sport: c.sport, lh, la, n: [F.h.length, F.a.length], h2h: F.h2h.length,
        form: [F.h.slice(0, 5).map(x => x.gf > x.ga ? 'V' : x.gf < x.ga ? 'D' : 'N').join(''), F.a.slice(0, 5).map(x => x.gf > x.ga ? 'V' : x.gf < x.ga ? 'D' : 'N').join('')],
        wr: [(F.h.filter(x => x.gf > x.ga).length + 1) / (F.h.length + 2), (F.a.filter(x => x.gf > x.ga).length + 1) / (F.a.length + 2)] };
      if (c.sport === 'soccer' || c.sport === 'hockey') {
        const G = c.sport === 'soccer' ? 10 : 14, grid = [];
        for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) grid.push([i, j, pois(lh, i) * pois(la, j)]);
        M.grid = grid;
      }
    }
    models.set(c.f.AA, M);
    return M;
  }
  // chance d'un pari selon le modèle (null si le modèle ne sait pas : corners, cartons, mi-temps hors foot…)
  function pOf(M, s) {
    if (!M) return null;
    const sum = f => M.grid.reduce((t, [i, j, p]) => t + (f(i, j) ? p : 0), 0);
    const me = (i, j) => s.who === 'h' ? [i, j] : [j, i];
    if (M.grid) {
      let g = M.grid;
      if (s.half) { if (M.sport !== 'soccer') return null; const f = s.half === 1 ? 0.45 : 0.55, lh = M.lh * f, la = M.la * f; g = []; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) g.push([i, j, pois(lh, i) * pois(la, j)]); }
      const S = f => g.reduce((t, [i, j, p]) => t + (f(i, j) ? p : 0), 0);
      const pH = S((i, j) => i > j), pA = S((i, j) => i < j), pX = 1 - pH - pA;
      switch (s.kind) {
        case 'win': { const base = s.who === 'h' ? pH : pA; return s.ot ? base + pX * (s.who === 'h' ? M.lh : M.la) / (M.lh + M.la) : base; }
        case 'x': return pX;
        case 'dc': return (s.who === 'h' ? pH : pA) + pX;
        case 'btts': { const y = S((i, j) => i > 0 && j > 0); return s.yes ? y : 1 - y; }
        case 'tot': return S((i, j) => s.side === 'o' ? i + j > s.line : i + j < s.line);
        case 'team': return S((i, j) => { const [m] = me(i, j); return s.side === 'o' ? m > s.line : m < s.line; });
        case 'hcp': { const w = S((i, j) => { const [m, o] = me(i, j); return m + s.line > o; }), v = S((i, j) => { const [m, o] = me(i, j); return m + s.line === o; }); return v < 0.999 ? w / (1 - v) : null; }
      }
      return null;
    }
    if (s.half || s.kind === 'stat' || s.kind === 'btts') return null;
    if (M.sport === 'volley') { const a = M.wr[0] + 0.04, b = M.wr[1]; const ph = a * (1 - b) / (a * (1 - b) + b * (1 - a)); return s.kind === 'win' ? (s.who === 'h' ? ph : 1 - ph) : null; }
    const sd = SD[M.sport]; if (!sd) return null;
    const dH = M.lh - M.la, tot = M.lh + M.la, mine = s.who === 'h' ? dH : -dH;
    switch (s.kind) {
      case 'win': return ncdf(mine / sd[0]);
      case 'x': return ncdf(0.5 / sd[0]) - ncdf(-0.5 / sd[0]);
      case 'dc': return ncdf((mine + 0.5) / sd[0]);
      case 'tot': return s.side === 'o' ? 1 - ncdf((s.line - tot) / sd[1]) : ncdf((s.line - tot) / sd[1]);
      case 'team': { const m = s.who === 'h' ? M.lh : M.la, z = (s.line - m) / (sd[1] / Math.SQRT2); return s.side === 'o' ? 1 - ncdf(z) : ncdf(z); }
      case 'hcp': return ncdf((mine + s.line) / sd[0]);
    }
    return null;
  }
  const modelTxt = (M, c) => !M ? '' : `Modèle simple (${M.n[0]} et ${M.n[1]} derniers matchs, Flashscore) : ${c.sport === 'soccer' || c.sport === 'hockey' ? 'buts' : 'points'} attendus ${M.lh.toFixed(1).replace('.', ',')} - ${M.la.toFixed(1).replace('.', ',')} · forme ${M.form[0] || '–'} / ${M.form[1] || '–'}`;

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
      case 'scr': case 'dec': {
        const r = await fetch(`/api/fs?sp=${s.sp}&su=${s.fsId}`, { cache: 'no-store' }).catch(() => null);
        const txt = r && r.ok ? await r.text() : '', ev = [];
        txt.split('¬~').forEach(blk => { let k = null; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i < 0) return; const key = kv.slice(0, i), v = kv.slice(i + 1);
          if (key === 'IF') k = { n: v }; if (key === 'IK' && k) { k.t = v; ev.push(k); } }); });
        if (!ev.length) return h + a === 0 ? false : now - b.ts > 2 * DAY ? 'void' : null; // pas encore de détail
        const sur = N(s.pn).split(' ').pop(), me2 = e => N(e.n).replace(/ [a-z]\.?$/, '').split(' ').includes(sur);
        const ok = ev.some(e => me2(e) && (e.t === 'Goal' || (s.kind === 'dec' && e.t === 'Assistance')));
        return ok;
      }
      case 'stat': {
        const r = (await statOf(s.sp, s.fsId)).filter(x => x.part === (s.half || 0) && x.n === s.stat);
        if (!r.length) return now - b.ts > 2 * DAY ? 'void' : null;
        const v = s.who === 'h' ? r[0].h : s.who === 'a' ? r[0].a : r[0].h + r[0].a;
        return side(v, s.line, s.side);
      }
    }
    return null;
  }
  async function live(b) {
    const f = (await feed(b.ref.sp, offOf(b.ts), 50000)).find(x => x.AA === b.ref.fsId);
    if (!f || !['2','3'].includes(f.AB) || !/^\d+$/.test(f.AG) || !/^\d+$/.test(f.AH)) return null;
    return { st: f.AB === '3' ? 'post' : 'in', h: {g: +f.AG}, a: {g: +f.AH} };
  }
  return { faceAFace, jambe, lire, settle, live, candidates, readBet, modelOf, pOf };
})();
