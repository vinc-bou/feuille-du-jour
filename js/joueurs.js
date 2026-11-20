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
    const out = [], hurt = [];
    pl.forEach(p => {
      const s = p.s, app = s.appearances || 0; if (app < 2 || p.pos === 'G') return;
      if (p.inj.length) { hurt.push(`${p.n} (${p.inj[0]})`); return; }
      const pr = PRIOR[p.pos] || PRIOR.M, K = 3;
      const r = x => ((s[x.k] || 0) + pr[x.p] * K) / (app + K);
      const gR = r({ k: 'totalGoals', p: 'g' }), aR = r({ k: 'goalAssists', p: 'a' }), shR = r({ k: 'totalShots', p: 'sh' }), sotR = r({ k: 'shotsOnTarget', p: 'sot' });
      const starts = Math.max(0, app - (s.subIns || 0)), pStart = starts / Math.max(app, games * 0.8);
      const play = clamp(pStart, 0, 1) + clamp(1 - pStart, 0, 1) * 0.3; // remplaçant : ~30 % du temps de jeu
      const mSh = shR * fS * play, mSot = sotR * fS * play;
      out.push({ n: p.n, pos: p.pos, app, starts, g: s.totalGoals || 0, as: s.goalAssists || 0, sh: s.totalShots || 0, sot: s.shotsOnTarget || 0, pStart,
        pG: T(1 - Math.exp(-gR * fG * play)), pD: T(1 - Math.exp(-(gR + aR) * fG * play)),
        pSot: T(1 - Math.exp(-mSot)), pSh2: T(1 - Math.exp(-mSh) * (1 + mSh)) });
    });
    out.sort((x, y) => y.pSh2 + y.pG - x.pSh2 - x.pG);
    return { team: t.short, list: out.slice(0, 6), hurt: hurt.slice(0, 6), fG };
  }
  function soccerHtml(a, S) {
    const tbl = s => !s ? '' : `<h5>${esc(App.fr.team(s.team))}</h5>
      <table class="mini jt"><tr><th>Joueur</th><th class="n">Buteur</th><th class="n">Décisif</th><th class="n">1 tir cadré</th><th class="n">2 tirs ou +</th></tr>
      ${s.list.map(p => `<tr><td>${esc(p.n)} <span class="muted">${p.pos} · ${p.g} b, ${p.as} pd, ${n1(p.sh / p.app)} tirs/m${p.pStart < 0.6 ? ' · souvent remplaçant' : ''}</span></td><td class="n">${cell(p.pG)}</td><td class="n">${cell(p.pD)}</td><td class="n">${cell(p.pSot)}</td><td class="n">${cell(p.pSh2)}</td></tr>`).join('')}</table>
      ${s.hurt.length ? `<p class="muted">Blessés selon ESPN : ${esc(s.hurt.join(', '))}.</p>` : ''}`;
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
      const games = evs.filter(e => +e.stats[iM] > 0 && date(e) < a.match.ts).sort((u, v) => date(v) - date(u)).slice(0, 10)
        .map(e => ({ min: +e.stats[iM], pts: +e.stats[iP], reb: +e.stats[iR], ast: +e.stats[iA], tpm: +(String(e.stats[i3] || '0').split('-')[0]) }));
      if (games.length < 4) return null;
      const avg = (l, kk) => l.reduce((s, z) => s + z[kk], 0) / l.length;
      const m10 = avg(games, 'min'), m5 = avg(games.slice(0, 5), 'min');
      if (m10 < 16) return null;
      const pm = clamp(0.6 * m5 + 0.4 * m10, 0, 44) * (b2b ? 0.95 : 1);
      const proj = kk => avg(games, kk) / m10 * pm * (kk === 'pts' ? f : 1);
      const prop = kk => {
        const pr = proj(kk), vals = games.map(z => kk === 'pra' ? z.pts + z.reb + z.ast : z[kk]);
        const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
        const sd = Math.max(Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length), 0.25 * pr, 1);
        const line = Math.floor(pr) - 0.5 < 0.5 ? 0.5 : Math.floor(pr) - 0.5;
        const z = (pr - line) / sd, pN = 0.5 * (1 + erf(z / Math.SQRT2));
        const hit = vals.filter(v => v > line).length;
        return { pr, line, hit, n: vals.length, p: T(clamp(0.65 * pN + 0.35 * (hit + 1) / (vals.length + 2), 0.02, 0.98)) }; // calcul + réussite réelle
      };
      const pra = { pr: proj('pts') + proj('reb') + proj('ast') };
      const P = { pts: prop('pts'), reb: prop('reb'), ast: prop('ast'), tpm: prop('tpm') };
      const vals = games.map(z => z.pts + z.reb + z.ast), line = Math.floor(pra.pr) - 0.5;
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length, sd = Math.max(Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length), 0.2 * pra.pr);
      const hitP = vals.filter(v => v > line).length;
      P.pra = { pr: pra.pr, line, hit: hitP, n: vals.length, p: T(clamp(0.65 * 0.5 * (1 + erf((pra.pr - line) / sd / Math.SQRT2)) + 0.35 * (hitP + 1) / (vals.length + 2), 0.02, 0.98)) };
      return { n: x.displayName, pos: (x.position && x.position.abbreviation) || '', doubt: st || '', m10, m5, pm, P };
    }));
    const ok = players.filter(p => p && !p.out).sort((u, v) => v.pm - u.pm).slice(0, 8);
    return { team: t.short, list: ok, out: players.filter(p => p && p.out).map(p => p.n), f, b2b };
  }
  function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
    return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); }
  function nbaHtml(a, S) {
    const c = q => q ? `plus de ${n1(q.line)} : <b>${pct(q.p)}</b> <span class="muted">(${q.hit}/${q.n} réussis, proj. ${n1(q.pr)}, ≥ ${od(minOdd(q.p))})</span>` : '';
    const tbl = s => !s ? '' : `<h5>${esc(App.fr.team(s.team))}${s.b2b ? ' · 2e match en 2 soirs : minutes −5 %' : ''}${Math.abs(s.f - 1) >= 0.02 ? ` · production ×${n1(s.f)} (points attendus ce soir face à sa moyenne)` : ''}</h5>
      <table class="mini jt"><tr><th>Joueur</th><th>Points</th><th>Rebonds</th><th>Passes</th><th>Pts+Reb+Pas</th><th>3 points</th></tr>
      ${s.list.map(p => `<tr><td>${esc(p.n)} <span class="muted">${esc(p.pos)} · ${n1(p.pm)} min proj. (${n1(p.m5)} sur 5, ${n1(p.m10)} sur 10)${p.doubt ? ' · ' + esc(p.doubt) : ''}</span></td><td>${c(p.P.pts)}</td><td>${c(p.P.reb)}</td><td>${c(p.P.ast)}</td><td>${c(p.P.pra)}</td><td>${c(p.P.tpm)}</td></tr>`).join('')}</table>
      ${s.out.length ? `<p class="muted">Forfaits : ${esc(s.out.join(', '))}.</p>` : ''}`;
    return `<h4>Joueurs : minutes et lignes</h4>
      <p class="muted">Sur les 10 derniers matchs joués de chaque joueur : minutes projetées (les 5 derniers comptent plus), production par minute, et le vrai taux de réussite sur la ligne (ex. 7/10) ; la chance affichée mélange les deux (65 % calcul, 35 % réussite réelle). Compare la ligne Winamax : si elle est différente, la chance change. Prolongation incluse (règle Winamax).</p>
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
