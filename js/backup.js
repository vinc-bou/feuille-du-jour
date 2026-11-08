/* Sauvegarde / restauration des données personnelles (historique, paris « Joué », réglages) et transfert
   automatique vers la nouvelle adresse du site : ces données sont liées à l'adresse dans le navigateur. */
App.backup = (() => {
  const STORES = ['history', 'kv'];
  const OLD = 'https://vinc-bou.github.io';
  const okOrigin = o => /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(workers|pages)\.dev$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o);
  async function dump() {
    const out = { app: 'L-Analyste', v: 1, at: Date.now(), data: {} };
    for (const s of STORES) out.data[s] = await App.db.all(s);
    return out;
  }
  async function load(j, merge = true) {
    if (!j || j.app !== 'L-Analyste' || !j.data) throw new Error('Fichier non reconnu');
    let n = 0;
    for (const s of STORES) {
      for (const [k, v] of j.data[s] || []) {
        if (merge && s === 'history' && await App.db.get(s, k)) continue; // on ne remplace pas ce qui existe déjà
        await App.db.put(s, k, v); n++;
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
  async function fromFile(file) { return load(JSON.parse(await file.text())); }
  // Ancienne adresse ouverte dans un cadre invisible par la nouvelle : elle lui envoie ses données
  if (location.origin === OLD && new URLSearchParams(location.search).has('pont') && window.parent !== window) {
    window.addEventListener('message', async e => {
      if (!okOrigin(e.origin) || e.data !== 'analyste-pont') return;
      e.source.postMessage({ analyste: await dump() }, e.origin);
    });
    window.parent.postMessage('analyste-pret', '*'); // ne contient aucune donnée
  }
  // Nouvelle adresse : récupère une fois les données de l'ancienne, sur le même appareil
  async function bridge() {
    if (location.origin === OLD || !okOrigin(location.origin)) return 0;
    if (await App.db.get('kv', 'pont-fait')) return 0;
    return new Promise(res => {
      const f = document.createElement('iframe');
      f.style.display = 'none';
      f.src = OLD + '/feuille-du-jour/?pont=1';
      const end = n => { window.removeEventListener('message', on); f.remove(); res(n); };
      const on = async e => {
        if (e.origin !== OLD) return;
        if (e.data === 'analyste-pret') { f.contentWindow.postMessage('analyste-pont', OLD); return; }
        if (e.data && e.data.analyste) {
          const n = await load(e.data.analyste).catch(() => 0);
          await App.db.put('kv', 'pont-fait', Date.now());
          end(n);
        }
      };
      window.addEventListener('message', on);
      document.body.appendChild(f);
      setTimeout(() => end(0), 15000);
    });
  }
  return { download, fromFile, bridge, dump };
})();
