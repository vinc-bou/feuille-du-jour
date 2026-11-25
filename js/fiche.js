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
  async function fm(path) { // FotMob par le relais (cache 1 h dans la page)
    const hit = mem.get(path); if (hit && Date.now() - hit.t < 3600e3) return hit.j;
    const r = await fetch(`/api/fm?u=${encodeURIComponent(path)}`, { cache: 'no-store' }).catch(() => null);
    const j = r && r.ok ? await r.json().catch(() => null) : null;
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
    const recent = (j.recentMatches || []).slice(0, 6).map(m => `<tr><td class="muted">${new Date(m.matchDate && m.matchDate.utcTime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</td><td>${img(TL(m.opponentTeamId))}${m.isHomeTeam ? '' : '@ '}${esc(m.opponentTeamName)}</td><td class="num">${m.homeScore}-${m.awayScore}</td><td class="num">${m.minutesPlayed || 0}′</td><td class="num">${m.goals ? '⚽'.repeat(m.goals) : ''}${m.assists ? ' 🅰'.repeat(m.assists) : ''}</td><td class="num">${m.ratingProps && m.ratingProps.num ? `<b>${esc(m.ratingProps.num)}</b>` : ''}</td></tr>`).join('');
    return `<div class="fhead"><img class="ph" src="https://images.fotmob.com/image_resources/playerimages/${s.id}.png" alt="" onerror="this.remove()"><div><div class="ft">${esc(j.name)}</div>
      <div class="fs">${esc(POS[pos] || pos || '')} · ${j.primaryTeam ? img(TL(j.primaryTeam.teamId)) + entLink('team', j.primaryTeam.teamName, ' data-sp="soccer"') : ''}${mv ? ` · valeur ≈ ${n1(mv.value / 1e6, 1)} M€` : ''}</div></div></div>
      ${inj ? `<p class="warn">Blessé : ${esc(inj.name || '')}${inj.expectedReturn ? ` · retour prévu ${esc(inj.expectedReturn.expectedReturnFallback || '')}` : ''}</p>` : ''}
      <div class="finfo">${info}</div>
      ${tiles((ml.stats || []).filter(x => /^(Goals|Assists|Matches|Started|Rating|FotMob rating)$/.test(x.title)).map(x => [fr(x.title), esc(x.value), x.title === 'Matches' ? esc(`${ml.leagueName || ''} ${ml.season || ''}`) : '']))}
      ${tr.length >= 3 ? `<div class="fradarw">${radar(tr.map(x => ({ t: fr(x.title), v: x.value * 100 })))}<p class="muted">Son profil face aux joueurs du même poste (centiles : 100 = le meilleur, 50 = la moyenne).</p></div>` : ''}
      ${ml.stats ? `<div class="frow"><span class="shl">${esc(ml.leagueName || '')} ${esc(ml.season || '')}</span>${ml.stats.map(x => `<span class="fchip">${esc(fr(x.title))} <b class="num">${esc(x.value)}</b></span>`).join('')}</div>` : ''}
      ${tr.length ? `<div class="fsec"><div class="shl">${esc((j.traits.title || '').replace('Stats compared to other', 'Comparé aux autres').replace('forwards', 'attaquants').replace('midfielders', 'milieux').replace('defenders', 'défenseurs').replace('keepers', 'gardiens'))}</div>${tr.map(x => `<div class="fst"><span>${esc(fr(x.title))}</span><span></span>${bar(x.value * 100)}<b class="num pc ${pctCls(x.value * 100)}">${Math.round(x.value * 100)}</b></div>`).join('')}</div>` : ''}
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
    const g = groups.find(x => ((x.standings || {}).entries || []).some(e => NZ(e.team.displayName).includes(NZ(name)) || NZ(name).includes(NZ(e.team.shortDisplayName || '~')))) || groups[0];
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
  async function espnPlayer(name, ctx) {
    const sp = ESP[ctx.sp] || 'basketball', lg = ctx.lg || 'nba';
    const j = await espn(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(name)}&limit=5`);
    const c = ((j && j.results) || []).filter(r => r.type === 'player').flatMap(r => r.contents || [])[0];
    const id = c && (String(c.uid || '').match(/a:(\d+)/) || [])[1];
    if (!id) return `<p class="why">Joueur introuvable : « ${esc(name)} ».</p>`;
    const o = await espn(`https://site.web.api.espn.com/apis/common/v3/sports/${sp}/${lg}/athletes/${id}/overview`);
    const S = o && o.statistics, sp0 = S && (S.splits || [])[0];
    const FRB = { GP: 'Matchs', MIN: 'Minutes', 'FG%': 'Tirs %', '3P%': '3 pts %', 'FT%': 'Lancers %', REB: 'Rebonds', AST: 'Passes', BLK: 'Contres', STL: 'Interceptions', PF: 'Fautes', TO: 'Balles perdues', PTS: 'Points', G: 'Buts', A: 'Passes', '+/-': '+/-', PIM: 'Pénalités (min)', SOG: 'Tirs', 'S%': 'Tirs %', PPG: 'Buts en supériorité', TOI: 'Temps de glace' };
    return `<div class="fhead"><img class="ph" src="https://a.espncdn.com/i/headshots/${lg}/players/full/${id}.png" alt="" onerror="this.remove()"><div><div class="ft">${esc(c.displayName)}</div><div class="fs">${esc(c.subtitle || '')}</div></div></div>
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

  /* ---------- ouverture ---------- */
  async function open(kind, name, ctx = {}) {
    const title = kind === 'team' ? 'Fiche équipe' : 'Fiche joueur';
    App.ui.sheet(`<div class="shhead"><div class="shsub">${title}</div></div>`, `<div class="fiche">${wait('Recherche de ' + name + '…')}</div>`);
    let html;
    try {
      const soccer = !ctx.sp || ctx.sp === 'soccer';
      html = ctx.sp === 'tennis' ? await tennisPlayer(name, ctx) : soccer ? (kind === 'team' ? await footTeam(name, ctx) : await footPlayer(name, ctx)) : (kind === 'team' ? await espnTeam(name, ctx) : await espnPlayer(name, ctx));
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
  return { open, wrap };
})();
