/* Version téléphone : quatre écrans pensés pour le doigt (Aujourd'hui, En direct, Mes paris, Plus), dans le style de l'app
   (crème, bleu marine, titres Newsreader, coins à 4 px). Mêmes données que la version ordinateur : rien n'est recalculé ici,
   on lit l'état de l'interface (App.ui.ctx). Actif seulement sur un écran étroit ; l'ordinateur garde ses pages. */
App.tel = (() => {
  const on = () => window.matchMedia('(max-width: 860px)').matches;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n2 = x => (+x).toFixed(2).replace('.', ',');
  const pc = p => Math.round(p * 100) + ' %';
  const hm = ts => new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const lab = s => esc(App.fr ? App.fr.label(s || '') : s);
  const tel = { sp: '', more: false, live: 'mine', add: false, days: 3 };
  const C = () => App.ui.ctx();
  const oddOf = b => { const v = App.valeur && App.valeur.evaluate(b); return v && v.odd ? { odd: v.odd, est: v.status === 'estime', v } : { odd: null, v }; };
  const where = (c, b) => b.comp ? esc(App.fr.comp(b.comp)) : esc(c.SP[b.sport] || ''); // la compétition dit déjà le sport
  const kicker = t => `<span class="tl-k">— ${esc(t)}</span>`;

  /* ---------- Aujourd'hui : pari phare + sélection en liste ---------- */
  function aujourdhui() {
    const c = C(), r = c.state.result, now = Date.now();
    if (!r) return `<section class="tl-card"><div class="tl-pad">${kicker('Pas encore d’analyse')}<p class="tl-txt">L’analyse se fait seule chaque nuit. Si elle n’est pas encore là, lance-la : quelques minutes la première fois.</p><button class="tl-btn" data-run>Analyser</button></div></section>`;
    const played = c.state.played;
    const sports = {}; r.top.forEach(b => { sports[b.sport] = (sports[b.sport] || 0) + 1; });
    const tabs = `<nav class="tl-tabs" aria-label="Sports"><button data-tsp="" class="${tel.sp ? '' : 'on'}">Tous <span>${r.top.length}</span></button>${Object.entries(sports).sort((a, b) => b[1] - a[1])
      .map(([s, n]) => `<button data-tsp="${esc(s)}" class="${tel.sp === s ? 'on' : ''}">${esc(c.SP[s] || s)} <span>${n}</span></button>`).join('')}</nav>`;
    // pari phare : même choix que l'accueil de l'ordinateur (jamais sous 1,40)
    const big = b => { const o = oddOf(b).odd || 1 / b.p; return o >= 1.40 - 1e-9 && 1 / b.p >= 1.40 - 1e-9; };
    const hero = [...new Set([...r.top, ...(r.all || [])])].filter(b => b.ts > now && big(b) && !(App.compo.perteDu(b) >= 0.3)).sort((a, b) => c.selScore(b) - c.selScore(a))[0];
    let h = tabs;
    if (hero && !tel.sp) {
      const o = oddOf(hero), m = hero.a && hero.a.match;
      const teams = m && m.h ? `${esc(m.h.short || m.h.name)} <i>contre</i> ${esc(m.a.short || m.a.name)}` : lab(hero.matchName);
      h += `<section class="tl-card tl-pad">${kicker('Pari phare du jour')}
        <button class="tl-hero" data-tdet="${esc(hero.id)}"><span class="tl-teams">${teams}</span><span class="tl-sub">${where(c, hero)} · ${hm(hero.ts)}</span></button>
        <div class="tl-3"><span><small>Fiabilité</small><b>${pc(hero.p)}</b></span><span><small>Cote mini</small><b>${n2(1 / hero.p)}</b></span><span><small>Winamax</small><b class="${o.odd && o.odd >= 1 / hero.p ? 'up' : ''}">${o.odd ? (o.est ? '≈ ' : '') + n2(o.odd) : '–'}</b></span></div>
        <div class="tl-row2"><span class="tl-bet">${lab(hero.label)}</span>${played.has(hero.id) ? '<span class="tl-on">✓ Joué</span>' : `<button class="tl-btn" data-tdet="${esc(hero.id)}">Je le joue</button>`}</div></section>`;
    }
    const list = r.top.filter(b => (!tel.sp || b.sport === tel.sp) && b.ts > now).sort((a, b) => a.ts - b.ts);
    const shown = tel.more ? list : list.slice(0, 15);
    h += `<section class="tl-card"><div class="tl-head">${kicker(`La sélection · ${list.length}`)}<span>fiab. · Winamax</span></div>
      ${shown.map(b => { const o = oddOf(b); return `<button class="tl-li" data-tdet="${esc(b.id)}"><span class="tl-t">${hm(b.ts)}</span>
        <span class="tl-m"><b>${lab(b.label)}${played.has(b.id) ? ' <em>· Joué</em>' : ''}${App.compo.perteDu(b) >= 0.15 ? ` <em class="tl-ab">· ⚠ ${pc(App.compo.perteDu(b))} des buts absents</em>` : b.adj && (b.adj.why || []).length ? ' <em class="tl-ab">· absents</em>' : ''}</b><small>${lab(b.matchName)}${tel.sp ? '' : ' · ' + esc(c.SP[b.sport] || '')}</small></span>
        <span class="tl-o"><small>${pc(b.p)}</small><b>${o.odd ? n2(o.odd) : '<i title="pas de cote Winamax relevée">–</i>'}</b></span></button>`; }).join('') || '<p class="tl-txt tl-pad">Plus aucun pari à venir aujourd’hui.</p>'}
      ${list.length > shown.length ? `<button class="tl-more" data-tmore>Voir les ${list.length - shown.length} autres paris →</button>` : ''}</section>`;
    const started = r.top.filter(b => b.ts <= now && (!tel.sp || b.sport === tel.sp)).length;
    if (started) h += `<p class="tl-note">${started} pari${started > 1 ? 's' : ''} déjà commencé${started > 1 ? 's' : ''} : onglet <a href="#" data-gotab="live">En direct</a>.</p>`;
    return h;
  }

  /* ---------- Détail d'un pari (feuille qui monte du bas) ---------- */
  function detail(id) {
    const c = C(), b = c.findBet(id); if (!b) return;
    const o = oddOf(b), mini = 1 / b.p, m = b.a && b.a.match, on = c.state.played.has(b.id);
    const teams = m && m.h ? `${esc(m.h.name)} <i>contre</i> ${esc(m.a.name)}` : lab(b.matchName);
    const verdict = !o.odd ? `Pas de cote Winamax relevée pour ce pari : ne le joue qu’à ${n2(mini)} ou plus.`
      : o.odd >= mini ? `Winamax paie ${n2(o.odd)} pour un risque qui vaut ${n2(mini)} : l’écart joue en ta faveur.`
      : `Winamax paie ${n2(o.odd)}, moins que la cote mini (${n2(mini)}) : le pari est trop peu payé.`;
    const notes = (b.notes || []).filter(Boolean).slice(0, 3);
    const head = `<div class="tl-sh">${where(c, b)} · ${hm(b.ts)}</div>`;
    const body = `<div class="tl-det">
      ${kicker('Le match')}<div class="tl-teams big">${teams}</div>
      ${kicker('Le pari')}<h2 class="tl-h2">${lab(b.label)}</h2>
      <div class="tl-3"><span><small>Fiabilité</small><b>${pc(b.p)}</b></span><span><small>Cote mini</small><b>${n2(mini)}</b></span><span><small>Winamax</small><b class="${o.odd && o.odd >= mini ? 'up' : ''}">${o.odd ? (o.est ? '≈ ' : '') + n2(o.odd) : '–'}</b></span></div>
      <p class="tl-verdict">${verdict}</p>
      ${App.compo.perteDu(b) >= 0.15 ? `<p class="tl-absent"><b>⚠ Attention</b> : l’équipe sur laquelle tu mises est privée de ${pc(App.compo.perteDu(b))} de ses buts de la saison (blessés, suspendus).${App.compo.perteDu(b) >= 0.3 ? ' L’app ne la met jamais en pari phare.' : ''}</p>` : ''}
      ${b.adj && (b.adj.why || []).length ? `<div class="tl-absent"><b>${b.adj.src === 'blessures' ? 'Absents connus' : b.adj.src === 'actu' ? 'Actualité' : 'Composition officielle'}</b> : fiabilité ${pc(b.adj.p0)} → <b>${pc(b.p)}</b><ul>${b.adj.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      ${notes.length ? `<ul class="tl-notes">${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div data-src-bet="${esc(b.id)}"></div>
      <nav class="tl-links"><a href="#" data-openbet="${esc(b.id)}">L’analyse complète <span>→</span></a></nav>
      ${b.ts > Date.now() ? `<div class="tl-foot"><label>Mise<input id="tl-mise" inputmode="decimal" placeholder="5,00 €"></label>
        <button class="tl-btn" data-tplay="${esc(b.id)}">${on ? '✓ Joué · retirer' : 'Je le joue'}</button></div>` : '<p class="tl-note">Match commencé : suivi dans En direct.</p>'}</div>`;
    App.ui.sheet(head, body);
  }

  /* ---------- En direct ---------- */
  async function direct() {
    const c = C(), r = c.state.result, now = Date.now();
    const live = b => c.liveByMatch.get(c.matchKey(b.ref)) || c.state.live[b.id] || null;
    const card = (top, title, line, st) => `<section class="tl-card tl-pad"><div class="tl-head0">${kicker(top)}<span class="tl-st ${st === 'in' ? 'in' : ''}">${st === 'in' ? '● ' : ''}${esc(title)}</span></div>${line}</section>`;
    const raw = await App.db.all('history');
    const mine = raw.map(([k, v]) => { v._k = k; return v; }).filter(v => v.type === 'B' && v.played && v.bet && v.bet.ts <= now && v.bet.ts > now - 20 * 3600e3);
    const tabs = `<nav class="tl-tabs"><button data-tlive="mine" class="${tel.live === 'mine' ? 'on' : ''}">Mes paris <span>${mine.length}</span></button><button data-tlive="sel" class="${tel.live === 'sel' ? 'on' : ''}">Toute la sélection <span>${r ? c.liveBets(r).length : 0}</span></button></nav>`;
    let h = tabs;
    if (tel.live === 'mine') {
      if (!mine.length) return h + '<p class="tl-note">Aucun de tes paris n’a commencé dans les dernières heures.</p>';
      mine.sort((a, b) => (a.result ? 1 : 0) - (b.result ? 1 : 0) || b.bet.ts - a.bet.ts).forEach(v => {
        const b = v.bet, stake = v.mise > 0 ? `${n2(v.mise)} € à ` : '', odd = b.wx ? n2(b.wx) : '–';
        if (v.legs) {
          const n = v.legs.length, w = v.legs.filter(l => l.result === 'won').length;
          const bar = `<div class="tl-bar" style="--n:${n}">${v.legs.map(l => `<i class="${l.result === 'won' ? 'w' : l.result === 'lost' ? 'l' : l.ts && l.ts <= now ? 'c' : ''}"></i>`).join('')}</div>`;
          h += card(`Combiné · ${n} matchs`, v.result ? (v.result === 'won' ? 'gagné' : v.result === 'lost' ? 'perdu' : 'remboursé') : `${w} sur ${n}`, `<div class="tl-teams">${stake}cote ${n2(v.odd0 || b.wx || 0)}</div>${bar}`, '');
          return;
        }
        const x = live(b), res = v.result || (x && x.result);
        const state = res ? ({ won: 'gagné', lost: 'perdu', void: 'remboursé' }[res] || res) : x && x.st === 'in' ? 'en cours' : x && x.st === 'post' ? 'terminé' : 'en attente';
        h += card((b.comp ? App.fr.comp(b.comp) : c.SP[b.sport] || ''), x && x.st === 'in' ? (x.detail || 'en cours') : state,
          `<div class="tl-score"><span>${lab(b.matchName)}</span><b>${esc(x && x.score || '')}</b></div><div class="tl-line"><span>${lab(b.label)} · ${stake}${odd}</span><b class="${res === 'won' ? 'up' : res === 'lost' ? 'dn' : ''}">${esc(state)}</b></div>`, x && x.st);
      });
      return h;
    }
    const list = r ? c.liveBets(r) : [];
    if (!list.length) return h + '<p class="tl-note">Aucun match de la sélection en cours. Les scores se mettent à jour chaque minute.</p>';
    list.sort((a, b) => a.ts - b.ts).forEach(b => {
      const x = live(b);
      h += card((b.comp ? App.fr.comp(b.comp) : c.SP[b.sport] || ''), x && x.detail || 'en cours',
        `<div class="tl-score"><span>${lab(b.matchName)}</span><b>${esc(x && x.score || '')}</b></div><div class="tl-line"><span>${lab(b.label)}</span><b>${c.isMet(b.id) ? '✓ condition remplie' : pc(b.p)}</b></div>`, 'in');
    });
    return h;
  }

  /* ---------- Mes paris : les quatre portefeuilles ---------- */
  const ACC = [['mine', 'Mon compte'], ['mymart', 'Ma martingale'], ['app', 'L’app'], ['mart', 'Martingale']];
  async function mesParis() {
    const c = C();
    c.martCfg((await App.engine.settings()).mart);
    if (!ACC.some(a => a[0] === c.state.acct)) c.state.acct = 'mine';
    const acct = c.state.acct, own = acct === 'mine' || acct === 'mymart';
    const raw = await App.db.all('history'); raw.forEach(([k, v]) => { v._k = k; });
    const w = c.ACCTS[acct].f(raw.map(([, v]) => v).filter(v => v.type === 'B'));
    const pr = w.bank - c.APP_START, done = w.rows.filter(x => c.isDone(x.v)), won = done.filter(x => x.v.result === 'won').length;
    const vals = w.curve.map(p => p[1]), lo = Math.min(c.APP_START, ...vals), hi = Math.max(c.APP_START, ...vals), sp = (hi - lo) || 1;
    const y = v => (4 + (1 - (v - lo) / sp) * 36).toFixed(1);
    const path = vals.length > 1 ? vals.map((v, i) => `${i ? 'L' : 'M'}${(i * 358 / (vals.length - 1)).toFixed(1)} ${y(v)}`).join(' ') : '';
    let h = `<header class="tl-top"><nav class="tl-tabs">${ACC.map(([k, n]) => `<button data-tacct="${k}" class="${k === acct ? 'on' : ''}">${n}</button>`).join('')}</nav>
      ${own ? `<button class="tl-btn" data-tadd>${tel.add ? 'Fermer' : '+ Ajouter un pari'}</button>` : ''}</header>`;
    if (own && tel.add) h += `<section class="tl-card tl-pad tl-add">${c.addForm()}</section>`;
    if (w.note) h += `<p class="tl-note">${w.note}</p>`;
    h += `<section class="tl-card tl-pad">${kicker(w.days.length ? `Solde · départ ${n2(c.APP_START)} €` : 'Solde')}
      <div class="tl-bal"><b>${n2(w.bank)} €</b><span class="${pr >= 0 ? 'up' : 'dn'}">${pr >= 0 ? '+' : '−'}${n2(Math.abs(pr))} €</span></div>
      ${path ? `<svg class="tl-spark" viewBox="0 0 358 44" preserveAspectRatio="none" role="img" aria-label="Évolution du solde"><path d="M0 ${y(c.APP_START)}H358" class="b"></path><path d="${path}" class="${pr >= 0 ? 'up' : 'dn'}"></path></svg>` : ''}
      <div class="tl-3"><span><small>Gagnés</small><b>${done.length ? `${won}/${done.length}` : '–'}</b></span><span><small>ROI</small><b class="${pr >= 0 ? 'up' : 'dn'}">${w.staked ? `${pr >= 0 ? '+' : '−'}${Math.abs(pr / w.staked * 100).toFixed(1).replace('.', ',')} %` : '–'}</b></span><span><small>En jeu</small><b>${n2(w.inPlay)} €</b></span></div></section>`;
    if (!w.rows.length) return h + `<p class="tl-note">${c.ACCTS[acct].empty}</p>`;
    const by = {}; w.rows.forEach(x => { (by[x.day] = by[x.day] || []).push(x); });
    const days = Object.keys(by).sort().reverse(), now = Date.now();
    days.slice(0, tel.days).forEach(day => {
      const l = by[day], g = l.reduce((s, x) => s + x.gain, 0), dt = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8));
      h += `<section class="tl-card"><div class="tl-head">${kicker(dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }))}<span class="${g > 0 ? 'up' : g < 0 ? 'dn' : ''}">${g ? (g > 0 ? '+' : '−') + n2(Math.abs(g)) + ' €' : ''}</span></div>
        ${l.map(x => { const v = x.v, b = v.bet, res = v.result;
          const out = res === 'won' ? `<b class="up">+${n2(x.gain)} €</b>` : res === 'lost' ? `<b class="dn">−${n2(Math.abs(x.gain))} €</b>` : res === 'void' ? '<small>remboursé</small>' : `<small>${b.ts > now ? 'à venir' : 'en cours'}</small>`;
          return `<details class="tl-li2"><summary><span class="tl-t">${v.legs ? '–' : hm(b.ts)}</span><span class="tl-m"><b>${lab(b.label)}</b><small>${n2(x.stake)} € à ${n2(x.odd)}${v.legs ? '' : ' · ' + lab(b.matchName)}</small></span><span class="tl-o">${out}</span></summary>
            ${own && v.src ? `<div class="tl-acts"><label>Mise <input class="mise-in" type="number" inputmode="decimal" min="0" step="0.5" value="${x.stake.toFixed(2)}" data-mise="${esc(v._k)}"> €</label><button class="tl-ghost" data-mdel="${esc(v._k)}">Retirer</button></div>` : ''}</details>`; }).join('')}</section>`;
    });
    if (days.length > tel.days) h += `<button class="tl-more" data-tdays>Jours précédents →</button>`;
    return h;
  }

  async function view(tab) {
    if (tab === 'live') return direct();
    if (tab === 'wallet') return mesParis();
    return aujourdhui();
  }

  // clics propres à la version téléphone
  document.addEventListener('click', async e => {
    if (!on()) return;
    const q = s => e.target.closest && e.target.closest(s);
    let el;
    if ((el = q('[data-tsp]'))) { tel.sp = el.dataset.tsp; tel.more = false; App.ui.render(); return; }
    if (q('[data-tmore]')) { tel.more = true; App.ui.render(); return; }
    if ((el = q('[data-tlive]'))) { tel.live = el.dataset.tlive; App.ui.render(); return; }
    if ((el = q('[data-tacct]'))) { C().state.acct = el.dataset.tacct; tel.add = false; tel.days = 3; App.ui.render(); return; }
    if (q('[data-tadd]')) { tel.add = !tel.add; App.ui.render(); return; }
    if (q('[data-tdays]')) { tel.days += 7; App.ui.render(); return; }
    if ((el = q('[data-tdet]'))) { e.preventDefault(); detail(el.dataset.tdet); return; }
    if ((el = q('[data-tplay]'))) {
      const c = C(), r = c.state.result, b = c.findBet(el.dataset.tplay); if (!r || !b) return;
      el.disabled = true;
      const mise = parseFloat(String((document.getElementById('tl-mise') || {}).value || '').replace(',', '.').replace(/[^\d.]/g, ''));
      const played = await App.engine.togglePlayed(r.W.key, b, false);
      if (played) c.state.played.add(b.id); else c.state.played.delete(b.id);
      if (played && mise > 0) for (const k of [`${r.W.key}|B|${b.id}`, `${r.W.key}|B|mm:${b.id}`]) { const v = await App.db.get('history', k); if (v) { v.mise = Math.round(mise * 100) / 100; await App.db.put('history', k, v); } }
      c.close(); App.ui.render();
    }
  });
  return { on, view };
})();
