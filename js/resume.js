/* Résumé en direct d'un match (onglet « En direct ») : score par période, fil du match (buts et passeurs, cartons, penalties)
   et statistiques principales, lus sur Flashscore via le relais /api/fs. Ouvert d'office sous les matchs où un pari est joué,
   repliable pour les autres ; mis à jour chaque minute avec les scores. Affichage seulement : rien n'est réglé ici. */
App.resume = (() => {
  const SPN = { soccer: 1, basket: 3, hockey: 4, nfl: 5, ncaa: 5, handball: 7, rugby: 8, volley: 12, darts: 14, snooker: 15 };
  const H = 3600e3, DAY = 24 * H;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const N = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set(['fc', 'sc', 'cf', 'ac', 'afc', 'club', 'the', 'hc', 'bc', 'vc', 'fk', 'sk', 'cd', 'ud', 'sd', 'de', 'du', 'la', 'le', 'les', 'des', 'and', 'et', 'as', 'us', 'rc', 'bk', 'if', 'ik', 'sv', 'tsg', 'vfb', 'vfl']);
  const toks = s => N(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w));
  // un mot du nom de l'app retrouvé dans le nom Flashscore (même mot, ou même début sur 4 lettres)
  const hits = (a, b) => { const B = toks(b); return toks(a).filter(w => B.some(x => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w.slice(0, 4)) && w.startsWith(x.slice(0, 4)))))).length; };
  const offOf = ts => { const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(ts); b.setHours(0, 0, 0, 0); return Math.round((b - a) / DAY); };
  const blocks = txt => txt.split('¬~').map(blk => blk.split('¬').map(kv => { const i = kv.indexOf('÷'); return i > 0 ? [kv.slice(0, i), kv.slice(i + 1)] : null; }).filter(Boolean));
  const get = async (q, ttl, cache) => {
    const hit = cache.get(q); if (hit && Date.now() - hit.t < ttl) return hit.v;
    const r = await fetch('/api/fs?' + q, { cache: 'no-store' }).catch(() => null);
    const v = r && r.ok ? await r.text() : null;
    if (v != null) cache.set(q, { t: Date.now(), v });
    return v || (hit && hit.v) || '';
  };
  const feeds = new Map(), details = new Map(), found = new Map(), lastHtml = new Map(); // dernier résumé affiché (pas de clignotement)

  // le match Flashscore d'un pari : id déjà connu (paris « universels »), sinon cherché par équipes et heure de début
  async function find(b) {
    if (b.ref && b.ref.fsId) return { sp: b.ref.sp, id: b.ref.fsId };
    const sp = SPN[b.sport], k = `${b.sport}|${b.matchName}|${b.ts}`;
    if (!sp || !b.matchName || !b.ts) return null;
    if (found.has(k)) return found.get(k);
    const [h, a] = String(b.matchName).split(/ - | – | vs /);
    let best = null;
    for (const off of new Set([offOf(b.ts), offOf(b.ts) - 1, offOf(b.ts) + 1])) {
      if (off < -7 || off > 7) continue;
      const txt = await get(`sp=${sp}&off=${off}`, 5 * 60e3, feeds);
      for (const f of blocks(txt).map(Object.fromEntries)) {
        if (!f.AA || !f.AE || !f.AF) continue;
        const dt = Math.abs(+f.AD * 1000 - b.ts); if (dt > 3 * H) continue;
        const sh = hits(h, f.AE), sa = hits(a, f.AF);
        const sc = sh + sa + (dt <= 15 * 60e3 ? 0.5 : 0);
        // les deux équipes reconnues, ou une seule mais à la bonne heure
        if ((sh && sa) || ((sh || sa) && dt <= 15 * 60e3)) if (!best || sc > best.sc) best = { sp, id: f.AA, sc };
      }
    }
    const v = best ? { sp: best.sp, id: best.id } : null;
    if (v) found.set(k, v);
    return v;
  }

  const PER = [[/^1st Half$/, '1re mi-temps'], [/^2nd Half$/, '2e mi-temps'], [/^Extra Time$/, 'Prolongation'], [/^Penalties$/, 'Tirs au but'],
    [/^(\d)(st|nd|rd|th) Quarter$/, (m, n) => `${n}${n === '1' ? 'er' : 'e'} quart-temps`], [/^(\d)(st|nd|rd|th) Period$/, (m, n) => `${n}${n === '1' ? 'er' : 'e'} tiers-temps`],
    [/^Overtime$/, 'Prolongation'], [/^(\d)(st|nd|rd|th) Set$/, (m, n) => `${n}${n === '1' ? 'er' : 'e'} set`], [/^Set (\d)$/, (m, n) => `${n}${n === '1' ? 'er' : 'e'} set`]];
  const perFr = s => { for (const [re, t] of PER) if (re.test(s)) return s.replace(re, t); return s; };
  const ICON = { 'Goal': '⚽', 'Own goal': '⚽', 'Penalty': '⚽', 'Penalty missed': '❌', 'Yellow Card': '🟨', 'Red Card': '🟥', 'Yellow Card / Red Card': '🟥' };
  const STATS = [['Ball possession', 'Possession'], ['Expected goals (xG)', 'xG (occasions)'], ['Total shots', 'Tirs'], ['Shots on target', 'Tirs cadrés'], ['Corner kicks', 'Corners'],
    ['Yellow cards', 'Cartons jaunes'], ['Red cards', 'Cartons rouges'], ['Fouls', 'Fautes'], ['Offsides', 'Hors-jeu'],
    ['Field goals %', 'Réussite aux tirs'], ['3-point field goals made', 'Paniers à 3 points'], ['Free throws made', 'Lancers francs réussis'], ['Rebounds', 'Rebonds'], ['Assists', 'Passes décisives'], ['Turnovers', 'Balles perdues'],
    ['Shots on goal', 'Tirs au but'], ['Penalties', 'Pénalités'], ['Power play goals', 'Buts en supériorité'], ['Faceoffs won', 'Mises au jeu gagnées'],
    ['Aces', 'Aces'], ['Double faults', 'Doubles fautes'], ['Break points converted', 'Balles de break gagnées'], ['180 thrown', '180'], ['Average (3 darts)', 'Moyenne (3 fléchettes)']];
  // statistique que le pari regarde, mise en avant
  const betStat = lbl => { const t = N(lbl); return /corner/.test(t) ? 'Corner kicks' : /carton/.test(t) ? 'Yellow cards' : /tirs? cadr/.test(t) ? 'Shots on target' : /\btirs?\b/.test(t) ? 'Total shots' : /faute/.test(t) ? 'Fouls' : /hors jeu/.test(t) ? 'Offsides' : null; };

  async function html(b, names, labels) {
    const m = await find(b);
    if (!m) return '<p class="rsm-no">Résumé indisponible : match introuvable sur Flashscore.</p>';
    const [su, st] = await Promise.all([get(`sp=${m.sp}&su=${m.id}`, 55e3, details), get(`sp=${m.sp}&st=${m.id}`, 55e3, details)]);
    // périodes et incidents
    const per = [], inc = [];
    for (const kv of blocks(su)) {
      const f = Object.fromEntries(kv);
      if (f.AC) { if (f.IG !== undefined || f.IH !== undefined) per.push({ n: perFr(f.AC), h: f.IG, a: f.IH }); continue; }
      if (!f.IA) continue;
      const items = []; let cur = null;
      kv.forEach(([k, v]) => { if (k === 'IF') { cur = { n: v }; items.push(cur); } else if (k === 'IK' && cur) cur.k = v; });
      const main = items.find(x => ICON[x.k]);
      if (!main) continue;
      const ass = items.find(x => x.k === 'Assistance');
      inc.push({ side: f.IA === '1' ? 0 : 1, min: f.IB || '', k: main.k, n: main.n, ass: ass && ass.n });
    }
    // statistiques du match entier (premier bloc)
    const stats = []; let part = -1;
    for (const kv of blocks(st)) { const f = Object.fromEntries(kv); if (f.SE) part++; if (part > 0) break; if (f.SG && !stats.some(x => x.n === f.SG)) stats.push({ n: f.SG, h: f.SH, a: f.SI }); }
    const want = labels.map(betStat).filter(Boolean);
    const perH = per.length ? `<div class="rsm-per">${per.map(p => `<span>${esc(p.n)} <b class="num">${esc(p.h ?? '–')}-${esc(p.a ?? '–')}</b></span>`).join('')}</div>` : '';
    const incH = inc.length ? `<ul class="rsm-inc">${inc.slice().reverse().map(x => {
      const what = x.k === 'Own goal' ? ' (contre son camp)' : x.k === 'Penalty' ? ' (penalty)' : x.k === 'Penalty missed' ? ' (penalty manqué)' : '';
      return `<li class="${x.side ? 'aw' : 'hm'}"><span class="num rsm-min">${esc(x.min)}</span><span class="rsm-ic">${ICON[x.k]}</span><span>${esc(x.n)}${what}${x.ass ? ` <small>passe : ${esc(x.ass)}</small>` : ''} <small class="rsm-tm">${esc(names[x.side] || '')}</small></span></li>`; }).join('')}</ul>` : '';
    const rows = STATS.map(([en, fr]) => { const s = stats.find(x => x.n === en); return s ? { ...s, fr, hot: want.includes(en) } : null; }).filter(Boolean)
      .sort((x, y) => y.hot - x.hot).slice(0, 7);
    const stH = rows.length ? `<div class="rsm-st">${rows.map(s => { const h = parseFloat(s.h) || 0, a = parseFloat(s.a) || 0, tot = h + a || 1;
      return `<div class="rsm-sr${s.hot ? ' hot' : ''}"><b class="num">${esc(s.h)}</b><span>${esc(s.fr)}${s.hot && !/%/.test(s.h) ? ` <small>(total ${h + a})</small>` : ''}<i><em style="width:${Math.round(h / tot * 100)}%"></em></i></span><b class="num">${esc(s.a)}</b></div>`; }).join('')}</div>` : '';
    if (!perH && !incH && !stH) return '<p class="rsm-no">Pas encore de détail publié pour ce match.</p>';
    return perH + (incH || (b.sport === 'soccer' ? '<p class="rsm-no">Aucun but ni carton pour l’instant.</p>' : '')) + stH;
  }

  // remplit les blocs ouverts de la page ; groups : clé → { b, names, labels }
  async function fill(root, groups) {
    for (const el of root.querySelectorAll('[data-rsm]')) {
      const det = el.closest('details'); if (det && !det.open) continue;
      const g = groups.get(el.dataset.rsm); if (!g) continue;
      const h = await html(g.b, g.names, g.labels).catch(() => '<p class="rsm-no">Résumé indisponible pour l’instant.</p>');
      lastHtml.set(el.dataset.rsm, h);
      if (el.isConnected && el.innerHTML !== h) el.innerHTML = h;
    }
  }
  return { fill, find, last: k => lastHtml.get(k) };
})();
