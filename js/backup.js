/* Données personnelles (historique, paris « Joué », réglages) :
   - sauvegarde / restauration par fichier ;
   - synchronisation avec le compte (programme Cloudflare, /api/donnees) : on retrouve ses données sur tous ses appareils.
     Au démarrage : si le serveur a changé depuis la dernière synchro de cet appareil, ses valeurs remplacent les locales
     (les clés locales absentes du serveur sont gardées). Ensuite, chaque modification est envoyée (regroupée, 60 s). */
App.backup = (() => {
  const STORES = ['history', 'kv'];
  const LOCAL = new Set(['pont-fait', 'sync-at', 'sync-dirty']); // propres à cet appareil
  async function dump() {
    const out = { app: 'L-Analyste', v: 1, at: Date.now(), data: {} };
    for (const s of STORES) out.data[s] = (await App.db.all(s)).filter(([k]) => !(s === 'kv' && LOCAL.has(k)));
    return out;
  }
  async function load(j, merge = true) {
    if (!j || j.app !== 'L-Analyste' || !j.data) throw new Error('Fichier non reconnu');
    let n = 0;
    for (const s of STORES) {
      for (const [k, v] of j.data[s] || []) {
        if (s === 'kv' && LOCAL.has(k)) continue;
        if (merge && s === 'history' && await App.db.get(s, k)) continue; // on ne remplace pas ce qui existe déjà
        await raw.put(s, k, v); n++;
      }
    }
    return n;
  }
  async function download() {
    const blob = new Blob([JSON.stringify(await dump())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `analyste-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function fromFile(file) { const n = await load(JSON.parse(await file.text())); mark(); return n; }

  /* ---------- Synchronisation avec le compte ---------- */
  const H = { 'Content-Type': 'application/json', 'X-Analyste': '1' };
  let me = null, timer = null, busy = false;
  const raw = { put: App.db.put, del: App.db.del };
  // toute écriture dans l'historique ou les réglages programme un envoi
  const correctBet = App.db.correctBet;
  App.db.correctBet = async (...args) => { await correctBet(...args); mark(); };
  App.db.put = async (s, k, v) => { const r = await raw.put(s, k, v); if (STORES.includes(s) && !(s === 'kv' && LOCAL.has(k))) mark(); return r; };
  App.db.del = async (s, k) => { const r = await raw.del(s, k); if (STORES.includes(s) && !(s === 'kv' && LOCAL.has(k))) mark(); return r; };
  function mark() {
    if (!me) return;
    raw.put('kv', 'sync-dirty', 1);
    clearTimeout(timer);
    timer = setTimeout(push, 60e3);
  }
  async function push() {
    if (!me || busy) return;
    busy = true;
    try {
      const r = await fetch('/api/donnees', { method: 'PUT', headers: H, body: JSON.stringify(await dump()), keepalive: false });
      if (r.ok) { const j = await r.json(); await raw.put('kv', 'sync-at', j.at); await raw.del('kv', 'sync-dirty'); }
    } catch (e) { /* hors ligne : on réessaiera */ }
    busy = false;
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; push(); } });
  async function sync() {
    try {
      const r = await fetch('/api/moi', { cache: 'no-store' });
      if (!r.ok) return 0;
      me = await r.json();
      App.club.set(me.profil);
      setTimeout(() => App.club.onboard(), 1500);
    } catch (e) { return 0; }
    let n = 0;
    try {
      const srv = await (await fetch('/api/donnees', { cache: 'no-store' })).json();
      const seen = (await App.db.get('kv', 'sync-at')) || 0;
      if (srv.data && srv.at > seen) {
        let kept = 0;
        for (const s of STORES) for (const [k, v] of srv.data[s] || []) {
          if (s === 'kv' && LOCAL.has(k)) continue;
          // un résultat déjà vérifié ici ne doit jamais être remplacé par une copie plus ancienne où le pari est encore « en cours »
          if (s === 'history') { const loc = await App.db.get(s, k); if (loc && loc.result && !v.result) { kept++; continue; } }
          await raw.put(s, k, v); n++;
        }
        if (kept) await raw.put('kv', 'sync-dirty', 1);
        await raw.put('kv', 'sync-at', srv.at);
      }
      // première synchro (rien sur le serveur) ou modifications locales en attente : on envoie
      if (!srv.data || await App.db.get('kv', 'sync-dirty')) await push();
    } catch (e) { /* hors ligne */ }
    return n;
  }
  const who = () => me;
  return { download, fromFile, dump, sync, who, push };
})();
