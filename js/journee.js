/* Journée Winamax complète : TOUS les matchs proposés par Winamax (relevé du téléphone ou du PC, en-ligne/programme-winamax.json,
   avec la cote du pari principal et la part des parieurs Winamax), chacun avec un pronostic :
   - l'analyse de l'app quand elle existe ;
   - sinon le juste prix de Pinnacle (bookmaker de référence, sans sa marge, /api/pin en direct, sinon en-ligne/marche.json) ;
   - sinon la bourse Matchbook (/api/bourse : prix entre parieurs, milieu parier/contrer, marchés liquides seulement) ;
   - sinon les cotes Winamax elles-mêmes, marge retirée (moins fiable, signalé).
   VALEUR : quand la cote Winamax dépasse le juste prix (moyenne Pinnacle + bourse quand les deux existent, et la cote doit battre
   chacun), le pari rapporte en moyenne. Comparaison seulement entre paris identiques : 1N2 contre 1N2 (foot), vainqueur contre
   vainqueur (basket, volley, tennis, foot US). Hockey, handball et rugby : Winamax propose le 1N2 du temps réglementaire,
   Pinnacle le vainqueur prolongation comprise (pas comparable) ; la bourse propose ce 1N2 hors prolongation (comparable). */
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
  // les deux sens possibles (« Manchester City – Manchester United », « Young Africans – Club Africain ») : le plus ressemblant
  // gagne, en comptant tous les mots (même « city », « united ») ; même règle que outils/valeurs.py
  const mots = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(w => w.length >= 2).map(w => ALIAS[w] || w);
  const ress = (A, B) => A.reduce((s, x) => s + (B.includes(x) ? 2 : B.some(y => x.length >= 4 && y.length >= 4 && x.startsWith(y.slice(0, 4)) && y.startsWith(x.slice(0, 4))) ? 1 : 0), 0);
  const inverse = (eh, ea, ph, pa) => { const E = mots(eh), F = mots(ea), P = mots(ph), Q = mots(pa); return ress(E, Q) + ress(F, P) > ress(E, P) + ress(F, Q); };

  let P = null, M = null, B = null, VV = null, PB = null, at = 0;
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
    // bourse Matchbook en direct (prix entre parieurs, sans marge) : deuxième juste prix, et seul comparable en hockey/rugby (1N2 hors prolongation)
    const bx = await Promise.all(sports.map(sp => Promise.race([
      fetch(`/api/bourse?sp=${PINID[sp]}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
      new Promise(r => setTimeout(() => r(null), 15000))]).then(j => j && j.ev && j.ev.length ? { sp, j } : null)));
    const bOk = bx.filter(Boolean);
    // la bourse refuse souvent le serveur en ligne : relevé publié par le PC (chaque heure) et GitHub (3 h), ignoré après 4 h
    const bOld = bOk.length < sports.length ? await get('bourse') : null;
    const bFresh = bOld && bOld.ev && Date.now() / 1000 - bOld.made < 4 * 3600;
    const bev = [];
    bOk.forEach(({ sp, j }) => j.ev.forEach(e => bev.push({ ...e, sp })));
    if (bFresh) bOld.ev.forEach(e => { if (!bOk.some(x => x.sp === e.sp)) bev.push(e); });
    B = { ev: bev, live: bOk.length > 0, made: bOk.length ? Math.floor(Date.now() / 1000) : bFresh ? bOld.made : 0 };
    VV = await get('valeurs'); // suivi des cotes au-dessus du juste prix (outils/valeurs.py, chaque heure)
    PB = await get('parieurs'); // parieurs Winamax contre bookmaker : qui a raison ? (même passage)
    const old = await get('marche');
    const ev = [];
    ok.forEach(({ sp, j }) => j.ev.forEach(e => ev.push({ ...e, sp })));
    if (old && old.ev) old.ev.forEach(e => { if (!ok.some(x => x.sp === e.sp)) ev.push(e); }); // sport sans relevé direct : ancien relevé
    M = { ev, made: ok.length ? Math.min(...ok.map(x => x.j.made)) : old && old.made, live: ok.length };
    at = Date.now();
  }

  // événement Pinnacle du même match (même sport, ±2 h, mêmes équipes, même genre) ; sw = domicile/extérieur inversés
  const pinOf = (e, sp) => matchIn(M && M.ev, e, sp), xchOf = (e, sp) => matchIn(B && B.ev, e, sp);
  function matchIn(list, e, sp) {
    if (!list) return null;
    const h = toks(e.h), a = toks(e.a), fem = femmes(e.lg) || femmes(e.h);
    let best = null;
    for (const p of list) {
      if (p.sp !== sp || Math.abs(p.t - e.t) > 2 * 3600e3 || femmes(p.lg) !== fem || !p.ml) continue;
      const ph = toks(p.h), pa = toks(p.a);
      const droit = near(h, ph) && near(a, pa), envers = near(h, pa) && near(a, ph);
      if (!droit && !envers) continue;
      const sw = envers && (!droit || inverse(e.h, e.a, p.h, p.a));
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
      const xb = xchOf(e, sp);
      if (xb) {
        const ml = xb.p.ml, H = xb.sw ? ml.a : ml.h, A = xb.sw ? ml.h : ml.a;
        r.xch = ml.d != null ? [H, ml.d, A] : [H, A];
      }
      const an = appOf(e, analyses);
      if (an) {
        r.app = an;
        if (an.p1 !== undefined && an.pX !== undefined && n === 3) r.appP = [an.p1, an.pX, an.p2];
      }
      // probabilités retenues pour le pronostic : app (1N2 du foot) > Pinnacle > bourse > Winamax sans marge
      if (r.appP) { r.p = r.appP; r.src = 'app'; }
      else if (r.pin && r.pin.length === n) { r.p = r.pin; r.src = 'pin'; }
      else if (r.xch && r.xch.length === n) { r.p = r.xch; r.src = 'xch'; }
      else if (o) { const inv = o.map(x => 1 / x), s = inv.reduce((x, y) => x + y, 0); r.p = inv.map(x => x / s); r.src = 'wx'; }
      if (r.p) { r.best = r.p.indexOf(Math.max(...r.p)); }
      // juste prix = Pinnacle et/ou bourse, seulement pari identique des deux côtés (même nombre d'issues ; Pinnacle : sport comparable,
      // la bourse donne le 1N2 hors prolongation en hockey et rugby) ; les deux présents : moyenne, et la valeur doit tenir face à chacun
      const fr = [];
      if (r.pin && r.pin.length === n && COMPARABLE[sp] === n) fr.push(['pin', r.pin]);
      if (r.xch && r.xch.length === n) fr.push(['xch', r.xch]);
      if (o && fr.length) {
        r.fair = o.map((_, i) => fr.reduce((s, [, f]) => s + f[i], 0) / fr.length);
        r.fairSrc = fr.map(x => x[0]).join('+');
        r.edge = o.map((x, i) => x * r.fair[i] - 1);
        const k = r.edge.indexOf(Math.max(...r.edge));
        const tous = fr.every(([, f]) => o[k] * f[k] > 1);
        if (r.edge[k] > 0 && r.edge[k] < 0.25 && tous) r.val = k; // au-delà de 25 % : presque sûrement deux matchs différents mal reliés
      }
      return r;
    }).sort((a, b) => { const n = Date.now(), sa = a.e.t <= n, sb = b.e.t <= n; return sa !== sb ? (sa ? 1 : -1) : a.e.t - b.e.t; }); // matchs commencés à la fin
  }

  const srcTxt = { app: 'analyse de l’app', pin: 'Pinnacle sans marge', xch: 'bourse Matchbook (prix entre parieurs)', wx: 'cotes Winamax sans marge (peu fiable)' };
  const fairTxt = { pin: 'selon Pinnacle', xch: 'selon la bourse', 'pin+xch': 'confirmé par Pinnacle et la bourse' };
  function line(r) {
    const e = r.e, now = Date.now();
    const started = e.t <= now;
    const prono = r.p ? `<b>${esc(r.names[r.best])}</b> ${pc(r.p[r.best])}${r.o ? ` · cote ${n2(r.o[r.best])}` : ''}` : '<span class="muted">pas de cote relevée</span>';
    const val = r.val != null ? `<span class="hch" style="background:#e6f2ea;color:#1d6b3a">Valeur ${esc(r.names[r.val])} : ${n2(r.o[r.val])} pour un juste prix de ${n2(1 / r.fair[r.val])} (+${(r.edge[r.val] * 100).toFixed(1).replace('.', ',')} %, ${fairTxt[r.fairSrc]})</span>` : '';
    const pub = r.pcW && r.p && r.pcW.some(x => x != null) ? ` · parieurs Winamax : ${r.names.map((nm, i) => `${esc(nm)} ${r.pcW[i] ?? '?'} %`).join(', ')}` : '';
    const nc = r.pin && r.o && r.pin.length !== r.o.length && !r.fair ? ' · Pinnacle : vainqueur prolongation comprise, pas comparable au 1N2 Winamax' : '';
    const xt = r.xch ? ` · Bourse Matchbook : ${r.xch.map((x, i) => `${esc((r.xch.length === r.names.length ? r.names : (r.xch.length === 2 ? [e.h, e.a] : [e.h, 'Nul', e.a]))[i])} ${pc(x)}`).join(', ')}` : '';
    return `<tr${started ? ' style="opacity:.55"' : ''}><td>${hm(e.t)}</td><td>${esc(e.h)} – ${esc(e.a)}<div class="muted" style="font-size:12px">${esc(LAB[r.sp] || e.s)} · ${esc(e.lg || '')}</div></td>
      <td>${prono}<div class="muted" style="font-size:12px">${r.src ? esc(srcTxt[r.src]) : ''}${pinTxt(r)}${xt}${pub}${nc}</div>${val ? `<div>${val}</div>` : ''}</td></tr>`;
  }
  // Pinnacle sur chaque ligne : probabilité juste de chaque issue (Pinnacle ne publie pas la répartition de ses parieurs)
  function pinTxt(r) {
    if (!r.pin) return ' · pas de prix Pinnacle pour ce match';
    const same = r.pin.length === r.names.length;
    const lab = same ? r.names : (r.pin.length === 2 ? [r.e.h, r.e.a] : [r.e.h, 'Nul', r.e.a]);
    return ` · Pinnacle (juste prix) : ${r.pin.map((x, i) => `${esc(lab[i])} ${pc(x)}`).join(', ')}`;
  }

  // Bilan du suivi : chaque cote notée au-dessus du juste prix, mise de 1, réglée sur le résultat ; « prix de clôture battu » =
  // la cote notée reste au-dessus du dernier juste prix vu avant le match (meilleur signe d'un gain sur la durée)
  const sg = (x, d = 1) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');
  function bilan() {
    const v = (VV && VV.v) || [];
    const dep = VV && VV.depuis ? `depuis le ${VV.depuis}` : 'à partir d’aujourd’hui';
    if (!v.length) return `<p class="muted" style="margin:6px 0"><b>Suivi des cotes au-dessus du juste prix</b> ${esc(dep)} : aucune notée pour l’instant (le PC regarde chaque heure).</p>`;
    const reg = v.filter(x => x.r === 'g' || x.r === 'p'), gg = reg.filter(x => x.r === 'g').length;
    const gain = reg.reduce((s, x) => s + (x.r === 'g' ? x.o - 1 : -1), 0), att = reg.reduce((s, x) => s + x.edge, 0);
    const clos = v.filter(x => x.pf && x.t <= Date.now() && x.r !== 'a'), battu = clos.filter(x => x.o * x.pf > 1).length;
    const clv = clos.length ? clos.reduce((s, x) => s + x.o * x.pf - 1, 0) / clos.length : 0;
    const res = { g: '✅ gagné', p: '❌ perdu', a: 'annulé' };
    const lig = v.slice().sort((a, b) => b.t - a.t).slice(0, 30).map(x => `<tr><td>${new Date(x.t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} ${hm(x.t)}</td>
      <td>${esc(x.h)} – ${esc(x.a)}<div class="muted" style="font-size:12px">${esc(LAB[x.sp] || x.sp)} · ${esc(x.lg || '')}</div></td>
      <td><b>${esc(x.issue)}</b> à ${n2(x.o)}<div class="muted" style="font-size:12px">juste prix ${n2(1 / x.p)} quand noté (${sg(x.edge * 100)} %)${x.pf && x.pf !== x.p ? `, ${n2(1 / x.pf)} au départ` : ''}</div></td>
      <td>${x.r ? res[x.r] : x.t <= Date.now() ? '⏳ en cours' : 'à venir'}</td></tr>`).join('');
    return `<details style="margin:6px 0"><summary><b>Suivi : est-ce que ces cotes rapportent ?</b> ${esc(dep)} · ${v.length} notée${v.length > 1 ? 's' : ''} · ${reg.length} réglée${reg.length > 1 ? 's' : ''}${reg.length ? ` · ${gg} gagnée${gg > 1 ? 's' : ''} · gain ${sg(gain, 2)} (mise 1 par pari), attendu ${sg(att, 2)}` : ''}${clos.length ? ` · prix de clôture battu ${battu}/${clos.length} (${sg(clv * 100)} % en moyenne)` : ''}</summary>
      <p class="muted" style="margin:6px 0">Chaque cote Winamax au-dessus du juste prix est notée une fois (mise fictive de 1), puis réglée sur le résultat.
      Il faut au moins une centaine de paris réglés pour juger : avant, la chance domine. Le meilleur signe plus tôt : la cote notée reste au-dessus du juste prix au coup d’envoi (« prix de clôture battu »).</p>
      <table class="mini">${lig}</table></details>`;
  }

  // Parieurs Winamax contre bookmaker : quand ils ne sont pas d'accord sur le favori, qui a eu raison ? (outils/valeurs.py)
  // court = une phrase (en tête de « Cotes en mouvement ») ; sinon bloc détaillé (Journée Winamax)
  function parieursHtml(court) {
    const b = PB, pc1 = (x, n) => n ? Math.round(x / n * 100) + ' %' : '–';
    if (!b || !b.n) {
      const t = `<b>Parieurs contre bookmaker : qui a raison ?</b> mesure démarrée le ${esc((b && b.depuis) || 'aujourd’hui')} (le % des parieurs Winamax n’existait pas avant dans l’app) : premiers matchs réglés dans quelques heures, verdict fiable après quelques centaines de matchs.`;
      return court ? `<p class="muted" style="margin:6px 0 8px">${t}</p>` : `<p class="muted" style="margin:6px 0">${t}</p>`;
    }
    const phrase = `<b>Parieurs Winamax contre bookmaker</b> (depuis le ${esc(b.depuis)}, ${b.n} matchs) : le favori des parieurs a gagné ${pc1(b.pub_ok, b.n)} des matchs, celui du bookmaker ${pc1(b.book_ok, b.n)}.`
      + (b.desaccord ? ` Quand ils n’étaient pas d’accord (${b.desaccord} matchs) : le bookmaker a eu raison <b>${b.des_book} fois</b>, les parieurs <b>${b.des_pub} fois</b>${b.des_aucun ? `, aucun des deux ${b.des_aucun} fois` : ''}.` : '')
      + (b.n < 300 ? ' <i>Encore trop peu de matchs pour conclure.</i>' : '');
    if (court) return `<p style="margin:6px 0 8px">${phrase}</p>`;
    const ec = (b.ecarts || []).map(x => `<tr><td>${esc(x.lab)}</td><td class="n">${x.n}</td><td class="n">${String(x.pub).replace('.', ',')} %</td><td class="n">${String(x.book).replace('.', ',')} %</td><td class="n"><b>${String(x.reel).replace('.', ',')} %</b></td></tr>`).join('');
    const rc = (b.recents || []).map(x => `<tr><td>${new Date(x.t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} ${hm(x.t)}</td><td>${esc(x.m)}<div class="muted" style="font-size:12px">${esc(LAB[x.sp] || x.sp)}</div></td>
      <td>${esc(x.pub[0])} (${x.pub[1]} %)</td><td>${esc(x.book[0])} (${x.book[1]} %)</td><td>${x.res === x.book[0] ? '🏦 bookmaker' : x.res === x.pub[0] ? '👥 parieurs' : 'aucun'} <span class="muted">(${esc(x.res)})</span></td></tr>`).join('');
    return `<details style="margin:6px 0"><summary>${phrase}</summary>
      <p class="muted" style="margin:6px 0">« Parieurs » = part des parieurs Winamax sur chaque issue, relevée avant le coup d’envoi. « Bookmaker » = chance donnée par le juste prix de Pinnacle et de la bourse (à défaut : la cote Winamax sans sa marge). « Réel » = ce qui est vraiment arrivé.</p>
      ${ec ? `<table class="mini"><tr class="muted"><td>Écart parieurs – bookmaker sur une issue</td><td class="n">Issues</td><td class="n">Parieurs</td><td class="n">Bookmaker</td><td class="n">Réel</td></tr>${ec}</table>` : ''}
      ${rc ? `<h4>Derniers désaccords</h4><table class="mini"><tr class="muted"><td></td><td>Match</td><td>Choix des parieurs</td><td>Choix du bookmaker</td><td>Qui avait raison</td></tr>${rc}</table>` : ''}</details>`;
  }

  function html(list) {
    if (!list.length) return '';
    const withO = list.filter(r => r.o).length, withPin = list.filter(r => r.pin).length, withX = list.filter(r => r.xch).length;
    const vals = list.filter(r => r.val != null && r.e.t > Date.now());
    const madeW = P && Math.max(0, ...P.ev.map(e => e.ot || 0)), madeP = M && M.made;
    const fresh = `Cotes Winamax relevées à ${madeW ? hm(madeW * 1000) : '?'}, Pinnacle ${M && M.live ? 'en direct' : 'relevé'} à ${madeP ? hm(madeP * 1000) : '?'}`;
    let h = `<details class="sect" open><summary>Journée Winamax · ${list.length} matchs · ${withO} avec cote · ${withPin} avec Pinnacle · ${withX} avec la bourse · <b>${vals.length} cote${vals.length > 1 ? 's' : ''} au-dessus du juste prix</b></summary>
      <p class="muted" style="margin:6px 0">${esc(fresh)}, bourse Matchbook ${B && B.live ? 'en direct' : B && B.made ? 'relevée à ' + hm(B.made * 1000) : 'indisponible'}. « Valeur » = la cote Winamax paie plus que le juste prix (Pinnacle, le bookmaker le plus précis, et la bourse Matchbook, où les parieurs fixent les prix entre eux, sans marge) : sur la durée, ces paris rapportent.
      Les cotes bougent : vérifie la cote Winamax avant de jouer.</p>${bilan()}${parieursHtml(false)}`;
    if (vals.length) h += `<h4>Cotes au-dessus du juste prix</h4><table class="mini">${vals.sort((a, b) => b.edge[b.val] - a.edge[a.val]).map(line).join('')}</table><h4>Tous les matchs</h4>`;
    return h + `<table class="mini">${list.map(line).join('')}</table></details>`;
  }

  async function mount(el, result) {
    if (!el || !result) return;
    await load();
    if (!el.isConnected) return;
    el.innerHTML = html(rows(result.W.key, result.analyses));
  }
  // match Winamax e contre deux noms d'équipe (H, A) : 'droit', 'envers' ou null (même règle que matchIn ; utilisé par App.cotes.track)
  function pair(e, H, A) {
    const h = toks(e.h), a = toks(e.a), ph = toks(H), pa = toks(A);
    const droit = near(h, ph) && near(a, pa), envers = near(h, pa) && near(a, ph);
    if (!droit && !envers) return null;
    return envers && (!droit || inverse(e.h, e.a, H, A)) ? 'envers' : 'droit';
  }
  // pari de l'analyse -> match Winamax et numéro de l'issue dans le pari principal (1N2 ou vainqueur) ; null si autre type de pari
  function teamsOf(b) {
    const m = b.a && b.a.match;
    if (m && m.h && m.a) return [`${m.h.name || ''} ${m.h.short || ''}`, `${m.a.name || ''} ${m.a.short || ''}`];
    if (m && m.players && m.players.length === 2) return [m.players[0].name, m.players[1].name];
    const p = String(b.matchName || '').split(/\s+(?:-|–|vs\.?)\s+/i);
    return p.length === 2 ? p : null;
  }
  function wxOf(b, ev) {
    const s = b && b.settle;
    if (!s || !ev || !b.ts) return null;
    const i3 = s.k === '1x2' && /^[1X2]$/.test(String(s.sel)) ? '1X2'.indexOf(String(s.sel)) : -1;
    const i2 = s.k === 'win' ? (s.who === 0 || s.who === 'h' ? 0 : 1) : -1;
    if (i3 < 0 && i2 < 0) return null;
    const T = teamsOf(b);
    if (!T) return null;
    for (const e of ev) {
      const oh = e.oh || (e.o && e.ot ? [[e.ot, e.o]] : null), n = oh ? oh[0][1].length : e.o ? e.o.length : 0;
      if (!n || Math.abs(e.t - b.ts) > 2 * 3600e3 || (i3 >= 0 && n !== 3) || (i2 >= 0 && n !== 2)) continue;
      const pr = pair(e, T[0], T[1]);
      if (!pr) continue;
      const i = i3 >= 0 ? i3 : i2;
      return { e, i: pr === 'envers' ? n - 1 - i : i };
    }
    return null;
  }
  // parieurs Winamax contre bookmaker pour un pari : part des parieurs sur cette issue et juste prix (Pinnacle et/ou bourse ;
  // à défaut la cote Winamax sans sa marge). Appeler après load().
  function infoFor(b) {
    const w = P && wxOf(b, P.ev);
    if (!w || !w.e.pc || w.e.pc[w.i] == null) return null;
    const e = w.e, sp = SPW[e.s] || e.s, n = (e.o || []).length;
    const fr = [], pin = pinOf(e, sp), xb = xchOf(e, sp), pr = m => { const ml = m.p.ml, H = m.sw ? ml.a : ml.h, A = m.sw ? ml.h : ml.a; return ml.d != null ? [H, ml.d, A] : [H, A]; };
    if (pin && pr(pin).length === n && COMPARABLE[sp] === n) fr.push(['Pinnacle', pr(pin)]);
    if (xb && pr(xb).length === n) fr.push(['la bourse', pr(xb)]);
    let f, src;
    if (fr.length) { f = fr.reduce((s, [, x]) => s + x[w.i], 0) / fr.length; src = fr.map(x => x[0]).join(' et '); }
    else if (e.o) { const inv = e.o.map(x => 1 / x), s = inv.reduce((x, y) => x + y, 0); f = inv[w.i] / s; src = 'Winamax (cote sans marge)'; }
    return f ? { pub: e.pc[w.i] / 100, f, src } : null;
  }
  return { load, rows, html, mount, pair, wxOf, infoFor, parieursHtml };
})();
