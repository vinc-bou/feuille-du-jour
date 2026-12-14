/* Chef d'orchestre : charge les données, lance les modèles, classe les paris, gère l'historique. */
window.App = window.App || {};

App.engine = (() => {
  const { d, m } = App;
  const D = App.data;

  const inWin = (x, W) => x.ts >= W.start && x.ts < W.end;
  const nextYmd = (date, n) => { const x = new Date(date); x.setDate(x.getDate() + n); return d.ymd(x); };
  const uniq = arr => { const s = new Map(); arr.forEach(x => s.set(x.id, x)); return [...s.values()]; };

  async function settings() {
    const saved = (await App.db.get('kv', 'settings')) || {};
    const comps = saved.comps || {};
    const cfg = App.config;
    const on = (sp, c) => comps[sp + ':' + c.id] !== undefined ? comps[sp + ':' + c.id] : c.on;
    return {
      soccer: cfg.soccer.filter(c => on('soccer', c)),
      tennis: cfg.tennis.filter(c => on('tennis', c)),
      basket: cfg.basket.filter(c => on('basket', c)),
      maxPerMatch: 1, // un seul pari par match (le 2e avis est dans l'analyse du match)
      minOdd: Math.max(saved.minOdd || 0, cfg.settings.minOdd), // jamais sous 1,15
      topN: cfg.settings.topN,
      // martingale (Réglages) : cote mini / maxi des paris choisis et nombre de paris au plus par jour
      mart: { min: (saved.mart && saved.mart.min) || 1.40, max: (saved.mart && saved.mart.max) || 99, n: (saved.mart && saved.mart.n) || 4 },
      // « Ma martingale » (Réglages) : gain visé (% du solde du matin), paris au plus par jour, report des pertes, mise maxi (% du solde)
      mm: { goal: (saved.mm && saved.mm.goal) || 1, n: (saved.mm && saved.mm.n) || 4, carry: saved.mm && saved.mm.carry === 0 ? 0 : 1, max: (saved.mm && saved.mm.max) || 100 },
      raw: saved,
    };
  }

  /* ---------- Analyse complète d'une journée ---------- */
  async function run(dayOffset, onStep) {
    await Promise.all([App.winamax.ready, App.cotes.ready, App.calib ? App.calib.ready : null, App.suivi ? App.suivi.ready : null]);
    let horsWx = [];
    const S = await settings();
    const W = d.window(dayOffset);
    const ymds = [d.ymd(W.date), nextYmd(W.date, 1)];
    // Test à l'aveugle : pour un jour passé, l'app se place au matin de ce jour (6 h)
    // et n'utilise que les matchs joués avant. Les résultats ne servent qu'à la fin, pour noter la sélection.
    const replay = dayOffset < 0;
    const now = replay ? W.start : Date.now();
    const before = list => replay ? list.filter(x => x.ts < now) : list;
    const orig = new Map(); // id du match -> match réel (avec le résultat)
    const asPre = x => {
      if (!replay) return x;
      orig.set(x.id, x);
      return x.sp === 'tennis' ? { ...x, st: 'pre', players: x.players.map(p => ({ ...p, winner: false, sets: [] })) }
        : { ...x, st: 'pre', h: { ...x.h, g: 0, g1: 0, pts: 0, q: [] }, a: { ...x.a, g: 0, g1: 0, pts: 0, q: [] }, goals: [], cards: [], odds: null };
    };
    // Données marché API-Football de la journée (collectées la nuit) : avis des bookmakers + matchs supplémentaires
    const MK = replay ? null : await App.marche.load(W.key).catch(() => null);
    const pick = list => replay ? list.filter(x => x.st === 'post' && inWin(x, W)).map(asPre) : list.filter(x => x.st === 'pre' && inWin(x, W));
    const analyses = [];
    const surprises = [];
    const warnings = [];
    let extrasInfo = null;

    // ---- Football ----
    if (S.soccer.length) {
      onStep('Football : historique des championnats et coupes');
      const hist = {};
      await Promise.all(S.soccer.map(async c => { hist[c.id] = await D.soccerHistory(c.id); }));
      onStep('Football : matchs du jour');
      const dayLists = await Promise.all(S.soccer.flatMap(c => ymds.map(y => D.soccerDay(c.id, y))));
      const day = uniq(dayLists.flat());
      const fixtures = pick(day);
      const all = replay ? uniq([...before(Object.values(hist).flat()), ...fixtures]).sort((a, b) => a.ts - b.ts)
        : uniq([...Object.values(hist).flat(), ...day]).sort((a, b) => a.ts - b.ts);
      onStep('Football : données ouvertes (xG, arbitres, cotes, transferts)');
      const X = await App.extras.load(hist, S.soccer.map(c => c.id)).catch(e => { console.warn('Données ouvertes', e); return { ok: false }; });
      extrasInfo = X.ok ? { ok: true, fdMatches: Object.keys(X.byMatch).length, tmClubs: X.club2espn ? Object.keys(X.club2espn).length : 0, fixtures: X.fixtures.length } : { ok: false };
      if (X.ok) {
        const byId = new Map(); Object.values(hist).forEach(list => list.forEach(x => byId.set(x.id, x)));
        Object.entries(X.byMatch).forEach(([id, r]) => { const x = byId.get(id); if (x && r.xg) { x.h.xg = r.xg[0]; x.a.xg = r.xg[1]; } });
      }
      onStep('Football : calcul des forces de chaque équipe');
      const leagues = {};
      S.soccer.filter(c => c.type === 'league').forEach(c => {
        const L = App.soccer.buildLeague(c, before(hist[c.id] || []), now);
        if (L) leagues[c.id] = L; else if ((hist[c.id] || []).length) warnings.push(`${c.name} : pas assez de matchs pour l'analyse`);
      });
      // Championnat principal de chaque équipe
      const teamLeague = {}, cnt = {};
      Object.entries(leagues).forEach(([lg, L]) => {
        before(hist[lg]).forEach(x => { if (x.season !== L.season) return; [x.h.id, x.a.id].forEach(id => { const k = id + '|' + lg; cnt[k] = (cnt[k] || 0) + 1; }); });
      });
      Object.entries(cnt).forEach(([k, n]) => { const [id, lg] = k.split('|'); if (!teamLeague[id] || n > cnt[id + '|' + teamLeague[id]]) teamLeague[id] = lg; });
      const global = App.soccer.buildGlobal(all);
      // Effectifs actuels (pour confirmer les anciens joueurs)
      const rosters = {};
      if (X.ok && X.tm && !replay) {
        onStep('Football : effectifs des équipes du jour');
        await Promise.all(fixtures.flatMap(fx => [fx.h, fx.a].map(async s => { rosters[s.id] = await D.soccerRoster(fx.lg, s.id); })));
      }
      // statistiques de la SAISON dans le championnat du club (en coupe d'Europe, ESPN ne donne que 3-4 matchs de la compétition)
      const rosterStats = {};
      await Promise.all(fixtures.flatMap(fx => [fx.h, fx.a].map(async s => { rosterStats[s.id] = await D.soccerRosterStats(teamLeague[s.id] || fx.lg, s.id).catch(() => null); })));
      // Tireurs de penalty officiels de Premier League (Fantasy Premier League) : seulement si un match anglais est au programme
      let fpl = null;
      if (!replay && fixtures.some(fx => /^eng\./.test(fx.lg))) fpl = await fetch('/api/fpl', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
      const ctxBase = { leagues, global, all, teamLeague, X, rosters, rosterStats, fpl };
      // Pinnacle et cotes Winamax du jour : avis du marché de secours quand API-Football n'a pas le match
      const JW = !replay && App.journee && App.journee.marketFor ? await App.journee.load().then(() => true).catch(() => false) : false;
      const byLg = {};
      fixtures.forEach(fx => {
        const cfg = S.soccer.find(c => c.id === fx.lg);
        try {
          // En test, l'avis des bookmakers vient des cotes d'avant-match archivées (football-data)
          const market = replay ? (X.ok && X.byMatch[fx.id] ? App.extras.implied(X.byMatch[fx.id]) : null)
            : (MK ? App.marche.marketFor(MK, fx) : null) || (JW ? App.journee.marketFor(fx) : null);
          const a = App.soccer.analyzeMatch(fx, { ...ctxBase, lgCfg: cfg, market: market && market.p1 !== undefined ? market : null, noEspnOdds: replay });
          analyses.push(a);
          (byLg[fx.lg] = byLg[fx.lg] || []).push(a);
        } catch (e) { console.warn('Analyse foot', fx, e); }
      });
      // Météo au coup d'envoi (Open-Meteo) : un fait du match, sans effet sur les probabilités
      if (!replay && App.meteo) { if (onStep) onStep('Météo des stades…'); try { await App.meteo.attach(analyses.filter(a => a.sport === 'soccer')); } catch (e) { console.warn('Météo', e); } }
      // Surprise de la journée : nombre attendu de favoris battus et matchs pièges
      Object.entries(byLg).forEach(([lg, list]) => {
        const L = leagues[lg];
        const cfg = S.soccer.find(c => c.id === lg);
        const rate = L ? L.upsetRate : 0.12;
        const expected = rate * list.length;
        const favs = list.filter(a => a.fav.isFav).sort((a, b) => b.fav.fragility - a.fav.fragility);
        const k = list.length >= 3 ? Math.max(1, Math.round(expected)) : (expected >= 0.5 ? 1 : 0);
        const traps = favs.slice(0, k).filter(a => a.fav.fragility >= 0.18);
        traps.forEach(a => { a.trap = true; a.tags.unshift('Match piège'); a.factors.unshift(`Match piège : ${a.fav.name} est le favori le plus fragile de la journée en ${cfg.name}`); });
        surprises.push({ comp: cfg.name, n: list.length, expected, rate, traps: traps.map(a => `${a.match.h.short} - ${a.match.a.short}`), favLose: L ? L.favLoseRate : null });
      });
    }

    // ---- Tennis ----
    if (S.tennis.length) {
      onStep('Tennis : historique des matchs et classements');
      const [histParts, rankParts, dayParts] = await Promise.all([
        Promise.all(S.tennis.map(c => D.tennisHistory(c.id))),
        Promise.all(['atp', 'wta'].map(f => D.tennisRanks(f))),
        Promise.all(S.tennis.flatMap(c => ymds.map(y => D.tennisDay(c.id, y)))),
      ]);
      const ranks = Object.assign({}, ...rankParts);
      const day = uniq(dayParts.flat());
      onStep('Tennis : indices de force par surface');
      const E = App.tennis.build(before([...histParts.flat(), ...day]), ranks);
      const wantF = S.tennis.some(c => c.id === 'wta'), wantM = S.tennis.some(c => c.id === 'atp');
      pick(day).filter(x => (x.gender === 'M' && wantM) || (x.gender === 'F' && wantF))
        .forEach(fx => { try { analyses.push(App.tennis.analyzeMatch(fx, E)); } catch (e) { console.warn('Analyse tennis', fx, e); } });
    }

    // ---- Basket ----
    for (const c of S.basket) {
      onStep(`Basket : ${c.name}`);
      const [hist, dayParts, inj] = await Promise.all([
        D.basketHistory(c.id),
        Promise.all(ymds.map(y => D.basketDay(c.id, y))),
        c.id === 'nba' && !replay ? D.nbaInjuries() : Promise.resolve({}),
      ]);
      const B = App.basket.build(before(hist), now);
      if (!B) { if (hist.length) warnings.push(`${c.name} : pas assez de matchs`); continue; }
      pick(uniq(dayParts.flat()))
        .forEach(fx => { try { analyses.push(App.basket.analyzeMatch(fx, B, inj, c.name)); } catch (e) { console.warn('Analyse basket', fx, e); } });
    }

    // Tous les autres matchs proposés par les bookmakers (autres championnats, autres sports) : analyse par le marché
    if (MK) {
      onStep('Autres matchs : avis du marché');
      const extra = App.marche.build(MK, W, analyses);
      horsWx = [...new Set(extra.filter(a => App.marche.exclu(a)).map(a => a.comp))];
      analyses.push(...extra.filter(a => !App.marche.exclu(a)));
      // avis propre de l'app (notes Elo des équipes) AJOUTÉ à côté de celui des bookmakers, sans rien remplacer
      if (App.avisApp) { onStep('Petits championnats : avis de l’app'); await App.avisApp.annotate(analyses).catch(() => 0); }
      if (extra.length) extrasInfo = { ...(extrasInfo || {}), marche: extra.length };
    }

    // Snooker : matchs du jour (Flashscore) et modèle simple de forme (js/snooker.js)
    if (!replay && App.snooker) {
      onStep('Snooker : forme des joueurs');
      try { analyses.push(...await App.snooker.analyses(W)); } catch (e) { warnings.push('Snooker : matchs indisponibles'); }
    }
    // Fléchettes : notes Elo (js/darts.js)
    if (!replay && App.darts) {
      onStep('Fléchettes : notes Elo');
      try { analyses.push(...await App.darts.analyses(W)); } catch (e) { warnings.push('Fléchettes : matchs indisponibles'); }
    }
    // Football américain (NFL, NCAA) : notes Elo avec écart de points (js/usfoot.js)
    if (!replay && App.usfoot) {
      onStep('Football américain : notes Elo');
      try { analyses.push(...await App.usfoot.analyses(W)); } catch (e) { warnings.push('Football américain : matchs indisponibles'); }
    }
    // NHL : pronos joueurs (buteur, point, tirs) des matchs de la nuit
    if (!replay && App.nhl) {
      onStep('Hockey : pronos joueurs NHL');
      try { analyses.push(...await App.nhl.analyses(W)); } catch (e) { warnings.push('NHL : pronos joueurs indisponibles'); }
    }

    onStep('Classement des paris');
    const { top, all } = rank(analyses, S);
    const combos = buildCombos(top, all);
    let app = [];
    if (replay) {
      // Notation de la sélection avec les vrais résultats
      const mod = sp => sp === 'soccer' ? App.soccer : sp === 'tennis' ? App.tennis : App.basket;
      const res = b => { const r = mod(b.sport).settle(b.settle, orig.get(b.ref.id)); return r === 'void' || r === null || r === undefined ? 'void' : (r ? 'won' : 'lost'); };
      top.forEach(b => { b.result = res(b); });
      [...combos.doubles, ...combos.triples, ...combos.hard].forEach(c => {
        const rs = c.legs.map(l => l.result || res(l));
        c.result = rs.includes('lost') ? 'lost' : rs.every(r => r === 'void') ? 'void' : 'won';
      });
      analyses.forEach(a => { a.real = orig.get(a.match.id); });
    } else { app = appPicks(all); await saveHistory(W.key, top, combos, Date.now(), app, all); }
    analyses.sort((a, b) => a.match.ts - b.match.ts);
    return { W, analyses, top, all, combos, app, surprises, warnings, extras: extrasInfo, replay, horsWinamax: horsWx, ranAt: Date.now() };
  }

  /* ---------- Classement ---------- */
  function favBet(a, s) {
    if (a.sport !== 'soccer') return false;
    const f = a.fav.side, sel = f === 'h' ? '1' : '2';
    return (s.k === '1x2' && s.sel === sel) || (s.k === 'hcp' && s.who === f && s.line < 0) || (s.k === 'nil' && s.who === f)
      || (s.k === 'team' && s.who === f && s.side === 'o');
  }

  function matchName(a) {
    const x = a.match;
    return x.sp === 'tennis' ? `${x.players[0].name} - ${x.players[1].name}` : `${x.h.short} - ${x.a.short}`;
  }

  function rank(analyses, S) {
    const all = [];
    analyses.forEach(a => {
      a.bets.filter(b => App.winamax.betOk({ ...b, a })).forEach(b => {
        const trapBet = !!a.trap && favBet(a, b.settle);
        const notes = [...b.notes];
        if (trapBet) notes.unshift('Match piège');
        // ce que l'app a appris de ses résultats passés (js/calib.js)
        if (App.calib && App.calib.apply && b.pRaw == null) { const q = App.calib.apply({ ...b, sport: a.sport }); if (q.pRaw != null) { b.p = q.p; b.pRaw = q.pRaw; } }
        const score = b.p - 0.07 * (1 - b.conf) - (trapBet ? 0.05 : 0);
        all.push({
          ...b, notes, score, a,
          id: `${a.sport}|${a.match.id}|${JSON.stringify(b.settle)}`,
          ref: { sp: a.sport, lg: a.match.lg, id: a.match.id, ts: a.match.ts, src: a.match.src, apiSport: a.match.apiSport, apiId: a.match.apiId },
          matchName: matchName(a), comp: a.comp, sport: a.sport, ts: a.match.ts,
        });
      });
    });
    all.sort((x, y) => y.score - x.score);
    const per = {}, top = [], taken = new Set();
    // un pari par match au plus (journée creuse : la sélection compte moins de 100 paris)
    [S.maxPerMatch].forEach(limit => {
      for (const b of all) {
        if (top.length >= S.topN) break;
        if (taken.has(b.id) || 1 / b.p < S.minOdd) continue;
        const k = b.ref.id;
        if ((per[k] || 0) >= limit) continue;
        per[k] = (per[k] || 0) + 1;
        taken.add(b.id);
        top.push(b);
      }
    });
    top.sort((x, y) => y.score - x.score);
    top.forEach((b, i) => { b.rank = i + 1; });
    return { top, all };
  }

  // Combinés « grosse cote » : atteindre une cote de 5, 10 ou 15 avec les paris les plus sûrs,
  // un seul pari par match, au plus 2 matchs d'un même championnat de foot.
  const HARD = [5, 10, 15];
  function hardCombos(all) {
    const best = new Map();
    all.forEach(b => {
      if (b.conf < 0.4 || 1 / b.p < 1.15 || (b.notes || []).includes('Match piège') || b.ts < Date.now()) return;
      const k = b.ref.id, cur = best.get(k);
      if (!cur || b.score > cur.score) best.set(k, b);
    });
    const singles = [...best.values()].sort((x, y) => y.score - x.score);
    // version courte : paris à cote 1,40 - 2,30 (moins de matchs, donc moins de marge du bookmaker)
    const mid = new Map();
    all.forEach(b => {
      const o = 1 / b.p;
      if (b.conf < 0.4 || o < 1.4 || o > 2.3 || (b.notes || []).includes('Match piège') || b.ts < Date.now()) return;
      const k = b.ref.id, cur = mid.get(k);
      if (!cur || b.score + 0.3 * b.p > cur.score + 0.3 * cur.p) mid.set(k, b);
    });
    const midList = [...mid.values()].sort((x, y) => (y.score - 0.03 * (1 / y.p)) - (x.score - 0.03 * (1 / x.p)));
    const lgKey = b => b.sport === 'soccer' ? b.ref.lg : null;
    const grow = (list, T, minFin) => {
      const legs = [], per = {};
      let odd = 1;
      const okLeg = b => !legs.some(l => l.ref.id === b.ref.id) && (!lgKey(b) || (per[lgKey(b)] || 0) < 2);
      const push = b => { legs.push(b); odd /= b.p; if (lgKey(b)) per[lgKey(b)] = (per[lgKey(b)] || 0) + 1; };
      while (odd < T - 1e-9 && legs.length < 25) {
        const need = T / odd;
        const free = list.filter(okLeg);
        if (!free.length) return null;
        // dernier pari : le plus sûr de ceux qui suffisent à atteindre la cote visée sans trop la dépasser
        const finisher = 1 / free[0].p < need - 1e-9 && free.find(x => x.p >= minFin && 1 / x.p >= need - 1e-9 && 1 / x.p <= need * 1.3);
        push(finisher || free[0]);
      }
      if (odd < T - 1e-9) return null;
      legs.sort((x, y) => x.ts - y.ts);
      return { legs, p: legs.reduce((a, b) => a * b.p, 1), conf: Math.min(...legs.map(l => l.conf)), target: T, kind: 'hard',
        id: 'H' + T + '§' + legs.map(l => l.id).sort().join('§') };
    };
    const out = [];
    HARD.forEach(T => {
      const a = grow(singles, T, 0.75); if (a) { a.style = 'sure'; out.push(a); }
      const b = grow(midList, T, 0.6); if (b && (!a || b.id !== a.id)) { b.style = 'courte'; out.push(b); }
    });
    return out;
  }

  /* Combinés : cote Winamax d'AU MOINS 3 (la vraie cote du matin quand elle est connue, sinon la cote estimée d'après la marge de
     Winamax). Les paris les plus sûrs du jour valent 1,10 à 1,20 chacun : pour atteindre 3 il faudrait 8 paris. On choisit donc, un
     par match, des paris à cote 1,25-2,60 et, parmi tous les combinés de 2 ou 3 paris qui atteignent 3, ceux qui ont le plus de chances. */
  const COMBO_MIN = 3;
  const legOdd = b => App.cotes.odd(b) || Math.max(1.01, (App.cotes.factor('safe', b.settle && b.settle.k) || SAFE_F) / b.p);
  function buildCombos(top, all, now = Date.now()) {
    const best = new Map();
    (all || top).forEach(b => {
      const o = legOdd(b);
      if (!b.ref || b.conf < 0.5 || o < 1.25 || o > 2.6 || (b.notes || []).includes('Match piège') || b.ts < now + 5 * 60000) return;
      const cur = best.get(b.ref.id);
      if (!cur || b.score > cur.score) best.set(b.ref.id, b);
    });
    // deux familles de jambes : cotes basses (1,25-1,60) et cotes moyennes (1,60-2,60), pour pouvoir atteindre 3 avec 2 ou 3 paris
    const sorted = [...best.values()].sort((x, y) => y.score - x.score);
    const lo = sorted.filter(b => legOdd(b) < 1.6), hi = sorted.filter(b => legOdd(b) >= 1.6);
    const pool = [...lo.slice(0, 22), ...hi.slice(0, 22)];
    const leagueKey = b => b.sport === 'soccer' ? b.ref.lg : b.sport + b.ref.id;
    const ok = legs => {
      const ids = new Set(legs.map(l => l.ref.id));
      if (ids.size !== legs.length) return false; // jamais deux paris sur le même match
      // pas deux paris sur un même championnat de foot (évite d'empiler les favoris d'une même journée)
      const lgs = legs.filter(l => l.sport === 'soccer').map(leagueKey);
      return new Set(lgs).size === lgs.length;
    };
    const mk = legs => ({ legs, p: legs.reduce((a, b) => a * b.p, 1), conf: Math.min(...legs.map(l => l.conf)), wo: legs.reduce((a, b) => a * legOdd(b), 1),
      id: legs.map(l => l.id).sort().join('§') });
    const big = c => c.wo >= COMBO_MIN && c.wo <= COMBO_MIN * 2.2; // au moins 3, sans partir dans les cotes folles
    const doubles = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
      const legs = [pool[i], pool[j]]; if (ok(legs)) { const c = mk(legs); if (big(c)) doubles.push(c); }
    }
    doubles.sort((a, b) => (b.p - 0.05 * (1 - b.conf)) - (a.p - 0.05 * (1 - a.conf)));
    // On évite de réutiliser trop souvent les mêmes paris
    const use = {}, pick = (list, n, maxUse) => {
      const out = [];
      for (const c of list) {
        if (out.length >= n) break;
        if (c.legs.some(l => (use[l.id] || 0) >= maxUse)) continue;
        c.legs.forEach(l => { use[l.id] = (use[l.id] || 0) + 1; });
        out.push(c);
      }
      return out;
    };
    const d2 = pick(doubles, 10, 2);
    const p25 = [...lo.slice(0, 14), ...hi.slice(0, 11)], triples = [];
    for (let i = 0; i < p25.length; i++) for (let j = i + 1; j < p25.length; j++) for (let k = j + 1; k < p25.length; k++) {
      const legs = [p25[i], p25[j], p25[k]]; if (ok(legs)) { const c = mk(legs); if (big(c)) triples.push(c); }
    }
    triples.sort((a, b) => b.p - a.p);
    const d3 = pick(triples, 6, 3);
    return { doubles: d2, triples: d3, hard: hardCombos(all || top), min: COMBO_MIN };
  }

  /* ---------- Portefeuille de l'app : elle choisit ses propres paris chaque jour ---------- */
  // 1) « valeur » : foot, le calcul croit nettement plus au pari que les bookmakers (cote Winamax estimée = cote juste du marché × 0,89)
  // 2) « fiable » : les paris les plus sûrs à partir de 1,30 (cote estimée = cote mini × 0,91 : sur ces paris
  //    Winamax paie environ 1,18 quand la cote mini est 1,30, constaté le 7/11)
  // Jamais : analyse « marché » seule, match piège, confiance faible, match déjà commencé.
  const APP = { value: 3, reliable: 3, minOdd: 1.30, maxOdd: 2.30, minEv: 1.05 };
  const SAFE_F = 0.91;
  // Cote Winamax ≈ cote juste du marché × 0,875 (relevés du 7/11 : Osasuna ou nul 1,85 → 1,64 ;
  // portefeuille 2,37 → 2,32 · 3,09 → 3,05 · 2,81 → 2,75 avec 0,89) : estimation volontairement prudente
  const VALUE_F = 0.875;
  function marketP(b) {
    const m = b.a && b.a.market, s = b.settle;
    if (!m || b.sport !== 'soccer' || m.p1 === undefined) return null;
    if (s.k === '1x2') return s.sel === '1' ? m.p1 : s.sel === '2' ? m.p2 : m.pX;
    if (s.k === 'dc') return s.sel === '1X' ? m.p1 + m.pX : s.sel === 'X2' ? m.pX + m.p2 : m.p1 + m.p2;
    if (s.k === 'tot' && s.line === 2.5 && m.pO !== undefined) return s.side === 'o' ? m.pO : 1 - m.pO;
    return null;
  }
  // Pari « qui rapporte » : la cote Winamax estimée (marché sans marge × 0,89) paie plus que le risque
  // calculé par l'app. ev = gain moyen pour 1 € misé (1,08 = +8 %).
  // Cerveau É6 (js/valeur.js) : plus aucun pari n'est écarté ici ; les risques deviennent des badges.
  // ev = gain moyen pour 1 € avec l'avantage CORRIGÉ (× 0,6) ; v = évaluation complète (cote juste, cote mini, badges)
  function valueOf(b) {
    const v = App.valeur.evaluate(b);
    if (!v || !v.odd) return null;
    return { pm: marketP(b), odd: v.odd, ev: 1 + v.edge, raw: 1 + v.raw, real: v.status === 'ok', v };
  }
  // Le portefeuille ne joue QUE les paris à avantage positif avec la VRAIE cote Winamax (relevé du matin) :
  // probabilité × cote réelle ≥ 1,05. Sans cote réelle connue, ou sans avantage, il ne joue pas (des jours sans pari sont normaux).
  // Tennis : l'app y est un peu optimiste (84 % annoncés, 79 % constatés sur 102 paris) → probabilité réduite de 5 %.
  const pAdj = b => b.sport === 'tennis' ? b.p * 0.95 : b.p;
  function appPicks(all, now = Date.now()) {
    const ok = b => b.ts > now + 5 * 60000 && b.conf >= 0.6 && !(b.notes || []).includes('Match piège') && b.a && b.a.analysisType !== 'marche';
    const used = new Set(), out = [];
    // 1) « bonne cote » (foot) : cote réelle seulement
    // portefeuille simulé de l'app (pas la section Value bets) : il garde ses propres garde-fous
    all.filter(ok).filter(b => b.conf >= 0.6 && b.p >= 0.4).map(b => ({ b, v: valueOf(b) }))
      .filter(x => x.v && x.v.real && x.v.raw <= 1.25 && pAdj(x.b) * x.v.odd >= APP.minEv && x.v.odd >= 1.4 && x.v.odd <= 3.5)
      .sort((x, y) => pAdj(y.b) * y.v.odd - pAdj(x.b) * x.v.odd)
      .forEach(x => { if (out.length < APP.value && !used.has(x.b.ref.id)) { used.add(x.b.ref.id); out.push({ id: x.b.id, odd: +x.v.odd.toFixed(2), wx: x.v.odd, kind: 'valeur', pm: x.v.pm, ev: +(pAdj(x.b) * x.v.odd).toFixed(3), b: x.b }); } });
    const nV = out.length;
    // 2) « sûr » : probabilité d'au moins 70 % ET cote réelle qui paie plus que le risque
    all.filter(b => ok(b) && pAdj(b) >= 0.7).map(b => ({ b, wx: App.cotes.odd(b) }))
      .filter(x => x.wx && x.wx >= 1.03 && x.wx <= APP.maxOdd && pAdj(x.b) * x.wx >= APP.minEv)
      .sort((x, y) => pAdj(y.b) * y.wx - pAdj(x.b) * x.wx)
      .forEach(x => { if (out.length < nV + APP.reliable && !used.has(x.b.ref.id)) { used.add(x.b.ref.id); out.push({ id: x.b.id, odd: +x.wx.toFixed(2), wx: x.wx, kind: 'fiable', ev: +(pAdj(x.b) * x.wx).toFixed(3), b: x.b }); } });
    return out;
  }

  /* ---------- Historique ---------- */
  // photo de l'analyse du match, gardée avec le pari pour pouvoir réafficher l'analyse approfondie dans l'historique
  const snap = a => !a ? undefined : ({ sport: a.sport, surface: a.surface, bestOf: a.bestOf, conf: a.conf, analysisType: a.analysisType, lh: a.lh, la: a.la,
    p1: a.p1, pX: a.pX, p2: a.p2, fav: a.fav, market: a.market, tags: a.tags, factors: (a.factors || []).slice(0, 14), dossier: a.dossier || undefined, meteo: a.meteo || undefined,
    forms: a.forms ? { h: (a.forms.h || []).slice(0, 6).map(x => ({ r: x.r })), a: (a.forms.a || []).slice(0, 6).map(x => ({ r: x.r })) } : undefined,
    standings: a.standings ? { h: a.standings.h && { rank: a.standings.h.rank }, a: a.standings.a && { rank: a.standings.a.rank } } : undefined,
    compo: a.compo && a.compo.why ? { why: a.compo.why.slice(0, 3) } : undefined,
    scorers: (a.scorers || []).slice(0, 8).map(x => ({ name: x.name, g: x.g, share: x.share })),
    match: { h: a.match.h && { short: a.match.h.short, name: a.match.h.name }, a: a.match.a && { short: a.match.a.short, name: a.match.a.name }, players: a.match.players && a.match.players.map(p => ({ name: p.name })) } });
  const brainSnap = b => {
    try {
      const v = App.valeur.evaluate(b); if (!v) return undefined;
      const r = x => x == null ? undefined : Math.round(x * 1000) / 1000;
      return { fair: r(v.fair), min: r(v.minOdd), odd: r(v.odd), raw: r(v.raw), edge: r(v.edge), rel: v.rel, st: v.status, bd: v.badges.map(x => x.t) };
    } catch (e) { return undefined; }
  };
  const slim = b => ({ id: b.id, label: b.label, group: b.group, p: b.p, conf: b.conf, settle: b.settle, ref: b.ref,
    matchName: b.matchName, comp: b.comp, sport: b.sport, ts: b.ts, rank: b.rank, notes: b.notes,
    wx: b.wx != null ? b.wx : (App.cotes.odd(b) || null), // vraie cote Winamax du relevé du matin (null si inconnue)
    vb: b.vb || brainSnap(b), // cerveau É6 au moment de l'analyse (journal : edge annoncé contre CLV obtenue)
    an: b.an || snap(b.a), why: b.why || (b.a ? App.why(b) : ''), factors: b.factors || (b.a ? (b.a.factors || []).slice(0, 10) : []) });

  // 3e compte « l'app sans regarder la cote » : chaque jour ses BLIND_N paris les plus fiables (un par match),
  // choisis sur sa seule analyse ; la cote Winamax ne sert qu'après coup, pour compter le gain
  const BLIND_N = 0; // compte retiré le 30/11 (remplacé par la martingale, calculée dans ui.js)
  function blindPicks(top, now, already) {
    const ok = b => b.ts > now + 5 * 60000 && b.conf >= 0.6 && !(b.notes || []).includes('Match piège') && b.a && b.a.analysisType !== 'marche';
    const seen = new Set();
    return [...top].sort((x, y) => (x.rank || 999) - (y.rank || 999)).filter(ok)
      .filter(b => !seen.has(b.ref.id) && seen.add(b.ref.id)).slice(0, Math.max(0, BLIND_N - already));
  }

  // Martingale (ui.js martWallet) : ses candidats viennent de TOUS les paris analysés, comme les paris principaux de la
  // Sélection (cote entre le mini et le maxi des Réglages, Winamax relevée sinon cote juste), confiance haute, un par match ; gardés dans l'historique
  // avant le coup d'envoi (drapeau mart) pour que le choix soit fait sans connaître le résultat.
  const MART_FIRST_MIN = 1.05; // cote plancher du premier pari de la martingale
  function martPicks(all, now, M) {
    M = M || { min: 1.40, max: 99 };
    // cote réellement payée : Winamax relevée, sinon estimation prudente (même calcul que le portefeuille, ui.estOdd)
    const odd = b => b.wx || (App.cotes.factor('safe', b.settle && b.settle.k) || SAFE_F) / b.p;
    const best = new Map();
    // le PREMIER pari de la journée est le plus tôt, même sous la cote mini (plancher 1,05) : plus il est tôt, plus il reste de paris
    // pour la suite de la martingale. Les paris sous la cote mini ne sont gardés que s'ils passent avant le premier pari ordinaire.
    const base = b => b && b.a && b.p > 0 && b.ts > now + 5 * 60000 && (b.conf || 0) >= 0.7 && odd(b) <= M.max + 1e-9
      && b.a.analysisType !== 'marche' && !(b.notes || []).includes('Match piège') && App.winamax.betOk(b);
    const pool = (all || []).filter(b => base(b) && odd(b) >= MART_FIRST_MIN - 1e-9);
    const reg = pool.filter(b => odd(b) >= M.min - 1e-9), low = pool.filter(b => odd(b) < M.min - 1e-9);
    const firstReg = reg.reduce((m, b) => Math.min(m, b.ts), Infinity);
    const early = low.filter(b => b.ts < firstReg).sort((a, b) => a.ts - b.ts || b.p - a.p).slice(0, 6);
    reg.concat(early).forEach(b => { const k = b.ref && b.ref.id; const o = best.get(k); if (!o || b.p > o.p) best.set(k, b); });
    return [...best.values()];
  }

  async function saveHistory(dayKey, top, combos, at, app, all) {
    const H = combos.hard || [];
    app = app || [];
    const now = Date.now();
    const existing = (await App.db.all('history')).filter(([k]) => k.startsWith(dayKey + '|'));
    const startedBlind = existing.filter(([, v]) => v.blind && v.type === 'B' && v.bet.ts <= now).length;
    const blindIds = new Set(blindPicks(top, now, startedBlind).map(b => b.id));
    const keep = new Set();
    top.forEach(b => keep.add(`${dayKey}|B|${b.id}`));
    const mart = martPicks(all, now, (await settings()).mart);
    mart.forEach(b => keep.add(`${dayKey}|B|${b.id}`));
    app.forEach(x => keep.add(`${dayKey}|B|${x.id}`));
    [...combos.doubles, ...combos.triples, ...H].forEach(c => keep.add(`${dayKey}|C|${c.id}`));
    // On retire les anciens pronostics de matchs pas encore commencés qui ne sont plus dans la sélection
    for (const [k, v] of existing) {
      const started = v.type === 'B' ? v.bet.ts <= now : v.legs.some(l => l.ts <= now);
      if (!keep.has(k) && !started && v.result === null && !v.played) await App.db.del('history', k);
    }
    const exMap = new Map(existing);
    for (const b of top) {
      const k = `${dayKey}|B|${b.id}`;
      const prev = exMap.get(k);
      if (prev && b.ts <= now) continue; // match commencé : on garde le pronostic d'origine
      await App.db.put('history', k, { type: 'B', day: dayKey, bet: slim(b), result: prev ? prev.result : null, savedAt: now, at: at || now, played: !!(prev && prev.played),
        blind: blindIds.has(b.id) ? { at: at || now } : undefined });
    }
    // candidats de la martingale (pas encore commencés) ; un pari déjà gardé ne change plus après le coup d'envoi
    const topIds0 = new Set(top.map(b => b.id));
    for (const b of mart) {
      const k = `${dayKey}|B|${b.id}`;
      const prev = await App.db.get('history', k);
      const v = prev || { type: 'B', day: dayKey, bet: slim(b), result: null, savedAt: now, at: at || now, extra: !topIds0.has(b.id) };
      v.mart = { at: (prev && prev.mart && prev.mart.at) || at || now };
      await App.db.put('history', k, v);
    }
    // paris de l'app (le choix d'un match commencé n'est jamais modifié)
    const topIds = new Set(top.map(b => b.id));
    for (const x of app) {
      const k = `${dayKey}|B|${x.id}`;
      const prev = await App.db.get('history', k);
      if (prev && prev.app && x.b.ts <= now) continue;
      const v = prev || { type: 'B', day: dayKey, bet: slim(x.b), result: null, savedAt: now, at: at || now, extra: !topIds.has(x.id) };
      v.app = { odd: x.odd, kind: x.kind, pm: x.pm, wx: x.wx || (prev && prev.app && prev.app.wx) || null, at: at || now };
      await App.db.put('history', k, v);
    }
    // anciens choix de l'app (match pas encore commencé) qui ne passent plus le filtre : retirés du portefeuille
    const appIds = new Set(app.map(x => `${dayKey}|B|${x.id}`));
    for (const [k, v] of existing) {
      if (!v.app || appIds.has(k) || v.type !== 'B' || v.bet.ts <= now || v.result !== null) continue;
      delete v.app;
      v.blind = blindIds.has(v.bet.id) ? { at: at || now } : undefined;
      if (v.extra && !v.played && !v.mart) await App.db.del('history', k); else await App.db.put('history', k, v);
    }
    for (const c of [...combos.doubles, ...combos.triples, ...H]) {
      const k = `${dayKey}|C|${c.id}`;
      const prev = exMap.get(k);
      if (prev && c.legs.some(l => l.ts <= now)) continue;
      await App.db.put('history', k, { type: 'C', day: dayKey, p: c.p, legs: c.legs.map(slim), kind: c.kind || '', target: c.target, result: prev ? prev.result : null, savedAt: now, at: at || now, played: !!(prev && prev.played) });
    }
  }

  // Complète la vraie cote Winamax des pronostics du jour enregistrés avant le relevé de 5 h 30
  async function fillOdds(dayKey) {
    let n = 0;
    for (const [k, v] of await App.db.all('history')) {
      if (!k.startsWith(dayKey + '|') || v.type !== 'B' || v.bet.wx) continue;
      const o = App.cotes.odd(v.bet);
      if (o) { v.bet.wx = o; await App.db.put('history', k, v); n++; }
    }
    return n;
  }

  // ESPN marque parfois « terminé » un match seulement suspendu (pluie, interruption) ou reporté
  const paused = x => /SUSPEND|POSTPON|DELAY|INTERRUPT/i.test(`${x.stName || ''} ${x.detail || ''}`);
  async function findMatch(ref, ttl = 20 * 60000) {
    const dates = [d.ymd(new Date(ref.ts)), d.ymd(new Date(ref.ts - d.DAY)), d.ymd(new Date(ref.ts + d.DAY))];
    for (const y of dates) {
      let list;
      if (ref.sp === 'soccer') list = await D.soccerDay(ref.lg, y, ttl);
      else if (ref.sp === 'tennis') list = await D.tennisDay(ref.lg, y, ttl);
      else list = await D.basketDay(ref.lg, y, ttl);
      const x = list.find(z => z.id === ref.id);
      if (x) return x;
    }
    return null;
  }

  /* Chance d'être DÉCISIF (but OU passe décisive, règlement Winamax : temps réglementaire) à partir de la chance de marquer.
     Courbe mesurée sur 753 pronos buteurs réels (10 au 24/11/2026, résumés ESPN) : un joueur décisif en moyenne 1,3 fois plus souvent
     qu'il ne marque (21,9 % contre 16,7 %), et les plus fortes chances de marquer étaient surestimées (prévu 47 % pour 30 % réels).
     À réajuster quand l'échantillon grossit. */
  const DEC_PTS = [[0.075, 0.135], [0.13, 0.14], [0.18, 0.17], [0.225, 0.26], [0.27, 0.33], [0.34, 0.38], [0.475, 0.41], [0.8, 0.6]];
  function pDecisif(p) {
    if (p <= DEC_PTS[0][0]) return DEC_PTS[0][1] * p / DEC_PTS[0][0];
    for (let i = 1; i < DEC_PTS.length; i++) if (p <= DEC_PTS[i][0]) { const [x0, y0] = DEC_PTS[i - 1], [x1, y1] = DEC_PTS[i]; return y0 + (y1 - y0) * (p - x0) / (x1 - x0); }
    return Math.min(0.85, DEC_PTS[DEC_PTS.length - 1][1]);
  }
  // Ce que le joueur a fait dans le match (résumé ESPN, mis en cache 90 s) : minutes de ses buts et de ses passes décisives, a-t-il joué
  const sumCache = new Map();
  async function decisifInfo(b) {
    const r = b.ref; if (!r || !r.id || !b.settle || !b.settle.pn) return null;
    const key = `${r.lg}|${r.id}`; let hit = sumCache.get(key);
    if (!hit || Date.now() - hit.t > 90e3) {
      const j = await App.data.getJSON(`https://site.api.espn.com/apis/site/v2/sports/soccer/${r.lg}/summary?event=${r.id}`).catch(() => null);
      hit = { t: Date.now(), j }; sumCache.set(key, hit);
    }
    const j = hit.j; if (!j || !Array.isArray(j.keyEvents)) return null;
    const nz = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = nz(b.settle.pn).split(/[^a-z]+/).filter(w => w.length >= 3);
    const isMe = p => { const n = nz(p && p.athlete && p.athlete.displayName); return want.length && want.every(w => n.includes(w)); };
    const goals = j.keyEvents.filter(e => e.scoringPlay && !/own goal/i.test((e.type && e.type.text) || '') && ((e.period && e.period.number) || 1) <= 2);
    const min = e => String((e.clock && e.clock.displayValue) || '').replace(/[^\d+]/g, '');
    const roster = (j.rosters || []).flatMap(x => x.roster || []).find(isMe);
    return { scored: goals.filter(e => isMe((e.participants || [])[0])).map(min), assisted: goals.filter(e => isMe((e.participants || [])[1])).map(min),
      played: roster ? !!(roster.starter || roster.subbedIn) : null };
  }

  // « joueur décisif » (but ou passe décisive) : ESPN donne le buteur et le passeur de chaque but (résumé du match)
  async function settleDecisif(b) {
    const x = await findMatch(b.ref);
    if (!x) return Date.now() - b.ts > 3 * d.DAY ? 'void' : null;
    if (x.st !== 'post' || paused(x)) return null;
    const j = await App.data.getJSON(`https://site.api.espn.com/apis/site/v2/sports/soccer/${b.ref.lg}/summary?event=${b.ref.id}`);
    if (!j || !Array.isArray(j.keyEvents)) return null;
    const nz = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const want = nz(b.settle.pn).split(/[^a-z]+/).filter(w => w.length >= 3);
    // pas de nom exploitable : impossible à régler, remboursé (plutôt qu'en attente pour toujours)
    if (!want.length) return 'void';
    const isMe = p => { const n = nz(p && p.athlete && p.athlete.displayName); return want.every(w => n.includes(w)); };
    // Règlement Winamax : « le joueur sera décisif : il marquera au moins un but ou fera au moins une passe décisive (hors
    // prolongations et TAB). Le pari est annulé si le joueur ne joue pas. » -> remboursé si le joueur n'est ni titulaire ni entré.
    const roster = (j.rosters || []).flatMap(r => r.roster || []);
    if (roster.length) {
      // le match est fini et le joueur n'est dans aucun effectif : il n'a pas joué -> pari annulé (règle Winamax)
      const last = want[want.length - 1];
      const me = roster.find(isMe) || roster.find(p => nz(p && p.athlete && p.athlete.displayName).split(/[^a-z]+/).includes(last));
      if (!me) return 'void';
      const apps = ((me.stats || []).find(s => s.name === 'appearances') || {}).value;
      if (!(me.starter || me.subbedIn || apps > 0)) return 'void';
    }
    // temps réglementaire seulement (période 1 et 2, arrêts de jeu compris) ; but contre son camp exclu ; passeur = 2e participant
    return j.keyEvents.some(e => e.scoringPlay && !/own goal/i.test((e.type && e.type.text) || '') && ((e.period && e.period.number) || 1) <= 2
      && (e.participants || []).slice(0, b.settle.k === 'buteurn' ? 1 : 2).some(isMe)); // « buteur » par nom : seul le buteur compte
  }
  async function settleBet(b, cache) {
    if (b.settle && (b.settle.k === 'decisif' || b.settle.k === 'buteurn')) return settleDecisif(b);
    if (b.settle && b.settle.k === 'fsx') return App.universel ? App.universel.settle(b) : null; // match hors analyse : score et stats Flashscore
    if (b.settle && b.settle.k === 'nhlp') return App.nhl ? App.nhl.settle(b) : null; // joueur NHL : feuille de match officielle
    if (b.ref.src === 'api') { const r = await App.marche.settle(b); return r === undefined ? null : r; }
    if (cache.has(b.ref.id)) return cache.get(b.ref.id)(b);
    const x = await findMatch(b.ref);
    const fn = bb => {
      if (!x) return Date.now() - bb.ts > 3 * d.DAY ? 'void' : null;
      if (paused(x)) return null; // match suspendu ou reporté : pas encore de résultat
      const mod = bb.sport === 'soccer' ? App.soccer : bb.sport === 'tennis' ? App.tennis : App.basket;
      const r = mod.settle(bb.settle, x);
      return r === undefined ? null : r;
    };
    cache.set(b.ref.id, fn);
    return fn(b);
  }

  async function settleAll(onStep) {
    const now = Date.now();
    App.marche.resetScores(); // repart des derniers scores publiés (jamais ceux gardés en mémoire depuis l'ouverture de la page)
    const entries = (await App.db.all('history')).filter(([, v]) => v.result === null);
    const cache = new Map();
    let n = 0;
    // délai avant de chercher le résultat : ESPN, NHL et buteurs ne règlent qu'un match marqué terminé, donc on regarde dès 1 h 40
    // (fin d'un match de foot ~1 h 55) ; source API : 2 h 30 (une entrée sans score y vaut « remboursé »)
    const wait = b => (b && b.ref && b.ref.src === 'api' ? 2.5 * 3600000 : 100 * 60000);
    for (const [k, v] of entries) {
      if (v.manual || (v.type === 'B' && (!v.bet.ref || !v.bet.settle))) continue; // mon prono non reconnu : résultat mis à la main
      if (v.type === 'B' && v.legs) { // mon combiné : perdu dès qu'une ligne l'est ; gagné seulement si TOUTES les lignes sont suivies et passées
        let ch = false;
        for (const l of v.legs) {
          if (l.result || !l.settle || l.ts > now - wait(l)) continue;
          try { const r = await settleBet(l, cache); if (r !== null) { l.result = r === 'void' ? 'void' : r ? 'won' : 'lost'; ch = true; } } catch (e) { console.warn('Vérification impossible', k, e); }
        }
        if (v.legs.some(l => l.result === 'lost')) v.result = 'lost';
        else if (v.complet && v.legs.every(l => l.result)) {
          // une ligne annulée compte pour une cote de 1 (règle Winamax)
          v.result = v.legs.every(l => l.result === 'void') ? 'void' : 'won';
          v.bet.wx = Math.round(v.legs.reduce((o, l) => l.result === 'void' && l.odd ? o / l.odd : o, v.odd0) * 100) / 100;
        }
        if (ch || v.result) { await App.db.put('history', k, v); if (v.result) n++; }
      } else if (v.type === 'B') {
        if (v.bet.ts > now - wait(v.bet)) continue;
        let r = null;
        try { r = await settleBet(v.bet, cache); } catch (e) { console.warn('Vérification impossible', k, e); continue; } // une erreur ne bloque pas les autres paris
        if (r !== null) { v.result = r === 'void' ? 'void' : (r ? 'won' : 'lost'); await App.db.put('history', k, v); n++; }
      } else {
        if (v.legs.some(l => l.ts > now - wait(l))) continue;
        const rs = [];
        try { for (const l of v.legs) rs.push(await settleBet(l, cache)); } catch (e) { console.warn('Vérification impossible', k, e); continue; }
        if (rs.some(r => r === false)) v.result = 'lost';
        else if (rs.every(r => r === 'void')) v.result = 'void';
        else if (rs.every(r => r === true || r === 'void')) v.result = 'won';
        else continue;
        v.legResults = rs.map(r => r === 'void' ? 'void' : r ? 'won' : 'lost');
        await App.db.put('history', k, v); n++;
      }
      if (onStep && n % 10 === 0) onStep(`Vérification des résultats : ${n}`);
    }
    return n;
  }

  /* ---------- Sauvegarde de l'analyse sur le serveur local (analyse auto + surveillance des compositions) ---------- */
  const betOut = (b, ai) => { const { a, ...rest } = b; return { ...rest, ai }; };
  function serialize(r) {
    const idx = new Map(r.analyses.map((a, i) => [a, i]));
    const analyses = r.analyses.map(a => { const { bets, real, ...rest } = a; return rest; });
    const top = r.top.map(b => betOut(b, idx.get(b.a)));
    const others = [];
    // on garde 30 paris par match : de quoi refaire un classement par fourchette de cotes
    // + tous les paris comparables aux bookmakers (1N2, double chance, ±2,5 buts) pour le filtre « paris qui rapportent »
    r.analyses.forEach(a => r.all.filter(b => b.a === a).filter((b, i) => i < 30 || marketP(b) !== null || b.group === 'Buteur').forEach(b => others.push(betOut(b, idx.get(a)))));
    const cmb = list => list.map(c => ({ p: c.p, conf: c.conf, id: c.id, wo: c.wo, legs: c.legs.map(l => betOut(l, idx.get(l.a))) }));
    const app = (r.app || []).map(({ b, ...x }) => ({ ...x, bet: betOut(b, idx.get(b.a)) }));
    return { modelVersion: 2, W: r.W, ranAt: r.ranAt, auto: !!r.auto, analyses, top, others, app, combos: { doubles: cmb(r.combos.doubles), triples: cmb(r.combos.triples),
      hard: (r.combos.hard || []).map(c => ({ ...c, legs: c.legs.map(l => betOut(l, idx.get(l.a))) })) },
      surprises: r.surprises, warnings: r.warnings, extras: r.extras, horsWinamax: r.horsWinamax || [] };
  }
  function deserialize(j, historical = false) {
    const analyses0 = j.analyses.map(a => ({ ...a, bets: [] }));
    // analyses enregistrées avant le filtre « jamais sur Winamax » (Russie, jeunes…) : on les retire
    const bad = new Set(analyses0.filter(a => App.marche.exclu(a)));
    const analyses = analyses0.filter(a => !bad.has(a));
    // Conserver les pronostics passés tels qu'ils ont été publiés. Pour la journée
    // en cours, reconstruire les trois issues même si une sélection manque au Top.
    const markets = new Map();
    if (!historical) for (const a of analyses) {
      if (a.sport !== 'soccer' || !(a.lh > 0 && a.la > 0)) continue;
      const outcomes = App.soccer.outcomes(a.lh, a.la, a.fh);
      const ft = outcomes['1x2'];
      Object.assign(a, { p1: ft['1'], pX: ft.X, p2: ft['2'] });
      markets.set(a, outcomes);
    }
    function cal(b) {
      if (historical) return b;
      const before = b.p;
      const joint = markets.get(b.a)?.[b.settle?.k]?.[b.settle?.sel];
      if (Number.isFinite(joint)) {
        b.p = joint;
        delete b.pRaw;
      } else {
        if (j.modelVersion !== 2 && Number.isFinite(b.pRaw)) {
          b.p = b.pRaw;
          delete b.pRaw;
        }
        App.calib?.apply?.(b);
      }
      if (Number.isFinite(b.score)) b.score += b.p - before;
      return b;
    }
    const topAll = j.top.map(b => cal({ ...b, a: analyses0[b.ai] }));
    const floor = App.config.settings.minOdd; // sélections enregistrées avec l'ancien seuil : on retire les cotes trop basses
    const seenM = new Set(); // sélections enregistrées avec 2 paris par match : on garde le meilleur
    const top = topAll.filter(b => !bad.has(b.a) && App.winamax.betOk(b) && 1 / b.p >= floor - 1e-9)
      .filter(b => { const k = b.ref && b.ref.id; if (seenM.has(k)) return false; seenM.add(k); return true; });
    let all = j.others.map(b => cal({ ...b, a: analyses0[b.ai] })).filter(b => !bad.has(b.a) && App.winamax.betOk(b));
    // sélection faite avec un seuil plus bas : on la complète avec les meilleurs paris restants (un par match)
    if (top.length < topAll.length) {
      const used = new Set(top.map(b => b.a)), extra = [];
      all.filter(b => 1 / b.p >= floor - 1e-9 && b.conf >= 0.6 && !used.has(b.a))
        .sort((x, y) => (y.score || y.p) - (x.score || x.p))
        .forEach(b => { if (top.length + extra.length < topAll.length && !used.has(b.a)) { used.add(b.a); extra.push(b); } });
      top.push(...extra);
      top.sort((x, y) => (y.score || y.p) - (x.score || x.p));
      const ex = new Set(extra); all = all.filter(b => !ex.has(b));
    }
    if (!historical) top.sort((x, y) => (y.score ?? y.p) - (x.score ?? x.p));
    top.forEach((b, i) => { b.rank = i + 1; });
    const okC = c => c.legs.every(l => l && !bad.has(l.a) && App.winamax.betOk(l));
    const app = j.app ? j.app.map(({ bet, ...x }) => ({ ...x, b: cal({ ...bet, a: analyses0[bet.ai] }) })).filter(x => !bad.has(x.b.a)) : null;
    // anciennes archives : jambes = numéros de la sélection ; nouvelles : paris complets
    const cmb = list => list.map(c => {
      const legs = c.legs.map(l => typeof l === 'number' ? topAll[l] : cal({ ...l, a: analyses0[l.ai] }));
      return { ...c, legs, p: historical ? c.p : legs.reduce((v, l) => v * (l?.p ?? 1), 1) };
    }).filter(okC);
    const horsWinamax = [...new Set([...(j.horsWinamax || []), ...[...bad].map(a => a.comp)])];
    return { ...j, horsWinamax, app, analyses, top, all, combos: { doubles: cmb(j.combos.doubles), triples: cmb(j.combos.triples),
      hard: cmb(j.combos.hard || []) } };
  }
  async function saveRemote(r) {
    try {
      const res = await fetch('/api/save-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(serialize(r)) });
      return res.ok;
    } catch (e) { return false; }
  }
  // Dernière analyse : serveur local (PC) ou fichier publié (version en ligne, GitHub Pages)
  async function loadRemote() {
    await Promise.all([App.winamax.ready, App.cotes.ready, App.calib ? App.calib.ready : null, App.suivi ? App.suivi.ready : null]);
    const found = [];
    for (const url of ['/api/last-analysis', 'en-ligne/dernier.json']) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok && (res.headers.get('content-type') || '').includes('json')) found.push(await res.json());
      } catch (e) { /* on essaie la source suivante */ }
    }
    if (!found.length) return null;
    // la plus récente journée, puis la plus complète (la version en ligne a les données marché)
    found.sort((a, b) => (b.W.key - a.W.key) || (b.analyses.length - a.analyses.length));
    return deserialize(found[0], found[0].W.key < d.window(0).key);
  }

  // Analyse archivée d'une journée passée (en-ligne/AAAAMMJJ.json), pour rattraper un jour où l'app n'a pas été ouverte
  async function loadDay(key) {
    await Promise.all([App.winamax.ready, App.cotes.ready, App.calib ? App.calib.ready : null, App.suivi ? App.suivi.ready : null]);
    try {
      // une journée passée ne change plus : le navigateur peut garder sa copie (2 à 4 Mo chacune)
      const passe = key < d.window(0).key;
      const res = await fetch(`en-ligne/${key}.json`, { cache: passe ? 'force-cache' : 'no-store' });
      if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
      return deserialize(await res.json(), passe);
    } catch (e) { return null; }
  }
  // Rattrapage : l'historique et le portefeuille ne s'enregistrent que si l'app est ouverte le jour même.
  // Même si le jour existe déjà dans l'historique, le portefeuille peut manquer : on relit alors
  // l'archive et on réinjecte ses propres choix sans écraser un résultat déjà réglé.
  async function catchUp(keys) {
    const have = new Map();
    for (const [k, v] of await App.db.all('history')) {
      const day = k.split('|')[0];
      if (!have.has(day)) have.set(day, []);
      have.get(day).push(v);
    }
    let n = 0;
    for (const key of keys) {
      const existing = have.get(key) || [];
      // jour déjà rattrapé (ou déjà complet, portefeuille de l'app compris) : on ne retélécharge pas son archive à chaque ouverture
      const fait = `rattrape|${key}`;
      if (await App.db.get('kv', fait)) continue;
      if (existing.some(v => v.app)) { await App.db.put('kv', fait, 1); continue; }
      const r = await loadDay(key);
      if (r) await App.db.put('kv', fait, 1);
      if (!r || !r.top || !r.top.length) continue;
      // Les vieilles archives sans portefeuille restent transparentes : on n'invente aucun pari.
      const app = r.app || [];
      const appIds = new Set(existing.filter(v => v.app).map(v => v.bet && v.bet.id));
      if (!existing.length || app.some(x => !appIds.has(x.id))) { await saveHistory(key, r.top, r.combos, r.ranAt, app, r.all); n++; }
    }
    return n;
  }

  // Score en direct d'un match de la sélection (rafraîchi toutes les minutes au plus)
  // « condition remplie » en direct (tennis : un set déjà gagné) : dernier état connu de chaque match suivi, lu par tous les onglets
  const metCache = new Map();
  const metNow = (b, x) => (b.sport === 'tennis' && App.tennis && App.tennis.progress && b.settle) ? App.tennis.progress(b.settle, x) : null;
  const metOf = b => { const h = b && b.ref && metCache.get(String(b.ref.id) + '|' + JSON.stringify(b.settle)); return !!(h && h.met && Date.now() - h.t < 15 * 60e3); };
  const liveMatches = new Map();
  async function live(b) {
    const ref = b.ref;
    if (!ref || ref.src === 'perso') return null;
    const key = JSON.stringify([ref.src,ref.sp,ref.lg,ref.id,ref.ts]);
    let hit = liveMatches.get(key);
    if (!hit || Date.now() - hit.at >= 50000) {
      for (const [k,v] of liveMatches) if (Date.now() - v.at > 600000) liveMatches.delete(k);
      const read = ref.src === 'api' ? App.marche.live(b) : ref.src === 'fs' ? App.universel.live(b) : ref.src === 'nhl' ? App.nhl.live(b) : findMatch(ref, 55000);
      hit = {at: Date.now(), promise: read.catch(() => null)};
      liveMatches.set(key, hit);
    }
    const x = await hit.promise;
    if (!x) return null;
    const s = b.settle || {}, k = s.kind || s.k;
    const n = k === 'tot' ? (x.h?.g != null && x.a?.g != null ? Number(x.h.g) + Number(x.a.g) : null) : (s.who === 'a' ? x.a?.g : x.h?.g);
    const metGoal = b.sport === 'soccer' && x.st === 'in' && !s.half && ['team','tot'].includes(k) && s.side === 'o' && n != null && n > s.line;
    // « les deux équipes marquent : oui » : dès que les deux ont marqué, c'est acquis (un but ne s'annule plus après coup)
    const hg = Number(x.h?.g), ag = Number(x.a?.g);
    const metBtts = b.sport === 'soccer' && x.st === 'in' && !s.half && k === 'btts' && (s.sel === true || s.yes === true) && hg > 0 && ag > 0;
    if (['api','fs','nhl'].includes(ref.src)) {
      let result = null;
      if (x.st === 'post' && b.settle) { const r = await settleBet(b,new Map()).catch(() => undefined); result = r === 'void' ? 'void' : r === true ? 'won' : r === false ? 'lost' : null; }
      return { x, result, met: metGoal || metBtts };
    }
    let result = null;
    const met = metGoal || metBtts || metNow(b, x);
    if (b.ref && b.settle) metCache.set(String(b.ref.id) + '|' + JSON.stringify(b.settle), { met: met === true, t: Date.now() });
    if (paused(x)) return { x: { ...x, st: 'in', detail: /POSTPON/i.test(`${x.stName} ${x.detail}`) ? 'reporté' : 'suspendu' }, result, met: met === true };
    if (x.st === 'post' && b.settle) {
      const mod = b.sport === 'soccer' ? App.soccer : b.sport === 'tennis' ? App.tennis : App.basket;
      const r = ['decisif','buteurn'].includes(k) ? await settleDecisif(b) : mod.settle(b.settle, x);
      result = r === 'void' ? 'void' : r === true ? 'won' : r === false ? 'lost' : null;
    }
    return { x, result, met: met === true && !result };
  }

  function liveScore(x) {
    if (!x || x.st === 'pre') return '';
    if (x.players) return (x.players[0]?.sets || []).map((v,i) => [v,x.players[1]?.sets?.[i]]).filter(pair => pair.every(v => v != null)).map(pair => pair.join('-')).join(' ');
    const h = x.h?.g ?? x.h?.pts, a = x.a?.g ?? x.a?.pts;
    return h == null || a == null ? '' : `${h}-${a}`;
  }
  // Case « je joue ce pari » : enregistré dans l'historique (créé s'il n'y était pas : pari hors top 100)
  async function togglePlayed(dayKey, item, isCombo) {
    const k = `${dayKey}|${isCombo ? 'C' : 'B'}|${item.id}`;
    let v = await App.db.get('history', k);
    if (!isCombo) { // « Ma martingale » : on demande sur quel portefeuille ; un second clic retire le pari d'où il est
      const km = `${dayKey}|B|mm:${item.id}`, m = await App.db.get('history', km);
      if (m) { await App.db.del('history', km); if (!(v && v.played)) return false; }
      else if (!(v && v.played)) {
        const dest = App.choisirPortefeuille ? await App.choisirPortefeuille() : 'mine';
        if (!dest) return false;
        if (dest === 'mm') {
          const b = slim(item);
          await App.db.put('history', km, { type: 'B', day: dayKey, bet: { ...b, id: `mm:${item.id}` }, result: null, savedAt: Date.now(), at: Date.now(), extra: true, played: true, playedAt: Date.now(), mm: true, src: 'joue' });
          return true;
        }
      }
    }
    if (!v) v = isCombo
      ? { type: 'C', day: dayKey, p: item.p, legs: item.legs.map(slim), kind: item.kind || '', target: item.target, result: null, savedAt: Date.now(), at: Date.now(), extra: true }
      : { type: 'B', day: dayKey, bet: slim(item), result: null, savedAt: Date.now(), at: Date.now(), extra: true };
    v.played = !v.played;
    v.playedAt = v.played ? Date.now() : undefined;
    if (!v.played && v.extra && !v.mart) await App.db.del('history', k); else await App.db.put('history', k, v);
    return v.played;
  }

  return { liveScore, pDecisif, decisifInfo, run, loadDay, catchUp, fillOdds, snap, buildCombos, serialize, deserialize, settleAll, settleBet, settings, saveHistory, saveRemote, loadRemote, live, togglePlayed, metOf, appPicks, SAFE_F, VALUE_F, valueOf };
})();
