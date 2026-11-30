/* NHL : matchs à venir et pronos joueurs (buteur, au moins 1 point, 2 et 3 tirs ou plus) intégrés à l'analyse du jour,
   pour qu'ils apparaissent dans la Sélection, l'accueil, l'onglet Décisifs et l'analyse du match.
   Chances : modèle validé sur 11 544 matchs-joueur de la saison (Worker /api/nhl/props, ou serveur local).
   Règlement : feuille de match officielle de la NHL (/api/nhl/boxscore) ; joueur absent de la feuille = pari remboursé. */
App.nhl = (() => {
  const LOGO = ab => `https://assets.nhle.com/logos/nhl/svg/${ab}_light.svg`;
  const PAR = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
  const getJ = async u => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  const KIND = {
    goal: { k: 'g', min: 1, group: 'Buteur NHL', lab: n => `${n} marque` },
    point: { k: 'p', min: 1, group: 'Points NHL', lab: n => `${n} : au moins 1 point (but ou passe)` },
    s2: { k: 's', min: 2, group: 'Tirs NHL', lab: n => `${n} : 2 tirs cadrés ou plus` },
    s3: { k: 's', min: 3, group: 'Tirs NHL', lab: n => `${n} : 3 tirs cadrés ou plus` },
  };

  // analyses NHL des matchs de la fenêtre (W.start -> W.end)
  async function analyses(W) {
    const days = new Set([PAR.format(new Date(W.start)), PAR.format(new Date(W.end - 1)), PAR.format(new Date(W.start + 86400e3))]);
    const games = (await Promise.all([...days].map(d => getJ(`/api/nhl/matches?date=${d}`).then(j => j.matches || []).catch(() => [])))).flat();
    const seen = new Set();
    const list = games.filter(g => { const ts = Date.parse(g.date); if (seen.has(g.id) || !(ts >= W.start && ts < W.end) || !['FUT', 'PRE'].includes(g.status)) return false; seen.add(g.id); return true; });
    const out = [];
    await Promise.all(list.map(async g => {
      if (!g.home.abbrev || !g.away.abbrev) return;
      const P = await getJ(`/api/nhl/props?h=${g.home.abbrev}&a=${g.away.abbrev}`).catch(() => null);
      if (!P) return;
      const side = (t, ab) => ({ id: ab, name: t.name, short: t.name, abbr: ab, logo: LOGO(ab) });
      const a = {
        sport: 'hockey', comp: 'NHL', compId: 'nhl', country: 'Amérique du Nord', conf: 0.8, analysisType: 'nhl',
        match: { id: String(g.id), sp: 'hockey', lg: 'nhl', src: 'nhl', ts: Date.parse(g.date), st: 'pre', h: side(g.home, g.home.abbrev), a: side(g.away, g.away.abbrev) },
        nhl: P, bets: [], tags: [], factors: [],
      };
      for (const [list2, team] of [[P.home, g.home.name], [P.away, g.away.name]]) {
        list2.slice(0, 8).forEach(p => {
          Object.entries(KIND).forEach(([key, K]) => {
            const pr = p[key]; if (!(pr > 0.12 && pr < 0.97)) return;
            a.bets.push({ group: K.group, label: K.lab(p.n), p: pr, conf: 0.8, notes: [], settle: { k: 'nhlp', stat: K.k, min: K.min, pid: p.id, pn: p.n },
              prof: { team, pos: p.pos, gp: p.gp, g: p.g, a: p.a, pts: p.pts, sh: p.sh, toi: p.toi, img: p.img } });
          });
        });
      }
      a.factors.push(`Pronos joueurs : saison de chaque joueur lissée vers la saison passée, défense adverse, recalibrage mesuré sur 11 544 matchs-joueur de cette saison.`);
      out.push(a);
    }));
    return out;
  }

  // règlement d'un pari joueur NHL
  const box = new Map();
  async function settle(b) {
    const id = b.ref && b.ref.id; if (!id) return null;
    let hit = box.get(id);
    if (!hit || Date.now() - hit.t > 120e3) { hit = { t: Date.now(), j: await getJ(`/api/nhl/boxscore?id=${id}`).catch(() => null) }; box.set(id, hit); }
    const j = hit.j; if (!j) return Date.now() - b.ts > 3 * 86400e3 ? 'void' : null;
    if (!['OFF', 'FINAL'].includes(j.status)) return null;
    const me = (j.skaters || []).find(x => String(x.id) === String(b.settle.pid));
    if (!me) return 'void'; // pas sur la feuille de match : remboursé
    const v = b.settle.stat === 'g' ? me.goals : b.settle.stat === 'p' ? (me.goals || 0) + (me.assists || 0) : me.shotsOnGoal;
    return (v || 0) >= b.settle.min;
  }

  // tableau des joueurs dans l'analyse du match
  function html(a) {
    if (!a || a.sport !== 'hockey' || !a.nhl) return '';
    const pct = p => Math.round(p * 100) + ' %', odd = p => (1 / p).toFixed(2).replace('.', ',');
    const esc = App.t.esc;
    const tbl = (team, list) => `<h5>${esc(team)}</h5><div class="ftab"><table class="mini"><tr><th>Joueur</th><th>Saison</th><th class="n">Buteur</th><th class="n">1 point</th><th class="n">2 tirs +</th><th class="n">3 tirs +</th></tr>
      ${list.map(p => `<tr><td>${p.img ? `<img class="fimg ph" src="${esc(p.img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span class="ent" data-ent="player" data-sp="hockey" data-lg="nhl" data-n="${esc(p.n)}">${esc(p.n)}</span> <span class="muted">${esc(p.pos)}</span></td>
        <td class="muted">${p.gp} m · ${p.g} b · ${p.pts} pts · ${p.sh} tirs · ${p.toi} min</td>${['goal', 'point', 's2', 's3'].map(k => `<td class="n"><b>${pct(p[k])}</b> <span class="muted">≥ ${odd(p[k])}</span></td>`).join('')}</tr>`).join('')}</table></div>`;
    return `<h4>Joueurs : buteur, points, tirs</h4><p class="muted">Chances calculées sur la saison de chaque joueur (lissée vers la saison passée) et la défense adverse, puis recalibrées sur 11 544 matchs-joueur de cette saison. Sous chaque chance : la cote à partir de laquelle le pari vaut le coup. Joueur absent de la feuille de match = pari remboursé.</p>
      ${tbl(a.match.h.name, a.nhl.home)}${tbl(a.match.a.name, a.nhl.away)}`;
  }
  async function live(b) {
    const date = PAR.format(new Date(b.ts));
    const games = await App.sports.load('/api/nhl/matches?date=' + date);
    const g = games.matches.find(x => String(x.id) === String(b.ref.id));
    if (!g || g.home.score == null || g.away.score == null) return null;
    const st = ['OFF','FINAL'].includes(g.status) ? 'post' : ['LIVE','CRIT'].includes(g.status) ? 'in' : 'pre';
    return {sp:'hockey', st, h:{g:g.home.score}, a:{g:g.away.score}};
  }
  return { analyses, settle, html, live };
})();
