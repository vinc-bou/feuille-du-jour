/* Football : modèle de buts, corners, cartons, buteurs + facteurs de contexte. */
window.App = window.App || {};

App.soccer = (() => {
  const { m, d, t } = App;
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const fmtLine = l => t.num(l, 1);
  const pl0 = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  // Tireurs de penalty officiels d'une équipe de Premier League (Fantasy Premier League : penalties_order 1, 2…)
  const FPLN = { 'man city': 'manchester city', 'man utd': 'manchester united', spurs: 'tottenham', "nott'm forest": 'nottingham forest', wolves: 'wolverhampton' };
  const nz = x => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  function fplTakers(F, teamName) {
    if (!F || !F.teams || !F.elements) return null;
    const n = nz(teamName).replace(/\b(fc|afc|hotspur|and|albion|wanderers)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const T = F.teams.find(x => { const f = nz(FPLN[x.name.toLowerCase()] || x.name); return f === n || n.startsWith(f + ' ') || f.startsWith(n + ' '); });
    if (!T) return null;
    return F.elements.filter(p => p.team === T.id && p.penalties_order).map(p => ({ n: `${p.first_name} ${p.second_name}`, w: p.web_name, o: p.penalties_order }));
  }

  /* ---------- Modèle d'un championnat ---------- */
  function buildLeague(lgCfg, matches, now) {
    const done = matches.filter(x => x.st === 'post' && now - x.ts < 800 * d.DAY);
    if (done.length < 20) return null;
    const w = x => Math.exp(-(now - x.ts) / (150 * d.DAY));
    const recent = done.filter(x => now - x.ts < 400 * d.DAY);

    // Moyennes du championnat
    let sw = 0, gh = 0, ga = 0, gs = 0, sots = 0, fh = 0, fhn = 0, corH = 0, corA = 0, corN = 0, kH = 0, kA = 0;
    recent.forEach(x => {
      const ww = w(x); sw += ww; gh += ww * x.h.g; ga += ww * x.a.g;
      if (x.hasStats && x.h.sot !== undefined) { gs += ww * (x.h.g + x.a.g); sots += ww * (x.h.sot + x.a.sot); }
      if (x.detailsOk && x.h.g + x.a.g > 0) { fh += x.h.g1 + x.a.g1; fhn += x.h.g + x.a.g; }
      if (x.hasStats) { corH += ww * x.h.cor; corA += ww * x.a.cor; kH += ww * x.h.cards; kA += ww * x.a.cards; corN += ww; }
    });
    const L = {
      cfg: lgCfg, avgH: gh / sw, avgA: ga / sw, conv: sots ? gs / sots : 0.3,
      fh: fhn > 30 ? fh / fhn : 0.45,
      corH: corN ? corH / corN : null, corA: corN ? corA / corN : null,
      kH: corN ? kH / corN : null, kA: corN ? kA / corN : null,
      statsShare: done.length ? done.filter(x => x.hasStats).length / done.length : 0,
      teams: {},
    };
    const mbar = (L.avgH + L.avgA) / 2;
    // « Buts effectifs » : on mélange les buts réels avec les xG (football-data) ou, à défaut, les tirs cadrés
    const eg = (side) => side.xg !== undefined ? (1 - App.soccer.XGW) * side.g + App.soccer.XGW * side.xg
      : (side.sot !== undefined && !isNaN(side.sot)) ? 0.7 * side.g + 0.3 * side.sot * L.conv : side.g;

    // Forces attaque / défense (méthode itérative, pondérée par la récence, ajustée à l'adversaire)
    const ids = new Set(); done.forEach(x => { ids.add(x.h.id); ids.add(x.a.id); });
    const att = {}, def = {}, info = {};
    ids.forEach(id => { att[id] = 1; def[id] = 1; });
    const K = 3;
    for (let it = 0; it < 12; it++) {
      const nA = {}, dA = {}, nD = {}, dD = {};
      ids.forEach(id => { nA[id] = K * mbar; dA[id] = K * mbar; nD[id] = K * mbar; dD[id] = K * mbar; });
      done.forEach(x => {
        const ww = w(x);
        nA[x.h.id] += ww * eg(x.h); dA[x.h.id] += ww * L.avgH * def[x.a.id];
        nA[x.a.id] += ww * eg(x.a); dA[x.a.id] += ww * L.avgA * def[x.h.id];
        nD[x.h.id] += ww * eg(x.a); dD[x.h.id] += ww * L.avgA * att[x.a.id];
        nD[x.a.id] += ww * eg(x.h); dD[x.a.id] += ww * L.avgH * att[x.h.id];
      });
      ids.forEach(id => { att[id] = nA[id] / dA[id]; def[id] = nD[id] / dD[id]; });
    }

    // Domicile / extérieur séparés (rapprochés de la note générale si peu de matchs).
    // K2 = 15 : banc d'essai du 08/11/2026 (4 165 matchs, 12 championnats) — les séries domicile/extérieur propres à une
    // équipe sont en grande partie du hasard ; 15 se trompe moins que 5 (ancien réglage) dans les deux moitiés de l'année.
    const K2 = 15;
    ids.forEach(id => {
      const T = { id, att: att[id], def: def[id], n: 0 };
      const acc = { hA: [0, 0], hD: [0, 0], aA: [0, 0], aD: [0, 0], cf: [0, 0], ca: [0, 0], kf: [0, 0], ka: [0, 0], poss: [0, 0] };
      done.forEach(x => {
        const ww = w(x);
        if (x.h.id === id) {
          T.n += ww; T.name = x.h.name; T.logo = x.h.logo;
          acc.hA[0] += ww * eg(x.h); acc.hA[1] += ww * L.avgH * def[x.a.id];
          if (x.h.poss > 0) { acc.poss[0] += ww * x.h.poss; acc.poss[1] += ww; }
          acc.hD[0] += ww * eg(x.a); acc.hD[1] += ww * L.avgA * att[x.a.id];
          if (x.hasStats) { acc.cf[0] += ww * x.h.cor / L.corH; acc.cf[1] += ww; acc.ca[0] += ww * x.a.cor / L.corA; acc.ca[1] += ww;
            acc.kf[0] += ww * x.h.cards / L.kH; acc.kf[1] += ww; acc.ka[0] += ww * x.a.cards / L.kA; acc.ka[1] += ww; }
        } else if (x.a.id === id) {
          T.n += ww; T.name = x.a.name; T.logo = x.a.logo;
          acc.aA[0] += ww * eg(x.a); acc.aA[1] += ww * L.avgA * def[x.h.id];
          if (x.a.poss > 0) { acc.poss[0] += ww * x.a.poss; acc.poss[1] += ww; }
          acc.aD[0] += ww * eg(x.h); acc.aD[1] += ww * L.avgH * att[x.h.id];
          if (x.hasStats) { acc.cf[0] += ww * x.a.cor / L.corA; acc.cf[1] += ww; acc.ca[0] += ww * x.h.cor / L.corH; acc.ca[1] += ww;
            acc.kf[0] += ww * x.a.cards / L.kA; acc.kf[1] += ww; acc.ka[0] += ww * x.h.cards / L.kH; acc.ka[1] += ww; }
        }
      });
      const sh = (a, prior, k) => (a[0] + k * prior) / (a[1] + k);
      T.hAtt = (acc.hA[0] + K2 * mbar * T.att) / (acc.hA[1] + K2 * mbar);
      T.hDef = (acc.hD[0] + K2 * mbar * T.def) / (acc.hD[1] + K2 * mbar);
      T.aAtt = (acc.aA[0] + K2 * mbar * T.att) / (acc.aA[1] + K2 * mbar);
      T.aDef = (acc.aD[0] + K2 * mbar * T.def) / (acc.aD[1] + K2 * mbar);
      T.cf = sh(acc.cf, 1, 4); T.ca = sh(acc.ca, 1, 4); T.kf = sh(acc.kf, 1, 5); T.ka = sh(acc.ka, 1, 5);
      T.statN = acc.cf[1];
      // Style de jeu : possession moyenne (récente d'abord), rapprochée de 50 % si peu de matchs
      T.poss = acc.poss[1] >= 2 ? (acc.poss[0] + 3 * 50) / (acc.poss[1] + 3) : null;
      L.teams[id] = T;
    });

    // Saison en cours : classement
    const last = done[done.length - 1];
    L.season = last.season;
    const cur = done.filter(x => x.season === L.season);
    const table = {};
    const row = (s) => table[s.id] || (table[s.id] = { id: s.id, name: s.name, pts: 0, gp: 0, gf: 0, ga: 0 });
    cur.forEach(x => {
      const H = row(x.h), A = row(x.a);
      H.gp++; A.gp++; H.gf += x.h.g; H.ga += x.a.g; A.gf += x.a.g; A.ga += x.h.g;
      if (x.h.g > x.a.g) H.pts += 3; else if (x.h.g < x.a.g) A.pts += 3; else { H.pts++; A.pts++; }
    });
    L.table = Object.values(table).sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    // Classements à domicile et à l'extérieur (saison en cours)
    [['home', 'h'], ['away', 'a']].forEach(([key, s]) => {
      const tb = {};
      cur.forEach(x => {
        const me = x[s], op = x[s === 'h' ? 'a' : 'h'];
        const r = tb[me.id] || (tb[me.id] = { id: me.id, pts: 0, gp: 0, gf: 0, ga: 0, w: 0, d: 0, l: 0 });
        r.gp++; r.gf += me.g; r.ga += op.g;
        if (me.g > op.g) { r.pts += 3; r.w++; } else if (me.g === op.g) { r.pts++; r.d++; } else r.l++;
      });
      const list = Object.values(tb).sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
      list.forEach((r, i) => { r.rank = i + 1; r.of = list.length; if (L.teams[r.id]) L.teams[r.id][key] = r; });
    });
    L.table.forEach((r, i) => { r.rank = i + 1; if (L.teams[r.id]) L.teams[r.id].row = r; });

    // Buteurs (saison en cours et précédente)
    const seasons = [...new Set(done.map(x => x.season))];
    const prevSeason = seasons.length > 1 ? seasons[seasons.length - 2] : null;
    L.scorers = {}; // teamId -> [{pid, pn, g, gPrev, lastIdx}]
    const teamGoals = {}, teamGoalsPrev = {};
    const teamSeq = {}; // ordre des matchs de chaque équipe dans la saison
    cur.forEach(x => {
      [x.h, x.a].forEach(s => { (teamSeq[s.id] = teamSeq[s.id] || []).push(x.id); teamGoals[s.id] = (teamGoals[s.id] || 0) + s.g; });
    });
    const allScorers = {}, penFor = {}, penAg = {};
    done.forEach(x => {
      const isCur = x.season === L.season, isPrev = x.season === prevSeason;
      if (!isCur && !isPrev) return;
      if (isPrev) { teamGoalsPrev[x.h.id] = (teamGoalsPrev[x.h.id] || 0) + x.h.g; teamGoalsPrev[x.a.id] = (teamGoalsPrev[x.a.id] || 0) + x.a.g; }
      x.goals.forEach(g => {
        if (g.og || !g.pid || !g.t) return;
        const k = g.t + '|' + g.pid;
        const s = allScorers[k] || (allScorers[k] = { pid: g.pid, pn: g.pn, t: g.t, g: 0, gPrev: 0, pen: 0, penPrev: 0, matches: [] });
        if (isCur) { s.g++; if (g.pen) s.pen++; s.matches.push(x.id); } else { s.gPrev++; if (g.pen) s.penPrev++; }
        // penaltys marqués par équipe (pour) et encaissés par l'adversaire (contre), saison en cours : obtient-elle souvent des penaltys ?
        if (g.pen && isCur) { const opp = g.t === x.h.id ? x.a.id : x.h.id; penFor[g.t] = (penFor[g.t] || 0) + 1; penAg[opp] = (penAg[opp] || 0) + 1; }
      });
    });
    const curPens = Object.values(penFor).reduce((a, n) => a + n, 0);
    L.pens = { for: penFor, ag: penAg, avg: cur.length ? curPens / (2 * cur.length) : 0, n: curPens };
    Object.values(allScorers).forEach(s => {
      (L.scorers[s.t] = L.scorers[s.t] || []).push(s);
      const seq = teamSeq[s.t] || [];
      const lastIdx = Math.max(-1, ...s.matches.map(id => seq.indexOf(id)));
      s.since = lastIdx < 0 ? null : seq.length - 1 - lastIdx; // matchs sans marquer
      const last4 = seq.slice(-4);
      s.hot = s.matches.filter(id => last4.includes(id)).length;
    });
    const ranking = Object.values(allScorers).filter(s => s.g > 0).sort((a, b) => b.g - a.g);
    ranking.forEach((s, i) => { s.rank = i === 0 || s.g !== ranking[i - 1].g ? i + 1 : ranking[i - 1].rank; });
    L.teamGoals = teamGoals; L.teamGoalsPrev = teamGoalsPrev; L.teamSeq = teamSeq;

    // Périodes de l'année (trous d'air / périodes fortes) sur les saisons passées
    L.monthly = {}; // teamId -> month -> [{season, diff}]
    const bySeason = {};
    done.forEach(x => { (bySeason[x.season] = bySeason[x.season] || []).push(x); });
    Object.entries(bySeason).forEach(([s, list]) => {
      if (s === L.season || list.length < 100) return;
      const tot = {}, mon = {};
      list.forEach(x => {
        const mo = new Date(x.ts).getMonth();
        [[x.h, x.a], [x.a, x.h]].forEach(([me, op]) => {
          const p = me.g > op.g ? 3 : me.g === op.g ? 1 : 0;
          const T = tot[me.id] || (tot[me.id] = [0, 0]); T[0] += p; T[1]++;
          const M = (mon[me.id] = mon[me.id] || {}); const MM = M[mo] || (M[mo] = [0, 0]); MM[0] += p; MM[1]++;
        });
      });
      Object.keys(tot).forEach(id => {
        if (tot[id][1] < 15) return;
        const ppg = tot[id][0] / tot[id][1];
        Object.entries(mon[id] || {}).forEach(([mo, v]) => {
          if (v[1] < 2) return;
          const A = (L.monthly[id] = L.monthly[id] || {});
          (A[mo] = A[mo] || []).push({ season: s, diff: v[0] / v[1] - ppg });
        });
      });
    });

    // Surprises : part des favoris battus par match (classement « à la volée » de chaque saison)
    let nM = 0, nUp = 0, nFav = 0;
    Object.entries(bySeason).forEach(([s, list]) => {
      const pp = {};
      list.forEach(x => {
        const H = pp[x.h.id] || (pp[x.h.id] = [0, 0]), A = pp[x.a.id] || (pp[x.a.id] = [0, 0]);
        if (H[1] >= 4 && A[1] >= 4) {
          const diff = (H[0] / H[1] + 0.3) - A[0] / A[1];
          nM++;
          if (Math.abs(diff) >= 0.5) {
            nFav++;
            if ((diff > 0 && x.h.g < x.a.g) || (diff < 0 && x.a.g < x.h.g)) nUp++;
          }
        }
        const ph = x.h.g > x.a.g ? 3 : x.h.g === x.a.g ? 1 : 0, pa = x.a.g > x.h.g ? 3 : x.h.g === x.a.g ? 1 : 0;
        H[0] += ph; H[1]++; A[0] += pa; A[1]++;
      });
    });
    L.upsetRate = nM ? nUp / nM : 0.12;          // surprises par match joué
    L.favLoseRate = nFav ? nUp / nFav : 0.2;     // part des favoris nets qui perdent
    L.nTeams = L.table.length || ids.size;
    return L;
  }

  /* ---------- Données transversales (toutes compétitions) ---------- */
  function buildGlobal(allMatches) {
    const lastPlayed = {}; // teamId -> [ts...] (matchs joués)
    const career = {};     // pid -> [{season, t, ts}]
    const vsOld = {};      // pid|teamId -> buts contre cette équipe
    allMatches.forEach(x => {
      if (x.st !== 'post') return;
      [x.h.id, x.a.id].forEach(id => (lastPlayed[id] = lastPlayed[id] || []).push(x.ts));
      x.goals.forEach(g => {
        if (g.og || !g.pid) return;
        (career[g.pid] = career[g.pid] || []).push({ season: x.season, t: g.t, ts: x.ts, pn: g.pn });
        const opp = g.t === x.h.id ? x.a.id : x.h.id;
        vsOld[g.pid + '|' + opp] = (vsOld[g.pid + '|' + opp] || 0) + 1;
      });
    });
    Object.values(lastPlayed).forEach(a => a.sort((x, y) => x - y));
    return { lastPlayed, career, vsOld };
  }

  // Résultats récents d'une équipe, toutes compétitions
  function teamForm(teamId, allMatches, before) {
    return allMatches.filter(x => x.st === 'post' && x.ts < before && (x.h.id === teamId || x.a.id === teamId))
      .sort((a, b) => b.ts - a.ts).slice(0, 10)
      .map(x => {
        const me = x.h.id === teamId ? x.h : x.a, op = x.h.id === teamId ? x.a : x.h;
        return { id: x.id, r: me.g > op.g ? 'V' : me.g === op.g ? 'N' : 'D', gf: me.g, ga: op.g, opp: op.name, home: x.h.id === teamId, ts: x.ts, lg: x.lg };
      });
  }

  function streaks(form) {
    const run = (fn) => { let n = 0; for (const f of form) { if (fn(f)) n++; else break; } return n; };
    return { unbeaten: run(f => f.r !== 'D'), wins: run(f => f.r === 'V'), losses: run(f => f.r === 'D'),
      winless: run(f => f.r !== 'V'), clean: run(f => f.ga === 0), scoring: run(f => f.gf > 0), noScore: run(f => f.gf === 0) };
  }

  function isDerby(a, b) {
    const A = t.norm(a), B = t.norm(b);
    return App.config.derbies.some(([x, y]) => (A.includes(x) && B.includes(y)) || (A.includes(y) && B.includes(x)));
  }

  /* ---------- Probabilités de score ---------- */
  function scoreMatrix(lh, la, rho = -0.08, max = 10) {
    const ph = m.poissonPmf(lh, max), pa = m.poissonPmf(la, max);
    const M = [];
    let s = 0;
    for (let i = 0; i <= max; i++) {
      M[i] = [];
      for (let j = 0; j <= max; j++) {
        let p = ph[i] * pa[j];
        if (i === 0 && j === 0) p *= 1 - lh * la * rho;
        else if (i === 0 && j === 1) p *= 1 + lh * rho;
        else if (i === 1 && j === 0) p *= 1 + la * rho;
        else if (i === 1 && j === 1) p *= 1 - rho;
        M[i][j] = p; s += p;
      }
    }
    for (let i = 0; i <= max; i++) for (let j = 0; j <= max; j++) M[i][j] /= s;
    return M;
  }
  const sumM = (M, fn) => { let s = 0; for (let i = 0; i < M.length; i++) for (let j = 0; j < M.length; j++) if (fn(i, j)) s += M[i][j]; return s; };

  /* ---------- Dossier chiffré du match (cerveau É2/É3, grille PronoVision) ----------
     Chaque chiffre est pris dans les conditions de CE match : l'équipe qui reçoit à domicile, celle qui se déplace à
     l'extérieur, les confrontations directes (dont celles jouées dans le même stade), le repos, le classement avec les
     écarts, les buteurs (forme, penaltys, buts contre cet adversaire). Sert à l'analyse approfondie (js/approfondi.js). */
  /* ---------- Enjeu calculé (cerveau É2) ----------
     Lignes du classement par championnat : places C1 (ou montée), places d'Europe, barrage, relégation ; tb = départage
     (gd = différence de buts, h2h = confrontations directes). Ligues à play-offs (Belgique, Écosse, MLS…) : non calculées. */
  const ZONES = {
    'eng.1': { lines: [[1, 'le titre'], [4, 'la Ligue des champions'], [6, 'l’Europe']], rel: 3, tb: 'gd' },
    'esp.1': { lines: [[1, 'le titre'], [4, 'la Ligue des champions'], [6, 'l’Europe']], rel: 3, tb: 'h2h' },
    'ita.1': { lines: [[1, 'le titre'], [4, 'la Ligue des champions'], [6, 'l’Europe']], rel: 3, tb: 'h2h' },
    'ger.1': { lines: [[1, 'le titre'], [4, 'la Ligue des champions'], [6, 'l’Europe']], rel: 2, bar: 16, tb: 'gd' },
    'fra.1': { lines: [[1, 'le titre'], [3, 'la Ligue des champions'], [5, 'l’Europe']], rel: 2, bar: 16, tb: 'gd' },
    'por.1': { lines: [[1, 'le titre'], [2, 'la Ligue des champions'], [4, 'l’Europe']], rel: 2, bar: 16, tb: 'h2h' },
    'ned.1': { lines: [[1, 'le titre'], [2, 'la Ligue des champions'], [3, 'l’Europe']], rel: 2, bar: 16, tb: 'gd' },
    'tur.1': { lines: [[1, 'le titre'], [2, 'la Ligue des champions'], [4, 'l’Europe']], rel: 3, tb: 'h2h' },
    'fra.2': { lines: [[1, 'le titre'], [2, 'la montée directe'], [5, 'les barrages de montée']], rel: 2, bar: 16, tb: 'gd' },
    'eng.2': { lines: [[1, 'le titre'], [2, 'la montée directe'], [6, 'les play-offs de montée']], rel: 3, tb: 'gd' },
    'esp.2': { lines: [[2, 'la montée directe'], [6, 'les play-offs de montée']], rel: 4, tb: 'h2h' },
    'ita.2': { lines: [[2, 'la montée directe'], [8, 'les play-offs de montée']], rel: 3, tb: 'h2h' },
    'ger.2': { lines: [[2, 'la montée directe'], [3, 'le barrage de montée']], rel: 2, bar: 16, tb: 'gd' },
    'bra.1': { lines: [[1, 'le titre'], [6, 'la Copa Libertadores']], rel: 4, tb: 'gd' },
    'ksa.1': { lines: [[1, 'le titre']], rel: 3, tb: 'h2h' }
  };
  const nm = (r) => (App.fr && App.fr.team ? App.fr.team(r.short || r.name) : (r.short || r.name)).trim();
  function enjeuOf(team, L, all, fx, now) {
    const Z = L && L.cfg && ZONES[L.cfg.id];
    if (!Z || !L.table || L.table.length < 10) return null;
    const tb = L.table, n = tb.length, total = 2 * (n - 1);
    const i = tb.findIndex(r => r.id === team.id); if (i < 0) return null;
    const me = tb[i], R = Math.max(0, total - me.gp), max = r => r.pts + 3 * Math.max(0, total - r.gp);
    const T = r => { const t = L.teams[r.id]; return nm({ short: t && t.short, name: r.name }); };
    const out = [], rivals = [];
    // lignes du haut : place k = ligne entre l'index k-1 (dedans) et k (dehors)
    const lines = Z.lines.map(([k, what]) => ({ k, what, up: true, inT: k === 1 ? 'en tête' : `dans les places pour ${what}`, outT: `pour ${what}` }));
    lines.push({ k: n - Z.rel, what: 'le maintien', up: false, inT: 'au-dessus de la zone de relégation', outT: 'en zone de relégation, pour le maintien' });
    if (Z.bar) lines.push({ k: Z.bar - 1, what: 'éviter le barrage', up: false, inT: 'au-dessus de la place de barrage', outT: 'pour éviter le barrage' });
    const done = [], reach = me.gp / total < 0.4 ? 3 : 3 * Math.min(R, 3);
    lines.forEach(l => {
      const inside = i < l.k, cutIn = tb[l.k - 1], cutOut = tb[l.k];
      if (!cutIn || !cutOut) return;
      if (inside) {
        const chaser = cutOut; // le premier dehors
        if (me.pts > max(chaser)) { done.push(l.up ? `${l.what} : acquis mathématiquement` : l.what === 'le maintien' ? 'maintien assuré mathématiquement' : 'barrage évité mathématiquement'); return; }
        const gap = me.pts - chaser.pts;
        if (gap <= reach) { out.push({ gap, txt: `${l.inT}, ${gap === 0 ? 'à égalité de points avec' : `${gap} pt${gap > 1 ? 's' : ''} devant`} ${T(chaser)} (${chaser.rank === 1 ? '1er' : chaser.rank + 'e'})` }); rivals.push(chaser.id); }
      } else {
        const target = cutIn; // le dernier dedans
        if (max(me) < target.pts) { done.push(l.up ? `${l.what} : plus possible mathématiquement` : 'relégation quasi actée (plus rattrapable)'); return; }
        const gap = target.pts - me.pts;
        if (gap <= reach) { out.push({ gap, txt: `${l.outT}, ${gap === 0 ? 'à égalité de points avec' : `à ${gap} pt${gap > 1 ? 's' : ''} de`} ${T(target)} (${target.rank === 1 ? '1er' : target.rank + 'e'})` }); rivals.push(target.id); }
      }
    });
    // ne garder que les faits « acquis / impossible » utiles (le plus haut objectif encore ouvert)
    const late = me.gp / total >= 0.75;
    const nothing = late && !out.length;
    const res = { rank: me.rank, R, lines: out.sort((x, y) => x.gap - y.gap).slice(0, 2).map(x => x.txt), facts: late ? done.filter(x => !/plus possible/.test(x) || out.length === 0).slice(0, 2) : [], nothing, tb: Z.tb };
    // match à six points : l'adversaire du jour est le rival direct d'une ligne
    const oppId = fx.h.id === team.id ? fx.a.id : fx.h.id;
    res.six = rivals.includes(oppId);
    if (res.six && Z.tb === 'h2h') {
      const first = all.find(x => x.st === 'post' && x.lg === L.cfg.id && x.season === L.season && x.ts < now && ((x.h.id === team.id && x.a.id === oppId) || (x.a.id === team.id && x.h.id === oppId)));
      if (first) res.aller = `${nm(first.h)} ${first.h.g}-${first.a.g} ${nm(first.a)}`;
    }
    // matchs en parallèle : rivaux directs qui jouent le même jour
    res.par = rivals.filter(id => id !== oppId).map(id => all.find(x => x.st !== 'post' && x.lg === L.cfg.id && x.id !== fx.id && Math.abs(x.ts - fx.ts) < 14 * 3600000 && (x.h.id === id || x.a.id === id)))
      .filter(Boolean).slice(0, 2).map(x => `${nm(x.h)} - ${nm(x.a)}${Math.abs(x.ts - fx.ts) < 15 * 60000 ? ' (même heure)' : ''}`);
    return res;
  }

  function buildDossier(fx, all, now, global, LH, LA, TH, TA) {
    const cut = now - 2 * 3600000;
    const done = all.filter(x => x.st === 'post' && x.ts < cut);
    const view = (x, id) => { const me = x.h.id === id ? x.h : x.a, op = x.h.id === id ? x.a : x.h;
      return { gf: me.g, ga: op.g, home: x.h.id === id, opp: op.short || op.name, ts: x.ts }; };
    const agg = list => {
      const n = list.length; if (!n) return null;
      const c = f => list.filter(f).length, sum = f => list.reduce((s, z) => s + f(z), 0);
      return { n, w: c(z => z.gf > z.ga), d: c(z => z.gf === z.ga), l: c(z => z.gf < z.ga), gf: sum(z => z.gf), ga: sum(z => z.ga),
        cs: c(z => z.ga === 0), fts: c(z => z.gf === 0), btts: c(z => z.gf > 0 && z.ga > 0), w2: c(z => z.gf - z.ga >= 2), l2: c(z => z.ga - z.gf >= 2),
        tt: list.map(z => z.gf + z.ga), gfl: list.map(z => z.gf), gal: list.map(z => z.ga), seq: list.map(z => z.gf > z.ga ? 'V' : z.gf === z.ga ? 'N' : 'D').join(''),
        lo: list.filter(z => z.gf < z.ga).slice(0, 3).map(z => `${z.opp} ${z.gf}-${z.ga}`) };
    };
    const side = (team, home, T, L, opp) => {
      const mine = done.filter(x => x.h.id === team.id || x.a.id === team.id).sort((a, b) => b.ts - a.ts).map(x => view(x, team.id));
      const lp = (global.lastPlayed[team.id] || []).filter(x => x < cut);
      const rest = lp.length ? Math.round((now - lp[lp.length - 1]) / 86400000) : null;
      let st = null;
      if (T && T.row && L && L.table) {
        const tb = L.table, i = tb.findIndex(r => r.id === team.id), r = tb[i];
        if (r) st = { rank: r.rank, of: tb.length, pts: r.pts, gp: r.gp, gf: r.gf, ga: r.ga, up: i > 0 ? tb[i - 1].pts - r.pts : null,
          down: i < tb.length - 1 ? r.pts - tb[i + 1].pts : null, lead: i > 0 ? tb[0].pts - r.pts : null };
      }
      const TG = L && L.teamGoals ? L.teamGoals[team.id] || 0 : 0;
      const sc = L && L.scorers && L.scorers[team.id] ? L.scorers[team.id].filter(s => s.g > 0).sort((a, b) => b.g - a.g).slice(0, 4)
        .map(s => ({ pn: s.pn, g: s.g, pen: s.pen || 0, hot: s.hot || 0, since: s.since, share: TG ? Math.round(s.g / TG * 100) : null,
          vs: global.vsOld[s.pid + '|' + opp.id] || 0 })) : [];
      let en = null; try { en = T && T.row ? enjeuOf(team, L, all, fx, now) : null; } catch (e) { en = null; }
      return { v: agg(mine.filter(z => z.home === home).slice(0, 8)), r: agg(mine.slice(0, 6)), rest, st, sc, en, ff: faceStats(team.id) };
    };
    // face-à-face : profil de la saison (affichage seulement, n'entre pas dans les chances)
    const faceStats = id => {
      const L = done.filter(x => x.h.id === id || x.a.id === id).sort((a, b) => b.ts - a.ts).slice(0, 30);
      if (L.length < 3) return null;
      const me = x => x.h.id === id ? x.h : x.a, op = x => x.h.id === id ? x.a : x.h;
      const avg = (l, f) => { const v = l.map(f).filter(z => z != null && isFinite(z)); return v.length ? v.reduce((s, z) => s + z, 0) / v.length : null; };
      const pc = (l, f) => l.length ? 100 * l.filter(f).length / l.length : null;
      const H = L.filter(x => x.h.id === id), A = L.filter(x => x.a.id === id), D = L.filter(x => x.detailsOk);
      const mine = x => (x.goals || []).filter(g => g.t === me(x).id), theirs = x => (x.goals || []).filter(g => !mine(x).includes(g));
      const S = L.filter(x => x.hasStats);
      const r1 = v => v == null ? null : Math.round(v * 100) / 100;
      return { n: L.length, nh: H.length, na: A.length, nd: D.length, ns: S.length,
        gfH: r1(avg(H, x => x.h.g)), gaH: r1(avg(H, x => x.a.g)), gfA: r1(avg(A, x => x.a.g)), gaA: r1(avg(A, x => x.h.g)),
        g1: r1(avg(D, x => me(x).g1)), g2: r1(avg(D, x => me(x).g - me(x).g1)), c1: r1(avg(D, x => op(x).g1)), c2: r1(avg(D, x => op(x).g - op(x).g1)),
        fm: r1(avg(D, x => { const m = mine(x).map(g => g.min).filter(Boolean); return m.length ? Math.min(...m) : null; })),
        p15: r1(pc(D, x => mine(x).some(g => g.min && g.min <= 15))),
        open: r1(pc(D.filter(x => x.h.g + x.a.g > 0), x => { const all = (x.goals || []).filter(g => g.min).sort((a, b) => a.min - b.min); return all.length && mine(x).includes(all[0]); })),
        late: r1(avg(D, x => mine(x).filter(g => g.min >= 76).length)), lateC: r1(avg(D, x => theirs(x).filter(g => g.min >= 76).length)),
        sh: r1(avg(S, x => me(x).sh)), sot: r1(avg(S, x => me(x).sot)), shC: r1(avg(S, x => op(x).sh)), poss: r1(avg(S, x => parseFloat(me(x).poss))),
        form: L.slice(0, 5).map(x => me(x).g > op(x).g ? 'V' : me(x).g === op(x).g ? 'N' : 'D').join('') };
    };
    const h2h = done.filter(x => (x.h.id === fx.h.id && x.a.id === fx.a.id) || (x.h.id === fx.a.id && x.a.id === fx.h.id))
      .sort((a, b) => b.ts - a.ts).slice(0, 6).map(x => {
        const same = x.h.id === fx.h.id, sc = {};
        (x.goals || []).forEach(g => { if (!g.og && g.pn) sc[g.pn] = (sc[g.pn] || 0) + 1; });
        return { ts: x.ts, same, gh: same ? x.h.g : x.a.g, ga: same ? x.a.g : x.h.g, sc };
      });
    return { h: side(fx.h, true, TH, LH, fx.a), a: side(fx.a, false, TA, LA, fx.h), h2h };
  }

  /* ---------- Analyse d'un match ---------- */
  function analyzeMatch(fx, ctx) {
    const { leagues, global, all, lgCfg } = ctx;
    const X = ctx.X;
    const now = fx.ts;
    const domestic = (id) => ctx.teamLeague[id] ? leagues[ctx.teamLeague[id]] : null;
    const LH = domestic(fx.h.id), LA = domestic(fx.a.id);
    const TH = LH && LH.teams[fx.h.id], TA = LA && LA.teams[fx.a.id];
    const Lfx = leagues[fx.lg];
    const factors = [], tags = [];
    const unknownCoef = lgCfg.type === 'cup' ? 0.62 : 0.72;
    const coefH = LH ? (LH.cfg.coef || 0.8) : unknownCoef, coefA = LA ? (LA.cfg.coef || 0.8) : unknownCoef;

    const base = Lfx ? { h: Lfx.avgH, a: Lfx.avgA, fh: Lfx.fh } : { h: 1.42, a: 1.15, fh: 0.45 };
    const g = (T, k, dflt = 1) => T ? T[k] : dflt;
    let lh = base.h * g(TH, 'hAtt') * g(TA, 'aDef');
    let la = base.a * g(TA, 'aAtt') * g(TH, 'hDef');
    if (coefH !== coefA) {
      const r = Math.pow(coefH / coefA, 1.6);
      lh *= r; la /= r;
      factors.push(`Écart de niveau entre championnats (${t.num(coefH, 2)} contre ${t.num(coefA, 2)})`);
    }
    // Neutralise un peu l'avantage du terrain pour les finales sur terrain neutre (non détectable) : rien à faire ici.

    // Style de jeu (possession) — banc d'essai du 08/11/2026 : garder le ballon fait marquer un peu plus et concéder un
    // peu moins, au-delà de la force déjà mesurée. Effet par 10 points de possession (appris sur 4 165 matchs).
    if (TH && TA && TH.poss && TA.poss && LH === LA) {
      const zH = (TH.poss - 50) / 10, zA = (TA.poss - 50) / 10;
      lh *= Math.exp(0.071 * zH - 0.047 * zA);
      la *= Math.exp(0.085 * zA - 0.065 * zH);
      const sty = p => p >= 54 ? 'jeu de possession' : p <= 46 ? 'jeu de transition (laisse le ballon)' : 'jeu équilibré';
      factors.push(`Style : ${fx.h.short} ${sty(TH.poss)} (${Math.round(TH.poss)} % de possession) · ${fx.a.short} ${sty(TA.poss)} (${Math.round(TA.poss)} %)`);
      if (TH.poss >= 54 && TA.poss <= 46) factors.push(`Possession contre transition : sur 271 matchs de ce type, l’équipe qui laisse le ballon a gagné à l’extérieur moins souvent que prévu (11 % au lieu de 17 %)`);
    }
    // Classement à domicile de l'équipe qui reçoit, à l'extérieur de l'équipe qui se déplace
    if (TH && TA && TH.home && TA.away && TH.home.gp >= 3 && TA.away.gp >= 3) {
      const rk = (r, w) => `${r.rank}${r.rank === 1 ? 'er' : 'e'} ${w} (${r.w} V, ${r.d} N, ${r.l} D, ${r.gf}-${r.ga})`;
      factors.push(`${fx.h.short} ${rk(TH.home, 'à domicile')} · ${fx.a.short} ${rk(TA.away, 'à l’extérieur')}`);
      if (TH.home.rank <= 3 && TA.away.rank <= 3) tags.push('Choc dom/ext');
    }

    const mult = { h: { att: 1, def: 1 }, a: { att: 1, def: 1 } };
    const sides = { h: fx.h, a: fx.a };
    const month = new Date(fx.ts).getMonth();
    const forms = {}, strk = {};

    // Trêve : le championnat lui-même n'a pas joué depuis au moins 10 jours
    const leagueBreak = lgCfg.type === 'league' &&
      !all.some(x => x.lg === fx.lg && x.st === 'post' && x.ts < now && now - x.ts < 10 * d.DAY);

    ['h', 'a'].forEach(s => {
      const team = sides[s];
      const L = s === 'h' ? LH : LA;
      // Fatigue / trêve
      const played = (global.lastPlayed[team.id] || []).filter(x => x < now - 2 * 3600000);
      const lastTs = played[played.length - 1];
      if (lastTs) {
        const days = (now - lastTs) / d.DAY;
        if (days < 3.6) { mult[s].att *= 0.96; mult[s].def *= 1.04; factors.push(`${team.short} a joué il y a ${Math.round(days)} jours (fatigue)`); tags.push('Fatigue'); }
        else if (days >= 12 && leagueBreak) { mult[s].att *= 0.97; factors.push(`${team.short} reprend après ${Math.round(days)} jours sans match (trêve internationale)`); tags.push('Retour de trêve'); }
      }
      // Forme et séries
      const form = teamForm(team.id, all, now);
      forms[s] = form; strk[s] = streaks(form);
      const st = strk[s];
      if (st.unbeaten >= 6) { mult[s].att *= 1.02; factors.push(`${team.short} : ${st.unbeaten} matchs sans défaite`); }
      if (st.losses >= 3) { mult[s].att *= 0.97; mult[s].def *= 1.03; factors.push(`${team.short} : ${st.losses} défaites de suite`); }
      if (st.winless >= 5 && st.losses < 3) factors.push(`${team.short} : ${st.winless} matchs sans victoire`);
      if (st.clean >= 3) factors.push(`${team.short} : ${st.clean} matchs sans encaisser`);
      if (st.noScore >= 3) factors.push(`${team.short} : ${st.noScore} matchs sans marquer`);
      // Période de l'année
      const hist = L && L.monthly[team.id] && L.monthly[team.id][month];
      if (hist && hist.length >= 2) {
        const bad = hist.filter(x => x.diff <= -0.35).length, good = hist.filter(x => x.diff >= 0.35).length;
        const need = Math.max(2, Math.ceil(hist.length * 0.66));
        const avg = hist.reduce((a, b) => a + b.diff, 0) / hist.length;
        if (bad >= need) {
          mult[s].att *= 0.94; mult[s].def *= 1.05;
          factors.push(`${team.short} : trou d'air habituel en ${MONTHS[month]} (${bad} saisons sur ${hist.length}, ${t.num(avg, 2)} pt/match)`);
          tags.push(`Trou d'air ${team.short}`);
        } else if (good >= need) {
          mult[s].att *= 1.04; mult[s].def *= 0.97;
          factors.push(`${team.short} : souvent en forme en ${MONTHS[month]} (${good} saisons sur ${hist.length}, +${t.num(avg, 2)} pt/match)`);
          tags.push(`Période forte ${team.short}`);
        }
      }
      // Enjeu de fin de saison (championnat uniquement)
      if (L && lgCfg.type === 'league' && L === Lfx && L.table.length > 8) {
        const row = L.teams[team.id] && L.teams[team.id].row;
        const total = 2 * (L.nTeams - 1);
        if (row && row.gp / total >= 0.75) {
          const R = total - row.gp;
          const relPts = (L.table[L.nTeams - 3] || {}).pts || 0;
          const euroPts = (L.table[5] || {}).pts || 0;
          if (row.pts - relPts > 3 * R && euroPts - row.pts > 3 * R) {
            mult[s].att *= 0.95; mult[s].def *= 1.03;
            factors.push(`${team.short} n'a plus rien à jouer (ni Europe, ni maintien)`); tags.push('Sans enjeu');
          } else if (Math.abs(row.pts - relPts) <= 3) factors.push(`${team.short} joue son maintien`);
        }
      }
    });

    lh *= mult.h.att * mult.a.def; la *= mult.a.att * mult.h.def;
    const derby = isDerby(fx.h.name, fx.a.name);
    if (derby) { lh *= 0.93; la *= 0.93; factors.push('Derby : match souvent plus fermé et plus tendu'); tags.push('Derby'); }
    lh = m.clamp(lh, 0.15, 4.5); la = m.clamp(la, 0.15, 4.5);

    // Avis des bookmakers (cotes moyennes football-data) : mélangé au modèle
    let mk = ctx.market || (X && X.ok ? App.extras.market(X, fx) : null);
    let mkSrc = (ctx.market && ctx.market.src) || 'Bookmakers (moyenne)';
    if (!mk && fx.odds && !ctx.noEspnOdds) { mk = App.extras.implied(fx.odds); mkSrc = `Cotes ${fx.odds.book}`; }
    let marketInfo = null, pure = null;
    if (mk && mk.p1 !== undefined) {
      const fit = App.extras.fitLambdas(mk);
      if (fit) {
        const w = App.soccer.MKW;
        const model = { lh, la };
        // gardé dans l'analyse : part « modèle seul » et part « bookmakers », pour que la nuit puisse apprendre le bon dosage (cloture.py)
        pure = { lh: +lh.toFixed(4), la: +la.toFixed(4), mlh: +fit.lh.toFixed(4), mla: +fit.la.toFixed(4), w };
        lh = Math.exp((1 - w) * Math.log(lh) + w * Math.log(fit.lh));
        la = Math.exp((1 - w) * Math.log(la) + w * Math.log(fit.la));
        marketInfo = mk;
        factors.push(`${mkSrc} : ${fx.h.short} ${t.pct(mk.p1)} · nul ${t.pct(mk.pX)} · ${fx.a.short} ${t.pct(mk.p2)}${mk.pO !== undefined ? ` · +2,5 buts ${t.pct(mk.pO)}` : ''}`);
      }
    }

    // Confiance selon la quantité de données
    const nH = TH ? TH.n : 0, nA = TA ? TA.n : 0;
    let conf = m.clamp(Math.min(nH, nA) / 9, 0, 1);
    if (!TH || !TA) conf = Math.min(conf, 0.3);
    if (lgCfg.type !== 'league') conf *= 0.9;

    /* ---- Marchés ---- */
    const bets = [];
    const H = fx.h.short, A = fx.a.short;
    const add = (group, label, p, settle, c = conf, extra = []) => {
      if (!(p > 0.02 && p < 0.995)) return null;
      const joint = ['1x2', 'ht1x2', 'dc'].includes(settle.k);
      const bet = { group, label, p: joint ? p : m.temper(p), conf: c, settle, notes: extra };
      bets.push(bet);
      return bet;
    };

    const M = scoreMatrix(lh, la);
    const fhS = base.fh;
    const M1 = scoreMatrix(lh * fhS, la * fhS, 0, 8);
    const markets = outcomes(lh, la, fhS, M, M1);
    const { '1': p1, X: pX, '2': p2 } = markets['1x2'];
    add('1N2', `Victoire ${H}`, p1, { k: '1x2', sel: '1' });
    add('1N2', 'Match nul', pX, { k: '1x2', sel: 'X' });
    add('1N2', `Victoire ${A}`, p2, { k: '1x2', sel: '2' });
    add('Double chance', `${H} ou nul`, p1 + pX, { k: 'dc', sel: '1X' });
    add('Double chance', `Nul ou ${A}`, p2 + pX, { k: 'dc', sel: 'X2' });
    add('Double chance', `${H} ou ${A} (pas de nul)`, p1 + p2, { k: 'dc', sel: '12' });
    [0.5, 1.5, 2.5, 3.5, 4.5].forEach(l => {
      const po = sumM(M, (i, j) => i + j > l);
      add('Buts', `+${fmtLine(l)} buts`, po, { k: 'tot', side: 'o', line: l });
      add('Buts', `-${fmtLine(l)} buts`, 1 - po, { k: 'tot', side: 'u', line: l });
    });
    [['h', H, 0], ['a', A, 1]].forEach(([who, nm]) => {
      [0.5, 1.5, 2.5].forEach(l => {
        const po = sumM(M, (i, j) => (who === 'h' ? i : j) > l);
        add('Buts équipe', `${nm} +${fmtLine(l)} but${l > 1 ? 's' : ''}`, po, { k: 'team', who, side: 'o', line: l });
        add('Buts équipe', `${nm} -${fmtLine(l)} but${l > 1 ? 's' : ''}`, 1 - po, { k: 'team', who, side: 'u', line: l });
      });
    });
    // corrigée par le calibrage mesuré (js/calib.js : prévu contre réel des 14 derniers jours)
    const btts = App.calib ? App.calib.btts(sumM(M, (i, j) => i > 0 && j > 0)) : sumM(M, (i, j) => i > 0 && j > 0);
    add('Les deux marquent', 'Les deux équipes marquent', btts, { k: 'btts', sel: true });
    add('Les deux marquent', 'Les deux équipes marquent : non', 1 - btts, { k: 'btts', sel: false });
    add('Score', `${H} gagne sans encaisser`, sumM(M, (i, j) => i > j && j === 0), { k: 'nil', who: 'h' });
    add('Score', `${A} gagne sans encaisser`, sumM(M, (i, j) => j > i && i === 0), { k: 'nil', who: 'a' });
    [1.5, 2.5].forEach(l => {
      add('Handicap', `${H} -${fmtLine(l)} (handicap)`, sumM(M, (i, j) => i - j > l), { k: 'hcp', who: 'h', line: -l });
      add('Handicap', `${A} -${fmtLine(l)} (handicap)`, sumM(M, (i, j) => j - i > l), { k: 'hcp', who: 'a', line: -l });
      add('Handicap', `${H} +${fmtLine(l)} (handicap)`, sumM(M, (i, j) => i - j > -l), { k: 'hcp', who: 'h', line: l });
      add('Handicap', `${A} +${fmtLine(l)} (handicap)`, sumM(M, (i, j) => j - i > -l), { k: 'hcp', who: 'a', line: l });
    });
    // Score exact le plus probable
    let best = [0, 0, 0];
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) if (M[i][j] > best[2]) best = [i, j, M[i][j]];
    add('Score exact', `Score exact ${best[0]}-${best[1]}`, best[2], { k: 'cs', h: best[0], a: best[1] }, conf * 0.8);

    // Mi-temps (deux mi-temps indépendantes)
    const M2 = scoreMatrix(lh * (1 - fhS), la * (1 - fhS), 0, 8);
    const { '1': h1, X: x1, '2': a1 } = markets.ht1x2;
    add('Mi-temps', `${H} mène à la pause`, h1, { k: 'ht1x2', sel: '1' });
    add('Mi-temps', 'Nul à la pause', x1, { k: 'ht1x2', sel: 'X' });
    add('Mi-temps', `${A} mène à la pause`, a1, { k: 'ht1x2', sel: '2' });
    [0.5, 1.5].forEach(l => {
      const o1 = sumM(M1, (i, j) => i + j > l), o2 = sumM(M2, (i, j) => i + j > l);
      add('Mi-temps', `+${fmtLine(l)} but${l > 1 ? 's' : ''} en 1re mi-temps`, o1, { k: 'htot', half: 1, side: 'o', line: l });
      add('Mi-temps', `-${fmtLine(l)} but${l > 1 ? 's' : ''} en 1re mi-temps`, 1 - o1, { k: 'htot', half: 1, side: 'u', line: l });
      add('Mi-temps', `+${fmtLine(l)} but${l > 1 ? 's' : ''} en 2e mi-temps`, o2, { k: 'htot', half: 2, side: 'o', line: l });
      add('Mi-temps', `-${fmtLine(l)} but${l > 1 ? 's' : ''} en 2e mi-temps`, 1 - o2, { k: 'htot', half: 2, side: 'u', line: l });
    });
    add('Mi-temps', 'But dans chaque mi-temps', (1 - M1[0][0]) * (1 - M2[0][0]), { k: 'bothHalves' });
    // Mi-temps / fin de match : on garde la combinaison la plus probable
    const res = (i, j) => i > j ? '1' : i === j ? 'X' : '2';
    const htft = {};
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) for (let k = 0; k < 9; k++) for (let l = 0; l < 9; l++) {
      const key = res(i, j) + '/' + res(i + k, j + l);
      htft[key] = (htft[key] || 0) + M1[i][j] * M2[k][l];
    }
    const nmR = r => r === '1' ? H : r === 'X' ? 'Nul' : A;
    const bestHF = Object.entries(htft).sort((a, b) => b[1] - a[1])[0];
    add('Mi-temps', `Mi-temps / fin : ${nmR(bestHF[0][0])} / ${nmR(bestHF[0][2])}`, bestHF[1], { k: 'htft', sel: bestHF[0] }, conf * 0.85);

    // Corners et cartons
    const LS = Lfx || LH || LA;
    if (LS && LS.corH && TH && TA && TH.statN > 3 && TA.statN > 3) {
      const ch = LS.corH * TH.cf * TA.ca, ca = LS.corA * TA.cf * TH.ca;
      const cconf = conf * m.clamp(Math.min(TH.statN, TA.statN) / 8, 0.4, 1) * 0.9;
      const tot = m.nbPmf(ch + ca, 20, 30);
      [6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5].forEach(l => {
        const po = m.cdfOver(tot, l);
        add('Corners', `+${fmtLine(l)} corners`, po, { k: 'cor', side: 'o', line: l }, cconf);
        add('Corners', `-${fmtLine(l)} corners`, 1 - po, { k: 'cor', side: 'u', line: l }, cconf);
      });
      const ph = m.nbPmf(ch, 14, 25), pa = m.nbPmf(ca, 14, 25);
      let more = 0, less = 0;
      for (let i = 0; i <= 25; i++) for (let j = 0; j <= 25; j++) { if (i > j) more += ph[i] * pa[j]; else if (i < j) less += ph[i] * pa[j]; }
      add('Corners', `Plus de corners pour ${H}`, more, { k: 'cor1x2', sel: '1' }, cconf);
      add('Corners', `Plus de corners pour ${A}`, less, { k: 'cor1x2', sel: '2' }, cconf);
      let kh = LS.kH * TH.kf * TA.ka, ka = LS.kA * TA.kf * TH.ka;
      if (derby) { kh *= 1.25; ka *= 1.25; }
      const refName = (mk && mk.ref) || ctx.refName;
      const rf = X && X.ok ? App.extras.referee(X, fx.lg, refName) : null;
      if (rf) {
        kh *= rf.factor; ka *= rf.factor;
        factors.push(`Arbitre : ${rf.name}${rf.avg !== null ? ` (${t.num(rf.avg, 1)} cartons par match sur ${rf.n} matchs)` : ' (peu connu)'}`);
        if (rf.factor > 1.12) tags.push('Arbitre sévère'); else if (rf.factor < 0.88) tags.push('Arbitre clément');
      }
      const kt = m.nbPmf(kh + ka, 12, 20);
      [1.5, 2.5, 3.5, 4.5, 5.5, 6.5].forEach(l => {
        const po = m.cdfOver(kt, l);
        add('Cartons', `+${fmtLine(l)} cartons`, po, { k: 'card', side: 'o', line: l }, cconf);
        add('Cartons', `-${fmtLine(l)} cartons`, 1 - po, { k: 'card', side: 'u', line: l }, cconf);
      });
      factors.push(`Corners attendus : ${t.num(ch, 1)} - ${t.num(ca, 1)} · cartons attendus : ${t.num(kh + ka, 1)}`);
    }

    // Buteurs (+ anciens joueurs face à leur ancien club)
    const scorerInfo = [];
    const revenants = [];
    const keyPlayers = { h: [], a: [] }; // joueurs clés (≥ 30 % des buts) : surveillés dans la composition officielle
    // Revenants complets (Transfermarkt + effectif actuel) : buts et passes contre l'ancien club
    const tmRev = { h: [], a: [] };
    if (X && X.ok && X.tm) {
      tmRev.h = App.extras.revenants(X, fx.h.id, fx.a.id, ctx.rosters && ctx.rosters[fx.h.id]);
      tmRev.a = App.extras.revenants(X, fx.a.id, fx.h.id, ctx.rosters && ctx.rosters[fx.a.id]);
      [['h', fx.h, fx.a], ['a', fx.a, fx.h]].forEach(([s, team, opp]) => tmRev[s].forEach(r => {
        const dec = r.goals + r.assists;
        r.decisive = dec >= 2 || (dec >= 1 && r.apps <= 3);
        revenants.push(r.apps
          ? `${r.name} (${team.short}) retrouve ${opp.short}, son ancien club : ${r.apps} match${r.apps > 1 ? 's' : ''} contre eux, ${r.goals} but${r.goals > 1 ? 's' : ''}, ${r.assists} passe${r.assists > 1 ? 's' : ''} décisive${r.assists > 1 ? 's' : ''}`
          : `${r.name} (${team.short}) retrouve ${opp.short}, son ancien club (jamais affronté jusqu'ici)`);
      }));
    }
    [['h', fx.h, LH, lh, fx.a], ['a', fx.a, LA, la, fx.h]].forEach(([s, team, L, lam, opp]) => {
      if (!L || !L.scorers[team.id]) return;
      const TG = Math.max(L.teamGoals[team.id] || 0, 1), TGp = L.teamGoalsPrev[team.id] || 0;
      const list = L.scorers[team.id].filter(x => x.g > 0);
      keyPlayers[s] = list.filter(sc => sc.g >= 3 && sc.g / TG >= 0.3).map(sc => ({ pid: sc.pid, pn: sc.pn, share: sc.g / TG }));
      // Revenants : buteur cette saison pour cette équipe, buteur avant pour l'adversaire du jour
      list.forEach(sc => {
        const car = global.career[sc.pid] || [];
        const tr = tmRev[s].find(r => App.extras.sameName(r.name, sc.pn));
        if (tr) { sc._rev = { vs: tr.goals, decisive: tr.decisive }; return; }
        const wasOpp = car.some(c => c.t === opp.id);
        if (wasOpp) {
          const vs = global.vsOld[sc.pid + '|' + opp.id] || 0;
          sc._rev = { vs };
          revenants.push(`${sc.pn} (${team.short}) retrouve ${opp.short}, son ancien club${vs ? ` : déjà ${vs} but${vs > 1 ? 's' : ''} contre eux` : ''}`);
        } else sc._rev = null;
      });
      // fiches de joueurs de la saison (poste, titularisations, buts, passes, tirs, blessure) : permettent de juger aussi les PASSES
      const RS = ctx.rosterStats && ctx.rosterStats[team.id];
      const fiche = sc => RS && RS.find(p => App.extras.sameName(p.n, sc.pn));
      const TGr = RS ? RS.reduce((a, p) => a + p.g, 0) : 0, TAr = RS ? RS.reduce((a, p) => a + p.a, 0) : 0, Mr = RS ? Math.max(1, ...RS.map(p => p.apps)) : 1;
      const TPen = list.reduce((a, x) => a + (x.pen || 0), 0), TPenP = list.reduce((a, x) => a + (x.penPrev || 0), 0);
      // Penaltys de CE match : l'équipe en obtient-elle souvent, l'adversaire en concède-t-il souvent ? (saison en cours, lissé vers
      // la moyenne du championnat sur 40 matchs fictifs ; borné de ×0,75 à ×1,4). Sans relevé des penaltys dans le championnat : ×1.
      const PN = L.pens, nT = (L.teamSeq[team.id] || []).length, nO = (L.teamSeq[opp.id] || []).length;
      let penF = 1, penTxt = '';
      if (PN && PN.n >= 10 && PN.avg > 0) {
        // un penalty est rare (≈ 1 match sur 10) : lissage fort (40 matchs fictifs), sinon 2 penaltys en 11 matchs suffiraient à doubler l'effet
        const rf = ((PN.for[team.id] || 0) + 40 * PN.avg) / (nT + 40) / PN.avg, ra = ((PN.ag[opp.id] || 0) + 40 * PN.avg) / (nO + 40) / PN.avg;
        penF = Math.min(1.4, Math.max(0.75, rf * ra));
        penTxt = `${team.short} a marqué ${pl0(PN.for[team.id] || 0, 'penalty')} en ${nT} matchs, ${opp.short} en a concédé ${PN.ag[opp.id] || 0} en ${nO} (moyenne du championnat : ${String((PN.avg * 10).toFixed(1)).replace('.', ',')} pour 10 matchs)`;
      }
      // Tireur officiel (Fantasy Premier League : ordre des tireurs désigné par le club), Premier League seulement
      const fplT = fplTakers(ctx.fpl, team.name);
      const cands = list.filter(sc => { const f = fiche(sc); return !(f && /^(out|injur|suspend)/.test(f.inj)); }).map(sc => {
        // part des buts de l'équipe, lissée vers 8 % (≈ 10 buts d'équipe fictifs) : 3 buts sur 10 en début de saison ne font
        // pas d'un milieu un buteur à 30 %. Contrôle 06-20/11 (76 paris buteurs réglés) : prévu 22 %, réel 13 % sans lissage.
        const K = 10, PRIOR = 0.08;
        let share = (sc.g + 0.5 * sc.gPrev + K * PRIOR) / (TG + 0.5 * TGp + K);
        let mod = 0.88;
        if (sc.since !== null && sc.since >= 6) mod *= 0.9;
        if (sc.hot >= 3) mod *= 1.08;
        if (sc._rev) mod *= sc._rev.decisive || sc._rev.vs ? 1.25 : 1.10;
        const f = fiche(sc);
        // titulaire ? (matchs joués - entrées en cours de match) / matchs de l'équipe ; un joueur rarement titulaire marque et passe moins
        const start = f ? (f.apps - f.sub) / Mr : null;
        if (f && start < 0.3) mod *= 0.7;
        const pOld = 1 - Math.exp(-lam * share * mod);
        // TIREUR DE PENALTY : un penalty marqué pèse comme un but de jeu dans la part du joueur, alors qu'il dépend de la désignation
        // pour le tirer, pas de son jeu. On sépare donc buts de jeu (part lissée) et penalty (≈ 0,24 penalty marqué par équipe et par match
        // × part des penalties de l'équipe tirés par ce joueur). Appliqué seulement aux TIREURS DÉSIGNÉS (au moins 2 penaltys marqués et 60 % de ceux
        // de l'équipe) : contrôle sur 732 buteurs réglés (19-24/11), prévu 25,9 % sans correction, 32,5 % avec, réel 32,7 % ; pour les autres joueurs
        // la correction ne changeait rien (ou surestimait : 19,3 % prévu pour 15,0 % réel), donc on garde l'ancien calcul.
        // Tireur désigné : (1) au moins 2 penaltys marqués et 60 % de ceux de l'équipe cette saison (règle mesurée) ; (2) même règle
        // en comptant aussi la saison passée (dans le même club) ; (3) premier tireur officiel en Premier League (FPL).
        const fo = fplT && fplT.find(x => App.extras.sameName(x.n, sc.pn));
        const pen2 = (sc.pen || 0) + (sc.penPrev || 0), T2 = TPen + TPenP;
        const taker1 = TPen >= 2 && (sc.pen || 0) >= 2 && sc.pen / TPen >= 0.6;
        const taker = taker1 || (pen2 >= 2 && T2 >= 2 && pen2 / T2 >= 0.6 && (sc.pen || 0) / Math.max(TPen, 1) >= 0.5) || (fo && fo.o === 1);
        let p = pOld;
        if (taker) {
          // 0,24 : mesuré sur les tireurs de la règle (1), dont les équipes obtiennent plus de penaltys que la moyenne. Pour les tireurs
          // reconnus autrement (saison passée, tireur officiel), base prudente de 0,15 (≈ penaltys marqués par équipe et par match en Europe).
          const lamPen = (taker1 ? 0.24 : 0.15) * penF;
          let tk = ((sc.pen || 0) + 0.5 * (sc.penPrev || 0) + 0.3) / (TPen + 0.5 * TPenP + 0.6);
          if (fo && fo.o === 1) tk = Math.max(tk, 0.85); // premier tireur officiel : tire ≈ 85 % des penaltys de son équipe
          const shareNP = (Math.max(0, sc.g - (sc.pen || 0)) + 0.5 * sc.gPrev + K * PRIOR) / (Math.max(TG - TPen, 0) + 0.5 * TGp + K);
          p = 1 - Math.exp(-(Math.max(0, lam - lamPen) * shareNP * mod + lamPen * tk * 0.95));
        }
        // passes décisives : part des passes de l'équipe (lissée vers 6 %), ≈ 0,7 passe par but ; décisif = marquer OU passer
        let pd = null;
        if (f && TAr >= 3) {
          const ratio = Math.min(0.95, Math.max(0.5, TAr / Math.max(TGr, 1)));
          const shareA = (f.a + 10 * 0.06) / (TAr + 10);
          pd = 1 - Math.exp(-(-Math.log(1 - p) + lam * ratio * shareA * 0.88 * (f && start < 0.3 ? 0.7 : 1)));
        }
        return { sc, p, pOld, share, f, start, pd, taker, fo };
      }).sort((a, b) => b.p - a.p);
      const top = cands.slice(0, 3);
      cands.filter(c => c.sc._rev && !top.includes(c)).forEach(c => top.push(c));
      const tireur = cands.find(c => c.taker);
      if (tireur) factors.push(`${tireur.sc.pn} tire les penaltys de ${team.short}${tireur.fo && tireur.fo.o === 1 ? ' (tireur officiel)' : ''} : ${pl0(tireur.sc.pen || 0, 'penalty')} marqué${(tireur.sc.pen || 0) > 1 ? 's' : ''} cette saison sur ${TPen}${tireur.sc.penPrev ? `, ${tireur.sc.penPrev} la saison passée` : ''}${penTxt ? `. ${penTxt}` : ''}${penF >= 1.12 ? ' : match à penaltys, sa chance de marquer monte' : penF <= 0.9 ? ' : peu de penaltys à attendre' : ''}`);
      top.forEach(({ sc, p, pOld, share, f, start, pd, taker }) => {
        const notes = [];
        if (sc._rev) notes.push(sc._rev.decisive ? 'Revenant décisif' : 'Revenant');
        if (sc.hot >= 3) notes.push('En série');
        if (f && f.inj) notes.push('Incertain');
        if (f && start < 0.3) notes.push('Rarement titulaire');
        if (taker) notes.push('Tireur de penalty');
        const bt = add('Buteur', `${sc.pn} marque`, p, { k: 'scorer', pid: sc.pid, pn: sc.pn }, conf * 0.75, notes);
        if (bt) bt.pOld = +m.temper(pOld).toFixed(4); // ancienne valeur (sans la gestion des penaltys) : pour mesurer ce que la correction change
        // fiche détaillée du joueur + chance d'être décisif (but OU passe) : moyenne du modèle buts+passes et de la courbe mesurée sur 753 pronos réels
        if (bt && f) bt.prof = { pos: f.pos, apps: f.apps, start: Math.round(f.apps - f.sub), g: f.g, a: f.a, sh: f.sh, sot: f.sot, y: f.y, inj: f.inj || '', pd: pd == null ? null : +pd.toFixed(4) };
        scorerInfo.push({ team: team.short, name: sc.pn, g: sc.g, rank: sc.rank, share, since: sc.since, hot: sc.hot, rev: !!sc._rev });
      });
      // Dépendance au meilleur buteur
      if (list[0] && list[0].g >= 4 && list[0].g / TG >= 0.4) factors.push(`${team.short} dépend beaucoup de ${list[0].pn} (${Math.round(list[0].g / TG * 100)} % des buts)`);
      if (list[0] && list[0].since >= 5) factors.push(`${list[0].pn} (${team.short}) n'a plus marqué depuis ${list[0].since} matchs`);
    });
    revenants.forEach(r => factors.push(r));
    if (revenants.length) tags.push([...tmRev.h, ...tmRev.a].some(r => r.decisive) ? 'Revenant décisif' : 'Revenant');

    // Favori et fragilité (pour les « matchs pièges »)
    const favSide = p1 >= p2 ? 'h' : 'a';
    const favWin = Math.max(p1, p2);
    let fragility = favSide === 'h' ? p2 : p1;
    if (tags.includes('Fatigue')) fragility += 0.03;
    if (tags.some(x => x.startsWith('Trou d\'air') && x.includes(sides[favSide].short))) fragility += 0.05;
    if (derby) fragility += 0.03;

    let dos = null;
    try { dos = buildDossier(fx, all, now, global, LH, LA, TH, TA); } catch (e) { console.warn('Dossier du match', e); }
    return {
      dossier: dos,
      match: fx, sport: 'soccer', comp: lgCfg.name, compId: fx.lg, country: lgCfg.country, fem: !!lgCfg.fem,
      lh, la, fh: fhS, p1, pX, p2, conf, bets, market: marketInfo, pure, keyPlayers, factors, tags: [...new Set(tags)], scorers: scorerInfo,
      forms, standings: { h: TH && TH.row, a: TA && TA.row },
      ha: { h: TH && TH.home ? { rank: TH.home.rank, of: TH.home.of, pts: TH.home.pts, gp: TH.home.gp } : null,
        a: TA && TA.away ? { rank: TA.away.rank, of: TA.away.of, pts: TA.away.pts, gp: TA.away.gp } : null },
      poss: { h: TH && TH.poss ? Math.round(TH.poss) : null, a: TA && TA.poss ? Math.round(TA.poss) : null },
      fav: { side: favSide, name: sides[favSide].short, pWin: favWin, fragility, isFav: favWin >= 0.5 },
    };
  }

  // Trois issues exclusives. La correction de prudence se fait avant normalisation.
  function distribution(M) {
    const home = m.temper(sumM(M, (i, j) => i > j));
    const draw = m.temper(sumM(M, (i, j) => i === j));
    const away = m.temper(sumM(M, (i, j) => i < j));
    const total = home + draw + away;
    return { '1': home / total, X: draw / total, '2': away / total };
  }
  function outcomes(lh, la, fh, full, first) {
    const ft = distribution(full || scoreMatrix(lh, la));
    const ht = first || (fh > 0 && fh < 1 ? scoreMatrix(lh * fh, la * fh, 0, 8) : null);
    return { '1x2': ft, ht1x2: ht ? distribution(ht) : null,
      dc: { '1X': ft['1'] + ft.X, X2: ft.X + ft['2'], '12': ft['1'] + ft['2'] } };
  }

  /* ---------- Résultat d'un pari (historique) ---------- */
  function settle(s, x) {
    if (!x || x.st !== 'post') return null;
    const hg = x.h.g, ag = x.a.g;
    const needHT = ['ht1x2', 'htot', 'bothHalves', 'htft'].includes(s.k);
    if (needHT && !x.detailsOk) return 'void';
    const h1 = x.h.g1, a1 = x.a.g1, h2 = hg - (h1 || 0), a2 = ag - (a1 || 0);
    const r = (i, j) => i > j ? '1' : i === j ? 'X' : '2';
    const over = (v) => s.side === 'o' ? v > s.line : v < s.line;
    switch (s.k) {
      case '1x2': return r(hg, ag) === s.sel;
      case 'dc': return s.sel.includes(r(hg, ag));
      case 'tot': return over(hg + ag);
      case 'team': return over(s.who === 'h' ? hg : ag);
      case 'btts': return (hg > 0 && ag > 0) === s.sel;
      case 'nil': return s.who === 'h' ? hg > ag && ag === 0 : ag > hg && hg === 0;
      case 'hcp': return (s.who === 'h' ? hg - ag : ag - hg) + s.line > 0;
      case 'cs': return hg === s.h && ag === s.a;
      case 'ht1x2': return r(h1, a1) === s.sel;
      case 'htot': return over(s.half === 1 ? h1 + a1 : h2 + a2);
      case 'bothHalves': return h1 + a1 > 0 && h2 + a2 > 0;
      case 'htft': return r(h1, a1) + '/' + r(hg, ag) === s.sel;
      case 'cor': if (!x.hasStats) return 'void'; return over(x.h.cor + x.a.cor);
      case 'cor1x2': if (!x.hasStats) return 'void'; return s.sel === '1' ? x.h.cor > x.a.cor : x.a.cor > x.h.cor;
      case 'card': if (!x.hasStats && !x.cards.length) return 'void'; return over(x.h.cards + x.a.cards);
      case 'scorer': return x.goals.some(g => !g.og && g.pid === s.pid);
    }
    return null;
  }

  return { buildLeague, buildGlobal, analyzeMatch, settle, scoreMatrix, outcomes, XGW: 0.5, MKW: 0.7 }; // poids xG et bookmakers : backtest 6 semaines ; MKW revérifié le 25/11/2026 sur 356 matchs rejoués (28 jours) : 0,7 quasi optimal (1N2 0,9346 contre 0,9339 au mieux, +2,5 buts optimal à 0,6-0,7)
})();
