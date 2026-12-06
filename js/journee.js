/* Journée Winamax complète : TOUS les matchs proposés par Winamax (relevé du téléphone ou du PC, en-ligne/programme-winamax.json,
   avec la cote du pari principal et la part des parieurs Winamax), chacun avec un pronostic :
   - l'analyse de l'app quand elle existe ;
   - sinon le juste prix de Pinnacle (bookmaker de référence, sans sa marge, en-ligne/marche.json) ;
   - sinon les cotes Winamax elles-mêmes, marge retirée (moins fiable, signalé).
   VALEUR : quand la cote Winamax dépasse le juste prix Pinnacle (cote × probabilité juste > 1), le pari rapporte en moyenne.
   Comparaison seulement entre paris identiques : 1N2 contre 1N2 (foot), vainqueur contre vainqueur (basket, volley, tennis,
   foot US). Hockey, handball et rugby : Winamax propose le 1N2 du temps réglementaire, Pinnacle le vainqueur prolongation
   comprise : pas de comparaison de cote, seulement le favori. */
App.journee = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pc = x => Math.round(x * 100) + ' %';
  const n2 = x => (+x).toFixed(2).replace('.', ',');
  const hm = ts => new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const SPW = { 'Football': 'soccer', 'Basketball': 'basket', 'Hockey sur glace': 'hockey', 'Volley-ball': 'volley', 'Tennis': 'tennis', 'Handball': 'handball',
    'Snooker': 'snooker', 'Rugby à XV': 'rugby', 'Rugby à 7': 'rugby', 'Rugby à XIII': 'rugby', 'Football américain': 'nfl', 'Fléchettes': 'darts' };
  const LAB = { soccer: 'Foot', basket: 'Basket', hockey: 'Hockey', volley: 'Volley', tennis: 'Tennis', handball: 'Handball', snooker: 'Snooker', rugby: 'Rugby', nfl: 'Foot US', darts: 'Fléchettes' };
  const COMPARABLE = { soccer: 3, basket: 2, volley: 2, tennis: 2, nfl: 2, darts: 2, snooker: 2 }; // nombre d'issues identique des deux côtés
  // noms français de Winamax -> noms de Pinnacle
  const ALIAS = { bale: 'basel', cologne: 'koln', salonique: 'thessaloniki', vallette: 'valletta', kiev: 'kyiv', seville: 'sevilla', naples: 'napoli',
    rome: 'roma', turin: 'torino', genes: 'genoa', lisbonne: 'lisbon', varsovie: 'warsaw', athenes: 'athens', moscou: 'moscow', gand: 'gent',
    bruges: 'brugge', anvers: 'antwerp', mayence: 'mainz', francfort: 'frankfurt', brunswick: 'braunschweig', hanovre: 'hannover',
    nuremberg: 'nurnberg', fribourg: 'freiburg', copenhague: 'copenhagen', crete: 'crete', belgrade: 'belgrade', zagreb: 'zagreb',
    munich: 'munich', londres: 'london', saragosse: 'zaragoza', corogne: 'coruna', gijon: 'gijon', tchornomorets: 'chornomorets',
    panathinaikos: 'panathinaikos', etoile: 'red', ukraine: 'ukraine', angleterre: 'england', allemagne: 'germany', espagne: 'spain',
    italie: 'italy', suede: 'sweden', norvege: 'norway', danemark: 'denmark', pologne: 'poland', hongrie: 'hungary', roumanie: 'romania',
    croatie: 'croatia', serbie: 'serbia', slovenie: 'slovenia', tchequie: 'czech', autriche: 'austria', suisse: 'switzerland', grece: 'greece',
    turquie: 'turkey', bresil: 'brazil', argentine: 'argentina', japon: 'japan', chine: 'china', australie: 'australia', fidji: 'fiji',
    ecosse: 'scotland', irlande: 'ireland', galles: 'wales', nouvelle: 'new', zelande: 'zealand', afrique: 'south', sud: 'africa', etats: 'usa' };
  const STOP = new Set(['fc', 'sc', 'ac', 'as', 'cf', 'cd', 'ud', 'sd', 'club', 'de', 'la', 'le', 'les', 'the', 'sk', 'fk', 'bk', 'if', 'hc', 'hk', 'bc', 'vc',
    'kk', 'rc', 'us', 'cs', 'afc', 'ssc', 'volley', 'basket', 'team', 'women', 'femmes', 'f', 'u21', 'u23', 'ii', 'b', 'calcio', 'sport', 'sporting', 'city', 'united', 'real']);
  const toks = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(w => w && !STOP.has(w)).map(w => ALIAS[w] || w).filter(w => w.length >= 3);
  const near = (A, B) => A.some(a => B.some(b => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) && b.startsWith(a.slice(0, 4))))));
  const femmes = s => /\(f\)|femmes|women|feminin|\bw\b/i.test(String(s || ''));

  let P = null, M = null, at = 0;
  const PINID = { soccer: 29, tennis: 33, basket: 4, hockey: 19, handball: 18, volley: 34, darts: 10, snooker: 28, rugby: 27, nfl: 15 };
  async function load() {
    if (P && Date.now() - at < 5 * 60e3) return;
    const get = f => fetch(`en-ligne/${f}.json`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
    P = await get('programme-winamax');
    // Pinnacle EN DIRECT (serveur de l'app, cache 5 min) pour les sports du jour ; sinon le relevé des 3 heures (marche.json)
    const sports = [...new Set(((P && P.ev) || []).map(e => SPW[e.s]).filter(s => PINID[s]))];
    const live = await Promise.all(sports.map(sp => Promise.race([
      fetch(`/api/pin?sp=${PINID[sp]}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
      new Promise(r => setTimeout(() => r(null), 15000))]).then(j => j && j.ev && j.ev.length ? { sp, j } : null)));
    const ok = live.filter(Boolean);
    const old = await get('marche');
    const ev = [];
    ok.forEach(({ sp, j }) => j.ev.forEach(e => ev.push({ ...e, sp })));
    if (old && old.ev) old.ev.forEach(e => { if (!ok.some(x => x.sp === e.sp)) ev.push(e); }); // sport sans relevé direct : ancien relevé
    M = { ev, made: ok.length ? Math.min(...ok.map(x => x.j.made)) : old && old.made, live: ok.length };
    at = Date.now();
  }

  // événement Pinnacle du même match (même sport, ±2 h, mêmes équipes, même genre) ; sw = domicile/extérieur inversés
  function pinOf(e, sp) {
    if (!M || !M.ev) return null;
    const h = toks(e.h), a = toks(e.a), fem = femmes(e.lg) || femmes(e.h);
    let best = null;
    for (const p of M.ev) {
      if (p.sp !== sp || Math.abs(p.t - e.t) > 2 * 3600e3 || femmes(p.lg) !== fem || !p.ml) continue;
      const ph = toks(p.h), pa = toks(p.a);
      const sw = !(near(h, ph) && near(a, pa)) && near(h, pa) && near(a, ph);
      if (!(near(h, ph) && near(a, pa)) && !sw) continue;
      const d = Math.abs(p.t - e.t);
      if (!best || d < best.d) best = { p, sw, d };
    }
    return best;
  }
  // analyse de l'app pour ce match (mêmes équipes, ±2 h)
  function appOf(e, analyses) {
    const h = toks(e.h), a = toks(e.a);
    return (analyses || []).find(x => {
      const m = x.match; if (!m || Math.abs(m.ts - e.t) > 2 * 3600e3) return false;
      const H = m.h ? toks(`${m.h.name} ${m.h.short}`) : toks((m.players || [])[0]?.name), A = m.a ? toks(`${m.a.name} ${m.a.short}`) : toks((m.players || [])[1]?.name);
      return (near(h, H) && near(a, A)) || (near(h, A) && near(a, H));
    }) || null;
  }

  function rows(day, analyses) {
    if (!P || P.day !== day) return [];
    return P.ev.map(e => {
      const sp = SPW[e.s] || e.s, o = e.o || null, n = o ? o.length : 0;
      const names = n === 3 ? [e.h, 'Nul', e.a] : [e.h, e.a];
      const r = { e, sp, names, o, pcW: e.pc || null };
      const pin = pinOf(e, sp);
      if (pin) {
        const ml = pin.p.ml, H = pin.sw ? ml.a : ml.h, A = pin.sw ? ml.h : ml.a;
        r.pin = ml.d != null ? [H, ml.d, A] : [H, A];
        r.pinLg = pin.p.lg;
      }
      const an = appOf(e, analyses);
      if (an) {
        r.app = an;
        if (an.p1 !== undefined && an.pX !== undefined && n === 3) r.appP = [an.p1, an.pX, an.p2];
      }
      // probabilités retenues pour le pronostic : app (1N2 du foot) > Pinnacle > Winamax sans marge
      if (r.appP) { r.p = r.appP; r.src = 'app'; }
      else if (r.pin && r.pin.length === n) { r.p = r.pin; r.src = 'pin'; }
      else if (o) { const inv = o.map(x => 1 / x), s = inv.reduce((x, y) => x + y, 0); r.p = inv.map(x => x / s); r.src = 'wx'; }
      if (r.p) { r.best = r.p.indexOf(Math.max(...r.p)); }
      // écart de cote : seulement pari identique des deux côtés (même nombre d'issues, sport comparable)
      if (o && r.pin && r.pin.length === n && COMPARABLE[sp] === n) {
        r.edge = o.map((x, i) => x * r.pin[i] - 1);
        const k = r.edge.indexOf(Math.max(...r.edge));
        if (r.edge[k] > 0 && r.edge[k] < 0.25) r.val = k; // au-delà de 25 % : presque sûrement deux matchs différents mal reliés
      }
      return r;
    }).sort((a, b) => { const n = Date.now(), sa = a.e.t <= n, sb = b.e.t <= n; return sa !== sb ? (sa ? 1 : -1) : a.e.t - b.e.t; }); // matchs commencés à la fin
  }

  const srcTxt = { app: 'analyse de l’app', pin: 'Pinnacle sans marge', wx: 'cotes Winamax sans marge (peu fiable)' };
  function line(r) {
    const e = r.e, now = Date.now();
    const started = e.t <= now;
    const prono = r.p ? `<b>${esc(r.names[r.best])}</b> ${pc(r.p[r.best])}${r.o ? ` · cote ${n2(r.o[r.best])}` : ''}` : '<span class="muted">pas de cote relevée</span>';
    const val = r.val != null ? `<span class="hch" style="background:#e6f2ea;color:#1d6b3a">Valeur ${esc(r.names[r.val])} : ${n2(r.o[r.val])} pour un juste prix de ${n2(1 / r.pin[r.val])} (+${(r.edge[r.val] * 100).toFixed(1).replace('.', ',')} %)</span>` : '';
    const pub = r.pcW && r.p && r.pcW.some(x => x != null) ? ` · parieurs Winamax : ${r.names.map((nm, i) => `${esc(nm)} ${r.pcW[i] ?? '?'} %`).join(', ')}` : '';
    const nc = r.pin && r.o && r.pin.length !== r.o.length ? ' · Pinnacle : vainqueur prolongation comprise, pas comparable au 1N2 Winamax' : '';
    return `<tr${started ? ' style="opacity:.55"' : ''}><td>${hm(e.t)}</td><td>${esc(e.h)} – ${esc(e.a)}<div class="muted" style="font-size:12px">${esc(LAB[r.sp] || e.s)} · ${esc(e.lg || '')}</div></td>
      <td>${prono}<div class="muted" style="font-size:12px">${r.src ? esc(srcTxt[r.src]) : ''}${r.pin && r.src !== 'pin' ? ` · Pinnacle ${r.pin.map(pc).join(' / ')}` : ''}${pub}${nc}</div>${val ? `<div>${val}</div>` : ''}</td></tr>`;
  }

  function html(list) {
    if (!list.length) return '';
    const withO = list.filter(r => r.o).length, withPin = list.filter(r => r.pin).length, vals = list.filter(r => r.val != null && r.e.t > Date.now());
    const madeW = P && Math.max(0, ...P.ev.map(e => e.ot || 0)), madeP = M && M.made;
    const fresh = `Cotes Winamax relevées à ${madeW ? hm(madeW * 1000) : '?'}, Pinnacle ${M && M.live ? 'en direct' : 'relevé'} à ${madeP ? hm(madeP * 1000) : '?'}`;
    let h = `<details class="sect" open><summary>Journée Winamax · ${list.length} matchs · ${withO} avec cote · ${withPin} comparés à Pinnacle · <b>${vals.length} cote${vals.length > 1 ? 's' : ''} au-dessus du juste prix</b></summary>
      <p class="muted" style="margin:6px 0">${esc(fresh)}. « Valeur » = la cote Winamax paie plus que le juste prix de Pinnacle, le bookmaker le plus précis : sur la durée, ces paris rapportent.
      Les cotes bougent : vérifie la cote Winamax avant de jouer.</p>`;
    if (vals.length) h += `<h4>Cotes au-dessus du juste prix</h4><table class="mini">${vals.sort((a, b) => b.edge[b.val] - a.edge[a.val]).map(line).join('')}</table><h4>Tous les matchs</h4>`;
    return h + `<table class="mini">${list.map(line).join('')}</table></details>`;
  }

  async function mount(el, result) {
    if (!el || !result) return;
    await load();
    if (!el.isConnected) return;
    el.innerHTML = html(rows(result.W.key, result.analyses));
  }
  return { load, rows, html, mount };
})();
