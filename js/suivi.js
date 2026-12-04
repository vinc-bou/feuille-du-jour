/* Suivi de l'app par elle-même :
   - poids des bookmakers dans le foot appris par cloture.py (en-ligne/poids.json) : appliqué seulement s'il a été ADOPTÉ
     (mieux sur des matchs non vus) ; sinon 0,7 ;
   - carte « L'app contre la cote de clôture » (en-ligne/cloture.json, mesurée tous les 14 jours sur ≥ 3 semaines) ;
   - santé des sources : analyse du jour, cotes Winamax, quota, notes Elo, relais Flashscore -> carte + alerte sur l'Accueil. */
App.suivi = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const get = async f => { try { const r = await fetch(f, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const num = (x, d = 3) => x == null ? '–' : String((+x).toFixed(d)).replace('.', ',');
  const ready = get('en-ligne/poids.json').then(P => { if (P && P.adopte && P.mkw >= 0.4 && P.mkw <= 0.95 && App.soccer) App.soccer.MKW = P.mkw; }).catch(() => {});

  let memo = null;
  async function sante() {
    if (memo && Date.now() - memo.t < 10 * 60e3) return memo.v; // vérifié au plus toutes les 10 minutes
    const v = await check(); memo = { t: Date.now(), v }; return v;
  }
  async function check() {
    const now = Date.now(), H = 3600e3, out = [];
    const day = new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
    const add = (ok, lab, txt, grave) => out.push({ ok, lab, txt, grave });
    // analyse du jour publiée par GitHub (sinon chaque appareil la refait de son côté)
    const r = await fetch(`en-ligne/${day}.json`, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    add(!!(r && r.ok), 'Analyse du jour', r && r.ok ? 'publiée' : 'pas publiée par GitHub : chaque appareil la refait lui-même (plus lent, moins de championnats)', true);
    const m = App.cotes && App.cotes.meta ? App.cotes.meta() : null;
    const okC = !!(m && m.day === day && m.n >= 40);
    add(okC, 'Cotes Winamax du matin', m ? `${m.n} cotes relevées${m.day !== day ? ' (relevé d’un autre jour)' : ''}` : 'aucun relevé', true);
    const q = await get('en-ligne/cotes-quota.json');
    if (q && q.ps != null) add(q.ps < 450, 'Quota des cotes (mois)', `${q.ps} requêtes sur 500 utilisées`, false);
    // sources complémentaires (tâche GitHub toutes les 3 h)
    for (const [f, lab] of [['marche', 'Cotes Pinnacle'], ['blesses', 'Blessés et suspendus'], ['blesses-tm', 'Blessés Transfermarkt (téléphone)'], ['tennis-ta', 'Elo Tennis Abstract'], ['moneypuck', 'xG NHL (MoneyPuck)']]) {
      const j = await get(`en-ligne/${f}.json`), age = j && j.made ? (now / 1000 - j.made) / 3600 : null;
      add(age != null && age < 8, lab, age == null ? 'pas encore relevé' : `relevé il y a ${Math.round(age)} h`, false);
    }
    for (const [f, lab] of [['snooker-elo', 'Notes snooker'], ['darts-elo', 'Notes fléchettes'], ['nfl-elo', 'Notes NFL'], ['hockey-elo', 'Notes petits championnats']]) {
      const j = await get(`en-ligne/${f}.json`);
      const age = j && j.made ? (now / 1000 - j.made) / 3600 : null;
      add(age != null && age < 60, lab, age == null ? 'absentes' : `mises à jour il y a ${Math.round(age)} h`, false);
    }
    const fs = await fetch('/api/fs?sp=1&off=0', { cache: 'no-store' }).then(x => x.ok ? x.text() : '').catch(() => '');
    add(fs.length > 1000, 'Scores Flashscore', fs.length > 1000 ? 'répondent' : 'ne répondent plus (scores en direct et règlements hors ESPN bloqués)', true);
    return out;
  }

  async function html() {
    const C = await get('en-ligne/cloture.json'), P = await get('en-ligne/poids.json'), S = await sante();
    let h = '<section class="card clvbox"><h4>L’app contre la cote de clôture (foot)</h4>';
    if (!C) h += '<div class="clvn">Première mesure dans les prochains jours.</div>';
    else {
      const when = new Date(C.made * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
      h += `<div class="clvn"><b>${esc(C.verdict)}</b> <span style="color:var(--muted)">· mesuré le ${esc(when)}, refait tous les 14 jours, jamais sur moins de 3 semaines</span></div>
        <table class="mini"><tr><th>Période</th><th class="n">Matchs</th><th class="n">App</th><th class="n">Bookmakers (ouverture)</th><th class="n">Clôture Betfair</th></tr>
        ${C.periodes.map(p => `<tr><td>${esc(p.lab)} <span style="color:var(--muted)">(${esc(p.du)} → ${esc(p.au)})</span></td><td class="n">${p.n}</td><td class="n"><b>${num(p.app)}</b></td><td class="n">${num(p.ouverture)}</td><td class="n">${num(p.cloture)}</td></tr>`).join('')}</table>`;
      const v = C.valeur, f = C.favori;
      if (v && f) h += `<p class="why" style="margin-top:8px"><b>Paris de valeur de l’app</b> (${v.n}) : écart avec la clôture ${num(v.clv * 100, 1)} % [${num(v.ic[0] * 100, 1)} ; ${num(v.ic[1] * 100, 1)}], contre ${num(f.clv * 100, 1)} % pour « toujours le favori ». ${v.clv > f.clv ? 'Le marché finit plutôt par lui donner raison.' : 'Pour l’instant, le marché finit plutôt par lui donner tort : un pari de valeur au foot est une piste à vérifier, pas une certitude.'}</p>`;
      const w = C.poids || {};
      h += `<p class="why"><b>Poids des bookmakers dans le foot</b> : ${num((P && P.mkw) || 0.7, 2)}${P && P.adopte ? ' (appris)' : ' (réglage d’origine)'} — ${esc(w.decision || '')}.</p>`;
    }
    h += `<p class="why">Log-loss : plus c’est bas, mieux c’est. La clôture Betfair est le juge (le marché le mieux informé, juste avant le match). Source : football-data.co.uk.</p></section>`;
    h += `<section class="card clvbox"><h4>Santé des sources</h4><table class="mini">${S.map(x => `<tr><td>${x.ok ? '✅' : x.grave ? '⛔' : '⚠️'} ${esc(x.lab)}</td><td>${esc(x.txt)}</td></tr>`).join('')}</table></section>`;
    h += await erreursHtml();
    h += await iaHtml();
    return h;
  }
  // journal d'erreurs : chaque source (téléphone, PC, GitHub, serveur) y signale ses pannes ; une panne qui se répète compte, elle ne s'empile pas
  const SRC = { 'programme-winamax': 'Téléphone : programme Winamax', serveur: 'Serveur de l’app', 'canaux-pc': 'PC : écoute des canaux' };
  async function erreurs() { try { const r = await fetch('/api/erreurs', { cache: 'no-store' }); return r.ok ? (await r.json()).erreurs || [] : null; } catch (e) { return null; } }
  async function erreursHtml() {
    const E = await erreurs();
    let h = '<section class="card clvbox"><h4>Journal des erreurs</h4>';
    if (!E) return h + '<div class="clvn">Journal indisponible pour l’instant.</div></section>';
    if (!E.length) return h + '<div class="clvn">✅ Aucune panne enregistrée. Le téléphone, le PC, GitHub et le serveur y signalent leurs échecs (conservés 60 jours).</div></section>';
    const ouv = E.filter(x => !x.resolu).length, quand = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    h += `<div class="clvn"><b>${ouv} panne${ouv > 1 ? 's' : ''} en cours</b>, ${E.length - ouv} réglée${E.length - ouv > 1 ? 's' : ''}.</div>
      <table class="mini"><tr><th></th><th>Source</th><th>Panne</th><th>Dernière fois</th></tr>${E.map(x => `<tr><td>${x.resolu ? '✅' : '⛔'}</td><td>${esc(SRC[x.source] || x.source)}</td><td>${esc(x.titre)}${x.detail ? `<div style="color:var(--muted);font-size:.85em">${esc(x.detail.slice(0, 200))}</div>` : ''}</td><td>${esc(quand(x.dernier))}${x.n > 1 ? ` <span style="color:var(--muted)">· ${x.n} fois</span>` : ''}${x.resolu ? `<div style="color:var(--muted);font-size:.85em">réglée le ${esc(quand(x.resolu))}</div>` : ''}</td></tr>`).join('')}</table>
      <p class="why"><button class="btn ghost" data-err="reglees">Effacer les pannes réglées</button> <button class="btn ghost" data-err="tout">Tout effacer</button></p>`;
    return h + '</section>';
  }
  document.addEventListener('click', async ev => {
    const b = ev.target.closest && ev.target.closest('[data-err]');
    if (!b) return;
    b.disabled = true;
    await fetch('/api/erreurs' + (b.dataset.err === 'reglees' ? '?reglees=1' : ''), { method: 'DELETE' }).catch(() => {});
    const sec = b.closest('section');
    if (sec) sec.outerHTML = await erreursHtml();
  });
  // l'IA locale du PC lit les canaux en OBSERVATION : on montre ses écarts avec la lecture par règles (elle ne change aucun prono)
  async function iaHtml() {
    const I = App.canaux && App.canaux.iaBilan ? await App.canaux.iaBilan().catch(() => null) : null;
    let h = '<section class="card clvbox"><h4>Lecture des canaux par l’IA locale (observation)</h4>';
    if (!I || !I.messages) return h + '<div class="clvn">Aucun message étiqueté pour l’instant : il faut que le programme d’écoute (canaux_pc.py) et Ollama tournent sur le PC. L’IA ne change aucun prono ; ses étiquettes sont seulement comparées à la lecture par règles, pendant au moins 3 semaines.</div></section>';
    const jours = Math.floor((Date.now() - I.depuis) / 864e5), n = I.accord + I.ecarts.length;
    h += `<div class="clvn"><b>${I.messages} messages</b>, ${I.lignes} lignes · d’accord avec les règles sur <b>${I.accord}</b> lignes comparables, <b>${I.lignes - I.accord - I.neutre}</b> écarts, ${I.neutre} sans avis des règles · observé depuis ${jours} jour(s) <span style="color:var(--muted)">— ${jours < 21 ? 'trop tôt pour juger (3 semaines minimum)' : 'assez de recul pour décider'}</span></div>`;
    if (I.ecarts.length) h += `<table class="mini"><tr><th>Quand</th><th>Ligne</th><th>IA</th><th>Règles</th></tr>${I.ecarts.map(e => `<tr><td>${esc(new Date(e.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))}</td><td>${esc(e.ligne)}</td><td>${esc(e.ia)}</td><td>${esc(e.regles)}</td></tr>`).join('')}</table>`;
    return h + '</section>';
  }
  // une ligne d'alerte pour l'Accueil, seulement si une source importante est en panne
  async function alerte() {
    const bad = (await sante()).filter(x => !x.ok && x.grave);
    const E = ((await erreurs()) || []).filter(x => !x.resolu && Date.now() - x.dernier < 3 * 864e5);
    if (E.length) bad.push({ lab: 'Journal des erreurs', txt: E.length + ' panne' + (E.length > 1 ? 's' : '') + ' en cours (' + E.map(x => SRC[x.source] || x.source).filter((v, i, a) => a.indexOf(v) === i).join(', ') + ')' });
    return bad.length ? `<p class="warn">⛔ ${bad.map(x => `${esc(x.lab)} : ${esc(x.txt)}`).join(' · ')} — détail dans Réglages.</p>` : '';
  }
  // réservé au propriétaire : compte administrateur, ou version locale sans compte (c'est alors forcément le propriétaire)
  const admin = () => { const me = App.backup && App.backup.who ? App.backup.who() : null; return !me || !!me.admin; };
  return { ready, html, alerte, admin };
})();
