/* Interface : sélection du jour, combinés, matchs, historique, réglages. */
(() => {
  const { t, d } = App;
  const $ = s => document.querySelector(s);
  const view = $('#view');
  // toute erreur JavaScript s'affiche en bas de l'écran (sinon un clic qui plante ne montre rien)
  const errBar = msg => {
    let b = document.getElementById('errbar');
    if (!b) { b = document.createElement('div'); b.id = 'errbar'; b.title = 'Cliquer pour fermer'; b.onclick = () => b.remove();
      b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#3a1416;color:#ffb3b3;border:1px solid #ff7a7a;border-radius:10px;padding:10px 14px;font:12.5px/1.4 monospace;white-space:pre-wrap;max-height:40vh;overflow:auto;cursor:pointer';
      document.body.appendChild(b); }
    b.textContent = 'Erreur (envoyez une capture) : ' + String(msg).slice(0, 1200);
  };
  window.addEventListener('error', e => errBar(`${e.message} — ${String(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`));
  window.addEventListener('unhandledrejection', e => errBar(e.reason && (e.reason.stack || e.reason.message) || e.reason));
  const SP = { soccer: 'Foot', tennis: 'Tennis', basket: 'Basket', hockey: 'Hockey', handball: 'Handball', volley: 'Volley', rugby: 'Rugby', snooker: 'Snooker', nfl: 'Foot US', ncaa: 'Foot US', darts: 'Fléchettes' };
  const state = { tab: 'home', day: 0, result: null, running: false, alerts: [], filters: { sport: '', comp: '', group: '', time: '', q: '', oddMin: '', oddMax: '', mine: '', value: '' }, open: null,
    sort: 'rel', rev: false, hv: { per: 'yday', day: null, cal: null }, live: {}, played: new Set(), liveMine: false, q: '', hopen: null, cfilters: { oddMin: '', oddMax: '', sort: 'rel' } };
  // Tri (Sélection) : [nom, ordre normal, ordre inversé, comparaison dans l'ordre normal]
  // Un clic sur un titre de colonne trie ; un 2e clic sur la même colonne inverse l'ordre.
  const RESO = { won: 0, lost: 1, void: 2 };
  const SORTS = {
    rel: ['Fiabilité', 'meilleurs d’abord', 'moins fiables d’abord', (a, b) => a.vr - b.vr],
    time: ['Heure', 'plus tôt d’abord', 'plus tard d’abord', (a, b) => a.ts - b.ts],
    odd: ['Cote', 'plus petite d’abord', 'plus grande d’abord', (a, b) => b.p - a.p],
    sport: ['Sport', 'A → Z', 'Z → A', (a, b) => (SP[a.sport] || '').localeCompare(SP[b.sport] || '')],
    comp: ['Compétition', 'A → Z', 'Z → A', (a, b) => a.comp.localeCompare(b.comp) || a.ts - b.ts],
    match: ['Match', 'A → Z', 'Z → A', (a, b) => a.matchName.localeCompare(b.matchName)],
    group: ['Type de pari', 'A → Z', 'Z → A', (a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label)],
    conf: ['Confiance', 'haute d’abord', 'faible d’abord', (a, b) => b.conf - a.conf],
    res: ['Résultat', 'gagnés d’abord', 'perdus d’abord', (a, b) => (RESO[a.result] ?? 3) - (RESO[b.result] ?? 3)],
  };
  // Classement par défaut (Sélection et Accueil) : AVANTAGE (chance × cote Winamax − 1) + bonus aux paris simples
  // (victoire, double chance, ±2,5 buts, les deux marquent) ; moins d'une chance sur deux : après les autres.
  // La fiabilité seule ne départage plus rien : le seuil de cote 1,40 met presque tout à ~71 %.
  const SIMPLE_K = new Set(['1x2', 'win', 'dc', 'btts']);
  const isSimple = b => SIMPLE_K.has(b.settle && b.settle.k) || (b.settle && b.settle.k === 'tot' && b.sport === 'soccer' && Math.abs((b.settle.line || 0) - 2.5) < 0.01);
  // « Erreur probable » (cote Winamax ≥ 25 % au-dessus du juste prix de l'app) : c'est presque toujours le calcul de l'app qui se
  // trompe (ex. 10/12 : Red Imps ou nul 69 % contre Midtjylland coté 1,26) ; son « avantage » énorme le mettait en tête et en pari
  // phare. Il reste affiché, mais après les autres.
  const selScore = b => { const v = App.valeur.evaluate(b); const e = v && v.edge !== undefined ? v.edge : -0.04; return e + (isSimple(b) ? 0.03 : 0) + b.p * 0.01 - (b.p < 0.5 ? 1 : 0) - (v && v.raw >= App.valeur.RED ? 2 : 0); };
  const onePerMatch = l => { const seen = new Set(); return l.filter(b => { const k = (b.ref && b.ref.id) || b.matchName; if (seen.has(k)) return false; seen.add(k); return true; }); };
  const sorter = () => { const f = (SORTS[state.sort] || SORTS.rel)[3], k = state.rev ? -1 : 1; return (a, b) => (k * f(a, b)) || a.vr - b.vr; };
  const ODDS = [1.01, 1.03, 1.05, 1.10, 1.15, 1.20, 1.25, 1.30, 1.40, 1.50, 1.60, 1.75, 2, 2.5, 3, 4, 5];
  const oddOk = (p, f) => { const o = 1 / p; return (!f.oddMin || o >= +f.oddMin - 1e-9) && (!f.oddMax || o <= +f.oddMax + 1e-9); };

  const confCls = c => c >= 0.7 ? 'h' : c >= 0.4 ? 'm' : 'l';
  const confTxt = c => c >= 0.7 ? 'Haute' : c >= 0.4 ? 'Moyenne' : 'Faible';
  const esc = t.esc;
  // Compositions officielles : refait l'analyse des matchs concernés et garde la trace dans l'historique
  state.compos = [];
  async function saveAdj(list) {
    const r = state.result; if (!r || r.replay) return;
    for (const b of list) {
      const k = `${r.W.key}|B|${b.id}`, v = await App.db.get('history', k);
      if (v && v.result === null && b.adj) { v.adj = { p: b.p, p0: b.adj.p0, at: b.adj.at, why: b.adj.why, note: b.adj.note, src: b.adj.src }; await App.db.put('history', k, v); }
    }
  }
  async function refreshCompos(force) {
    const c = await App.compo.load().catch(() => []);
    const changed = JSON.stringify(c) !== JSON.stringify(state.compos);
    if (!changed && !force) return;
    state.compos = c;
    if (!state.result || state.result.replay) return;
    const ch = App.compo.apply(state.result, c);
    await saveAdj(ch);
    if (changed && !state.q.trim()) render();
  }
  // Chaînes TV (en-ligne/tv.json : France d'après Foot Mercato, autres pays d'après TheSportsDB)
  state.tv = null;
  const PAYS = { 'United Kingdom': 'Royaume-Uni', Spain: 'Espagne', Italy: 'Italie', Germany: 'Allemagne', Belgium: 'Belgique', Switzerland: 'Suisse',
    Portugal: 'Portugal', Netherlands: 'Pays-Bas', 'The Netherlands': 'Pays-Bas', 'United States': 'États-Unis', Canada: 'Canada', 'South Africa': 'Afrique du Sud',
    Turkey: 'Turquie', Austria: 'Autriche', Greece: 'Grèce', Denmark: 'Danemark', Sweden: 'Suède', Norway: 'Norvège', Poland: 'Pologne', Brazil: 'Brésil',
    Argentina: 'Argentine', Mexico: 'Mexique', Australia: 'Australie', Ireland: 'Irlande', Scotland: 'Écosse', Japan: 'Japon', 'Saudi Arabia': 'Arabie saoudite' };
  async function loadTv() {
    try { const r = await fetch('en-ligne/tv.json', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); const ch = JSON.stringify(j) !== JSON.stringify(state.tv); state.tv = j; if (ch && state.result) render(); } } catch (e) { /* pas de fichier */ }
  }
  const tvOf = a => {
    const T = state.tv, r = state.result;
    const base = T && r && T.day === r.W.key && a && a.match ? T.matches[String(a.match.id)] || null : null;
    // chaîne vérifiée par l'IA (2 sources concordantes ou le diffuseur lui-même) : prioritaire
    const ia = a && a.match && (state.compos || []).find(c => String(c.match_id) === String(a.match.id) && c.tv);
    if (!ia) return base;
    return { ...(base || {}), fr: ia.tv.fr, frp: null, verified: true, none: !!ia.tv.none, tvsrc: ia.tv.sources || [], comp: !!ia.tv.comp, other: ia.tv.other && ia.tv.other.length ? ia.tv.other : (base || {}).other };
  };
  // services de streaming (appli ou site) : repérés par leur nom et marqués d'un ▶ « streaming »
  const STREAM = /dazn|prime video|amazon|netflix|apple tv|ligue 1\+|disney\+|paramount\+|discovery\+|espn\+|\bplay\b|katsomo|viaplay|sky go|\bnow\b|league pass|youtube|twitch|stream|\bmax\b|connect|\bapp\b|courtside|\bgo\b/i;
  const isStream = c => STREAM.test(String(c));
  // flux officiels (YouTube/Twitch de la ligue ou du club, web-TV du club, streaming du tournoi) : étiquette « streaming » bien visible
  const LIVE = /streaming|youtube|twitch|125live|web ?tv|club ?tv|tv du club|gratuit/i;
  function channelQuery(name, country) {
    // Libellé exact de beIN Sports 2 Turquie dans le catalogue StreamFlow.
    if (/^(Turkey|Türkiye|Turquie|TR)$/i.test(country) && /^bein sports? 2$/i.test(name.trim())) return 'TR | ⓑ  ⓘ ⓝ SPORTS 2 FHD';
    return name;
  }
  // chaînes TV et services en ligne (DAZN, Disney+…) : cliquables, ouverts dans StreamFlow ; flux officiels gratuits (YouTube…) : non
  function sfFixture(match, country) {
    const home = match?.h?.short || match?.h?.name || match?.players?.[0]?.name;
    const away = match?.a?.short || match?.a?.name || match?.players?.[1]?.name;
    const regions = { France: 'FR', 'United States': 'US', 'United Kingdom': 'UK', Portugal: 'PT',
      Italy: 'IT', Canada: 'CA', Belgium: 'BE', Netherlands: 'NL', Japan: 'JP', Spain: 'ES' };
    const params = new URLSearchParams();
    if (regions[country]) params.set('region', regions[country]);
    if (match?.ts && Number.isFinite(new Date(match.ts).getTime())) {
      params.set('day', new Date(match.ts).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }));
    }
    if (home && away) {
      params.set('home', home);
      params.set('away', away);
    }
    return params.toString();
  }
  const chOne = (c, country, match) => LIVE.test(c) ? `<span class="stm" title="Flux officiel en ligne">▶</span> ${esc(c)}${/streaming/i.test(c) ? '' : ' <small class="stm2">streaming</small>'}` : isStream(c) ? `<button class="tvw" data-fixture="${esc(sfFixture(match, country))}" data-sf="${esc(channelQuery(c, country))}" title="Service en ligne : regarder ${esc(c)} dans StreamFlow"><span class="stm">▶</span> ${esc(c)}</button>` : `<button class="tvw" data-fixture="${esc(sfFixture(match, country))}" data-sf="${esc(channelQuery(c, country))}" title="Regarder ${esc(c)} dans StreamFlow">${esc(c)}</button>`;
  const chList = (l, match) => l.map(c => chOne(c, 'France', match)).join(', ');
  const tvShort = a => { const v = tvOf(a); return v && v.fr && v.fr.length ? v.fr.join(', ') : v && v.frp ? `${v.frp} (probable)` : ''; };
  const tvChip = (a, big) => {
    const v = tvOf(a); if (!v) return '';
    const o = (v.other || [])[0];
    const abroad = o ? `${o.ch} (${App.fr.pays(o.country)})` : '', abroadH = o ? (v.other || []).slice(0, 3).map(x => `${chOne(x.ch, x.country, a.match)} (${esc(App.fr.pays(x.country))})`).join(', ') : '';
    const txt = v.fr && v.fr.length ? v.fr.join(', ') : v.frp ? v.frp : abroad ? abroad : v.none ? 'Pas de diffusion en France' : '';
    if (!txt) return '';
    if (!(v.fr && v.fr.length) && !v.frp && abroad) return `<span class="tvchip prob${big ? ' big' : ''}" title="Pas de chaîne connue en France : diffusé à l’étranger"><svg class="ic"><use href="#i-tv"/></svg>${abroadH}</span>`;
    return `<span class="tvchip${big ? ' big' : ''}${v.frp && !(v.fr && v.fr.length) ? ' prob' : ''}" title="${v.verified && v.comp ? 'Chaîne qui détient les droits de cette compétition (vérifié)' : v.verified ? 'Chaîne en France vérifiée sur plusieurs sources' : v.frp && !(v.fr && v.fr.length) ? 'Diffuseur habituel de cette compétition (probable)' : 'Chaîne en France'}"><svg class="ic"><use href="#i-tv"/></svg>${v.fr && v.fr.length ? chList(v.fr, a.match) : esc(txt)}${v.frp && !(v.fr && v.fr.length) ? ' <small>probable</small>' : ''}${v.verified ? ' <small>✓</small>' : ''}</span>`;
  };
  const tvLine = a => {
    const v = tvOf(a); if (!v) return '';
    const parts = [...(v.fr && v.fr.length ? [`<b>France</b> ${chList(v.fr, a.match)}${v.verified ? ` <span class="tvok" title="Vérifié sur ${v.tvsrc.length} sources">✓ vérifié</span>` : ''}`] : [v.verified && v.none ? '<b>France</b> pas de diffusion (vérifié)' : v.frp ? `<b>France</b> probablement ${esc(v.frp)} <span style="color:var(--dim)">(diffuseur habituel de ce championnat, chaîne exacte pas encore annoncée)</span>` : '<b>France</b> pas de diffusion annoncée']), ...(v.other || []).map(o => `<b>${esc(PAYS[o.country] || o.country)}</b> ${chOne(o.ch, o.country, a.match)}`)];
    return `<div class="tvline"><svg class="ic"><use href="#i-tv"/></svg>${parts.join(' · ')}</div>`;
  };
  // Vraie cote Winamax (relevé de 5 h 30, js/cotes.js)
  // + cerveau É1/É6 (js/valeur.js) : cote minimum (marge d'erreur), avantage corrigé, badges ; jamais de pari caché
  const wxChip = b => {
    const v = App.valeur.evaluate(b), tip = esc(App.valeur.explain(v));
    const badges = v ? v.badges.filter(x => x.c === 'orange' || x.c === 'red' || (x.c === 'info' && !/^Prendre/.test(x.t))).map(x => ` <span class="vbadge ${x.c}" title="${tip}">${x.c === 'red' ? '🔴 ' : x.c === 'orange' ? '🟠 ' : ''}${esc(x.t)}</span>`).join('') : '';
    if (!v || v.status === 'absent') return ` <span class="wxc no" title="${tip || 'Le relevé du matin ne trouve pas ce pari sur Winamax pour ce match'}">Pas sur Winamax</span>`;
    if (!v.odd) return ` <span class="wxc min" title="${tip}">Winamax : à partir de ${t.num(v.minOdd, 2)}</span>`;
    const ok = v.odd >= v.minOdd, est = v.status === 'estime';
    // cerveau É7/É8 : niveau et mise conseillée, seulement pour les value bets
    const nv = v.value ? App.valeur.niveau(b, v) : null;
    const lvl = nv && LV[nv.lv] ? ` <span class="lvl ${LV[nv.lv]}" title="${esc(`${nv.signals} signaux pour, ${nv.risques} contre${nv.why ? ' — ' + nv.why : ''}`)}">${esc(nv.lv)}${nv.stake ? ` · ${t.num(nv.stake * 100, 1)} %` : ''}</span>` : '';
    const tm = v.value && App.valeur.timing ? App.valeur.timing(b, v) : null; // É9 : moment de prise
    const tmc = tm ? ` <span class="tmg ${tm.t}" title="${esc(tm.why)}">${tm.t === 'now' ? '⏱ ' : tm.t === 'wait' ? '⏸ ' : tm.t === 'warn' ? '⚠ ' : ''}${esc(tm.txt)}</span>` : '';
    return ` <span class="wxc ${ok ? 'ok' : 'lo'}${est ? ' est' : ''}" title="${tip}">Winamax ${est ? '≈ ' : ''}${t.num(v.odd, 2)}${ok ? '' : ' ▼'}${v.edge > 0 ? ` · +${t.num(v.edge * 100, 1)} %` : ''}</span>${lvl}${tmc}${badges}`;
  };
  const LV = { Confiance: 'l1', Sélection: 'l2', 'Grosse cote': 'l3', 'Value pure': 'l4', 'À vérifier': 'l5' };
  const LVR = { Confiance: 0, Sélection: 1, 'Grosse cote': 2, 'Value pure': 3, 'À vérifier': 4 };
  const perteTag = b => { const x = App.compo.alerteDu && App.compo.alerteDu(b); return x ? ` <span class="vbadge red" title="${esc(x.txt)} (blessés et suspendus connus)">⚠ ${esc(x.court)}</span>` : ''; };
  const adjTag = b => perteTag(b) + (b.adj && Math.abs(b.p - b.adj.p0) >= 0.005 ? ` <s class="p0" title="Valeur de la nuit, avant la compo officielle ou l’actualité">${t.pct(b.adj.p0)}</s>` : '');

  function teamsHtml(a) {
    const x = a.match;
    if (x.sp === 'tennis') {
      return `<span class="teams">${x.players.map(p => `${p.flag ? `<img class="flag" src="${esc(p.flag)}" alt="">` : ''}${esc(p.name)}`).join(' <span class="muted">-</span> ')}</span>`;
    }
    const img = s => s.logo ? `<img src="${esc(s.logo)}" alt="" loading="lazy">` : '';
    return `<span class="teams">${img(x.h)}${esc(App.fr.team(x.h.short))} <span style="color:var(--dim)">-</span> ${img(x.a)}${esc(App.fr.team(x.a.short))}</span>`;
  }

  function setStatus(txt, frac) {
    $('#status').hidden = !txt;
    $('#statusText').textContent = txt || '';
    if (frac !== undefined) $('#progressBar').style.width = Math.round(frac * 100) + '%';
  }

  function dateline() {
    const W = d.window(state.day);
    const r = state.result;
    const h = new Date().getHours();
    $('#greet').textContent = (h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir') + ($('#greet').dataset.pseudo ? ' ' + $('#greet').dataset.pseudo : '');
    $('#dateline').textContent = d.dayLabel(W.start) + (r && r.W.key === W.key ? ` · ${r.auto ? 'analyse automatique' : 'analysé'} à ${d.hm(r.ranAt)}` : '');
  }

  /* ---------- Lancer l'analyse ---------- */
  async function run() {
    if (state.running) return;
    state.running = true;
    $('#runBtn').disabled = true;
    let step = '';
    App.data.setProgress(s => setStatus(`${step} · ${s.done}/${s.total} téléchargements`, s.total ? s.done / s.total : 0));
    try {
      step = 'Vérification des résultats d\'hier';
      setStatus(step, 0);
      await App.engine.settleAll().catch(e => console.warn(e));
      const prev = state.result;
      state.result = await App.engine.run(state.day, s => { step = s; setStatus(s); });
      await refreshCompos(true);
      // les matchs déjà commencés ne sont plus analysés : on garde leurs pronostics pour le suivi en direct
      if (prev && !state.result.replay && prev.W.key === state.result.W.key) {
        const ids = new Set(state.result.top.map(b => b.id)), seen = new Set();
        state.result.started = [...(prev.started || []), ...prev.top].filter(b => b.ts <= Date.now() && !ids.has(b.id) && !seen.has(b.id) && seen.add(b.id));
      }
      state.open = null;
      // Sélection transmise au serveur local : c'est elle que la surveillance des compositions suivra
      if (!state.result.replay) App.engine.saveRemote(state.result);
      setStatus('');
      App.data.setProgress(() => {}); // le suivi en direct ne doit pas réafficher la barre de progression
      pollLive();
    } catch (e) {
      console.error(e);
      setStatus('Erreur pendant l\'analyse : ' + e.message);
    }
    state.running = false;
    $('#runBtn').disabled = false;
    dateline();
    render();
  }

  /* ---------- Alertes compositions ---------- */
  // même match : même numéro, ou mêmes équipes à la même heure (l'analyse du PC et celle en ligne peuvent différer)
  const sameMatch = (al, b) => String(al.match_id) === String((b.ref || {}).id)
    || (Math.abs(al.kickoff * 1000 - b.ts) < 3 * 3600000 && String(al.match || '').split(' - ').every(p => p.trim() && t.norm(b.matchName).includes(t.norm(p.trim()))));
  const pseudoA = a => ({ ref: { id: a.match.id }, ts: a.match.ts, matchName: a.match.h ? `${a.match.h.short} - ${a.match.a.short}` : (a.match.players || []).map(p => p.name).join(' - ') });
  // identifiant du match (onglet Matchs) visé par une alerte
  const alMatch = (al, r) => { const a = r && r.analyses.find(x => sameMatch(al, pseudoA(x))); return a ? 'm' + a.match.id : ''; };
  const alertsFor = (r) => state.alerts.filter(al => [...r.top, ...r.all].some(b => sameMatch(al, b)));
  function renderAlerts(r) {
    const list = alertsFor(r);
    if (!list.length) return '';
    return `<div class="alerts">${list.map(al => `<div class="al" data-almatch="${alMatch(al, r)}" title="Voir le match"><div class="h"><span class="when">${d.hm(al.kickoff * 1000)}</span> ${esc(al.match)}</div>
      <div>${esc(al.text)}</div>${al.bets && al.bets.length ? `<div class="b">Paris concernés : ${al.bets.map(esc).join(' · ')}</div>` : ''}</div>`).join('')}</div>`;
  }
  const betAlert = b => state.alerts.some(al => sameMatch(al, b) && (al.bets || []).includes(b.label));
  const matchAlert = b => state.alerts.some(al => sameMatch(al, b));
  // Accueil : carte d'alerte bien visible, avec un bouton par pari concerné
  function homeAlerts(r) {
    const list = alertsFor(r).filter(al => al.kickoff * 1000 > Date.now() - 2 * 3600000); // match pas encore fini
    if (!list.length) return '';
    const rows = list.map(al => {
      const concerned = r.top.filter(b => sameMatch(al, b) && (al.bets || []).includes(b.label));
      const others = r.top.filter(b => sameMatch(al, b) && !concerned.includes(b));
      const pills = (concerned.length ? concerned : others).map(b => `<button class="pill${concerned.length ? ' on' : ''}" data-openbet="${esc(b.id)}">${esc(App.fr.label(b.label))} · ${t.pct(b.p)} ›</button>`).join('');
      const cible = !concerned.length && (al.bets || []).length ? `<span class="alcible">vise : ${al.bets.map(esc).join(' · ')}</span>` : '';
      return `<div class="alrow" data-almatch="${alMatch(al, r)}" title="Voir le match"><span class="alh"><b>${d.hm(al.kickoff * 1000)}</b> ${esc(al.match)}</span> <span class="alt">${esc(al.text)}</span> ${cible}${pills ? `<span class="alp">${concerned.length ? 'Sélection concernée :' : 'Dans la sélection :'} ${pills}</span>` : ''}</div>`;
    }).join('');
    const nb = list.filter(al => r.top.some(b => sameMatch(al, b) && (al.bets || []).includes(b.label))).length;
    return `<section class="card alsum fade"><details${list.length <= 2 ? ' open' : ''}><summary><span class="aldot">!</span><b>${list.length} alerte${list.length > 1 ? 's' : ''} de composition</b>${nb ? ` <span class="alnb">dont ${nb} touchant la sélection</span>` : ''}<span class="alhint"> · à vérifier avant de jouer</span></summary>${rows}</details></section>`;
  }
  async function pollAlerts() {
    try {
      let res = await fetch('/api/alerts', { cache: 'no-store' }).catch(() => null);
      if (!res || !res.ok || !(res.headers.get('content-type') || '').includes('json')) res = await fetch('en-ligne/alertes.json', { cache: 'no-store' });
      if (!res.ok) return;
      const vu = new Set(), list = (await res.json()).filter(al => { const k = (al.match_id || al.match) + '|' + al.text; return vu.has(k) ? false : (vu.add(k), true); }); // la même alerte n'est montrée qu'une fois
      if (JSON.stringify(list) !== JSON.stringify(state.alerts)) { state.alerts = list; if ((state.tab === 'top' || state.tab === 'home') && state.result) render(); }
    } catch (e) { /* serveur local absent */ }
  }

  /* ---------- Test à l'aveugle (jour passé) ---------- */
  const RES = { won: 'Gagné', lost: 'Perdu', void: 'Annulé' };
  // ROI (1 € par pari) : vraie cote Winamax du matin si elle est connue, sinon cote estimée d'après la marge de Winamax
  const roiOdd = b => b.wx || Math.max(1.01, (App.cotes.factor('safe', b.settle && b.settle.k) || App.engine.SAFE_F) / b.p);
  function roiOf(l) {
    const x = l.filter(b => b.result === 'won' || b.result === 'lost');
    if (!x.length) return null;
    const g = x.reduce((s, b) => s + (b.result === 'won' ? roiOdd(b) - 1 : -1), 0);
    return { g, n: x.length, roi: g / x.length, real: x.filter(b => b.wx).length };
  }
  const roiTxt = o => o ? `<span class="${o.roi >= 0 ? 'res-won' : 'res-lost'}">ROI ${o.roi >= 0 ? '+' : ''}${t.num(o.roi * 100, 1)} %</span>` : '';
  function replaySummary(r) {
    const done = r.top.filter(b => b.result === 'won' || b.result === 'lost');
    const rate = l => l.length ? l.filter(b => b.result === 'won').length / l.length : 0;
    const exp = l => l.length ? l.reduce((a, b) => a + b.p, 0) / l.length : 0;
    const part = (label, l) => `<div class="kpi"><div class="l">${label}</div><div class="v num">${l.length ? `${l.filter(b => b.result === 'won').length}/${l.length}` : '-'}</div><div class="l">${l.length ? `${t.pct(rate(l))} réel · ${t.pct(exp(l))} annoncé` : ''}</div><div class="l">${roiTxt(roiOf(l))}</div></div>`;
    const bySport = Object.keys(SP).filter(sp => done.some(b => b.sport === sp)).map(sp => part(SP[sp], done.filter(b => b.sport === sp))).join('');
    const cs = [...r.combos.doubles, ...r.combos.triples].filter(c => c.result !== 'void');
    const R = roiOf(done), roiKpi = R ? `<div class="kpi roi"><div class="l">ROI de la sélection</div><div class="v num ${R.roi >= 0 ? 'res-won' : 'res-lost'}">${R.roi >= 0 ? '+' : ''}${t.num(R.roi * 100, 1)} %</div><div class="l">${R.g >= 0 ? '+' : '−'}${t.num(Math.abs(R.g), 2)} € pour 1 € par pari · ${R.n} paris</div><div class="l">${R.real ? `${R.real} cotes réelles, ` : ''}cotes Winamax estimées pour le reste</div></div>` : '';
    return `<p class="warn" style="color:var(--text)"><strong>Test à l'aveugle.</strong> Sélection calculée comme si on était le ${esc(d.dayLabel(r.W.start))} à 6 h, avec uniquement les matchs joués avant. Les résultats ne servent qu'à noter.</p>
      <div class="kpis">${part('Sélection complète', done)}${part('Top 10', done.filter(b => b.rank <= 10))}${part('Top 30', done.filter(b => b.rank <= 30))}${bySport}
      <div class="kpi"><div class="l">Combinés</div><div class="v num">${cs.length ? `${cs.filter(c => c.result === 'won').length}/${cs.length}` : '-'}</div></div>${roiKpi}</div>`;
  }

  // Tennis : seul le 1er match d'un court a une heure fixe, les suivants commencent après le précédent
  // heure d'un match + « +1 » en petit quand il se joue le lendemain du jour affiché (matchs de la nuit : NBA, NHL…)
  const hmJ = ts => { const W = d.window(state.day), j = d.ymd(new Date(ts)) > d.ymd(new Date(W.start)); return `${d.hm(ts)}${j ? '<sup class="j1" title="La nuit suivante (lendemain)">+1</sup>' : ''}`; };
  const liveByMatch = new Map();
  const matchKey = ref => ref && JSON.stringify([String(ref.id), Number(ref.ts)]);
  function liveLabel(info) {
    if (!info || info.st === 'pre') return '';
    if (info.st === 'na') return 'Score indisponible';
    const phase = info.st === 'post' ? 'Terminé' : info.detail || 'En cours';
    return [info.score, phase].filter(Boolean).join(' · ');
  }
  function scoreSlot(b) {
    const key = matchKey(b?.ref || b?.match);
    if (!key || state.result?.replay) return '';
    const suffix = b.id && isMet(b.id) ? ' · Condition remplie' : '';
    return ` <small data-match-score="${esc(key)}" data-score-bet="${esc(b.id || '')}">${esc(liveLabel(liveByMatch.get(key)) + suffix)}</small>`;
  }
  const timeHtml = b => (b.sport === 'tennis'
    ? `<span title="Heure indicative : au tennis, le match commence après la fin du précédent sur le même court (Winamax met l’heure à jour au fil de la journée)">≈ ${hmJ(b.ts)}</span>`
    : hmJ(b.ts)) + scoreSlot(b);

  /* ---------- En direct : pronostics dont le match a commencé ---------- */
  // « condition remplie » : le pari est déjà gagné sur le terrain (ex. un set gagné pour « gagne au moins un set ») mais le match n'est pas fini
  const MET = '<span class="met" title="La condition du pari est déjà remplie ; le règlement officiel arrive à la fin du match">✓ Condition remplie</span>';
  const isMet = id => !!(state.live[id] || {}).met;
  const scoreOf = x => App.engine.liveScore(x);
  const appIds = () => new Set(((state.result && state.result.app) || []).map(x => x.id));
  function startedBets(r) {
    if (!r || r.replay) return [];
    const now = Date.now(), seen = new Set();
    return [...r.top, ...(r.started || []), ...(r.app || []).map(x => x.b), ...r.all].filter(b => b && b.ts <= now && b.ts > now - 24 * 3600000 && !seen.has(b.id) && seen.add(b.id));
  }
  let liveBusy = false;
  // paris JOUÉS hors de l'analyse du jour (martingale, canaux, paris ajoutés à la main) : suivis aussi dans « En direct »
  let histPlayed = [];
  const isPlayed = b => state.played.has(String(b.id).replace(/^mm:/, ''));
  const rsmOpen = new Set(), rsmShut = new Set(); let rsmGroups = new Map(); // résumé du match (js/resume.js)
  function liveBets(r) {
    const seen = new Set(), all = [...startedBets(r), ...histPlayed].filter(b => { const k = String(b.id).replace(/^mm:/, ''); return !seen.has(k) && seen.add(k); });
    return all.filter(b => {
      const match = liveByMatch.get(matchKey(b.ref));
      const bet = state.live[b.id];
      return bet?.st !== 'post' && (match?.st ?? bet?.st) === 'in';
    });
  }
  // buteurs dont le match a commencé (ou fini depuis moins de 6 h) : suivis seulement dans l'onglet Buteurs
  /* Visage d'un joueur : photo ESPN ; si ESPN n'en a pas, recherche du joueur dans TheSportsDB (photo détourée), gardée en mémoire ;
     sinon on garde le cercle avec sa silhouette. */
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const faceCache = (() => { try { return JSON.parse(localStorage.getItem('faces-v2') || '{}'); } catch (e) { return {}; } })();
  const faceSave = () => { try { const k = Object.keys(faceCache); if (k.length > 600) k.slice(0, 200).forEach(x => delete faceCache[x]); localStorage.setItem('faces-v2', JSON.stringify(faceCache)); } catch (e) {} };
  const face = (pid, name) => pid ? `<img class="pface" src="https://a.espncdn.com/i/headshots/soccer/players/full/${esc(String(pid))}.png" data-pn="${esc(name || '')}" alt="" loading="lazy" onerror="App.ui.faceFallback(this)">` : '';
  async function faceFallback(img) {
    img.onerror = null;
    const nm = (img.dataset.pn || '').trim();
    const done = u => { img.onerror = () => { img.onerror = null; img.src = BLANK; }; img.src = u || BLANK; };
    if (!nm) return done();
    if (nm in faceCache) return done(faceCache[nm]);
    try {
      const fmUrl = App.fiche && App.fiche.playerPhoto ? await App.fiche.playerPhoto(nm).catch(() => '') : '';
      if (fmUrl) { faceCache[nm] = fmUrl; faceSave(); return done(fmUrl); }
      const j = await (await fetch('https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p=' + encodeURIComponent(nm))).json();
      const p = (j.player || []).find(x => /soccer|football/i.test(x.strSport || '') && (x.strCutout || x.strThumb)) || (j.player || []).find(x => x.strCutout || x.strThumb);
      faceCache[nm] = p ? (p.strCutout || p.strThumb) : ''; faceSave();
    } catch (e) { faceCache[nm] = ''; }
    done(faceCache[nm]);
  }
  function scorerBets(r) {
    if (!r) return [];
    const now = Date.now(), seen = new Set();
    return [...r.top, ...r.all].filter(b => b.group === 'Buteur' && b.settle && b.settle.k === 'scorer' && b.ts <= now && (r.replay || b.ts > now - 6 * 3600000) && !seen.has(b.id) && seen.add(b.id));
  }
  async function pollLive() {
    // paris joués (Mon compte, canaux, portefeuille) en cours de match : suivis aussi, même hors de la sélection du jour
    const hist = await App.db.all('history').catch(() => []);
    const histLive = hist.flatMap(([, v]) => v.type === 'B' ? (v.legs ? [] : [v.bet]) : v.legs || []).filter(b => b?.ref && b.ts <= Date.now() && b.ts > Date.now() - 24 * 3600000);
    histPlayed = hist.filter(([, v]) => v.played && v.type === 'B' && v.bet && !v.legs).map(([, v]) => v.bet).filter(b => b.ref && b.ts <= Date.now() && b.ts > Date.now() - 24 * 3600000);
    const bets = startedBets(state.result), covered = new Set(bets.map(b => matchKey(b.ref)));
    const fixtures = (state.result?.replay ? [] : state.result?.analyses || []).filter(a => a?.match && !covered.has(matchKey(a.match)) && a.match.ts <= Date.now() && a.match.ts > Date.now() - 86400000).map(a => ({id:'fixture:'+matchKey(a.match),ref:a.match,ts:a.match.ts,sport:a.sport,matchName:[a.match.h?.name,a.match.a?.name].join(' - ')}));
    const seenL = new Set(), list = [...bets,...histLive,...fixtures].filter(b => !seenL.has(b.id) && seenL.add(b.id));
    if (!list.length || liveBusy || document.hidden) return;
    liveBusy = true;
    let changed = false;
    async function updateBet(b) {
      const old = state.live[b.id];
      if (old && old.result) return;
      const l = await App.engine.live(b).catch(() => null);
      let sit = null; try { sit = l && App.direct && b.a ? App.direct.situation(b.a, App.direct.fromApp(b.a, l.x)) : null; } catch (e) { sit = null; } // É9 : situation en direct
      const v = l ? { st: l.x.st, score: scoreOf(l.x), detail: l.x.detail || '', result: l.result, sit: sit && sit.txt, met: !!l.met } : { st: 'na' };
      // buteur : minutes de ses buts (hors csc), lues dans le détail du match
      if (l && b.settle && b.settle.k === 'scorer' && Array.isArray(l.x.goals)) v.g = l.x.goals.filter(g => !g.og && g.pid === b.settle.pid).map(g => g.min);
      if (state.tab === 'scorers' && l && b.settle && b.settle.k === 'scorer') { const di = await App.engine.decisifInfo(b).catch(() => null); if (di) v.dec = di; }
      if (b.ref) liveByMatch.set(matchKey(b.ref), v);
      if (JSON.stringify(v) !== JSON.stringify(old)) { state.live[b.id] = v; changed = true; }
    }
    const groups = new Map();
    for (const b of list) {
      const key = matchKey(b.ref);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    const queue = groups.values();
    async function updateMatches() {
      for (const group of queue) for (const b of group) await updateBet(b);
    }
    try { await Promise.allSettled(Array.from({length: Math.min(4, groups.size)}, updateMatches)); }
    finally { liveBusy = false; }
    document.querySelectorAll('[data-match-score]').forEach(el => { el.textContent = liveLabel(liveByMatch.get(el.dataset.matchScore)) + (isMet(el.dataset.scoreBet) ? ' · Condition remplie' : ''); });
    if (changed && ['live','home','scorers','wallet','history'].includes(state.tab) && !state.q.trim() && !document.activeElement?.matches('input,textarea,select')) render(); else if (changed) liveBadge();
    // résumé des matchs (buts, cartons, statistiques) : rafraîchi chaque minute même quand le score ne bouge pas
    else if (state.tab === 'live' && App.resume) App.resume.fill(view, rsmGroups);
  }
  const expandedLiveMatches = new Set();
  function renderLive(r) {
    let list = liveBets(r);
    const mine = list.filter(isPlayed).length;
    if (state.liveMine) list = list.filter(isPlayed);
    const bar = `<div class="filters"><label class="chk"><input type="checkbox" id="liveMine" ${state.liveMine ? 'checked' : ''}> Seulement mes paris joués (${mine})</label></div>`;
    if (!list.length) return bar + `<div class="empty">${state.liveMine ? 'Aucun de vos paris joués n’est en cours.' : 'Aucun match de la sélection en cours.'}<br>Les scores sont actualisés chaque minute.</div>`;
    const rank = b => { const l = state.live[b.id]; return !l ? 1 : l.st === 'in' ? 0 : l.result ? 2 : 1; };
    list.sort((a, b) => rank(a) - rank(b) || a.ts - b.ts);
    const status = b => {
      const l = state.live[b.id];
      if (!l) return '<span style="color:var(--muted)">chargement…</span>';
      if (l.st === 'na') return '<span style="color:var(--muted)">score non suivi</span>';
      if (l.result) return `<span class="res-${l.result}">${RES[l.result]}</span>`;
      if (l.met) return `${MET} <small style="color:var(--muted)">règlement à la fin du match</small>`;
      if (l.st === 'pre') return `<span style="color:var(--muted)">pas encore commencé${b.sport === 'tennis' ? ' (après le match précédent sur le court)' : ''}</span>`;
      return '<span style="color:var(--accent)">en cours</span>';
    };
    // un bloc par MATCH (plusieurs pronostics sur le même match = une seule ligne de match, avec ses paris dessous)
    const mk = b => (b.a && b.a.match && b.a.match.id) || (b.ref && b.ref.id) || b.matchName;
    const groups = [];
    list.forEach(b => { const k = mk(b); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, bets: [] }); g.bets.push(b); });
    const nm = groups.length;
    const app = appIds();
    rsmGroups = new Map();
    return bar + `<div class="sect live"><h3>En direct <span class="sub">${nm} match${nm > 1 ? 's' : ''} commencé${nm > 1 ? 's' : ''} · ${list.length} pronostic${list.length > 1 ? 's' : ''} · mis à jour chaque minute</span></h3>
      <div class="lvlist">${groups.map(g => {
        const b0 = g.bets.find(b => (state.live[b.id] || {}).score) || g.bets[0], l = state.live[b0.id] || {}, x = b0.a && b0.a.match;
        const sit = g.bets.map(b => (state.live[b.id] || {}).sit).find(Boolean);
        const key = matchKey(b0.ref) || String(g.k);
        const expanded = expandedLiveMatches.has(key);
        const priority = b => isPlayed(b) ? 2 : app.has(b.id) ? 1 : 0;
        const ordered = g.bets.sort((a, b) => priority(b) - priority(a) || b.p - a.p);
        const visible = expanded ? ordered : ordered.slice(0, 1);
        const mn = String(b0.matchName || '').split(/ - | – /), names = [nameOf(x, 0) || mn[0] || '', nameOf(x, 1) || mn[1] || ''];
        // résumé du match : ouvert d'office si un pari y est joué (sauf s'il a été replié), replié sinon
        const played = g.bets.some(isPlayed), open = rsmOpen.has(key) || (played && !rsmShut.has(key));
        rsmGroups.set(key, { b: b0, names, labels: g.bets.filter(isPlayed).concat(g.bets).map(b => b.label) });
        return `<section class="lvm">
          <div class="lvh"><span class="lvt num">${hmJ(b0.ts)}</span><span class="lvc">${esc(SP[b0.sport] || '')} · ${esc(App.fr.comp(b0.comp))}</span>${tvChip(b0.a)}</div>
          <div class="lvs"><div class="lvteam">${crestOf(x, 0)}<span>${esc(names[0])}</span></div>
            <div class="lvscore num">${esc(l.score || '–')}<small>${esc(l.st === 'in' ? l.detail || 'en cours' : l.st === 'post' ? 'terminé' : '')}</small></div>
            <div class="lvteam r"><span>${esc(names[1])}</span>${crestOf(x, 1)}</div></div>
          ${sit ? `<div class="lvsit">⚡ ${esc(sit)}</div>` : ''}
          <div class="lvbets">${visible.map(b => `<div class="lvb" data-openbet="${esc(b.id)}"><span class="lbl">${isPlayed(b) ? '<span class="mine">Joué</span>' : ''}${app.has(b.id) ? '<span class="mine appb">App</span>' : ''}${esc(App.fr.label(b.label))}</span><span class="num p">${t.pct(b.p)}</span><span class="st">${status(b)}</span></div>`).join('')}</div>
          ${ordered.length > 1 ? `<button type="button" class="pill" data-live-expand="${esc(key)}" aria-expanded="${expanded}">${expanded ? 'Réduire' : 'Voir les ' + ordered.length + ' pronostics'}</button>` : ''}
          <details class="rsm" data-rsmk="${esc(key)}"${open ? ' open' : ''}><summary>Résumé du match</summary><div data-rsm="${esc(key)}">${(App.resume && App.resume.last(key)) || '<p class="rsm-no">Chargement du résumé…</p>'}</div></details>
        </section>`; }).join('')}</div></div>`;
  }

  /* ---------- Sélection (top 100) ---------- */
  // Avec une fourchette de cotes : nouveau classement des 100 meilleurs paris DANS cette fourchette,
  // pris parmi tous les paris analysés (2 par match au plus, 4 si la journée est creuse)
  function rerank(f) {
    const pool = [...new Set([...state.result.top, ...state.result.all])].filter(b => oddOk(b.p, f))
      .sort((a, b) => (b.score ?? b.p) - (a.score ?? a.p));
    const per = {}, out = [], seen = new Set();
    [1].forEach(lim => pool.forEach(b => {
      if (out.length >= 100 || seen.has(b.id) || (per[b.ref.id] || 0) >= lim) return;
      per[b.ref.id] = (per[b.ref.id] || 0) + 1; seen.add(b.id); out.push(b);
    }));
    out.sort((a, b) => (b.score ?? b.p) - (a.score ?? a.p));
    out.forEach((b, i) => { b.vr = i + 1; });
    return out;
  }
  function filtered() {
    const f = state.filters;
    const odds = f.oddMin || f.oddMax;
    if (!odds) state.result.top.forEach(b => { b.vr = b.rank; });
    let base = odds ? rerank(f) : state.result.top;
    // cote mini la plus basse acceptée (1,15) : aussi après une ré-analyse avec la compo, qui peut monter la fiabilité
    if (!state.result.replay) base = base.filter(b => 1 / b.p >= App.config.settings.minOdd - 0.005);
    if (f.value) {
      // value bets (cerveau É6) : TOUS les paris dont l'avantage corrigé est positif et la cote ≥ cote minimum,
      // sans quota ni limite par match (règle « jamais brider ») ; les risques sont des badges
      const seen = new Set();
      base = [...state.result.top, ...state.result.all].filter(b => !seen.has(b.id) && seen.add(b.id))
        .map(b => { b.val = App.engine.valueOf(b); if (b.val) b.val.nv = App.valeur.niveau(b, b.val.v); return b; }).filter(b => b.val && b.val.v.value && b.ts > Date.now() - 2 * 3600000 && oddOk(b.p, f))
        // niveau d'abord (Confiance, Sélection, Grosse cote, Value pure), puis avantage
        .sort((x, y) => ((LVR[x.val.nv && x.val.nv.lv] ?? 9) - (LVR[y.val.nv && y.val.nv.lv] ?? 9)) || y.val.ev - x.val.ev);
      base.forEach((b, i) => { b.vr = i + 1; });
    }
    if (f.mine) { const seen = new Set(); base = [...base, ...state.result.all].filter(b => state.played.has(b.id) && !seen.has(b.id) && seen.add(b.id)); base.forEach(b => { if (b.vr === undefined) b.vr = b.rank || 999; }); }
    return base.filter(b => {
      if (f.sport && b.sport !== f.sport) return false;
      if (f.comp && b.comp !== f.comp) return false;
      if (f.group && b.group !== f.group) return false;
      if (f.q && !t.norm(b.matchName + ' ' + b.label).includes(t.norm(f.q))) return false;
      if (f.time) {
        const h = new Date(b.ts).getHours();
        if (f.time === 'a' && !(h >= 6 && h < 15)) return false;
        if (f.time === 'b' && !(h >= 15 && h < 19)) return false;
        if (f.time === 'c' && !(h >= 19 && h < 23)) return false;
        if (f.time === 'n' && !(h >= 23 || h < 6)) return false;
      }
      return true;
    }).sort(sorter());
  }

  function realScore(a) {
    const x = a.real; if (!x) return '';
    if (x.sp === 'tennis') return x.players[0].sets.map((v, i) => `${v}-${x.players[1].sets[i]}`).join(' ');
    if (x.sp === 'basket') return `${x.h.pts}-${x.a.pts}`;
    return `${x.h.g}-${x.a.g}${x.detailsOk ? ` (mi-temps ${x.h.g1}-${x.a.g1})` : ''}`;
  }

  function options(list, val, all) {
    return `<option value="">${all}</option>` + list.map(v => `<option value="${esc(v[0])}" ${v[0] === val ? 'selected' : ''}>${esc(v[1])}</option>`).join('');
  }

  function renderSurprises(r) {
    if (!r.surprises.length) return '';
    return `<div class="surprises">${r.surprises.sort((a, b) => b.n - a.n).map(s => `
      <div class="s surp ${state.filters.comp === s.comp ? 'on' : ''}" data-surp="${esc(s.comp)}" role="button" tabindex="0" aria-pressed="${state.filters.comp === s.comp}" title="Cliquer : voir seulement les matchs de cette compétition"><div class="c">${esc(App.fr.comp(s.comp))}</div>
        <div class="v">${s.n} match${s.n > 1 ? 's' : ''} · ${s.expected >= 0.5 ? `≈ ${Math.max(1, Math.round(s.expected))} surprise${Math.round(s.expected) > 1 ? 's' : ''} attendue${Math.round(s.expected) > 1 ? 's' : ''}` : 'peu de surprise attendue'}</div>
        ${s.traps.length ? `<div class="p">Piège : ${s.traps.map(esc).join(', ')}</div>` : ''}
      </div>`).join('')}</div>`;
  }

  const findBet = id => state.result && ([...state.result.top, ...state.result.all].find(b => b.id === id) || null);
  const whyHtml = txt => txt ? `<p class="why"><b>Pourquoi ce pari</b>${esc(txt)}</p>` : '';
  // Deuxième avis : un seul pari par match dans la sélection ; ici le meilleur 2e pari, et le combiné des deux
  function secondHtml(a, fb) {
    const r = state.result; if (!r) return '';
    const first = fb && fb.a === a ? fb : r.top.find(b => b.a === a); if (!first) return '';
    const floor = App.config.settings.minOdd;
    const pool = [...new Set([...r.top, ...r.all])].filter(b => b.a === a && b.id !== first.id && b.group !== first.group && b.conf >= 0.6 && b.p >= 0.6 && App.winamax.betOk(b));
    const cands = pool.map(b => ({ b, j: App.compo.joint(a, first, b) })).filter(x => x.j && !x.j.nested && 1 / x.j.p >= floor);
    cands.sort((x, y) => y.j.p - x.j.p);
    const c = cands[0];
    if (!c) {
      const alt = pool.filter(b => 1 / b.p >= floor).sort((x, y) => (y.score ?? y.p) - (x.score ?? x.p))[0];
      return alt ? `<div class="second"><b>Deuxième avis sur ce match</b> : ${esc(App.fr.label(alt.label))} · ${t.pct(alt.p)} · cote mini ${t.odd(alt.p)}${wxChip(alt)}
        <div class="m">Les deux paris ne dépendent pas que du score : l’app ne calcule pas leur combiné. À jouer séparément.</div></div>` : '';
    }
    const b = c.b, jp = c.j.p, ind = first.p * b.p;
    return `<div class="second"><b>Deuxième avis sur ce match</b> : ${esc(App.fr.label(b.label))} · ${t.pct(b.p)} · cote mini ${t.odd(b.p)}${wxChip(b)}
      <div class="m">Combiné avec « ${esc(App.fr.label(first.label))} » (même match) : passe environ <strong>${t.pct(jp)}</strong> du temps · cote mini du combiné <strong>${t.odd(jp)}</strong>
      ${Math.abs(jp - ind) > 0.02 ? ` · ${jp > ind ? 'les deux vont souvent ensemble' : 'les deux se contrarient un peu'} (${t.pct(ind)} s’ils étaient indépendants)` : ''}.
      À ne jouer en combiné que si la cote proposée pour ce combiné est au moins ${t.odd(jp)}.</div></div>`;
  }
  function detailHtml(a, focusId) {
    const fb = focusId ? findBet(focusId) : null;
    const others = state.result.all.filter(b => b.a === a && b.id !== focusId).slice(0, 8);
    let form = '';
    if (a.forms) {
      const side = (k, nm) => a.forms[k] ? `<div>${esc(nm)} <span class="form">${a.forms[k].slice(0, 6).map(f => `<span class="${f.r}">${f.r}</span>`).join('')}</span></div>` : '';
      form = side('h', a.match.h && a.match.h.short) + side('a', a.match.a && a.match.a.short);
    }
    const st = a.standings && (a.standings.h || a.standings.a) ? `<div style="margin-top:6px;color:var(--muted)">Classement : ${a.standings.h ? `${esc(a.match.h.short)} ${a.standings.h.rank}e (${a.standings.h.pts} pts)` : ''}${a.standings.h && a.standings.a ? ' · ' : ''}${a.standings.a ? `${esc(a.match.a.short)} ${a.standings.a.rank}e (${a.standings.a.pts} pts)` : ''}${a.ha && a.ha.h && a.ha.a ? `<br>À domicile : ${esc(a.match.h.short)} ${a.ha.h.rank}e · à l’extérieur : ${esc(a.match.a.short)} ${a.ha.a.rank}e` : ''}${a.poss && a.poss.h && a.poss.a ? `<br>Possession moyenne : ${esc(a.match.h.short)} ${a.poss.h} % · ${esc(a.match.a.short)} ${a.poss.a} %` : ''}</div>` : '';
    const sc = a.scorers && a.scorers.length ? `<h4 style="margin-top:12px">Buteurs</h4><table class="mini">${a.scorers.map(s => `<tr><td>${esc(s.name)} <span style="color:var(--dim)">${esc(s.team)}</span>${s.rev ? ' <span style="color:var(--accent)">revenant</span>' : ''}</td><td class="n">${s.g} but${s.g > 1 ? 's' : ''}</td><td class="n">${s.rank ? s.rank + 'e du championnat' : ''}</td></tr>`).join('')}</table>` : '';
    const isActu = a.compo && a.compo.src === 'actu', isBl = a.compo && a.compo.src === 'blessures', avec = isBl ? 'avec les absents' : isActu ? 'avec l’actualité' : 'avec la compo';
    const srcs = isActu && a.compo.sources.length ? ` · Sources : ${a.compo.sources.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${i + 1}</a>`).join(', ')}` : '';
    const cmp = a.compo ? `<div class="compobox"><b>${isBl ? 'Analyse avec les blessés et suspendus connus (Transfermarkt, Sportsgambler, Premier League), avant la compo' : isActu ? 'Analyse avec l’actualité (lue par l’IA, avant la compo officielle)' : 'Analyse avec la composition officielle'}</b> <span style="color:var(--muted)">(${d.hm(a.compo.at)})</span>
      ${fb && fb.adj ? `<div class="cmpv">Ce pari : <span>${t.pct(fb.adj.p0)}</span> la nuit → <strong>${t.pct(fb.p)}</strong> ${avec}${fb.adj.note ? ` · ${esc(fb.adj.note)}` : ''}</div>` : ''}
      <ul>${a.compo.why.map(w => `<li>${esc(w)}</li>`).join('') || `<li>${isActu ? 'Pas d’absent ni de rotation annoncés.' : 'Compositions habituelles : rien ne change.'}</li>`}</ul>
      <div style="color:var(--muted);font-size:12.5px">Buts attendus : ${t.num(a.lh, 1)} - ${t.num(a.la, 1)} la nuit → ${t.num(a.compo.lh, 1)} - ${t.num(a.compo.la, 1)} ${avec}. L’analyse de la nuit reste gardée pour comparer.${srcs}</div></div>` : '';
    const pBtn = b => b.ts > Date.now() ? `<button class="wal-play ${state.played.has(b.id) ? 'on' : ''}" data-play="${esc(b.id)}">${state.played.has(b.id) ? '✓ Joué' : 'Je le joue'}</button>` : '';
    const top = fb && fb.ts > Date.now() ? `<p style="margin:0 0 10px">${pBtn(fb)}</p>` : '';
    return `${top}${tvLine(a)}${cmp}${fb ? ((App.deep && App.deep(fb)) || whyHtml(App.why(fb))) : ''}${secondHtml(a, fb)}${App.construits && a.sport === 'soccer' ? App.construits.html(a, [...new Set([...state.result.top, ...state.result.all])]) : ''}${a.sport === 'soccer' && App.fiche && App.fiche.openFace ? `<div class="faceauto" data-faceauto data-id="${App.t.esc(a.match.id)}" data-h="${App.t.esc(a.match.h.name)}" data-a="${App.t.esc(a.match.a.name)}" data-ts="${esc(a.match.ts || '')}"></div>` : ''}${App.joueurs ? App.joueurs.html(a) : ''}${App.nhl ? App.nhl.html(a) : ''}<div class="cols">
      <div><h4>Analyse</h4><ul>${a.factors.map(f => `<li>${esc(f)}</li>`).join('') || '<li>Rien de particulier</li>'}</ul>${form ? `<h4 style="margin-top:12px">Forme (du plus récent au plus ancien)</h4>${form}` : ''}${st}</div>
      <div><h4>Autres paris sur ce match</h4><table class="mini">${others.map(b => `<tr><td>${esc(App.fr.label(b.label))}</td><td class="n">${t.pct(b.p)}</td><td class="n">${t.odd(b.p)}</td><td class="n">${pBtn(b)}</td></tr>`).join('')}</table>${sc}</div>
    </div>`;
  }

  /* ---------- Cotes en mouvement : la vraie cote Winamax relevée à 0 h 30, 5 h 30, 17 h et 1 h avant le match ---------- */
  /* « Les deux équipes marquent » du jour : les meilleurs candidats, avec la chance corrigée par le calibrage mesuré
     (js/calib.js), la cote juste, la cote minimum et la cote Winamax si elle est relevée. Affichés même sans bonne cote
     (règle « jamais brider ») : c'est la cote minimum qui dit s'il faut jouer. */
  function bttsHtml(r) {
    const seen = new Set(), now = Date.now();
    const list = [...(r.top || []), ...(r.others || []), ...(r.all || [])].filter(b => {
      if (!b || !b.settle || b.settle.k !== 'btts' || b.settle.sel !== true || !(b.ts > now) || seen.has(b.id)) return false;
      seen.add(b.id); return true;
    }).sort((a, b) => b.p - a.p).slice(0, 15);
    if (!list.length) return '';
    const C = App.calib && App.calib.info && App.calib.info.btts;
    const rows = list.map(b => {
      const v = App.valeur.evaluate(b) || {}, good = v.value;
      return `<tr><td class="num" style="color:var(--muted);width:60px">${new Date(b.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
        <td>${esc(b.matchName || (b.a && b.a.match ? `${b.a.match.h.short} - ${b.a.match.a.short}` : ''))}<div style="color:var(--muted);font-size:11.5px">${esc(App.fr.comp(b.comp || ''))}</div></td>
        <td class="n"><b>${t.pct(b.p)}</b></td><td class="n">${v.fair ? t.num(v.fair, 2) : '–'}</td><td class="n">${v.minOdd ? t.num(v.minOdd, 2) : '–'}</td>
        <td class="n">${v.odd ? `${t.num(v.odd, 2)}${v.status === 'estime' ? ' <span style="color:var(--muted)">(estimée)</span>' : ''}` : '<span style="color:var(--muted)">à vérifier</span>'}</td>
        <td class="${good ? 'res-won' : ''}" style="white-space:nowrap">${good ? '✅ Bonne cote' : v.odd ? 'Cote trop basse' : `Prendre à ${v.minOdd ? t.num(v.minOdd, 2) : '–'} ou plus`}</td></tr>`;
    }).join('');
    return `<div class="sect"><h3>Les deux équipes marquent du jour</h3>
      <p class="muted" style="margin:0 0 8px">Les ${list.length} matchs où l’app voit le plus de chances que les deux équipes marquent. Chance corrigée avec les résultats réels des 14 derniers jours${C && C.n ? ` (${C.n} matchs contrôlés : ${t.pct(C.prevu)} prévus, ${t.pct(C.reel)} réels ; correction appliquée à ${Math.round(App.calib.weight(C.n) * 100)} %)` : ''}. Joue seulement si la cote Winamax atteint la cote minimum.</p>
      <table class="mini"><tr style="color:var(--muted)"><td>Heure</td><td>Match</td><td class="n">Chance</td><td class="n">Cote juste</td><td class="n">Cote mini</td><td class="n">Winamax</td><td>Verdict</td></tr>${rows}</table></div>`;
  }
  function oddsCurve(track) {
    const samples = track.filter(s => Number.isFinite(s.t) && Number.isFinite(s.odd));
    if (samples.length < 2) return '';
    const start = samples[0].t, duration = samples[samples.length - 1].t - start;
    if (duration <= 0) return '';
    const odds = samples.map(s => s.odd), low = Math.min(...odds), high = Math.max(...odds);
    const points = samples.map(s => ({
      x: (4 + 104 * (s.t - start) / duration).toFixed(1),
      y: (high === low ? 15 : 26 - 22 * (s.odd - low) / (high - low)).toFixed(1)
    }));
    const description = esc(samples.map(s => s.lab + ' : ' + t.num(s.odd, 2)).join(' ; '));
    return `<svg class="odds-curve" viewBox="0 0 112 30" role="img" aria-label="${description}">
      <title>${description}</title><polyline points="${points.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
      ${points.map(p => `<circle cx="${p.x}" cy="${p.y}" r="2.5" fill="currentColor"/>`).join('')}</svg>`;
  }
  /* parieurs Winamax contre bookmaker, ajouté après coup sur chaque ligne de « Cotes en mouvement » (prix Pinnacle en direct :
     App.journee.load, cache 5 min) : part des parieurs Winamax sur ce pari contre la chance que lui donne le bookmaker */
  const MVB = new Map();
  async function fillMoves() {
    const els = [...document.querySelectorAll('[data-mvb]:not([data-done])')];
    if (!els.length || !App.journee || !App.journee.infoFor) return;
    await App.journee.load().catch(() => null);
    document.querySelectorAll('[data-mvstat]:not([data-done])').forEach(el => { el.dataset.done = '1'; el.innerHTML = App.journee.parieursHtml(true); });
    els.forEach(el => {
      el.dataset.done = '1';
      const b = MVB.get(el.dataset.mvb), x = b && App.journee.infoFor(b);
      if (!x) return;
      const d = Math.round((x.pub - x.f) * 100);
      const verdict = d >= 10 ? '<b class="res-won">les parieurs y croient plus</b>' : d <= -10 ? '<b class="res-lost">les parieurs y croient moins</b>' : 'd’accord';
      el.innerHTML = `<span title="Bookmaker = juste prix de ${esc(x.src)}">Parieurs Winamax ${Math.round(x.pub * 100)} % · bookmaker ${Math.round(x.f * 100)} % → ${verdict}${Math.abs(d) >= 10 ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)} pts)` : ''}</span>`;
    });
  }
  function movesHtml(r) {
    if (!r || r.replay) return '';
    const seen = new Set(), list = [];
    // tous les paris analysés (pas seulement la sélection) : c'est là que se cachent les cotes qui montent
    [...(r.app || []).map(x => x.b), ...r.top, ...(r.all || []).filter(b => b.p >= 0.4 && b.conf >= 0.6 && b.ts > Date.now())].forEach(b => {
      if (!b || seen.has(b.id)) return; seen.add(b.id);
      const tr = App.cotes.track(b);
      if (tr.length < 2) return;
      const o0 = tr[0].odd, o1 = tr[tr.length - 1].odd, ch = o1 / o0 - 1;
      if (Math.abs(ch) < 0.04) return;
      const p = b.sport === 'tennis' ? b.p * 0.95 : b.p;
      list.push({ b, tr, ch, edge: p * o1 });
    });
    if (!list.length) return '';
    // les plus fortes variations d'abord ; un pari par match
    list.sort((x, y) => Math.abs(y.ch) - Math.abs(x.ch));
    const usedM = new Set();
    const one = list.filter(x => { const m = x.b.ref && x.b.ref.id; if (usedM.has(m)) return false; usedM.add(m); return true; });
    MVB.clear(); one.slice(0, 12).forEach(x => MVB.set(x.b.id, x.b));
    list.length = 0; list.push(...one);
    const row = x => {
      // relevé horaire : beaucoup de points ; on montre le premier et les 3 derniers (la courbe garde tout)
      const pts = x.tr.length > 4 ? [x.tr[0], null, ...x.tr.slice(-3)] : x.tr;
      const odds = pts.map(z => z ? `<span title="${esc(z.lab)}">${t.num(z.odd, 2)}</span>` : '…').join(' → ');
      const labs = pts.map(z => z ? esc(z.lab) : '…').join(' → ');
      // étude 06/12 (53 777 matchs) : cote qui monte = l'équipe gagne moins que prévu (jamais un avantage qui grandit) ;
      // cote qui baisse = elle gagne plus que la cote de départ l'annonçait, mais pas plus que la nouvelle cote : l'avantage était avant
      const up = x.ch > 0, tag = up && x.edge >= 1.05 ? '<span class="mv bad" title="L’app reste confiante, mais le marché a appris quelque chose : quand la cote monte, l’équipe gagne moins souvent que prévu">méfiance : le marché y croit moins</span>'
        : up ? '<span class="mv bad">le marché y croit moins</span>' : '<span class="mv good" title="Bonne affaire si tu l’as pris avant la baisse ; à la nouvelle cote, plus d’avantage">le marché y croit plus</span>';
      return `<tr class="hrow" data-openbet="${esc(x.b.id)}"><td class="num" style="width:54px;color:var(--muted)">${hmJ(x.b.ts)}${scoreSlot(x.b)}</td>
        <td>${esc(App.fr.label(x.b.label))}<div style="color:var(--muted);font-size:12.5px">${esc(App.fr.label(x.b.matchName))} · ${esc(SP[x.b.sport] || '')} · ${t.pct(x.b.p)}</div></td>
        <td class="n" style="white-space:nowrap">${odds} <b class="${up ? 'res-lost' : 'res-won'}">${up ? '▲' : '▼'} ${t.num(Math.abs(x.ch) * 100, 0)} %</b><div style="color:var(--muted);font-size:11.5px">${labs}</div></td>
        <td>${tag}<div class="mvpub" data-mvb="${esc(x.b.id)}" style="font-size:12px;margin-top:3px"></div></td><td class="odds-trend ${up ? 'res-lost' : 'res-won'}">${oddsCurve(x.tr)}</td></tr>`;
    };
    return `<div class="sect"><h3>Cotes en mouvement</h3><p class="muted" style="margin:0 0 8px">Vraie cote Winamax : relevée chaque heure par le téléphone ou le PC pour le pari principal (1N2 ou vainqueur), et à 0 h 30, 5 h 30, 17 h et 1 h avant le match pour les autres paris (quota gratuit : ces relevés-là peuvent manquer).<br>
      <b>Ce que disent 53 777 vrais matchs (2019-2026)</b> : une cote qui <b>baisse</b> annonce plus de victoires que la cote de départ, mais exactement ce que dit la nouvelle cote : l’avantage, c’était <i>avant</i> la baisse (+2 à +7 %) ; jouer après fait perdre 8 à 13 % des mises (6 % pour une cote stable).
      Une cote qui <b>monte</b> n’est jamais un avantage qui grandit : l’équipe gagne moins souvent que prévu (le marché a appris une mauvaise nouvelle) et ces paris perdent 7 à 13 %.</p><div data-mvstat></div>
      <table class="mini">${list.slice(0, 12).map(row).join('')}</table></div>`;
  }
  function renderTop() {
    const r = state.result;
    const f = state.filters;
    const comps = [...new Set(r.top.map(b => b.comp))].sort().map(c => [c, App.fr.comp(c)]);
    const groups = [...new Set(r.top.map(b => b.group))].sort().map(g => [g, g]);
    const rows = filtered();
    // paris à petite cote (moins de 1,40, cote Winamax relevée sinon cote juste) : gardés, mais pas en paris principaux
    const SMALL = 1.40;
    const oddOfB = b => { const v = App.valeur.evaluate(b); return v && v.status === 'ok' && v.odd ? v.odd : 1 / b.p; };
    let main = rows, small = [];
    if (!r.replay && !f.value && !f.mine) {
      small = rows.filter(b => oddOfB(b) < SMALL - 1e-9);
      // paris principaux : les plus fiables parmi TOUS les paris analysés à 1,40 ou plus (un par match), pas seulement la sélection
      if (!(+f.oddMin >= SMALL)) { const keep = f.oddMin; f.oddMin = String(SMALL); main = filtered().filter(b => oddOfB(b) >= SMALL - 1e-9); f.oddMin = keep; }
      else main = rows.filter(b => oddOfB(b) >= SMALL - 1e-9);
      // paris du portefeuille de l'app : toujours visibles dans la Sélection (choisis pour leur gain, pas leur fiabilité)
      const inList = new Set([...main, ...small].map(b => b.id));
      const appB = (r.app || []).map(x => r.all.find(b => b.id === x.id) || x.b)
        .filter(b => b && b.a && !inList.has(b.id) && (!f.sport || b.sport === f.sport) && (!f.comp || b.comp === f.comp) && (!f.q || t.norm(b.matchName + ' ' + b.label).includes(t.norm(f.q))));
      appB.forEach(b => { b.notes = b.notes || []; b.a.tags = b.a.tags || []; });
      main = [...main, ...appB];
      if (appB.length) main.sort(sorter()); // les paris de l'app s'insèrent à leur place dans le tri choisi (heure, fiabilité…), pas en fin de liste
      if (state.sort === 'rel' && !state.rev) { main.forEach(b => { b.score = selScore(b); }); main = onePerMatch(main.sort((a, b) => b.score - a.score)); }
      main.forEach((b, i) => { b.vr = i + 1; });
      small.forEach(b => { b.vr = '·'; });
    }
    let html = r.replay ? replaySummary(r) : renderAlerts(r);
    const nLive = new Set(liveBets(r).map(b => matchKey(b.ref) || b.matchName)).size;
    if (nLive) html += `<p class="warn" style="color:var(--text)"><a href="#" data-gotab="live" style="color:var(--accent)">${nLive} match${nLive > 1 ? 's' : ''} de la sélection en cours : voir l’onglet En direct</a></p>`;
    html += renderSurprises(r);
    if (r.warnings.length) html += `<p class="warn">${r.warnings.map(esc).join(' · ')}</p>`;
    if (r.extras && !r.extras.ok) html += `<p class="warn">Données ouvertes inactives (xG, arbitres, transferts) : ouvrez l'app avec Lancer.bat pour en profiter.</p>`;
    const nAct = ['sport', 'comp', 'group', 'time', 'oddMin', 'oddMax', 'value', 'mine', 'q'].filter(k => f[k]).length;
    html += `<button class="btn2 ftoggle" data-ftoggle>Filtres et tri${nAct ? ` (${nAct} actif${nAct > 1 ? 's' : ''})` : ''} ${state.fopen ? '▲' : '▼'}</button><div class="filters ${state.fopen ? 'fopen' : ''}">
      <select data-f="sport">${options(Object.entries(SP).filter(([k]) => r.top.some(b => b.sport === k)).map(([k, v]) => [k, v]), f.sport, 'Tous les sports')}</select>
      <select data-f="comp">${options(comps, f.comp, 'Toutes les compétitions')}</select>
      <select data-f="group">${options(groups, f.group, 'Tous les types de paris')}</select>
      <select data-f="time">${options([['a', 'Avant 15 h'], ['b', '15 h - 19 h'], ['c', '19 h - 23 h'], ['n', 'Nuit (23 h - 6 h)']], f.time, 'Toute la journée')}</select>
      <select data-f="oddMin">${options(ODDS.map(o => [String(o), 'Cote dès ' + t.num(o, 2)]), f.oddMin, 'Cote : pas de minimum')}</select>
      <select data-f="oddMax">${options(ODDS.map(o => [String(o), 'Cote jusqu’à ' + t.num(o, 2)]), f.oddMax, 'Cote : pas de maximum')}</select>
      <select data-f="value" class="${f.value ? 'sortsel' : ''}">${options([['1', 'Paris qui rapportent']], f.value, 'Paris les plus fiables')}</select>
      <select data-f="mine">${options([['1', `Mes paris joués (${state.played.size})`]], f.mine, 'Tous les paris')}</select>
      <input data-f="q" placeholder="Équipe, joueur…" value="${esc(f.q)}">
      <select data-sort-sel="top" class="sortsel">${Object.entries(SORTS).filter(([k]) => k !== 'res' || r.replay).map(([k, v]) => [0, 1].map(rv => `<option value="${k}|${rv}" ${k === state.sort && !!rv === state.rev ? 'selected' : ''}>Trier : ${v[0]} (${v[1 + rv]})</option>`).join('')).join('')}</select>
      <span class="count">${rows.length} pari${rows.length > 1 ? 's' : ''}${f.oddMin || f.oddMax ? ' dans cette fourchette de cotes' : ''} · ${r.analyses.length} matchs analysés</span>
    </div>`;
    if (f.value) html += `<p class="why"><b>Paris qui rapportent</b>Ici, l’app ne classe plus par fiabilité mais par gain attendu : ce sont les paris où la cote Winamax estimée (cote des bookmakers moins la marge de Winamax, mesurée chaque matin) reste plus haute que la cote mini de l’app. Exemple : +8 % veut dire qu’en moyenne, 100 € misés sur ce type de pari rapportent 108 €. Jouez-le seulement si Winamax propose au moins la cote mini. Quand le relevé du matin a trouvé la vraie cote Winamax du pari (pastille « Winamax »), c’est elle qui est utilisée ; sinon l’app garde l’estimation.</p>`;
    if (!rows.length) return html + `<div class="empty">${f.value ? 'Aucun pari qui rapporte n’a été trouvé pour cette journée (ou avec ces filtres).' : 'Aucun pari ne correspond à ces filtres.'}</div>`;
    const th = (k, txt, st) => `<th data-sort="${k}" class="${state.sort === k ? 'sorted' : ''}" ${st ? `style="${st}"` : ''} title="Trier (cliquer à nouveau pour inverser)">${txt}${state.sort === k ? (state.rev ? ' ▲' : ' ▼') : ''}</th>`;
    html += `<table class="grid"><thead><tr><th class="pl" title="Cochez les paris que vous jouez">Joué</th><th style="text-align:right">#</th>${th('time', 'Heure')}${th('comp', 'Compétition')}${th('match', 'Match')}${th('group', 'Pari')}${th('rel', 'Fiabilité')}${th('odd', 'Cote mini')}${th('conf', 'Confiance')}<th>À savoir</th>${r.replay ? th('res', 'Résultat') : ''}</tr></thead><tbody>`;
    const aIds = appIds();
    const rowOf = b => {
      let html = '';
      const open = state.open === b.id;
      html += `<tr class="row ${b.vr <= 10 ? 't10' : ''}" data-id="${esc(b.id)}">
        <td class="pl"><input type="checkbox" data-play="${esc(b.id)}" ${state.played.has(b.id) ? 'checked' : ''} title="Je joue ce pari"></td>
        <td class="rk">${b.vr}</td>
        <td class="time num">${timeHtml(b)}</td>
        <td class="comp"><div class="cname" title="${esc(App.fr.comp(b.comp))}"><span class="sp">${SP[b.sport]}</span>${esc(App.fr.comp(b.comp))}</div>${tvChip(b.a)}</td>
        <td class="mt">${teamsHtml(b.a)}</td>
        <td class="bet">${esc(App.fr.label(b.label))}</td>
        <td class="rel"><span class="v num">${t.pct(b.p)}</span>${adjTag(b)}<div class="bar"><div style="width:${Math.round(b.p * 100)}%"></div></div></td>
        <td class="odd num"><span class="oddv">${t.odd(b.p)}</span>${wxChip(b)}</td>
        <td class="conf ${confCls(b.conf)}"><span class="oddm">cote mini <b class="num">${t.odd(b.p)}</b> · </span><i></i>${confTxt(b.conf)}</td>
        <td class="notes" data-meta="${esc(d.hm(b.ts) + ' · ' + b.comp)}">${f.value && b.val ? `<span class="valn">Winamax ≈ ${t.num(b.val.odd, 2)} · +${Math.round((b.val.ev - 1) * 100)} %</span>` : ''}${aIds.has(b.id) ? '<span class="appn">Joué par l’app</span>' : ''}${betAlert(b) ? '<span class="altag">Alerte compo</span>' : matchAlert(b) ? '<span class="trap">Compo modifiée</span>' : ''}${b.a.compo ? '<span class="cmpn">Compo prise en compte</span>' : ''}${[...b.notes, ...b.a.tags.filter(x => !b.notes.includes(x) && x !== 'Match piège')].slice(0, 3).map(n => `<span class="${n === 'Match piège' ? 'trap' : ''}">${esc(n)}</span>`).join('')}</td>
        ${r.replay ? `<td class="res res-${b.result}">${RES[b.result] || ''}<div style="color:var(--dim);font-size:12px">${esc(realScore(b.a))}</div></td>` : ''}
      </tr>`;
      if (open) html += `<tr class="detail"><td colspan="11">${detailHtml(b.a, b.id)}</td></tr>`;
      return html;
    };
    main.forEach(b => { html += rowOf(b); });
    if (!main.length) html += `<tr><td colspan="11" class="empty">Aucun pari principal (cote d’au moins ${t.num(SMALL, 2)}) avec ces filtres : voir les paris à petite cote plus bas.</td></tr>`;
    html += `</tbody></table>
      <p class="warn" style="margin-top:14px">Heures du tennis (≈) : indicatives, le match commence à la suite du précédent sur le même court. Fiabilité : probabilité calculée que le pari passe. Cote mini : en dessous de cette cote sur Winamax, le pari ne vaut pas le coup sur la durée. Confiance : quantité de données disponibles (faible = pari déclassé).</p>`;
    html += movesHtml(r); // cotes en mouvement sous le tableau : compétitions et filtres restent en haut
    if (small.length) html += `<div class="sect"><h3>Paris à petite cote (moins de ${t.num(SMALL, 2)}) <span style="color:var(--muted);font-size:14px">${small.length} pari${small.length > 1 ? 's' : ''}</span></h3>
      <p class="muted" style="margin:0 0 8px">Gardés pour information, mais ce ne sont pas des paris principaux : à une cote si basse, un seul pari perdu efface le gain de plusieurs paris gagnés, et la marge de Winamax mange l’avantage. Cote Winamax relevée quand elle existe, sinon cote juste calculée.</p>
      <table class="grid"><thead><tr><th class="pl">Joué</th><th style="text-align:right">#</th><th>Heure</th><th>Compétition</th><th>Match</th><th>Pari</th><th>Fiabilité</th><th>Cote mini</th><th>Confiance</th><th>À savoir</th>${r.replay ? '<th>Résultat</th>' : ''}</tr></thead><tbody>${small.map(rowOf).join('')}</tbody></table></div>`;
    if (!r.replay) html += bttsHtml(r);
    return html;
  }

  /* ---------- Combinés ---------- */
  function renderCombos() {
    const cf = state.cfilters;
    const csorts = { rel: ['Fiabilité', (a, b) => b.p - a.p], oddAsc: ['Cote (plus petite d’abord)', (a, b) => b.p - a.p],
      oddDesc: ['Cote (plus grande d’abord)', (a, b) => a.p - b.p], time: ['Heure du premier match', (a, b) => Math.min(...a.legs.map(l => l.ts)) - Math.min(...b.legs.map(l => l.ts))] };
    const prep = list => list.filter(c => oddOk(c.p, cf)).sort((csorts[cf.sort] || csorts.rel)[1]);
    const doubles = prep(state.result.combos.doubles), triples = prep(state.result.combos.triples);
    const bar = `<div class="filters">
      <select data-cf="oddMin">${options(ODDS.map(o => [String(o), 'Cote dès ' + t.num(o, 2)]), cf.oddMin, 'Cote : pas de minimum')}</select>
      <select data-cf="oddMax">${options(ODDS.map(o => [String(o), 'Cote jusqu’à ' + t.num(o, 2)]), cf.oddMax, 'Cote : pas de maximum')}</select>
      <select data-cf="sort" class="sortsel">${Object.entries(csorts).map(([k, v]) => `<option value="${k}" ${k === cf.sort ? 'selected' : ''}>Trier : ${v[0]}</option>`).join('')}</select>
    </div>`;
    const playBox = c => `<label class="chk play"><input type="checkbox" data-playc="${esc(c.id)}" ${state.played.has(c.id) ? 'checked' : ''}> Je le joue</label>`;
    // Carte d'un combiné (même style que l'historique) : paris à gauche, fiabilité et cote mini à droite
    // un clic sur un pari du combiné ouvre son analyse ; ailleurs sur la carte : fiche du combiné (tous ses paris)
    const card = (c, top, odd) => `<div class="hc ccard st-${c.result || 'pending'}${state.played.has(c.id) ? ' is-played' : ''}" data-combo="${esc(c.id)}"><i class="hs"></i>
      <div class="hb">${top ? `<div class="hm tgt">${top}</div>` : ''}${c.legs.map(l => `<div class="cleg" data-openbet="${esc(l.id)}" title="Voir l’analyse de ce pari"><div class="hbet">${esc(App.fr.label(l.label))}</div><div class="hm">${esc(App.fr.label(l.matchName))} · ${esc(SP[l.sport] || '')} · ${hmJ(l.ts)}${scoreSlot(l)} · ${t.pct(l.p)} ${l.a ? tvChip(l.a) : ''}</div></div>`).join('')}
        <div class="hchips">${playBox(c)}</div></div>
      <div class="hr"><div class="hp">${miniRing(c.p)}</div><div class="hm">cote mini <b class="num">${odd}</b></div>${c.wo ? `<div class="hm" title="Cote Winamax vraie (relevé du matin) ou estimée, des paris du combiné multipliées">Winamax ≈ <b class="num">${t.num(c.wo, 2)}</b></div>` : ''}${c.result ? `<div class="hres">${RES[c.result]}</div>` : ''}</div></div>`;
    const block = (title, list) => `<h3>${title}</h3>` + (list.length ? `<div class="hlist">${list.map(c => card(c, '', t.odd(c.p))).join('')}</div>` : '<div class="empty">Aucun combiné ne correspond (filtre de cote, ou pas assez de matchs différents).</div>');
    const H = state.result.combos.hard || [];
    const hard = `<h3>Grosses cotes du jour</h3>` + (H.length ? `<div class="hlist">${[5, 10, 15].map(T => H.filter(c => c.target === T).map(c => card(c, `Cote visée ${T} · ${c.style === 'courte' ? 'version courte' : 'version sûre'} · ${c.legs.length} pari${c.legs.length > 1 ? 's' : ''}`, t.num(1 / c.p, 2))).join('')).join('')}</div>
      <p class="warn">Version sûre : beaucoup de paris parmi les plus fiables du jour. Version courte : moins de matchs (cotes de 1,40 à 2,30), donc moins de marge prise par Winamax. Un seul pari par match, deux matchs au plus d’un même championnat. Une grosse cote reste un pari risqué : à jouer petit.</p>`
      : '<div class="empty">Pas assez de paris fiables aujourd’hui pour construire une grosse cote.</div>');
    return `<div class="combos">${bar}${hard}${block('Combinés à 2 paris · cote Winamax d’au moins 3', doubles)}${block('Combinés à 3 paris · cote Winamax d’au moins 3', triples)}
      <p class="warn" style="margin-top:14px">Chaque combiné vise une cote Winamax d’au moins 3 (vraie cote du matin quand elle est connue, sinon estimée) : pour y arriver on prend des paris à cote 1,25-2,60, pas les plus sûrs du jour (1,10-1,20), donc la fiabilité d’un combiné est plus basse (30 à 45 %). Chaque combiné ne mélange que des matchs différents, et jamais deux matchs du même championnat de foot (pour ne pas empiler les favoris d'une même journée).</p></div>`;
  }

  /* ---------- Matchs ---------- */
  function renderMatches() {
    const r = state.result;
    const groups = {};
    r.analyses.forEach(a => { const k = SP[a.sport] + ' · ' + App.fr.comp(a.comp); (groups[k] = groups[k] || []).push(a); });
    let html = !r.replay && App.recherche ? App.recherche.html() : '';
    const programme = App.cotes.programme(r.W.key);
    // Journée Winamax complète (tous les matchs, pronostic et comparaison au juste prix Pinnacle) : remplie par js/journee.js
    if (App.journee && !r.replay) html += '<div id="journee-wx"></div>';
    else if (programme.length) html += `<details class="sect"><summary>Programme Winamax · ${programme.length} rencontres relevées</summary>${programmeHtml(programme)}</details>`;
    Object.entries(groups).sort().forEach(([g, list]) => {
      html += `<div class="mgroup"><h3>${esc(g)}</h3><div class="hlist">`;
      list.forEach(a => {
        const id = 'm' + a.match.id;
        let probs;
        if (a.sport === 'soccer' && a.p1 !== undefined && a.pX !== undefined) probs = `1 <b>${t.pct(a.p1)}</b> · N <b>${t.pct(a.pX)}</b> · 2 <b>${t.pct(a.p2)}</b>`;
        else probs = a.fav ? `Favori : <b>${esc(a.fav.name)}</b> ${t.pct(a.fav.pWin)}` : '';
        html += `<div class="hc mcard${state.open === id ? ' open' : ''}" data-m="${id}"><i class="hs"></i>
          <div class="hb"><div class="ht">${teamsHtml(a)}</div><div class="hm">${hmJ(a.match.ts)}${scoreSlot(a)} ${tvChip(a)}</div>
            ${a.tags.length ? `<div class="hchips">${a.tags.map(x => `<span class="hch${x === 'Match piège' ? ' trap' : ''}">${esc(x)}</span>`).join('')}</div>` : ''}</div>
          <div class="hr probs">${probs}</div></div>`;
        if (state.open === id) html += `<div class="mdetail detail hcard-detail">${detailHtml(a, null)}</div>`;
      });
      html += '</div></div>';
    });
    return html || '<div class="empty">Aucun match à venir dans les compétitions choisies.</div>';
  }

  /* ---------- Historique ---------- */
  const RESTXT = v => {
    const live = state.live[v.bet?.id];
    return { won: 'Gagné', lost: 'Perdu', void: 'Annulé' }[v.result || live?.result] ||
      (live?.met ? 'Condition remplie' : live?.st === 'in' ? 'En cours' : live?.st === 'post' ? 'Terminé · règlement en attente' : 'En attente');
  };
  const longDate = ts => new Date(ts).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  function shotHtml(v) {
    return v.shot ? `<div class="shotbox"><img src="${esc(v.shot)}" alt="Capture du pari" class="shot" data-shot title="Cliquer pour agrandir"></div>` : '';
  }
  function histDetail(v) {
    const b = v.bet;
    if (v.type === 'B' && v.legs) return `<div style="color:var(--muted);margin-bottom:6px">${esc(b.label)} · cote totale ${t.num(v.odd0 || b.wx || 0, 2)}${v.late ? ' · <b>ajouté après coup</b>' : ''}</div>
      <table class="mini">${v.legs.map(l => `<tr><td>${{ won: '✅', lost: '⛔', void: '↺' }[l.result] || (l.settle ? '⏳' : '✋')}</td><td>${esc(l.matchName)}</td><td>${esc(l.label)}</td><td class="n">${l.odd ? t.num(l.odd, 2) : '–'}</td><td>${l.ts ? esc(`${longDate(l.ts)} ${d.hm(l.ts)}`) : 'non suivi : à vérifier toi-même'}</td></tr>`).join('')}</table>${shotHtml(v)}`;
    if (v.manual) return `<div style="color:var(--muted);margin-bottom:6px">Mon prono${v.late ? ' · <b>ajouté après coup</b>' : ''} · ${esc(b.label)} · cote ${t.num(b.wx || 0, 2)}</div>${shotHtml(v)}`;
    const at = v.at || v.savedAt;
    // pronostics enregistrés avant cette version : on retrouve l'analyse si elle est encore chargée
    const live = !b.why || !b.an ? findBet(b.id) : null;
    const dopt = { past: true, result: v.result, wx: v.wx };
    const deepHtml = !App.deep ? '' : (b.an ? App.deep({ ...b, a: b.an }, dopt) : '') || (live ? App.deep(live, dopt) : '');
    const why = b.why || (live ? App.why(live) : '');
    const factors = (b.factors && b.factors.length) ? b.factors : live ? live.a.factors : [];
    const [fh, fa] = b.sport === 'soccer' ? String(b.matchName || '').split(/\s+-\s+/) : [];
    const faceB = fh && fa && App.fiche && App.fiche.openFace ? `<div class="faceauto" data-faceauto data-id="" data-h="${esc(fh)}" data-a="${esc(fa)}" data-ts="${esc(b.ts || '')}"></div>` : '';
    return faceB + `<div style="color:var(--muted);margin-bottom:6px">Pronostic donné le ${esc(longDate(at))} à ${d.hm(at)} · match le ${esc(longDate(b.ts))} à ${d.hm(b.ts)} · ${esc(App.fr.comp(b.comp))} · fiabilité ${t.pct(b.p)} · cote mini ${t.odd(b.p)}</div>
      ${v.type === 'B' ? brainBox(v) : ''}
      ${v.adj ? `<div class="compobox"><b>${v.adj.src === 'blessures' ? 'Avec les blessés et suspendus connus' : v.adj.src === 'actu' ? 'Avec l’actualité' : 'Avec la composition officielle'}</b> (${d.hm(v.adj.at)}) : <strong>${t.pct(v.adj.p)}</strong> au lieu de ${t.pct(v.adj.p0)} la nuit${v.adj.note ? ` · ${esc(v.adj.note)}` : ''}<ul>${(v.adj.why || []).map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      ${v.late ? '<p class="warn" style="margin:6px 0">Pari ajouté après coup (après la journée du match).</p>' : ''}${shotHtml(v)}
      ${deepHtml || (why ? whyHtml(why) : '<p class="why">Analyse détaillée non enregistrée pour ce pronostic (donné avant la mise à jour du 6 novembre).</p>')}
      ${!deepHtml && factors.length ? `<h4>Analyse</h4><ul>${factors.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}`;
  }
  // Tri des listes de l'historique (choix gardé pour la session)
  const HSORT = [['auto', 'Par défaut'], ['time', 'Heure'], ['rel', 'Fiabilité'], ['oddUp', 'Cote ↑'], ['oddDown', 'Cote ↓'],
    ['res', 'Résultat'], ['sport', 'Sport'], ['comp', 'Compétition'], ['rank', 'Classement']];
  const RORD = { won: 0, lost: 1, void: 2, null: 3 };
  function hsort(list, dflt) {
    const k = state.hv.sort || 'auto';
    const by = {
      time: (a, b) => a.bet.ts - b.bet.ts,
      rel: (a, b) => b.bet.p - a.bet.p,
      oddUp: (a, b) => b.bet.p - a.bet.p,
      oddDown: (a, b) => a.bet.p - b.bet.p,
      res: (a, b) => RORD[a.result] - RORD[b.result] || a.bet.ts - b.bet.ts,
      sport: (a, b) => (SP[a.bet.sport] || '').localeCompare(SP[b.bet.sport] || '') || a.bet.ts - b.bet.ts,
      comp: (a, b) => String(a.bet.comp || '').localeCompare(String(b.bet.comp || '')) || a.bet.ts - b.bet.ts,
      rank: (a, b) => (a.bet.rank || 999) - (b.bet.rank || 999),
    }[k] || dflt;
    return [...list].sort(by);
  }
  const hsortBar = () => `<div class="hsortbar"><span>Trier :</span>${HSORT.map(([k, l]) => `<button data-hsort="${k}" class="${(state.hv.sort || 'auto') === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  // cote d'un pronostic passé : cote mini + vraie cote Winamax si elle a été relevée le matin
  // + cerveau (É6) : la pastille W est jugée contre la cote MINIMUM du cerveau, avec l'avantage réel estimé et les badges
  function histOdd(v) {
    const b = v.bet, e = App.valeur.ofHistory(v), x = e && e.v;
    const odd = x && x.odd, tip = esc(App.valeur.explain(x) + (e && e.again ? '\n(recalculé : pari enregistré avant le nouveau cerveau)' : ''));
    const bd = x ? x.badges.filter(y => y.c === 'orange' || y.c === 'red').map(y => `<span class="hch b-${y.c}" title="${tip}">${y.c === 'red' ? '🔴' : '🟠'} ${esc(y.t)}</span>`).join('') : '';
    return `<span class="hch" title="Cote mini">cote mini ${t.odd(b.p)}</span>${odd ? `<span class="hch ${x.value ? 'ok' : 'lo'}" title="${tip}">W ${t.num(odd, 2)}${x.value ? ` · +${t.num(x.edge * 100, 1)} %` : ' ▼'}</span>` : ''}${bd}`;
  }
  // bloc « Le cerveau » dans la fiche d'un pari passé
  function brainBox(v) {
    const e = App.valeur.ofHistory(v); if (!e) return '';
    const x = e.v, n = (y, k = 2) => t.num(y, k);
    const verdict = !x.odd ? (x.status === 'absent' ? 'Pas proposé par Winamax.' : `Pas de cote Winamax relevée : il fallait au moins ${n(x.minOdd)}.`)
      : x.value ? `<b style="color:var(--win)">Value bet</b> : Winamax ${n(x.odd)} au-dessus de la cote minimum ${n(x.minOdd)}.`
      : `<b style="color:#e0a030">Pas de valeur</b> : Winamax ${n(x.odd)} sous la cote minimum ${n(x.minOdd)}.`;
    const res = v.result === 'won' ? 'gagné' : v.result === 'lost' ? 'perdu' : v.result === 'void' ? 'remboursé' : 'en attente';
    return `<div class="compobox brainbox"><b>Le cerveau</b>${e.again ? ' <small style="color:var(--muted)">(recalculé après coup)</small>' : ''}
      <div>${verdict} Résultat : ${res}.</div>
      <ul><li>Cote juste ${n(x.fair)} · cote minimum ${n(x.minOdd)} (marge d’erreur ${Math.round(x.margin * 100)} %, fiabilité ${x.rel}/100)</li>
      ${x.odd ? `<li>Avantage ${x.raw >= 0 ? '+' : ''}${n(x.raw * 100, 1)} % affiché → ${x.edge >= 0 ? '+' : ''}${n(x.edge * 100, 1)} % réel estimé (× 0,6) · il fallait ${Math.round(x.need * 100)} % de réussite</li>` : ''}
      ${x.badges.some(y => !/^Prendre/.test(y.t)) ? `<li>Badges : ${x.badges.filter(y => !/^Prendre/.test(y.t)).map(y => esc(y.t)).join(' · ')}</li>` : ''}
      ${x.rule ? `<li>Règle Winamax : ${esc(x.rule)}</li>` : ''}</ul></div>`;
  }
  // Garde dans l'historique la vraie cote Winamax du matin (les cotes du jour sont remplacées le lendemain)
  async function stampWx() {
    if (!App.cotes.meta()) return;
    const now = Date.now();
    for (const [k, v] of await App.db.all('history')) {
      if (v.type !== 'B' || v.wx || !v.bet || v.bet.ts < now - 3 * 3600000) continue;
      const odd = App.cotes.odd(v.bet);
      if (odd) { v.wx = odd; await App.db.put('history', k, v); }
    }
  }
  // Historique en cartes : barre de couleur (gagné / perdu / en attente), pari, match, cotes en pastilles
  const RICON = { won: 'ti-check', lost: 'ti-x', void: 'ti-minus' };
  function histRow(v, showDay) {
    state.hmap[v._k] = v;
    const b = v.bet, st = v.result || 'pending';
    const when = showDay ? `${esc(longDate(b.ts))} · ${d.hm(b.ts)}` : `${b.sport === 'tennis' ? '≈ ' : ''}${d.hm(b.ts)}`;
    return `<div class="hc hrow st-${st}${v.played ? ' is-played' : ''}${state.hopen === v._k ? ' open' : ''}" data-h="${esc(v._k)}"><i class="hs"></i>
      <div class="hb"><div class="ht">${esc(App.fr.label(b.matchName))}</div>
        <div class="hbet">${v.played ? '<span class="mine">Joué</span> ' : ''}${esc(App.fr.label(b.label))}${v.result === null && matchAlert(b) ? ` <span class="altag2">${betAlert(b) ? 'Alerte compo' : 'Compo modifiée'}</span>` : ''}</div>
        <div class="hm">${esc(App.fr.comp(b.comp || ''))} · ${when}${scoreSlot(b)}</div><div class="hchips">${tvChip({ match: { id: b.ref && b.ref.id } })}${histOdd(v)}${!v.extra && b.rank ? `<span class="hch">n° ${b.rank}</span>` : ''}</div></div>
      <div class="hr"><div class="hp num">${t.pct(b.p)}</div><div class="hres">${RICON[v.result] ? `<i class="hic ${RICON[v.result]}"></i>` : ''}${RESTXT(v)}</div></div></div>`
      + (state.hopen === v._k ? `<div class="hdetail hcard-detail">${histDetail(v)}</div>` : '');
  }
  // Liste de cartes ; regroupée par jour (avec bilan du jour) quand l'ordre est chronologique
  function histList(list, withHead) {
    const k = state.hv.sort || 'auto';
    const days = [...new Set(list.map(v => v.day))];
    const head = (day, l) => {
      const dn = l.filter(isDone), r = rateOf(dn);
      return `<div class="hday"><b>${esc(longDate(keyDate(day)))}</b><span>${dn.length ? `${wonN(dn)} / ${dn.length} gagnés · ${t.pct(r)}` : 'en attente'}</span></div>${dn.length ? `<div class="hbar"><i style="width:${Math.round(r * 100)}%"></i></div>` : ''}`;
    };
    if ((days.length > 1 && (k === 'auto' || k === 'time')) || (withHead && days.length === 1)) {
      return `<div class="hlist">${days.map(day => { const l = list.filter(v => v.day === day); return head(day, l) + l.map(v => histRow(v)).join(''); }).join('')}</div>`;
    }
    return `<div class="hlist">${list.map(v => histRow(v, days.length > 1)).join('')}</div>`;
  }
  /* ---------- Historique : bilan par période, calendrier, portefeuille simulé ---------- */
  const keyDate = k => new Date(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6));
  const isDone = v => v.result === 'won' || v.result === 'lost';
  const wonN = l => l.filter(v => v.result === 'won').length;
  const rateOf = l => l.length ? wonN(l) / l.length : 0;
  const expOf = l => l.length ? l.reduce((a, v) => a + v.bet.p, 0) / l.length : 0;
  const groupBy = (l, f) => { const g = {}; l.forEach(v => { const k = f(v); (g[k] = g[k] || []).push(v); }); return g; };
  const euro = v => `${v < 0 ? '−' : ''}${t.num(Math.abs(v), 2)} €`;
  const PERIODS = [['today', 'Aujourd’hui'], ['yday', 'Hier'], ['week', 'Cette semaine'], ['month', 'Ce mois'], ['year', 'Cette année'], ['all', 'Depuis le début'], ['cal', 'Calendrier']];

  function periodRange(per) {
    const today = d.window(0).key, t0 = keyDate(today);
    if (per === 'today') return [today, today, 'aujourd’hui'];
    if (per === 'yday') { const y = d.window(-1).key; return [y, y, 'hier']; }
    if (per === 'day') return [state.hv.day, state.hv.day, `le ${longDate(keyDate(state.hv.day))}`];
    if (per === 'week') { const s = new Date(t0); s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); return [d.ymd(s), today, 'cette semaine']; }
    if (per === 'month') return [d.ymd(new Date(t0.getFullYear(), t0.getMonth(), 1)), today, `en ${t0.toLocaleDateString('fr-FR', { month: 'long' })}`];
    if (per === 'year') return [d.ymd(new Date(t0.getFullYear(), 0, 1)), today, `en ${t0.getFullYear()}`];
    return ['00000000', '99999999', 'depuis le début'];
  }

  // Petit texte simple qui résume la période
  function recapText(label, done, pending, combos, hards, mine) {
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    if (!done.length) return pending.length ? `${cap(label)} : ${pending.length} pronostic${pending.length > 1 ? 's' : ''} en attente de résultat, rien n’est encore vérifié.` : `${cap(label)} : aucun pronostic enregistré.`;
    const r = rateOf(done), e = expOf(done), diff = Math.round((r - e) * 100);
    const out = [`${cap(label)}, ${wonN(done)} paris sur ${done.length} sont passés, soit ${t.pct(r)} de réussite pour ${t.pct(e)} annoncés : ${Math.abs(diff) < 3 ? 'c’est conforme aux prévisions.' : diff > 0 ? `c’est mieux que prévu (+${diff} points).` : `c’est moins bien que prévu (${diff} points).`}`];
    const sp = Object.entries(groupBy(done, v => v.bet.sport)).filter(([, l]) => l.length >= 3).sort((a, b) => rateOf(b[1]) - rateOf(a[1]));
    if (sp.length >= 2) out.push(`Le sport le plus réussi : ${SP[sp[0][0]]} (${wonN(sp[0][1])}/${sp[0][1].length}). Le moins réussi : ${SP[sp[sp.length - 1][0]]} (${wonN(sp[sp.length - 1][1])}/${sp[sp.length - 1][1].length}).`);
    const t10 = done.filter(v => v.bet.rank <= 10);
    if (t10.length) out.push(`Le top 10 : ${wonN(t10)}/${t10.length}.`);
    const lost = done.filter(v => v.result === 'lost');
    if (lost.length && lost.length <= 3) out.push(`Perdu${lost.length > 1 ? 's' : ''} : ${lost.map(v => `${v.bet.label} (${v.bet.matchName})`).join(', ')}.`);
    const cd = combos.filter(isDone), hd = hards.filter(isDone);
    if (cd.length) out.push(`Combinés : ${wonN(cd)}/${cd.length}.`);
    if (hd.length) out.push(`Grosses cotes : ${wonN(hd)}/${hd.length}.`);
    const md = mine.filter(isDone);
    if (md.length) out.push(`Vos paris joués : ${wonN(md)}/${md.length}.`);
    if (pending.length) out.push(`${pending.length} encore en attente.`);
    return out.join(' ');
  }

  // Colonnes : réussite jour par jour
  function daysSvg(days) {
    if (days.length < 2) return '';
    const W = 640, H = 170, top = 14, bot = 30, cw = Math.min(46, (W - 30) / days.length);
    const yOf = v => top + (1 - v) * (H - top - bot);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Réussite par jour">
      ${[0.5, 0.75, 1].map(v => `<line x1="28" x2="${W}" y1="${yOf(v)}" y2="${yOf(v)}" class="cgrid"/><text x="0" y="${yOf(v) + 4}" class="cv">${Math.round(v * 100)}</text>`).join('')}
      ${days.map(([k, r, n], i) => { const x = 34 + i * cw; const y = yOf(Math.max(0.5, r)); return `
        <rect x="${x}" y="${y}" width="${cw - 6}" height="${H - bot - y}" class="${r >= 0.8 ? 'cok' : 'cko'}"><title>${longDate(keyDate(k))} : ${t.pct(r)} (${n} paris)</title></rect>
        <text x="${x + (cw - 6) / 2}" y="${H - 12}" text-anchor="middle" class="cv">${+k.slice(6)}/${+k.slice(4, 6)}</text>`; }).join('')}
    </svg>`;
  }
  // Barre empilée gagné / perdu / annulé / en attente
  function stackHtml(l) {
    const n = l.length; if (!n) return '';
    const c = { won: 0, lost: 0, void: 0, pend: 0 };
    l.forEach(v => { c[v.result === 'won' || v.result === 'lost' || v.result === 'void' ? v.result : 'pend']++; });
    const seg = (k, lab) => c[k] ? `<div class="s-${k}" style="flex:${c[k]}" title="${lab} : ${c[k]}">${c[k] / n >= 0.08 ? c[k] : ''}</div>` : '';
    return `<div class="stack">${seg('won', 'Gagnés')}${seg('lost', 'Perdus')}${seg('void', 'Annulés')}${seg('pend', 'En attente')}</div>
      <div class="stackleg"><span class="s-won"></span>Gagnés ${c.won} <span class="s-lost"></span>Perdus ${c.lost} ${c.void ? `<span class="s-void"></span>Annulés ${c.void} ` : ''}${c.pend ? `<span class="s-pend"></span>En attente ${c.pend}` : ''}</div>`;
  }

  // « Fromages » : une part par catégorie (taille = nombre de paris), cliquable pour ouvrir le détail
  const PIE_C = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#9085e9'], PIE_OTHER = '#5f646a';
  function pieGroups(list, f, order) {
    let g = Object.entries(groupBy(list, f)).sort(order || ((a, b) => b[1].length - a[1].length));
    if (g.length > PIE_C.length) g = [...g.slice(0, PIE_C.length - 1), ['Autres', g.slice(PIE_C.length - 1).flatMap(x => x[1])]];
    return g.map(([k, l], i) => ({ k, l, c: k === 'Autres' ? PIE_OTHER : PIE_C[i] }));
  }
  const PIES = {}; // dernières roues affichées : id -> { title, groups } (agrandissement)
  function donut(id, groups, n) {
    const R = 70, r = 42, C = 80;
    const pt = (a, rad) => `${(C + rad * Math.sin(a)).toFixed(2)} ${(C - rad * Math.cos(a)).toFixed(2)}`;
    let a0 = 0;
    const parts = groups.map(x => {
      const sel = state.hv.pie === `${id}|${x.k}`, a1 = a0 + 2 * Math.PI * x.l.length / n;
      const big = a1 - a0 > Math.PI ? 1 : 0, dn = x.l.filter(isDone);
      const tip = `${x.k} : ${x.l.length} paris${dn.length ? `, ${wonN(dn)}/${dn.length} gagnés` : ''}`;
      const path = groups.length === 1
        ? `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${x.c}" stroke-width="${R - r}" data-pie="${esc(id)}|${esc(x.k)}"><title>${esc(tip)}</title></circle>`
        : `<path d="M${pt(a0, R)} A${R} ${R} 0 ${big} 1 ${pt(a1, R)} L${pt(a1, r)} A${r} ${r} 0 ${big} 0 ${pt(a0, r)}Z" fill="${x.c}" class="${sel ? 'psel' : ''}" data-pie="${esc(id)}|${esc(x.k)}"><title>${esc(tip)}</title></path>`;
      a0 = a1; return path;
    }).join('');
    return `${parts}<text x="${C}" y="${C + 2}" text-anchor="middle" class="pn">${n}</text><text x="${C}" y="${C + 18}" text-anchor="middle" class="pl">paris</text>`;
  }
  function pieHtml(id, title, groups) {
    const n = groups.reduce((a, x) => a + x.l.length, 0); if (!n) return '';
    PIES[id] = { title, groups };
    const leg = groups.map(x => {
      const dn = x.l.filter(isDone), rt = rateOf(dn), ok = rt >= expOf(dn) - 0.03, sel = state.hv.pie === `${id}|${x.k}`;
      return `<button class="pleg${sel ? ' on' : ''}" data-pie="${esc(id)}|${esc(x.k)}"><i style="background:${x.c}"></i><span>${esc(x.k)}</span><b>${x.l.length}</b><em class="${dn.length ? (ok ? 'res-won' : 'res-lost') : ''}">${dn.length ? `${t.pct(rt)}` : 'attente'}</em></button>`;
    }).join('');
    return `<div class="pie"><h4>${esc(title)}<button class="pzbtn" data-pzoom="${esc(id)}" title="Agrandir en diagramme">⤢ Agrandir</button></h4><div class="pbody"><svg viewBox="0 0 160 160" role="img" aria-label="${esc(title)} : cliquer pour agrandir" data-pzoom="${esc(id)}">${donut(id, groups, n)}</svg><div class="plegs">${leg}</div></div></div>`;
  }
  /* Roue agrandie : grande roue + diagramme en barres (une barre par sport / type / fiabilité / cote), gagnés en vert,
     perdus en rouge, en attente en gris ; réussite réelle contre annoncée. Clic sur une barre : la liste de ses paris. */
  function pieZoom(id) {
    const P = PIES[id]; if (!P) return;
    document.getElementById('pzoom')?.remove();
    const n = P.groups.reduce((a, x) => a + x.l.length, 0), max = Math.max(...P.groups.map(x => x.l.length));
    const bars = P.groups.map(x => {
      const dn = x.l.filter(isDone), w = wonN(dn), l = dn.length - w, at = x.l.length - dn.length, rt = rateOf(dn), ex = expOf(dn), ok = rt >= ex - 0.03;
      const pc = k => (k / max * 100).toFixed(2) + '%';
      return `<button class="pzrow" data-pzpick="${esc(id)}|${esc(x.k)}" title="Voir ces paris">
        <span class="pzk"><i style="background:${x.c}"></i>${esc(x.k)}</span>
        <span class="pztrack"><b class="pzw" style="width:${pc(w)}"></b><b class="pzl" style="width:${pc(l)}"></b><b class="pza" style="width:${pc(at)}"></b></span>
        <span class="pzn num">${x.l.length} · ${Math.round(x.l.length / n * 100)} %</span>
        <span class="pzr num ${dn.length ? (ok ? 'res-won' : 'res-lost') : ''}">${dn.length ? `${w}/${dn.length} · ${t.pct(rt)}<small> (annoncé ${t.pct(ex)})</small>` : 'en attente'}</span></button>`;
    }).join('');
    const o = document.createElement('div');
    o.id = 'pzoom';
    o.innerHTML = `<div class="pzbox" role="dialog" aria-label="${esc(P.title)}"><div class="pzhead"><h3>${esc(P.title)} <span style="color:var(--muted);font-size:14px">${n} paris</span></h3><button class="btn2" data-pzx>Fermer</button></div>
      <div class="pzbody"><svg viewBox="0 0 160 160" class="pzsvg">${donut(id, P.groups, n)}</svg>
      <div class="pzbars"><div class="pzleg"><span><b class="pzw"></b>gagnés</span><span><b class="pzl"></b>perdus</span><span><b class="pza"></b>en attente</span><span class="muted">longueur = nombre de paris · clic sur une ligne = ses paris</span></div>${bars}</div></div></div>`;
    o.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target === o || e.target.closest('[data-pzx]')) { o.remove(); return; }
      const b = e.target.closest('[data-pzpick], [data-pie]'); if (!b) return;
      o.remove();
      state.hv.pie = b.dataset.pzpick || b.dataset.pie; render();
      setTimeout(() => { const el = document.querySelector('.pdet'); if (el) el.scrollIntoView({ block: 'start' }); }, 50);
    });
    document.body.appendChild(o);
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('pzoom')?.remove(); });
  function pieDetail(id, groups, title) {
    const sel = state.hv.pie && state.hv.pie.startsWith(id + '|') ? state.hv.pie.slice(id.length + 1) : null;
    const x = sel && groups.find(g => g.k === sel); if (!x) return '';
    const dn = x.l.filter(isDone), ord = { lost: 0, null: 1, void: 2, won: 3 };
    const list = hsort(x.l, (a, b) => ord[a.result] - ord[b.result] || a.bet.ts - b.bet.ts);
    return `<div class="sect pdet"><h3><i style="background:${x.c}"></i>${esc(title)} : ${esc(x.k)} <span style="color:var(--muted);font-size:14px">${dn.length ? `${wonN(dn)}/${dn.length} gagnés · réussite ${t.pct(rateOf(dn))} pour ${t.pct(expOf(dn))} annoncés` : 'en attente'}</span><button class="btn2" data-pie="${esc(state.hv.pie)}" style="float:right">Fermer</button></h3>
      ${hsortBar()}${histList(list.slice(0, 80))}${list.length > 80 ? `<p class="warn">Les 80 premiers sur ${list.length}.</p>` : ''}</div>`;
  }

  function calendarHtml(bets) {
    const today = d.window(0).key;
    const ym = state.hv.cal || today.slice(0, 6);
    const y = +ym.slice(0, 4), m = +ym.slice(4) - 1;
    const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate();
    const byDay = groupBy(bets, v => v.day);
    let cells = '';
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells += '<div class="cday empty"></div>';
    for (let n = 1; n <= days; n++) {
      const k = d.ymd(new Date(y, m, n)), l = byDay[k] || [], dn = l.filter(isDone);
      const cls = !l.length ? 'none' : !dn.length ? 'pend' : rateOf(dn) >= expOf(dn) - 0.03 ? 'good' : 'bad';
      cells += `<div class="cday ${cls} ${k === today ? 'today' : ''}" ${l.length ? `data-hday="${k}"` : ''}><b>${n}</b>${dn.length ? `<span>${wonN(dn)}/${dn.length}</span><i>${t.pct(rateOf(dn))}</i>` : l.length ? '<span>en attente</span>' : ''}</div>`;
    }
    const prev = d.ymd(new Date(y, m - 1, 1)).slice(0, 6), next = d.ymd(new Date(y, m + 1, 1)).slice(0, 6);
    return `<div class="cal"><div class="calhead"><button class="btn2" data-cal="${prev}">‹</button><b>${first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</b><button class="btn2" data-cal="${next}">›</button></div>
      <div class="calgrid">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map(x => `<div class="cdow">${x}</div>`).join('')}${cells}</div>
      <p class="warn">Cliquez sur un jour pour voir son bilan et tous ses pronostics. Vert : au moins aussi bien que prévu ; rouge : moins bien.</p></div>`;
  }

  /* ---------- Portefeuille simulé ---------- */
  function curveSvg(curve, start) {
    if (curve.length < 2) return '';
    const W = 640, H = 180, pad = 34;
    const vals = curve.map(c => c[1]), lo = Math.min(start, ...vals), hi = Math.max(start, ...vals), span = (hi - lo) || 1;
    const x = i => pad + i * (W - pad - 6) / (curve.length - 1), y = v => 10 + (1 - (v - lo) / span) * (H - 34);
    const pts = curve.map((c, i) => `${x(i).toFixed(1)},${y(c[1]).toFixed(1)}`).join(' ');
    // données du survol (valeur au passage de la souris) : un point = « horodatage,solde » ; géométrie pour retrouver le point le plus proche
    const dp = curve.map(c => `${Math.round(c[0])},${c[1].toFixed(2)}`).join(';'), geo = [W, H, pad, lo, hi, start].map(v => +(+v).toFixed(2)).join(',');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution du solde" data-p="${dp}" data-g="${geo}" style="touch-action:pan-y">
      <line x1="${pad}" x2="${W}" y1="${y(start)}" y2="${y(start)}" class="cgrid"/>
      <text x="0" y="${y(hi) + 4}" class="cv">${Math.round(hi)}</text><text x="0" y="${y(lo) + 4}" class="cv">${Math.round(lo)}</text>
      <polyline points="${pts}" class="cline ${vals[vals.length - 1] >= start ? 'up' : 'down'}"/>
      <text x="${pad}" y="${H - 6}" class="cv">${esc(longDate(curve[0][0]))}</text><text x="${W - 6}" y="${H - 6}" text-anchor="end" class="cv">${esc(longDate(curve[curve.length - 1][0]))}</text>
      <g class="cvh" pointer-events="none" style="display:none"><line y1="8" y2="${H - 22}" class="cvl"/><circle r="7" class="cvd"/>
        <g class="cvt"><rect rx="7" height="50"/><text class="cv1" x="10" y="21"/><text class="cv2" x="10" y="41"/></g></g>
      <rect class="cvhit" x="${pad - 10}" y="0" width="${W - pad + 10}" height="${H}" fill="transparent"/>
    </svg>`;
  }
  /* Courbe du solde : au passage de la souris (ou du doigt), le point le plus proche grossit et affiche sa date, son solde et sa variation */
  const chartHide = () => document.querySelectorAll('svg.chart .cvh').forEach(g => { g.style.display = 'none'; });
  document.addEventListener('pointermove', e => {
    const svg = e.target.closest && e.target.closest('svg.chart[data-p]');
    if (!svg) { chartHide(); return; }
    const pts = svg.dataset.p.split(';').map(s => s.split(',').map(Number)), [W, H, pad, lo, hi, start] = svg.dataset.g.split(',').map(Number);
    if (!pts.length) return;
    const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) * W / r.width, span = (hi - lo) || 1;
    const xs = pts.map((_, i) => pts.length < 2 ? pad : pad + i * (W - pad - 6) / (pts.length - 1));
    let k = 0; xs.forEach((px, i) => { if (Math.abs(px - vx) < Math.abs(xs[k] - vx)) k = i; });
    const [ts, val] = pts[k], px = xs[k], py = 10 + (1 - (val - lo) / span) * (H - 34);
    const g = svg.querySelector('.cvh'), L = g.querySelector('.cvl'), D = g.querySelector('.cvd'), T = g.querySelector('.cvt');
    const dv = val - start, dd = k ? val - pts[k - 1][1] : 0, sg = v => `${v >= 0 ? '+' : '−'}${t.num(Math.abs(v), 2)} €`;
    L.setAttribute('x1', px); L.setAttribute('x2', px); D.setAttribute('cx', px); D.setAttribute('cy', py);
    T.querySelector('.cv1').textContent = `${longDate(ts)}`;
    T.querySelector('.cv2').textContent = `${t.num(val, 2)} €  (${sg(dv)} depuis le départ${k ? `, ${sg(dd)} ce jour` : ''})`;
    const w = Math.max(190, 14 + Math.max(T.querySelector('.cv1').getComputedTextLength ? T.querySelector('.cv1').getComputedTextLength() : 0, T.querySelector('.cv2').getComputedTextLength ? T.querySelector('.cv2').getComputedTextLength() : 0));
    const R = T.querySelector('rect'); R.setAttribute('width', w);
    const tx = px + 14 + w > W ? px - 14 - w : px + 14, ty = Math.min(Math.max(py - 25, 4), H - 56);
    T.setAttribute('transform', `translate(${tx},${ty})`);
    g.style.display = '';
  });
  document.addEventListener('pointerleave', chartHide);
  // mise modifiable dans Mon compte : enregistrée sur le pari (synchronisée avec le compte en ligne comme le reste de l'historique)
  document.addEventListener('change', async e => {
    const el = e.target.closest && e.target.closest('[data-mise]'); if (!el) return;
    const k = el.dataset.mise, v = await App.db.get('history', k); if (!v) return;
    const m = Math.round(parseFloat(String(el.value).replace(',', '.')) * 100) / 100;
    if (m > 0) v.mise = m; else delete v.mise;
    await App.db.put('history', k, v); render();
  });
  /* ---------- Portefeuille de l'app : elle choisit et mise toute seule ---------- */
  const APP_START = 100, APP_FRAC = 0.03; // 100 € au départ, 3 % du solde du matin par pari
  // cote d'un pari sans cote de l'app : vraie cote Winamax du matin, sinon estimation prudente (cote juste × facteur « sûr »)
  const estOdd = v => v.bet.wx || Math.max(1.01, Math.round((App.cotes.factor('safe', v.bet.settle && v.bet.settle.k) || App.engine.SAFE_F) / v.bet.p * 100) / 100);
  const appOdd = v => { const k = v.bet.settle && v.bet.settle.k;
    return v.app.wx ? v.app.wx : v.app.kind === 'fiable' ? Math.max(1.01, Math.round((App.cotes.factor('safe', k) || App.engine.SAFE_F) / v.bet.p * 100) / 100)
      : v.app.pm ? Math.round((App.cotes.factor('value', k) || App.engine.VALUE_F) / v.app.pm * 100) / 100 : v.app.odd; };
  const appWallet = allBets => runWallet(allBets.filter(v => v.app), appOdd);
  /* Martingale : objectif +1 % du solde du matin chaque jour. Premier pari = le plus tôt de la journée parmi la
     Sélection (confiance haute, cote ≥ 1,40) ; s'il perd, pari suivant commençant après la fin du match perdu (2 h 30),
     mise = (objectif + pertes du jour) / (cote − 1), jamais plus que le solde ; au plus 4 paris par jour. */
  const MART = { GOAL: 0.01, FIRST_MIN: 1.05, MAXN: 4, MINODD: 1.40, MAXODD: 99, GAP: 2.5 * 3600000 }; // cotes et nombre de paris : Réglages (martCfg)
  const martOdds = () => MART.MAXODD < 50 ? `cote entre ${t.num(MART.MINODD, 2)} et ${t.num(MART.MAXODD, 2)}` : `cote ≥ ${t.num(MART.MINODD, 2)}`;
  const martCfg = c => { if (c) { MART.MINODD = c.min; MART.MAXODD = c.max; MART.MAXN = c.n; } };
  // « Ma martingale » (mes paris, mise calculée) : réglages à part (Réglages > Ma martingale)
  const MM = { GOAL: 0.01, MAXN: 4, CARRY: true, MAXSTAKE: 1 };
  let mmSave = Promise.resolve();
  const mmCfg = c => { if (c) { MM.GOAL = (c.goal || 1) / 100; MM.MAXN = c.n || 4; MM.CARRY = c.carry !== 0; MM.MAXSTAKE = (c.max || 100) / 100; } };
  function martWallet(allBets) {
    const ok = v => v.type === 'B' && v.bet && (v.mart || !v.extra) && !v.manual && !v.src && (v.bet.conf || 0) >= 0.7 && estOdd(v) >= MART.FIRST_MIN - 1e-9 && estOdd(v) <= MART.MAXODD + 1e-9;
    const days = Object.entries(groupBy(allBets.filter(ok), v => v.day)).sort((a, b) => a[0].localeCompare(b[0]));
    const now = Date.now(), today = d.window(0).key, r2 = x => Math.round(x * 100) / 100;
    let bank = APP_START, staked = 0, inPlay = 0, note = '';
    const curve = [], rows = [];
    days.forEach(([day, l], i) => {
      if (!i) curve.push([keyDate(day).getTime() - 1, bank]);
      const start = bank, goal = r2(start * MART.GOAL);
      let g = 0, losses = 0, n = 0, after = -Infinity, end = '';
      for (const v of l.sort((a, b) => a.bet.ts - b.bet.ts || b.bet.p - a.bet.p)) {
        if (v.bet.ts < after) continue;
        if (n === 0 && !losses ? false : estOdd(v) < MART.MINODD - 1e-9) continue; // sous la cote mini : seulement pour le premier pari
        if (n >= MART.MAXN) { end = 'max'; break; }
        const odd = estOdd(v), avail = start + g;
        if (avail < 1) { end = 'vide'; break; }
        const stake = r2(Math.min((goal + losses) / (odd - 1), avail));
        n++;
        const gain = v.result === 'won' ? r2(stake * (odd - 1)) : v.result === 'lost' ? -stake : 0;
        rows.push({ v, stake, odd, gain, day, step: n });
        if (v.result === 'won' || v.result === 'lost') staked += stake;
        g += gain;
        if (v.result === 'won') { end = 'ok'; break; }
        if (v.result === 'lost') { losses += stake; after = v.bet.ts + MART.GAP; continue; }
        if (v.result === 'void') { n--; after = v.bet.ts + MART.GAP; continue; }
        if (v.bet.ts <= now) inPlay += stake;
        end = v.bet.ts > now ? 'next' : 'cours'; break;
      }
      if (day === today) {
        const last = rows[rows.length - 1], lb = last && last.day === day ? last : null;
        note = end === 'ok' ? `<b>Aujourd’hui : objectif atteint</b> (${sgn(g)}, objectif ${euro(goal)}). La martingale reprend demain.`
          : end === 'next' && lb ? `<b>Prochain pari de la martingale</b> (pari ${lb.step}/${MART.MAXN}) : ${esc(App.fr.label(lb.v.bet.label))} · ${esc(App.fr.label(lb.v.bet.matchName))} à ${hmJ(lb.v.bet.ts)}, mise <b>${euro(lb.stake)}</b> à la cote ${t.num(lb.odd, 2)}${lb.v.bet.wx ? '' : ' (≈)'} pour gagner ${euro(goal)}${losses ? ` et effacer ${euro(losses)} de pertes` : ''}.`
          : end === 'cours' && lb ? `<b>Pari ${lb.step}/${MART.MAXN} en cours</b> : ${esc(App.fr.label(lb.v.bet.label))}, mise ${euro(lb.stake)}.`
          : end === 'max' || end === 'vide' ? `<b>Journée perdue</b> : ${MART.MAXN} paris perdus (${sgn(g)}). La martingale repart de zéro demain.`
          : n ? `<b>Plus de pari éligible aujourd’hui</b> après les pertes (${sgn(g)}). La martingale repart de zéro demain.`
          : `Aucun pari éligible aujourd’hui pour l’instant (confiance haute, ${martOdds()}).`;
      }
      bank = r2(bank + g);
      curve.push([keyDate(day).getTime() + 18 * 3600000, bank]);
    });
    if (!note && !days.some(x => x[0] === today)) note = `Aucun pari éligible aujourd’hui pour l’instant (confiance haute, ${martOdds()}) : il apparaîtra à la prochaine analyse.`;
    return { bank, staked, inPlay, curve, rows, days: days.map(x => x[0]), learn: null, note };
  }
  const mineWallet = allBets => runWallet(allBets.filter(v => v.played && v.type === 'B' && !v.mm), estOdd, true);
  /* MA martingale : seulement les paris que l'utilisateur y ajoute, même calcul de mise que celle de l'app (objectif +1 % du
     matin, mise = (objectif + pertes) / (cote − 1)). Aucun filtre de cote ni d'horaire : c'est son choix. */
  function myMartWallet(allBets) {
    const days = Object.entries(groupBy(allBets.filter(v => v.mm && v.type === 'B' && v.bet), v => v.day)).sort((a, b) => a[0].localeCompare(b[0]));
    const r2 = x => Math.round(x * 100) / 100, today = d.window(0).key;
    let bank = APP_START, staked = 0, inPlay = 0, note = '', carry = 0;
    const curve = [], rows = [];
    // pertes des jours précédents pas encore rattrapées : ajoutées à la mise (demandé le 06/12 ; les paris ajoutés avant
    // gardent leur mise d'origine, déjà jouée sur Winamax)
    const CARRY_T0 = Date.parse('2026-12-06T18:40:00+01:00');
    days.forEach(([day, l], i) => {
      if (!i) curve.push([keyDate(day).getTime() - 1, bank]);
      const start = bank, goal = r2(start * MM.GOAL), prev = MM.CARRY ? carry : 0;
      let g = 0, losses = 0, n = 0, end = '', pending = 0, nouv = false;
      l.sort((a, b) => a.bet.ts - b.bet.ts || (a.savedAt || 0) - (b.savedAt || 0)).forEach(v => {
        const odd = estOdd(v), avail = Math.max(0, start + g);
        const out = end === 'ok' || n >= MM.MAXN; // objectif déjà atteint ou série épuisée : mise 0, sauf mise indiquée
        const old = (v.savedAt || 0) < CARRY_T0;
        if (!old) nouv = true;
        const due = old ? losses : Math.max(0, prev - g); // pertes d'avant + pertes du jour (moins les gains du jour)
        const calc = out || odd <= 1 ? 0 : r2(Math.min((goal + due) / (odd - 1), avail, MM.MAXSTAKE < 1 ? start * MM.MAXSTAKE : avail));
        const stake = v.mise > 0 ? v.mise : calc;
        if (!out && v.result !== 'void') n++;
        const gain = v.result === 'won' ? r2(stake * (odd - 1)) : v.result === 'lost' ? -stake : 0;
        rows.push({ v, stake, odd, gain, day, step: out ? 0 : n });
        if (v.result === 'won' || v.result === 'lost') staked += stake;
        g += gain;
        if (v.result === 'won' && g >= goal + (nouv ? prev : 0) - 0.01) end = 'ok';
        else if (v.result === 'lost') losses = r2(losses + stake);
        else if (v.result === null) { inPlay += stake; pending++; }
      });
      if (day === today) note = end === 'ok' ? `<b>Objectif du jour atteint</b> (${sgn(g)}, objectif ${euro(goal)}).`
        : n >= MM.MAXN && !pending ? `<b>Série terminée</b> : ${MM.MAXN} paris joués (${sgn(g)}). Les pertes seront à rattraper demain.`
        : pending ? `<b>Pari en cours</b> : attends son résultat avant d’ajouter le suivant, la mise en dépend.`
        : `<b>Pari ${n + 1}/${MM.MAXN}</b> : ajoute-le avec sa cote, l’app calcule la mise (à gagner : ${euro(goal)}${prev - g > 0.004 ? `, pertes à effacer : ${euro(r2(prev - g))}` : ''}).`;
      bank = r2(bank + g);
      carry = MM.CARRY ? r2(Math.max(0, prev - g)) : 0; // ce qui reste à rattraper passe au lendemain
      curve.push([keyDate(day).getTime() + 18 * 3600000, bank]);
    });
    if (!note) note = `<b>Pari 1/${MM.MAXN}</b> : ajoute-le avec sa cote, l’app calcule la mise (objectif ${euro(r2(bank * MM.GOAL))}${carry ? `, pertes des jours précédents à effacer : ${euro(carry)}` : ''}).`;
    return { bank, staked, inPlay, curve, rows, days: days.map(x => x[0]), learn: null, note };
  }
  /* Mise apprise (Kelly prudent) : la mise suit l'avantage du pari (chance × cote) au lieu d'être toujours 3 %.
     Kelly = (p × cote − 1) / (cote − 1). L'app en joue une fraction K qui APPREND de ses propres résultats passés
     (jamais des paris pas encore joués) : si ses chances se réalisent moins souvent que prévu, ses mises baissent ; si elles
     se vérifient sur beaucoup de paris, elles montent un peu. K part de 0,25 (quart de Kelly), entre 0,10 et 0,50 ;
     mise entre 1 % et 6 % du solde du matin. */
  const STK = { K0: 0.25, KMIN: 0.10, KMAX: 0.50, MIN: 0.01, MAX: 0.06, PRIOR: 80 };
  function stakeLearner() {
    let n = 0, sp = 0, w = 0;
    const ratio = () => (w + STK.PRIOR) / (sp + STK.PRIOR); // réalisé / prévu, tiré vers 1 tant qu'il y a peu de paris
    return {
      frac(p, odd) {
        const r = ratio(), q = Math.min(0.97, p * r);
        const kel = odd > 1 ? (q * odd - 1) / (odd - 1) : 0;
        const K = Math.max(STK.KMIN, Math.min(STK.KMAX, STK.K0 * (1 + 4 * (r - 1)) * (n >= 300 ? 1.4 : n >= 100 ? 1.15 : 1)));
        return { f: Math.max(STK.MIN, Math.min(STK.MAX, K * kel)), K, r, q, kel };
      },
      learn(rows) { rows.forEach(x => { if (x.v.result !== 'won' && x.v.result !== 'lost' || !(x.v.bet.p > 0)) return; n++; sp += x.v.bet.p; w += x.v.result === 'won' ? 1 : 0; }); },
      state() { return { n, r: ratio() }; }
    };
  }
  function runWallet(list, oddOf, own = false) {
    const days = Object.entries(groupBy(list, v => v.day)).sort((a, b) => a[0].localeCompare(b[0]));
    let bank = APP_START, staked = 0, inPlay = 0;
    const L = stakeLearner();
    const curve = [], rows = [];
    days.forEach(([day, l], i) => {
      if (!i) curve.push([keyDate(day).getTime() - 1, bank]);
      const start = bank;
      let g = 0;
      l.sort((a, b) => a.bet.ts - b.bet.ts).forEach(v => {
        // mon compte : la mise que j'ai vraiment jouée quand je l'ai indiquée, sinon 3 % du solde du matin
        const odd = oddOf(v), sk = L.frac(v.bet.p || 0, odd);
        const stake = own && v.mise > 0 ? v.mise : Math.max(1, Math.round(start * sk.f * 100) / 100);
        const gain = v.result === 'won' ? stake * (odd - 1) : v.result === 'lost' ? -stake : 0;
        if (v.result === 'won' || v.result === 'lost') staked += stake;
        if (v.result === null) inPlay += stake;
        g += gain;
        rows.push({ v, stake, odd, gain, day, sk });
      });
      L.learn(rows.filter(x => x.day === day)); // le jour terminé sert aux mises des jours suivants
      bank += g;
      curve.push([keyDate(day).getTime() + 18 * 3600000, bank]);
    });
    return { bank, staked, inPlay, curve, rows, days: days.map(d0 => d0[0]), learn: L.state() };
  }
  // ligne d'un pari de portefeuille (colonnes fixes, identiques pour tous les jours et tous les comptes)
  function appBetRow(x, acct = 'app') {
    const own = acct === 'mine' || acct === 'mymart';
    const v = x.v, b = v.bet, now = Date.now(), k = v._k + acct;
    const res = v.result === 'won' ? `<b class="res-won">+${euro(x.gain)}</b>` : v.result === 'lost' ? `<b class="res-lost">${euro(x.gain)}</b>`
      : v.result === 'void' ? '<span class="res-void">remboursé</span>'
      : state.live[b.id]?.st === 'post' ? esc(RESTXT(v)) : isMet(b.id) ? MET
      : (v.manual || (v.legs && !v.complet)) && b.ts <= now ? `<span class="wal-mres"><button data-mres="${esc(v._k)}|won" title="Gagné">✓</button><button data-mres="${esc(v._k)}|lost" title="Perdu">✗</button><button data-mres="${esc(v._k)}|void" title="Remboursé">↺</button></span>`
      : b.ts <= now - 6 * 3600000 ? '<span class="res-void" title="Le résultat n’a pas encore pu être vérifié">à vérifier</span>' : b.ts <= now ? (isMet(b.id) ? MET : '<span style="color:var(--accent)">en cours</span>') : '<span class="res-void">à venir</span>';
    const kind = acct === 'app' ? `<span class="akind ${v.app.kind}">${v.app.kind === 'valeur' ? 'Bonne cote' : 'Sûr'}</span>`
      : acct === 'mymart' ? `<span class="akind fiable">${x.step ? `Pari ${x.step}/${MM.MAXN}` : 'Hors série'}</span>`
      : acct === 'mine' ? `<span class="akind">${esc(v.src === 'canal' ? v.canal || 'Canal' : v.src === 'perso' ? 'Mon prono' : 'Analyste')}</span>${v.shot ? ` <img class="shotmini" src="${esc(v.shot)}" alt="Capture" title="Capture d’écran enregistrée : cliquez sur le pari pour l’agrandir">` : ''}${v.late ? ` <span class="shotmark" title="Ajouté après coup">⏱</span>` : ''}`
      : acct === 'mart' ? `<span class="akind fiable" title="Fiabilité ${t.pct(b.p)}">Pari ${x.step}/${MART.MAXN}</span>`
      : `<span class="akind fiable">${t.pct(b.p)}</span>`;
    // jouable aussi en direct (Winamax le permet) : les paris 2, 3… de la martingale commencent juste après la fin du précédent
    const canPlay = !own && v.result == null && b.ts > now - 6 * 3600000, on = state.played.has(b.id) || !!v.played;
    const act = canPlay ? `<button class="wal-play ${on ? 'on' : ''}" data-play="${esc(b.id)}" data-pday="${esc(v.day)}">${on ? '✓ Joué' : 'Je le joue'}</button>`
      : own && v.src ? `${v.result == null && v.src === 'perso' && b.sport === 'soccer' && b.settle?.k === '1x2' ? `<button class="wal-play" data-cscore="${esc(v._k)}">Corriger le score exact</button> ` : ''}<button class="wal-play del" data-mdel="${esc(v._k)}" title="Retirer de mon compte">Retirer</button>` : '';
    const when = (d.ymd(new Date(b.ts)) !== d.ymd(new Date(keyDate(v.day))) ? new Date(b.ts).toLocaleDateString('fr-FR', { weekday: 'short' }) + ' ' : '') + hmJ(b.ts);
    return `<tr class="hrow" data-h="${esc(k)}"><td class="num" style="color:var(--muted)">${v.manual ? '–' : when}${scoreSlot(b)}</td>
      <td><div class="lbl">${esc(App.fr.label(b.label))}</div><div class="sub">${esc(App.fr.label(b.matchName))}${SP[b.sport] && !v.manual ? ` · ${esc(SP[b.sport])}` : ''}${b.comp && !v.src ? ` · ${esc(App.fr.comp(b.comp))}` : ''}</div></td>
      <td class="hk">${kind}</td>
      <td class="n" title="${b.wx ? 'Vraie cote Winamax' : 'Cote Winamax estimée (pas de relevé pour ce pari)'}">${b.wx || acct === 'app' ? '' : '≈ '}${t.num(x.odd, 2)}</td>
      <td class="n hk">${own ? `<input class="mise-in num" type="number" inputmode="decimal" min="0" step="0.5" value="${x.stake.toFixed(2)}" data-mise="${esc(v._k)}" title="Ma mise réelle (modifiable)${v.mise > 0 ? '' : ' : par défaut la mise apprise de l’app'}"> €` : `<span title="${x.sk ? `Mise apprise : ${t.num(x.sk.f * 100, 1)} % du solde · avantage ${t.num((x.sk.q * x.odd - 1) * 100, 1)} % · fraction de Kelly ${t.num(x.sk.K, 2)}` : ''}">${euro(x.stake)}</span>`}</td><td class="n">${res}</td><td class="n">${act}</td></tr>`
      + (state.hopen === k && (!v.manual || v.shot || (own && v.src)) ? `<tr class="hdetail"><td colspan="7">${own && v.src ? `<p style="margin:0 0 8px"><button class="wal-play del" data-mdel="${esc(v._k)}" title="Retirer de mon compte">🗑 Retirer ce pari</button></p>` : ''}${histDetail(v)}${acct === 'app' && v.app.kind === 'valeur' && v.app.pm ? `<p class="why"><b>Pourquoi l’app le joue</b>Les bookmakers lui donnent ${t.pct(v.app.pm)} de chances, le calcul de l’app ${t.pct(b.p)} : la cote proposée paie plus que le risque réel.</p>` : ''}</td></tr>` : '');
  }
  // « Et si l'app jouait tous ses pronostics ? » : 1 € sur chaque pari de la sélection, à la VRAIE cote Winamax (relevé du matin)
  function allInHtml(allBets) {
    const l = allBets.filter(v => !v.extra && v.bet && v.bet.wx && (v.result === 'won' || v.result === 'lost'));
    const sans = allBets.filter(v => !v.extra && v.bet && !v.bet.wx && (v.result === 'won' || v.result === 'lost')).length;
    const head = '<div class="sect"><h3>Et si l’app jouait tous ses pronostics ?</h3>';
    if (!l.length) return head + `<div class="empty">Pas encore de pari terminé avec sa vraie cote Winamax. L’app enregistre désormais la cote réelle de chaque pronostic (relevé de 5 h 30) : le bilan apparaîtra ici dès les premiers résultats.</div></div>`;
    const w = l.filter(v => v.result === 'won');
    const gain = w.reduce((s, v) => s + v.bet.wx - 1, 0) - (l.length - w.length);
    const cote = l.reduce((s, v) => s + v.bet.wx, 0) / l.length, seuil = 1 / cote;
    const days = groupBy(l, v => v.day), nd = Object.keys(days).length;
    const pos = Object.values(days).filter(x => x.reduce((s, v) => s + (v.result === 'won' ? v.bet.wx - 1 : -1), 0) > 0).length;
    return head + `<div class="kpis">
        <div class="kpi"><div class="l">Bilan (1 € par pari)</div><div class="v num ${gain >= 0 ? 'res-won' : 'res-lost'}">${gain >= 0 ? '+' : ''}${euro(gain)}</div><div class="l">${l.length} paris · rendement ${gain >= 0 ? '+' : ''}${t.num(gain / l.length * 100, 1)} %</div></div>
        <div class="kpi"><div class="l">Réussite</div><div class="v num">${t.pct(w.length / l.length)}</div><div class="l">il en faut ${t.pct(seuil)} pour ne pas perdre</div></div>
        <div class="kpi"><div class="l">Cote moyenne réelle</div><div class="v num">${t.num(cote, 2)}</div><div class="l">${pos} jour${pos > 1 ? 's' : ''} gagnant${pos > 1 ? 's' : ''} sur ${nd}</div></div>
      </div><p class="warn">Calcul avec la vraie cote Winamax relevée le matin de chaque pari${sans ? ` ; ${sans} pari${sans > 1 ? 's' : ''} terminé${sans > 1 ? 's' : ''} sans cote connue ne ${sans > 1 ? 'sont' : 'est'} pas compté${sans > 1 ? 's' : ''}` : ''}. Simulation : ce n’est pas un conseil de jeu.</p></div>`;
  }
  // Trois comptes de 100 € côte à côte : le mien (paris joués), l'app avec la cote Winamax, la martingale (+1 %/jour)
  const ACCTS = {
    mine: { n: 'Mon compte', f: mineWallet, d: 'Mes paris joués : Analyste, canaux et mes propres pronos',
      empty: 'Aucun pari joué pour l’instant. Cochez « Je le joue » dans la Sélection, le portefeuille ou l’onglet Canaux, ou ajoutez votre prono ci-dessus.',
      recap: 'Pour comparer à armes égales avec l’app, ce compte part de 100 € et, sauf mise réelle indiquée, mise comme l’app : plus quand l’avantage est grand, moins quand il est mince (de 1 % à 6 % du solde du matin), à la vraie cote Winamax (≈ : cote estimée).' },
    app: { n: 'L’app avec la cote', f: appWallet, d: 'Joue si sa chance × la vraie cote Winamax dépasse 1,05',
      empty: 'L’app n’a encore joué aucun pari. Elle choisit les siens à chaque analyse.',
      recap: 'Au plus 3 « bonnes cotes » et 3 « sûrs » par jour, seulement si sa probabilité multipliée par la <b>vraie cote Winamax</b> du matin dépasse 1,05. Sans avantage, elle ne joue pas. Jamais un match commencé, un match piège ou un match analysé seulement par les cotes.' },
    mart: { n: 'Martingale', f: martWallet, get d() { return `Vise +1 % par jour, jusqu’à ${MART.MAXN} pari${MART.MAXN > 1 ? 's' : ''} pour y arriver`; },
      get empty() { return `La martingale démarre dès qu’un pari est éligible (confiance haute, ${martOdds()}).`; },
      get recap() { return `Chaque jour, objectif <b>+1 % du solde du matin</b>. Premier pari : le <b>plus tôt de la journée</b> (confiance haute, cote ≥ ${t.num(MART.FIRST_MIN, 2)} : sa cote peut être sous le minimum). Les suivants : ${martOdds()}. S’il perd, l’app prend le pari suivant qui commence après la fin du match perdu et mise de quoi <b>effacer la perte et gagner le 1 %</b> : mise = (objectif + pertes du jour) ÷ (cote − 1), jamais plus que le solde. Dès qu’un pari gagne, la journée s’arrête ; après <b>${MART.MAXN} pari${MART.MAXN > 1 ? 's' : ''} perdu${MART.MAXN > 1 ? 's' : ''}</b>, la journée est perdue et tout repart de zéro le lendemain. Simulation : ce n’est pas un conseil de jeu (≈ : cote estimée). Cotes et nombre de paris : <b>Réglages &gt; Martingale</b>.`; } },
    mymart: { n: 'Ma martingale', f: myMartWallet, get d() { return `Mes paris à moi : +${t.num(MM.GOAL * 100, 1)} % par jour, ${MM.MAXN} pari${MM.MAXN > 1 ? 's' : ''} au plus`; },
      empty: 'Aucun pari dans ta martingale. Ajoute le premier ci-dessus, avec sa cote.',
      get recap() { return `Seuls les paris que tu ajoutes ici comptent (réglages : Réglages › Ma martingale). Objectif <b>+${t.num(MM.GOAL * 100, 1)} % du solde du matin</b>, mise = (objectif + pertes pas encore rattrapées${MM.CARRY ? ', celles des jours précédents comprises' : ' du jour'}) ÷ (cote − 1), jamais plus que ${MM.MAXSTAKE < 1 ? `${Math.round(MM.MAXSTAKE * 100)} % du solde du matin` : 'le solde'}, au plus ${MM.MAXN} paris par jour. La mise reste modifiable dans la ligne. Ces paris ne figurent pas dans « Mon compte ». Simulation : ce n’est pas un conseil de jeu.`; } }
  };
  /* « Je le joue » : dès que « Ma martingale » sert (un pari dedans, ou onglet déjà ouvert), l'app demande sur quel portefeuille. */
  App.choisirPortefeuille = async () => {
    const sert = (await App.db.get('kv', 'mm-actif')) || (await App.db.all('history')).some(([, v]) => v.mm);
    if (!sert) return 'mine';
    return new Promise(res => {
      const o = document.createElement('div');
      o.id = 'choix-pf';
      o.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px';
      o.innerHTML = `<div class="card" role="dialog" aria-label="Choisir le portefeuille" style="max-width:340px;width:100%;margin:0;text-align:center"><h4>Sur quel portefeuille le joues-tu ?</h4>
        <p style="display:flex;flex-direction:column;gap:10px;margin:12px 0 0"><button class="btn go" data-pf="mine">Mon compte</button><button class="btn go" data-pf="mm">Ma martingale</button><button class="btn ghost" data-pf="">Annuler</button></p></div>`;
      o.addEventListener('click', ev => {
        ev.stopPropagation();
        const b = ev.target.closest('[data-pf]');
        if (!b && ev.target !== o) return;
        o.remove(); res(b ? b.dataset.pf || null : null);
      });
      document.body.appendChild(o);
    });
  };
  const sgn = x => (x >= 0 ? '+' : '') + euro(x);
  const addForm = () => `<div class="wal-add"><textarea id="myp-txt" rows="1" placeholder="Mon prono, comme dans un canal : « Lens gagne @1.85 », « Arsenal - Dortmund +2.5 buts » — ou dépose une capture du pari : je lis le texte pour toi" autocomplete="off"></textarea>
      <input id="myp-odd" placeholder="Cote" inputmode="decimal">
      <input id="myp-day" type="date" value="${esc(new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }))}" max="${esc(new Date(Date.now() + 86400e3).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }))}" title="Date du pari (par défaut aujourd’hui) : si tu as oublié de l’ajouter, choisis le jour où tu l’as joué">
      <label class="btn2" for="myp-shot" data-shotlbl title="Capture d’écran du pari (facultatif) : bouton, glisser-déposer ou Ctrl+V dans le champ">${App.canaux.shotPending() ? '📷 Changer' : '📷 Capture (ou glisser une image ici)'}</label><input type="file" id="myp-shot" accept="image/*" hidden><span id="myp-prev">${App.canaux.prevHtml()}</span>
      <button class="btn go" data-myadd>Ajouter</button></div>
      <p class="muted" style="margin:4px 0 0;font-size:12px">Oublié hier ? Choisis la date du jour où tu l’as joué : le pari est alors marqué « ajouté après coup ». L’analyse de l’app sur le match s’affiche en cliquant sur le pari.</p>${state.myMsg ? `<p class="wal-msg">${esc(state.myMsg)}</p>` : ''}${state.myAsk ? `<div class="wal-ask">${state.myAsk.ask.map((c, i) => `<button class="wal-play" data-mychoix="${i}">${esc(c.n)}${c.team ? ` <span class="muted">(${esc(c.team)})</span>` : ''}</button>`).join('')}<button class="wal-play del" data-mychoix="-1">Aucun</button></div>` : ''}`;
  // diagramme des sports joués sur le compte : nombre de paris (gagnés / perdus / en attente) et gain par sport
  function walSports(rows) {
    if (!rows.length) return '';
    const g = groupBy(rows, x => (x.v.legs ? 'Combinés' : SP[x.v.bet.sport] || x.v.bet.sport || 'Autre'));
    const L = Object.entries(g).sort((a, b) => b[1].length - a[1].length), max = Math.max(...L.map(x => x[1].length));
    const pc = k => (k / max * 100).toFixed(2) + '%';
    return `<div class="wal-sports"><div class="wsh">Sports joués <span class="muted">· ${rows.length} paris · <b class="pzw-i"></b>gagnés <b class="pzl-i"></b>perdus <b class="pza-i"></b>en attente</span></div>${L.map(([k, l]) => {
      const w = l.filter(x => x.v.result === 'won').length, lo = l.filter(x => x.v.result === 'lost').length, at = l.length - w - lo, gain = l.reduce((a, x) => a + x.gain, 0);
      return `<div class="wsr"><span class="wsk">${esc(k)}</span><span class="pztrack"><b class="pzw" style="width:${pc(w)}"></b><b class="pzl" style="width:${pc(lo)}"></b><b class="pza" style="width:${pc(at)}"></b></span><span class="wsn num">${l.length}${w + lo ? ` · ${w}/${w + lo}` : ''}</span><span class="wsg num ${gain >= 0 ? 'res-won' : 'res-lost'}">${sgn(gain)}</span></div>`;
    }).join('')}</div>`;
  }
  function walletHtml(allBets) {
    const acct = ACCTS[state.acct] ? state.acct : 'app', A = ACCTS[acct];
    const all3 = Object.entries(ACCTS).map(([k, a]) => [k, a, a.f(allBets)]);
    let html = `<div class="wal-accts">${all3.map(([k, a, w]) => {
      const pr = w.bank - APP_START, dn = w.rows.filter(x => x.v.result === 'won' || x.v.result === 'lost'), cl = w.rows.length ? (pr >= 0 ? 'res-won' : 'res-lost') : '';
      return `<button class="wal-acc ${k === acct ? 'on' : ''}" data-acct="${k}" aria-pressed="${k === acct}"><div class="n">${a.n}</div>
        <div class="wal-selection" aria-hidden="true">${k === acct ? '✓ Sélectionné' : ''}</div><div class="b num ${cl}">${euro(w.bank)}</div>
        <div class="s">${w.rows.length ? `<span class="${cl}">${sgn(pr)}</span> · ${dn.length ? `${dn.filter(x => x.v.result === 'won').length}/${dn.length} gagnés` : 'aucun résultat'}${w.staked ? ` · <b class="${cl}" style="border:1px solid currentColor;border-radius:6px;padding:0 5px">ROI ${pr >= 0 ? '+' : ''}${t.num(pr / w.staked * 100, 1)} %</b>` : ''}` : 'pas encore de pari'}</div>
        <div class="d">${a.d}</div></button>`; }).join('')}</div>`;
    if (acct === 'mine') App.canaux.repair().then(async n => { if (n) { await App.engine.settleAll().catch(() => 0); render(); } }).catch(() => {});
    if (acct === 'mine' || acct === 'mymart') html += addForm();
    const s = all3.find(x => x[0] === acct)[2], profit = s.bank - APP_START;
    html += `<div class="sect"><h3>${A.n}</h3>${s.note ? `<p class="recap" style="margin-bottom:6px">${s.note}</p>` : ''}<p class="recap">${s.rows.length ? `Départ ${euro(APP_START)} le ${esc(longDate(keyDate(s.days[0])))}. ` : ''}${A.recap}</p>${s.learn && s.learn.n ? `<p class="recap" style="margin-top:6px"><b>Mises apprises</b> : sur ${s.learn.n} paris terminés, ses chances se sont réalisées à ${t.num(s.learn.r * 100, 0)} % de ce qu’elle prévoyait (tiré vers 100 % tant qu’il y a peu de paris). ${s.learn.r < 0.97 ? 'Elle a donc réduit ses mises.' : s.learn.r > 1.03 ? 'Elle a donc un peu augmenté ses mises.' : 'Ses mises restent prudentes (quart de Kelly).'} La mise grandit avec l’avantage du pari, de 1 % à 6 % du solde.</p>` : ''}</div>`;
    if (!s.rows.length) return html + `<div class="empty">${A.empty}</div>`;
    const done = s.rows.filter(x => x.v.result === 'won' || x.v.result === 'lost'), won = done.filter(x => x.v.result === 'won').length;
    const cl = profit >= 0 ? 'res-won' : 'res-lost';
    html += `<div class="wal-top"><div class="wal-stats">
        <div class="wal-stat"><div class="l">Solde</div><div class="v num ${cl}">${euro(s.bank)}</div><div class="x">départ ${euro(APP_START)}</div></div>
        <div class="wal-stat"><div class="l">Gain / perte</div><div class="v num ${cl}">${sgn(profit)}</div><div class="x">${profit >= 0 ? '+' : ''}${t.num(profit / APP_START * 100, 1)} % du capital</div></div>
        <div class="wal-stat" title="ROI : gain divisé par le total misé"><div class="l">ROI</div><div class="v num ${cl}">${s.staked ? `${profit >= 0 ? '+' : ''}${t.num(profit / s.staked * 100, 1)} %` : '–'}</div><div class="x">${s.staked ? `sur ${euro(s.staked)} misés` : 'aucune mise'}</div></div>
        <div class="wal-stat"><div class="l">Paris gagnés</div><div class="v num">${done.length ? `${won}/${done.length}` : '–'}</div><div class="x">${done.length ? `${t.pct(won / done.length)} de réussite` : 'aucun résultat'}</div></div>
        <div class="wal-stat"><div class="l">En jeu</div><div class="v num">${euro(s.inPlay)}</div><div class="x">${s.rows.filter(x => x.v.result === null).length} pari(s) en attente</div></div>
      </div><div class="wal-curve">${walSports(s.rows)}${curveSvg(s.curve, APP_START) || '<div class="res-void" style="padding:40px 0;text-align:center">La courbe apparaîtra après le deuxième jour.</div>'}</div></div>`;
    const byDay = groupBy(s.rows, x => x.day), today = d.window(0).key;
    const head = `<table class="wal-t"><colgroup><col class="c-h"><col><col class="c-k hk"><col class="c-o"><col class="c-m hk"><col class="c-r"><col class="c-p"></colgroup>
      <thead><tr><th>Heure</th><th>Pari</th><th class="hk">${acct === 'app' ? 'Type' : acct === 'mine' ? 'Source' : acct === 'mart' || acct === 'mymart' ? 'Étape' : 'Fiabilité'}</th><th class="n">Cote</th><th class="n hk">Mise</th><th class="n">Résultat</th><th></th></tr></thead><tbody>`;
    // les 3 derniers jours joués restent visibles ; les plus anciens dans un historique qui défile, sur la même page
    const allDays = Object.keys(byDay).sort().reverse(), recent = allDays.slice(0, 3), older = allDays.slice(3);
    const dayRows = list => list.map(day => {
      const l = byDay[day], g = l.reduce((a, x) => a + x.gain, 0), dn = l.filter(x => x.v.result === 'won' || x.v.result === 'lost');
      return `<tr class="day"><td colspan="7">${day === today ? 'Aujourd’hui · ' : ''}${esc(longDate(keyDate(day)))}<span class="ds">${dn.length ? `${dn.filter(x => x.v.result === 'won').length}/${dn.length} gagnés · <b class="${g >= 0 ? 'res-won' : 'res-lost'}">${sgn(g)}</b>` : 'en attente'}</span></td></tr>`
        + l.map(x => appBetRow(x, acct)).join('');
    }).join('');
    html += head + dayRows(recent) + '</tbody></table>';
    if (older.length) {
      const og = older.reduce((a, day) => a + byDay[day].reduce((b, x) => b + x.gain, 0), 0), on = older.reduce((a, day) => a + byDay[day].length, 0);
      html += `<details class="wal-old"${state.walOld ? ' open' : ''}><summary><b>Historique des paris</b> <span class="muted">${older.length} jour${older.length > 1 ? 's' : ''} plus ancien${older.length > 1 ? 's' : ''} · ${on} pari${on > 1 ? 's' : ''} · <b class="${og >= 0 ? 'res-won' : 'res-lost'}">${sgn(og)}</b> · du ${esc(longDate(keyDate(older[older.length - 1])))} au ${esc(longDate(keyDate(older[0])))}</span></summary>
        <div class="wal-scroll">${head}${dayRows(older)}</tbody></table></div></details>`;
    }
    return html + `<p class="wal-note">Cote : la vraie cote Winamax relevée vers 5 h 30 quand elle est connue, sinon une estimation (≈) d’après la marge de Winamax mesurée chaque matin. Cliquez sur un pari pour voir son analyse.</p>`;
  }

  // « Cote du matin contre cote finale » (en-ligne/clv.json, relevé juste avant chaque match) : le vrai test de l'app
  async function clvHtml() {
    let rec = [];
    try { const r = await fetch('en-ligne/clv.json', { cache: 'no-store' }); if (r.ok) rec = (await r.json()).rec || []; } catch (e) { /* pas encore de relevé */ }
    const box = inner => `<section class="card clvbox"><h4>Cote du matin contre cote finale</h4>${inner}<p class="why">Chaque matin vers 5 h 30, l’app relève la cote Winamax de ses paris, puis à nouveau juste avant le coup d’envoi. Si la cote baisse, le marché a fini par penser comme l’app : c’est le meilleur signe d’un vrai avantage, plus fiable que quelques jours de résultats. En dessous de 300 paris c’est du bruit ; on conclut à partir de 1 000. Comparaison faite sur la cote Winamax (la cote de clôture Pinnacle n’est pas disponible avec le quota gratuit).</p></section>`;
    if (!rec.length) return box('<div class="clvn">Pas encore de relevé : les premiers chiffres arrivent avec les matchs de demain.</div>');
    const stat = l => {
      const n = l.length, down = l.filter(r => r.co < r.mo).length, up = l.filter(r => r.co > r.mo).length;
      const avg = l.reduce((s, r) => s + (r.mo / r.co - 1), 0) / (n || 1);
      return { n, down, up, avg };
    };
    const line = (lab, l) => {
      if (!l.length) return '';
      const x = stat(l), c = x.avg > 0.005 ? 'var(--win)' : x.avg < -0.005 ? 'var(--loss)' : 'var(--muted)';
      return `<tr><td>${lab}</td><td class="n">${x.n}</td><td class="n">${t.pct(x.down / x.n)}</td><td class="n">${t.pct(x.up / x.n)}</td><td class="n" style="color:${c};font-weight:600">${x.avg >= 0 ? '+' : ''}${t.num(x.avg * 100, 1)} %</td></tr>`;
    };
    const all = stat(rec);
    // cerveau É10 : < 300 paris = bruit ; conclusion ferme à partir de 1 000 (BSM, Dorado)
    const verdict = all.n < 300 ? `Encore trop peu de paris (${all.n}) : en dessous de 300, ce n’est que du bruit.`
      : all.n < 1000 ? `Tendance sur ${all.n} paris (${all.avg >= 0 ? '+' : ''}${t.num(all.avg * 100, 1)} %) : à confirmer, une vraie conclusion demande 1 000 paris.`
      : all.avg > 0.01 ? 'L’app bat la cote finale : bon signe, elle trouve de la valeur avant le marché.'
      : all.avg < -0.01 ? 'La cote finale est meilleure que celle du matin : le marché corrige l’app, mieux vaut jouer tard ou moins.'
      : 'Pas d’écart net avec le marché pour l’instant.';
    const byG = {}; rec.forEach(r => (byG[r.g || 'Autre'] = byG[r.g || 'Autre'] || []).push(r));
    return box(`<div class="clvn">${verdict}</div><table class="mini"><tr><th></th><th class="n">Paris</th><th class="n">Cote en baisse</th><th class="n">Cote en hausse</th><th class="n">Écart moyen</th></tr>
      ${line('Tous les paris suivis', rec)}${line('Paris joués par l’app', rec.filter(r => r.app))}${Object.entries(byG).sort((a, b) => b[1].length - a[1].length).map(([g, l]) => line(esc(g), l)).join('')}</table>`);
  }

  /* Pronos réels des canaux, PronoVision et YOUENN séparés (reçus par le Worker, lus par le lecteur commun : js/canaux.js).
     Réservé au compte administrateur. ROI à la cote annoncée par le canal, 1 unité par prono. */
  async function canauxLabHtml() {
    let P = null;
    try { P = App.canaux && App.canaux.picks ? await App.canaux.picks() : null; } catch (e) { P = null; }
    if (!P) return '';
    const dn = l => l.filter(p => p.odd && (p.res === 'won' || p.res === 'lost'));
    const outsider = p => p.sport === 'tennis' && ((p.p != null && p.p < 0.5) || (p.p == null && p.odd >= 2));
    const CH = [['PronoVision', /pronovision/i], ['YOUENN YA PRONOS', /youenn/i]];
    const row = (lab, l) => {
      const x = dn(l);
      if (!l.length) return `<tr><td>${esc(lab)}</td><td class="n">0</td><td class="n muted">—</td><td class="n muted">—</td><td class="muted">aucun prono reconnu</td></tr>`;
      if (!x.length) return `<tr><td>${esc(lab)}</td><td class="n">${l.length}</td><td class="n muted">—</td><td class="n muted">—</td><td class="muted">pas encore de résultat</td></tr>`;
      const w = x.filter(p => p.res === 'won').length, g = x.reduce((s, p) => s + (p.res === 'won' ? p.odd - 1 : -1), 0);
      return `<tr><td>${esc(lab)}</td><td class="n">${l.length}</td><td class="n">${w}/${x.length}</td><td class="n" style="color:${g >= 0 ? 'var(--win)' : 'var(--loss)'};font-weight:600">${g >= 0 ? '+' : ''}${t.num(g / x.length * 100, 1)} %</td><td class="${x.length < 300 ? 'muted' : ''}">${x.length < 300 ? 'bruit' : x.length < 1000 ? 'tendance' : 'conclusion'}</td></tr>`;
    };
    const rows = CH.map(([n, re]) => { const l = P.filter(p => re.test(p.canal || '')); return row(`${n} : tous les pronos`, l) + row(`${n} : outsiders au tennis`, l.filter(outsider)); }).join('');
    return `<table class="mini" style="margin-top:10px"><tr><th>Pronos réels des canaux (séparés)</th><th class="n">Pronos</th><th class="n">Gagnés</th><th class="n">ROI</th><th>Statut</th></tr>${rows}</table>
      <p class="why">Pronos réellement reçus de chaque canal et reconnus par l’app, jugés sur le résultat réel à la cote annoncée par le canal (1 unité par prono). PronoVision et YOUENN sont deux canaux différents : leurs chiffres ne sont plus mélangés.</p>`;
  }

  /* Laboratoire (cerveau É10, phase 7) : chaque stratégie ou hypothèse est jugée sur la CLV (cote du matin contre cote
     finale), règles gelées. Statut : < 300 paris = bruit, 300-1 000 = tendance, ≥ 1 000 = conclusion. + calibrage du ×0,6. */
  async function labHtml() {
    let rec = [];
    try { const r = await fetch('en-ligne/clv.json', { cache: 'no-store' }); if (r.ok) rec = (await r.json()).rec || []; } catch (e) { /* pas de relevé */ }
    rec = rec.filter(r => r && r.mo > 1 && r.co > 1);
    const C = App.valeur.calibrate ? App.valeur.calibrate(rec) : null;
    const st = r => { try { return JSON.parse(String(r.id).split('|').slice(2).join('|')); } catch (e) { return {}; } };
    const H = [
      ['Favoris (chance ≥ 60 %)', r => r.p >= 0.6],
      ['Entre-deux (40-60 %)', r => r.p >= 0.4 && r.p < 0.6],
      ['Outsiders (chance < 40 %)', r => r.p < 0.4],
      ['Cote < 1,50', r => r.mo < 1.5], ['Cote 1,50-2,50', r => r.mo >= 1.5 && r.mo < 2.5], ['Cote 2,50-4', r => r.mo >= 2.5 && r.mo < 4], ['Cote ≥ 4', r => r.mo >= 4],
      ['Hypothèse Dorado : outsider à domicile (foot)', r => r.sp === 'soccer' && st(r).k === '1x2' && st(r).sel === '1' && r.p < 0.45],
      ['Outsiders au tennis (paris suivis par l’app, chance < 50 %)', r => r.sp === 'tennis' && st(r).k === 'win' && r.p < 0.5],
      ['Hypothèse Dorado : « moins de » buts / points', r => ['tot', 'team'].includes(st(r).k) && st(r).side === 'u'],
      ['Paris de valeur le matin (avantage affiché > 0)', r => r.p * r.mo - 1 > 0]
    ];
    const SP = {}; rec.forEach(r => { (SP[r.sp] = SP[r.sp] || []).push(r); });
    const row = (lab, l) => {
      if (!l.length) return `<tr><td>${esc(lab)}</td><td class="n">0</td><td class="n muted">—</td><td class="muted">pas encore de pari</td></tr>`;
      const avg = l.reduce((s, r) => s + (r.mo / r.co - 1), 0) / l.length, c = avg > 0.005 ? 'var(--win)' : avg < -0.005 ? 'var(--loss)' : 'var(--muted)';
      const sta = l.length < 300 ? 'bruit' : l.length < 1000 ? 'tendance' : (avg > 0.01 ? 'conclusion : bat le marché' : avg < -0.01 ? 'conclusion : perd contre le marché' : 'conclusion : neutre');
      return `<tr><td>${esc(lab)}</td><td class="n">${l.length}</td><td class="n" style="color:${c};font-weight:600">${avg >= 0 ? '+' : ''}${t.num(avg * 100, 1)} %</td><td class="${l.length < 300 ? 'muted' : ''}">${sta}</td></tr>`;
    };
    const cal = C ? `<div class="clvn">Correction de l’avantage affiché : <b>× ${t.num(C.used, 2)}</b> — ${C.etat === 'bruit' || !C.n ? `valeur de départ (bot BSM de Dorado), le journal n’a que ${C.n} pari${C.n > 1 ? 's' : ''} de valeur mesurable (300 nécessaires)` : `mesurée sur ${C.n} paris de valeur (estimation brute × ${t.num(C.est, 2)}) ; ${C.etat === 'mélange' ? 'mélangée avec 0,6 tant qu’on n’a pas 1 000 paris' : 'appliquée telle quelle'}`}.</div>` : '';
    const B = App.calib && App.calib.info && App.calib.info.btts;
    const btc = B && B.n ? `<div class="clvn">« Les deux équipes marquent » : <b>${B.n} matchs</b> contrôlés sur 14 jours, ${t.pct(B.prevu)} prévus pour ${t.pct(B.reel)} réels. Par tranche (prévu → réel) : ${B.pts.map(q => `${t.pct(q[0])} → ${t.pct(q[1])}`).join(' · ')}. Correction appliquée à ${Math.round(App.calib.weight(B.n) * 100)} % (${B.n < 300 ? 'bruit : moitié du chemin' : B.n < 1000 ? 'tendance : trois quarts' : 'conclusion : complète'}).</div>` : '';
    const canaux = await canauxLabHtml();
    return `${apprisHtml()}<section class="card clvbox"><h4>Laboratoire des stratégies</h4>${cal}${btc}
      <table class="mini"><tr><th>Stratégie / hypothèse (sur les paris suivis par l’app)</th><th class="n">Paris</th><th class="n">Écart moyen</th><th>Statut</th></tr>
      ${H.map(([lab, f]) => row(lab, rec.filter(f))).join('')}
      ${Object.entries(SP).sort((a, b) => b[1].length - a[1].length).map(([sp, l]) => row('Sport : ' + ({ soccer: 'football', basket: 'basket', tennis: 'tennis', hockey: 'hockey', volley: 'volley', handball: 'handball', rugby: 'rugby' }[sp] || sp), l)).join('')}</table>
      <p class="why">Chaque ligne compare la cote du matin à la cote juste avant le match, pour tous les paris suivis (joués ou non) : une cote qui baisse (écart positif) veut dire que le marché a donné raison à l’app. Les règles sont gelées : on ne change pas une stratégie avant qu’elle ait atteint 1 000 paris. Le facteur de correction se recalcule tout seul à chaque ouverture.</p>${canaux}</section>`;
  }

  /* « Ce que l'app a appris » : calib.py règle chaque nuit les paris des 14 derniers jours et corrige les chances par
     sport et type de pari, seulement si la correction fait mieux sur des jours qu'elle n'a pas vus (js/calib.js). */
  const KN = { tot: 'Plus / moins (match)', team: 'Buts / points d’une équipe', htot: 'Plus / moins 1re mi-temps', htot1: 'Plus / moins 1re mi-temps', htot2: 'Plus / moins 2e mi-temps', dc: 'Double chance', '1x2': '1N2 (temps réglementaire)',
    win: 'Vainqueur', hcp: 'Handicap', btts: 'Les deux équipes marquent', ht1x2: '1N2 mi-temps' };
  function apprisHtml() {
    const C = App.calib && App.calib.info, L = C && C.learn; if (!L) return '';
    if (L.schema !== 2) return '<section class="card clvbox"><h4>Apprentissage</h4>En attente du premier recalcul sans doublons.</section>';
    const off = App.calib.off(), G = Object.entries(L.groups).sort((a, b) => b[1].n - a[1].n);
    const eff = g => g.ok ? `<b style="color:var(--win)">corrigé</b> · ${g.b > 1 ? 'l’app était trop prudente : ses chances fortes sont relevées, les faibles baissées' : 'l’app était trop sûre d’elle : ses chances sont ramenées vers le milieu'} · ${t.num((g.ll0 - g.ll1) / g.ll0 * 100, 1)} % plus juste sur les jours de contrôle`
      : `<span class="muted">pas de correction : ${esc(g.why || '')}</span>`;
    const hist = (C.hist || []).slice(-8).map(h => `${new Date(h.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} : ${h.n} paris, ${h.corr} correction${h.corr > 1 ? 's' : ''}`).join(' · ');
    return `<section class="card clvbox"><h4>Ce que l’app a appris</h4>
      <div class="clvn">Chaque nuit, l’app règle ses <b>${L.n.toLocaleString('fr-FR')} paris</b> des ${L.days} derniers jours et compare ses chances aux résultats réels. Une correction n’est gardée que si elle fait mieux sur les jours les plus récents, qu’elle n’a pas utilisés pour apprendre, et seulement avec 300 paris ou plus. ${off ? '<b>Corrections désactivées.</b>' : ''}</div>
      <div class="ftab"><table class="mini"><tr><th>Sport · pari</th><th class="n">Paris</th><th class="n">Annoncé</th><th class="n">Réel</th><th>Ce qu’elle en a tiré</th></tr>
      ${G.map(([k, g]) => { const [sp, kk] = k.split('|'); return `<tr><td>${esc(({ soccer: 'Foot', basket: 'Basket', hockey: 'Hockey', handball: 'Handball', volley: 'Volley', rugby: 'Rugby', tennis: 'Tennis' })[sp] || sp)} · ${esc(KN[kk] || kk)}</td><td class="n">${g.n}</td><td class="n">${t.pct(g.prevu)}</td><td class="n">${t.pct(g.reel)}</td><td>${eff(g)}</td></tr>`; }).join('')}</table></div>
      ${hist ? `<p class="muted" style="font-size:12px">Historique : ${hist}</p>` : ''}
      <p><button class="wal-play" data-appris="${off ? 'on' : 'off'}">${off ? 'Réactiver les corrections' : 'Désactiver les corrections (revenir aux chances d’origine)'}</button></p></section>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-appris]'); if (!b) return;
    try { localStorage.setItem('appris-off', b.dataset.appris === 'off' ? '1' : '0'); } catch (x) { /* rien */ }
    location.reload();
  });

  async function renderHistory() {
    const raw = await App.db.all('history');
    raw.forEach(([k, v]) => { v._k = k; });
    const entries = raw.map(([, v]) => v);
    const allBets = entries.filter(v => v.type === 'B');
    if (!allBets.length) return '<div class="empty"><strong>Pas encore d\'historique.</strong><br>Chaque analyse enregistre la sélection du jour. Le lendemain, l\'app vérifie automatiquement chaque pronostic : bilans, calendrier et portefeuille simulé se remplissent tout seuls.</div>';
    const per = state.hv.per;
    let html = `<div class="seg hseg">${PERIODS.map(([k, l]) => `<button data-hper="${k}" class="${per === k || (per === 'day' && k === 'cal') ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (per === 'wallet') return html + walletHtml(allBets) + allInHtml(allBets);
    if (per === 'cal') return html + calendarHtml(allBets.filter(v => !v.extra));
    // « cote du matin contre cote finale », « ce que l'app a appris », laboratoire : suivi interne -> Réglages, administrateur seulement

    const [from, to, label] = periodRange(per);
    const inP = v => v.day >= from && v.day <= to;
    const bets = allBets.filter(v => !v.extra && inP(v));
    const mine = allBets.filter(v => v.played && !v.mm && inP(v));
    const combos = entries.filter(v => v.type === 'C' && v.kind !== 'hard' && !v.extra && inP(v));
    const hards = entries.filter(v => v.type === 'C' && v.kind === 'hard' && !v.extra && inP(v));
    const done = bets.filter(isDone), pending = bets.filter(v => v.result === null);
    if (per === 'day') html += `<p><button class="btn2" data-hper="cal">‹ Retour au calendrier</button></p>`;
    html += `<div class="sect"><h3>Bilan ${esc(label)}</h3><p class="recap">${esc(recapText(label, done, pending, combos, hards, mine))}</p>${stackHtml(bets)}</div>`;
    if (done.length) {
      const t10 = done.filter(v => v.bet.rank <= 10), t30 = done.filter(v => v.bet.rank <= 30);
      const cd = combos.filter(isDone), hd = hards.filter(isDone);
      html += `<div class="kpis">
        <div class="kpi"><div class="l">Paris vérifiés</div><div class="v num">${done.length}</div></div>
        <div class="kpi"><div class="l">Réussite réelle</div><div class="v num">${t.pct(rateOf(done))}</div><div class="l">annoncée ${t.pct(expOf(done))}</div></div>
        <div class="kpi"><div class="l">Top 10</div><div class="v num">${t10.length ? `${wonN(t10)}/${t10.length}` : '-'}</div></div>
        <div class="kpi"><div class="l">Top 30</div><div class="v num">${t30.length ? `${wonN(t30)}/${t30.length}` : '-'}</div></div>
        <div class="kpi"><div class="l">Combinés</div><div class="v num">${cd.length ? `${wonN(cd)}/${cd.length}` : '-'}</div></div>
        <div class="kpi"><div class="l">Grosses cotes</div><div class="v num">${hd.length ? `${wonN(hd)}/${hd.length}` : '-'}</div></div>
      </div>`;
    }
    if (bets.length) {
      const fiab = v => { const p = v.bet.p; return p >= 0.95 ? '95 % et plus' : p >= 0.9 ? '90 - 94 %' : p >= 0.8 ? '80 - 89 %' : p >= 0.7 ? '70 - 79 %' : 'moins de 70 %'; };
      const cote = v => { const o = Math.round(100 / v.bet.p) / 100; return o <= 1.1 ? '1,03 - 1,10' : o <= 1.2 ? '1,11 - 1,20' : o <= 1.49 ? '1,21 - 1,49' : o <= 1.95 ? '1,50 - 1,95' : '1,96 et plus'; };
      const byKey = (a, b) => a[0].localeCompare(b[0]);
      const pies = [
        ['sport', 'Sport', pieGroups(bets, v => SP[v.bet.sport] || v.bet.sport)],
        ['fiab', 'Fiabilité', pieGroups(bets, fiab, (a, b) => b[0].localeCompare(a[0]))],
        ['type', 'Type de pari', pieGroups(bets, v => v.bet.group)],
        ['cote', 'Cote mini', pieGroups(bets, cote, byKey)],
      ];
      html += `<div class="pies">${pies.map(([id, ti, g]) => pieHtml(id, ti, g)).join('')}</div>
        <p class="warn">Chaque part = nombre de paris. Le pourcentage à droite = réussite réelle (vert si au niveau annoncé, rouge sinon). Cliquez sur une part ou une ligne pour voir ses paris.</p>
        ${pies.map(([id, ti, g]) => pieDetail(id, g, ti)).join('')}`;
    }
    // combinés et grosses cotes de la période : un clic déplie les matchs du combiné
    const cl = [...combos, ...hards].sort((a, b) => b.day.localeCompare(a.day) || (b.p || 0) - (a.p || 0));
    if (cl.length) {
      const KIND = { double: 'Double', triple: 'Triple', hard: 'Grosse cote' };
      const rs = r => r === 'won' ? '<b class="res-won">gagné</b>' : r === 'lost' ? '<b class="res-lost">perdu</b>' : r === 'void' ? 'remboursé' : '<span class="res-void">en attente</span>';
      const odd = c => (c.legs || []).reduce((m, l) => m * (l.wx || (l.p > 0 ? 1 / l.p : 1)), 1);
      // repliée par défaut (une vingtaine de combinés par jour) : un clic sur le titre déplie la liste, un clic sur un combiné ses matchs
      const cDone = cl.filter(c => c.result === 'won' || c.result === 'lost'), cWon = cDone.filter(c => c.result === 'won').length, cPlayed = cl.filter(c => c.played).length;
      html += `<details class="sect hcombos"${state.hcOpen ? ' open' : ''}><summary><b>Combinés ${esc(label)}</b> <span style="color:var(--muted);font-size:14px">${cl.length}${cDone.length ? ` · ${cWon}/${cDone.length} gagnés` : ''}${cPlayed ? ` · ${cPlayed} joué${cPlayed > 1 ? 's' : ''}` : ''} · cliquer pour déplier</span></summary>${cl.map(c => `<details class="hcombo"><summary>
          <span class="num" style="color:var(--muted)">${esc(longDate(keyDate(c.day)).replace(/ \d{4}$/, ''))}</span>
          <span><b>${KIND[c.kind] || (c.legs && c.legs.length === 3 ? 'Triple' : 'Double')}</b> · ${(c.legs || []).length} matchs${c.played ? ' · <span style="color:var(--accent)">joué</span>' : ''}</span>
          <span class="n hcx">${t.pct(c.p || 0)}</span><span class="n hcx">≈ ${t.num(odd(c), 2)}</span><span class="n">${rs(c.result)}</span></summary>
          <div class="legs">${(c.legs || []).map(l => `<div>${esc(App.fr.label(l.matchName || ''))} · <b>${esc(App.fr.label(l.label || ''))}</b> <span style="color:var(--muted)">${t.pct(l.p || 0)}</span>${l.result ? ' · ' + rs(l.result) : ''}</div>`).join('')}</div></details>`).join('')}</details>`;
    }
    if (done.length) {
      const byDay = Object.entries(groupBy(done, v => v.day)).sort((a, b) => a[0].localeCompare(b[0]));
      if (byDay.length > 1) html += `<div class="sect"><h3>Jour par jour</h3>${daysSvg(byDay.map(([k, l]) => [k, rateOf(l), l.length]))}</div>`;
    }
    // Mes paris joués sur la période
    if (mine.length) {
      const md = mine.filter(isDone);
      // repliable comme les combinés (sur plusieurs jours la liste prend toute la page) ; ouverte d'office pour un seul jour
      const mOpen = state.hmOpen ?? (from === to);
      html += `<details class="sect hmine"${mOpen ? ' open' : ''}><summary><b>Mes paris joués</b> <span style="color:var(--muted);font-size:14px">${mine.length} pari${mine.length > 1 ? 's' : ''}${md.length ? ` · ${wonN(md)}/${md.length} gagnés` : ' · en attente'} · cliquer pour ${mOpen ? 'replier' : 'déplier'}</span></summary>
        ${hsortBar()}${histList(hsort(mine, (a, b) => b.bet.ts - a.bet.ts).slice(0, 60))}</details>`;
    } else if (per === 'yday' || per === 'day') html += '<p class="warn">Astuce : cochez la case <strong>Joué</strong> devant les paris que vous jouez, ils seront suivis à part ici.</p>';
    // Détail : un jour → tous ses pronostics ; plusieurs jours → un résumé par jour
    if (from === to) {
      html += `<div class="sect"><h3>Tous les pronostics</h3>${hsortBar()}${histList(hsort(bets, (a, b) => a.bet.rank - b.bet.rank), true)}</div>`;
    } else {
      const days = Object.entries(groupBy(bets, v => v.day)).sort((a, b) => b[0].localeCompare(a[0]));
      html += `<div class="sect"><h3>Par jour</h3><table class="mini"><tr><td style="color:var(--muted)">Jour</td><td class="n" style="color:var(--muted)">Gagnés</td><td class="n" style="color:var(--muted)">Réel</td><td class="n" style="color:var(--muted)">Annoncé</td></tr>${days.map(([k, l]) => { const dn = l.filter(isDone); return `<tr class="hrow" data-hday="${k}"><td>${esc(longDate(keyDate(k)))}</td><td class="n">${dn.length ? `${wonN(dn)}/${dn.length}` : 'en attente'}</td><td class="n">${dn.length ? t.pct(rateOf(dn)) : ''}</td><td class="n">${dn.length ? t.pct(expOf(dn)) : ''}</td></tr>`; }).join('')}</table></div>`;
    }
    html += `<p style="margin-top:20px"><button class="btn2" id="clearHist">Effacer l'historique</button></p>`;
    return html;
  }

  /* ---------- Recherche (barre en haut, toujours visible) ---------- */
  const WD = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MO = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  const REL = { 'aujourd’hui': 0, "aujourd'hui": 0, 'aujourdhui': 0, 'avant-hier': -2, 'demain': 1, 'hier': -1 };
  // Repère une date dans la recherche ; renvoie { key: AAAAMMJJ, date, rest: mots restants }
  function parseDate(qn) {
    const now = new Date(); let date = null; let rest = qn;
    const take = re => { const m = rest.match(re); if (m) rest = rest.replace(m[0], ' '); return m; };
    let m;
    if ((m = take(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/))) {
      const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
      date = new Date(y, +m[2] - 1, +m[1]);
    } else if ((m = take(new RegExp(`\\b(\\d{1,2})(?:er)? (${MO.join('|')})(?: (\\d{4}))?\\b`)))) {
      date = new Date(m[3] ? +m[3] : now.getFullYear(), MO.indexOf(m[2]), +m[1]);
    } else {
      for (const [w, o] of Object.entries(REL)) {
        if (rest.includes(w)) { rest = rest.replace(w, ' '); date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o); break; }
      }
      if (!date) {
        const i = WD.findIndex(w => new RegExp(`\\b${w}\\b`).test(rest));
        if (i >= 0) {
          rest = rest.replace(WD[i], ' ');
          for (let o = 1; o >= -6; o--) { const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o); if (x.getDay() === i) { date = x; break; } }
        }
      }
    }
    return { key: date ? d.ymd(date) : null, date, rest: rest.split(/\s+/).filter(Boolean) };
  }
  const hasAll = (txt, words) => { const n = t.norm(txt); return words.every(w => n.includes(w)); };
  function programmeHtml(events) {
    return '<table class="mini">' + events.map(e => `<tr><td>${hmJ(e.t)}</td><td>${esc(e.h)} – ${esc(e.a)}</td><td>${esc(SP[e.s] || e.s)} · ${esc(e.lg || '')}</td></tr>`).join('') + '</table>';
  }
  async function renderSearch() {
    const qn = t.norm(state.q.trim());
    const { key, date, rest } = parseDate(qn);
    let html = '<div class="sres">';
    let found = 0;
    // 1. Matchs du jour affiché
    const r = state.result;
    if (r && rest.length && (!key || key === r.W.key)) {
      const list = r.analyses.filter(a => hasAll([
        a.match.h ? `${a.match.h.name} ${a.match.h.short} ${a.match.a.name} ${a.match.a.short}` : (a.match.players || []).map(p => p.name).join(' '),
        a.comp, SP[a.sport], (a.scorers || []).map(x => x.name).join(' '),
      ].join(' '), rest)).slice(0, 30);
      if (list.length) {
        found += list.length;
        html += `<h3>Matchs · ${esc(d.dayLabel(r.W.start))}</h3>`;
        const pseudo = a => ({ ref: { id: a.match.id }, ts: a.match.ts, matchName: a.match.h ? `${a.match.h.short} - ${a.match.a.short}` : (a.match.players || []).map(p => p.name).join(' - ') });
        const als = state.alerts.filter(al => list.some(a => sameMatch(al, pseudo(a))));
        if (als.length) html += als.map(al => `<section class="card alcard" style="margin:8px 0" data-almatch="${alMatch(al, r)}" title="Voir le match"><div class="cardh"><span class="aldot">!</span>Alerte compo<span class="r">${d.hm(al.kickoff * 1000)} · ${esc(al.match)}</span></div><p>${esc(al.text)}</p>${(al.bets || []).length ? `<div class="alb">Paris visés par l’alerte : ${al.bets.map(esc).join(' · ')}</div>` : ''}<div class="alw">À vérifier avant de jouer : la fiabilité a été calculée avec l’équipe habituelle.</div></section>`).join('');
        list.forEach(a => {
          const bets = r.top.filter(b => b.a === a);
          const id = 's' + a.match.id;
          const hasAl = state.alerts.some(al => sameMatch(al, pseudo(a)));
          html += `<div class="hit" data-s="${esc(id)}"><div class="num m">${hmJ(a.match.ts)}${scoreSlot(a)}</div><div>${teamsHtml(a)} <span class="m">· ${esc(SP[a.sport])} · ${esc(App.fr.comp(a.comp))}</span></div>
            <div class="m">${hasAl ? '<span class="altag2">Alerte compo</span> ' : ''}${bets.length ? `${bets.length} pari${bets.length > 1 ? 's' : ''} dans la sélection` : 'hors sélection'}</div></div>`;
          if (state.open === id) {
            const best = bets[0] || r.all.find(b => b.a === a);
            html += `<div class="detail" style="padding:12px 4px">${bets.length ? `<table class="mini" style="margin-bottom:10px">${bets.map(b => `<tr><td class="n" style="width:30px;color:var(--muted)">${b.rank}</td><td>${esc(App.fr.label(b.label))}</td><td class="n">${t.pct(b.p)}</td><td class="n">${t.odd(b.p)}</td></tr>`).join('')}</table>` : ''}${detailHtml(a, best ? best.id : null)}</div>`;
          }
        });
      }
    }
    const programme = App.cotes.programme(key || r?.W?.key || d.window(0).key)
      .filter(e => hasAll([e.h, e.a, e.lg, e.s, SP[e.s]].join(' '), rest));
    if (programme.length) {
      found += programme.length;
      html += '<h3>Programme Winamax</h3>' + programmeHtml(programme);
    }
    // 2. Historique
    const hist = (await App.db.all('history')).map(([k, v]) => { v._k = k; return v; }).filter(v => v.type === 'B')
      .filter(v => (!key || v.day === key || d.ymd(new Date(v.bet.ts)) === key) && (!rest.length || hasAll(`${v.bet.label} ${v.bet.matchName} ${v.bet.comp} ${SP[v.bet.sport]}`, rest)))
      .sort((a, b) => b.bet.ts - a.bet.ts || a.bet.rank - b.bet.rank).slice(0, 60);
    if (hist.length) {
      found += hist.length;
      html += `<h3>Historique des pronostics${key ? ` · ${esc(longDate(date))}` : ''}</h3>`;
      [...new Set(hist.map(v => v.day))].forEach(day => {
        const l = hist.filter(v => v.day === day);
        html += `<div style="color:var(--muted);margin:10px 0 4px">${esc(longDate(new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6))))}</div><div class="hlist">${l.map(v => histRow(v)).join('')}</div>`;
      });
    }
    // 3. Date : proposer d'ouvrir ce jour
    if (key) {
      const off = [-2, -1, 0, 1].find(o => d.window(o).key === key);
      if (off !== undefined && (!r || r.W.key !== key)) html += `<p style="margin-top:16px"><button class="btn2" data-goday="${off}">Afficher la journée du ${esc(longDate(date))}</button></p>`;
      else if (off === undefined && !hist.length) html += `<div class="empty">Aucun pronostic enregistré pour le ${esc(longDate(date))}.</div>`;
    }
    if (!found && !key) html += `<div class="empty">Rien trouvé pour « ${esc(state.q)} ». Essayez un nom d’équipe, de joueur, une compétition ou une date (7/11, samedi, hier).</div>`;
    return html + '</div>';
  }

  /* ---------- Réglages ---------- */
  async function renderSettings() {
    const S = await App.engine.settings();
    const saved = S.raw.comps || {};
    const box = (sp, c) => {
      const on = saved[sp + ':' + c.id] !== undefined ? saved[sp + ':' + c.id] : c.on;
      return `<label><input type="checkbox" data-comp="${sp}:${c.id}" ${on ? 'checked' : ''}> ${esc(c.name)}${c.country ? ` <span class="muted">${esc(c.country)}</span>` : ''}</label>`;
    };
    return `<div class="settings">
      <fieldset><legend>Football</legend>${App.config.soccer.map(c => box('soccer', c)).join('')}</fieldset>
      <fieldset><legend>Tennis</legend>${App.config.tennis.map(c => box('tennis', c)).join('')}</fieldset>
      <fieldset><legend>Basket</legend>${App.config.basket.map(c => box('basket', c)).join('')}
        <div class="muted" style="margin-top:6px">Euroligue et EuroCup : API officielle publique (scores finaux seulement, donc pas de paris à la mi-temps). La Betclic Élite n'est pas couverte.</div></fieldset>
${App.compte.html()}
<fieldset style=""><legend>Mes données</legend><p class="muted" style="margin:0 0 8px">Votre historique, vos paris « Joué » et vos réglages sont synchronisés avec votre compte. Vous pouvez aussi en garder une copie dans un fichier.</p>
      <button class="btn2" data-bk="save">Sauvegarder mes données</button> <label class="btn2" style="cursor:pointer">Restaurer une sauvegarde<input type="file" accept=".json,application/json" data-bk="load" hidden></label> <span id="bkmsg" class="muted"></span></fieldset>
      <fieldset><legend>Partager l’app</legend>
        <div class="share"><img src="icons/qr.svg?v=3" alt="QR code de l’adresse de L’Analyste" width="168" height="168">
          <div><p>Votre ami scanne ce code avec l’appareil photo de son téléphone : l’app s’ouvre. Il peut ensuite l’ajouter à son écran d’accueil (menu du navigateur → « Ajouter à l’écran d’accueil »).</p>
          <p class="muted">Adresse : <b>analyste.igo-famille-relais.workers.dev</b> (il se connecte avec l’identifiant et le mot de passe que vous lui créez dans Réglages &gt; Mon compte)<br>Il voit les mêmes analyses que vous. Ses paris « Joué », son portefeuille et ses réglages sont synchronisés sur son propre compte, sur tous ses appareils.</p>
          <button class="pill" data-share>Envoyer le lien…</button></div></div>
      </fieldset>
      <fieldset><legend>Sélection</legend>
        <div class="muted" style="margin-bottom:6px">Un seul pari par match dans la sélection ; le deuxième avis est proposé dans l’analyse du match.</div>
        <label style="width:auto">Cote juste minimale (en dessous, le pari est écarté)
          <select id="minOdd">${[1.15, 1.20, 1.25, 1.30, 1.40, 1.50].map(n => `<option value="${n}" ${n === S.minOdd ? 'selected' : ''}>${t.num(n, 2)}</option>`).join('')}</select></label>
        <div class="muted" style="margin-top:4px">Winamax propose des cotes dès 1,01 - 1,03 sur les grands favoris. Montez ce réglage pour voir moins de paris à toute petite cote dans le top 100.</div>
      </fieldset>
      <fieldset><legend>Martingale</legend>
        <div class="muted" style="margin-bottom:6px">Compte « Martingale » du Portefeuille : objectif +1 % par jour, en commençant par le pari le plus tôt de la journée (confiance haute).</div>
        <label style="width:auto">Cote minimum
          <select data-mart="min">${[1.15, 1.20, 1.25, 1.30, 1.35, 1.40, 1.50, 1.60, 1.70, 1.80, 2].map(n => `<option value="${n}" ${n === S.mart.min ? 'selected' : ''}>${t.num(n, 2)}</option>`).join('')}</select></label>
        <label style="width:auto">Cote maximum
          <select data-mart="max">${[1.50, 1.60, 1.80, 2, 2.25, 2.50, 3, 4, 5, 99].map(n => `<option value="${n}" ${n === S.mart.max ? 'selected' : ''}>${n === 99 ? 'Pas de maximum' : t.num(n, 2)}</option>`).join('')}</select></label>
        <label style="width:auto">Nombre de paris au plus par jour
          <select data-mart="n">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option value="${n}" ${n === S.mart.n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <div class="muted" style="margin-top:4px">Les cotes s’appliquent aux paris gardés à partir de la prochaine analyse ; le nombre de paris recalcule tout le compte. Une cote basse rend les mises de rattrapage très grosses.</div>
      </fieldset>
      <fieldset><legend>Ma martingale</legend>
        <div class="muted" style="margin-bottom:6px">Compte « Ma martingale » du Portefeuille : tes propres paris, l’app calcule la mise pour atteindre l’objectif du jour.</div>
        <label style="width:auto">Gain visé par jour
          <select data-mm="goal">${[0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map(n => `<option value="${n}" ${n === S.mm.goal ? 'selected' : ''}>+${t.num(n, 1)} % du solde</option>`).join('')}</select></label>
        <label style="width:auto">Nombre de paris au plus par jour
          <select data-mm="n">${[1, 2, 3, 4, 5, 6, 7, 8, 10].map(n => `<option value="${n}" ${n === S.mm.n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label style="width:auto">Pertes des jours précédents
          <select data-mm="carry"><option value="1" ${S.mm.carry ? 'selected' : ''}>rattrapées les jours suivants</option><option value="0" ${S.mm.carry ? '' : 'selected'}>oubliées chaque soir</option></select></label>
        <label style="width:auto">Mise maximum
          <select data-mm="max">${[100, 50, 30, 20, 10, 5].map(n => `<option value="${n}" ${n === S.mm.max ? 'selected' : ''}>${n === 100 ? 'tout le solde' : `${n} % du solde du matin`}</option>`).join('')}</select></label>
        <div class="muted" style="margin-top:4px">Ces réglages recalculent tout le compte « Ma martingale », jours passés compris (sauf les paris où tu as indiqué ta mise). Un gain visé élevé ou le rattrapage des pertes rendent les mises vite très grosses.</div>
      </fieldset>
      ${App.suivi && App.suivi.admin() ? `<fieldset class="suivi-admin" style="grid-column:1/-1"><legend>Suivi de l’app (visible par l’administrateur seulement)</legend><div id="suivi-admin" class="muted">Chargement du suivi (santé des sources, journal des erreurs)…</div></fieldset>` : ''}
      <fieldset><legend>Winamax</legend>
        <div>L’app ne garde que les compétitions et les types de paris proposés par Winamax (liste du 8 novembre, fichier winamax.json). Les grands championnats suivis en détail sont toujours gardés.</div>
        ${state.result && (state.result.horsWinamax || []).length ? `<div class="muted" style="margin-top:8px">Écartées pour ce jour (pas sur Winamax) : ${state.result.horsWinamax.map(esc).join(' · ')}</div><div class="muted" style="margin-top:6px">Une compétition proposée par Winamax se trouve dans cette liste ? Dites-le, elle sera ajoutée.</div>` : ''}
      </fieldset>
      <fieldset><legend>Sources</legend>
        <div class="muted" style="line-height:1.6">
          Résultats, calendriers, effectifs et cotes du jour : ESPN (public).<br>
          xG, arbitres (Angleterre, Écosse) et cotes moyennes des bookmakers : football-data.co.uk.<br>
          Anciens clubs des joueurs et bilan contre eux : jeu de données Transfermarkt sur GitHub (arrêté au 6 juillet 2026, complété par les effectifs ESPN).<br>
          Ces deux dernières sources demandent d'ouvrir l'app avec <strong>Lancer.bat</strong>.
        </div>
      </fieldset>
      <fieldset><legend>Données</legend>
        <div class="muted" style="margin-bottom:8px">La première analyse télécharge plusieurs saisons d'historique (quelques minutes). Les suivantes sont bien plus rapides.</div>
        <button class="btn2" id="clearCache">Vider le cache des données</button> <span class="muted">(l'historique de vos pronostics est conservé)</span>
      </fieldset>
    </div>`;
  }

  /* ---------- Accueil : tableau de bord du jour ---------- */
  const initials = s => String(s || '?').split(/[\s-]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3).toUpperCase();
  // grand écusson en fond du pari phare (drapeau pour le tennis)
  const logoUrl = (x, side) => !x ? '' : x.players ? ((x.players[side] || {}).flag || '') : ((side ? x.a : x.h) || {}).logo || '';
  function heroBg(x) {
    const l = logoUrl(x, 0), r = logoUrl(x, 1);
    const n = side => x && !x.players ? ((side ? x.a : x.h) || {}).name || '' : '';
    return l || r ? `<div class="hbg" aria-hidden="true">${l ? `<img class="l" src="${esc(l)}" data-n="${esc(n(0))}" alt="">` : ''}${r ? `<img class="r" src="${esc(r)}" data-n="${esc(n(1))}" alt="">` : ''}</div>` : '';
  }
  /* Écusson haute définition (512 px, TheSportsDB) pour le grand fond du pari phare : les logos de la source des matchs sont trop petits
     et se pixélisent quand on les agrandit. Le nom doit correspondre exactement (sinon on garde le petit logo, légèrement adouci). */
  const nk = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(fc|cf|cd|ud|sc|sd|ac|as|cp|club|de|the)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  async function badgeFor(name) {
    const key = 'badge3:' + name;
    try { const c = localStorage.getItem(key); if (c !== null) return c; } catch (e) { /* pas de stockage */ }
    const base = name.replace(/ \(F\)$| W$/, '');
    const tries = [base, ...(/ II$/.test(base) ? [base.replace(/ II$/, ' B')] : / B$/.test(base) ? [base.replace(/ B$/, ' II')] : [])];
    let url = '', ok = true;
    for (const q of tries) {
      try {
        const j = await (await fetch('https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=' + encodeURIComponent(q))).json();
        const t = (j.teams || []).find(t => t.strBadge && nk(t.strTeam) === nk(q));
        if (t) { url = t.strBadge; break; }
      } catch (e) { ok = false; }
    }
    if (ok) try { localStorage.setItem(key, url); } catch (e) { /* tant pis */ }
    return url;
  }
  function upgradeBadges() {
    document.querySelectorAll('.hbg img[data-n]:not([data-done])').forEach(im => {
      im.dataset.done = '1';
      const n = im.dataset.n; if (!n) return;
      badgeFor(n).then(u => { if (u && im.isConnected) { const t = new Image(); t.onload = () => { im.src = u; im.classList.add('hq'); }; t.src = u; } }).catch(() => {});
    });
  }
  function crestOf(x, side) {
    if (!x) return '<div class="crest txt">?</div>';
    if (x.sp === 'tennis' && x.players) {
      const p = x.players[side] || {};
      return p.flag ? `<div class="crest flag"><img src="${esc(p.flag)}" alt=""></div>` : `<div class="crest txt">${esc(initials(p.name))}</div>`;
    }
    const s = (side ? x.a : x.h) || {};
    return s.logo ? `<div class="crest"><img src="${esc(s.logo)}" alt="" loading="lazy"></div>` : `<div class="crest txt">${esc(initials(s.short || s.name))}</div>`;
  }
  const nameOf = (x, side) => !x ? '' : x.sp === 'tennis' && x.players ? (x.players[side] || {}).name || '' : ((side ? x.a : x.h) || {}).short || '';
  const bigRing = p => { const c = 2 * Math.PI * 52; return `<svg class="ring" viewBox="0 0 120 120"><circle class="bgc" cx="60" cy="60" r="52" fill="none" stroke-width="8"/>
    <circle class="fg" cx="60" cy="60" r="52" fill="none" stroke-width="8" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${c.toFixed(1)}" data-off="${(c * (1 - p)).toFixed(1)}" transform="rotate(-90 60 60)"/>
    <text class="v num" x="60" y="66" text-anchor="middle" data-countp="${Math.round(p * 100)}">${Math.round(p * 100)} %</text><text class="l" x="60" y="84" text-anchor="middle">FIABILITÉ</text></svg>`; };
  const miniRing = p => { const c = 2 * Math.PI * 19; return `<svg class="mring" viewBox="0 0 48 48"><circle class="bgc" cx="24" cy="24" r="19" fill="none" stroke-width="4"/>
    <circle class="fg" cx="24" cy="24" r="19" fill="none" stroke-width="4" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}" transform="rotate(-90 24 24)"/><text x="24" y="29" text-anchor="middle">${Math.round(p * 100)}</text></svg>`; };
  const untilTxt = ts => { const m = Math.round((ts - Date.now()) / 60000); return m <= 0 ? 'commencé' : m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
  const shortWhy = s => { if (!s) return ''; const parts = s.match(/[^.!?]+[.!?]+/g) || [s]; let out = ''; for (const x of parts) { if ((out + x).length > 330 && out) break; out += x; } return out.trim(); };
  function betCard(b, i) {
    const x = b.a && b.a.match, on = state.played.has(b.id);
    return `<article class="card bc fade" style="animation-delay:${(0.15 + i * 0.04).toFixed(2)}s" data-openbet="${esc(b.id)}">
      ${betAlert(b) ? '<div class="alchip">Alerte compo : à vérifier</div>' : ''}<div class="r1"><span class="rank">${i != null ? i + 2 : b.rank || ''}</span><span class="spb">${esc(SP[b.sport] || b.sport)}</span><span class="c">${esc(App.fr.comp(b.comp))}</span><span class="tm num">${timeHtml(b)}</span></div>
      <div class="mt2">${crestOf(x, 0)}<span class="nm">${esc(nameOf(x, 0))}</span><span class="x">–</span>${crestOf(x, 1)}<span class="nm">${esc(nameOf(x, 1))}</span></div>
      <div class="r3"><div class="pk">${esc(App.fr.label(b.label))}</div>${tvChip(b.a)}${miniRing(b.p)}</div>
      <div class="r4">Cote mini <span class="chip num">${t.odd(b.p)}</span>${wxChip(b)}<button class="pill ${on ? 'on' : ''}" data-play="${esc(b.id)}"><i>${on ? '✓' : ''}</i>${on ? 'Joué' : 'Je le joue'}</button></div>
    </article>`;
  }
  function sparkSvg(curve) {
    if (!curve || curve.length < 2) return '';
    const xs = curve.map(c => c[0]), ys = curve.map(c => c[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys, APP_START), y1 = Math.max(...ys, APP_START), dy = (y1 - y0) || 1;
    const P = ([x, y]) => `${((x - x0) / ((x1 - x0) || 1) * 300).toFixed(1)} ${(8 + (1 - (y - y0) / dy) * 64).toFixed(1)}`;
    const line = curve.map(P).join(' L'), base = (8 + (1 - (APP_START - y0) / dy) * 64).toFixed(1), last = P(curve[curve.length - 1]).split(' ');
    return `<svg class="wchart" viewBox="0 0 300 80" preserveAspectRatio="none"><defs><linearGradient id="wg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2fbf71" stop-opacity=".28"/><stop offset="1" stop-color="#2fbf71" stop-opacity="0"/></linearGradient></defs>
      <line x1="0" x2="300" y1="${base}" y2="${base}" stroke="#252a30" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
      <path d="M${line} L300 80 L0 80Z" fill="url(#wg)"/><path d="M${line}" fill="none" stroke="#2fbf71" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="#2fbf71"/></svg>`;
  }
  async function renderHome() {
    const r = state.result, now = Date.now();
    const raw = await App.db.all('history');
    raw.forEach(([k, v]) => { v._k = k; });
    const entries = raw.map(([, v]) => v), bets = entries.filter(v => v.type === 'B');
    const yk = d.window(-1).key, inY = v => v.day === yk && !v.extra;
    const yd = bets.filter(v => inY(v) && isDone(v));
    const y10 = yd.filter(v => v.bet.rank <= 10).sort((a, b) => a.bet.rank - b.bet.rank);
    const yc = entries.filter(v => v.type === 'C' && v.kind !== 'hard' && inY(v) && isDone(v));
    const yh = entries.filter(v => v.type === 'C' && v.kind === 'hard' && inY(v) && isDone(v));
    const w = appWallet(bets);
    const doneW = w.rows.filter(x => x.v.result === 'won' || x.v.result === 'lost'), wonW = doneW.filter(x => x.v.result === 'won').length;
    const dayHead = '';
    const kpis = `<section class="hkpis pan">
      <div class="card hk fade" data-gohist="yday" style="animation-delay:.06s"><div class="l">Bilan d’hier</div>${yd.length ? `<div class="v num"><span data-count="${Math.round(rateOf(yd) * 100)}">${Math.round(rateOf(yd) * 100)}</span> %</div><div class="s"><span class="res-won">${wonN(yd)}</span> gagnés sur ${yd.length} · annoncé ${t.pct(expOf(yd))}</div>` : '<div class="v">–</div><div class="s">pas encore vérifié</div>'}</div>
      <div class="card hk fade" data-gohist="yday" style="animation-delay:.1s"><div class="l">Top 10 d’hier</div>${y10.length ? `<div class="v num">${wonN(y10)}/${y10.length}</div><div class="dots">${y10.map(v => `<i class="${v.result === 'lost' ? 'l' : ''}" title="${esc(App.fr.label(v.bet.label))}"></i>`).join('')}</div>` : '<div class="v">–</div>'}</div>
      <div class="card hk fade" data-gohist="yday" style="animation-delay:.14s"><div class="l">Combinés d’hier</div>${yc.length ? `<div class="v num">${wonN(yc)}/${yc.length}</div>` : '<div class="v">–</div>'}<div class="s">${yh.length ? `grosses cotes : ${wonN(yh)}/${yh.length}` : ''}</div></div>
    </section>`;
    if (!r) {
      return `<div class="home"><div class="hcol"><section class="card hero fade"><div><div class="tag">${state.day ? (state.day > 0 ? 'Demain' : 'Test à l’aveugle') : 'Aujourd’hui'}</div>
        <div class="hbet"><small>Pas encore d’analyse</small>${state.day < 0 ? 'Rejouez une journée passée' : 'Lancez l’analyse du jour'}</div>
        <p class="why">${state.day < 0 ? 'L’app se place au matin de ce jour-là, fait sa sélection avec uniquement les données connues à ce moment, puis la compare aux vrais résultats.' : 'L’analyse se fait toute seule chaque nuit. Si elle n’est pas encore là, cliquez sur Analyser : l’app étudie les matchs de foot, tennis et basket (quelques minutes la première fois).'}</p>
        <div class="hacts"><button class="btn go" data-run>Analyser</button></div></div></section>${kpis}</div></div>`;
    }
    // pari phare : jamais un pari à petite cote (moins de 1,40, cote Winamax relevée sinon cote juste)
    const bigOdd = b => { const v = App.valeur.evaluate(b); return (v && v.status === 'ok' && v.odd ? v.odd : 1 / b.p) >= 1.40 - 1e-9; };
    const upAll = r.top.filter(b => b.ts > now);
    const up = [...new Set([...r.top, ...(r.all || [])])].filter(b => b.ts > now && !((App.compo.alerteDu && App.compo.alerteDu(b)) || {}).grave && 1 / b.p >= 1.40 - 1e-9 && 1 / b.p >= App.config.settings.minOdd - 0.005 && bigOdd(b))
      .map(b => { b.score = selScore(b); return b; }).sort((a, b) => b.score - a.score);
    const hero = up[0];
    let heroHtml;
    if (!hero && upAll.length) {
      heroHtml = `<section class="card hero fade"><div><div class="tag">Sélection du jour</div><div class="hbet"><small>Pas de pari phare</small>Aucun pari principal à venir</div>
        <p class="why">Les ${upAll.length} paris à venir de la sélection ont une cote de moins de 1,40 : ils restent visibles dans la Sélection, rubrique « Paris à petite cote », mais ne sont pas mis en avant.</p>
        <div class="hacts"><button class="btn go" data-gotab="top">Voir la sélection</button></div></div></section>`;
    } else if (hero) {
      const x = hero.a && hero.a.match, on = state.played.has(hero.id);
      const wxi = App.cotes.info(hero);
      heroHtml = `<section class="hero2 pan fade"><div class="hl">
        <div class="tag">Pari phare ${upAll.length < r.top.length ? 'à venir' : 'du jour'}</div>
        <div class="hteams" data-openbet="${esc(hero.id)}" title="Voir l’analyse du match"><div class="hteam">${crestOf(x, 0)}${esc(nameOf(x, 0))}</div><span class="vs">contre</span><div class="hteam">${crestOf(x, 1)}${esc(nameOf(x, 1))}</div></div>
        <div class="meta"><span>${esc(SP[hero.sport] || '')} · <b>${esc(App.fr.comp(hero.comp))}</b></span><span>${hero.sport === 'tennis' ? 'Vers' : 'Début à'} <b class="num">${hmJ(hero.ts)}</b>${scoreSlot(hero)}</span><span>Confiance <b>${confTxt(hero.conf).toLowerCase()}</b></span></div>
        <div class="hbet"><small>Le pari</small>${esc(App.fr.label(hero.label))}</div>${hero.adj ? `<div class="alchip" style="background:var(--soft-g);color:var(--gold);border-color:transparent">Compo officielle prise en compte : ${t.pct(hero.adj.p0)} → ${t.pct(hero.p)}</div>` : ''}${matchAlert(hero) ? `<div class="alchip">Alerte compo sur ce match${betAlert(hero) ? ' : ce pari est concerné' : ''}</div>` : ''}
        <div class="factrow"><div class="rwheel">${bigRing(hero.p)}</div><div class="facts">
          <div><div class="l">Cote minimum</div><div class="v num">${t.odd(hero.p)}</div><div class="s">en dessous, passer</div></div>
          ${wxi ? `<div><div class="l">Winamax</div><div class="v num" style="color:var(--gold)">${t.num(wxi.odd, 2)}</div><div class="s">cote relevée</div></div>` : ''}</div></div>
        <div class="hacts"><button class="btn go ${on ? 'on' : ''}" data-play="${esc(hero.id)}">${on ? '✓ Joué' : 'Je le joue'}</button><button class="btn ghost" data-openbet="${esc(hero.id)}">L’analyse complète</button><span class="count">Début dans <b data-cd="${hero.ts}">${untilTxt(hero.ts)}</b></span></div>
      </div><div class="hr2"><p class="why">${esc(shortWhy(App.why(hero)))}</p>${tvChip(hero.a, true)}</div></section>`;
    } else {
      heroHtml = `<section class="card hero fade"><div><div class="tag">Sélection du jour</div><div class="hbet"><small>Tous les matchs ont commencé</small>Suivez-les en direct</div>
        <p class="why">Les ${r.top.length} paris de la sélection sont en cours ou terminés. Les résultats arrivent au fil de la journée, et le bilan complet sera prêt demain matin.</p>
        <div class="hacts"><button class="btn go" data-gotab="live">En direct</button><button class="btn ghost" data-gohist="today">Bilan du jour</button></div></div></section>`;
    }
    const cards = onePerMatch(up).filter(b => b !== hero && !((b.ref && hero && hero.ref) && b.ref.id === hero.ref.id)).slice(0, 12);
    const hrow = b => { const x = b.a && b.a.match, on = state.played.has(b.id);
      return `<tr class="hrw" data-openbet="${esc(b.id)}"><td class="pl"><button class="mk ${on ? 'on' : ''}" data-play="${esc(b.id)}" title="${on ? 'Joué : cliquer pour retirer' : 'Je le joue'}">✓</button></td>
        <td class="tm num">${timeHtml(b)}</td><td class="mtd"><div class="mt">${crestOf(x, 0)}${crestOf(x, 1)}<span>${esc(nameOf(x, 0))} – ${esc(nameOf(x, 1))}</span></div><div class="cmp"><i class="sdot s-${esc(b.sport)}"></i>${esc(SP[b.sport] || '')} · ${esc(App.fr.comp(b.comp))}</div></td>
        <td class="btd">${esc(App.fr.label(b.label))}${tvChip(b.a)}</td><td class="rel">${miniRing(b.p)}</td>
        <td class="r otd num">${t.odd(b.p)}</td><td class="r wxd">${wxChip(b)}</td></tr>`; };
    const listHtml = cards.length ? `<div class="sh"><h2>La sélection</h2><span class="sub">${up.length} paris pas encore commencés · ${r.analyses.length} matchs analysés</span><a data-gotab="top">Tout voir ›</a></div>
      <table class="hlt"><thead><tr><th></th><th>Heure</th><th>Match</th><th>Pari</th><th>Fiabilité</th><th class="r">Cote min.</th><th class="r">Winamax</th></tr></thead><tbody>${cards.map(hrow).join('')}</tbody></table>` : '';
    // colonne de droite
    const lb = liveBets(r), inPlay = lb.filter(b => state.live[b.id]?.st === 'in');
    const liveCount = new Set(inPlay.map(b => matchKey(b.ref))).size;
    const lv = inPlay[0] || lb.filter(b => !(state.live[b.id] || {}).result).sort((a, b) => b.ts - a.ts)[0];
    let liveHtml;
    if (lv) {
      // carte « En direct » qui tourne entre les matchs en cours (un clic ouvre l'analyse du match affiché)
      const seenM = new Set(), oneM = l => l.filter(b => { const k = (b.a && b.a.match && b.a.match.id) || b.matchName; if (seenM.has(k)) return false; seenM.add(k); return true; });
      const slides = inPlay.length ? oneM([...inPlay].sort((a, b) => state.played.has(b.id) - state.played.has(a.id))).slice(0, 12) : [lv];
      const cur = (state.liveIdx || 0) % slides.length;
      const slide = (b, i) => {
        const l = state.live[b.id] || {}, x = b.a && b.a.match;
        const st = l.result ? `<span class="res-${l.result}">${RES[l.result]}</span>` : l.met ? MET : l.st === 'in' ? '<span style="color:var(--live)">en cours</span>' : '<span>bientôt</span>';
        return `<div class="lslide${i === cur ? ' on' : ''}" data-openbet="${esc(b.id)}" title="Voir l’analyse du match"><div class="lcomp">${esc(App.fr.comp(b.comp))} ${tvChip(b.a)}</div>
          <div class="lm"><div class="t">${crestOf(x, 0)}${esc(nameOf(x, 0))}</div><div class="score num">${esc(l.score || '–')}<small>${esc(l.st === 'in' ? l.detail || '' : '')}</small></div><div class="t">${crestOf(x, 1)}${esc(nameOf(x, 1))}</div></div>
          <div class="lpick"><span>${esc(App.fr.label(b.label))} · <b>${t.pct(b.p)}</b></span>${st}</div></div>`;
      };
      liveHtml = `<section class="card lcard fade"><div class="cardh">${inPlay.length ? '<span class="pulse"></span>' : ''}En direct${slides.length > 1 ? `<span class="r ldots">${slides.map((_, i) => `<i data-ldot="${i}" class="${i === cur ? 'on' : ''}"></i>`).join('')}</span>` : ''}</div>
        <div class="lslides">${slides.map(slide).join('')}</div>
        ${liveCount > 1 ? `<a class="lmore" data-gotab="live">Les ${liveCount} matchs en cours ›</a>` : ''}</section>`;
    } else {
      const nx = [...up].sort((a, b) => a.ts - b.ts)[0];
      liveHtml = `<section class="card lcard fade"><div class="cardh">En direct</div><p style="color:var(--muted);margin:10px 0 0;font-size:14px">Aucun match de la sélection en cours.${nx ? `<br>Prochain : <b style="color:var(--text)">${esc(App.fr.label(nx.matchName))}</b> à ${hmJ(nx.ts)}.` : ''}</p></section>`;
    }
    const H = (r.combos && r.combos.hard) || [];
    const hc = H.find(c => c.target === 5 && c.style !== 'courte') || H[0];
    const comboHtml = hc ? `<section class="card ccard fade" data-gotab="combos" style="animation-delay:.08s"><div class="cardh" style="color:var(--accent)">Grosse cote du jour</div>
      <div class="cbig"><b class="num">${t.num(1 / hc.p, 2)}</b><span>${hc.legs.length} paris · ${hc.style === 'courte' ? 'version courte' : 'version sûre'}<br>passe environ ${Math.max(1, Math.round(hc.p * 10))} fois sur 10</span></div>
      <div class="legs2">${hc.legs.slice(0, 4).map(l => `<div class="leg" data-openbet="${esc(l.id)}" title="Voir l’analyse de ce pari"><span class="spb">${esc(SP[l.sport] || '')}</span><span>${esc(App.fr.label(l.label))}</span><em>${t.pct(l.p)}</em></div>`).join('')}</div>
      ${hc.legs.length > 4 ? `<div class="more2">+ ${hc.legs.length - 4} autres paris · <span style="color:var(--accent)">voir le combiné</span></div>` : ''}</section>` : '';
    const soon = [...up].sort((a, b) => a.ts - b.ts).slice(0, 5);
    const soonHtml = soon.length ? `<section class="card soon fade" style="animation-delay:.2s"><div class="cardh">Ça commence bientôt</div>
      ${soon.map(b => `<div class="it" data-openbet="${esc(b.id)}"><span class="h num">${hmJ(b.ts)}</span><span>${esc(App.fr.label(b.matchName))}${tvChip(b.a) ? `<br>${tvChip(b.a)}` : ''}</span><em>${t.pct(b.p)}</em></div>`).join('')}</section>` : '';
    // 3e colonne (grands écrans) : mes paris du jour, buteurs du jour, actualité des matchs
    // paris joués du jour : ceux de la sélection, plus ceux de « Mon compte » (mes pronos, canaux, paris hors sélection)
    const mine = r.top.filter(b => state.played.has(b.id));
    const ids = new Set(mine.map(b => b.id));
    (await App.db.all('history')).forEach(([, v]) => { if (v.type === 'B' && !v.legs && v.played && v.bet && v.day === r.W.key) { const id = v.bet.id.replace(/^mm:/, ''); if (!ids.has(id)) { ids.add(id); mine.push({ ...v.bet, id, own: v }); } } });
    mine.sort((a, b) => a.ts - b.ts);
    const mineHtml = `<section class="card x3 fade" style="animation-delay:.1s"><div class="cardh">Mes paris du jour</div>${mine.length ? mine.map(b => {
      const res = b.own && b.own.result, l = res ? { result: res } : state.live[b.id] || {}, st = l.result ? `<em class="res-${l.result}">${RES[l.result] || l.result}</em>` : l.met ? `<em>${MET}</em>` : l.st === 'in' ? `<em style="color:var(--live)">${esc(l.score || 'en cours')}</em>` : `<em>${hmJ(b.ts)}</em>`;
      return `<div class="it" data-openbet="${esc(b.id)}"><span><b>${esc(App.fr.label(b.matchName))}</b><small>${esc(App.fr.label(b.label))}${b.own ? ` · ${b.own.src === 'perso' ? 'Mon prono' : esc(b.own.canal || 'Mon compte')}${b.wx ? ` · cote ${t.num(b.wx, 2)}` : ''}` : ` · ${t.pct(b.p)}`}</small>${b.a ? tvChip(b.a) : ''}</span>${st}</div>`; }).join('')
      : '<p class="x3e">Cochez « Je le joue » sur un pari : il sera suivi ici en direct.</p>'}</section>`;
    const seenS = new Set();
    const sc = [...r.top, ...r.all].filter(b => b.group === 'Buteur' && b.ts > now && !seenS.has(b.id) && seenS.add(b.id)).sort((a, b) => b.p - a.p).slice(0, 5);
    const scHtml = sc.length ? `<section class="card x3 fade" style="animation-delay:.16s"><div class="cardh">Buteurs du jour<a class="r" data-gotab="scorers">Tout voir ›</a></div>${sc.map(b => `<div class="it" data-openbet="${esc(b.id)}"><span class="itf">${face(b.settle && b.settle.pid, b.settle && b.settle.pn)}<span><b>${esc((b.settle && b.settle.pn) || b.label)}</b><small>${esc(App.fr.label(b.matchName))} · ${hmJ(b.ts)}${scoreSlot(b)}</small></span></span><em>${t.pct(b.p)}<small>cote ${t.odd(b.p)}</small></em></div>`).join('')}</section>` : '';
    const news = r.analyses.filter(a => a.compo && a.match.ts > now - 2 * 3600000 && a.compo.why.length).sort((a, b) => a.match.ts - b.match.ts).slice(0, 6);
    const actuSrc = (() => { try { return localStorage.getItem('actu-src') || 'match'; } catch (e) { return 'match'; } })();
    const actuTog = `<span class="actog"><button data-actu="match" class="${actuSrc === 'match' ? 'on' : ''}">Matchs du jour</button><button data-actu="club" class="${actuSrc === 'club' ? 'on' : ''}">Mon club</button></span>`;
    const newsHtml = `<section class="card x3 fade actu"><div class="cardh">Actualité${actuTog}</div>${actuSrc === 'club' ? '<div id="clubnews"><p class="x3e">Chargement…</p></div>'
      : news.length ? news.map(a => `<div class="it" data-shmatch="m${esc(a.match.id)}"><span><b>${esc(pseudoA(a).matchName)}</b><small>${esc(a.compo.why[0].slice(0, 110))}${a.compo.why[0].length > 110 ? '…' : ''}</small></span><em class="${a.compo.src === 'actu' ? 'ia' : ''}">${a.compo.src === 'actu' ? 'IA' : 'compo'}</em></div>`).join('')
      : '<p class="x3e">Pas encore d’actualité sur les matchs du jour (compos, absents).</p>'}</section>`;
    const wide = matchMedia('(min-width: 1700px)').matches; // 3e colonne visible : « Mon club » y va
    return `<div class="h3wrap">${homeAlerts(r)}${dayHead}<div class="h3main">
      <div class="h3grid">${heroHtml}<aside class="h3side">${liveHtml}${mineHtml}</aside></div>
      ${(mv => mv ? `<section class="pan moves-home">${mv}</section>` : '')(movesHtml(r))}
      ${listHtml ? `<section class="pan psel">${listHtml}</section>` : ''}${kpis}
      <div class="h3side home-sections">${comboHtml}${scHtml}${soonHtml}${newsHtml}</div>
      <div class="h3side home-club">${App.club.html()}</div>
    </div></div>`;
  }
  // animations de l'accueil : anneau qui se remplit, chiffres qui défilent
  function animateHome() {
    requestAnimationFrame(() => view.querySelectorAll('.ring .fg[data-off]').forEach(c => { c.style.strokeDashoffset = c.dataset.off; }));
    view.querySelectorAll('[data-count], [data-countp]').forEach(n => {
      const target = +(n.dataset.count || n.dataset.countp), dec = +(n.dataset.dec || 0), suf = n.dataset.countp ? ' %' : '', s0 = performance.now();
      const st = tm => { const k = Math.min(1, (tm - s0) / 1100), e = 1 - Math.pow(1 - k, 3); n.textContent = t.num(target * e, dec) + suf; if (k < 1) requestAnimationFrame(st); };
      requestAnimationFrame(st);
    });
  }
  setInterval(() => document.querySelectorAll('[data-cd]').forEach(el => { el.textContent = untilTxt(+el.dataset.cd); }), 30000);
  async function renderWallet() {
    const S0 = await App.engine.settings(); martCfg(S0.mart); mmCfg(S0.mm);
    const raw = await App.db.all('history');
    raw.forEach(([k, v]) => { v._k = k; });
    const bl = raw.map(([, v]) => v).filter(v => v.type === 'B'); return walletHtml(bl) + allInHtml(bl);
  }
  // pastille rouge « en direct » dans le menu
  function liveBadge() {
    const n = new Set(liveBets(state.result).filter(b => state.live[b.id]?.st === 'in').map(b => matchKey(b.ref))).size;
    document.querySelectorAll('[data-livebadge]').forEach(el => { el.hidden = !n; el.textContent = n; });
  }

  /* ---------- Buteurs du jour ---------- */
  function scorerTeam(b) {
    const x = b.a && b.a.match, sc = (b.a && b.a.scorers || []).find(s => s.name === b.settle.pn);
    if (!x || !x.h) return { side: 0, team: '', opp: '' };
    const side = sc && sc.team === x.a.short ? 1 : 0;
    return { side, team: side ? x.a.short : x.h.short, opp: side ? x.h.short : x.a.short, sc };
  }
  function renderScorers() {
    const r = state.result, now = Date.now(), seen = new Set();
    const list = [...r.top, ...r.all].filter(b => b.group === 'Buteur' && b.settle && b.settle.k === 'scorer' && !seen.has(b.id) && seen.add(b.id))
      .sort((a, b) => (a.ts <= now) - (b.ts <= now) || b.p - a.p);
    // chance d'être décisif (but OU passe) : moyenne du modèle buts + passes (fiche du joueur) et de la courbe mesurée sur 753 pronos réels
    const pd = b => { const c = App.engine.pDecisif(b.p); return b.prof && b.prof.pd != null ? Math.min(0.85, 0.5 * b.prof.pd + 0.5 * c) : c; };
    const intro = `<div class="sh" style="margin-bottom:6px"><h2>Décisifs du jour</h2><span class="sub">${list.length} joueur${list.length > 1 ? 's' : ''} analysé${list.length > 1 ? 's' : ''}</span></div>
      <p class="why"><b>Décisif</b> = le joueur marque OU fait une passe décisive, en temps réglementaire (règlement Winamax : prolongations et tirs au but exclus ; pari remboursé s’il ne joue pas). La mention <b>⚽ Buteur</b> donne sa chance de marquer lui-même. Chances mesurées sur 753 pronos réels de buteurs (10 au 24/11) : un joueur est décisif environ 1,3 fois plus souvent qu’il ne marque.</p>
      <p class="why"><b>À savoir</b>Un buteur marque rarement plus d’une fois sur deux, même le meilleur attaquant : ces paris ont des cotes plus hautes (souvent 1,8 à 3) mais sont bien plus risqués que la sélection. À jouer petit, et seulement si Winamax propose au moins la cote mini. Si le joueur ne joue pas, Winamax rembourse en général le pari ; s’il entre en cours de match, le pari compte.</p>`;
    if (!list.length) return intro + `<div class="empty">Aucun pari buteur pour cette journée : ${r.analyses.some(a => a.sport === 'soccer') ? 'les matchs de foot du jour sont dans des championnats où les buteurs ne sont pas suivis (féminines, divisions inférieures, coupes)' : 'pas de match de foot analysé'}. Les buteurs reviennent dès qu’un grand championnat joue (Ligue 1, Premier League, Liga, Serie A, Bundesliga…).</div>${nhlScorersHtml(r)}`;
    return intro + `<section class="bets">${list.slice(0, 60).map((b, i) => {
      const { side, team, opp } = scorerTeam(b), x = b.a.match, on = state.played.has(b.id), started = b.ts <= now;
      const st = b.lineup, lv = state.live[b.id] || (b.result === 'won' || b.result === 'lost' ? { st: 'post', g: b.result === 'won' ? [''] : [], result: b.result } : null); // test à l'aveugle : résultat connu sans minute
      let did = '';
      if (started) {
        const di = lv && lv.dec, sc = lv && lv.score ? ` · ${esc(lv.score)}` : '';
        const mins = a => a.length && a.some(Boolean) ? ` ${a.map(m => m + '′').join(', ')}` : '';
        const goal = di ? di.scored : (lv && lv.g) || [], ass = di ? di.assisted : [];
        const faits = [goal.length ? `⚽ But${mins(goal)}` : '', ass.length ? `🅰 Passe décisive${mins(ass)}` : ''].filter(Boolean).join(' · ');
        did = !lv || lv.st === 'na' ? '<span class="spb">résultat en cours de lecture…</span>'
          : faits ? `<span class="spb did won">✔ Décisif : ${faits}${sc}</span>`
          : di && di.played === false && lv.st === 'post' ? '<span class="spb did">N’a pas joué : pari remboursé</span>'
          : lv.st === 'post' ? `<span class="spb did lost">Pas décisif (ni but ni passe)${sc}</span>`
          : lv.st === 'in' ? `<span class="spb did live">Pas encore décisif · ${esc(lv.detail || 'en cours')}${sc}</span>` : '';
      }
      return `<article class="card bc ${started ? 'past' : ''}" data-sopen="${esc(b.id)}">
        <div class="r1"><span class="rank">${i + 1}</span><span class="c">${esc(App.fr.comp(b.comp))}</span><span class="tm num">${started ? 'commencé' : hmJ(b.ts)}${scoreSlot(b)}</span></div>
        <div class="mt2">${crestOf(x, side)}<span class="nm">${esc(team)}</span><span class="x">contre</span><span class="nm" style="color:var(--muted)">${esc(opp)}</span></div>
        <div class="r3"><div class="pk pkface">${face(b.settle.pid, b.settle.pn)}<div class="pkt">${esc(b.settle.pn)}<div style="font:500 12.5px var(--body);color:var(--muted);margin-top:3px">décisif : marque ou fait une passe décisive</div></div></div>${tvChip(b.a)}${miniRing(pd(b))}</div>
        ${b.prof ? `<div class="r1"><span class="spb" title="Statistiques de la saison de ce joueur (ESPN)">${esc(b.prof.pos || '')} · ${b.prof.apps} match${b.prof.apps > 1 ? 's' : ''} (${b.prof.start} titulaire${b.prof.start > 1 ? 's' : ''}) · ${b.prof.g} but${b.prof.g > 1 ? 's' : ''} · ${b.prof.a} passe${b.prof.a > 1 ? 's' : ''} décisive${b.prof.a > 1 ? 's' : ''} · ${b.prof.sot} tir${b.prof.sot > 1 ? 's' : ''} cadré${b.prof.sot > 1 ? 's' : ''} sur ${b.prof.sh}${b.prof.inj ? ` · ⚠ ${esc(b.prof.inj)}` : ''}</span></div>` : ''}
        <div class="r1"><span class="spb butmark" title="Chance de marquer lui-même (sans compter les passes) : la mention « buteur », cote Winamax de ce pari quand elle est connue">⚽ Buteur ${t.pct(b.p)}${App.cotes.odd(b) ? ` · Winamax ${t.num(App.cotes.odd(b), 2)}` : ''}</span></div>
        ${(b.notes || []).length || st ? `<div class="r1">${st ? `<span class="spb" style="color:${st === 'Titulaire' ? 'var(--win)' : 'var(--live)'}">${esc(st)}</span>` : ''}${(b.notes || []).map(n => `<span class="spb">${esc(n)}</span>`).join('')}</div>` : ''}
        ${did ? `<div class="r1">${did}</div>` : ''}
        <div class="r4">Cote mini décisif <span class="chip num">${t.odd(pd(b))}</span>${started ? '' : `<button class="pill ${on ? 'on' : ''}" data-play="${esc(b.id)}"><i>${on ? '✓' : ''}</i>${on ? 'Joué' : 'Je le joue'}</button>`}</div>
      </article>${state.open === b.id ? `<div class="card detail" style="grid-column:1/-1;padding:16px">${detailHtml(b.a, b.id)}</div>` : ''}`;
    }).join('')}</section>${nhlScorersHtml(r)}`;
  }
  // Hockey (NHL) : buteurs, points et tirs des joueurs, les plus probables d'abord
  function nhlScorersHtml(r) {
    const now = Date.now(), seen = new Set();
    const L = [...r.top, ...r.all].filter(b => b.settle && b.settle.k === 'nhlp' && !seen.has(b.id) && seen.add(b.id));
    if (!L.length) return '';
    const by = k => L.filter(b => b.settle.stat === k.stat && b.settle.min === k.min).sort((a, b) => (a.ts <= now) - (b.ts <= now) || b.p - a.p).slice(0, 12);
    const card = b => { const on = state.played.has(b.id), started = b.ts <= now, P = b.prof || {};
      return `<article class="card bc ${started ? 'past' : ''}" data-sopen="${esc(b.id)}">
        <div class="r1"><span class="spb">Hockey</span><span class="c">NHL</span><span class="tm num">${started ? 'commencé' : hmJ(b.ts)}${scoreSlot(b)}</span></div>
        <div class="r3"><div class="pk">${P.img ? `<img class="fimg ph" src="${esc(P.img)}" alt="" onerror="this.remove()">` : ''}${esc(b.settle.pn)}<div style="font:500 12.5px var(--body);color:var(--muted);margin-top:3px">${esc(App.fr.label(b.label).replace(b.settle.pn, '').replace(/^\s*:\s*/, '') || '')} · ${esc(b.matchName)}</div></div>${miniRing(b.p)}</div>
        <div class="r1"><span class="spb">${esc(P.pos || '')} · ${P.gp} matchs · ${P.g} buts · ${P.pts} points · ${P.sh} tirs · ${P.toi} min</span></div>
        <div class="r4">Cote mini <span class="chip num">${t.odd(b.p)}</span>${started ? '' : `<button class="pill ${on ? 'on' : ''}" data-play="${esc(b.id)}"><i>${on ? '✓' : ''}</i>${on ? 'Joué' : 'Je le joue'}</button>`}</div>
      </article>${state.open === b.id ? `<div class="card detail" style="grid-column:1/-1;padding:16px">${detailHtml(b.a, b.id)}</div>` : ''}`; };
    const blk = (title, k) => { const l = by(k); return l.length ? `<div class="sh" style="margin:18px 0 6px"><h2>${title}</h2><span class="sub">${l.length} joueurs · NHL</span></div><section class="bets">${l.map(card).join('')}</section>` : ''; };
    return `<p class="why" style="margin-top:22px"><b>Hockey (NHL)</b> Chances calculées sur la saison de chaque joueur et la défense adverse, recalibrées sur 11 544 matchs-joueur de cette saison. Prolongation comprise, tirs au but exclus ; joueur absent de la feuille de match = pari remboursé.</p>
      ${blk('Buteurs NHL', { stat: 'g', min: 1 })}${blk('Au moins 1 point (NHL)', { stat: 'p', min: 1 })}${blk('3 tirs cadrés ou plus (NHL)', { stat: 's', min: 3 })}`;
  }

  /* ---------- Rendu ---------- */
  let renderTok = 0;
  /* ---------- Fenêtre d'analyse (pop-up) : bas de l'écran sur téléphone, centrée sur ordinateur ---------- */
  state.sheet = null; state.hmap = {};
  const sheetEl = document.createElement('div');
  sheetEl.id = 'sheet'; sheetEl.hidden = true;
  document.body.appendChild(sheetEl);
  const SPN = { soccer: 'Foot', basket: 'Basket', tennis: 'Tennis', hockey: 'Hockey', rugby: 'Rugby', handball: 'Handball', volley: 'Volley' };
  function sheetHead(a, b, v) {
    const x = a ? a.match : null, ts = (x && x.ts) || (b && b.ts);
    const sub = [SPN[(a && a.sport) || (b && b.sport)] || '', esc(App.fr.comp((a && a.comp) || (b && b.comp) || '')), ts ? `${esc(longDate(ts))} à ${d.hm(ts)}` : ''].filter(Boolean).join(' · ');
    const teams = a ? teamsHtml(a) : `<span class="teams">${esc(App.fr.label(b.matchName))}</span>`;
    let brief = '';
    if (b) {
      const res = v ? `<span class="shres st-${v.result || 'pending'}">${RESTXT(v)}</span>` : '';
      brief += `<div class="shbet"><div><div class="shl">Le pari</div><div class="shb">${esc(App.fr.label(b.label))}</div></div><div class="shn"><b class="num">${t.pct(b.p)}</b><span>cote mini ${t.odd(b.p)}</span>${res}</div></div>`;
      const w = v ? histOdd(v) : wxChip(b);
      if (w) brief += `<div class="shchips">${w}</div>`;
    }
    if (a && a.sport === 'soccer' && a.p1 !== undefined) brief += `<div class="shline">${esc(App.fr.team(x.h.short))} <b>${t.pct(a.p1)}</b> · nul <b>${t.pct(a.pX)}</b> · ${esc(App.fr.team(x.a.short))} <b>${t.pct(a.p2)}</b>${a.lh ? ` · buts attendus <b>${t.num(a.lh, 1)} - ${t.num(a.la, 1)}</b>` : ''}</div>`;
    else if (a && a.fav) brief += `<div class="shline">Favori : <b>${esc(a.fav.name)}</b> ${t.pct(a.fav.pWin)}</div>`;
    if (a && a.compo) brief += `<div class="shline sha">${a.compo.src === 'blessures' ? 'Absents connus' : a.compo.src === 'actu' ? 'Actualité lue par l’IA' : 'Compo officielle'} : ${esc((a.compo.why[0] || 'rien de particulier').slice(0, 140))}${a.compo.why.length > 1 ? '…' : ''}</div>`;
    return `<div class="shhead"><div class="shsub">${sub}${scoreSlot(b || a)}</div><div class="shteams">${teams}${a ? tvChip(a, true) : b && b.ref ? tvChip({ match: { id: b.ref.id } }, true) : ''}</div>${brief ? `<div class="shbrief"><div class="shl">En bref</div>${brief}</div>` : ''}</div>`;
  }
  function renderSheet() {
    const S = state.sheet; if (!S) { sheetEl.hidden = true; document.body.classList.remove('sheet-open'); return; }
    let head = '', body = '';
    // pari introuvable (analyse rechargée entre-temps…) : on le dit au lieu de ne rien faire
    if (S.bet) { const b = findBet(S.bet); if (!b) { head = '<div class="shhead"><div class="shsub">Analyse indisponible</div></div>'; body = '<p class="why">Ce pari n’est plus dans l’analyse chargée (nouvelle analyse ou changement de jour). Rechargez la page, ou retrouvez-le dans l’Historique.</p>'; } else { head = sheetHead(b.a, b); body = `<div data-src-bet="${esc(b.id)}"></div>` + detailHtml(b.a, b.id); } }
    else if (S.match) { const a = state.result && state.result.analyses.find(x => 'm' + x.match.id === S.match); if (!a) return closeSheet(); head = sheetHead(a, null); body = `<div data-src-match="${esc(a.match.id)}"></div>` + detailHtml(a, null); }
    else if (S.hist) { const v = state.hmap[S.hist]; if (!v) return closeSheet(); const a = state.result && state.result.analyses.find(x => String(x.match.id) === String(v.bet.ref && v.bet.ref.id)); head = sheetHead(a || null, v.bet, v); body = histDetail(v); }
    if (S.custom) { head = S.custom.head; body = S.custom.body; }
    sheetEl.innerHTML = `<div class="shback" data-shclose></div><div class="shpanel" role="dialog" aria-modal="true" aria-label="Analyse du match"><div class="shgrab" data-shclose></div><button class="shx" data-shclose aria-label="Fermer">×</button><div class="shbody">${head}<div class="shfull">${S.custom ? '' : '<div class="shl">Analyse complète</div>'}${body}</div></div></div>`;
    sheetEl.hidden = false; document.body.classList.add('sheet-open');
  }
  function openCombo(id) {
    const C = state.result && state.result.combos; if (!C) return;
    const c = [...(C.doubles || []), ...(C.triples || []), ...(C.hard || [])].find(x => x.id === id); if (!c) return;
    const head = `<div class="shhead"><div class="shsub">Combiné · ${c.legs.length} paris</div><div class="shbrief"><div class="shbet"><div><div class="shl">Le combiné</div><div class="shb">Passe environ ${Math.max(1, Math.round(c.p * 10))} fois sur 10</div></div><div class="shn"><b class="num">${t.pct(c.p)}</b><span>cote mini ${t.num(1 / c.p, 2)}</span></div></div></div></div>`;
    const body = `<p class="why">Cliquez sur un pari pour voir son analyse complète.</p><div class="hlist">${c.legs.map(l => `<div class="hc hrow" data-openbet="${esc(l.id)}"><i class="hs"></i><div class="hb"><div class="ht">${esc(App.fr.label(l.matchName))}</div><div class="hbet">${esc(App.fr.label(l.label))}</div><div class="hm">${esc(SP[l.sport] || '')} · ${esc(App.fr.comp(l.comp || ''))} · ${hmJ(l.ts)}${scoreSlot(l)}</div><div class="hchips">${wxChip(l)}</div></div><div class="hr"><div class="hp num">${t.pct(l.p)}</div></div></div>`).join('')}</div>`;
    openSheet({ custom: { head, body } });
  }
  function openSheet(spec) {
    try { if (!state.sheet) history.pushState({ sheet: 1 }, ''); } catch (e) { /* historique du navigateur indisponible */ }
    state.sheet = spec;
    try { renderSheet(); } catch (e) {
      // la fiche plante : on l'affiche quand même, avec l'erreur (pour pouvoir la corriger)
      console.error(e);
      state.sheet = { custom: { head: '<div class="shhead"><div class="shsub">Erreur d’affichage</div></div>',
        body: `<p class="why">La fiche n’a pas pu s’ouvrir. Envoyez une capture de ce message :</p><pre style="white-space:pre-wrap;color:#ff7a7a;font-size:12px">${esc(String(e && (e.stack || e.message) || e)).slice(0, 1500)}</pre>` } };
      renderSheet();
    }
    const bd = sheetEl.querySelector('.shbody'); if (bd) bd.scrollTop = 0;
  }
  function closeSheet(fromPop) {
    if (!state.sheet) return;
    state.sheet = null; renderSheet();
    if (!fromPop && history.state && history.state.sheet) history.back();
  }
  window.addEventListener('popstate', () => { if (state.sheet) closeSheet(true); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.sheet) closeSheet(); });
  async function render() { await renderView(); if (state.sheet) renderSheet(); upgradeBadges(); }
  App.ui = { met: isMet, MET, open: id => { if (findBet(id)) openSheet({ bet: id }); }, faceFallback, render: () => render(), sheet: (head, body) => openSheet({ custom: { head, body } }), result: () => state.result,
    find: id => state.result && !state.result.replay ? state.result.analyses.find(x => String(x.match.id) === String(id)) : null,
    openMatch: id => openSheet({ match: 'm' + id }),
    detail: a => detailHtml(a, null), teams: a => teamsHtml(a),
    // version téléphone (js/tel.js) : accès en lecture aux données de l'écran
    ctx: () => ({ state, findBet, isMet, liveByMatch, matchKey, liveLabel, liveBets, euro, sgn, ACCTS, APP_START, martCfg, selScore, isDone, addForm, SP, close: closeSheet }) };
  function showLive(i) {
    const sl = view.querySelectorAll('.lcard .lslide'); if (sl.length < 2) return;
    state.liveIdx = ((i % sl.length) + sl.length) % sl.length;
    sl.forEach((x, k) => { x.classList.toggle('on', k === state.liveIdx); x.classList.toggle('out', x.classList.contains('was') && k !== state.liveIdx); });
    sl.forEach((x, k) => x.classList.toggle('was', k === state.liveIdx));
    view.querySelectorAll('.lcard .ldots i').forEach((x, k) => x.classList.toggle('on', k === state.liveIdx));
    const pr = view.querySelector('.lcard .lprog i'); if (pr) { pr.style.animation = 'none'; void pr.offsetWidth; pr.style.animation = ''; }
    liveT = Date.now();
  }
  // rotation douce : 7 s par match, en pause quand la souris est sur la carte
  let liveT = Date.now();
  setInterval(() => {
    if (state.tab !== 'home' || state.sheet || document.hidden) { liveT = Date.now(); return; }
    const c = view.querySelector('.lcard'); if (c && c.matches(':hover')) { liveT = Date.now(); return; }
    if (Date.now() - liveT >= 7000) showLive((state.liveIdx || 0) + 1);
  }, 250);
  async function renderView() {
    const searching = !!state.q.trim();
    document.querySelectorAll('#tabs [data-tab], #tabbar [data-tab], #moresheet [data-tab]').forEach(b => b.classList.toggle('on', !searching && b.dataset.tab === state.tab));
    const more = $('#tabbar [data-more]'); if (more) more.classList.toggle('on', !searching && ['scorers', 'matches', 'history', 'canaux', 'settings', 'combos', 'top'].includes(state.tab));
    liveBadge();
    // une seule mise à jour gagne si plusieurs rendus se chevauchent (frappe rapide dans la recherche)
    const tok = ++renderTok;
    const put = html => { if (tok === renderTok) view.innerHTML = html; };
    if (!searching && App.tel && App.tel.on() && ['home', 'live', 'wallet'].includes(state.tab)) { put('<div class="empty">Chargement…</div>'); put(await App.tel.view(state.tab).catch(e => { console.error(e); return `<div class="empty"><b>Erreur</b> : ${esc(e && e.message || e)}</div>`; })); return; }
    if (searching) { put(await renderSearch().catch(e => { console.error(e); return `<div class="empty">Erreur de recherche : ${esc(e.message)}</div>`; })); return; }
    // une erreur dans un onglet s'affiche (avec sa cause) au lieu de laisser une page blanche
    const oops = (what, e) => { console.error(e); return `<div class="empty"><b>Erreur dans ${what}</b> : ${esc(e && e.message || e)}<br><small style="color:var(--muted)">${esc(String(e && e.stack || '').split(String.fromCharCode(10)).slice(1, 3).join(' · '))}</small></div>`; };
    if (state.tab === 'history') { put('<div class="empty">Chargement de l’historique…</div>'); put(await renderHistory().catch(e => oops('l’historique', e))); return; }
    if (state.tab === 'canaux') { put('<div class="empty">Relecture des messages des canaux…</div>'); put(await App.canaux.render().catch(e => { console.error(e); return `<div class="empty">Erreur : ${esc(e.message)}</div>`; })); return; }
    if (state.tab === 'home') { const al = App.suivi && App.suivi.admin() ? await App.suivi.alerte().catch(() => '') : ''; const h = al + await renderHome().catch(e => { console.error(e); return `<div class="empty">Erreur : ${esc(e.message)}</div>`; }); if (tok === renderTok) { view.innerHTML = h; animateHome(); App.club.fill().catch(() => {}); if (App.club.fillNews) App.club.fillNews().catch(() => {}); } return; }
    if (state.tab === 'wallet') { put(await renderWallet().catch(e => oops('le portefeuille', e))); return; }
    if (state.tab === 'settings') {
      put('<div class="empty">Chargement des réglages…</div>');
      const h = await renderSettings().catch(e => oops('les réglages', e)); if (tok !== renderTok) return;
      view.innerHTML = h; App.compte.fill();
      // suivi (plusieurs sources interrogées) : affiché après coup, sans retenir la page ; 20 s au plus
      const box = view.querySelector('#suivi-admin');
      if (box) {
        const lim = p => Promise.race([p.catch(() => ''), new Promise(r => setTimeout(() => r(''), 20000))]);
        const parts = await Promise.all([lim(App.suivi.html()), lim(clvHtml()), lim(labHtml())]);
        if (tok === renderTok && box.isConnected) { box.outerHTML = parts.join('') || '<div class="muted">Suivi indisponible pour l’instant.</div>'; }
      }
      return;
    }
    if (state.tab === 'matches') {
      put('<div id="sports-matches"></div>' + (state.result ? renderMatches() : ''));
      App.sports.mount(view.querySelector('#sports-matches'), state.day);
      if (App.journee && state.result) App.journee.mount(view.querySelector('#journee-wx'), state.result);
      return;
    }
    if (!state.result) {
      if (state.day < 0) {
        view.innerHTML = `<div class="empty"><strong>Test à l'aveugle.</strong> Cliquez sur Analyser : l'app se place au matin ${state.day === -1 ? "d'hier" : "d'avant-hier"}, fait sa sélection avec uniquement les données connues à ce moment-là, puis la compare aux vrais résultats.</div>`;
        return;
      }
      view.innerHTML = `<div class="empty"><strong>Cliquez sur Analyser</strong> pour lancer l'étude des matchs ${state.day ? 'de demain' : 'du jour'} : football, tennis et basket.<br><br>La première fois, l'app télécharge l'historique des saisons passées : comptez quelques minutes. Ensuite, tout est gardé sur cet appareil.</div>`;
      return;
    }
    if (state.tab === 'top') { view.innerHTML = renderTop(); fillMoves(); }
    else if (state.tab === 'live') { view.innerHTML = renderLive(state.result); if (App.resume) App.resume.fill(view, rsmGroups); }
    else if (state.tab === 'combos') view.innerHTML = renderCombos();
    else if (state.tab === 'scorers') view.innerHTML = renderScorers();
  }

  /* ---------- Événements ---------- */
  $('#runBtn').addEventListener('click', run);
  $('#daySeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    state.day = +b.dataset.day;
    document.querySelectorAll('#daySeg button').forEach(x => x.classList.toggle('on', x === b));
    if (state.result && state.result.W.key !== d.window(state.day).key) state.result = null;
    dateline(); render();
  });
  const goTab = tab => {
    state.tab = tab; state.open = null; state.hopen = null; clearSearch(); $('#moresheet').hidden = true; render(); window.scrollTo(0, 0);
    if (tab === 'live' || tab === 'scorers') pollLive();
  };
  // « Regarder cette chaîne » : un clic sur le nom d'une chaîne TV lance la chaîne dans StreamFlow
  // (appli IPTV locale), via le relais /api/sf/play du serveur local. Échecs parlés, jamais silencieux.
  async function regardeSf(nom, btn) {
    if (!nom) return;
    const query = new URLSearchParams(btn?.dataset.fixture || '');
    query.set('channel', nom);
    const ancien = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = ancien + ' <small>…</small>'; }
    if (location.protocol === 'https:') {
      // Le relais local accepte un GET simple. Sa réponse opaque ne confirme pas la lecture.
      try {
        await fetch('http://127.0.0.1:8765/api/sf/play?' + query.toString(), {
          mode: 'no-cors',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          redirect: 'error'
        });
      } catch {
        toast('StreamFlow inaccessible. Vérifie le relais du PC et l’autorisation d’accès local dans Chrome.', 7000);
      } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = ancien; }
      }
      return;
    }
    try {
      const r = await fetch('/api/sf/play?' + query.toString());
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) toast('▶ ' + (j.channel || nom) + ' lancée dans StreamFlow');
      else if (r.status === 404) toast('Chaîne introuvable dans StreamFlow : ' + nom + (j.proches && j.proches.length ? ' — vois : ' + j.proches.join(', ') : ''), 6000);
      else if (r.status === 409) toast('Ouvre StreamFlow et connecte ton profil, puis reclique la chaîne', 6000);
      else toast('StreamFlow ne répond pas : lance-le, puis reclique la chaîne', 6000);
    } catch (x) { toast('StreamFlow injoignable : lance-le, puis reclique la chaîne', 6000); }
    if (btn) { btn.disabled = false; btn.innerHTML = ancien; }
  }

  document.addEventListener('click', e => {
    const sf = e.target.closest && e.target.closest('[data-sf]');
    if (sf) { regardeSf(sf.dataset.sf, sf); return; } // avant tout le reste : une chaîne dans une carte ne doit pas rouvrir la carte
    const b = e.target.closest('#tabs [data-tab], #tabbar [data-tab], #moresheet [data-tab]');
    if (b) { goTab(b.dataset.tab); return; }
    if (e.target.closest('#tabbar [data-more]')) { $('#moresheet').hidden = !$('#moresheet').hidden; return; }
    if (!e.target.closest('#moresheet')) $('#moresheet').hidden = true;
  });
  const sInput = $('#search');
  const clearSearch = () => { state.q = ''; sInput.value = ''; };
  let sTimer;
  sInput.addEventListener('input', () => {
    // remplissage automatique du navigateur (identifiant « vinc » glissé ici quand Réglages montre un champ mot de passe) :
    // seule une saisie dans la barre de recherche, curseur dedans, lance une recherche
    if (document.activeElement !== sInput) { sInput.value = state.q; return; }
    clearTimeout(sTimer);
    sTimer = setTimeout(() => { state.q = sInput.value; state.open = null; state.hopen = null; render(); }, 250);
  });
  sInput.addEventListener('keydown', e => { if (e.key === 'Escape') { clearSearch(); render(); } });
  view.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.f) { state.filters[el.dataset.f] = el.value; render(); return; }
    if (el.dataset.cf) { state.cfilters[el.dataset.cf] = el.value; render(); return; }
    if (el.dataset.w) {
      const w = (await App.db.get('kv', 'wallet')) || {};
      const num = ['capital', 'stake', 'margin'].includes(el.dataset.w);
      const v = num ? Math.max(0, +String(el.value).replace(',', '.') || 0) : el.value;
      if (!num || v > 0 || el.dataset.w === 'margin') w[el.dataset.w] = v;
      await App.db.put('kv', 'wallet', w); render(); return;
    }
    if (el.dataset.sortSel) { const [k, rv] = el.value.split('|'); state.sort = k; state.rev = rv === '1'; render(); return; }
    if (el.dataset.mm) { // réglages de « Ma martingale » : ne touchent pas l'analyse ; enregistrés l'un après l'autre
      const key = el.dataset.mm, val = +el.value;
      mmSave = mmSave.then(async () => {
        const s = (await App.db.get('kv', 'settings')) || {};
        s.mm = { ...(s.mm || {}), [key]: val };
        await App.db.put('kv', 'settings', s);
        mmCfg((await App.engine.settings()).mm);
      }).catch(() => {});
      return;
    }
    if (el.dataset.comp || el.id === 'maxPer' || el.id === 'minOdd' || el.dataset.mart) {
      const s = (await App.db.get('kv', 'settings')) || {};
      s.comps = s.comps || {};
      if (el.dataset.comp) s.comps[el.dataset.comp] = el.checked;
      if (el.id === 'maxPer') s.maxPerMatch = +el.value;
      if (el.id === 'minOdd') s.minOdd = +el.value;
      if (el.dataset.mart) { s.mart = s.mart || {}; s.mart[el.dataset.mart] = +el.value; if (s.mart.max && s.mart.min && s.mart.max < s.mart.min) s.mart.max = s.mart.min; martCfg({ min: 1.40, max: 99, n: 4, ...s.mart }); }
      await App.db.put('kv', 'settings', s);
      state.result = null;
    }
  });
  let qTimer;
  view.addEventListener('input', e => {
    if (e.target.dataset.f !== 'q') return;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      state.filters.q = e.target.value; render();
      const i = view.querySelector('input[data-f="q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    }, 250);
  });
  sheetEl.addEventListener('click', e => { if (e.target.closest('[data-shclose]')) { e.stopImmediatePropagation(); closeSheet(); } });
  // résumé du match replié / déplié : retenu pour les mises à jour suivantes, rempli à l'ouverture
  view.addEventListener('toggle', e => {
    const d = e.target; if (!d.matches || !d.matches('details.rsm')) return;
    const k = d.dataset.rsmk;
    if (d.open) { rsmOpen.add(k); rsmShut.delete(k); if (App.resume) App.resume.fill(d, rsmGroups); } else { rsmOpen.delete(k); rsmShut.add(k); }
  }, true);
  const onViewClick = async e => {
    const expand = e.target.closest('[data-live-expand]');
    if (expand) {
      const key = expand.dataset.liveExpand;
      if (expandedLiveMatches.has(key)) expandedLiveMatches.delete(key); else expandedLiveMatches.add(key);
      await render();
      Array.from(view.querySelectorAll('[data-live-expand]')).find(el => el.dataset.liveExpand === key)?.focus({preventScroll:true});
      return;
    }
    const ac = e.target.closest('.wal-acc[data-acct]');
    // tuile de compétition (Sélection) : un clic ne garde que ses matchs ; un 2e clic revient à tout voir
    const sp = e.target.closest('[data-surp]');
    if (sp) { const c = sp.dataset.surp; state.filters.comp = state.filters.comp === c ? '' : c; render(); return; }
    if (ac && ac.dataset.acct === 'mymart') App.db.put('kv', 'mm-actif', true);
    if (ac) { state.acct = ac.dataset.acct; state.hopen = null; state.myMsg = ''; state.myAsk = null; render(); return; }
    // « Mon compte » : ajouter mon prono, résultat à la main d'un prono non reconnu, retirer un pari ajouté
    const shotEl = e.target.closest('[data-shot]');
    if (shotEl) { const src = shotEl.src; if (!/^(data:image\/|blob:|https?:)/.test(src)) return; const w = window.open(); if (w) { w.document.title = 'Capture du pari'; w.document.body.style.cssText = 'margin:0;background:#000'; const im = w.document.createElement('img'); im.src = src; im.style.cssText = 'max-width:100%;display:block;margin:auto'; w.document.body.append(im); } return; }
    if (e.target.closest('[data-myadd]')) {
      const tx = document.getElementById('myp-txt'), od = document.getElementById('myp-odd');
      const dy = document.getElementById('myp-day'), img = App.canaux.shotPending();
      const args = [tx && tx.value, od && od.value, dy && dy.value], mm = state.acct === 'mymart';
      // la recherche (effectifs, matchs, web) peut prendre quelques secondes : on le montre tout de suite
      const btn = e.target.closest('[data-myadd]'); btn.disabled = true; btn.textContent = 'Recherche…';
      const res = await App.canaux.addOwn(...args, img, { mm }).catch(err => 'Erreur : ' + err.message);
      // l'app hésite entre plusieurs noms : elle pose la question (et retiendra la réponse)
      if (res && res.ask) { state.myAsk = { args, mm, ask: res.ask }; state.myMsg = res.q; render(); return; }
      state.myAsk = null; state.myMsg = res;
      if (/^(Ajouté|Pari non reconnu)/.test(state.myMsg)) { App.canaux.shotClear(); await App.engine.settleAll().catch(() => 0); } // résultat tout de suite si le match est déjà fini
      render(); return;
    }
    const ch = e.target.closest('[data-mychoix]');
    if (ch && state.myAsk) {
      const i = +ch.dataset.mychoix, A = state.myAsk, choix = i >= 0 ? A.ask[i] : { kind: 'aucun' };
      state.myMsg = 'Je retiens ta réponse…'; state.myAsk = null; render();
      const res = await App.canaux.addOwn(...A.args, App.canaux.shotPending(), { choix, mm: A.mm }).catch(err => 'Erreur : ' + err.message);
      if (res && res.ask) { state.myAsk = { args: A.args, mm: A.mm, ask: res.ask }; state.myMsg = res.q; render(); return; }
      state.myMsg = res;
      if (/^(Ajouté|Pari non reconnu)/.test(state.myMsg)) { App.canaux.shotClear(); await App.engine.settleAll().catch(() => 0); }
      render(); return;
    }
    if (e.target.closest('[data-mise]')) return; // champ de mise : ne pas ouvrir le détail du pari
    const mres = e.target.closest('[data-mres]');
    if (mres) {
      const value = mres.dataset.mres, sep = value.lastIndexOf('|');
      const k = value.slice(0, sep), result = value.slice(sep + 1);
      if (sep < 1 || !['won', 'lost', 'void'].includes(result)) return;
      try {
        const v = await App.db.get('history', k);
        if (!v) { toast('Pari introuvable. Actualise le portefeuille.'); return; }
        v.result = result;
        await App.db.put('history', k, v);
      } catch (err) { toast('Impossible d’enregistrer le résultat. Réessaie.'); return; }
      render(); return;
    }
    const cs = e.target.closest('[data-cscore]');
    if (cs) {
      const key = cs.dataset.cscore, row = await App.db.get('history', key);
      if (!row || row.result != null || row.src !== 'perso') return;
      const bet = row.bet, input = prompt(`Score exact pour ${bet.matchName}, dans cet ordre (ex. 0-2)`);
      if (input == null) return;
      const score = input.trim().match(/^(\d{1,2})\s*[-:.]\s*(\d{1,2})$/);
      if (!score) { toast('Saisis deux scores, par exemple 0-2.'); return; }
      const h = +score[1], a = +score[2], label = `Score exact ${h}-${a}`, id = `m:${bet.ref.id}:${label}`;
      if (await App.db.get('history', row.day + '|B|' + id)) { toast('Ce score exact figure déjà dans ton portefeuille.'); return; }
      await App.db.correctBet(key, bet.id, { id, label, settle: { k: 'cs', h, a }, p: bet.wx > 1 ? 0.95 / bet.wx : null });
      render(); return;
    }
    const md = e.target.closest('[data-mdel]');
    if (md) { const v = await App.db.get('history', md.dataset.mdel); if (v && v.src && (v.result == null || confirm('Ce pari est terminé : le retirer de ton compte ? Le solde sera recalculé, et c’est définitif.'))) { await App.db.del('history', md.dataset.mdel); if (v.bet) state.played.delete(v.bet.id.replace(/^mm:/, '')); } render(); return; }
    const acs = e.target.closest('[data-actu]');
    if (acs) { try { localStorage.setItem('actu-src', acs.dataset.actu); } catch (x) {} render(); return; }
    const cn = e.target.closest('[data-canal]');
    if (cn) { App.canaux.openCanal(cn.dataset.canal); render(); return; }
    const cp = e.target.closest('[data-cplay]');
    if (cp) { await App.canaux.play(+cp.dataset.cplay); render(); return; }
    const pb = e.target.closest('[data-play], [data-playc]');
    if (pb) {
      const isC = !!pb.dataset.playc, id = isC ? pb.dataset.playc : pb.dataset.play;
      const r = state.result, C = r.combos;
      // portefeuille : le pari peut venir d'un autre jour que celui affiché (on le reprend dans l'historique)
      const pday = !isC && pb.dataset.pday, saved = pday ? await App.db.get('history', `${pday}|B|${id}`) : null;
      const item = isC ? [...C.doubles, ...C.triples, ...(C.hard || [])].find(c => c.id === id) : (saved && saved.bet) || findBet(id);
      if (!item) return;
      const on = await App.engine.togglePlayed(pday || r.W.key, item, isC);
      if (on) state.played.add(id); else state.played.delete(id);
      render(); return;
    }
    // Clic sur un titre de colonne : tri (un 2e clic sur « Cote mini » inverse l'ordre)
    const th = e.target.closest('th[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      if (state.sort === k) state.rev = !state.rev; else { state.sort = k; state.rev = false; }
      render(); return;
    }
    const row = e.target.closest('tr.row');
    if (row) { openSheet({ bet: row.dataset.id }); return; }
    if (e.target.id === 'liveMine') { state.liveMine = e.target.checked; render(); return; }
    const hs = e.target.closest('[data-hsort]');
    if (hs) { state.hv.sort = hs.dataset.hsort; render(); return; }
    const hp = e.target.closest('[data-hper]');
    if (hp) { state.hv.per = hp.dataset.hper; state.hopen = null; state.hv.pie = null; render(); return; }
    const pz = e.target.closest('[data-pzoom]');
    if (pz) { pieZoom(pz.dataset.pzoom); return; }
    const pk = e.target.closest('[data-pie]');
    if (pk) { state.hv.pie = state.hv.pie === pk.dataset.pie ? null : pk.dataset.pie; Promise.resolve(render()).then(() => setTimeout(() => { const el = state.hv.pie && document.querySelector('.pdet'); if (el) el.scrollIntoView({ block: 'start' }); }, 80)); return; }
    const hd = e.target.closest('[data-hday]');
    if (hd) { state.hv.per = 'day'; state.hv.day = hd.dataset.hday; state.hv.cal = hd.dataset.hday.slice(0, 6); state.hopen = null; render(); window.scrollTo(0, 0); return; }
    const cl = e.target.closest('[data-cal]');
    if (cl) { state.hv.cal = cl.dataset.cal; render(); return; }
    const gt = e.target.closest('[data-gotab]'), obIn = e.target.closest('[data-openbet]');
    if (gt && !(obIn && gt.contains(obIn))) { e.preventDefault(); goTab(gt.dataset.gotab); return; }
    // carte de combiné (hors d'un pari précis) : fiche listant tous ses paris, chacun cliquable
    const cb = !obIn && !e.target.closest('input, label, button, a') && e.target.closest('[data-combo]');
    if (cb) { openCombo(cb.dataset.combo); return; }
    const so = e.target.closest('[data-sopen]');
    if (so) { openSheet({ bet: so.dataset.sopen }); return; }
    if (e.target.closest('[data-ftoggle]')) { state.fopen = !state.fopen; render(); return; }
    const gh = e.target.closest('[data-gohist]');
    if (gh) { state.hv.per = gh.dataset.gohist; state.hv.pie = null; goTab('history'); return; }
    if (e.target.closest('[data-share]')) {
      const url = 'https://analyste.igo-famille-relais.workers.dev/';
      try { if (navigator.share) await navigator.share({ title: 'L’Analyste', text: 'L’Analyste : analyse des matchs du jour', url }); else { await navigator.clipboard.writeText(url); e.target.textContent = 'Lien copié ✓'; } } catch (err) { /* partage annulé */ }
      return;
    }
    if (e.target.closest('[data-bk="save"]')) { await App.backup.download(); $('#bkmsg').textContent = 'Fichier téléchargé ✓'; return; }
    const shm = e.target.closest('[data-shmatch]');
    if (shm) { openSheet({ match: shm.dataset.shmatch }); return; }
    const ld = e.target.closest('[data-ldot]');
    if (ld) { showLive(+ld.dataset.ldot); return; }
    const am = !e.target.closest('[data-openbet], button, a') && e.target.closest('[data-almatch]');
    if (am && am.dataset.almatch) {
      const id = am.dataset.almatch;
      openSheet({ match: id });
      return;
    }
    const ob = e.target.closest('[data-openbet]');
    if (ob) { openSheet({ bet: ob.dataset.openbet }); return; } if (false) { const id = ''; goTab('top'); state.open = id; await render(); const row = view.querySelector(`tr.row[data-id="${CSS.escape(id)}"]`); if (row) row.scrollIntoView({ block: 'center' }); return; }
    if (e.target.closest('[data-run]')) { run(); return; }
    const gd = e.target.closest('[data-goday]');
    if (gd) { clearSearch(); document.querySelector(`#daySeg button[data-day="${gd.dataset.goday}"]`).click(); return; }
    const hit = e.target.closest('.hit');
    if (hit) { state.open = state.open === hit.dataset.s ? null : hit.dataset.s; render(); return; }
    const hr = !e.target.closest('a, button, input') && e.target.closest('.hrow');
    if (hr) { if (hr.classList.contains('hc')) { openSheet({ hist: hr.dataset.h }); return; } state.hopen = state.hopen === hr.dataset.h ? null : hr.dataset.h; render(); return; }
    const mr = !e.target.closest('a, button, input') && e.target.closest('.mrow, .mcard'); // l'onglet Matchs est passé en cartes (.mcard) : le clic ne les reconnaissait plus
    if (mr) { openSheet({ match: mr.dataset.m }); return; }
    if (e.target.id === 'clearCache') {
      if (!confirm('Vider le cache ? La prochaine analyse retéléchargera tout l\'historique.')) return;
      await App.db.clear('cache'); e.target.textContent = 'Cache vidé';
    }
    if (e.target.id === 'clearHist') {
      if (!confirm('Effacer tout l\'historique des pronostics ?')) return;
      await App.db.clear('history'); render();
    }
  };
  view.addEventListener('click', onViewClick);
  sheetEl.addEventListener('click', onViewClick);

  /* ---------- Mode automatique (lancé à 00 h 10 par la tâche planifiée, navigateur invisible) ---------- */
  if (new URLSearchParams(location.search).get('auto')) {
    const off = new Date().getHours() < 6 ? 1 : 0; // à 00 h 10, la journée de paris qui commence est celle de 6 h
    document.title = 'FDJ-EN-COURS';
    App.data.useProxy = true;
    const T0 = Date.now(), lg = m => console.log(`[auto ${((Date.now() - T0) / 1000).toFixed(0)}s] ${m}`);
    // auto.py repart d'une base vide à chaque lancement (le profil gardait des milliers de paris d'anciennes analyses et se bloquait)
    lg('départ');
    const wd = setTimeout(async () => { document.title = 'FDJ-ERREUR'; try { await fetch('/api/auto-error', { method: 'POST', body: 'Analyse trop longue (plus de 12 minutes) : arrêtée.' }); } catch (x) {} }, 12 * 60000);
    Promise.resolve()
      .then(() => { lg('analyse'); return App.engine.run(off, m => lg(m)); })
      .then(r => { clearTimeout(wd); return r; })
      .then(async r => { lg('enregistrement'); r.auto = true; const ok = await App.engine.saveRemote(r); lg('enregistré : ' + ok); document.title = ok ? 'FDJ-OK' : 'FDJ-ERREUR'; })
      .catch(async e => { document.title = 'FDJ-ERREUR'; try { await fetch('/api/auto-error', { method: 'POST', body: String(e && e.stack || e) }); } catch (x) {} });
    return;
  }

  // À l'ouverture : reprend la dernière analyse enregistrée (automatique ou non) si elle concerne le jour affiché
  // adopte une analyse publiée (à l'ouverture, ou plus récente que celle affichée : relance de la journée sur GitHub)
  async function adopt(r) {
      state.result = r;
      await refreshCompos(true);
      // analyse publiée avant le portefeuille de l'app : elle choisit ses paris maintenant (matchs à venir seulement)
      // analyse faite avant le relevé des cotes (5 h 30) : aucun choix possible à ce moment-là, on choisit maintenant
      if (!r.app || !r.app.length) r.app = App.engine.appPicks(r.all);
      const flag = `hist4|${r.W.key}|${r.ranAt}|${r.app.map(x => x.id).join(',')}`;
      if (!(await App.db.get('kv', flag))) { await App.engine.saveHistory(r.W.key, r.top, r.combos, r.ranAt, r.app, r.all); await App.db.put('kv', flag, 1); }
      await App.engine.fillOdds(r.W.key).catch(() => 0);
      dateline(); render(); await pollLive();
  }
  /* App restée ouverte (téléphone en arrière-plan) : analyse refaite dans la journée ou nouvelle journée publiée.
     Petit fichier en-ligne/direct.json (17 Ko, jour + heure de l'analyse) ; l'analyse complète (1,6 Mo) seulement si elle a changé. */
  let checkingA = false;
  async function checkAnalysis() {
    if (checkingA || state.running || state.day !== 0 || (state.result && state.result.replay)) return;
    checkingA = true;
    try {
      const key = d.window(0).key, cur = state.result && state.result.W.key === key ? state.result : null;
      const j = await (await fetch('en-ligne/direct.json', { cache: 'no-store' })).json().catch(() => null);
      if (!j || String(j.day) !== String(key) || (cur && !(j.ranAt > cur.ranAt))) return;
      const r = await App.engine.loadRemote();
      if (r && r.W.key === key && (!cur || r.ranAt > cur.ranAt)) { await adopt(r); toast(`Nouvelle analyse du jour chargée (${d.hm(r.ranAt)})`); }
    } catch (e) { /* hors ligne */ } finally { checkingA = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAnalysis(); });
  // Historique : la liste des combinés reste ouverte ou fermée quand la page se réaffiche (résultats, direct)
  document.addEventListener('toggle', e => {
    const c = e.target.classList; if (!c) return;
    if (c.contains('hcombos')) state.hcOpen = e.target.open;
    if (c.contains('wal-old')) state.walOld = e.target.open;
    if (c.contains('hmine')) { state.hmOpen = e.target.open; const sp = e.target.querySelector(':scope > summary span'); if (sp) sp.textContent = sp.textContent.replace(/cliquer pour \S+$/, `cliquer pour ${e.target.open ? 'replier' : 'déplier'}`); }
  }, true);
  setInterval(checkAnalysis, 600000);
  App.engine.settings().then(S0 => { martCfg(S0.mart); mmCfg(S0.mm); }).catch(() => {}); // réglages des martingales dès l'ouverture
  (async () => {
    const r = await App.engine.loadRemote();
    if (r && !state.result && r.W.key === d.window(state.day).key) await adopt(r);
    // Jours manqués (app pas ouverte ce jour-là) : on relit les analyses archivées des 7 derniers jours
    await App.engine.catchUp([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(i => d.window(-i).key)).then(n => { if (n) render(); }).catch(() => {});
    // Vérifie en arrière-plan les résultats des jours précédents (historique), y compris sur téléphone
    resettle();
  })();
  // un autre appareil a envoyé des paris (téléphone pendant que le PC est ouvert) : on recharge les « Joué » et on réaffiche
  document.addEventListener('donnees-synchro', async () => {
    state.played.clear();
    (await App.db.all('history')).forEach(([k, v]) => { if (v.played) state.played.add(v.type === 'B' ? v.bet.id.replace(/^mm:/, '') : k.split('|').slice(2).join('|')); });
    if (!document.activeElement?.matches('input,textarea,select')) render();
  });
  // Paris cochés « je joue » (gardés sur cet appareil, dans l'historique)
  App.db.all('history').then(list => { list.forEach(([k, v]) => { if (v.played) state.played.add(v.type === 'B' ? v.bet.id.replace(/^mm:/, '') : k.split('|').slice(2).join('|')); }); if (state.played.size && state.result) render(); });
  // Nouvelle version publiée ? On recharge tout seul (au retour sur l'app et toutes les 10 minutes)
  const myVer = (document.querySelector('script[src*="ui.js"]').getAttribute('src').match(/v=(\d+)/) || [])[1];
  async function checkVersion() {
    try {
      const html = await (await fetch(`./?nv=${Date.now()}`, { cache: 'no-store' })).text();
      const v = (html.match(/ui\.js\?v=(\d+)/) || [])[1];
      if (v && myVer && v !== myVer && !state.running) location.reload();
    } catch (e) { /* hors ligne */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkVersion(); pollLive(); } });
  setInterval(checkVersion, 600000);
  pollAlerts();
  setInterval(pollAlerts, 120000);
  loadTv(); setInterval(loadTv, 1800000);
  App.cotes.ready.then(stampWx).catch(() => {});
  document.addEventListener('change', async e => {
    const f = e.target.closest('[data-bk="load"]'); if (!f || !f.files[0]) return;
    try { const n = await App.backup.fromFile(f.files[0]); $('#bkmsg').textContent = `${n} éléments restaurés ✓`; render(); }
    catch (err) { $('#bkmsg').textContent = 'Fichier non reconnu'; }
  });
  // données du compte : récupérées au démarrage puis envoyées à chaque modification
  // après la synchro, on revérifie les paris encore « en cours » (les valeurs du serveur ont pu être plus anciennes), puis on rafraîchit
  App.backup.sync().then(async n => { if (n && App.canaux && App.canaux.picks) { App.canaux.reset(); App.canaux.picks().catch(() => {}); } // paris de canaux mal rattachés : remis sur le bon match
    if (n) { const s = await App.engine.settleAll().catch(() => 0); if (s) render(); } if (n || state.tab === 'settings' || state.tab === 'home') render(); }).catch(() => {});
  setInterval(async () => { if (await App.cotes.load()) { await stampWx().catch(() => {}); if (state.result && !state.q.trim()) render(); } }, 1800000); // cotes Winamax (relevé 5 h 30, nouvel essai 6 h)
  setInterval(() => refreshCompos(false), 120000);
  // Résultats : revérifiés toutes les 15 min et au retour sur l'onglet (page laissée ouverte toute la nuit, source
  // indisponible au premier essai, match fini après la vérification de l'ouverture)
  let settling = false;
  // petit message en bas de l'écran (vérification des résultats à l'ouverture)
  const toast = (txt, ms = 3500) => { let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = txt; t.className = 'show'; clearTimeout(t._h); if (ms) t._h = setTimeout(() => { t.className = ''; }, ms); };
  const resettle = async (show) => {
    if (settling) return; settling = true;
    if (show) toast('Vérification des résultats…', 0);
    try { const n = await App.engine.settleAll(); if (n) render(); if (show) toast(n ? `Résultats à jour : ${n} pari${n > 1 ? 's' : ''} réglé${n > 1 ? 's' : ''}` : 'Résultats à jour'); }
    catch (e) { console.warn(e); if (show) toast('Résultats : vérification impossible pour le moment'); } finally { settling = false; }
  };
  resettle(true); // dès l'ouverture ou le bouton « Rafraîchir » : les résultats d'abord, avant le chargement du reste
  setInterval(resettle, 900000); // puis toutes les 15 min
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resettle(); });
  setInterval(pollLive, 60000);
  setInterval(() => { if (!document.hidden && !state.q.trim() && (state.tab === 'canaux' || state.tab === 'matches') && !state.sheet && !view.querySelector('details[open]')) render(); }, 60000);

  dateline();
  render();
})();
