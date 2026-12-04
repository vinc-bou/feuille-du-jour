/* Fiches ÉQUIPE et JOUEUR, ouvertes en cliquant sur un nom n'importe où dans l'app.
   Foot : FotMob (gratuit, via le relais /api/fm) — classement complet du championnat avec xG et points attendus, forme, prochain
   match, meilleurs joueurs ; fiche joueur à la manière d'un outil de scouting : statistiques de la saison, par 90 minutes et
   CENTILE face aux joueurs du même poste (100 = le meilleur), profil, valeur marchande, derniers matchs.
   Basket / hockey : ESPN (classement de la conférence, moyennes de la saison du joueur). */
App.fiche = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n1 = (x, k = 1) => x == null || isNaN(x) ? '–' : (+x).toFixed(k).replace('.', ',').replace(/,0+$/, '');
  const NZ = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const mem = new Map();
  // données contenues dans une page publique FotMob (même forme que l'ancienne API)
  function pageData(path, html) {
    const i = html.indexOf('id="__NEXT_DATA__"'); if (i < 0) return null;
    try {
      const pp = JSON.parse(html.slice(html.indexOf('>', i) + 1, html.indexOf('</script>', i))).props.pageProps;
      const m = path.match(/^data\/(\w+)\?\w+=(\d+)$/), F = pp.fallback || {};
      const j = m[1] === 'teams' ? F[`team-${m[2]}`] : m[1] === 'playerData' ? F[`player:${m[2]}`] || pp.data : pp;
      return j || null;
    } catch (e) { return null; }
  }
  async function fm(path) { // FotMob par le relais (cache 1 h dans la page)
    const hit = mem.get(path); if (hit && Date.now() - hit.t < 3600e3) return hit.j;
    const r = await fetch(`/api/fm?u=${encodeURIComponent(path)}`, { cache: 'no-store' }).catch(() => null);
    const j = !r || !r.ok ? null : /search\/suggest/.test(path) ? await r.json().catch(() => null) : pageData(path, await r.text().catch(() => ''));
    if (j) mem.set(path, { t: Date.now(), j });
    return j;
  }
  const espn = u => App.data.getJSON(u).catch(() => null);
  async function suggest(name, type) {
    const j = await fm(`data/search/suggest?term=${encodeURIComponent(name)}`);
    const all = ((j || []).find(g => g.title && g.title.key === 'all') || { suggestions: [] }).suggestions || [];
    return all.filter(s => s.type === type);
  }
  const best = (list, name, team) => {
    const w = NZ(name).split(' ');
    const sc = s => w.filter(x => NZ(s.name).split(' ').includes(x)).length * 10 + (team && NZ(s.teamName || '').split(' ').some(x => x.length > 3 && NZ(team).includes(x)) ? 5 : 0) + (s.score || 0) / 1e6;
    return [...list].sort((a, b) => sc(b) - sc(a))[0];
  };

  /* ---------- traductions des statistiques ---------- */
  const FR = { Goals: 'Buts', Assists: 'Passes décisives', 'Expected goals (xG)': 'Buts attendus (xG)', xG: 'xG', xGOT: 'xG cadré (xGOT)', 'xG excl. penalty': 'xG hors penalty',
    'Expected assists (xA)': 'Passes attendues (xA)', xA: 'xA', Shots: 'Tirs', 'Shots on target': 'Tirs cadrés', 'Chances created': 'Occasions créées', 'Big chances created': 'Grosses occasions créées',
    'Big chances missed': 'Grosses occasions ratées', 'Successful dribbles': 'Dribbles réussis', Touches: 'Ballons touchés', 'Touches in opposition box': 'Ballons touchés dans la surface',
    'Accurate passes': 'Passes réussies', 'Pass accuracy': 'Précision des passes', 'Accurate long balls': 'Longs ballons réussis', 'Accurate crosses': 'Centres réussis',
    'Tackles won': 'Tacles réussis', Tackles: 'Tacles', Interceptions: 'Interceptions', Recoveries: 'Ballons récupérés', 'Blocked shots': 'Tirs contrés', Clearances: 'Dégagements',
    'Aerial duels won': 'Duels aériens gagnés', 'Duels won': 'Duels gagnés', 'Dribbled past': 'Dribblé', 'Fouls committed': 'Fautes commises', 'Was fouled': 'Fautes subies',
    'Yellow cards': 'Cartons jaunes', 'Red cards': 'Cartons rouges', Matches: 'Matchs', Started: 'Titularisations', 'Minutes played': 'Minutes jouées', Rating: 'Note', 'FotMob rating': 'Note',
    'Top Speed': 'Vitesse max (km/h)', 'Total Distance Covered': 'Distance parcourue (m)', Running: 'Course (m)', Sprinting: 'Sprint (m)', 'Number of Sprints': 'Nombre de sprints',
    'Penalties won': 'Penalties obtenus', 'Penalty goals': 'Buts sur penalty', 'Dispossessed': 'Ballons perdus', 'Possession won final 3rd': 'Ballons gagnés dans le dernier tiers',
    'Saves': 'Arrêts', 'Save percentage': 'Arrêts (%)', 'Goals conceded': 'Buts encaissés', 'Clean sheets': 'Matchs sans encaisser', 'Goals prevented': 'Buts évités',
    Shooting: 'Tirs', Passing: 'Passes', Possession: 'Possession', Defending: 'Défense', Discipline: 'Discipline', Physical: 'Physique', Goalkeeping: 'Gardien', 'Defensive actions': 'Actions défensives',
    'Aerial duels': 'Duels aériens', 'Shot attempts': 'Tentatives de tir', 'Long ball accuracy': 'Précision longs ballons', 'Line-breaking passes': 'Passes qui cassent les lignes',
    'Successful crosses': 'Centres réussis', 'Cross accuracy': 'Précision des centres', Dribbles: 'Dribbles', 'Dribbles success rate': 'Dribbles réussis (%)', 'Duels won %': 'Duels gagnés (%)',
    'Aerial duels won %': 'Duels aériens gagnés (%)', 'Tackles won %': 'Tacles réussis (%)', 'Fouls': 'Fautes', 'Passes into final third': 'Passes dans le dernier tiers', 'Headed clearance': 'Dégagements de la tête',
    'Possession won': 'Ballons gagnés', 'Duels lost': 'Duels perdus', 'Penalties conceded': 'Penalties concédés', 'Errors leading to goal': 'Erreurs menant à un but', 'Shots blocked': 'Tirs contrés',
    'Accurate passes %': 'Passes réussies (%)', 'Touches in opposition box ': 'Ballons touchés dans la surface' };
  const fr = s => FR[s] || s;
  const POS = { Striker: 'Attaquant', 'Center Back': 'Défenseur central', 'Right Back': 'Latéral droit', 'Left Back': 'Latéral gauche', Keeper: 'Gardien', Goalkeeper: 'Gardien',
    'Defensive Midfielder': 'Milieu défensif', 'Central Midfielder': 'Milieu central', 'Attacking Midfielder': 'Milieu offensif', 'Right Winger': 'Ailier droit', 'Left Winger': 'Ailier gauche',
    'Right Midfielder': 'Milieu droit', 'Left Midfielder': 'Milieu gauche', 'Right Wing-Back': 'Piston droit', 'Left Wing-Back': 'Piston gauche' };
  const pctCls = p => p >= 80 ? 'top' : p >= 60 ? 'good' : p >= 40 ? 'mid' : 'low';
  const bar = p => `<div class="fbar"><i class="${pctCls(p)}" style="width:${Math.max(2, Math.min(100, p))}%"></i></div>`;
  // présentation commune à toutes les fiches : tuiles (comme celles du Portefeuille) et radar des centiles
  const tiles = l => { const L = l.filter(Boolean); return L.length ? `<div class="ftiles">${L.map(([k, v, sub, cls]) => `<div class="ftile"><div class="fk">${esc(k)}</div><div class="fv num ${cls || ''}">${v}</div>${sub ? `<div class="fsub">${sub}</div>` : ''}</div>`).join('')}</div>` : ''; };
  function radar(items) { // items : [{ t, v (0-100) }]
    const n = items.length; if (n < 3) return '';
    const R = 80, cx = 150, cy = 118, pt = (i, f) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f]; };
    const ring = f => items.map((_, i) => pt(i, f).map(x => x.toFixed(1)).join(',')).join(' ');
    const poly = items.map((x, i) => pt(i, Math.max(0.03, x.v / 100)).map(y => y.toFixed(1)).join(',')).join(' ');
    return `<svg class="fradar" viewBox="0 0 300 240" role="img" aria-label="Radar des centiles">${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" class="rg"/>`).join('')}
      ${items.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="rg"/>`; }).join('')}
      <polygon points="${poly}" class="rp"/>${items.map((x, i) => { const [tx, ty] = pt(i, 1.22); return `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" class="rt">${esc(x.t)} <tspan class="pc ${pctCls(x.v)}">${Math.round(x.v)}</tspan></text>`; }).join('')}</svg>`;
  }
  const wait = t => `<div class="fwait">${esc(t)}</div>`;
  const TL = id => `https://images.fotmob.com/image_resources/logo/teamlogo/${id}_small.png`;
  const PH = id => `https://images.fotmob.com/image_resources/playerimages/${id}.png`;
  const img = (src, cls = 'lg') => src ? `<img class="fimg ${cls}" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  const entLink = (kind, name, extra = '') => `<span class="ent" data-ent="${kind}" data-n="${esc(name)}"${extra}>${esc(name)}</span>`;

  /* ---------- FOOT : fiche équipe ---------- */
  async function footTeam(name, ctx) {
    const s = best(await suggest(name, 'team'), name);
    if (!s) return `<p class="why">Équipe introuvable sur FotMob : « ${esc(name)} ».</p>`;
    const j = await fm(`data/teams?id=${s.id}`);
    if (!j) return '<p class="why">Données de l’équipe indisponibles pour le moment.</p>';
    const id = +s.id, o = j.overview || {};
    const T = ((j.table || [])[0] || {}).data || {};
    const tb = T.table || (T.tables && T.tables.find(x => (x.table.all || []).some(r => r.id === id)) || {}).table || {};
    const xg = new Map((tb.xg || []).map(r => [r.id, r]));
    const opp = ctx && ctx.opp ? NZ(ctx.opp) : '';
    const rows = (tb.all || []).map(r => {
      const x = xg.get(r.id), me = r.id === id, op = opp && NZ(r.name).split(' ').some(w => w.length > 3 && opp.includes(w));
      return `<tr class="${me ? 'me' : op ? 'op' : ''}"><td class="num"><i class="qd" style="background:${esc(r.qualColor || 'transparent')}"></i>${r.idx}</td><td>${img(TL(r.id))}${entLink('team', r.name, ' data-sp="soccer"')}</td>
        <td class="num">${r.played}</td><td class="num">${r.wins}-${r.draws}-${r.losses}</td><td class="num">${esc(r.scoresStr)}</td><td class="num">${r.goalConDiff > 0 ? '+' : ''}${r.goalConDiff}</td><td class="num"><b>${r.pts}</b></td>
        ${x ? `<td class="num">${n1(x.xg)}</td><td class="num">${n1(x.xgConceded)}</td><td class="num" title="Points attendus d’après les xG">${n1(x.xPoints)}</td>` : '<td></td><td></td><td></td>'}</tr>`;
    }).join('');
    const meRow = (tb.all || []).find(r => r.id === id), meX = xg.get(id);
    const luck0 = meX && meRow ? meRow.pts - meX.xPoints : null;
    const tilesT = tiles([meRow && ['Classement', `${meRow.idx}<small>e</small>`, `sur ${(tb.all || []).length}`], meRow && ['Points', meRow.pts, `${meRow.wins} V · ${meRow.draws} N · ${meRow.losses} D`],
      meRow && ['Buts', esc(meRow.scoresStr), `différence ${meRow.goalConDiff > 0 ? '+' : ''}${meRow.goalConDiff}`],
      meX && ['Points attendus (xG)', n1(meX.xPoints), `${luck0 >= 0 ? '+' : '−'}${n1(Math.abs(luck0))} pt au réel`, luck0 > 1.5 ? 'warnc' : luck0 < -1.5 ? 'goodc' : '']]);
    const form = (o.teamForm || []).map(f => { const r = f.resultString; const tt = f.tooltipText || {};
      return `<span class="fform ${r === 'W' ? 'w' : r === 'L' ? 'l' : 'd'}" title="${esc(`${tt.homeTeam || ''} ${tt.homeScore ?? ''}-${tt.awayScore ?? ''} ${tt.awayTeam || ''}`)}">${r === 'W' ? 'V' : r === 'L' ? 'D' : 'N'}</span>`; }).join('');
    const tp = o.topPlayers || {}, top = (k, lab, f) => { const l = ((tp[k] || {}).players || []).slice(0, 3); return l.length ? `<div class="ftop"><div class="shl">${lab}</div>${l.map(p => `<div><span>${img(PH(p.id), 'ph')}${entLink('player', p.name, ` data-sp="soccer" data-team="${esc(j.details && j.details.name)}"`)}</span> <b class="num">${f(p.value)}</b></div>`).join('')}</div>` : ''; };
    const nx = o.nextMatch;
    const luck = meX && meRow ? meRow.pts - meX.xPoints : null;
    return `<div class="fhead"><img src="https://images.fotmob.com/image_resources/logo/teamlogo/${id}.png" alt="" onerror="this.remove()"><div><div class="ft">${esc(j.details && j.details.name || name)}</div>
      <div class="fs">${esc(T.leagueName || s.leagueName || '')}${meRow ? ` · <b>${meRow.idx}e</b> sur ${(tb.all || []).length} · ${meRow.pts} pts` : ''}</div></div></div>
      ${tilesT}
      ${form ? `<div class="frow"><span class="shl">Forme</span>${form}</div>` : ''}
      ${luck != null ? `<p class="why"><b>Selon les xG</b>${n1(meX.xg)} buts attendus marqués pour ${meRow.scoresStr.split('-')[0]} réels, ${n1(meX.xgConceded)} encaissés attendus pour ${meRow.scoresStr.split('-')[1]} réels : ${Math.abs(luck) < 1.5 ? 'résultats conformes au jeu.' : luck > 0 ? `<b>${n1(luck)} points de plus</b> que ce que son jeu vaut (chance, réalisme : risque de rechute).` : `<b>${n1(-luck)} points de moins</b> que ce que son jeu vaut (malchance : devrait remonter).`}</p>` : ''}
      ${nx ? `<div class="frow"><span class="shl">Prochain match</span>${esc(nx.home && nx.home.name || '')} – ${esc(nx.away && nx.away.name || '')} · ${new Date(nx.status && nx.status.utcTime || 0).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
      <div class="ftops">${top('byRating', 'Meilleures notes', v => n1(v, 2))}${top('byGoals', 'Buteurs', v => v)}${top('byAssists', 'Passeurs', v => v)}</div>
      ${rows ? `<div class="shl" style="margin-top:14px">Classement</div><div class="ftab"><table class="mini"><tr><th>#</th><th>Équipe</th><th>J</th><th>V-N-D</th><th>Buts</th><th>Diff</th><th>Pts</th><th title="Buts attendus marqués">xG</th><th title="Buts attendus encaissés">xGA</th><th title="Points attendus">xPts</th></tr>${rows}</table></div>` : ''}
      <p class="muted" style="font-size:12px">Données FotMob. Cliquez sur une équipe ou un joueur pour ouvrir sa fiche.</p>`;
  }

  /* ---------- Fiche joueur façon outil de scouting : roue, terrain, carrière, points forts, comparaison ---------- */
  const PIZZA = {
    att: ['Goals', 'xG', 'Shots', 'Shots on target', 'Touches in opposition box', 'Assists', 'xA', 'Chances created', 'Big chances created', 'Dribbles', 'Duels won', 'Recoveries'],
    mid: ['Goals', 'xG', 'Assists', 'xA', 'Chances created', 'Line-breaking passes', 'Accurate passes', 'Accurate long balls', 'Dribbles', 'Duels won', 'Recoveries', 'Defensive actions'],
    def: ['Defensive actions', 'Tackles', 'Interceptions', 'Recoveries', 'Clearances', 'Duels won', 'Aerials won', 'Accurate passes', 'Accurate long balls', 'Line-breaking passes', 'Chances created', 'Dribbled past'],
  };
  const roleOf = pos => /Back|Defender|Keeper|Goalkeeper/.test(pos || '') ? 'def' : /Midfielder/.test(pos || '') && !/Attacking/.test(pos || '') ? 'mid' : 'att';
  const statMap = j => { const m = new Map(); (((j.firstSeasonStats || {}).statsSection || {}).items || []).forEach(g => (g.items || []).forEach(i => { if (i.percentileRank != null) m.set(i.title, i); })); return m; };
  // roue à parts (« pizza ») : une part par statistique, longueur et couleur = centile face aux joueurs du même poste
  function pizza(items, size = 340) {
    const n = items.length; if (n < 4) return '';
    const C = size / 2, R0 = 14, R = C - 58, col = v => v >= 80 ? '#2f7a57' : v >= 60 ? '#5f9c74' : v >= 40 ? '#c9a45c' : v >= 20 ? '#d08a52' : '#b94e42';
    const pt = (a, r) => [C + Math.cos(a) * r, C + Math.sin(a) * r].map(x => x.toFixed(1));
    const step = 2 * Math.PI / n, a0 = -Math.PI / 2;
    const wedge = (i, r) => { const s0 = a0 + i * step + 0.01, s1 = a0 + (i + 1) * step - 0.01, [x0, y0] = pt(s0, r), [x1, y1] = pt(s1, r), [u0, v0] = pt(s0, R0), [u1, v1] = pt(s1, R0);
      return `M${u0},${v0} L${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1} L${u1},${v1} A${R0},${R0} 0 0 0 ${u0},${v0} Z`; };
    return `<svg class="fpizza" viewBox="0 0 ${size} ${size}" role="img" aria-label="Roue des centiles">
      ${[0.25, 0.5, 0.75, 1].map(f => `<circle cx="${C}" cy="${C}" r="${(R0 + (R - R0) * f).toFixed(1)}" class="pg"/>`).join('')}
      ${items.map((x, i) => `<path d="${wedge(i, R)}" class="pbg"/><path d="${wedge(i, R0 + (R - R0) * Math.max(0.04, x.v / 100))}" fill="${col(x.v)}"><title>${esc(x.t)} : centile ${Math.round(x.v)}</title></path>`).join('')}
      ${items.map((x, i) => { const am = a0 + (i + 0.5) * step, [tx, ty] = pt(am, R0 + (R - R0) * Math.max(0.3, x.v / 100) * 0.62), [lx, ly] = pt(am, R + 22);
        const words = String(x.t).split(' '), half = Math.ceil(words.length / 2), l1 = words.length > 2 ? words.slice(0, half).join(' ') : x.t, l2 = words.length > 2 ? words.slice(half).join(' ') : '';
        return `<text x="${tx}" y="${ty}" class="pv" text-anchor="middle" dominant-baseline="middle">${Math.round(x.v)}</text>
          <text x="${lx}" y="${ly}" class="pl" text-anchor="middle" dominant-baseline="middle">${esc(l1)}${l2 ? `<tspan x="${lx}" dy="11">${esc(l2)}</tspan>` : ''}</text>`; }).join('')}
      <circle cx="${C}" cy="${C}" r="${R0 - 3}" class="pc0"/></svg>`;
  }
  // terrain : postes occupés cette saison (taille du point = nombre de matchs à ce poste)
  function pitch(pd) {
    const ps = (pd && pd.positions) || []; if (!ps.length) return '';
    const max = Math.max(...ps.map(x => x.occurences || 1));
    const dots = ps.map(x => { const d = x.pitchPositionData || {}; if (d.right == null) return '';
      const cx = (d.right * 100).toFixed(1), cy = (d.top * 150).toFixed(1), r = (4 + 6 * (x.occurences || 1) / max).toFixed(1);
      return `<circle cx="${cx}" cy="${cy}" r="${r}" class="${x.isMainPosition ? 'pm' : 'po'}"><title>${esc(POS[x.strPos && x.strPos.label] || (x.strPos && x.strPos.label) || '')} : ${x.occurences || 0} matchs</title></circle>
        <text x="${cx}" y="${(+cy + +r + 8).toFixed(1)}" class="pt" text-anchor="middle">${esc((x.strPosShort && x.strPosShort.label) || '')}</text>`; }).join('');
    return `<svg class="fpitch" viewBox="-4 -4 108 158" role="img" aria-label="Postes occupés"><rect x="0" y="0" width="100" height="150" rx="3" class="pf"/>
      <line x1="0" y1="75" x2="100" y2="75" class="pln"/><circle cx="50" cy="75" r="12" class="pln" fill="none"/>
      <rect x="22" y="0" width="56" height="22" class="pln" fill="none"/><rect x="22" y="128" width="56" height="22" class="pln" fill="none"/>${dots}</svg>
      <div class="fleg">${ps.map(x => `<span class="${x.isMainPosition ? 'pmain' : ''}">${esc(POS[x.strPos && x.strPos.label] || (x.strPos && x.strPos.label) || '')} · ${x.occurences || 0} m</span>`).join('')}</div>`;
  }
  function career(j) {
    const L = ((((j.careerHistory || {}).careerItems || {}).senior || {}).teamEntries) || [];
    if (!L.length) return '';
    const y = d => d ? new Date(d).getFullYear() : '…';
    return `<div class="ftab"><table class="mini"><tr><th>Club</th><th>Période</th><th>Matchs</th><th>Buts</th><th>Passes</th><th>Arrivée</th></tr>${L.slice(0, 10).map(e => `<tr class="${e.active ? 'me' : ''}"><td>${img(TL(e.teamId))}${entLink('team', e.team, ' data-sp="soccer"')}</td><td class="num">${y(e.startDate)}–${e.active ? 'auj.' : y(e.endDate)}</td><td class="num">${esc(e.appearances || '')}</td><td class="num">${esc(e.goals || '')}</td><td class="num">${esc(e.assists || '')}</td><td class="muted">${esc(({ 'free transfer': 'libre', loan: 'prêt', 'end of loan': 'fin de prêt', 'contract extension': 'prolongation' })[((e.transferType || {}).text || '').toLowerCase()] || (e.transferType && e.transferType.text) || '')}</td></tr>`).join('')}</table></div>`;
  }
  // points forts / axes d'amélioration : centiles ≥ 85 et ≤ 25 (statistiques par 90 minutes, même poste)
  function strengths(m) {
    const all = [...m.values()].filter(i => !/^(Yellow|Red) cards|Fouls committed|Dispossessed|Dribbled past|Goals conceded|xG against|Clean sheets/.test(i.title));
    const top = all.filter(i => i.percentileRank >= 85).sort((a, b) => b.percentileRank - a.percentileRank).slice(0, 6);
    const low = all.filter(i => i.percentileRank <= 25).sort((a, b) => a.percentileRank - b.percentileRank).slice(0, 4);
    if (!top.length && !low.length) return '';
    return `<div class="fsw"><div><div class="shl">Points forts</div>${top.map(i => `<div class="fswi up">▲ ${esc(fr(i.title))} <b class="num">${Math.round(i.percentileRank)}</b></div>`).join('') || '<div class="muted">Aucun chiffre au-dessus de 85.</div>'}</div>
      <div><div class="shl">Axes d’amélioration</div>${low.map(i => `<div class="fswi dn">▼ ${esc(fr(i.title))} <b class="num">${Math.round(i.percentileRank)}</b></div>`).join('') || '<div class="muted">Aucun chiffre sous 25.</div>'}</div></div>`;
  }
  // comparaison avec un autre joueur (mêmes statistiques, par 90 minutes et centiles)
  const cmpBase = new Map();
  async function compare(id1, name2, out, team2) {
    out.innerHTML = wait('Recherche de ' + name2 + '…');
    const s2 = best(await suggest(name2, 'player'), name2, team2);
    if (!s2) { out.innerHTML = `<p class="why">Joueur introuvable : « ${esc(name2)} ».</p>`; return; }
    const [j1, j2] = await Promise.all([fm(`data/playerData?id=${id1}`), fm(`data/playerData?id=${s2.id}`)]);
    if (!j1 || !j2) { out.innerHTML = '<p class="why">Données indisponibles.</p>'; return; }
    const m1 = statMap(j1), m2 = statMap(j2);
    const keys = PIZZA[roleOf((((j1.positionDescription || {}).primaryPosition) || {}).label)].filter(k => m1.has(k) && m2.has(k));
    const cell = i => `${n1(i.per90 != null && !/accuracy|rate|%/i.test(i.title) ? i.per90 : +i.statValue, 2)} <b class="num pc ${pctCls(i.percentileRank)}">${Math.round(i.percentileRank)}</b>`;
    // ce que l'équipe perd / gagne au change (écart de centile d'au moins 20)
    const diff = keys.map(k => ({ t: fr(k), d: m2.get(k).percentileRank - m1.get(k).percentileRank })).filter(x => Math.abs(x.d) >= 20).sort((a, b) => a.d - b.d);
    const lose = diff.filter(x => x.d < 0), gain = diff.filter(x => x.d > 0).reverse();
    const sum = diff.length ? `<p class="why"><b>Avec ${esc(j2.name)} à la place de ${esc(j1.name)}</b>${lose.length ? `moins de : ${lose.map(x => `${esc(x.t)} (${Math.round(x.d)})`).join(', ')}` : ''}${lose.length && gain.length ? ' ; ' : ''}${gain.length ? `plus de : ${gain.map(x => `${esc(x.t)} (+${Math.round(x.d)})`).join(', ')}` : ''}.</p>` : `<p class="why">Profils proches : pas d’écart de 20 points de centile ou plus.</p>`;
    out.innerHTML = sum + `<div class="fcmpw"><div>${pizza(keys.map(k => ({ t: fr(k), v: m1.get(k).percentileRank })), 300)}<div class="fcn">${esc(j1.name)}</div></div><div>${pizza(keys.map(k => ({ t: fr(k), v: m2.get(k).percentileRank })), 300)}<div class="fcn">${esc(j2.name)}</div></div></div>
      <div class="ftab"><table class="mini"><tr><th>Par 90 min · centile</th><th>${esc(j1.name)}</th><th>${esc(j2.name)}</th></tr>${keys.map(k => { const a = m1.get(k).percentileRank, b = m2.get(k).percentileRank;
        return `<tr><td>${esc(fr(k))}</td><td class="num ${a > b ? 'cw' : ''}">${cell(m1.get(k))}</td><td class="num ${b > a ? 'cw' : ''}">${cell(m2.get(k))}</td></tr>`; }).join('')}</table></div>
      <p class="muted" style="font-size:12px">Chaque centile compare le joueur aux joueurs de SON poste et de SON championnat (FotMob).</p>`;
  }
  document.addEventListener('submit', e => {
    const f = e.target.closest && e.target.closest('form.fcmp'); if (!f) return;
    e.preventDefault();
    const q = (f.querySelector('input') || {}).value || ''; if (q.trim().length < 3) return;
    compare(f.dataset.id, q.trim(), f.parentElement.querySelector('.fcmpout'));
  });

  /* ---------- FOOT : fiche joueur (façon outil de scouting) ---------- */
  async function footPlayer(name, ctx) {
    const s = best(await suggest(name, 'player'), name, ctx && ctx.team);
    if (!s) return `<p class="why">Joueur introuvable sur FotMob : « ${esc(name)} ».</p>`;
    const j = await fm(`data/playerData?id=${s.id}`);
    if (!j) return '<p class="why">Données du joueur indisponibles pour le moment.</p>';
    const info = (j.playerInformation || []).map(x => { const v = x.value || {}; const lab = { Height: 'Taille', Shirt: 'Numéro', Age: 'Âge', 'Preferred foot': 'Pied', 'Country': 'Pays', 'Market value': 'Valeur' }[x.title];
      return lab ? `<span><span class="muted">${lab}</span> ${esc(lab === 'Pied' ? ({ left: 'gauche', right: 'droit', both: 'les deux' }[v.key] || v.fallback) : lab === 'Âge' ? v.fallback + ' ans' : v.fallback)}</span>` : ''; }).join('');
    const pos = (((j.positionDescription || {}).primaryPosition) || {}).label;
    const mv = ((j.marketValues || {}).values || []).slice(-1)[0];
    const inj = j.injuryInformation;
    const ml = j.mainLeague || {};
    const fs = j.firstSeasonStats || {};
    const secs = ((fs.statsSection || {}).items || []).map(g => `<div class="fsec"><div class="shl">${esc(fr(g.title))}</div>${(g.items || []).map(i => `<div class="fst"><span>${esc(fr(i.title))}</span><span class="num">${esc(i.statValue)}${i.per90 != null && !/speed|percent|accuracy|rating|rate|%/i.test(i.title) ? ` <span class="muted">(${n1(i.per90, 2)}/90)</span>` : ''}</span>${i.percentileRank != null ? `${bar(i.percentileRank)}<b class="num pc ${pctCls(i.percentileRank)}">${Math.round(i.percentileRank)}</b>` : '<span></span><span></span>'}</div>`).join('')}</div>`).join('');
    const tr = (j.traits || {}).items || [];
    const SM = statMap(j), pz = pizza(PIZZA[roleOf(pos)].filter(k => SM.has(k)).slice(0, 12).map(k => ({ t: fr(k), v: SM.get(k).percentileRank })));
    const recent = (j.recentMatches || []).slice(0, 6).map(m => `<tr><td class="muted">${new Date(m.matchDate && m.matchDate.utcTime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</td><td>${img(TL(m.opponentTeamId))}${m.isHomeTeam ? '' : '@ '}${esc(m.opponentTeamName)}</td><td class="num">${m.homeScore}-${m.awayScore}</td><td class="num">${m.minutesPlayed || 0}′</td><td class="num">${m.goals ? '⚽'.repeat(m.goals) : ''}${m.assists ? ' 🅰'.repeat(m.assists) : ''}</td><td class="num">${m.ratingProps && m.ratingProps.num ? `<b>${esc(m.ratingProps.num)}</b>` : ''}</td></tr>`).join('');
    return `<div class="fhead"><img class="ph" src="https://images.fotmob.com/image_resources/playerimages/${s.id}.png" alt="" onerror="this.remove()"><div><div class="ft">${esc(j.name)}</div>
      <div class="fs">${esc(POS[pos] || pos || '')} · ${j.primaryTeam ? img(TL(j.primaryTeam.teamId)) + entLink('team', j.primaryTeam.teamName, ' data-sp="soccer"') : ''}${mv ? ` · valeur ≈ ${n1(mv.value / 1e6, 1)} M€` : ''}</div></div></div>
      ${inj ? `<p class="warn">Blessé : ${esc(inj.name || '')}${inj.expectedReturn ? ` · retour prévu ${esc(inj.expectedReturn.expectedReturnFallback || '')}` : ''}</p>` : ''}
      <div class="finfo">${info}</div>
      ${tiles((ml.stats || []).filter(x => /^(Goals|Assists|Matches|Started|Rating|FotMob rating)$/.test(x.title)).map(x => [fr(x.title), esc(x.value), x.title === 'Matches' ? esc(`${ml.leagueName || ''} ${ml.season || ''}`) : '']))}
      ${pz ? `<div class="fscout"><div class="fpz">${pz}<p class="muted">Centiles par 90 minutes face aux joueurs du même poste de son championnat (100 = le meilleur, 50 = la moyenne).</p></div>
        <div class="fside">${strengths(SM)}<div class="shl" style="margin-top:10px">Postes occupés</div>${pitch(j.positionDescription) || '<p class="muted">Non renseigné.</p>'}</div></div>` : tr.length >= 3 ? `<div class="fradarw">${radar(tr.map(x => ({ t: fr(x.title), v: x.value * 100 })))}</div>` : ''}
      <div class="fcmpbox"><div class="shl">Comparer avec un autre joueur</div><form class="fcmp" data-id="${esc(s.id)}"><input type="search" placeholder="Nom d’un joueur (ex. Mbappé)" autocomplete="off"><button class="wal-play" type="submit">Comparer</button></form><div class="fcmpout"></div></div>
      ${ml.stats ? `<div class="frow"><span class="shl">${esc(ml.leagueName || '')} ${esc(ml.season || '')}</span>${ml.stats.map(x => `<span class="fchip">${esc(fr(x.title))} <b class="num">${esc(x.value)}</b></span>`).join('')}</div>` : ''}
      ${tr.length ? `<div class="fsec"><div class="shl">${esc((j.traits.title || '').replace('Stats compared to other', 'Comparé aux autres').replace('attacking midfielders/wingers', 'milieux offensifs et ailiers').replace('center backs', 'défenseurs centraux').replace('full backs', 'latéraux').replace('forwards', 'attaquants').replace('midfielders', 'milieux').replace('defenders', 'défenseurs').replace('keepers', 'gardiens'))}</div>${tr.map(x => `<div class="fst"><span>${esc(fr(x.title))}</span><span></span>${bar(x.value * 100)}<b class="num pc ${pctCls(x.value * 100)}">${Math.round(x.value * 100)}</b></div>`).join('')}</div>` : ''}
      ${career(j) ? `<div class="shl" style="margin-top:14px">Carrière</div>${career(j)}` : ''}
      ${secs ? `<p class="muted" style="font-size:12px;margin:12px 0 4px">Saison en cours : valeur totale, par 90 minutes, et <b>centile</b> face aux joueurs du même poste (100 = le meilleur, 50 = la moyenne).</p>${secs}` : ''}
      ${recent ? `<div class="shl" style="margin-top:12px">Derniers matchs</div><table class="mini"><tr><th></th><th>Adversaire</th><th>Score</th><th>Min</th><th></th><th>Note</th></tr>${recent}</table>` : ''}
      <p class="muted" style="font-size:12px">Données FotMob (Opta).</p>`;
  }

  /* ---------- BASKET / HOCKEY (ESPN) ---------- */
  const ESP = { basket: 'basketball', basketball: 'basketball', hockey: 'hockey' };
  async function espnTeam(name, ctx) {
    const sp = ESP[ctx.sp], lg = ctx.lg; if (!sp || !lg) return `<p class="why">Classement non disponible pour cette compétition.</p>`;
    const j = await espn(`https://site.api.espn.com/apis/v2/sports/${sp}/${lg}/standings`);
    const groups = (j && (j.children || [j])) || [];
    const g = groups.find(x => ((x.standings || {}).entries || []).some(e => NZ(e.team.displayName).includes(NZ(name)) || NZ(name).includes(NZ(e.team.shortDisplayName || '~'))));
    if (!g) return '<p class="why">Classement indisponible.</p>';
    const st = (e, k) => ((e.stats || []).find(s => s.name === k) || {}).displayValue || '';
    const ents = [...g.standings.entries].sort((a, b) => (+st(a, 'playoffSeed') || 99) - (+st(b, 'playoffSeed') || 99));
    const isMe = e => NZ(e.team.displayName) === NZ(name) || NZ(e.team.displayName).includes(NZ(name));
    const meE = ents.find(isMe), logo = meE && ((meE.team.logos || [])[0] || {}).href;
    return `<div class="fhead">${logo ? `<img src="${esc(logo)}" alt="" onerror="this.remove()">` : ''}<div><div class="ft">${esc(name)}</div><div class="fs">${esc(g.name || '')}</div></div></div>
      <div class="ftab"><table class="mini"><tr><th>#</th><th>Équipe</th><th>V-D</th><th>%</th><th>Pts pour</th><th>Pts contre</th><th>Écart</th><th>Série</th><th>Dom.</th><th>Ext.</th></tr>
      ${ents.map((e, i) => `<tr class="${isMe(e) ? 'me' : ''}"><td class="num">${st(e, 'playoffSeed') || i + 1}</td><td>${img(((e.team.logos || [])[0] || {}).href)}${esc(e.team.displayName)}</td><td class="num">${st(e, 'overall') || `${st(e, 'wins')}-${st(e, 'losses')}`}</td><td class="num">${st(e, 'winPercent')}</td><td class="num">${st(e, 'avgPointsFor')}</td><td class="num">${st(e, 'avgPointsAgainst')}</td><td class="num">${st(e, 'differential')}</td><td class="num">${st(e, 'streak')}</td><td class="num">${st(e, 'Home')}</td><td class="num">${st(e, 'Road')}</td></tr>`).join('')}</table></div>
      <p class="muted" style="font-size:12px">Données ESPN.</p>`;
  }
  // NBA : roue des centiles face aux joueurs du même poste (arrières, ailiers, pivots), moyennes de la saison ESPN (gratuit)
  let nbaAll = null;
  const NBA_K = [['avgPoints', 'Points'], ['avgRebounds', 'Rebonds'], ['avgAssists', 'Passes'], ['avgThreePointFieldGoalsMade', '3 pts réussis'], ['threePointFieldGoalPct', '3 pts %'],
    ['fieldGoalPct', 'Adresse tirs'], ['avgFreeThrowsAttempted', 'Lancers obtenus'], ['freeThrowPct', 'Lancers %'], ['avgSteals', 'Interceptions'], ['avgBlocks', 'Contres'], ['avgTurnovers', 'Balles perdues', 1], ['avgMinutes', 'Minutes']];
  async function nbaWheel(id) {
    if (!nbaAll) nbaAll = espn('https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?limit=500').then(j => {
      const idx = {}; (j.categories || []).forEach(c => (c.names || []).forEach((n, i) => { idx[n] = [c.name, i]; }));
      return (j.athletes || []).map(a => { const cat = {}; (a.categories || []).forEach(c => { cat[c.name] = c.totals || c.values; });
        const v = {}; Object.entries(idx).forEach(([n, [c, i]]) => { v[n] = +((cat[c] || [])[i]); });
        return { id: String(a.athlete.id), n: a.athlete.displayName, pos: ((a.athlete.position || {}).abbreviation || 'F')[0], v }; });
    });
    const all = await nbaAll; if (!all) return '';
    const me = all.find(x => x.id === String(id)); if (!me) return '';
    const peers = all.filter(x => x.pos === me.pos && x.v.gamesPlayed >= 5 && x.v.avgMinutes >= 12);
    const pct = (k, inv) => { const m = me.v[k]; if (!isFinite(m) || peers.length < 10) return null; const below = peers.filter(x => inv ? x.v[k] > m : x.v[k] < m).length, eq = peers.filter(x => x.v[k] === m).length; return 100 * (below + eq / 2) / peers.length; };
    const items = NBA_K.map(([k, t, inv]) => ({ k, t, v: pct(k, inv), raw: me.v[k] })).filter(x => x.v != null);
    if (items.length < 6) return '';
    const top = items.filter(x => x.v >= 80).sort((a, b) => b.v - a.v).slice(0, 5), low = items.filter(x => x.v <= 25 && x.k !== 'avgMinutes').sort((a, b) => a.v - b.v).slice(0, 4);
    const POSN = { G: 'arrières', F: 'ailiers', C: 'pivots' }[me.pos] || 'joueurs du poste';
    return `<div class="fscout"><div class="fpz">${pizza(items)}<p class="muted">Centiles face aux ${peers.length} ${POSN} de NBA (au moins 5 matchs et 12 min). 100 = le meilleur, 50 = la moyenne. Balles perdues : 100 = en perd le moins.</p></div>
      <div class="fside"><div class="fsw"><div><div class="shl">Points forts</div>${top.map(i => `<div class="fswi up">▲ ${esc(i.t)} <b class="num">${Math.round(i.v)}</b></div>`).join('') || '<div class="muted">Aucun chiffre au-dessus de 80.</div>'}</div>
      <div><div class="shl">Points faibles</div>${low.map(i => `<div class="fswi dn">▼ ${esc(i.t)} <b class="num">${Math.round(i.v)}</b></div>`).join('') || '<div class="muted">Aucun chiffre sous 25.</div>'}</div></div>
      <div class="ftab"><table class="mini"><tr><th>Par match</th><th class="num">Valeur</th><th class="num">Centile</th></tr>${items.map(i => `<tr><td>${esc(i.t)}</td><td class="num">${n1(i.raw, 1)}${/%/.test(i.t) || i.k === 'fieldGoalPct' ? ' %' : ''}</td><td class="num"><b class="pc ${pctCls(i.v)}">${Math.round(i.v)}</b></td></tr>`).join('')}</table></div></div></div>`;
  }
  async function espnPlayer(name, ctx) {
    const sp = ESP[ctx.sp] || 'basketball', lg = ctx.lg || 'nba';
    const j = await espn(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(name)}&limit=5`);
    const c = ((j && j.results) || []).filter(r => r.type === 'player').flatMap(r => r.contents || [])[0];
    const id = c && (String(c.uid || '').match(/a:(\d+)/) || [])[1];
    if (!id) return `<p class="why">Joueur introuvable : « ${esc(name)} ».</p>`;
    const o = await espn(`https://site.web.api.espn.com/apis/common/v3/sports/${sp}/${lg}/athletes/${id}/overview`);
    const S = o && o.statistics, sp0 = S && (S.splits || [])[0];
    const FRB = { GP: 'Matchs', MIN: 'Minutes', 'FG%': 'Tirs %', '3P%': '3 pts %', 'FT%': 'Lancers %', REB: 'Rebonds', AST: 'Passes', BLK: 'Contres', STL: 'Interceptions', PF: 'Fautes', TO: 'Balles perdues', PTS: 'Points', G: 'Buts', A: 'Passes', '+/-': '+/-', PIM: 'Pénalités (min)', SOG: 'Tirs', 'S%': 'Tirs %', PPG: 'Buts en supériorité', TOI: 'Temps de glace' };
    const wheel = lg === 'nba' ? await nbaWheel(id).catch(() => '') : '';
    return `<div class="fhead"><img class="ph" src="https://a.espncdn.com/i/headshots/${lg}/players/full/${id}.png" alt="" onerror="this.remove()"><div><div class="ft">${esc(c.displayName)}</div><div class="fs">${esc(c.subtitle || '')}</div></div></div>
      ${wheel}
      ${sp0 ? `<div class="frow"><span class="shl">${esc(sp0.displayName || 'Saison')}</span>${S.labels.map((l, i) => `<span class="fchip">${esc(FRB[l] || l)} <b class="num">${esc(sp0.stats[i])}</b></span>`).join('')}</div>` : '<p class="why">Statistiques indisponibles.</p>'}
      <p class="muted" style="font-size:12px">Moyennes par match (ESPN). Les lignes de points, rebonds et passes du joueur sont dans la fiche du match.</p>`;
  }

  /* ---------- TENNIS : classement ATP / WTA (ESPN) ---------- */
  async function tennisPlayer(name, ctx) {
    for (const f of (ctx.lg === 'atp' || ctx.lg === 'wta' ? [ctx.lg] : ['atp', 'wta'])) {
      const j = await espn(`https://site.api.espn.com/apis/site/v2/sports/tennis/${f}/rankings`);
      const rk = ((((j && j.rankings) || [])[0]) || {}).ranks || [];
      const i = rk.findIndex(r => r.athlete && NZ(r.athlete.displayName) === NZ(name));
      if (i < 0) continue;
      const me = rk[i], around = rk.slice(Math.max(0, i - 6), i + 7), mv = r => r.previous && r.previous !== r.current ? `${r.previous > r.current ? '▲' : '▼'} ${Math.abs(r.previous - r.current)}` : '=';
      return `<div class="fhead">${me.athlete.headshot ? `<img class="ph" src="${esc(me.athlete.headshot)}" alt="" onerror="this.remove()">` : ''}<div><div class="ft">${img(me.athlete.flag, 'fl')}${esc(me.athlete.displayName)}</div><div class="fs">Classement ${f.toUpperCase()}</div></div></div>
        ${tiles([['Classement', me.current, mv(me) === '=' ? 'stable' : `${mv(me)} (avant : ${me.previous})`], ['Points', esc(me.points), '']])}
        <div class="shl" style="margin-top:12px">Autour de ${esc(me.athlete.displayName)}</div>
        <div class="ftab"><table class="mini"><tr><th>#</th><th>Joueur</th><th>Points</th><th>Évolution</th></tr>${around.map(r => `<tr class="${r === me ? 'me' : ''}"><td class="num">${r.current}</td><td>${img(r.athlete.flag, 'fl')}${esc(r.athlete.displayName)}</td><td class="num">${esc(r.points)}</td><td class="num">${mv(r)}</td></tr>`).join('')}</table></div>
        <p class="muted" style="font-size:12px">Classement ESPN. Forme récente et confrontations : dans l’analyse du match.</p>`;
    }
    return `<p class="why">${esc(name)} n’apparaît pas dans les classements ATP / WTA publiés.</p>`;
  }

  // absent → remplaçant (analyse du match) : les deux roues et ce qui change
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-repo]'); if (!b) return;
    const hd = `<div class="shhead"><div class="shsub">Absent et remplaçant</div><div class="shtitle">${esc(b.dataset.repo)} → ${esc(b.dataset.repi)}</div></div>`;
    App.ui.sheet(hd, `<div class="fiche"><div class="fcmpout">${wait('Recherche…')}</div></div>`);
    const s1 = best(await suggest(b.dataset.repo, 'player'), b.dataset.repo, b.dataset.rept);
    const box = document.querySelector('.fiche .fcmpout'); if (!box) return;
    if (!s1) { box.innerHTML = `<p class="why">Joueur introuvable : « ${esc(b.dataset.repo)} ».</p>`; return; }
    await compare(s1.id, b.dataset.repi, box, b.dataset.rept);
    box.insertAdjacentHTML('beforeend', '<p class="muted" style="font-size:12px">Remplaçant probable : même poste, d’après la compo officielle si elle est connue, sinon le joueur du poste qui joue le plus sans être titulaire habituel. Affichage seulement : les chances du match ne changent pas (à valider par un test sur les matchs passés).</p>');
  });

  /* ---------- FOOT : face-à-face des deux équipes (roues FotMob + tableau calculé sur leurs matchs de la saison) ---------- */
  const TW = [['rating_team', 'Note'], ['goals_team_match', 'Buts'], ['expected_goals_team', 'xG'], ['ontarget_scoring_att_team', 'Tirs cadrés'], ['big_chance_team', 'Grosses occasions'],
    ['touches_in_opp_box_team', 'Ballons dans la surface'], ['possession_percentage_team', 'Possession'], ['accurate_pass_team', 'Passes réussies'], ['poss_won_att_3rd_team', 'Pressing haut'],
    ['_set_piece_goals_team', 'Buts sur coup franc / corner'], ['goals_conceded_team_match', 'Défense (buts encaissés)'], ['expected_goals_conceded_team', 'Défense (xG concédés)'], ['clean_sheet_team', 'Matchs sans encaisser']];
  async function teamWheel(name) {
    let s = best(await suggest(name, 'team'), name);
    if (!s) { // « KV Kortrijk », « Çaykur Rizespor » : on réessaie sans le préfixe du club, puis avec le dernier mot
      const short = String(name).replace(/^(FC|KV|KRC|SC|AC|AS|SV|VfB|VfL|CF|CD|RC|US|SS|SK|FK|NK|HNK|GNK|KAA|KAS|RSC|AZ)\s+/i, '').replace(/\s+(FC|SC|CF|AFC|SK)$/i, '').trim();
      if (short !== name) s = best(await suggest(short, 'team'), short);
      if (!s) { const last = short.split(/\s+/).pop(); if (last && last.length > 3) s = (await suggest(last, 'team'))[0]; }
    }
    if (!s) return null;
    const j = await fm(`data/teams?id=${s.id}`); if (!j || !j.stats) return null;
    const T = ((j.table || [])[0] || {}).data || {}, tb = T.table || (T.tables && T.tables.find(x => (x.table.all || []).some(r => r.id === +s.id)) || {}).table || {};
    const N = (tb.all || []).length || 20, by = new Map((j.stats.teams || []).map(x => [x.stat, x.participant]));
    const items = TW.filter(([k]) => by.has(k)).map(([k, t]) => { const p = by.get(k); return { t, v: Math.max(0, Math.min(100, 100 * (N - p.rank) / (N - 1))), rank: p.rank, val: p.value }; });
    return { id: s.id, name: (j.details && j.details.name) || name, N, items, league: T.leagueName || '' };
  }
  // FotMob indisponible : forme et confrontations d'après Flashscore
  function fsFace(S, hName, aName) {
    const day = x => new Date(x.ts).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const res = x => x.gf > x.ga ? 'V' : x.gf < x.ga ? 'D' : 'N';
    const pastille = r => `<span class="fform ${r === 'V' ? 'w' : r === 'D' ? 'l' : 'd'}">${r}</span>`;
    const moy = (l, f) => l.length ? n1(l.reduce((s, x) => s + f(x), 0) / l.length, 1) : '–';
    const part = (l, f) => l.length ? `${l.filter(f).length}/${l.length}` : '–';
    const ligne = (t, f) => `<tr><td>${t}</td><td class="num">${f(S.h)}</td><td class="num">${f(S.a)}</td></tr>`;
    const matchs = (l, pour) => `<table class="mini">${l.map(x => `<tr><td>${day(x)}</td><td>${esc(x.n[0])} <b>${x.hS} - ${x.aS}</b> ${esc(x.n[1])}</td><td>${pour ? pastille(res(x)) : ''}</td></tr>`).join('')}</table>`;
    return `<table class="mini"><tr><th></th><th class="num">${esc(hName)}</th><th class="num">${esc(aName)}</th></tr>
      ${ligne('Forme (le plus récent à gauche)', l => l.slice(0, 5).map(x => pastille(res(x))).join(''))}
      ${ligne('Buts marqués par match', l => moy(l, x => x.gf))}${ligne('Buts encaissés par match', l => moy(l, x => x.ga))}
      ${ligne('Matchs sans encaisser', l => part(l, x => x.ga === 0))}${ligne('Matchs à plus de 2,5 buts', l => part(l, x => x.gf + x.ga > 2.5))}</table>
      <p class="muted" style="font-size:12px">${S.h.length} et ${S.a.length} derniers matchs, toutes compétitions (source Flashscore). Les adversaires ne sont pas du même niveau : à lire avec prudence.</p>
      <details><summary>Derniers matchs de ${esc(hName)}</summary>${matchs(S.h.slice(0, 6), true)}</details>
      <details><summary>Derniers matchs de ${esc(aName)}</summary>${matchs(S.a.slice(0, 6), true)}</details>
      ${S.h2h.length ? `<details open><summary>Confrontations directes</summary>${matchs(S.h2h.slice(0, 5), false)}</details>` : '<p class="muted" style="font-size:12px">Aucune confrontation récente.</p>'}`;
  }
  /* Infirmerie officielle de Premier League (Fantasy Premier League : mise à jour par la ligue après les conférences de presse,
     souvent avant les compos). OBSERVATION : affichée seulement, elle ne change aucune chance calculée. */
  let fplMem = null;
  const fplData = () => { if (!fplMem || Date.now() - fplMem.t > 30 * 60e3) fplMem = { t: Date.now(), p: fetch('/api/fpl', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) }; return fplMem.p; };
  const FPLN = { 'man city': 'manchester city', 'man utd': 'manchester united', spurs: 'tottenham', "nott'm forest": 'nottingham forest', wolves: 'wolverhampton' };
  const fplTeam = (teams, name) => {
    const n = NZ(name).replace(/\b(fc|afc|hotspur|and|albion|wanderers)\b/g, ' ').replace(/\s+/g, ' ').trim();
    return teams.find(t => { const f = NZ(FPLN[t.name.toLowerCase()] || t.name); return f === n || n.startsWith(f + ' ') || f.startsWith(n + ' ') || NZ(t.name) === n; }); // « Leeds United » = Leeds ; jamais Manchester United = Man City
  };
  async function infirmerie(hName, aName) {
    const D = await fplData(); if (!D || !D.teams || !D.elements) return '';
    const th = fplTeam(D.teams, hName), ta = fplTeam(D.teams, aName); if (!th || !ta || th === ta) return '';
    const POS = { 1: 'gardien', 2: 'défenseur', 3: 'milieu', 4: 'attaquant' };
    const ST = { i: 'blessé', s: 'suspendu', d: 'incertain', u: 'indisponible', n: 'non qualifié' };
    const max = Math.max(1, ...D.elements.filter(p => p.team === th.id || p.team === ta.id).map(p => p.starts || 0));
    const list = t => D.elements.filter(p => p.team === t.id && !['a', 'u'].includes(p.status)).sort((a, b) => (b.starts || 0) - (a.starts || 0) || (b.minutes || 0) - (a.minutes || 0)).slice(0, 8);
    const quand = s => s ? new Date(s).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const row = p => { const cle = (p.starts || 0) >= max * 0.5;
      return `<tr><td>${cle ? '<b>' : ''}${esc(p.web_name)}${cle ? '</b>' : ''} <span class="muted">${POS[p.element_type] || ''}${cle ? ' · titulaire habituel' : ''}</span></td>
        <td>${esc(ST[p.status] || p.status)}${p.chance_of_playing_next_round != null && p.status === 'd' ? ` · ${p.chance_of_playing_next_round} %` : ''}</td>
        <td class="muted" style="white-space:normal">${esc(p.news || '')}${p.news_added ? ` · ${esc(quand(p.news_added))}` : ''}</td></tr>`; };
    const bloc = t => { const l = list(t); return `<h5 style="margin:10px 0 4px">${esc(t.name)} · ${l.length ? `${l.length} absent${l.length > 1 ? 's' : ''} ou incertain${l.length > 1 ? 's' : ''}` : 'aucun absent signalé'}</h5>${l.length ? `<table class="mini">${l.map(row).join('')}</table>` : ''}`; };
    return `<div class="shl" style="margin-top:14px">Infirmerie officielle de la Premier League</div>${bloc(th)}${bloc(ta)}
      <p class="muted" style="font-size:12px">Source : Fantasy Premier League, mise à jour par la ligue après les conférences de presse (texte d’origine en anglais). En observation : ces absences ne changent pas encore les chances calculées.</p>`;
  }
  const pct0 = v => v == null ? '–' : Math.round(v) + ' %';
  async function face(hName, aName, ffH, ffA, ts) {
    const [wh, wa] = await Promise.all([teamWheel(hName).catch(() => null), teamWheel(aName).catch(() => null)]);
    const maigre = !wh || !wa || wh.items.length < 4 || wa.items.length < 4; // club amateur : tableau presque vide, Flashscore parle mieux
    const secours = maigre && App.universel ? await App.universel.faceAFace(hName, aName, ts).catch(() => null) : null;
    // duel : une ligne par statistique, barre de l'équipe à domicile à gauche, de l'équipe à l'extérieur à droite (rang converti 0-100)
    const duel = () => {
      // une équipe absente de FotMob : pas de tableau à moitié vide, on le dit clairement
      if (secours) return fsFace(secours, hName, aName);
      if (!wh || !wa) return '<p class="why">Comparaison indisponible : FotMob ne répond pas et Flashscore n’a pas ce match (trop ancien ou introuvable). L’analyse ci-dessous reste valable.</p>';
      const labels = TW.map(x => x[1]).filter(t => (wh && wh.items.some(i => i.t === t)) || (wa && wa.items.some(i => i.t === t)));
      const val = (w, t) => { const it = w && w.items.find(i => i.t === t); return it ? Math.round(it.v) : null; };
      const side = (v, o, r) => { const better = v != null && o != null && v > o;
        return `<div class="dside ${r ? 'r' : ''} ${better ? 'up' : ''}"><b class="num">${v == null ? '–' : v}</b><span class="dbar"><i style="width:${v == null ? 0 : Math.max(3, v)}%"></i></span></div>`; };
      const head = (w, n) => `<span class="dteam">${w ? img(TL(w.id)) : ''}${esc((w && w.name) || n)}</span>`;
      return `<div class="duel"><div class="dhead">${head(wh, hName)}<span class="dvs">rang dans son championnat · 100 = le meilleur</span>${head(wa, aName)}</div>
        ${labels.map(t => { const vh = val(wh, t), va = val(wa, t); return `<div class="drow">${side(vh, va, false)}<div class="dlab">${esc(t)}</div>${side(va, vh, true)}</div>`; }).join('')}
        ${!wh || !wa ? `<p class="muted" style="font-size:12px;margin-top:8px">${esc(!wh ? hName : aName)} : statistiques introuvables sur FotMob.</p>` : ''}</div>`;
    };
    // ligne du tableau : [libellé, valeur dom., valeur ext., format, meilleur = 'hi' | 'lo' | '']
    const R = (t, x, y, f = v => n1(v, 2), best = 'hi') => { const ok = x != null && y != null && x !== y && best;
      const gx = ok && (best === 'hi' ? x > y : x < y), gy = ok && !gx;
      return `<tr><td>${t}</td><td class="num ${gx ? 'cw' : ''}">${x == null ? '–' : f(x)}</td><td class="num ${gy ? 'cw' : ''}">${y == null ? '–' : f(y)}</td></tr>`; };
    const h = ffH || {}, a = ffA || {}, min = v => Math.round(v) + '′';
    const form = s => (s || '').split('').map(r => `<span class="fform ${r === 'V' ? 'w' : r === 'D' ? 'l' : 'd'}">${r}</span>`).join('');
    const rank = (k, w) => { const it = w && w.items.find(x => x.t === k); return it ? it.rank : null; };
    const tbl = (ffH || ffA) ? `<div class="ftab"><table class="mini fface"><tr><th></th><th class="num">${esc(hName)}</th><th class="num">${esc(aName)}</th></tr>
      <tr class="fsep"><td colspan="3">Buts (par match)</td></tr>
      ${R(`Marqués : ${esc(hName)} à domicile / ${esc(aName)} à l’extérieur`, h.gfH, a.gfA)}
      ${R(`Encaissés : ${esc(hName)} à domicile / ${esc(aName)} à l’extérieur`, h.gaH, a.gaA, undefined, 'lo')}
      ${R('Marqués en 1re mi-temps', h.g1, a.g1)}${R('Marqués en 2e mi-temps', h.g2, a.g2)}
      ${R('Encaissés en 1re mi-temps', h.c1, a.c1, undefined, 'lo')}${R('Encaissés en 2e mi-temps', h.c2, a.c2, undefined, 'lo')}
      <tr class="fsep"><td colspan="3">Rapidité et fins de match</td></tr>
      ${R('Minute moyenne du 1er but marqué', h.fm, a.fm, min, 'lo')}
      ${R('Marque avant la 15e minute', h.p15, a.p15, pct0)}
      ${R('Ouvre le score (matchs avec but)', h.open, a.open, pct0)}
      ${R('Buts marqués après la 75e', h.late, a.late)}${R('Buts encaissés après la 75e', h.lateC, a.lateC, undefined, 'lo')}
      <tr class="fsep"><td colspan="3">Jeu (par match)</td></tr>
      ${R('Tirs', h.sh, a.sh, v => n1(v, 1))}${R('Tirs cadrés', h.sot, a.sot, v => n1(v, 1))}${R('Tirs concédés', h.shC, a.shC, v => n1(v, 1), 'lo')}${R('Possession', h.poss, a.poss, pct0)}
      ${R('Classement FotMob : note', rank('Note', wh), rank('Note', wa), v => v + 'e', 'lo')}
      <tr><td>Forme (5 derniers)</td><td class="num">${form(h.form)}</td><td class="num">${form(a.form)}</td></tr></table></div>
      <p class="muted" style="font-size:12px">Tableau calculé sur leurs ${h.n || 0} et ${a.n || 0} derniers matchs toutes compétitions (minutes des buts : ${h.nd || 0} et ${a.nd || 0} matchs détaillés). En vert : le meilleur des deux. Affichage seulement : ces chiffres ne modifient pas les chances calculées.</p>` : '<p class="why">Pas assez de matchs joués pour le tableau.</p>';
    if (secours) return duel() + (ffH || ffA ? tbl : ''); // comparaison Flashscore : ni la légende FotMob, ni un « pas assez de matchs » trompeur
    return `${duel()}<p class="muted" style="font-size:12px">Défense : 100 = encaisse le moins. En gras : la meilleure des deux.</p>${tbl}`;
  }
  /* ---------- FOOT : compos et absents de n'importe quel match (FotMob, 558 championnats) ---------- */
  const UNAV = { injury: 'blessé', suspension: 'suspendu', international: 'en sélection', internationalDuty: 'en sélection' };
  const RET = s => String(s).replace(/^Early /, 'début ').replace(/^Mid /, 'mi-').replace(/^Late /, 'fin ').replace('A few days', 'quelques jours').replace('Back in training', 'reprend l’entraînement').replace(/About (\S+) weeks?/, 'environ $1 semaine(s)').replace(/About (\S+) days?/, 'environ $1 jour(s)')
    .replace(/January|February|March|April|May|June|July|August|September|October|November|December/, m => ({ January: 'janvier', February: 'février', March: 'mars', April: 'avril', May: 'mai', June: 'juin', July: 'juillet', August: 'août', September: 'septembre', October: 'octobre', November: 'novembre', December: 'décembre' })[m]).replace('Unknown', 'inconnu');
  async function compos(hName, aName, ts, again) {
    const s = best(await suggest(hName, 'team'), hName); if (!s) return '';
    const j = await fm(`data/teams?id=${s.id}`), F = (j && j.fixtures && j.fixtures.allFixtures && j.fixtures.allFixtures.fixtures) || [];
    const ow = NZ(aName).split(' ').filter(w => w.length > 2);
    const opp = x => { const o = x.home.id === +s.id ? x.away : x.home; return ow.some(w => NZ(o.name).split(' ').includes(w)); };
    const t0 = ts || Date.now(), m = F.filter(opp).sort((x, y) => Math.abs(Date.parse(x.status.utcTime) - t0) - Math.abs(Date.parse(y.status.utcTime) - t0))[0];
    if (!m || Math.abs(Date.parse(m.status.utcTime) - t0) > 3 * 86400e3) return again ? '' : compos(aName, hName, ts, true);
    const d = await fm(`data/matchDetails?matchId=${m.id}`), L = d && d.content && d.content.lineup;
    if (!L || !L.homeTeam) return '<p class="muted" style="font-size:13px">Compos pas encore publiées sur FotMob.</p>';
    const off = !['predicted', 'lastStarting11'].includes(L.lineupType) && (L.homeTeam.starters || []).length >= 11, last = L.lineupType === 'lastStarting11';
    const pl = (p, T) => `${p.shirtNumber ? `<span class="muted">${esc(p.shirtNumber)}</span> ` : ''}${entLink('player', p.name, ` data-team="${esc(T.name)}"`)}${p.performance && p.performance.rating ? ` <span class="muted">${esc(p.performance.rating)}</span>` : ''}`;
    const un = p => `${entLink('player', p.name, '')} <span class="muted">${esc(UNAV[(p.unavailability || {}).type] || (p.unavailability || {}).type || 'absent')}${(p.unavailability || {}).expectedReturn ? ` · retour ${esc(RET(p.unavailability.expectedReturn))}` : ''}</span>`;
    const col = T => `<div><div class="fcn">${esc(T.name)}${T.formation ? ` <span class="muted">${esc(T.formation)}</span>` : ''}</div>
      ${(T.starters || []).length ? `<div class="ftops">${T.starters.map(p => `<div>${pl(p, T)}</div>`).join('')}</div>` : ''}
      ${(T.unavailable || []).length ? `<div class="shl" style="margin-top:8px">Absents</div><div class="ftops">${T.unavailable.map(p => `<div>${un(p)}</div>`).join('')}</div>` : '<p class="muted" style="font-size:12px">Aucun absent signalé.</p>'}</div>`;
    return `<div class="shl" style="margin-top:14px">${off ? 'Compositions officielles' : last ? 'Dernier onze aligné' : 'Compositions probables'} · absents</div><div class="fcmpw">${col(L.homeTeam)}${col(L.awayTeam)}</div>
      <p class="muted" style="font-size:12px">FotMob, match du ${esc(new Date(m.status.utcTime).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}. ${off ? 'Compo officielle.' : `${last ? 'Pas encore la compo du match : onze de leur dernier match (un joueur absent peut y figurer). ' : ''}Compo officielle environ 1 h avant le match.`}</p>`;
  }
  async function openFace(hName, aName, ffH, ffA, ts) {
    const hd = `<div class="shhead"><div class="shsub">Face-à-face</div><div class="shtitle">${esc(hName)} – ${esc(aName)}</div></div>`;
    App.ui.sheet(hd, `<div class="fiche">${wait('Chargement des deux équipes…')}</div>`);
    let html; try { const [f, c, i] = await Promise.all([face(hName, aName, ffH, ffA, ts), compos(hName, aName, ts).catch(() => ''), infirmerie(hName, aName).catch(() => '')]); html = f + i + c; } catch (e) { html = `<p class="why">Face-à-face indisponible (${esc(e.message)}).</p>`; }
    App.ui.sheet(hd, `<div class="fiche">${html}</div>`);
  }

  /* ---------- TOUS SPORTS : TheSportsDB (clé publique gratuite) quand FotMob / ESPN ne connaissent pas l'équipe ----------
     KHL, hockey et basket européens, handball, volley, rugby, petites ligues de foot. Clé gratuite : 10 joueurs par équipe. */
  const TS = 'https://www.thesportsdb.com/api/v1/json/123/';
  const TSP = { soccer: 'Soccer', hockey: 'Ice Hockey', basket: 'Basketball', basketball: 'Basketball', handball: 'Handball', volley: 'Volleyball', rugby: 'Rugby', tennis: 'Tennis' };
  const tsj = u => fetch(TS + u).then(r => r.ok ? r.json() : null).catch(() => null);
  async function tsdbTeam(name, ctx) {
    const j = await tsj(`searchteams.php?t=${encodeURIComponent(name)}`);
    const L = ((j && j.teams) || []).filter(t => !ctx.sp || !TSP[ctx.sp] || t.strSport === TSP[ctx.sp]);
    const t = L.sort((a, b) => (NZ(b.strTeam) === NZ(name)) - (NZ(a.strTeam) === NZ(name)))[0];
    if (!t) return null;
    const [ev, nx, pl] = await Promise.all([tsj(`eventslast.php?id=${t.idTeam}`), tsj(`eventsnext.php?id=${t.idTeam}`), tsj(`lookup_all_players.php?id=${t.idTeam}`)]);
    const last = (ev && ev.results) || [], next = (nx && nx.events) || [], players = (pl && pl.player) || [];
    const evRow = e => `<tr><td class="num muted">${esc(e.dateEvent || '')}</td><td>${esc(e.strHomeTeam)} – ${esc(e.strAwayTeam)}</td><td class="num">${e.intHomeScore != null ? `${esc(e.intHomeScore)}-${esc(e.intAwayScore)}` : ''}</td><td class="muted">${esc(e.strLeague || '')}</td></tr>`;
    const desc = (t.strDescriptionFR || t.strDescriptionEN || '').split('\n')[0].slice(0, 420);
    return `<div class="fhead">${t.strBadge ? `<img src="${esc(t.strBadge)}" alt="" onerror="this.remove()">` : ''}<div><div class="ft">${esc(t.strTeam)}</div><div class="fs">${esc([t.strLeague, t.strCountry, t.strStadium].filter(Boolean).join(' · '))}</div></div></div>
      ${tiles([t.intFormedYear && ['Fondé en', esc(t.intFormedYear), ''], t.strStadium && ['Salle / stade', esc(t.strStadium), esc(t.intStadiumCapacity ? `${t.intStadiumCapacity} places` : '')], players.length && ['Joueurs listés', players.length, 'version gratuite : 10 au plus']])}
      ${desc ? `<p class="muted" style="font-size:13px">${esc(desc)}${desc.length >= 420 ? '…' : ''}</p>` : ''}
      ${last.length || next.length ? `<div class="ftab"><table class="mini"><tr><th>Date</th><th>Match</th><th>Score</th><th>Compétition</th></tr>${[...next.slice(0, 3), ...last].map(evRow).join('')}</table></div>` : ''}
      ${players.length ? `<div class="shl" style="margin-top:12px">Joueurs</div><div class="ftops">${players.map(p => `<div>${img(p.strCutout || p.strThumb, 'ph')}${entLink('player', p.strPlayer, ` data-sp="${esc(ctx.sp || '')}" data-team="${esc(t.strTeam)}"`)} <span class="muted">${esc([p.strPosition, p.strNationality].filter(Boolean).join(' · '))}</span></div>`).join('')}</div>` : ''}
      <p class="muted" style="font-size:12px">Données TheSportsDB (gratuit). Forme récente et chances du match : dans le pari (modèle simple, 10 derniers matchs Flashscore).</p>`;
  }
  async function tsdbPlayer(name, ctx) {
    const j = await tsj(`searchplayers.php?p=${encodeURIComponent(name)}`);
    const L = ((j && j.player) || []).filter(p => !ctx.sp || !TSP[ctx.sp] || p.strSport === TSP[ctx.sp]);
    const p = L.sort((a, b) => (ctx.team && NZ(b.strTeam).includes(NZ(ctx.team).split(' ')[0]) ? 1 : 0) - (ctx.team && NZ(a.strTeam).includes(NZ(ctx.team).split(' ')[0]) ? 1 : 0))[0];
    if (!p) return null;
    const age = p.dateBorn ? Math.floor((Date.now() - Date.parse(p.dateBorn)) / (365.25 * 86400e3)) : null;
    const desc = (p.strDescriptionFR || p.strDescriptionEN || '').split('\n')[0].slice(0, 500);
    return `<div class="fhead">${img(p.strCutout || p.strThumb, 'ph')}<div><div class="ft">${esc(p.strPlayer)}</div><div class="fs">${esc([p.strPosition, p.strTeam].filter(Boolean).join(' · '))}</div></div></div>
      <div class="finfo">${[['Âge', age ? `${age} ans` : ''], ['Pays', p.strNationality], ['Taille', p.strHeight], ['Poids', p.strWeight], ['Numéro', p.strNumber]].filter(x => x[1]).map(([k, v]) => `<span><span class="muted">${k}</span> ${esc(v)}</span>`).join('')}</div>
      ${desc ? `<p class="muted" style="font-size:13px">${esc(desc)}${desc.length >= 500 ? '…' : ''}</p>` : ''}
      <p class="muted" style="font-size:12px">Données TheSportsDB (gratuit).</p>`;
  }
  const failed = h => !h || /class="why"/.test(h.slice(0, 200));

  /* ---------- KHL : API officielle (gratuite, ouverte) : stats de la saison + maximum de la ligue. Noms en cyrillique → translittérés ---------- */
  const KA = 'https://khl.api.webcaster.pro/api/khl_mobile/';
  const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  const lat = s => String(s || '').toLowerCase().split('').map(c => TR[c] ?? c).join('');
  // squelette tolérant aux variantes (Daryin / Darin, Khabarovsk / Habarovsk, Ovechkin / Ovetchkine)
  const sk = s => NZ(lat(s)).replace(/[^a-z]/g, '').replace(/kh/g, 'h').replace(/tch/g, 'ch').replace(/ts/g, 'c').replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
  const kj = u => fetch(KA + u).then(r => r.ok ? r.json() : null).catch(() => null);
  let khlTeams = null; const khlRoster = new Map();
  async function khlTeamId(team) {
    khlTeams = khlTeams || (await kj('teams_v2')) || [];
    const toks = NZ(team).split(/[\s.-]+/).filter(w => w.length > 2).map(sk), hit = n => String(n || '').split(/[\s-]+/).filter(w => w.length > 2).some(w => toks.includes(sk(w)));
    // nom (2 points) + ville (1 point) : Barys Astana ≠ Ak Bars, CSKA ≠ Spartak (Moscou)
    const sc = x => 2 * hit(x.name) + hit(x.location), t = khlTeams.map(x => x.team).filter(sc).sort((a, b) => sc(b) - sc(a))[0];
    return t ? t.id : null;
  }
  async function roster(id) {
    if (khlRoster.has(id)) return khlRoster.get(id);
    const all = [];
    for (let pg = 1; pg <= 6; pg++) { const d = await kj(`players_v2?q[team_id_eq]=${id}&page=${pg}`); if (!d || !d.length) break; all.push(...d.map(x => x.player)); if (d.length < 16) break; }
    khlRoster.set(id, all); return all;
  }
  const KS = { gp: 'Matchs', pts: 'Points', g: 'Buts', a: 'Passes', pm: '+/-', toi_avg: 'Temps de jeu / match', sog: 'Tirs', fow: 'Mises au jeu gagnées', pim: 'Pénalités (min)', gaa: 'Buts encaissés / match', svp: 'Arrêts %', so: 'Blanchissages', w: 'Victoires' };
  const kv = (id, v) => /_avg$/.test(id) && id !== 'pim_avg' ? `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}` : esc(Math.round(v * 100) / 100);
  function khlBars(p) {
    const st = (p.stats || []).filter(s => KS[s.id] && s.val != null && s.max);
    if (!st.length) return '';
    return `<div class="shl" style="margin-top:12px">Saison KHL (barre = part du meilleur de la ligue)</div><div class="ftab"><table class="mini">${st.map(s => `<tr><td>${KS[s.id]}</td><td class="num">${kv(s.id, s.val)}</td><td style="width:45%"><div style="background:var(--line,#ddd);border-radius:3px;height:8px"><div style="width:${Math.max(0, Math.min(100, 100 * s.val / s.max))}%;height:8px;border-radius:3px;background:var(--acc,#2a7)"></div></div></td><td class="num muted">${kv(s.id, s.max)}</td></tr>`).join('')}</table></div>`;
  }
  async function khlPlayer(name, team) {
    const id = team && await khlTeamId(team); if (!id) return '';
    const parts = NZ(name).split(/\s+/).filter(w => w.length > 1).map(sk);
    const p = (await roster(id)).find(x => { const ru = String(x.name).split(/\s+/).map(sk); return ru[0] && parts.includes(ru[0]) && (ru.length < 2 || parts.length < 2 || parts.some(w => w[0] === (ru[1] || '')[0])); });
    if (!p) return '';
    const g = (p.stats || []).find(s => s.id === 'gp');
    return `${khlBars(p)}<p class="muted" style="font-size:12px">${g ? `${esc(g.val)} matchs cette saison. ` : ''}Source : API officielle KHL.</p>`;
  }
  async function khlTeam(team) {
    const id = await khlTeamId(team); if (!id) return '';
    const v = (p, k) => +(((p.stats || []).find(s => s.id === k) || {}).val) || 0;
    const top = (await roster(id)).filter(p => v(p, 'gp') > 0).sort((a, b) => v(b, 'pts') - v(a, 'pts')).slice(0, 10);
    if (!top.length) return '';
    return `<div class="shl" style="margin-top:12px">Meilleurs marqueurs KHL de la saison</div><div class="ftab"><table class="mini"><tr><th>Joueur</th><th class="num">MJ</th><th class="num">B</th><th class="num">A</th><th class="num">Pts</th></tr>${top.map(p => `<tr><td>${esc(lat(p.name).replace(/\b\w/g, c => c.toUpperCase()))}</td><td class="num">${v(p, 'gp')}</td><td class="num">${v(p, 'g')}</td><td class="num">${v(p, 'a')}</td><td class="num">${v(p, 'pts')}</td></tr>`).join('')}</table></div><p class="muted" style="font-size:12px">Source : API officielle KHL (noms translittérés du russe).</p>`;
  }

  /* ---------- ouverture ---------- */
  async function open(kind, name, ctx = {}) {
    const title = kind === 'team' ? 'Fiche équipe' : 'Fiche joueur';
    App.ui.sheet(`<div class="shhead"><div class="shsub">${title}</div></div>`, `<div class="fiche">${wait('Recherche de ' + name + '…')}</div>`);
    let html;
    try {
      const soccer = !ctx.sp || ctx.sp === 'soccer';
      html = ctx.sp === 'tennis' ? await tennisPlayer(name, ctx) : soccer ? (kind === 'team' ? await footTeam(name, ctx) : await footPlayer(name, ctx)) : (kind === 'team' ? await espnTeam(name, ctx).catch(() => '') : await espnPlayer(name, ctx).catch(() => ''));
      // inconnu de FotMob / ESPN (KHL, handball, volley, petites ligues) : TheSportsDB
      if (failed(html) && ctx.sp !== 'tennis') { const alt = kind === 'team' ? await tsdbTeam(name, ctx) : await tsdbPlayer(name, ctx); if (alt) html = alt;
        // hockey hors NHL : stats KHL officielles si l'équipe est en KHL
        if (ctx.sp === 'hockey') { const tms = [ctx.team, (/class="fs">[^<]*·\s*([^<]+)</.exec(html || '') || [])[1]].filter(Boolean); let k = '';
          if (kind === 'team') k = await khlTeam(name).catch(() => ''); else for (const tm of tms) { k = await khlPlayer(name, tm).catch(() => ''); if (k) break; }
          if (k) html = (html || '') + k; } }
      if (!html) html = `<p class="why">Aucune fiche trouvée pour « ${esc(name)} ».</p>`;
    } catch (e) { html = `<p class="why">La fiche n’a pas pu être chargée (${esc(e.message)}).</p>`; }
    App.ui.sheet(`<div class="shhead"><div class="shsub">${title}</div></div>`, `<div class="fiche">${html}</div>`);
  }

  /* ---------- noms cliquables partout ----------
     Après chaque affichage, les noms d'équipes et de joueurs connus (matchs et paris du jour) deviennent cliquables. */
  let names = null, namesFor = null, hist = null, histAt = 0;
  // matchs et joueurs des jours passés (Historique, Portefeuille, Mon compte) : relus toutes les 5 minutes
  async function loadHist() {
    if (Date.now() - histAt < 300e3) return; histAt = Date.now();
    const all = await App.db.all('history').catch(() => []), m = new Map();
    all.forEach(([, v]) => {
      const b = v && v.bet; if (!b || !b.matchName || b.matchName === 'Mon prono') return;
      const sp = b.sport === 'soccer' ? 'soccer' : b.sport, lg = b.ref && b.ref.lg, kind = sp === 'tennis' ? 'player' : 'team';
      const [h, a] = String(b.matchName).split(/\s+-\s+/);
      if (h && a) { if (!m.has(h)) m.set(h, { kind, sp, lg, opp: a }); if (!m.has(a)) m.set(a, { kind, sp, lg, opp: h }); }
      if (b.settle && b.settle.pn && !m.has(b.settle.pn)) m.set(b.settle.pn, { kind: 'player', sp, team: '' });
      // analyse gardée avec le pari : buteurs des deux équipes, noms courts (PSG…)
      const an = b.an;
      if (an && sp === 'soccer') {
        (an.scorers || []).forEach(x => x && x.name && !m.has(x.name) && m.set(x.name, { kind: 'player', sp, team: '' }));
        const mh = an.match || {};
        [[mh.h, mh.a], [mh.a, mh.h]].forEach(([t, o]) => { if (t && t.short && !m.has(t.short)) m.set(t.short, { kind: 'team', sp, lg, opp: o && o.name }); if (t && t.name && !m.has(t.name)) m.set(t.name, { kind: 'team', sp, lg, opp: o && o.name }); });
      }
    });
    hist = m; namesFor = null; schedule();
  }
  function buildNames() {
    const r = App.ui.result && App.ui.result();
    loadHist();
    if (namesFor && namesFor === (r || 'aucun')) return names;
    const m = new Map(), add = (n, v) => { n = String(n || '').trim(); if ((n.length >= 4 || /^[A-Z0-9]{3}$/.test(n)) && !m.has(n)) m.set(n, v); }; // sigles : PSG, OM…
    ((r && r.analyses) || []).forEach(a => {
      const x = a && a.match; if (!x) return;
      // tennis : les deux joueurs
      if (x.players && x.players.length === 2) { x.players.forEach((p, i) => add(p.name, { kind: 'player', sp: 'tennis', lg: x.lg, opp: x.players[1 - i].name })); return; }
      if (!x.h || !x.a) return;
      const sp = a.sport === 'soccer' ? 'soccer' : a.sport, lg = x.lg;
      if (sp === 'soccer') Object.keys((a.compo && a.compo.players) || {}).forEach(n => add(n, { kind: 'player', sp, team: '' }));
      if (sp === 'soccer') (a.scorers || []).forEach(sc => sc && (sc.pn || sc.name) && add(sc.pn || sc.name, { kind: 'player', sp, team: '' }));
      [[x.h, x.a], [x.a, x.h]].forEach(([s, o]) => { const v = { kind: 'team', sp, lg, opp: o.name };
        add(s.name, v); if (App.fr && App.fr.team) add(App.fr.team(s.name), v); if (s.short && (s.short.length >= 5 || /^[A-Z0-9]{3}$/.test(s.short))) add(s.short, v); });
    });
    [...((r && r.top) || []), ...((r && r.all) || [])].forEach(b => { const pn = b && b.settle && b.settle.pn; if (pn) add(pn, { kind: 'player', sp: b.sport === 'soccer' ? 'soccer' : b.sport, team: '' }); });
    if (hist) hist.forEach((v, k) => add(k, v));
    const list = [...m.keys()].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    names = list.length ? { map: m, re: new RegExp(`(^|[^\\p{L}\\p{N}])(${list.join('|')})(?=$|[^\\p{L}\\p{N}])`, 'gu') } : null;
    namesFor = r || 'aucun';
    return names;
  }
  const SKIP = 'button, input, textarea, select, svg, script, style, .ent, .fiche, .noent, [contenteditable], option, label';
  function wrap(root) {
    const N = buildNames(); if (!N) return;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: t => t.nodeValue.length >= 4 && t.parentElement && !t.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const todo = []; let t; while ((t = tw.nextNode())) { N.re.lastIndex = 0; if (N.re.test(t.nodeValue)) todo.push(t); }
    todo.forEach(node => {
      const s = node.nodeValue, frag = document.createDocumentFragment(); let last = 0; N.re.lastIndex = 0; let mm;
      while ((mm = N.re.exec(s))) {
        const st = mm.index + mm[1].length, nm = mm[2], v = N.map.get(nm);
        frag.append(s.slice(last, st));
        const sp = document.createElement('span'); sp.className = 'ent'; sp.textContent = nm; sp.dataset.ent = v.kind; sp.dataset.n = nm;
        if (v.sp) sp.dataset.sp = v.sp; if (v.lg) sp.dataset.lg = v.lg; if (v.opp) sp.dataset.opp = v.opp; sp.title = v.kind === 'team' ? 'Voir le classement et la fiche de l’équipe' : 'Voir la fiche du joueur';
        frag.append(sp); last = st + nm.length;
      }
      frag.append(s.slice(last)); node.replaceWith(frag);
    });
  }
  let busy = false, tm = 0;
  const run = () => { busy = true; try { wrap(document.body); } finally { obs.takeRecords(); busy = false; } };
  function schedule() { clearTimeout(tm); tm = setTimeout(run, 120); }
  const obs = new MutationObserver(() => { if (!busy) schedule(); });
  obs.observe(document.body, { childList: true, subtree: true });
  // clic sur un nom : la fiche s'ouvre (et le clic ne déclenche pas l'ouverture de la carte en dessous)
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('.ent[data-ent]'); if (!el) return;
    e.stopPropagation(); e.preventDefault();
    const fullTeam = el.dataset.n;
    open(el.dataset.ent, fullTeam, { sp: el.dataset.sp, lg: el.dataset.lg, opp: el.dataset.opp, team: el.dataset.team });
  }, true);
  // bouton « Face-à-face » de l'analyse d'un match de foot
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-face]'); if (!b) return;
    const r = App.ui.result && App.ui.result(), a = r && (r.analyses || []).find(x => String(x.match.id) === b.dataset.face);
    const d = a && a.dossier;
    openFace(b.dataset.h, b.dataset.a, d && d.h && d.h.ff, d && d.a && d.a.ff, +b.dataset.ts || (a && a.match.ts) || 0);
  });
  // roues, tableau, compos et absents affichés directement dans l'analyse d'un match de foot (plus derrière un bouton)
  async function autoFace(el) {
    if (el.dataset.done) return; el.dataset.done = '1';
    const r = App.ui.result && App.ui.result(), an = r && (r.analyses || []).find(x => String(x.match.id) === el.dataset.id), dd = an && an.dossier;
    const head = '<div class="shl" style="margin-top:14px">Face-à-face des deux équipes</div>';
    el.innerHTML = head + wait('Chargement des roues…');
    try {
      const ts = +el.dataset.ts || (an && an.match.ts) || 0;
      const [f, c, i] = await Promise.all([face(el.dataset.h, el.dataset.a, dd && dd.h && dd.h.ff, dd && dd.a && dd.a.ff, ts), compos(el.dataset.h, el.dataset.a, ts).catch(() => ''), infirmerie(el.dataset.h, el.dataset.a).catch(() => '')]);
      el.innerHTML = head + f + i + c;
    } catch (e) { el.innerHTML = head + `<p class="why">Roues indisponibles pour ce match (${esc(e.message)}).</p>`; }
  }
  new MutationObserver(() => document.querySelectorAll('[data-faceauto]:not([data-done])').forEach(autoFace)).observe(document.body, { childList: true, subtree: true });
  // photo d'un joueur par FotMob (couvre presque tous les championnats) : recherche par nom, puis image du joueur
  async function playerPhoto(name) {
    const sg = await suggest(name, 'player').catch(() => []);
    const p = best(sg, name) || sg[0];
    return p && p.id ? PH(p.id) : '';
  }
  return { open, wrap, openFace, playerPhoto, infirmerie };
})();
