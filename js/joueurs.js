/* Modèle joueurs (cerveau É4, phase 4) — chargé à l'ouverture de la fiche d'un match (pas de requêtes en masse).
   Foot : effectif ESPN avec stats de la saison (matchs, entrées en jeu, buts, passes, tirs, tirs cadrés, blessures).
     Taux par match lissés vers une moyenne du poste (peu de matchs = prudence), × chance d'être titulaire,
     × rapport entre les buts attendus aujourd'hui et la moyenne de l'équipe. -> buteur, décisif, 1 tir cadré, 2 tirs.
   NBA : 10 derniers matchs de chaque joueur (journal ESPN). Minutes projetées (5 derniers pondérés), production par
     minute, ajustée par les points attendus de l'équipe ce soir face à sa moyenne ; taux de réussite réel sur la ligne.
   Règle Winamax (É1) : joueur qui ne joue pas = pari remboursé. Pas de cote joueur relevée : « prends à partir de X ». */
(function () {
  const BASE = 'https://site.api.espn.com/apis/site/v2/sports';
  const pct = p => Math.round(p * 100) + ' %';
  const od = x => x.toFixed(2).replace('.', ',');
  const n1 = x => (Math.round(x * 10) / 10).toString().replace('.', ',');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const T = p => App.m && App.m.temper ? App.m.temper(p, 0.85) : p;
  const mem = {};
  async function getJ(url, ttl = 6 * 3600e3) {
    if (mem[url]) return mem[url];
    const k = 'jr|' + url;
    try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && Date.now() - c.t < ttl) return (mem[url] = c.d); } catch (e) { /* pas de cache */ }
    let j = null;
    try { const r = await fetch(url); if (r.ok) j = await r.json(); } catch (e) { /* essai par le relais */ }
    if (!j && url.startsWith('https://site.api.espn.com')) {
      try { const r = await fetch('/api/espn?u=' + encodeURIComponent(url.slice('https://site.api.espn.com'.length))); if (r.ok) j = await r.json(); } catch (e) { /* indisponible */ }
    }
    if (j) mem[url] = j;
    return j;
  }
  const store = (url, d) => { try { localStorage.setItem('jr|' + url, JSON.stringify({ t: Date.now(), d })); } catch (e) { /* plein */ } };
  // marge de sécurité d'un pari joueur : plus large que pour un résultat (minutes, rôle, compo)
  const minOdd = (p, rel = 1) => (1 / p) * (1 + 0.12 * rel);
  const cell = p => p >= 0.03 ? `${pct(p)}<span class="mo">≥ ${od(minOdd(p))}</span>` : '<span class="muted">—</span>';

  /* ---------- Foot ---------- */
  const PRIOR = { F: { g: 0.3, a: 0.1, sh: 2.2, sot: 0.85 }, M: { g: 0.12, a: 0.12, sh: 1.2, sot: 0.4 }, D: { g: 0.04, a: 0.05, sh: 0.5, sot: 0.15 }, G: { g: 0, a: 0, sh: 0, sot: 0 } };
  const flat = a => { const o = {}; (((a.statistics || {}).splits || {}).categories || []).forEach(c => (c.stats || []).forEach(s => { o[s.name] = +s.value || 0; })); return o; };
  async function soccerSide(a, k) {
    const t = a.match[k]; if (!t || !/^\d+$/.test(String(t.id))) return null;
    const url = `${BASE}/soccer/${a.match.lg}/teams/${t.id}/roster`;
    const j = await getJ(url, 12 * 3600e3); if (!j || !j.athletes) return null;
    const pl = j.athletes.map(x => ({ n: x.displayName, pos: (x.position && x.position.abbreviation) || 'M', inj: (x.injuries || []).map(i => i.status || i.type || 'blessé'), s: flat(x) }));
    store(url, { athletes: j.athletes.map(x => ({ displayName: x.displayName, position: x.position && { abbreviation: x.position.abbreviation }, injuries: (x.injuries || []).map(i => ({ status: i.status })), statistics: x.statistics })) });
    const games = Math.max(1, ...pl.map(p => p.s.appearances || 0));
    const gpm = Math.max(0.4, pl.reduce((s, p) => s + (p.s.totalGoals || 0), 0) / games);
    const lam = k === 'h' ? ((a.compo && a.compo.lh) || a.lh) : ((a.compo && a.compo.la) || a.la);
    const fG = clamp(lam / gpm, 0.5, 2), fS = Math.pow(clamp(lam / gpm, 0.6, 1.6), 0.7);
    const out = [], hurt = [], gone = [];
    const CP = (a.compo && a.compo.players) || {};
    const stOf = n => { const k = Object.keys(CP).find(x => App.extras && App.extras.sameName ? App.extras.sameName(x, n) : x === n); return k ? CP[k] : ''; };
    pl.forEach(p => {
      const s = p.s, app = s.appearances || 0; if (app < 2 || p.pos === 'G') return;
      const share = Math.max(0, app - (s.subIns || 0)) / games;
      if (p.inj.length) { hurt.push(`${p.n} (${p.inj[0]})`); if (share >= 0.4) gone.push({ n: p.n, pos: p.pos, share, att: ((s.totalShots || 0) + 3 * (s.totalGoals || 0) + 2 * (s.goalAssists || 0)) / app }); return; }
      const st = stOf(p.n);
      if (st === 'Absent') { if (share >= 0.4) gone.push({ n: p.n, pos: p.pos, share, att: ((s.totalShots || 0) + 3 * (s.totalGoals || 0) + 2 * (s.goalAssists || 0)) / app }); hurt.push(`${p.n} (absent selon ${a.compo && a.compo.src === 'actu' ? 'l’actualité' : 'la compo'})`); return; }
      const pr = PRIOR[p.pos] || PRIOR.M, K = 3;
      const r = x => ((s[x.k] || 0) + pr[x.p] * K) / (app + K);
      const gR = r({ k: 'totalGoals', p: 'g' }), aR = r({ k: 'goalAssists', p: 'a' }), shR = r({ k: 'totalShots', p: 'sh' }), sotR = r({ k: 'shotsOnTarget', p: 'sot' });
      const starts = Math.max(0, app - (s.subIns || 0));
      // compo connue : titulaire = joue sûrement ; remplaçant = n'entrera peut-être pas ; incertain = moitié moins de chances
      const pStart = st === 'Titulaire' ? 1 : st === 'Remplaçant' ? 0 : starts / Math.max(app, games * 0.8) * (st === 'Incertain' ? 0.5 : 1);
      const play = clamp(pStart, 0, 1) + clamp(1 - pStart, 0, 1) * 0.3; // remplaçant : ~30 % du temps de jeu
      const mSh = shR * fS * play, mSot = sotR * fS * play;
      out.push({ st, n: p.n, pos: p.pos, app, starts, g: s.totalGoals || 0, as: s.goalAssists || 0, sh: s.totalShots || 0, sot: s.shotsOnTarget || 0, pStart,
        pG: T(1 - Math.exp(-gR * fG * play)), pD: T(1 - Math.exp(-(gR + aR) * fG * play)),
        pSot: T(1 - Math.exp(-mSot)), pSh2: T(1 - Math.exp(-mSh) * (1 + mSh)) });
    });
    // remplaçant probable d'un titulaire absent : même poste, disponible ; compo connue = le titulaire du jour qui joue d'habitude le moins,
    // sinon le joueur du poste qui commence le plus de matchs sans être titulaire régulier
    const used = new Set(), reps = [];
    gone.sort((x, y) => y.share - x.share).slice(0, 3).forEach(g => {
      const pool = out.filter(p => p.pos === g.pos && !used.has(p.n));
      const sh = p => p.starts / games, att = p => (p.sh + 3 * p.g + 2 * p.as) / p.app;
      // ressemblance : même rôle offensif (tirs, buts, passes décisives par match) ; ESPN ne donne que D / M / A comme poste
      const fit = p => sh(p) - 0.35 * Math.abs(att(p) - g.att);
      const c = pool.filter(p => p.st === 'Titulaire').sort((x, y) => sh(x) - sh(y))[0] || pool.filter(p => p.st !== 'Remplaçant' && sh(p) < 0.55).sort((x, y) => fit(y) - fit(x))[0];
      if (c) { used.add(c.n); reps.push({ out: g.n, in: c.n, sure: c.st === 'Titulaire' }); }
    });
    out.sort((x, y) => y.pSh2 + y.pG - x.pSh2 - x.pG);
    return { team: t.short, list: out.slice(0, 6), hurt: hurt.slice(0, 6), fG, reps };
  }
  function soccerHtml(a, S) {
    const tbl = s => !s ? '' : `<h5>${esc(App.fr.team(s.team))}</h5>
      <table class="mini jt"><tr><th>Joueur</th><th class="n">Buteur</th><th class="n">Décisif</th><th class="n">1 tir cadré</th><th class="n">2 tirs ou +</th></tr>
      ${s.list.map(p => `<tr><td><span class="ent" data-ent="player" data-sp="soccer" data-n="${esc(p.n)}" data-team="${esc(s.team)}" title="Voir la fiche du joueur">${esc(p.n)}</span> <span class="muted">${p.pos} · ${p.g} b, ${p.as} pd, ${n1(p.sh / p.app)} tirs/m${p.st === 'Titulaire' ? ' · titulaire' : p.st === 'Remplaçant' ? ' · remplaçant' : p.st === 'Incertain' ? ' · incertain' : p.pStart < 0.6 ? ' · souvent remplaçant' : ''}</span></td><td class="n">${cell(p.pG)}</td><td class="n">${cell(p.pD)}</td><td class="n">${cell(p.pSot)}</td><td class="n">${cell(p.pSh2)}</td></tr>`).join('')}</table>
      ${s.hurt.length ? `<p class="muted">Absents ou blessés (retirés du tableau) : ${esc(s.hurt.join(', '))}.</p>` : ''}
      ${(s.reps || []).map(r => `<p class="jrep">❌ <b>${esc(r.out)}</b> → ${r.sure ? 'remplacé par' : 'remplaçant probable :'} <b>${esc(r.in)}</b> <button class="wal-play" data-repo="${esc(r.out)}" data-repi="${esc(r.in)}" data-rept="${esc(s.team)}">Comparer les profils</button></p>`).join('')}`;
    return `<h4>Joueurs : buteur, décisif, tirs</h4>
      <p class="muted">Chances calculées sur la saison de chaque joueur (lissées s’il a peu joué), ses chances d’être titulaire et les buts attendus de son équipe aujourd’hui (×${n1(S.h ? S.h.fG : 1)} / ×${n1(S.a ? S.a.fG : 1)} par rapport à sa moyenne). Sous chaque chance : la cote à partir de laquelle le pari vaut le coup. Joueur absent de la feuille de match = pari remboursé. Les remplaçants : attendre la compo officielle.</p>
      ${tbl(S.h)}${tbl(S.a)}`;
  }

  /* ---------- NBA ---------- */
  const IDX = (labels, k) => labels.indexOf(k);
  async function nbaSide(a, k) {
    const t = a.match[k]; if (!t || !/^\d+$/.test(String(t.id))) return null;
    const ro = await getJ(`${BASE}/basketball/nba/teams/${t.id}/roster`, 12 * 3600e3); if (!ro || !ro.athletes) return null;
    const D = a.dossier || {}, side = D[k] || {}, exp = D.exp || {};
    const f = side.r && side.r.pf && (k === 'h' ? exp.ph : exp.pa) ? clamp((k === 'h' ? exp.ph : exp.pa) / side.r.pf, 0.88, 1.12) : 1;
    const b2b = !!side.b2b;
    const players = await Promise.all(ro.athletes.slice(0, 17).map(async x => {
      const st = (x.injuries || [])[0] && ((x.injuries || [])[0].status || '');
      if (/out/i.test(st || '')) return { n: x.displayName, out: st };
      const g = await getJ(`https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${x.id}/gamelog`, 6 * 3600e3);
      if (!g || !g.labels) return null;
      const L = g.labels, iM = IDX(L, 'MIN'), iP = IDX(L, 'PTS'), iR = IDX(L, 'REB'), iA = IDX(L, 'AST'), i3 = IDX(L, '3PT');
      const evs = [];
      ((g.seasonTypes || [])[0] ? g.seasonTypes[0].categories || [] : []).forEach(c => (c.events || []).forEach(e => evs.push(e)));
      const date = e => Date.parse(((g.events || {})[e.eventId] || {}).gameDate || 0) || 0;
      const season = evs.filter(e => +e.stats[iM] > 0 && date(e) < a.match.ts).sort((u, v) => date(v) - date(u))
        .map(e => ({ min: +e.stats[iM], pts: +e.stats[iP], reb: +e.stats[iR], ast: +e.stats[iA], tpm: +(String(e.stats[i3] || '0').split('-')[0]) }));
      const games = season.slice(0, 10);
      if (games.length < 4) return null;
      const avg = (l, kk) => l.reduce((s, z) => s + z[kk], 0) / l.length;
      const m10 = avg(games, 'min'), m5 = avg(games.slice(0, 5), 'min');
      if (m10 < 16) return null;
      const pm = clamp(0.6 * m5 + 0.4 * m10, 0, 44) * (b2b ? 0.95 : 1);
      /* Validé sur 9 900 lignes réelles (8 au 24/11/2026, journaux ESPN) : production par minute = 40 % les 10 derniers matchs + 60 %
         la saison, écart type de la saison ×1,3 (au moins √projection ×1,1), puis recalibrage par statistique (ajusté sur la 1re moitié,
         vérifié sur la 2e : prévu = réel à ±1 point). Points et Pts+Reb+Pas : presque aucun avantage sur le hasard ; rebonds, passes et
         3 points : vrai signal. */
      const val = (z, kk) => kk === 'pra' ? z.pts + z.reb + z.ast : z[kk];
      const sMin = season.reduce((s2, z) => s2 + z.min, 0), gMin = games.reduce((s2, z) => s2 + z.min, 0);
      const proj = kk => (0.4 * games.reduce((s2, z) => s2 + val(z, kk), 0) / gMin + 0.6 * season.reduce((s2, z) => s2 + val(z, kk), 0) / sMin) * pm * (kk === 'pts' || kk === 'pra' ? f : 1);
      const CAL = { pts: [0.6, 0.02], reb: [0.7, 0.04], ast: [0.85, 0.12], tpm: [1.2, -0.18], pra: [0.4, 0.04] };
      const prop = kk => {
        const pr = proj(kk), vals = games.map(z => val(z, kk)), sv = season.map(z => val(z, kk));
        const mean = sv.reduce((s2, v) => s2 + v, 0) / sv.length;
        const sd = Math.max(1.3 * Math.sqrt(sv.reduce((s2, v) => s2 + (v - mean) ** 2, 0) / sv.length), 1.1 * Math.sqrt(Math.max(pr, 0.1)), 1);
        const line = Math.floor(pr) - 0.5 < 0.5 ? 0.5 : Math.floor(pr) - 0.5;
        const pN = 0.5 * (1 + erf((pr - line) / sd / Math.SQRT2)), hit = vals.filter(v => v > line).length;
        const p0 = clamp(0.65 * pN + 0.35 * (hit + 1) / (vals.length + 2), 0.03, 0.97), [ca, cb] = CAL[kk];
        return { pr, line, hit, n: vals.length, p: clamp(1 / (1 + Math.exp(-(ca * Math.log(p0 / (1 - p0)) + cb))), 0.02, 0.95), weak: kk === 'pts' || kk === 'pra' };
      };
      const P = { pts: prop('pts'), reb: prop('reb'), ast: prop('ast'), tpm: prop('tpm'), pra: prop('pra') };
      return { n: x.displayName, pos: (x.position && x.position.abbreviation) || '', doubt: st || '', m10, m5, pm, P };
    }));
    const ok = players.filter(p => p && !p.out).sort((u, v) => v.pm - u.pm).slice(0, 8);
    return { team: t.short, list: ok, out: players.filter(p => p && p.out).map(p => p.n), f, b2b };
  }
  function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
    return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); }
  function nbaHtml(a, S) {
    // une case = la ligne, la chance (couleur selon le niveau), puis réussite récente et cote minimum en petit
    const lvl = p => p >= 0.65 ? 'hi' : p >= 0.57 ? 'md' : 'lo';
    const c = q => q ? `<div class="jc ${q.weak ? 'weak' : ''}" title="${q.weak ? 'Peu prévisible : mesuré presque au niveau du hasard. ' : ''}Projection ${n1(q.pr)}"><span class="jl num">+${n1(q.line)}</span><span class="jp num ${lvl(q.p)}">${pct(q.p)}</span><small class="num">${q.hit}/${q.n} · cote ≥ ${od(minOdd(q.p))}</small></div>` : '<span class="muted">–</span>';
    const tbl = s => !s ? '' : `<div class="jth"><b>${esc(App.fr.team(s.team))}</b>${s.b2b ? '<span class="jtag">2e match en 2 soirs · minutes −5 %</span>' : ''}${Math.abs(s.f - 1) >= 0.02 ? `<span class="jtag">production ×${n1(s.f)} ce soir</span>` : ''}</div>
      <table class="mini jt"><thead><tr><th>Joueur</th><th>Points</th><th>Rebonds</th><th>Passes</th><th>Pts+Reb+Pas</th><th>3 points</th></tr></thead><tbody>
      ${s.list.map(p => `<tr><td class="jn"><span class="ent" data-ent="player" data-sp="basket" data-lg="nba" data-n="${esc(p.n)}" title="Voir la fiche du joueur">${esc(p.n)}</span><small title="${n1(p.m5)} min sur les 5 derniers matchs, ${n1(p.m10)} sur 10">${esc(p.pos)} · ${n1(p.pm)} min${p.doubt ? ` · <span class="jdoubt">${esc(p.doubt)}</span>` : ''}</small></td><td>${c(p.P.pts)}</td><td>${c(p.P.reb)}</td><td>${c(p.P.ast)}</td><td>${c(p.P.pra)}</td><td>${c(p.P.tpm)}</td></tr>`).join('')}</tbody></table>
      ${s.out.length ? `<p class="muted" style="font-size:12.5px">Forfaits : ${esc(s.out.join(', '))}.</p>` : ''}`;
    return `<h4>Joueurs : lignes du soir</h4>
      <p class="muted" style="font-size:13px">Chaque case : la ligne, la chance qu’elle passe (<span class="jp hi">vert</span> = solide, <span class="jp md">or</span> = correct, gris = proche du hasard), la réussite sur les 10 derniers matchs et la cote Winamax minimum. Prolongation incluse.</p>
      <details class="jmore"><summary>Comment c’est calculé</summary><p class="muted">Minutes projetées (les 5 derniers matchs comptent plus), production par minute (10 derniers matchs + saison), vrai taux de réussite sur la ligne, puis recalibrage mesuré sur 9 900 lignes réelles : la chance affichée correspond à la réussite réelle à ±1 point. Rebonds, passes et 3 points sont les plus prévisibles ; points et Pts+Reb+Pas restent proches du hasard (lignes Winamax souvent justes). Si la ligne Winamax est différente, la chance change.</p></details>
      ${tbl(S.h)}${tbl(S.a)}`;
  }

  async function fill(a) {
    const id = a.match.id;
    const el = () => document.querySelector(`.joueurs[data-jm="${CSS.escape(String(id))}"]`);
    try {
      let html = '';
      if (a.sport === 'soccer') { const [h, w] = await Promise.all([soccerSide(a, 'h'), soccerSide(a, 'a')]); if (h || w) html = soccerHtml(a, { h, a: w }); }
      else if (a.sport === 'basket' && String(a.match.lg) === 'nba') { const [h, w] = await Promise.all([nbaSide(a, 'h'), nbaSide(a, 'a')]); if (h || w) html = nbaHtml(a, { h, a: w }); }
      const e = el(); if (e) e.innerHTML = html || '<p class="muted">Statistiques des joueurs indisponibles pour ce match.</p>';
    } catch (err) { console.warn('Joueurs', err); const e = el(); if (e) e.innerHTML = '<p class="muted">Statistiques des joueurs indisponibles.</p>'; }
  }
  function html(a) {
    if (!a || !a.match || !(a.sport === 'soccer' || (a.sport === 'basket' && String(a.match.lg) === 'nba'))) return '';
    setTimeout(() => fill(a), 0);
    return `<div class="joueurs" data-jm="${esc(a.match.id)}"><p class="muted">Chargement des statistiques des joueurs…</p></div>`;
  }
  App.joueurs = { html, soccerSide, nbaSide };
})();
