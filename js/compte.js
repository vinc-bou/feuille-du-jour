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
    let h = `<legend>Mon compte</legend><p style="margin:0 0 8px">Connecté : <b>${esc(me.id)}</b>${me.admin ? ' (administrateur)' : ''} — vos données sont synchronisées sur tous vos appareils.</p>`;
    if (!me.admin) h += `<details><summary>Changer mon mot de passe</summary><div class="acct-form">
      <input type="password" id="pw-old" placeholder="Mot de passe actuel" autocomplete="current-password">
      <input type="password" id="pw-new" placeholder="Nouveau (8 caractères au moins)" autocomplete="new-password">
      <button class="btn2" data-acct="pw">Changer</button></div></details>`;
    if (me.admin) {
      let list = [];
      try { list = await call('/api/comptes', 'GET'); } catch (e) { /* rien */ }
      h += `<p class="muted" style="margin:10px 0 6px">Comptes (${list.length}) :</p>` + (list.length ? list.map(u => `<div class="acct-row"><b>${esc(u.id)}</b>
        <span class="muted">dernière connexion : ${day(u.last)}</span>
        <button class="btn2" data-acct="reset" data-id="${esc(u.id)}">Nouveau mot de passe</button>
        <button class="btn2" data-acct="del" data-id="${esc(u.id)}">Supprimer</button></div>`).join('') : '<p class="muted">Aucun compte pour l’instant.</p>')
        + `<details style="margin-top:8px"><summary>Créer un compte</summary><div class="acct-form">
        <input id="nu-id" placeholder="Identifiant (ex. : paul)" autocapitalize="none" autocomplete="off">
        <input id="nu-pw" placeholder="Mot de passe (8 caractères au moins)" autocomplete="off">
        <button class="btn2" data-acct="new">Créer</button></div></details>`;
    }
    h += `<p style="margin:10px 0 0"><a class="btn2" href="/deconnexion">Se déconnecter</a> <span id="acct-msg" class="muted"></span></p>`;
    box.innerHTML = h;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-acct]');
    if (!b) return;
    const msg = t => { const m = document.getElementById('acct-msg'); if (m) m.textContent = t; };
    try {
      const a = b.dataset.acct;
      if (a === 'pw') {
        await call('/api/mdp', 'POST', { ancien: document.getElementById('pw-old').value, nouveau: document.getElementById('pw-new').value });
        await fill(); msg('Mot de passe changé ✓');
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
