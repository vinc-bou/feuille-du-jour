/* Fiche de l'adhérent (pseudo, mail, âge, région, sport préféré, club de cœur) et bloc « Mon club » de l'accueil :
   prochain match, derniers résultats, classement autour du club et actualité (données publiques ESPN). */
App.club = (() => {
  const API = 'https://site.api.espn.com/apis/site/v2/sports';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const REGIONS = ['Auvergne-Rhône-Alpes', 'Bourgogne-Franche-Comté', 'Bretagne', 'Centre-Val de Loire', 'Corse', 'Grand Est', 'Hauts-de-France',
    'Île-de-France', 'Normandie', 'Nouvelle-Aquitaine', 'Occitanie', 'Pays de la Loire', 'Provence-Alpes-Côte d’Azur', 'Outre-mer', 'Hors de France'];
  const SPORTS = ['Football', 'Tennis', 'Basket', 'Rugby', 'Handball', 'Hockey', 'Volley'];
  // championnats où l'on peut choisir un club (football : ligues de l'app ; basket : NBA)
  const LEAGUES = () => [...App.config.soccer.filter(c => c.type === 'league').map(c => ({ sp: 'soccer', lg: c.id, name: `${c.name} (${c.country || ''})` })),
    { sp: 'basketball', lg: 'nba', name: 'NBA (basket)' }];
  const H = { 'Content-Type': 'application/json', 'X-Analyste': '1' };
  let profil = null;
  const logo = () => profil && profil.club && profil.club.logo ? `<img class="clogo" src="${esc(profil.club.logo)}" alt="">` : '';
  // avatar du profil : écusson du club de cœur (ou initiale du pseudo) + pseudo, à côté de la salutation
  function bg() {
    const g = document.getElementById('greet');
    if (!g) return;
    let av = document.getElementById('avatar');
    if (!profil) { if (av) av.remove(); return; }
    if (!av) { av = document.createElement('a'); av.id = 'avatar'; av.href = '#'; av.dataset.gotab = 'settings'; av.title = 'Mon compte'; g.parentNode.insertBefore(av, g); }
    const url = profil.club && profil.club.logo;
    av.innerHTML = url ? `<img src="${esc(url)}" alt="">` : `<span>${esc((profil.pseudo || '?').slice(0, 1).toUpperCase())}</span>`;
    g.dataset.pseudo = profil.pseudo || '';
    g.textContent = g.textContent.replace(/^(Bonne nuit|Bonjour|Bonsoir).*/, '$1') + (profil.pseudo ? ' ' + profil.pseudo : '');
  }
  const set = p => { profil = p || null; bg(); };
  const get = () => profil;
  const cache = new Map();
  const getJ = async (url, ttl = 1800e3) => {
    const c = cache.get(url);
    if (c && Date.now() - c.t < ttl) return c.j;
    // passe par le serveur (Worker en ligne, serveur.py en local) : certaines adresses ESPN refusent le navigateur
    const r = await fetch('/api/espn?u=' + encodeURIComponent(url.replace('https://site.api.espn.com', '')));
    if (!r.ok) throw new Error('ESPN ' + r.status); // une erreur n'est jamais gardée en cache (24 h sinon)
    const j = await r.json();
    cache.set(url, { j, t: Date.now() });
    return j;
  };

  /* ---------- Formulaire de la fiche ---------- */
  function form(p) {
    p = p || {};
    const c = p.club || {};
    const opt = (list, v, ph) => `<option value="">${ph}</option>` + list.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
    return `<div class="acct-form pform">
      <label>Pseudo<input id="pf-pseudo" maxlength="30" value="${esc(p.pseudo)}" placeholder="Votre pseudo"></label>
      <label>E-mail <span class="muted">(facultatif)</span><input id="pf-mail" type="email" maxlength="120" value="${esc(p.mail)}" placeholder="vous@exemple.fr"></label>
      <label>Âge<input id="pf-age" type="number" min="18" max="110" value="${esc(p.age)}" placeholder="18 ans minimum"></label>
      <label>Région<select id="pf-region">${opt(REGIONS, p.region, 'Choisir…')}</select></label>
      <label>Sport préféré<select id="pf-sport">${opt(SPORTS, p.sport, 'Choisir…')}</select></label>
      <label>Championnat de votre club<select id="pf-lg"><option value="">Aucun club</option>${LEAGUES().map(l => `<option value="${l.sp}|${l.lg}" ${c.lg === l.lg ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <label>Club de cœur<select id="pf-club" data-cur="${esc(c.id || '')}"><option value="">${c.name ? esc(c.name) : '—'}</option></select></label>
      <button class="btn2" data-pf="save">Enregistrer ma fiche</button> <span id="pf-msg" class="muted"></span></div>`;
  }
  async function loadTeams() {
    const lg = document.getElementById('pf-lg'), sel = document.getElementById('pf-club');
    if (!lg || !sel) return;
    if (!lg.value) { sel.innerHTML = '<option value="">—</option>'; return; }
    const [sp, l] = lg.value.split('|');
    sel.innerHTML = '<option value="">Chargement…</option>';
    try {
      const j = await getJ(`${API}/${sp}/${l}/teams`, 86400e3);
      const teams = (j.sports?.[0]?.leagues?.[0]?.teams || []).map(x => x.team).sort((a, b) => a.displayName.localeCompare(b.displayName));
      sel.innerHTML = '<option value="">Choisir le club…</option>' + teams.map(t => `<option value="${esc(t.id)}" data-logo="${esc(t.logos?.[0]?.href || '')}" ${t.id === sel.dataset.cur ? 'selected' : ''}>${esc(t.displayName)}</option>`).join('');
    } catch (e) { sel.innerHTML = '<option value="">Liste indisponible</option>'; }
  }
  async function save() {
    const v = id => document.getElementById(id)?.value || '';
    const msg = t => { const m = document.getElementById('pf-msg'); if (m) m.textContent = t; };
    const lg = v('pf-lg'), sel = document.getElementById('pf-club'), o = sel && sel.selectedOptions[0];
    const club = lg && sel && sel.value ? { sp: lg.split('|')[0], lg: lg.split('|')[1], id: sel.value, name: o.textContent, logo: o.dataset.logo || '' }
      : (lg && profil && profil.club && profil.club.lg === lg.split('|')[1] ? profil.club : null);
    try {
      const r = await fetch('/api/profil', { method: 'PUT', headers: H, body: JSON.stringify({ pseudo: v('pf-pseudo'), mail: v('pf-mail'), age: v('pf-age'), region: v('pf-region'), sport: v('pf-sport'), club }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.err || 'Erreur');
      profil = j; bg(); msg('Fiche enregistrée ✓');
      const ob = document.getElementById('onboard'); if (ob) ob.remove();
      if (App.ui && App.ui.render) App.ui.render();
    } catch (e) { msg(e.message); }
  }
  document.addEventListener('change', e => { if (e.target.id === 'pf-lg') { document.getElementById('pf-club').dataset.cur = ''; loadTeams(); } });
  document.addEventListener('click', e => { if (e.target.closest('[data-pf="save"]')) save(); });

  /* Première connexion : fenêtre pour remplir la fiche */
  function onboard() {
    const me = App.backup.who();
    if (!me || profil || document.getElementById('onboard')) return;
    const d = document.createElement('div');
    d.id = 'onboard';
    d.className = 'onboard';
    d.innerHTML = `<div class="obox"><h3>Bienvenue sur L’Analyste</h3><p class="muted">Complétez votre fiche : votre club de cœur s’affichera sur l’accueil (prochain match, résultats, classement, actualité).</p>${form(null)}
      <p style="margin:8px 0 0"><a href="#" data-pf="later" class="muted">Plus tard</a></p></div>`;
    document.body.appendChild(d);
    d.addEventListener('click', e => { if (e.target.closest('[data-pf="later"]')) { e.preventDefault(); d.remove(); } });
  }

  /* ---------- Bloc « Mon club » ---------- */
  const fmtD = ts => new Date(ts).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const side = (comp, id) => comp.find(x => String(x.team?.id) === String(id));
  const score = s => s == null ? '' : typeof s === 'object' ? (s.displayValue ?? s.value ?? '') : s;
  function html() {
    if (!App.backup.who()) return '';
    if (!profil || !profil.club) return `<section class="card x3 fade" id="myclub0"><div class="cardh">Mon club</div><p class="x3e">Choisissez votre club de cœur dans <a href="#" data-gotab="settings">Réglages › Mon compte</a> : son prochain match, ses résultats, son classement et son actualité s’afficheront ici.</p></section>`;
    return `<div id="myclub" class="clubcards"><section class="card x3 fade"><div class="cardh">${logo()}${esc(profil.club.name)}</div><p class="x3e">Chargement…</p></section></div>`;
  }
  /* Données du club gardées pour les fenêtres (classement complet, résumé, analyse du prochain match) */
  let C = null;
  const nm = t => t?.shortDisplayName || t?.displayName || '';
  const pct = x => Math.round(x * 100) + ' %';
  const dShort = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  // écusson d'une équipe (ESPN)
  const crest = t => {
    const u = t?.logo || t?.logos?.[0]?.href || (C && C.sp === 'soccer' && t?.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png` : '');
    return u ? `<img class="crest" src="${esc(u)}" alt="" loading="lazy">` : '';
  };
  /* Vraie analyse du prochain match : le modèle de l'app (forces d'attaque et de défense, forme, domicile/extérieur,
     possession, fatigue, absents connus, buteurs…) appliqué au championnat du club, quel que soit le jour du match. */
  const real = new Map();
  async function realAnalysis(e) {
    if (C.sp !== 'soccer') return null;
    if (real.has(e.id)) return real.get(e.id);
    const cfg = App.config.soccer.find(c => c.id === C.lg);
    if (!cfg) return null;
    const ymd = new Date(e.date).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
    const [hist, day] = await Promise.all([App.data.soccerHistory(C.lg), App.data.soccerDay(C.lg, ymd)]);
    const fx = (day || []).find(x => String(x.id) === String(e.id));
    if (!fx) return null;
    const now = Date.now(), past = hist.filter(x => x.st === 'post' && x.ts < now);
    const L = App.soccer.buildLeague(cfg, past, now);
    if (!L) return null;
    const teamLeague = {};
    past.forEach(x => { teamLeague[x.h.id] = C.lg; teamLeague[x.a.id] = C.lg; });
    const a = App.soccer.analyzeMatch(fx, { leagues: { [C.lg]: L }, global: App.soccer.buildGlobal(hist), all: hist, teamLeague, X: { ok: false }, rosters: {}, lgCfg: cfg, market: null });
    real.set(e.id, a);
    return a;
  }
  // actualité du club : affichée dans la rubrique « Actualité » de l'accueil quand l'utilisateur choisit « Mon club »
  let newsCache = null;
  function paintNews() {
    const el = document.getElementById('clubnews'); if (!el) return;
    if (!profil || !profil.club) { el.innerHTML = '<p class="x3e">Choisissez votre club de cœur dans <a href="#" data-gotab="settings">Réglages › Mon compte</a> pour voir son actualité ici.</p>'; return; }
    if (!newsCache || newsCache.club !== profil.club.name) { el.innerHTML = '<p class="x3e">Chargement…</p>'; return; }
    const art = newsCache.art || [];
    el.innerHTML = art.length ? art.slice(0, 6).map(a => `<div class="it"><span><b><a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.title)}</a></b><small>${esc(a.source || '')}${a.date ? ' · ' + esc(dShort(a.date)) : ''}</small></span></div>`).join('')
      : `<p class="x3e">Pas d’actualité récente pour ${esc(profil.club.name)}.</p>`;
  }
  async function fillNews() {
    if (!document.getElementById('clubnews')) return;
    if (!profil || !profil.club) return paintNews();
    if (newsCache && newsCache.club === profil.club.name && Date.now() - newsCache.at < 30 * 60e3) return paintNews();
    paintNews();
    const art = await fetch('/api/actu?q=' + encodeURIComponent(profil.club.name)).then(r => r.ok ? r.json() : []).catch(() => []);
    newsCache = { at: Date.now(), club: profil.club.name, art: Array.isArray(art) ? art : [] }; paintNews();
  }
  async function fill() {
    const box = document.getElementById('myclub');
    if (!box || !profil || !profil.club) return;
    const { sp, lg, id } = profil.club;
    const base = `${API}/${sp}/${lg}`;
    const [sched, fix, stand, news] = await Promise.all([
      getJ(`${base}/teams/${id}/schedule`).catch(() => null), // matchs joués (les plus récents)
      getJ(`${base}/teams/${id}/schedule?fixture=true`).catch(() => null), // matchs à venir
      getJ(`https://site.api.espn.com/apis/v2/sports/${sp}/${lg}/standings`).catch(() => null),
      fetch('/api/actu?q=' + encodeURIComponent(profil.club.name)).then(r => r.ok ? r.json() : []).catch(() => [])]);
    const byDate = l => [...(l || [])].sort((x, y) => new Date(x.date) - new Date(y.date));
    const done = byDate(sched && sched.events).filter(e => e.competitions?.[0]?.status?.type?.completed).slice(-5).reverse();
    const next = byDate(fix && fix.events).find(e => !e.competitions?.[0]?.status?.type?.completed && new Date(e.date) > Date.now() - 3 * 3600e3);
    const groups = stand ? (stand.children || [stand]).map(g => g.standings?.entries || []).filter(x => x.length) : [];
    const entries = groups.find(g => g.some(x => String(x.team?.id) === String(id))) || [];
    const st = (x, n) => { const s = (x.stats || []).find(s => s.name === n || s.type === n); return s ? +s.value : 0; };
    const toRows = list => list.map(x => ({ id: String(x.team.id), name: nm(x.team), logo: x.team.logos?.[0]?.href || '', rank: st(x, 'rank'),
      gp: st(x, 'gamesPlayed') || (st(x, 'wins') + st(x, 'losses')), w: st(x, 'wins'), d: st(x, 'ties'), l: st(x, 'losses'),
      gf: st(x, 'pointsFor'), ga: st(x, 'pointsAgainst'), pts: sp === 'basketball' ? st(x, 'wins') : st(x, 'points') }))
      .sort((a, b) => (a.rank || 99) - (b.rank || 99) || b.pts - a.pts);
    const rows = toRows(entries);
    // coupe d'Europe où le club est engagé (phase de ligue)
    let euro = null;
    if (sp === 'soccer') for (const [k, n] of [['uefa.champions', 'Ligue des champions'], ['uefa.europa', 'Ligue Europa'], ['uefa.europa.conf', 'Ligue Conférence']]) {
      const j = await getJ(`https://site.api.espn.com/apis/v2/sports/soccer/${k}/standings`).catch(() => null);
      const en = j ? (j.children || [j]).flatMap(g => g.standings?.entries || []) : [];
      if (en.some(x => String(x.team?.id) === String(id))) { euro = { name: n, rows: toRows(en) }; break; }
    }
    C = { sp, lg, id: String(id), base, done, next, rows, euro };
    let h = '';
    if (next) {
      const c = next.competitions[0].competitors || [];
      const hm = c.find(x => x.homeAway === 'home'), aw = c.find(x => x.homeAway === 'away');
      const ra = await realAnalysis(next).catch(() => null);
      const pr = ra ? { p1: ra.p1, pX: ra.pX ?? null, p2: ra.p2 ?? null } : predict(hm?.team?.id, aw?.team?.id);
      if (pr) await track(next.id, pr, ra ? 'app' : 'calc');
      h += `<div class="csub">Prochain match</div><div class="it cl" data-club="next"><span><b>${esc(nm(hm?.team))} – ${esc(nm(aw?.team))}</b><small>${esc(fmtD(next.date))}</small></span><em>${pr ? (pr.pX != null ? `${pct(pr.p1)} · ${pct(pr.pX)} · ${pct(pr.p2)}` : pct(pr.p1)) : ''}<small>analyse ›</small></em></div>`;
    }
    if (done.length) {
      h += '<div class="csub">Derniers résultats</div>' + done.map(e => {
        const c = e.competitions[0].competitors || [], me = side(c, id), op = c.find(x => x !== me);
        const a = +score(me?.score), b = +score(op?.score), r = me?.winner ? 'V' : op?.winner ? 'D' : a === b ? 'N' : '';
        return `<div class="it cl" data-club="match" data-ev="${esc(e.id)}"><span><b>${me?.homeAway === 'home' ? 'vs' : 'à'} ${esc(nm(op?.team))}</b><small>${esc(dShort(e.date))} · résumé ›</small></span><em class="cres cres-${r}">${esc(score(me?.score))}-${esc(score(op?.score))} ${r}</em></div>`;
      }).join('');
    }
    if (rows.length) {
      const i = rows.findIndex(r => r.id === C.id), from = Math.max(0, Math.min(i - 2, rows.length - 5));
      h += `<div class="csub">Classement${sp === 'basketball' ? ' (victoires)' : ''}<a class="r" href="#" data-club="table">Tout voir ›</a></div>` + rows.slice(from, from + 5).map((r, k) => `<div class="it cl crow${r.id === C.id ? ' me' : ''}" data-club="table"><span><b>${r.rank || from + k + 1}. ${esc(r.name)}</b></span><em>${esc(r.pts)}</em></div>`).join('');
    }
    if (euro) {
      const i = euro.rows.findIndex(r => r.id === C.id), from = Math.max(0, Math.min(i - 2, euro.rows.length - 5));
      h += `<div class="csub">${esc(euro.name)}<a class="r" href="#" data-club="euro">Tout voir ›</a></div>` + euro.rows.slice(from, from + 5).map((r, k) => `<div class="it cl crow${r.id === C.id ? ' me' : ''}" data-club="euro"><span><b>${r.rank || from + k + 1}. ${esc(r.name)}</b></span><em>${esc(r.pts)}</em></div>`).join('');
    }
    const art = Array.isArray(news) ? news : [];
    newsCache = { at: Date.now(), club: profil.club.name, art }; paintNews();
    // un bloc par rubrique, comme les autres cartes de l'accueil
    const parts = h.split('<div class="csub">').filter(Boolean);
    box.innerHTML = parts.length ? parts.map((x, i) => `<section class="card x3 fade" style="animation-delay:${i * 0.06}s"><div class="cardh">${logo()}${i ? '' : esc(profil.club.name) + ' · '}${x}</section>`).join('')
      : `<section class="card x3"><div class="cardh">${logo()}${esc(profil.club.name)}</div><p class="x3e">Pas de données pour ce club pour le moment.</p></section>`;
  }

  /* ---------- Analyse du prochain match (calcul simple à partir du classement) ----------
     Foot : loi de Poisson (buts marqués / encaissés par match, rapportés à la moyenne du championnat, avantage du terrain).
     Basket : pourcentage de victoires des deux équipes (méthode log5) + avantage du terrain.
     Quand le match entre dans l'analyse du jour de l'app, ses chiffres s'ajoutent au suivi (source « analyse complète »). */
  function predict(hid, aid) {
    const H = C && C.rows.find(r => r.id === String(hid)), A = C && C.rows.find(r => r.id === String(aid));
    if (!H || !A || !H.gp || !A.gp) return null;
    if (C.sp === 'basketball') {
      const a = H.w / H.gp, b = A.w / A.gp, p = (a - a * b) / (a + b - 2 * a * b || 1);
      return { p1: Math.min(.97, Math.max(.03, p + .03)), pX: null, p2: null, H, A };
    }
    const T = C.rows.reduce((s, r) => s + r.gp, 0), mu = C.rows.reduce((s, r) => s + r.gf, 0) / (T || 1) || 1.35;
    const k = (g, n) => (g / n / mu) * (n / (n + 5)) + 5 / (n + 5); // ramené vers la moyenne en début de saison
    const lh = mu * k(H.gf, H.gp) * k(A.ga, A.gp) * 1.12, la = mu * k(A.gf, A.gp) * k(H.ga, H.gp) * 0.89;
    const P = (l, n) => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return Math.exp(-l) * l ** n / f; };
    let p1 = 0, pX = 0, p2 = 0, o25 = 0, bt = 0;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
      const p = P(lh, i) * P(la, j);
      if (i > j) p1 += p; else if (i === j) pX += p; else p2 += p;
      if (i + j > 2) o25 += p;
      if (i && j) bt += p;
    }
    return { p1, pX, p2, o25, bt, lh, la, H, A };
  }
  // suivi jour après jour (enregistré dans le compte, donc synchronisé) ; un point par jour et par source
  async function track(ev, pr, src) {
    const all = (await App.db.get('kv', 'club-suivi')) || {};
    const t = all[ev] || [], day = new Date().toISOString().slice(0, 10);
    const v = { day, src, p1: +pr.p1.toFixed(3), pX: pr.pX == null ? null : +pr.pX.toFixed(3), p2: pr.p2 == null ? null : +pr.p2.toFixed(3) };
    const i = t.findIndex(x => x.day === day && x.src === src);
    if (i >= 0 && t[i].p1 === v.p1 && t[i].pX === v.pX) return;
    if (i >= 0) t[i] = v; else t.push(v);
    all[ev] = t.slice(-40);
    const old = new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10);
    for (const k of Object.keys(all)) if (k !== String(ev) && (all[k][all[k].length - 1] || {}).day < old) delete all[k];
    await App.db.put('kv', 'club-suivi', all);
  }
  async function sheetNext() {
    const e = C && C.next;
    if (!e) return;
    const c = e.competitions[0].competitors || [], hm = c.find(x => x.homeAway === 'home'), aw = c.find(x => x.homeAway === 'away');
    const title = `<div class="shtitle"><b>${esc(nm(hm?.team))} – ${esc(nm(aw?.team))}</b><span class="muted">${esc(fmtD(e.date))} · analyse du prochain match</span></div>`;
    App.ui.sheet(title, '<p class="muted">Analyse en cours…</p>');
    // analyse du jour de l'app si le match y est, sinon le même modèle appliqué maintenant
    const a = (App.ui.find && App.ui.find(e.id)) || await realAnalysis(e).catch(err => { console.warn('Analyse club', err); return null; });
    const pr = a ? { p1: a.p1, pX: a.pX ?? null, p2: a.p2 ?? null } : predict(hm?.team?.id, aw?.team?.id);
    if (pr) await track(e.id, pr, a ? 'app' : 'calc');
    const hist = ((await App.db.get('kv', 'club-suivi')) || {})[e.id] || [];
    const box = (p, t, lbl) => `<div>${t ? crest(t) : '<span class="crest nul">=</span>'}<b>${pct(p)}</b><span>${esc(lbl)}</span></div>`;
    let body = pr ? `<div class="cl-pred">${pr.pX != null
        ? box(pr.p1, hm?.team, nm(hm?.team)) + box(pr.pX, null, 'Match nul') + box(pr.p2, aw?.team, nm(aw?.team))
        : box(pr.p1, hm?.team, nm(hm?.team)) + box(1 - pr.p1, aw?.team, nm(aw?.team))}</div>` : '<p class="muted">Analyse indisponible pour ce match pour le moment.</p>';
    if (a && a.lh != null) body += `<p class="muted">Score attendu : ${a.lh.toFixed(2).replace('.', ',')} – ${a.la.toFixed(2).replace('.', ',')} buts · fiabilité des données : ${esc(a.conf === 'high' ? 'haute' : a.conf === 'low' ? 'faible' : 'moyenne')}</p>`;
    // évolution jour après jour (un point par jour et par méthode)
    const days = [...new Set(hist.map(v => v.day))];
    if (days.length) body += '<h4>Évolution de l’analyse</h4>' + `<table class="acct-tab"><tr><th>Jour</th><th>${pr && pr.pX == null ? 'Victoire dom.' : '1'}</th>${pr && pr.pX == null ? '' : '<th>N</th><th>2</th>'}<th>Méthode</th></tr>`
      + hist.map((v, i) => { const pv = hist.slice(0, i).reverse().find(x => x.src === v.src); const tr = x => pv ? (x > pv.p1 + .005 ? ' ▲' : x < pv.p1 - .005 ? ' ▼' : '') : '';
        return `<tr><td>${esc(new Date(v.day).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${pct(v.p1)}${tr(v.p1)}</td>${v.pX == null ? '' : `<td>${pct(v.pX)}</td><td>${pct(v.p2)}</td>`}<td class="muted">${v.src === 'app' ? 'modèle de l’app' : 'calcul classement'}</td></tr>`; }).join('') + '</table>';
    // analyse détaillée complète, présentée comme dans le reste de l'app (pronostics, cote mini, facteurs, buteurs…)
    if (a) body += `<h4>Analyse détaillée</h4>${App.ui.detail(a)}`;
    else if (pr) body += '<p class="muted">Basket : estimation à partir du bilan des deux équipes (méthode log5, avantage du terrain).</p>';
    App.ui.sheet(title, body);
  }
  function sheetTable(eu) {
    const T = eu ? C && C.euro : C;
    if (!T || !T.rows.length) return;
    const bk = C.sp === 'basketball';
    const body = `<table class="acct-tab ctable"><tr><th>#</th><th>Équipe</th><th>J</th>${bk ? '<th>V</th><th>D</th><th>%</th>' : '<th>Pts</th><th>G</th><th>N</th><th>P</th><th>Diff.</th>'}</tr>`
      + T.rows.map((r, i) => `<tr class="${r.id === C.id ? 'me' : ''}"><td>${r.rank || i + 1}</td><td>${r.logo ? `<img src="${esc(r.logo)}" alt="">` : ''}${esc(r.name)}</td><td>${r.gp}</td>${bk
        ? `<td>${r.w}</td><td>${r.l}</td><td>${r.gp ? Math.round(r.w / r.gp * 100) : 0}</td>`
        : `<td><b>${r.pts}</b></td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td>`}</tr>`).join('') + '</table>';
    App.ui.sheet(`<div class="shtitle"><b>${eu ? esc(T.name) + ' · phase de ligue' : 'Classement'}</b><span class="muted">${esc(profil.club.name)} surligné</span></div>`, body);
  }
  const EVT = { goal: 'But', 'own-goal': 'But contre son camp', 'penalty---scored': 'But sur penalty', 'yellow-card': 'Carton jaune', 'red-card': 'Carton rouge', 'penalty---missed': 'Penalty manqué' };
  const STATS = [['possessionPct', 'Possession', ' %'], ['totalShots', 'Tirs'], ['shotsOnTarget', 'Tirs cadrés'], ['wonCorners', 'Corners'], ['foulsCommitted', 'Fautes'], ['yellowCards', 'Cartons jaunes'], ['redCards', 'Cartons rouges'], ['offsides', 'Hors-jeu'], ['saves', 'Arrêts']];
  async function sheetMatch(ev) {
    const j = await getJ(`${C.base}/summary?event=${encodeURIComponent(ev)}`, 86400e3).catch(() => null);
    if (!j) return;
    const comp = j.header?.competitions?.[0]?.competitors || [];
    const hm = comp.find(x => x.homeAway === 'home'), aw = comp.find(x => x.homeAway === 'away');
    let body = `<div class="cl-score"><span>${esc(nm(hm?.team))}${crest(hm?.team)}</span><b>${esc(score(hm?.score))} – ${esc(score(aw?.score))}</b><span>${crest(aw?.team)}${esc(nm(aw?.team))}</span></div>`;
    if (C.sp === 'soccer') {
      const evs = (j.keyEvents || []).filter(k => EVT[k.type?.type] || /goal/.test(k.type?.type || ''));
      body += '<h4>Faits du match</h4>' + (evs.length ? evs.map(k => {
        const home = String(k.team?.id) === String(hm?.team?.id), who = k.participants?.[0]?.athlete?.displayName || '';
        const ty = EVT[k.type.type] || 'But', ic = /jaune/.test(ty) ? '🟨' : /rouge/.test(ty) ? '🟥' : /manqué/.test(ty) ? '✗' : '⚽';
        return `<div class="cl-ev ${home ? 'h' : 'a'}"><span class="num">${esc(k.clock?.displayValue || '')}</span><span>${ic} ${esc(who)} <small class="muted">${esc(ty)} · ${esc(nm(home ? hm?.team : aw?.team))}</small></span></div>`;
      }).join('') : '<p class="muted">Aucun fait de match disponible.</p>');
      const tH = (j.boxscore?.teams || []).find(t => String(t.team?.id) === String(hm?.team?.id)), tA = (j.boxscore?.teams || []).find(t => t !== tH);
      const sv = (t, n) => (t?.statistics || []).find(s => s.name === n)?.displayValue;
      const lines = STATS.filter(([n]) => sv(tH, n) != null).map(([n, l, u]) => `<tr><td>${esc(sv(tH, n))}${u || ''}</td><th>${l}</th><td>${esc(sv(tA, n))}${u || ''}</td></tr>`).join('');
      if (lines) body += `<h4>Statistiques</h4><table class="acct-tab cl-stats"><tr><td><b>${esc(nm(hm?.team))}</b></td><th></th><td><b>${esc(nm(aw?.team))}</b></td></tr>${lines}</table>`;
    } else {
      const q = c => (c?.linescores || []).map(x => x.displayValue ?? x.value).join(' · ');
      body += `<h4>Score par quart-temps</h4><p>${esc(nm(hm?.team))} : ${esc(q(hm))}<br>${esc(nm(aw?.team))} : ${esc(q(aw))}</p>`;
      const ld = (j.leaders || []).map(t => `<p><b>${esc(nm(t.team))}</b> : ${(t.leaders || []).slice(0, 3).map(l => `${esc(l.leaders?.[0]?.athlete?.displayName || '')} ${esc(l.leaders?.[0]?.displayValue || '')}`).join(' · ')}</p>`).join('');
      if (ld) body += `<h4>Meilleurs joueurs</h4>${ld}`;
    }
    // compositions (titulaires et entrées en jeu)
    const ros = j.rosters || [];
    if (ros.some(r => (r.roster || []).length)) {
      const col = r => { const l = r.roster || [], st = l.filter(p => p.starter), sub = l.filter(p => !p.starter && p.subbedIn);
        return `<div><div class="cl-team">${crest(r.team)}<b>${esc(nm(r.team))}</b>${r.formation ? ` <span class="muted">${esc(r.formation)}</span>` : ''}</div>`
          + st.map(p => `<div class="cl-pl"><span class="num">${esc(p.jersey || '')}</span>${esc(p.athlete?.displayName || '')} <small class="muted">${esc(p.position?.abbreviation || '')}</small></div>`).join('')
          + (sub.length ? `<div class="muted cl-subh">Entrés en jeu</div>` + sub.map(p => `<div class="cl-pl"><span class="num">${esc(p.jersey || '')}</span>${esc(p.athlete?.displayName || '')}</div>`).join('') : '') + '</div>'; };
      const rh = ros.find(r => String(r.team?.id) === String(hm?.team?.id)) || ros[0], ra = ros.find(r => r !== rh);
      body += `<h4>Compositions</h4><div class="cl-compo">${col(rh)}${ra ? col(ra) : ''}</div>`;
    }
    // ce que l'app avait pronostiqué sur ce match
    const mine = (await App.db.all('history')).map(([, v]) => v).filter(v => v && v.type === 'B' && v.bet && String(v.bet.ref?.id) === String(ev)).sort((x, y) => y.bet.p - x.bet.p);
    if (mine.length) {
      const R = { won: ['Gagné', 'var(--win)'], lost: ['Perdu', 'var(--loss)'], void: ['Annulé', 'var(--muted)'] };
      body += `<h4>L’analyse de l’app avant le match</h4><table class="acct-tab">` + mine.slice(0, 12).map(v => `<tr><td>${v.played ? '<b>Joué</b> · ' : ''}${esc(v.bet.label)}</td><td>${pct(v.bet.p)}</td><td class="muted">cote mini ${(1 / v.bet.p).toFixed(2).replace('.', ',')}</td><td style="color:${(R[v.result] || [0, 'var(--muted)'])[1]};font-weight:600">${(R[v.result] || ['En attente'])[0]}</td></tr>`).join('') + '</table>';
    } else body += '<p class="muted">L’app n’avait pas fait de pronostic enregistré sur ce match.</p>';
    const venue = j.gameInfo?.venue?.fullName;
    if (venue) body += `<p class="muted">${esc(venue)}${j.gameInfo.attendance ? ` · ${(+j.gameInfo.attendance).toLocaleString('fr-FR')} spectateurs` : ''}</p>`;
    App.ui.sheet(`<div class="shtitle"><b>${esc(nm(hm?.team))} ${esc(score(hm?.score))} – ${esc(score(aw?.score))} ${esc(nm(aw?.team))}</b><span class="muted">${esc(fmtD(j.header?.competitions?.[0]?.date || Date.now()))} · résumé</span></div>`, body);
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-club]');
    if (!el || !C) return;
    e.preventDefault();
    const k = el.dataset.club;
    if (k === 'table') sheetTable();
    else if (k === 'euro') sheetTable(true);
    else if (k === 'next') sheetNext();
    else if (k === 'full') App.ui.openMatch(C.next.id);
    else if (k === 'match') sheetMatch(el.dataset.ev);
  });
  // bouton « Rafraîchir » à côté du pseudo : envoie d'abord les données du compte, puis recharge l'app
  document.addEventListener('click', async e => {
    const b = e.target.closest('#refresh');
    if (!b) return;
    b.classList.add('spin');
    try { await App.backup.push(); } catch (err) { /* hors ligne */ }
    location.reload();
  });
  return { set, get, form, loadTeams, onboard, html, fill, fillNews };
})();
