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
    const j = await (await fetch('/api/espn?u=' + encodeURIComponent(url.replace('https://site.api.espn.com', '')))).json();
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
  async function fill() {
    const box = document.getElementById('myclub');
    if (!box || !profil || !profil.club) return;
    const { sp, lg, id } = profil.club;
    const base = `${API}/${sp}/${lg}`;
    const [sched, fix, stand, news] = await Promise.all([
      getJ(`${base}/teams/${id}/schedule`).catch(() => null), // matchs joués (les plus récents)
      getJ(`${base}/teams/${id}/schedule?fixture=true`).catch(() => null), // matchs à venir
      getJ(`https://site.api.espn.com/apis/v2/sports/${sp}/${lg}/standings`).catch(() => null),
      getJ(`${base}/news?team=${id}&limit=4`).catch(() => null)]);
    const byDate = l => [...(l || [])].sort((x, y) => new Date(x.date) - new Date(y.date));
    const done = byDate(sched && sched.events).filter(e => e.competitions?.[0]?.status?.type?.completed).slice(-5).reverse();
    const next = byDate(fix && fix.events).find(e => !e.competitions?.[0]?.status?.type?.completed && new Date(e.date) > Date.now() - 3 * 3600e3);
    let h = '';
    if (next) {
      const c = next.competitions[0].competitors || [];
      const hm = c.find(x => x.homeAway === 'home'), aw = c.find(x => x.homeAway === 'away');
      h += `<div class="csub">Prochain match</div><div class="it"><span><b>${esc(hm?.team?.shortDisplayName || hm?.team?.displayName)} – ${esc(aw?.team?.shortDisplayName || aw?.team?.displayName)}</b><small>${esc(fmtD(next.date))}</small></span></div>`;
    }
    if (done.length) {
      h += '<div class="csub">Derniers résultats</div>' + done.map(e => {
        const c = e.competitions[0].competitors || [], me = side(c, id), op = c.find(x => x !== me);
        const a = +score(me?.score), b = +score(op?.score), r = me?.winner ? 'V' : op?.winner ? 'D' : a === b ? 'N' : '';
        return `<div class="it"><span><b>${me?.homeAway === 'home' ? 'vs' : 'à'} ${esc(op?.team?.shortDisplayName || op?.team?.displayName || '')}</b><small>${esc(new Date(e.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))}</small></span><em class="cres cres-${r}">${esc(score(me?.score))}-${esc(score(op?.score))} ${r}</em></div>`;
      }).join('');
    }
    const groups = stand ? (stand.children || [stand]).map(g => g.standings?.entries || []).filter(x => x.length) : [];
    const entries = groups.find(g => g.some(x => String(x.team?.id) === String(id))) || [];
    if (entries.length) {
      const st = (x, n) => (x.stats || []).find(s => s.name === n || s.type === n);
      const rows = entries.map(x => ({ id: String(x.team.id), name: x.team.shortDisplayName || x.team.displayName, rank: +(st(x, 'rank')?.value || 0), pts: st(x, 'points')?.displayValue ?? st(x, 'wins')?.displayValue ?? '' }))
        .sort((a, b) => (a.rank || 99) - (b.rank || 99));
      const i = rows.findIndex(r => r.id === String(id)), from = Math.max(0, Math.min(i - 2, rows.length - 5));
      h += `<div class="csub">Classement${sp === 'basketball' ? ' (victoires)' : ''}</div>` + rows.slice(from, from + 5).map((r, k) => `<div class="it crow${r.id === String(id) ? ' me' : ''}"><span><b>${r.rank || from + k + 1}. ${esc(r.name)}</b></span><em>${esc(r.pts)}</em></div>`).join('');
    }
    const art = (news && news.articles) || [];
    if (art.length) h += '<div class="csub">Actualité <span class="muted">(ESPN, en anglais)</span></div>' + art.slice(0, 3).map(a => `<div class="it"><span><b><a href="${esc(a.links?.web?.href || '#')}" target="_blank" rel="noopener">${esc(a.headline)}</a></b><small>${a.published ? esc(new Date(a.published).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })) : ''}</small></span></div>`).join('');
    // un bloc par rubrique, comme les autres cartes de l'accueil
    const parts = h.split('<div class="csub">').filter(Boolean);
    box.innerHTML = parts.length ? parts.map((x, i) => `<section class="card x3 fade" style="animation-delay:${i * 0.06}s"><div class="cardh">${logo()}${i ? '' : esc(profil.club.name) + ' · '}${x}</section>`).join('')
      : `<section class="card x3"><div class="cardh">${logo()}${esc(profil.club.name)}</div><p class="x3e">Pas de données pour ce club pour le moment.</p></section>`;
  }
  return { set, get, form, loadTeams, onboard, html, fill };
})();
