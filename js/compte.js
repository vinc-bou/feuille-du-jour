/* Réglages > Mon compte : compte connecté, changement de mot de passe, déconnexion,
   et pour l'administrateur la gestion des comptes (créer, remettre un mot de passe, supprimer). */
App.compte = (() => {
  const H = { 'Content-Type': 'application/json', 'X-Analyste': '1' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = t => t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'jamais';
  const html = () => '<fieldset id="compte"><legend>Mon compte</legend><span class="muted">Chargement…</span></fieldset>';
  const call = async (url, method, body) => {
    const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.err || 'Erreur');
    return j;
  };
  async function fill() {
    const box = document.getElementById('compte');
    if (!box) return;
    const me = App.backup.who();
    if (!me) { box.innerHTML = '<legend>Mon compte</legend><span class="muted">Version locale : pas de compte.</span>'; return; }
    let h = `<legend>Mon compte</legend><p style="margin:0 0 8px">Connecté : <b>${esc(me.id)}</b>${me.admin ? ' (administrateur)' : ''} — vos données sont synchronisées sur tous vos appareils.</p>
      <div class="acct-row" style="margin:0 0 10px"><span><b>Identifiant de connexion</b><br><code>${esc(me.id)}</code></span><span class="muted">Mot de passe protégé — il ne peut pas être relu ni affiché.</span></div>`;
    h += `<details${App.club.get() ? '' : ' open'}><summary>Ma fiche${App.club.get() ? ` (${esc(App.club.get().pseudo)})` : ' — à compléter'}</summary>${App.club.form(App.club.get())}</details>`;
    if (!me.admin) h += `<p class="muted" style="margin:0 0 8px">Vos paris « Joué » sont visibles par l’administrateur (statistiques du groupe).</p>`;
    h += `<details><summary>Définir un nouveau mot de passe</summary><p class="muted">L’ancien mot de passe n’est jamais affiché. Saisissez-le pour en choisir un nouveau.</p><div class="acct-form">
      <input type="text" name="username" autocomplete="username" value="${esc(me.id)}" readonly tabindex="-1" aria-hidden="true" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">
      <input type="password" id="pw-old" placeholder="Mot de passe actuel" autocomplete="current-password">
      <input type="password" id="pw-new" placeholder="Nouveau (8 caractères au moins)" autocomplete="new-password">
      <button class="btn2" data-acct="pw">Enregistrer le nouveau mot de passe</button></div></details>`;
    if (me.admin) {
      let list = [];
      try { list = await call('/api/comptes', 'GET'); } catch (e) { /* rien */ }
      h += `<p class="muted" style="margin:10px 0 6px">Comptes (${list.length}) :</p>` + (list.length ? list.map(u => `<div class="acct-row"><b>${esc(u.id)}</b>${u.profil ? ` <span>${esc(u.profil.pseudo)} · ${esc(u.profil.age)} ans · ${esc(u.profil.region || '')}${u.profil.club ? ' · ' + esc(u.profil.club.name) : ''}${u.profil.mail ? ' · ' + esc(u.profil.mail) : ''}</span>` : ' <span class="muted">fiche non remplie</span>'}
        <span class="muted">dernière connexion : ${day(u.last)}</span>
        <button class="btn2" data-acct="partages" data-id="${esc(u.id)}">Partages</button>
        <button class="btn2" data-acct="reset" data-id="${esc(u.id)}">Nouveau mot de passe</button>
        <button class="btn2" data-acct="del" data-id="${esc(u.id)}">Supprimer</button></div>`).join('') : '<p class="muted">Aucun compte pour l’instant.</p>')
        + `<div class="acct-form" style="margin-top:8px"><input id="inv-id" placeholder="Identifiant de l’invité (ex. : paul)" autocapitalize="none" autocomplete="off">
        <button class="btn2" data-acct="invite">Créer l’invitation (lien + QR)</button></div>
        <div id="inv-box"></div><div id="partages-box"></div>
        <details style="margin-top:8px"><summary>Mot de passe direct (sans invitation)</summary><div class="acct-form">
        <input id="nu-id" placeholder="Identifiant (ex. : paul)" autocapitalize="none" autocomplete="off">
        <input id="nu-pw" placeholder="Mot de passe (8 caractères au moins)" autocomplete="off">
        <button class="btn2" data-acct="new">Créer</button></div></details>
        <p style="margin:10px 0 0"><button class="btn2" data-acct="joues">Paris joués des adhérents</button></p><div id="joues"></div>`;
    }
    if (!me.admin) h += await partagesMoi();
    h += `<p style="margin:10px 0 0"><a class="btn2" href="/deconnexion">Se déconnecter</a> <a class="btn2" href="/cgu" target="_blank">Conditions d’utilisation</a> <span id="acct-msg" class="muted"></span></p>
      <p class="muted" style="margin:8px 0 0">Jouer comporte des risques. Aide : Joueurs Info Service 09 74 75 13 13.</p>`;
    box.innerHTML = h;
    App.club.loadTeams();
  }
  /* Statistiques par adhérent : gain calculé pour 1 unité misée par pari, avec la cote Winamax du matin quand on l'a */
  const RES = { won: ['Gagné', 'var(--good, #3ccf7a)'], lost: ['Perdu', 'var(--bad, #ff6b6b)'], void: ['Remboursé', 'inherit'] };
  function joues(list) {
    const rows = list.map(u => {
      const b = u.bets, done = b.filter(x => x.result === 'won' || x.result === 'lost');
      const won = done.filter(x => x.result === 'won').length;
      const withOdd = done.filter(x => x.odd);
      const gain = withOdd.reduce((s, x) => s + (x.result === 'won' ? x.odd - 1 : -1), 0);
      return { u, n: b.length, done: done.length, won, open: b.filter(x => x.result === null).length,
        rate: done.length ? won / done.length : null, gain, nOdd: withOdd.length };
    }).sort((a, b) => (b.gain - a.gain) || ((b.rate || 0) - (a.rate || 0)));
    const f = x => (x >= 0 ? '+' : '') + x.toFixed(2).replace('.', ',');
    let h = `<table class="acct-tab"><tr><th>Adhérent</th><th>Joués</th><th>Gagnés</th><th>Réussite</th><th>En cours</th><th>Gain (1 u./pari)</th></tr>`
      + rows.map(r => `<tr><td><b>${esc(r.u.id)}</b></td><td>${r.n}</td><td>${r.won}/${r.done}</td><td>${r.rate === null ? '–' : Math.round(r.rate * 100) + ' %'}</td><td>${r.open}</td>
        <td>${r.nOdd ? f(r.gain) + (r.nOdd < r.done ? ` <span class="muted">(${r.nOdd} cotes)</span>` : '') : '–'}</td></tr>`).join('') + '</table>'
      + '<p class="muted" style="margin:4px 0 8px">Gain : 1 unité misée sur chaque pari terminé dont on connaît la cote Winamax du matin. Données à jour à la dernière synchro de chacun.</p>';
    for (const r of rows) {
      if (!r.n) continue;
      const last = [...r.u.bets].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30);
      h += `<details><summary><b>${esc(r.u.id)}</b> — ${r.n} paris joués${r.u.sync ? ` <span class="muted">(synchro ${day(r.u.sync)})</span>` : ''}</summary>`
        + last.map(x => { const s = RES[x.result]; return `<div class="acct-row"><span class="muted">${esc(String(x.day || '').slice(6, 8))}/${esc(String(x.day || '').slice(4, 6))}</span>
          <span>${esc(x.label)}${x.odd ? ` <span class="muted">@ ${String(x.odd).replace('.', ',')}</span>` : ''}</span>
          <b style="color:${s ? s[1] : 'inherit'}">${s ? s[0] : 'En cours'}</b></div>`; }).join('') + '</details>';
    }
    return h;
  }
  // ---- partages (administrateur) : la liste des paris vient de SON historique ; rien n'est coché par défaut ----
  const SOURCES = [['analyse', 'Analyse approfondie des matchs'], ['actu', 'Actualité et compositions'], ['tv', 'Chaînes TV du jour']];
  async function mesParis() {
    const H = await App.db.all('history');
    const seen = new Map();
    H.forEach(([, v]) => { if (v && v.type === 'B' && v.bet && v.bet.id) seen.set(v.bet.id, { id: v.bet.id, label: v.bet.label, match: v.bet.matchName, day: v.day }); });
    return [...seen.values()].sort((a, b) => String(b.day).localeCompare(String(a.day))).slice(0, 300);
  }
  async function mesCanaux() {
    const H = await App.db.all('history');
    return [...new Set(H.map(([, v]) => v && v.canal).filter(Boolean))].sort();
  }
  async function partagesForm(id) {
    const cur = await call('/api/partages', 'GET').then(l => (l.find(x => x.id === id) || {}).partages || {}).catch(() => ({}));
    const sel = { paris: cur.paris || [], canaux: cur.canaux || [], sources: cur.sources || [], installSf: !!cur.installSf, iptv: !!cur.iptv };
    const paris = await mesParis(), canaux = await mesCanaux();
    const chk = (name, val, lab, on) => `<label style="display:block"><input type="checkbox" data-pk="${name}" value="${esc(val)}" ${on ? 'checked' : ''}> ${esc(lab)}</label>`;
    return `<div class="acct-form" style="margin-top:8px"><b>Partages pour « ${esc(id)} »</b> <span class="muted">(rien n’est partagé tant que vous ne cochez pas)</span>
      <p class="muted">Paris (${paris.length} récents)</p><div style="max-height:220px;overflow:auto">${paris.map(p => chk('paris', p.id, `${p.day} · ${p.label} · ${p.match || ''}`, sel.paris.includes(p.id))).join('') || '<span class="muted">Aucun pari dans votre historique.</span>'}</div>
      <p class="muted">Canaux</p>${canaux.map(c => chk('canaux', c, c, sel.canaux.includes(c))).join('') || '<span class="muted">Aucun canal.</span>'}
      <p class="muted">Sources</p>${SOURCES.map(([v, l]) => chk('sources', v, l, sel.sources.includes(v))).join('')}
      <p class="muted">Autorisations (deux choix distincts)</p>
      <label style="display:block"><input type="checkbox" data-pk="installSf" ${sel.installSf ? 'checked' : ''}> Autoriser l’installation de StreamFlow</label>
      <label style="display:block"><input type="checkbox" data-pk="iptv" ${sel.iptv ? 'checked' : ''}> Autoriser l’accès à mon code IPTV (utilisé côté serveur, jamais affiché)</label>
      <p><button class="btn2" data-acct="partages-save" data-id="${esc(id)}">Enregistrer les partages</button></p></div>`;
  }
  // ---- invitation : lien à usage unique + QR code (bibliothèque chargée seulement à ce moment-là) ----
  async function qrSvg(text) {
    if (!window.qrcode) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ scalable: true, margin: 2 });
  }
  async function partagesMoi() {
    const d = await call('/api/partages/moi', 'GET').catch(() => null);
    if (!d) return '';
    const li = x => `<li>${esc(x.day || '')} · ${esc(x.label || '')} · ${esc(x.matchName || '')}${x.result ? ` · ${esc(x.result)}` : ''}</li>`;
    return `<fieldset style="margin-top:12px"><legend>Partagés avec moi (lecture seule)</legend>
      <p class="muted">Ce qui vous a été partagé. Vos propres ajouts restent dans « Mon compte ».</p>
      <p><b>Paris (${d.paris.length})</b></p>${d.paris.length ? `<ul>${d.paris.map(li).join('')}</ul>` : '<p class="muted">Aucun pari partagé.</p>'}
      <p><b>Canaux</b> : ${d.canaux.length ? d.canaux.map(esc).join(', ') : '<span class="muted">aucun</span>'}</p>
      <p><b>Sources</b> : ${d.sources.length ? d.sources.map(v => esc((SOURCES.find(x => x[0] === v) || [v, v])[1])).join(', ') : '<span class="muted">aucune</span>'}</p>
      ${d.installSf ? '<p>StreamFlow : installation autorisée (les instructions vous seront données par l’administrateur).</p>' : ''}
      ${d.iptv ? '<p>Accès IPTV : autorisé. Votre code n’est jamais affiché ; il est utilisé par le serveur.</p>' : ''}
    </fieldset>`;
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-acct]');
    if (!b) return;
    const msg = t => { const m = document.getElementById('acct-msg'); if (m) m.textContent = t; };
    try {
      const a = b.dataset.acct;
      if (a === 'joues') {
        const box = document.getElementById('joues');
        box.innerHTML = '<p class="muted">Chargement…</p>';
        box.innerHTML = joues(await call('/api/joues', 'GET'));
      } else if (a === 'pw') {
        await call('/api/mdp', 'POST', { ancien: document.getElementById('pw-old').value, nouveau: document.getElementById('pw-new').value });
        await fill(); msg('Mot de passe changé ✓');
      } else if (a === 'invite') {
        const id = document.getElementById('inv-id').value.trim().toLowerCase();
        const r = await call('/api/invitation', 'POST', { id });
        const lien = location.origin + r.lien, svg = await qrSvg(lien).catch(() => '');
        document.getElementById('inv-box').innerHTML = `<div class="acct-form" style="margin-top:8px"><b>Invitation pour « ${esc(id)} »</b>
          <p class="muted">Lien à usage unique, valable ${r.expire_dans_jours} jours. Il ne contient ni mot de passe ni code IPTV.</p>
          <div style="max-width:200px">${svg}</div><p style="word-break:break-all">${esc(lien)}</p></div>`;
        msg('Invitation créée ✓');
      } else if (a === 'partages') {
        const box = document.getElementById('partages-box'); box.innerHTML = '<p class="muted">Chargement…</p>';
        box.innerHTML = await partagesForm(b.dataset.id);
      } else if (a === 'partages-save') {
        const box = document.getElementById('partages-box'), get = n => [...box.querySelectorAll(`[data-pk="${n}"]`)];
        const body = { id: b.dataset.id, paris: get('paris').filter(x => x.checked).map(x => x.value), canaux: get('canaux').filter(x => x.checked).map(x => x.value),
          sources: get('sources').filter(x => x.checked).map(x => x.value), installSf: !!get('installSf')[0]?.checked, iptv: !!get('iptv')[0]?.checked };
        await call('/api/partages', 'POST', body);
        msg(`Partages de « ${b.dataset.id} » enregistrés ✓ (effet immédiat, sans nouveau lien)`);
      } else if (a === 'new') {
        const id = document.getElementById('nu-id').value.trim().toLowerCase(), mdp = document.getElementById('nu-pw').value;
        const r = await call('/api/comptes', 'POST', { id, mdp });
        await fill(); msg(r.nouveau ? `Compte « ${id} » créé ✓ — donnez-lui son identifiant et son mot de passe.` : `Mot de passe de « ${id} » remplacé ✓`);
      } else if (a === 'reset') {
        const mdp = prompt(`Nouveau mot de passe pour « ${b.dataset.id} » (8 caractères au moins) :`);
        if (!mdp) return;
        await call('/api/comptes', 'POST', { id: b.dataset.id, mdp });
        await fill(); msg(`Mot de passe de « ${b.dataset.id} » remplacé ✓ (ses appareils sont déconnectés)`);
      } else if (a === 'del') {
        if (!confirm(`Supprimer le compte « ${b.dataset.id} » et ses données synchronisées ? C'est définitif.`)) return;
        await call('/api/comptes?id=' + encodeURIComponent(b.dataset.id), 'DELETE', { id: b.dataset.id });
        await fill(); msg('Compte supprimé ✓');
      }
    } catch (err) { msg(err.message); }
  });
  return { html, fill };
})();
