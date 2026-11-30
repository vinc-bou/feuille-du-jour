/* Habit « Ivoire & Encre » : bandeau de cotation (heure de Paris, date, cotes qui bougent), trait glissant sous l'onglet,
   fondu court entre les pages, bouton Jour / Nuit. Aucun calcul ici : seulement l'apparence. */
(function () {
  const KEY = 'iv-theme', root = document.documentElement;
  const saved = (() => { try { return localStorage.getItem(KEY); } catch (e) { return null; } })();
  root.dataset.theme = saved === 'dark' ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  const paint = () => { if (meta) meta.content = root.dataset.theme === 'dark' ? '#121212' : '#141518'; };
  paint();

  function tape() {
    const el = document.createElement('div');
    el.className = 'tape';
    el.innerHTML = `<div class="tape-in"><div class="tp-time"><span class="tp-dot"></span><span class="tp-clock" id="ivck">--:--:--</span><span class="tp-tz">PARIS</span></div>
      <div class="tp-date" id="ivcd"></div><div class="tp-run"><div class="tp-track" id="ivtr"></div></div><div class="tp-st" id="ivst"></div>
      <button class="tp-theme" id="ivth" type="button" title="Changer l’apparence">${root.dataset.theme === 'dark' ? 'Jour' : 'Nuit'}</button></div>`;
    document.body.prepend(el);
    // cotes qui défilent : ouverture au relâchement de la souris (le texte bouge, le « clic » classique se perd)
    el.addEventListener('pointerup', e => { const g = e.target.closest && e.target.closest('.tk-go'); if (g && window.App && App.ui && App.ui.open) { e.preventDefault(); App.ui.open(g.dataset.openbet); } });
    el.addEventListener('click', e => { if (e.target.closest && e.target.closest('.tk-go')) { e.stopPropagation(); e.preventDefault(); } }, true);
    // « Bonjour vinc » (avec l'écusson du club) tout à gauche du bandeau
    const wm = document.querySelector('.top .wordmark'); if (wm) { wm.classList.add('ivgreet'); el.querySelector('.tape-in').prepend(wm); }
    const ck = el.querySelector('#ivck'), cd = el.querySelector('#ivcd'), o = { timeZone: 'Europe/Paris' };
    const tick = () => { const n = new Date();
      ck.textContent = n.toLocaleTimeString('fr-FR', { ...o, hour: '2-digit', minute: '2-digit', second: '2-digit' });
      cd.textContent = n.toLocaleDateString('fr-FR', { ...o, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }); };
    tick(); setInterval(tick, 1000);
    el.querySelector('#ivth').onclick = e => {
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, root.dataset.theme); } catch (x) {}
      e.target.textContent = root.dataset.theme === 'dark' ? 'Jour' : 'Nuit'; paint();
    };
  }

  // cotes Winamax qui ont bougé (mêmes relevés que « Cotes en mouvement ») + état du direct
  const nf = (x, d = 2) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const up = s => String(s || '').toUpperCase();
  let lastSig = '';
  const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function feed() {
    const tr = document.getElementById('ivtr'), st = document.getElementById('ivst');
    if (!tr || !window.App || !App.ui || !App.ui.result) return;
    const r = App.ui.result();
    if (!r) return;
    const seen = new Set(), items = [], now = Date.now();
    [...(r.top || []), ...(r.all || []).filter(b => b.p >= 0.4 && b.ts > now)].forEach(b => {
      if (!b || seen.has(b.id) || !App.cotes || !App.cotes.track) return; seen.add(b.id);
      const t = App.cotes.track(b); if (!t || t.length < 2) return;
      const o0 = t[0].odd, o1 = t[t.length - 1].odd, ch = o1 / o0 - 1;
      if (Math.abs(ch) < 0.03) return;
      const lab = App.fr ? App.fr.label(b.label) : b.label, m = App.fr ? App.fr.label(b.matchName) : b.matchName;
      items.push({ ch, h: `<span class="tk-go" data-openbet="${esc(b.id)}" title="Voir l’analyse du match">${up(m)} · ${up(lab)} <b>${nf(o1)}</b> <span class="${ch > 0 ? 'u' : 'd'}">${ch > 0 ? '▲' : '▼'} ${nf(Math.abs(ch) * 100, 1)} %</span></span>` });
    });
    items.sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch));
    const html = items.slice(0, 18).map(x => x.h).join('') || `<span>${(r.analyses || []).length} MATCHS ANALYSÉS · ${r.all ? r.all.length : (r.top || []).length} PARIS CALCULÉS · ${App.cotes && App.cotes.meta && (App.cotes.meta() || {}).n > 40 ? 'AUCUNE COTE N’A ENCORE BOUGÉ AUJOURD’HUI' : `SEULEMENT ${(App.cotes && App.cotes.meta && (App.cotes.meta() || {}).n) || 0} COTES WINAMAX RELEVÉES AUJOURD’HUI (QUOTA DU MOIS PRESQUE ÉPUISÉ)`}</span>`;
    if (html !== lastSig) { lastSig = html; tr.innerHTML = html + html; tr.style.animationDuration = Math.max(40, items.length * 9) + 's'; }
    const live = (r.top || []).filter(b => b.ts <= now && b.ts > now - 2.5 * 3600e3).length;
    const next = (r.top || []).filter(b => b.ts > now).sort((a, b) => a.ts - b.ts)[0];
    st.innerHTML = `${live ? `<i>●</i> ${live} EN DIRECT · ` : ''}${next ? 'PROCHAIN ' + new Date(next.ts).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }) : ''}`;
  }

  // trait sous l'onglet actif, qui glisse d'un onglet à l'autre
  function bar() {
    const nav = document.getElementById('tabs'); if (!nav) return;
    const b = document.createElement('i'); b.className = 'ivbar'; nav.appendChild(b);
    const place = () => { const on = nav.querySelector('button.on'); if (!on) { b.style.width = '0'; return; }
      b.style.width = on.offsetWidth + 'px'; b.style.transform = `translateX(${on.offsetLeft}px)`; };
    new MutationObserver(place).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', place); setTimeout(place, 300); place();
  }

  // fondu court quand on change de page (pas lors des rafraîchissements automatiques)
  function fade() {
    const view = document.getElementById('view'); if (!view) return;
    let pending = false;
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-tab]'); if (!t || t.classList.contains('on')) return;
      pending = true; view.classList.remove('ivin'); view.classList.add('ivout');
      setTimeout(() => { if (pending) { pending = false; view.classList.remove('ivout'); } }, 900);
    }, true);
    new MutationObserver(() => { if (!pending) return; pending = false; view.classList.remove('ivout'); scrollTo({ top: 0 });
      view.classList.remove('ivin'); void view.offsetWidth; view.classList.add('ivin'); }).observe(view, { childList: true });
  }

  // ordinateur : recherche, jours et « Analyser » sur la même ligne que les onglets (on déplace le bloc, ses boutons gardent leurs actions)
  function oneLine() {
    const rail = document.querySelector('.rail'), top = document.querySelector('.top'), main = document.querySelector('.mainc');
    if (!rail || !top || !main) return;
    const mq = matchMedia('(min-width: 861px)');
    const put = () => { if (mq.matches) { if (top.parentElement !== rail) rail.appendChild(top); }
      else if (top.parentElement !== main) main.prepend(top); };
    put(); mq.addEventListener('change', put);
  }
  const start = () => { tape(); oneLine(); bar(); fade(); feed(); setInterval(feed, 30000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
