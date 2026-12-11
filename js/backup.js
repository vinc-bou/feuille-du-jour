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
  /* Envoi au compte : le serveur refuse plus de 20 Mo. Chaque pari de l'historique (les ~150 paris analysés de chaque jour) porte une
     copie de l'analyse du match (an, why, factors, vb : ~1,5 Ko) ; au bout d'un mois l'envoi dépassait 20 Mo et échouait sans bruit
     (compte bloqué au 04/12/2026). Seuls MES paris (joués, ajoutés, martingale) gardent cette copie ; les autres se retrouvent
     dans les archives du jour (en-ligne/AAAAMMJJ.json). */
  const HEAVY = ['an', 'why', 'factors', 'vb'];
  const own = v => v && (v.played || v.mm || v.src || v.manual || v.mise);
  async function dumpSync() {
    const out = await dump();
    const lite = b => { if (!b || !HEAVY.some(f => b[f] !== undefined)) return b; const c = { ...b }; HEAVY.forEach(f => { delete c[f]; }); return c; };
    out.data.history = out.data.history.map(([k, v]) => {
      if (!v || own(v)) return [k, v];
      return [k, { ...v, ...(v.bet ? { bet: lite(v.bet) } : {}), ...(Array.isArray(v.legs) ? { legs: v.legs.map(lite) } : {}) }];
    });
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

  /* ---------- Synchronisation avec le compte ----------
     Le serveur garde UNE copie par compte : celui qui envoie remplace tout. Pour ne jamais effacer ce qu'un autre appareil a
     ajouté entre-temps (pari joué sur le téléphone pendant que le PC est ouvert), chaque appareil FUSIONNE la copie du serveur
     avec la sienne avant d'envoyer, et relit le serveur toutes les 2 minutes et au retour sur l'app.
     Fusion : un pari absent ici est ajouté ; présent des deux côtés, on garde la version modifiée le plus récemment (_m) ;
     un pari retiré sur un appareil est noté dans « supprimes » (synchronisé) et retiré partout. */
  const H = { 'Content-Type': 'application/json', 'X-Analyste': '1' };
  let me = null, timer = null, busy = false;
  const raw = { put: App.db.put, del: App.db.del };
  const correctBet = App.db.correctBet;
  App.db.correctBet = async (...args) => { await correctBet(...args); mark(); };
  App.db.put = async (s, k, v) => {
    if (s === 'history' && v && typeof v === 'object') v._m = Date.now(); // date de modification : arbitre de la fusion
    const r = await raw.put(s, k, v); if (STORES.includes(s) && !(s === 'kv' && LOCAL.has(k))) mark(); return r;
  };
  App.db.del = async (s, k) => {
    const r = await raw.del(s, k);
    if (s === 'history') { const t = (await App.db.get('kv', 'supprimes')) || {}; t[k] = Date.now(); await raw.put('kv', 'supprimes', t); }
    if (STORES.includes(s) && !(s === 'kv' && LOCAL.has(k))) mark(); return r;
  };
  function mark() {
    if (!me) return;
    raw.put('kv', 'sync-dirty', 1);
    clearTimeout(timer);
    timer = setTimeout(push, 20e3);
  }
  // fusionne la copie du serveur dans cet appareil ; renvoie le nombre d'éléments changés ici
  async function mergeIn(srv) {
    let n = 0;
    const dirty = await App.db.get('kv', 'sync-dirty');
    const tombs = { ...((srv.data.kv || []).find(([k]) => k === 'supprimes') || [0, {}])[1], ...((await App.db.get('kv', 'supprimes')) || {}) };
    const lim = Date.now() - 60 * 864e5; for (const k in tombs) if (tombs[k] < lim) delete tombs[k];
    await raw.put('kv', 'supprimes', tombs);
    for (const [k, v] of srv.data.history || []) {
      if (tombs[k]) continue;
      const loc = await App.db.get('history', k);
      // un résultat déjà vérifié ici n'est jamais remplacé par une copie où le pari est encore « en cours »
      if (loc && loc.result && !v.result) continue;
      if (!loc || (v._m || 0) > (loc._m || 0) || (!loc.result && v.result)) {
        // copie du serveur allégée (dumpSync) : on garde l'analyse du match déjà présente ici
        const back = (b, l) => { if (b && l) HEAVY.forEach(f => { if (b[f] === undefined && l[f] !== undefined) b[f] = l[f]; }); };
        if (loc) { back(v.bet, loc.bet); if (Array.isArray(v.legs) && Array.isArray(loc.legs)) v.legs.forEach((l, i) => back(l, loc.legs[i])); }
        await raw.put('history', k, v); n++;
      }
    }
    for (const k of Object.keys(tombs)) if (await App.db.get('history', k)) { await raw.del('history', k); n++; }
    for (const [k, v] of srv.data.kv || []) {
      if (LOCAL.has(k) || k === 'supprimes') continue;
      const loc = await App.db.get('kv', k);
      if (loc === undefined || loc === null || (!dirty && JSON.stringify(loc) !== JSON.stringify(v))) { await raw.put('kv', k, v); n++; }
    }
    return n;
  }
  // relit le serveur : s'il a changé depuis notre dernier passage, on fusionne
  async function pull() {
    const srv = await (await fetch('/api/donnees', { cache: 'no-store' })).json();
    const seen = (await App.db.get('kv', 'sync-at')) || 0;
    let n = 0;
    if (srv.data && srv.at > seen) { n = await mergeIn(srv); await raw.put('kv', 'sync-at', srv.at); }
    return { srv, n };
  }
  async function push() {
    if (!me || busy) return;
    busy = true;
    try {
      const { n } = await pull(); // d'abord ce que les autres appareils ont envoyé, pour ne rien effacer
      const body = JSON.stringify(await dumpSync());
      const r = await fetch('/api/donnees', { method: 'PUT', headers: H, body, keepalive: false });
      if (r.ok) { const j = await r.json(); await raw.put('kv', 'sync-at', j.at); await raw.del('kv', 'sync-dirty'); syncErr(''); }
      else syncErr(r.status === 413 ? `données trop lourdes, ${Math.round(body.length / 1e6)} Mo` : `erreur ${r.status}`);
      if (n) document.dispatchEvent(new CustomEvent('donnees-synchro', { detail: n }));
    } catch (e) { /* hors ligne : on réessaiera */ }
    busy = false;
  }
  // échec d'envoi : plus jamais silencieux (bandeau tant que l'envoi échoue)
  function syncErr(why) {
    let b = document.getElementById('syncerr');
    if (!why) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'syncerr';
      b.style.cssText = 'background:#b4493d;color:#fff;padding:8px 14px;font-size:13.5px;text-align:center';
      document.body.prepend(b);
    }
    b.textContent = `Tes paris ne sont pas enregistrés sur ton compte (${why}) : ils restent sur cet appareil. Nouvel essai automatique.`;
  }
  async function refresh() { // relecture régulière (autre appareil)
    if (!me || busy || document.hidden) return;
    busy = true;
    try {
      const { n } = await pull();
      if (n) document.dispatchEvent(new CustomEvent('donnees-synchro', { detail: n }));
      if (await App.db.get('kv', 'sync-dirty')) { busy = false; return push(); }
    } catch (e) { /* hors ligne */ }
    busy = false;
  }
  setInterval(refresh, 120e3);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; push(); }
    else if (document.visibilityState === 'visible') refresh();
  });
  async function sync() {
    try {
      const r = await fetch('/api/moi', { cache: 'no-store' });
      // version locale du PC (localhost) : pas de compte, donc rien de partagé avec le téléphone. On le dit clairement.
      if (!r.ok && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
        const b = document.createElement('div');
        b.className = 'localwarn';
        b.innerHTML = 'Version locale du PC : tes paris ici ne sont <b>pas</b> partagés avec le téléphone. Pour tout retrouver partout, ouvre <a href="https://analyste.igo-famille-relais.workers.dev/">la version en ligne</a>.';
        b.style.cssText = 'background:#b4493d;color:#fff;padding:8px 14px;font-size:13.5px;text-align:center';
        b.querySelector('a').style.color = '#fff';
        document.body.prepend(b);
      }
      if (!r.ok) return 0;
      me = await r.json();
      App.club.set(me.profil);
      setTimeout(() => App.club.onboard(), 1500);
    } catch (e) { return 0; }
    let n = 0;
    try {
      const { srv, n: m } = await pull(); n = m;
      // première synchro (rien sur le serveur), modifications locales en attente, ou éléments d'ici absents du serveur : on envoie
      if (!srv.data || await App.db.get('kv', 'sync-dirty') || n) await push();
    } catch (e) { /* hors ligne */ }
    return n;
  }
  const who = () => me;
  return { download, fromFile, dump, dumpSync, sync, who, push };
})();
