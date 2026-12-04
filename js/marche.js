/* Analyse « marché » : pour tous les matchs proposés par les bookmakers que l'app ne sait pas analyser
   en détail (petits championnats, autres sports), la probabilité de chaque pari est la moyenne des
   bookmakers, marge retirée (données API-Football, collectées chaque nuit par collecte_api.py). */
window.App = window.App || {};

App.marche = (() => {
  const { t, m, d } = App;
  const SPORT = { soccer: 'soccer', basketball: 'basket', hockey: 'hockey', handball: 'handball', volleyball: 'volley', rugby: 'rugby' };
  const UNIT = { basketball: 'points', hockey: 'buts', handball: 'buts', rugby: 'points', volleyball: 'points' };
  const fl = l => t.num(Math.abs(l), 1);

  async function fetchFirst(urls) {
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: 'no-store' });
        if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
      } catch (e) { /* source suivante */ }
    }
    return null;
  }
  const load = day => fetchFirst([`/api/marche?day=${day}`]);
  let scoresCache = null, scoresAt = 0;
  // les scores finaux (handball, hockey, volley, petits championnats) sont republiés chaque nuit : on ne garde pas une copie
  // plus vieille que 5 minutes, sinon une page ouverte la veille ne verrait jamais les résultats du matin
  async function scores() {
    if (!scoresCache || Date.now() - scoresAt > 5 * 60000) {
      const j = await fetchFirst(['/api/scores-api', 'en-ligne/scores-api.json']);
      if (j) { scoresCache = j; scoresAt = Date.now(); } else if (!scoresCache) scoresCache = {};
    }
    return scoresCache;
  }
  const resetScores = () => { scoresAt = 0; };

  /* ---------- Libellés ---------- */
  function labelSoccer(s, H, A) {
    const sign = s.side === 'o' ? '+' : '-';
    const tm = w => w === 'h' ? H : A;
    switch (s.k) {
      case '1x2': return ['1N2', s.sel === '1' ? `Victoire ${H}` : s.sel === '2' ? `Victoire ${A}` : 'Match nul'];
      case 'dc': return ['Double chance', s.sel === '1X' ? `${H} ou nul` : s.sel === 'X2' ? `Nul ou ${A}` : `${H} ou ${A} (pas de nul)`];
      case 'tot': return ['Buts', `${sign}${fl(s.line)} buts`];
      case 'team': return ['Buts équipe', `${tm(s.who)} ${sign}${fl(s.line)} but${s.line > 1 ? 's' : ''}`];
      case 'btts': return ['Les deux marquent', s.sel ? 'Les deux équipes marquent' : 'Les deux équipes marquent : non'];
      case 'ht1x2': return ['Mi-temps', s.sel === '1' ? `${H} mène à la pause` : s.sel === '2' ? `${A} mène à la pause` : 'Nul à la pause'];
      case 'htot': return ['Mi-temps', `${sign}${fl(s.line)} but${s.line > 1 ? 's' : ''} en ${s.half === 1 ? '1re' : '2e'} mi-temps`];
      case 'hcp': return ['Handicap', `${tm(s.who)} ${s.line > 0 ? '+' : '-'}${fl(s.line)} (handicap)`];
      case 'htft': { const n = c => c === '1' ? H : c === '2' ? A : 'Nul'; return ['Mi-temps', `Mi-temps / fin : ${n(s.sel[0])} / ${n(s.sel[2])}`]; }
    }
    return null;
  }
  function labelOther(s, H, A, sport) {
    const u = UNIT[sport] || 'points';
    const tm = w => w === 'h' ? H : A;
    switch (s.k) {
      case '1x2': return ['Vainqueur', s.sel === 'X' ? 'Match nul (temps réglementaire)' : `Victoire ${s.sel === '1' ? H : A} (temps réglementaire)`];
      case 'win': return ['Vainqueur', `Victoire ${tm(s.who)}${sport === 'volleyball' ? '' : ' (prolongation incluse)'}`];
      case 'tot': return [u === 'buts' ? 'Buts' : 'Points', `${s.side === 'o' ? '+' : '-'}${fl(s.line)} ${u}`];
      case 'hcp': return ['Handicap', `${tm(s.who)} ${s.line > 0 ? '+' : '-'}${fl(s.line)} ${u}`];
    }
    return null;
  }

  /* ---------- Rapprochement avec les matchs déjà analysés en détail ---------- */
  const STOP = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'afc', 'club', 'de', 'la', 'le', 'ca', 'cd', 'sv', 'fk', 'sk', 'if', 'bk', 'us', 'rc', 'real', 'city', 'united', 'sporting', 'athletic', 'atletico', 'ud', 'sd', 'ssc', 'bc', 'basket', 'basketball']);
  const toks = n => t.norm(n).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w));
  const same = (a, b) => { const A = toks(a), B = toks(b); return A.some(x => B.some(y => x === y || (x.length >= 5 && (y.startsWith(x) || x.startsWith(y))))); };
  function findApi(data, sport, h, a, ts) {
    const list = (data && data.sports && data.sports[sport]) || [];
    return list.find(x => Math.abs(x.ts - ts) < 3 * 3600000 && same(x.h.name, h) && same(x.a.name, a)) || null;
  }
  // Avis du marché (Pinnacle et autres) pour un match de foot analysé en détail
  function marketFor(data, fx) {
    const x = findApi(data, 'soccer', fx.h.name, fx.a.name, fx.ts);
    if (!x || !x.markets.length) return null;
    const g = (k, f) => { const q = x.markets.find(mk => mk.s.k === k && f(mk.s)); return q ? q.p : undefined; };
    const p1 = g('1x2', s => s.sel === '1'), pX = g('1x2', s => s.sel === 'X'), p2 = g('1x2', s => s.sel === '2');
    if (p1 === undefined || pX === undefined || p2 === undefined) return null;
    const pO = g('tot', s => s.side === 'o' && s.line === 2.5);
    const books = Math.max(...x.markets.map(mk => mk.n));
    return { p1, pX, p2, pO, books, pin: x.markets.some(mk => mk.pin) };
  }

  /* ---------- Matchs que Winamax ne propose jamais ---------- */
  // Compétitions russes et biélorusses (interdites par l'ANJ depuis 2022), équipes de jeunes et réserves
  const BANNED = ['russia', 'belarus'];
  const YOUTH = /\bu ?-?(1[5-9]|2[0-3])\b|youth|junior|juvenil|reserve|primavera|\bsub-?(1[5-9]|2[0-3])\b/i;
  // exception : la KHL est proposée par Winamax (vérifié par l'utilisateur le 30/11, Sibir - Metallurg à 5,20)
  const KHL = x => /\bkhl\b/i.test(String(x.league.name || ''));
  const horsWinamax = x => (BANNED.includes(t.norm(x.league.country || '')) && !KHL(x)) || YOUTH.test(`${x.league.name} ${x.h.name} ${x.a.name}`);

  /* ---------- Construction des analyses « marché » ---------- */
  function build(data, W, existing) {
    const out = [];
    if (!data || !data.sports) return out;
    Object.entries(data.sports).forEach(([sport, list]) => {
      list.forEach(x => {
        if (horsWinamax(x)) return;
        if (x.status !== 'NS'|| x.ts < W.start || x.ts >= W.end || !x.markets.length || x.ts < Date.now()) return;
        const sp = SPORT[sport];
        // déjà analysé en détail (ESPN) ?
        if (existing.some(a => a.sport === sp && a.match.h && Math.abs(a.match.ts - x.ts) < 3 * 3600000 && same(a.match.h.name, x.h.name) && same(a.match.a.name, x.a.name))) return;
        const short = n => n.length > 22 ? n.split(' ').slice(0, 2).join(' ') : n;
        const H = short(x.h.name), A = short(x.a.name);
        const match = { id: `api:${sport}:${x.id}`, src: 'api', apiSport: sport, apiId: x.id, sp: sp, lg: sport, ts: x.ts, st: 'pre',
          h: { id: 'api' + x.h.id, name: x.h.name, short: H, logo: x.h.logo || '' }, a: { id: 'api' + x.a.id, name: x.a.name, short: A, logo: x.a.logo || '' } };
        const books = Math.max(...x.markets.map(mk => mk.n));
        const pin = x.markets.some(mk => mk.pin);
        const conf = pin ? (books >= 3 ? 0.8 : 0.7) : books >= 3 ? 0.65 : books === 2 ? 0.5 : 0.35;
        const bets = [];
        x.markets.forEach(mk => {
          if (!(mk.p > 0.02 && mk.p < 0.995)) return;
          const lab = sport === 'soccer' ? labelSoccer(mk.s, H, A) : labelOther(mk.s, H, A, sport);
          if (!lab) return;
          // Moins de bookmakers sur ce pari précis = un peu moins de confiance
          const c = Math.min(conf, mk.pin ? 0.8 : mk.n >= 3 ? 0.65 : mk.n === 2 ? 0.5 : 0.35);
          bets.push({ group: lab[0], label: lab[1], p: mk.p, conf: c, settle: mk.s, notes: [] });
        });
        if (!bets.length) return;
        const g1 = bets.find(b => b.settle.k === '1x2' && b.settle.sel === '1'), g2 = bets.find(b => b.settle.k === '1x2' && b.settle.sel === '2');
        const gw = s => bets.find(b => b.settle.k === 'win' && b.settle.who === s);
        const pH = g1 ? g1.p : gw('h') ? gw('h').p : 0.5, pA = g2 ? g2.p : gw('a') ? gw('a').p : 0.5;
        const comp = `${x.league.country ? x.league.country + ' · ' : ''}${x.league.name}`;
        out.push({
          match, sport: sp, comp, compId: `api|${sport}|${x.league.id}`, country: x.league.country || '', conf, bets,
          p1: g1 ? g1.p : undefined, pX: (bets.find(b => b.settle.k === '1x2' && b.settle.sel === 'X') || {}).p, p2: g2 ? g2.p : undefined,
          analysisType: 'marche',
          factors: [`Analyse par le marché : moyenne de ${books} bookmaker${books > 1 ? 's' : ''}${pin ? ' dont Pinnacle (la référence)' : ''}, marge retirée.`,
            'Pas d\'historique détaillé disponible gratuitement pour cette compétition : la probabilité est celle des bookmakers.'],
          tags: ['Analyse marché'],
          fav: { side: pH >= pA ? 'h' : 'a', name: pH >= pA ? H : A, pWin: Math.max(pH, pA), fragility: Math.min(pH, pA), isFav: Math.max(pH, pA) >= 0.5 },
        });
      });
    });
    return out;
  }

  /* ---------- Résultats (historique) ---------- */
  /* Résultats publiés sur le web (Flashscore, gratuit, tous sports), lus par le relais /api/fs : un match fini depuis 1 h 45 et encore
     sans score est cherché tout de suite, sans attendre le relevé automatique. Même rapprochement que collecte_api.py (vérifié :
     89 matchs sur 90 retrouvés, scores identiques à API-Football). */
  const FS = { soccer: 1, basketball: 3, hockey: 4, handball: 7, volleyball: 12, rugby: 8, snooker: 15, americanfootball: 5, darts: 14 };
  const FSTOP = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'cd', 'club', 'de', 'la', 'le', 'the', 'fk', 'sk', 'bc', 'hc', 'vc', 'rc', 'ud', 'sv', 'if', 'bk', 'women', 'utd', 'united', 'city', 'real', 'sporting', 'athletic', 'atletico', 'deportivo']);
  const fsToks = n => new Set(String(n || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length >= 3 && !FSTOP.has(w)));
  const fsSame = (a, b) => { const A = fsToks(a), B = fsToks(b); if (!A.size || !B.size) return 0; const c = [...A].filter(w => B.has(w)).length;
    return c ? c / Math.min(A.size, B.size) : [...A].some(x => x.length >= 5 && [...B].some(y => y.length >= 5 && x.slice(0, 5) === y.slice(0, 5))) ? 0.6 : 0; };
  const fsFeeds = new Map();
  async function fsFeed(sp, off, maxAge = 3 * 60e3) {
    const k = `${sp}|${off}`, hit = fsFeeds.get(k);
    if (hit && Date.now() - hit.t < maxAge) return hit.rows;
    const r = await fetch(`/api/fs?sp=${sp}&off=${off}`, { cache: 'no-store' }).catch(() => null);
    const txt = r && r.ok ? await r.text() : '', rows = [];
    let lg = '';
    txt.split('¬~').forEach(blk => { const f = {}; blk.split('¬').forEach(kv => { const i = kv.indexOf('÷'); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); });
      if (f.ZA) lg = f.ZA; if (f.AA) { f.lg = lg; rows.push(f); } });
    fsFeeds.set(k, { t: Date.now(), rows });
    return rows;
  }
  async function fsScore(bet) {
    const sport = bet.ref.apiSport, sp = FS[sport], now = Date.now();
    if (!sp || !(bet.ts < now - 105 * 60e3 && bet.ts > now - 7 * d.DAY)) return null;
    const [hn, an] = String(bet.matchName || '').split(/\s+-\s+/);
    if (!hn || !an) return null;
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const bd = new Date(bet.ts); bd.setHours(0, 0, 0, 0);
    const off = Math.round((bd - day0) / d.DAY);
    const ts = bet.ts / 1000;
    let best = null, bs = 0;
    (await fsFeed(sp, off)).filter(f => f.AB === '3' && f.AG !== undefined && f.AH !== undefined).forEach(f => {
      const dt = Math.abs(+f.AD - ts); if (dt > 3 * 3600) return;
      const sh = fsSame(hn, f.AE), sa = fsSame(an, f.AF), sc = sh + sa - dt / 36000;
      if (((sh >= 0.5 && sa >= 0.5) || (Math.max(sh, sa) >= 1 && dt <= 900)) && sc > bs) { best = f; bs = sc; }
    });
    if (!best) return null;
    const g = k => /^-?\d+$/.test(best[k] || '') ? +best[k] : null, e = { st: 'FT', h: g('AG'), a: g('AH'), src: 'flashscore' };
    if (sport === 'soccer') {
      if (best.AC !== '3') return null; // prolongations : on attend le score du temps réglementaire
      e.h1 = g('BA') != null ? g('BA') : g('BC') != null ? e.h - g('BC') : null;
      e.a1 = g('BB') != null ? g('BB') : g('BD') != null ? e.a - g('BD') : null;
    } else if (sport === 'hockey') {
      const ph = ['BA', 'BC', 'BE'].map(g), pa = ['BB', 'BD', 'BF'].map(g);
      if (![...ph, ...pa].includes(null)) { e.rh = ph.reduce((x, y) => x + y, 0); e.ra = pa.reduce((x, y) => x + y, 0); }
    }
    return e;
  }
  /* Score EN DIRECT d'un match hors ESPN (API-Football / marché, snooker…), lu sur Flashscore (liste du jour, rafraîchie chaque minute).
     Même rapprochement que fsScore (noms d'équipe + heure), mais on accepte les matchs en cours (AB 2) et pas seulement terminés (AB 3).
     Renvoie le même format que ESPN pour l'onglet En direct : { st: 'pre' | 'in' | 'post', h: {g, pts}, a: {g, pts}, detail }. */
  const STAGE = { 12: '1re mi-temps', 13: '2e mi-temps', 38: 'mi-temps', 7: 'prolongation', 8: 'prolongation', 9: 'tirs au but' };
  async function live(bet) {
    const sport = bet.ref.apiSport, sp = FS[sport], now = Date.now();
    if (!sp || bet.ts > now + 10 * 60e3 || bet.ts < now - 24 * 3600e3) return null;
    const [hn, an] = String(bet.matchName || '').split(/\s+-\s+/);
    if (!hn || !an) return null;
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const bd = new Date(bet.ts); bd.setHours(0, 0, 0, 0);
    const off = Math.round((bd - day0) / d.DAY), ts = bet.ts / 1000;
    let best = null, bs = 0;
    (await fsFeed(sp, off, 50e3)).filter(f => f.AE && f.AF && ['1', '2', '3'].includes(f.AB)).forEach(f => {
      const dt = Math.abs(+f.AD - ts); if (dt > 3 * 3600) return;
      const sh = fsSame(hn, f.AE), sa = fsSame(an, f.AF), sc = sh + sa - dt / 36000;
      if (((sh >= 0.5 && sa >= 0.5) || (Math.max(sh, sa) >= 1 && dt <= 900)) && sc > bs) { best = f; bs = sc; }
    });
    if (!best || !/^\d+$/.test(best.AG) || !/^\d+$/.test(best.AH)) return null;
    const g = k => Number(best[k]), st = best.AB === '3' ? 'post' : best.AB === '2' ? 'in' : 'pre';
    return { id: bet.ref.id, sp: sport, st, detail: st === 'in' ? (sport === 'soccer' && STAGE[best.AC]) || 'en cours' : '', h: { g: g('AG'), pts: g('AG') }, a: { g: g('AH'), pts: g('AH') }, src: 'flashscore' };
  }
  async function settle(bet) {
    const sc = await scores();
    let e = sc[`${bet.ref.apiSport}|${bet.ref.apiId}`];
    if (!e) { e = await fsScore(bet).catch(() => null); if (e) sc[`${bet.ref.apiSport}|${bet.ref.apiId}`] = e; }
    if (!e) return Date.now() - bet.ts > 3 * d.DAY ? 'void' : null;
    if (!('h' in e) || e.h === null || e.h === undefined) return 'void';
    const s = bet.settle;
    if (bet.ref.apiSport === 'soccer') {
      const x = { st: 'post', h: { g: e.h, g1: e.h1, cards: 0 }, a: { g: e.a, g1: e.a1, cards: 0 }, detailsOk: e.h1 !== null && e.h1 !== undefined, goals: [], cards: [], hasStats: false };
      return App.soccer.settle(s, x);
    }
    const over = v => s.side === 'o' ? v > s.line : v < s.line;
    const rh = e.rh !== undefined ? e.rh : e.h, ra = e.ra !== undefined ? e.ra : e.a;
    switch (s.k) {
      case '1x2': return (rh > ra ? '1' : rh === ra ? 'X' : '2') === s.sel;
      case 'win': return s.who === 'h' ? e.h > e.a : e.a > e.h;
      case 'tot': return over(e.h + e.a);
      case 'hcp': return (s.who === 'h' ? e.h - e.a : e.a - e.h) + s.line > 0;
    }
    return null;
  }

  // pour les analyses déjà enregistrées (analyse « marché » d'un match jamais proposé par Winamax)
  const exclu = a => a.analysisType === 'marche' && a.match && a.match.h &&
    (horsWinamax({ league: { country: a.country, name: a.comp }, h: a.match.h, a: a.match.a }) || !App.winamax.compOk(a));
  return { load, build, marketFor, settle, live, exclu, SPORT, resetScores };
})();
