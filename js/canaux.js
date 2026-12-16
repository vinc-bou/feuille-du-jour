/* Onglet « Canaux » : comparaison canaux Telegram / Analyste (cerveau É11).
   Les messages reçus (écoute du PC ou du téléphone) sont relus ici avec le lecteur commun (js/lecteur.js) et l'analyse
   DU JOUR de chaque message (en-ligne/AAAAMMJJ.json). Pour chaque prono reconnu : cote annoncée par le canal, chance
   calculée par l'Analyste, cote minimum, verdict, puis résultat réel. Bilan par canal : tout suivre à la cote du canal,
   ou seulement ce que l'Analyste valide. La cote du canal est celle de SON bookmaker, pas forcément Winamax. */
App.canaux = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const od = x => x ? x.toFixed(2).replace('.', ',') : '–';
  const eur = x => `${x >= 0 ? '+' : ''}${x.toFixed(2).replace('.', ',')} u`; // unités : 1 u = 1 % de la bankroll
  const mise = p => p.mise || 1;
  // version de la réparation des pronos manuels : une entrée déjà essayée est retentée quand le lecteur progresse (ex. « joueur décisif »)
  const REPAIR_VER = 7;
  const dayKey = t => new Date(t).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
  const files = new Map(), results = new Map();
  let cache = null, cacheAt = 0;
  let openedCanal = null; // canal dont on voit les 30 derniers jours (clic sur son nom)
  const nrKey = p => `${p.canal}|${p.line}|${p.at}`;
  // corbeille : un prono non reconnu retiré de la liste (mémorisé, il ne revient pas)
  document.addEventListener('click', async e => {
    const del = e.target.closest && e.target.closest('[data-nrdel]');
    if (!del) return;
    const k = del.dataset.nrdel, l = (await App.db.get('kv', 'canaux-ignores')) || [];
    if (!l.includes(k)) l.push(k);
    await App.db.put('kv', 'canaux-ignores', l);
    const tr = del.closest('tr');
    if (tr) { if (tr.nextElementSibling && tr.nextElementSibling.classList.contains('cdet')) tr.nextElementSibling.remove(); tr.remove(); }
  });

  async function analyse(day) {
    if (!files.has(day)) files.set(day, (async () => {
      const r = await fetch(`en-ligne/${day}.json`, { cache: day < dayKey(Date.now()) ? 'force-cache' : 'no-store' }); // un jour passé ne change plus
      if (r.ok) return r.json();
      if (day === dayKey(Date.now())) { const r2 = await fetch('en-ligne/dernier.json', { cache: 'no-store' }); if (r2.ok) return r2.json(); }
      return null;
    })().catch(() => null));
    return files.get(day);
  }

  async function settle(l) {
    if (!l.settle || !l.ref || l.ts > Date.now() - 2.5 * 3600e3) return null;
    const k = JSON.stringify([l.ref.id, l.settle]);
    if (results.has(k)) return results.get(k);
    let r = null;
    try { r = await App.engine.settleBet({ ref: l.ref, ts: l.ts, sport: l.sport, settle: l.settle }, new Map()); } catch (e) { r = null; }
    if (r !== null) results.set(k, r);
    return r;
  }

  async function refix(picks) {
  // paris de canaux déjà joués mais rattachés au mauvais match par une ancienne lecture (« Luis Suarez décisif » sur Lille - Bayern) :
  // même canal, même jour, même pari, autre match → on le déplace sur le bon match, avant tout résultat
  try {
    for (const [k, v] of await App.db.all('history')) {
      if (v.src !== 'canal' || v.result != null || !v.bet || !v.bet.ref) continue;
      const p = picks.find(x => x.canal === v.canal && dayKey(x.at) === v.day && x.label === v.bet.label && x.ref && String(x.ref.id) !== String(v.bet.ref.id));
      if (!p || picks.some(x => x.canal === v.canal && x.label === v.bet.label && x.ref && String(x.ref.id) === String(v.bet.ref.id))) continue;
      const bet = betOf(p, p.canal); bet.wx = v.bet.wx || bet.wx;
      await App.db.del('history', k);
      await addBet(v.day, bet, { src: 'canal', canal: v.canal, played: v.played, mise: v.mise });
    }
  } catch (e) { console.warn('Réparation des paris de canaux', e); }
  }
  async function load() {
    if (cache && Date.now() - cacheAt < 10 * 60e3) return cache;
    const r = await fetch('/api/canaux', { cache: 'no-store' });
    if (r.status === 401 || r.status === 403 || r.status === 404) return { err: 'L’onglet Canaux est réservé au compte administrateur (celui qui reçoit les messages des canaux).' };
    if (!r.ok) return { err: `Messages des canaux indisponibles (erreur ${r.status}).` };
    const msgs = ((await r.json()).messages || []).filter(m => m && m.texte);
    const picks = [], seen = new Map(), nrs = [], nrSeen = new Set();
    const PICK = /victoire|gagne|gagnant|d[ée]cisif|buteur|marque|plus de|moins de|over|under|handicap|\bnul\b|buts?\b|double|combo|\bvs?\b|\s[-–]\s/i;
    let nr = 0;
    // message de bilan (« ✅ », « validé ») : il rappelle des pronos déjà reçus, ce n'en sont pas de nouveaux
    const bilan = t => /✅|✖|❌|valid[ée]|dans la poche|gagn[ée]/i.test(t);
    for (const m of msgs) {
      const d = await analyse(dayKey(m.at));
      if (!d) continue;
      for (const l of App.lecteur(d, m.texte, m.at)) {
        if (l.v === 'combo') continue; // « Combiné @x » vérifié par le lecteur : pas un pari de plus (les pronos du bloc portent la mention)
        if (l.v === 'nr') {
          // pub, alerte, « bonne soirée » : ni cote ni pari, ce n'est pas un prono à reconnaître
          if (!l.odd && !PICK.test(l.line || '')) continue;
          if (l.odd) nr++;
          // gardé à l'écran (avec la raison) pour que rien ne disparaisse ; pas les bilans
          const kk = `${m.canal}|${l.line}`;
          // match hors de l'analyse : cherché sur Flashscore, avec les chances du modèle simple
          const namedHandicap = /^handicap de buts\s*[•:].*\([+-]\d+[.,]\d+\)/i.test(l.line);
          if (!l.sourceOnly && (l.fixtureTotal || namedHandicap || !/handicap|total de buts/i.test(l.line)) && !bilan(m.texte) && l.odd && App.universel) {
            const u = await App.universel.lire(l.q || l.line, dayKey(m.at), null, true).catch(() => ({}));
            const x = u.bets && u.bets[0];
            if (x && !seen.has(`${m.canal}|${x.matchName}|${x.label}`)) {
              const p0 = x.p, fair = p0 ? 1 / p0 : null, mo = fair ? fair * 1.12 : null;
              const pk = { line: l.line, label: x.label, match: x.matchName, p: p0 || Math.min(0.97, 0.95 / l.odd), fair, min: mo, odd: l.odd, settle: x.settle, ref: x.ref, ts: x.ts, sport: x.sport, gen: true, fs: true, model: x.model,
                v: !p0 ? 'mini' : l.odd >= mo ? 'suivre' : 'non', why: !p0 ? 'match hors analyse : pas de chance calculée' : l.odd >= mo ? `modèle simple : cote ${l.odd} ≥ ${mo.toFixed(2)}` : `modèle simple : il faudrait ${mo.toFixed(2)}`,
                conf: 'mise normale', at: m.at, canal: m.canal || 'Canal', texte: m.texte };
              seen.set(`${m.canal}|${x.matchName}|${x.label}`, pk); picks.push(pk); continue;
            }
          }
          if (!bilan(m.texte) && !nrSeen.has(kk)) { nrSeen.add(kk); nrs.push({ at: m.at, canal: m.canal || 'Canal', line: l.line, why: l.why, odd: l.odd, match: l.match, texte: m.texte }); }
          continue;
        }
        // un canal répète souvent le même prono (rappel, « validé ») : on le garde une fois, avec sa cote si elle a été donnée
        const key = `${m.canal}|${l.match}|${l.label}`, prev = seen.get(key);
        if (prev) { if (!prev.odd && l.odd) Object.assign(prev, { ...l, at: prev.at, canal: m.canal, texte: m.texte, at2: m.at }); continue; }
        const p = { ...l, at: m.at, canal: m.canal || 'Canal', texte: m.texte };
        seen.set(key, p); picks.push(p);
      }
    }
    await Promise.all(picks.map(async p => { const r = await settle(p); p.res = r === null ? null : r === 'void' ? 'void' : r ? 'won' : 'lost'; }));
    await refix(picks);
    cache = { picks: picks.sort((a, b) => b.at - a.at), nr, nrs: nrs.sort((a, b) => b.at - a.at), n: msgs.length, raw: msgs }; cacheAt = Date.now();
    return cache;
  }

  /* ---- OBSERVATION : l'IA locale du PC (canaux_ia.py) étiquette chaque ligne ; on compare avec la lecture par règles, sans rien changer aux pronos ---- */
  async function iaBilan() {
    const c = await load(); if (c.err) return null;
    const out = { messages: 0, lignes: 0, accord: 0, neutre: 0, depuis: null, ecarts: [] };
    const cl = s => String(s || '').replace(/\s+/g, '').slice(0, 36).toLowerCase();
    for (const m of (c.raw || []).filter(x => Array.isArray(x.ia) && x.ia.length)) {
      const d = await analyse(dayKey(m.at)); if (!d) continue;
      const legs = App.lecteur(d, m.texte, m.at);
      out.messages++; out.depuis = Math.min(out.depuis || m.at, m.at);
      for (const x of m.ia) {
        if (x.t === 'titre') continue;
        out.lignes++;
        const rg = legs.find(l => cl(l.line) === cl(x.l));
        const rules = !rg ? 'rien' : rg.v === 'combo' ? 'combine' : ['non', 'mini', 'suivre', 'attendre'].includes(rg.v) ? 'prono' : 'inconnu';
        const ok = rules === 'inconnu' ? null : rules === 'rien' ? x.t !== 'prono' && x.t !== 'combine' : x.t === rules;
        if (ok === null) out.neutre++; else if (ok) out.accord++;
        else out.ecarts.push({ at: m.at, canal: m.canal, ligne: x.l, ia: x.t, regles: rules });
      }
    }
    out.ecarts.sort((a, b) => b.at - a.at); out.ecarts = out.ecarts.slice(0, 12);
    return out;
  }

  /* ---- « Mon compte » : pronos des canaux que je joue + mes propres pronos (historique, joué) ---- */
  const mineKey = (day, id) => `${day}|B|${id}`;
  const betOf = (l, src) => ({ id: `m:${l.ref ? l.ref.id : 'x'}:${l.label}`, label: l.label, matchName: l.match, p: l.p, conf: 0.6, settle: l.settle, ref: l.ref,
    ts: l.ts, sport: l.sport || 'soccer', comp: src, wx: l.odd || null, notes: [] });
  async function addBet(day, bet, extra) {
    if (extra && extra.mm) bet = { ...bet, id: `mm:${bet.id}` }; // « Ma martingale » : rangé à part de Mon compte
    const k = mineKey(day, bet.id);
    let v = await App.db.get('history', k);
    if (v) { v.played = true; if (bet.wx && !v.bet.wx) v.bet.wx = bet.wx; }
    else v = { type: 'B', day, bet, result: null, savedAt: Date.now(), at: Date.now(), played: true, extra: true, ...extra };
    await App.db.put('history', k, v);
  }
  // bouton « Je le joue » d'un prono de canal : ajoute ou retire le pari de « Mon compte »
  async function play(i) {
    const p = cache && cache.picks[i];
    if (!p || !p.ref) return;
    const day = dayKey(p.at), bet = betOf(p, p.canal), k = mineKey(day, bet.id), v = await App.db.get('history', k);
    const km = mineKey(day, `mm:${bet.id}`), m = await App.db.get('history', km);
    if (m || (v && v.played)) { if (m) await App.db.del('history', km); if (v && v.played) await App.db.del('history', k); }
    else {
      const dest = App.choisirPortefeuille ? await App.choisirPortefeuille() : 'mine';
      if (!dest) return;
      const d = await analyse(day); // photo de l'analyse du match : l'analyse approfondie reste visible dans le détail du pari
      if (d && p.ai != null && d.analyses[p.ai]) bet.an = App.engine.snap(d.analyses[p.ai]);
      await addBet(day, bet, { src: 'canal', canal: p.canal, ...(dest === 'mm' ? { mm: true } : {}) });
    }
  }
  // capture d'écran du pari : réduite (1000 px, JPEG) pour rester légère dans l'historique synchronisé
  function shrink(file) {
    return new Promise((res, rej) => {
      if (!file) return res(null);
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.72));
      };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image illisible')); };
      im.src = url;
    });
  }
  // mon propre prono, écrit comme un message de canal (« PSG gagne @1.85 ») : lu par le lecteur commun.
  // « jour » = AAAA-MM-JJ choisi dans le calendrier (par défaut aujourd'hui) ; « file » = capture facultative
  // ticket combiné : UNE ligne avec ses matchs ; réglée toute seule quand tous sont retrouvés, sinon à la main
  async function addCombo(k, odd, jour, file, opts = {}) {
    odd = parseFloat(String(odd || k.odd || '').replace(',', '.')) || null;
    if (!odd) return 'Indique la cote totale du combiné.';
    const now = Date.now(), today = dayKey(now), day = /^\d{4}-\d{2}-\d{2}$/.test(jour || '') ? jour.replace(/-/g, '') : today;
    const legs = [];
    for (const l of k.legs) {
      const x = App.universel ? await App.universel.jambe(l.match, l.label, l.sel, l.pari, (l.date || '').replace(/-/g, '') || day).catch(() => null) : null;
      legs.push({ ...(x || { label: `${l.label} : ${l.sel}`, matchName: l.match, settle: null, ref: null, ts: null }), odd: l.odd });
    }
    const suivis = legs.filter(l => l.settle).length, ts = Math.max(...legs.map(l => l.ts || 0)) || now;
    const shot = await shrink(file).catch(() => null);
    await addBet(day, { id: `m:combo:${now}`, label: `Combiné de ${legs.length} matchs`, matchName: legs.map(l => l.matchName.split(' - ')[0]).join(', '), p: Math.min(0.97, 0.95 / odd), conf: 0.6,
      settle: { k: 'combo' }, ref: { src: 'combo', id: `combo${now}`, ts }, ts, sport: 'soccer', comp: 'Mon prono', wx: odd, notes: [] },
      { src: 'perso', ...(opts.mm ? { mm: true } : {}), ...(+String(k.mise || '').replace(',', '.') > 0 ? { mise: +String(k.mise).replace(',', '.') } : {}), legs, odd0: odd, complet: !!k.complet && suivis === legs.length, anTried: true, ...(shot ? { shot } : {}), ...(day < today ? { late: true } : {}) });
    return `Ajouté : combiné de ${legs.length} matchs @${String(odd).replace('.', ',')} · ${suivis === legs.length && k.complet ? 'tous les matchs sont suivis, résultat automatique' : `${suivis} match(s) suivi(s) sur ${legs.length}${k.complet ? '' : ', et la cote totale ne retombe pas sur les cotes lues (vérifie avec la capture)'} : tu indiqueras le résultat toi-même s’il n’est pas perdu avant`}. ${k.mise ? `Mise lue : ${k.mise} €.` : 'Indique ta mise dans la ligne.'}`;
  }
  const sansAccent = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // l'équipe est citée si un de ses mots distinctifs (3 lettres et plus) est dans le texte
  const cite = (eq, t) => { const w = sansAccent(eq).split(/[^a-z0-9]+/).filter(x => x.length >= 3 && !/^(fc|sc|ac|as|cf|club|united|city|real|women|fem|feminine)$/.test(x)); return !w.length || w.some(x => t.includes(x)); };
  async function addOwn(text, odd, jour, file, opts = {}) {
    if (file && lu && lu.f === file && lu.r.kind === 'combine') return addCombo(lu.r, odd, jour, file, opts);
    text = String(text || '').trim(); odd = parseFloat(String(odd || '').replace(',', '.')) || null;
    if (!text) return file
      ? (ocrBusy ? 'Lecture de la capture en cours : patiente quelques secondes, puis clique sur Ajouter.' : 'Je n’ai pas pu lire de texte sur la capture. Écris le prono, par exemple « Lens gagne @1.85 » : la capture sera gardée avec.')
      : 'Écris ton prono, par exemple : « Lens gagne @1.85 », ou dépose une capture du pari.';
    const now = Date.now(), today = dayKey(now);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(jour || '') ? jour.replace(/-/g, '') : today;
    const past = day < today, dd = `${day.slice(6)}/${day.slice(4, 6)}`;
    // début de la journée choisie (avant tous ses matchs) : le lecteur ne prend pas ses matchs pour « déjà commencés »
    const t0 = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), 3).getTime();
    const shot = await shrink(file).catch(() => null);
    const extra = { src: 'perso', ...(opts.mm ? { mm: true } : {}), txt: String(text).slice(0, 300),...(shot ? { shot } : {}), ...(past ? { late: true } : {}), ...(opts.reread ? { reread: REPAIR_VER } : {}) };
    const d = await analyse(day);
    // noms des joueurs : effectifs du jour, mémoire, recherche web ; question seulement en cas de vraie hésitation
    const rj = await avecEquipe(d, text, opts.choix);
    if (rj.ask) return { ask: rj.ask, q: rj.q };
    text = rj.text;
    const inText = globalThis.Lecteur.oddOf(text).v;
    let legs = d ? App.lecteur(d, odd && !inText ? `${text} @${odd}` : text, past ? t0 : now).filter(l => l.v !== 'nr' && l.ref && l.settle) : [];
    // match écrit en entier (« Paris SG - Mamelodi Sundowns ») : les deux équipes doivent y être (sinon PSG - Juventus féminines passait)
    if ((opts.carte || (file && lu && lu.f === file && lu.r.kind === 'carte')) && /\S\s[-–]\s\S/.test(text)) { const t = sansAccent(text); legs = legs.filter(l => String(l.match || '').split(' - ').every(eq => cite(eq, t))); }
    const fsChoix = opts.choix && /^fs/.test(opts.choix.kind);
    // coupon lu (match + marché + sélection) : le match est connu, pas de question sur l'équipe ; cherché sur Flashscore plus bas
    const leg = opts.leg || (file && lu && lu.f === file && lu.r.leg) || null;
    if (!legs.length && d && !opts.equipeVue && !fsChoix && !leg) { // aucun match trouvé : l'équipe est peut-être écrite autrement
      const re = await quelleEquipe(d, text, opts.choix && opts.choix.kind === 'equipe' ? opts.choix : opts.choix && opts.choix.kind === 'aucun' ? opts.choix : null);
      if (re.ask) return { ask: re.ask, q: re.q };
      if (re.text !== text) return addOwn(re.text, odd, jour, file, { ...opts, choix: null, equipeVue: true });
    }
    const shotTxt = shot ? ' Capture enregistrée.' : '', lateTxt = past ? ' (ajouté après coup, marqué comme tel)' : '';
    if (legs.length) {
      for (const l of legs) {
        const bet = betOf({ ...l, odd: l.odd || odd }, 'Mon prono');
        // photo de l'analyse du match : elle permet d'afficher l'analyse approfondie de l'app sur ce pari
        if (d && l.ai != null && d.analyses[l.ai]) bet.an = App.engine.snap(d.analyses[l.ai]);
        await addBet(day, bet, extra);
      }
      return `Ajouté pour le ${dd} : ${legs.map(l => `${l.label} (${l.match}${l.odd || odd ? ` @${String(l.odd || odd).replace('.', ',')}` : ''})`).join(' · ')}${lateTxt}. Résultat vérifié automatiquement ; l’analyse de l’app est dans le détail du pari.${shotTxt}`;
    }
    odd = odd || inText;
    // match hors de l'analyse (KHL, petites ligues…) ou pari non calculé : cherché sur Flashscore, réglé d'après le score et les stats
    if (App.universel && !opts.noFs) {
      const j = leg && !legs.length ? await App.universel.jambe(leg.match, leg.label, leg.sel, leg.pari, day).catch(() => null) : null;
      const u = j ? { bets: [{ ...j, comp: 'Mon prono' }] } : await App.universel.lire(text, day, opts.choix).catch(() => ({}));
      if (u.ask) return { ask: u.ask, q: u.q };
      if (u.bets && u.bets.length) {
        for (const x of u.bets) await addBet(day, { id: `m:${x.ref.id}:${x.label}`, label: x.label, matchName: x.matchName, p: x.p || (odd ? Math.min(0.97, 0.95 / odd) : 0.5), pModel: x.p || null, conf: 0.6, settle: x.settle, ref: x.ref, ts: x.ts, sport: x.sport, comp: x.comp, wx: odd || null, notes: x.model ? [x.model] : [], fs: true }, extra);
        return `Ajouté pour le ${dd} : ${u.bets.map(x => `${x.label} (${x.matchName})`).join(' · ')}${odd ? ` @${String(odd).replace('.', ',')}` : ''}${lateTxt}. ${u.bets[0].p ? ` Modèle simple : ${Math.round(u.bets[0].p * 100)} % (cote mini ${(1.12 / u.bets[0].p).toFixed(2).replace('.', ',')})${odd ? (odd * u.bets[0].p >= 1.12 ? ' → bonne cote' : ' → cote trop basse') : ''}.` : ' Pas de chance calculée pour ce type de pari.'} Résultat vérifié automatiquement.${shotTxt}`;
      }
    }
    if (!odd) return `${rj.info ? rj.info + ' ' : ''}L’app ne reconnaît pas ce pari dans les matchs analysés le ${dd}. Indique au moins la cote pour l’ajouter : tu mettras toi-même le résultat.`;
    const ts = past ? t0 + 9 * 3600e3 : now; // midi de la journée choisie
    await addBet(day, { id: `m:perso:${now}`, label: text.slice(0, 90), matchName: 'Mon prono', p: Math.min(0.97, 0.95 / odd), conf: 0.6, settle: null,
      ref: { src: 'perso', id: `perso${now}`, ts }, ts, sport: 'soccer', comp: 'Mon prono', wx: odd, notes: [] }, { ...extra, manual: true, ...(opts.res ? { result: opts.res } : {}) }
    );
    return `${rj.info ? rj.info + ' ' : ''}Pari non reconnu par l’app : ajouté quand même pour le ${dd}${lateTxt}. Indique son résultat (gagné / perdu) dans Mon compte quand le match est fini.${shotTxt}`;
  }

  /* Réparation : les captures ajoutées avant la lecture « carte Winamax » ont un libellé illisible (charabia). On relit leur
     capture enregistrée avec le lecteur actuel et on refait le pari proprement (reconnu par l'app, résultat suivi comme les autres). */
  let repairing = false;
  /* ---------- Reconnaissance des noms (joueurs, équipes) qui APPREND ----------
     1. mémoire : ce qui a déjà été reconnu ou confirmé (« bruges » -> Club Brugge, « ruiz » -> Fabián Ruiz) est repris sans question ;
     2. effectifs des matchs du jour (ESPN) pour les joueurs, équipes des matchs analysés pour les clubs ;
     3. recherche sur le web (moteur de recherche gratuit d'ESPN, tous sports) quand rien n'est trouvé ;
     4. vraie hésitation entre plusieurs possibilités : l'app demande UNE fois et retient la réponse.
     La mémoire est rangée avec les données du compte (synchronisée entre appareils). */
  const MEM = 'noms-appris';
  const memGet = async () => (await App.db.get('kv', MEM)) || {};
  async function learn(key, v) {
    if (!key) return;
    const m = await memGet();
    m[key] = { ...v, x: ((m[key] || {}).x || 0) + 1, at: Date.now() };
    await App.db.put('kv', MEM, m);
  }
  const KW = /d[ée]cisif|buteur|marque|passe d/i;
  const NZ = s => globalThis.Lecteur.nrm(s);
  const STOPN = new Set(['buteur', 'decisif', 'marque', 'passe', 'gagne', 'victoire', 'plus', 'moins', 'buts', 'les', 'des', 'deux', 'equipes',
    'match', 'cote', 'pour', 'avec', 'contre', 'sans', 'score', 'temps', 'over', 'under', 'double', 'chance', 'handicap', 'mise', 'safe', 'prono',
    'club', 'real', 'city', 'united', 'sporting', 'athletic', 'stade', 'olympique', 'racing', 'nul', 'win', 'but', 'set', 'sets', 'points', 'jeux']);
  const toks = s => new Set(NZ(s).split(' ').filter(w => w.length >= 3 && !STOPN.has(w)));
  // même équipe : un mot en commun (« Bayern Munich » / « FC Bayern »), ou un mot à une lettre près (« Bruges » / « Brugge ») ; pas un simple
  // début commun (« Bayer » Leverkusen n'est pas « Bayern » Munich)
  const sameTeam = (a, b) => { const A = toks(a), B = toks(b); return [...A].some(x => B.has(x) || [...B].some(y => x.length >= 5 && y.length >= 5 && x[0] === y[0] && Math.abs(x.length - y.length) <= 1 && lev(x, y) <= 1 && !(x.startsWith(y) || y.startsWith(x)))); };
  async function webSearch(q) { // moteur de recherche d'ESPN : joueurs et équipes, tous sports
    const j = await App.data.getJSON(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(q)}&limit=6`).catch(() => null);
    const out = [];
    ((j && j.results) || []).forEach(r => (r.contents || []).forEach(c => {
      if (r.type === 'player' || r.type === 'team') out.push({ type: r.type, n: c.displayName, team: r.type === 'player' ? c.subtitle : c.displayName });
    }));
    return out;
  }
  const typedWords = text => NZ(text).split(' ').filter(w => w.length >= 3 && !STOPN.has(w) && !/\d/.test(w));
  const sidesOf = d => (d.analyses || []).filter(a => a && a.match && a.match.h && a.match.a).flatMap(a => [a.match.h, a.match.a].map(s => ({ s, a })));
  // remplace dans le texte les mots écrits du nom par le nom complet (« fabian ruiz » -> « Fabián Ruiz »)
  function putName(text, full) {
    const fw = NZ(full).split(' '), last = fw[fw.length - 1], words = text.split(/\s+/), iL = words.findIndex(w => NZ(w) === last);
    if (iL < 0) return text;
    let i0 = iL; while (i0 > 0 && fw.slice(0, -1).includes(NZ(words[i0 - 1]))) i0--;
    words.splice(i0, iL - i0 + 1, full);
    return words.join(' ');
  }

  /* Prono qui ne nomme qu'un joueur (« Kimmich décisif », « Fabian Ruiz buteur ») : on trouve son équipe et on l'ajoute au texte
     pour que le lecteur trouve le match. Réponse : { text } ou { ask, q } (question) ou { text, info } (renseignement). */
  async function avecEquipe(d, text, choix) {
    if (!d || !KW.test(text) || (choix && choix.kind === 'aucun')) return { text };
    const t = ' ' + NZ(text) + ' ';
    // seulement les matchs suivis par ESPN (les matchs venus d'API-Football n'ont pas d'effectif ESPN : attente inutile)
    const foot = (d.analyses || []).filter(a => a && a.match && a.match.sp === 'soccer' && a.match.h && a.match.a && /^\d+$/.test(String(a.match.id)) && /\./.test(a.match.lg || '') && /^\d+$/.test(String(a.match.h.id)));
    const found = [];
    await Promise.all(foot.flatMap(a => [a.match.h, a.match.a].map(async s => {
      const ro = await App.data.soccerRoster(a.match.lg, s.id).catch(() => null);
      (ro || []).forEach(n => {
        const ws = NZ(n).split(' ').filter(w => w.length >= 3), last = ws[ws.length - 1];
        if (!last || last.length < 4 || !t.includes(` ${last} `)) return;
        const key = ws.filter(w => t.includes(` ${w} `)).join(' ');
        found.push({ kind: 'joueur', team: s.name, n, key, sc: key.split(' ').length });
      });
    })));
    const mem = await memGet();
    const memHit = Object.entries(mem).filter(([k, v]) => v.kind === 'joueur' && t.includes(` ${k} `)).sort((x, y) => y[0].length - x[0].length)[0];
    let pick = choix && choix.kind === 'joueur' ? choix : null;
    if (!pick && memHit) pick = found.find(f => f.n === memHit[1].n) || null; // déjà appris (et son équipe joue ce jour-là)
    if (!pick && found.length) {
      found.sort((x, y) => y.sc - x.sc);
      const top = found.filter(f => f.sc === found[0].sc).filter((f, i, l) => l.findIndex(g => g.n === f.n && g.team === f.team) === i);
      if (top.length === 1) pick = top[0];
      else return { text, ask: top.slice(0, 4), q: `Plusieurs joueurs possibles pour « ${top[0].key} » ce jour-là : lequel ? (l’app retiendra ta réponse)` };
    }
    if (!pick) { // personne dans les effectifs du jour : recherche sur le web
      const typed = typedWords(text).slice(0, 3).join(' ');
      const r = typed ? (await webSearch(typed)).filter(x => x.type === 'player') : [];
      if (r.length) {
        const side = sidesOf(d).find(x => sameTeam(x.s.name, r[0].team));
        if (side) pick = { kind: 'joueur', n: r[0].n, team: side.s.name, key: typed };
        else return { text, info: `${r[0].n} joue pour ${r[0].team} : pas de match de son équipe dans les matchs analysés ce jour-là.` };
      }
    }
    if (!pick) return { text };
    if (!memHit || choix) await learn(pick.key || NZ(pick.n).split(' ').pop(), { kind: 'joueur', n: pick.n, team: pick.team });
    return { text: `${pick.team} : ${putName(text, pick.n)}` };
  }

  /* Équipe écrite autrement que dans l'analyse (« Bruges », « Leverkusen », faute de frappe…) : appelée seulement quand le lecteur
     ne trouve aucun match. Mémoire, puis ressemblance avec les équipes du jour, puis recherche web ; demande si plusieurs. */
  async function quelleEquipe(d, text, choix) {
    if (!d || (choix && choix.kind === 'aucun')) return { text };
    const words = typedWords(text), sides = sidesOf(d), mem = await memGet();
    const swap = (w, name) => text.replace(new RegExp(`(^|[^\\p{L}])${w}(?=$|[^\\p{L}])`, 'iu'), `$1${name}`);
    const fold = s => NZ(s);
    if (choix && choix.kind === 'equipe') { await learn(choix.key, { kind: 'equipe', n: choix.n }); return { text: swapRaw(text, choix.key, choix.n) }; }
    for (const w of words) {
      const m = mem[w];
      if (m && m.kind === 'equipe' && sides.some(x => x.s.name === m.n)) { await learn(w, m); return { text: swapRaw(text, w, m.n) }; }
    }
    // ressemblance : même début (5 lettres), ou une seule lettre de différence
    const near = (a, b) => a.length >= 5 && b.length >= 5 && a[0] === b[0] && (a === b || (Math.abs(a.length - b.length) <= 1 && lev(a, b) <= 1) || (a.length >= 7 && b.length >= 7 && lev(a, b) <= 2));
    for (const w of words) {
      const c = sides.filter(x => [...toks(x.s.name), ...toks(x.s.short || '')].some(y => near(w, y)));
      const uniq = c.filter((x, i, l) => l.findIndex(y => y.s.name === x.s.name) === i);
      if (uniq.length === 1) { await learn(w, { kind: 'equipe', n: uniq[0].s.name }); return { text: swapRaw(text, w, uniq[0].s.name) }; }
      if (uniq.length > 1) return { text, ask: uniq.slice(0, 4).map(x => ({ kind: 'equipe', n: x.s.name, key: w })), q: `« ${w} » : quelle équipe ? (l’app retiendra ta réponse)` };
    }
    // recherche sur le web : le nom officiel de l'équipe, puis rapprochement avec les matchs du jour
    for (const w of words.slice(0, 3)) {
      const r = (await webSearch(w)).filter(x => x.type === 'team');
      const side = r.length && sides.find(x => r.slice(0, 3).some(y => sameTeam(x.s.name, y.n)));
      if (side) { await learn(w, { kind: 'equipe', n: side.s.name }); return { text: swapRaw(text, w, side.s.name) }; }
    }
    return { text };
  }
  function swapRaw(text, key, name) {
    const words = text.split(/\s+/), i = words.findIndex(w => NZ(w) === key);
    if (i < 0) return `${name} ${text}`;
    words[i] = name;
    return words.join(' ');
  }
  function lev(a, b) {
    const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) m[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return m[a.length][b.length];
  }

  // ce pari manuel serait-il reconnu aujourd'hui ? (le lecteur progresse : « joueur décisif », nouveaux formats…)
  async function recognizable(text, odd, jour) {
    const day = jour.replace(/-/g, ''), d = await analyse(day);
    if (!d || !text) return false;
    const t0 = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), 3).getTime();
    text = (await avecEquipe(d, text)).text;
    const inText = globalThis.Lecteur.oddOf(text).v;
    if (App.lecteur(d, odd && !inText ? `${text} @${odd}` : text, t0).some(l => l.v !== 'nr' && l.ref && l.settle)) return true;
    // sinon : match trouvé sur Flashscore avec un seul pari possible (s'il faut demander, l'utilisateur l'ajoutera à nouveau)
    const u = App.universel ? await App.universel.lire(text, day).catch(() => ({})) : {};
    return !!(u.bets && u.bets.length);
  }
  async function repair() {
    if (repairing || !App.ocr) return 0;
    repairing = true;
    let n = 0;
    try {
      const history = await App.db.all('history');
      for (const [k, v] of history) {
        if (v.src !== 'perso' || v.bet?.settle?.k !== '1x2' || v.bet.sport !== 'soccer' || !v.txt ||
            !/(score\s+exact|\b\d{1,2}\s*[-–:]\s*\d{1,2}\b|\b0\.\d\b)/i.test(v.txt)) continue;
        const data = await analyse(v.day);
        if (!data) continue;
        const legs = App.lecteur(data, v.txt, v.bet.ts - 60000);
        const l = legs.length === 1 && legs[0];
        if (l?.settle?.k !== 'cs' || String(l.ref?.id) !== String(v.bet.ref.id)) continue;
        const id = betOf(l).id;
        if (await App.db.get('history', mineKey(v.day, id))) continue;
        await App.db.correctBet(k, v.bet.id, { id, label: l.label, settle: l.settle, p: l.p });
        n++;
      }
      const list = history.filter(([k, v]) => v.src === 'perso' && !v.mm && v.manual && v.result == null && v.reread !== REPAIR_VER);
      for (const [k, v] of list) {
        const keep = async () => { v.reread = REPAIR_VER; await App.db.put('history', k, v); };
        try {
          const day = `${v.day.slice(0, 4)}-${v.day.slice(4, 6)}-${v.day.slice(6, 8)}`;
          let file = null, text = null, odd = v.bet.wx, jour = day, res = null, carte = false, leg = null;
          if (v.shot) {
            const blob = await (await fetch(v.shot)).blob();
            file = new File([blob], 'ticket.jpg', { type: blob.type || 'image/jpeg' });
            const r = await App.ocr.read(file).catch(() => null);
            if (r && r.kind === 'carte' && r.text) { text = r.text; odd = r.odd || odd; jour = r.date || day; res = r.res; carte = true; leg = r.leg; }
          }
          // pas de ticket lisible : on retente le texte écrit à la main avec le lecteur actuel
          if (!text && await recognizable(v.bet.label, odd, day)) text = v.bet.label;
          if (!text) { await keep(); continue; }
          await App.db.del('history', k);
          try { const r = await addOwn(text, odd, jour, file, { reread: true, res, carte, leg }); if (r && r.ask) await App.db.put('history', k, { ...v, reread: REPAIR_VER }); else n++; } // une question : on garde le pari tel quel
          catch (e) { await App.db.put('history', k, { ...v, reread: REPAIR_VER }); }
        } catch (e) { await keep(); }
      }
      // paris reconnus ajoutés avant l'enregistrement de l'analyse : on rattache l'analyse du match (archive du jour) à leur détail
      const sans = (await App.db.all('history')).filter(([k, v]) => (v.src === 'perso' || v.src === 'canal') && !v.manual && v.bet && !v.bet.an && v.bet.ref && v.bet.ref.id && !v.anTried);
      for (const [k, v] of sans) {
        try {
          const d = await analyse(v.day);
          const a = d && d.analyses.find(x => x.match && String(x.match.id) === String(v.bet.ref.id));
          if (a) { v.bet.an = App.engine.snap(a); n++; }
          v.anTried = true; await App.db.put('history', k, v);
        } catch (e) { /* on réessaiera */ }
      }
    } finally { repairing = false; }
    return n;
  }

  const gain = l => l.reduce((s, p) => s + mise(p) * (p.res === 'won' ? p.odd - 1 : p.res === 'lost' ? -1 : 0), 0);
  const done = l => l.filter(p => p.odd && (p.res === 'won' || p.res === 'lost'));
  const wl = l => { const x = done(l); return x.length ? `${x.filter(p => p.res === 'won').length}/${x.length}` : '–'; };
  // ROI = gain / total misé (pronos avec cote réglés), en petite case colorée
  const roiOf = x => { const st = x.reduce((s, p) => s + mise(p), 0); return st ? Math.round(gain(x) / st * 100) : 0; };
  const roiChip = x => { const r = roiOf(x); return `<span title="ROI : gain divisé par le total misé" style="display:inline-block;padding:1px 6px;border-radius:6px;font-size:11.5px;font-weight:700;border:1px solid currentColor" class="${r >= 0 ? 'res-won' : 'res-lost'}">ROI ${r >= 0 ? '+' : ''}${r} %</span>`; };
  const cellOf = l => { const x = done(l); if (!x.length) return '<span style="color:var(--muted)">–</span>'; const g = gain(x); return `<b class="${g >= 0 ? 'res-won' : 'res-lost'}">${eur(g)}</b> ${roiChip(x)}<div style="color:var(--muted);font-size:11.5px">${wl(x)} gagnés</div>`; };
  const cell = l => { const x = done(l); if (!x.length) return '<td class="n" style="color:var(--muted)">–</td>'; const g = gain(x); return `<td class="n"><b class="${g >= 0 ? 'res-won' : 'res-lost'}">${eur(g)}</b> ${roiChip(x)}<div style="color:var(--muted);font-size:11.5px">${wl(x)} gagnés</div></td>`; };
  const VERD = { suivre: ['✅ Bonne cote', 'res-won'], non: ['❌ Cote trop basse', 'res-lost'], mini: ['⏳ Cote à vérifier', ''], attendre: ['⏸ Attendre la compo', ''] };

  // publication réelle (message complet reçu du canal) : la ligne qui a donné le pari est surlignée
  // 👑 Roi des canaux : le plus de gain en unités (pronos avec cote, réglés) sur la période ; rendement et bilan affichés
  function kings(P, canals) {
    const now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
    const per = [['Cette semaine', +mon], ['Ce mois', +new Date(now.getFullYear(), now.getMonth(), 1)], ['Depuis le début', 0]];
    const box = ([t, from]) => {
      const rows = canals.map(cn => { const x = done(P.filter(p => p.canal === cn && +new Date(p.at) >= from)); return { cn, x, g: gain(x), st: x.reduce((s, p) => s + mise(p), 0) }; })
        .filter(r => r.x.length).sort((a, b) => b.g - a.g);
      if (!rows.length) return `<div class="kpi"><div class="l">👑 ${t}</div><div class="v" style="color:var(--muted)">–</div><div class="l">aucun prono réglé</div></div>`;
      const li = (r, i) => `<tr><td>${i ? i + 1 : '👑'}</td><td>${i ? esc(r.cn) : `<b>${esc(r.cn)}</b>`}</td><td class="n"><b class="${r.g >= 0 ? 'res-won' : 'res-lost'}">${eur(r.g)}</b></td><td class="n">${roiChip(r.x)}</td><td class="n" style="color:var(--muted)">${wl(r.x)}</td></tr>`;
      return `<div class="kpi" style="min-width:250px;flex:1"><div class="l">👑 ${t}</div><table class="mini" style="margin:4px 0 0;font-size:12px">${rows.map(li).join('')}</table></div>`;
    };
    return `<div class="kpis" style="flex:1;min-width:300px;flex-wrap:wrap">${per.map(box).join('')}</div>`;
  }
  function detail(p) {
    if (!p.texte) return '';
    const key = String(p.line || '').trim().slice(0, 60);
    const body = String(p.texte).split('\n').map(l => { const h = key && l.includes(key.slice(0, Math.min(key.length, 40))); return h ? `<mark class="cl">${esc(l)}</mark>` : esc(l); }).join('\n');
    const when = new Date(p.at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    return `<tr class="cdet" hidden><td colspan="9"><div style="color:var(--muted);font-size:12px">Publication de <b>${esc(p.canal)}</b> reçue le ${esc(when)}</div>
      <div class="cmsg">${body}</div>
      <div style="color:var(--muted);font-size:12px">Lu par l’app : <b>${esc(App.fr ? App.fr.label(p.label) : p.label)}</b> · ${esc(p.match || '')}${p.odd ? ` · cote du canal ${od(p.odd)}` : ' · pas de cote donnée'}${p.why ? ` · ${esc(p.why)}` : ''}${p.combo ? ` · dans un combiné @${String(p.combo.odd).replace('.', ',')}` : ''}</div></td></tr>`;
  }
  document.addEventListener('click', e => {
    const tr = e.target.closest && e.target.closest('tr[data-cpick]');
    if (!tr || e.target.closest('button, a')) return;
    const d = tr.nextElementSibling;
    if (d && d.classList.contains('cdet')) d.hidden = !d.hidden;
  });
  // Un canal : ses pronos des 30 derniers jours, gain et réussite (clic sur son nom dans le tableau)
  function monthHtml(cn, P, W, wxOf) {
    const from = Date.now() - 30 * 86400e3;
    const l = P.filter(p => p.canal === cn && +new Date(p.at) >= from).sort((a, b) => +new Date(b.at) - +new Date(a.at));
    const lw = W.filter(p => p.canal === cn && +new Date(p.at) >= from);
    return `<div class="sect"><h3>${esc(cn)} · 30 derniers jours <span style="color:var(--muted);font-size:14px">${l.length} prono${l.length > 1 ? 's' : ''} · <button class="linkb" data-canal="${esc(cn)}" style="all:unset;cursor:pointer;color:var(--accent)">fermer</button></span></h3>
      <div class="kpis"><div class="kpi"><div class="l">Tout suivre</div><div class="v num">${cellOf(l) }</div></div>
      <div class="kpi"><div class="l">Avec cotes Winamax</div><div class="v num">${cellOf(lw)}</div></div></div>
      <table class="mini"><tr style="color:var(--muted)"><td>Date</td><td>Pari</td><td class="n">Cote canal</td><td class="n">Cote Winamax</td><td>Verdict</td><td class="n">Résultat</td></tr>
      ${l.map(p => { const [vt, vc] = VERD[p.v] || [p.v, '']; const wx = wxOf(p); return `<tr><td class="num" style="color:var(--muted);white-space:nowrap">${new Date(p.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</td><td><b>${esc(App.fr ? App.fr.label(p.label) : p.label)}</b><div style="color:var(--muted);font-size:11.5px">${esc(p.match || '')}</div></td><td class="n">${od(p.odd)}</td><td class="n">${od(wx)}</td><td class="${vc}" style="white-space:nowrap">${vt}</td><td class="n">${p.res === 'won' ? '<b class="res-won">gagné</b>' : p.res === 'lost' ? '<b class="res-lost">perdu</b>' : p.res === 'void' ? 'remboursé' : esc(p.liveTxt || (p.ts > Date.now() ? 'à venir' : 'en attente'))}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">Aucun prono sur 30 jours.</td></tr>'}</table></div>`;
  }
  async function render() {
    const c = await load();
    if (c.picks) await refix(c.picks); // l'historique du compte a pu arriver après la première lecture
    if (c.err) return `<div class="sect"><h3>Canaux</h3><div class="empty">${esc(c.err)}</div></div>`;
    const P = c.picks, canals = [...new Set(P.map(p => p.canal))].sort();
    await Promise.all(P.filter(p => !p.res && p.ts <= Date.now() && p.ts > Date.now() - 24 * 3600e3).map(async p => {
      if (p.liveAt && Date.now() - p.liveAt < 50000) return;
      p.liveAt = Date.now();
      const b = betOf(p, p.canal);
      const l = await App.engine.live(b).catch(() => null);
      const x = l?.x;
      if (!x || !['post','in'].includes(x.st)) { p.liveTxt = x?.st === 'pre' ? 'À venir' : 'Score indisponible'; return; }
      if (l.result) p.res = l.result;
      if (x.st === 'post' && !p.res) {
        const res = await App.engine.settleBet(b, new Map()).catch(() => null);
        if (res === true || res === false || res === 'void') p.res = res === true ? 'won' : res === false ? 'lost' : res;
      }
      const s = p.settle, kind = s.kind || s.k, goals = kind === 'tot' ? Number(x.h?.g) + Number(x.a?.g) : s.who === 'a' ? x.a?.g : x.h?.g;
      const crossed = p.sport === 'soccer' && ['team','tot'].includes(kind) && !s.half && goals > s.line;
      const status = x.st === 'post' ? 'terminé' : l.met ? 'condition remplie' : crossed && s.side === 'u' ? 'seuil dépassé' : x.detail || 'en cours';
      p.liveTxt = [App.engine.liveScore(x),status].filter(Boolean).join(' · ');
    }));
    const H = new Map(await App.db.all('history'));
    const ign = new Set((await App.db.get('kv', 'canaux-ignores')) || []);
    c.nrs = (c.nrs || []).filter(p => !ign.has(nrKey(p)));
    // cote réelle chez Winamax (relevée le matin, dans l'historique de l'app) : sert à la colonne « Avec cotes Winamax »
    const wxOf = p => { const h = H.get(mineKey(dayKey(p.at), betOf(p, p.canal).id)); return h && h.bet && h.bet.wx ? h.bet.wx : null; };
    const W = P.filter(p => wxOf(p)).map(p => ({ ...p, odd: wxOf(p) }));
    const playBtn = p => { if (!p.ref || p.ts <= Date.now()) return ''; const on = !!(H.get(mineKey(dayKey(p.at), betOf(p).id)) || {}).played || H.has(mineKey(dayKey(p.at), `mm:${betOf(p).id}`));
      return `<button class="pill ${on ? 'on' : ''}" data-cplay="${P.indexOf(p)}" style="margin-top:4px"><i>${on ? '✓' : ''}</i>${on ? 'Joué' : 'Je le joue'}</button>`; };
    const withOdd = P.filter(p => p.odd);
    let html = `<div class="sect"><h3>Canaux Telegram face à l’Analyste</h3>
      <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start"><div class="kpis">
        <div class="kpi"><div class="l">Messages reçus</div><div class="v num">${c.n}</div></div>
        <div class="kpi"><div class="l">Pronos reconnus</div><div class="v num">${P.length}</div><div class="l">${withOdd.length} avec une cote · ${c.nr} non reconnus</div></div>
        <div class="kpi"><div class="l">Tout suivre</div><div class="v num ${gain(done(P)) >= 0 ? 'res-won' : 'res-lost'}">${done(P).length ? eur(gain(done(P))) : '–'}</div><div class="l">${done(P).length ? roiChip(done(P)) + ' · ' : ''}${wl(P)} gagnés</div></div>
        <div class="kpi"><div class="l">Seulement « Bonne cote »</div><div class="v num ${gain(done(P.filter(p => p.v === 'suivre'))) >= 0 ? 'res-won' : 'res-lost'}">${done(P.filter(p => p.v === 'suivre')).length ? eur(gain(done(P.filter(p => p.v === 'suivre')))) : '–'}</div><div class="l">${done(P.filter(p => p.v === 'suivre')).length ? roiChip(done(P.filter(p => p.v === 'suivre'))) + ' · ' : ''}${wl(P.filter(p => p.v === 'suivre'))} gagnés</div></div>
      </div>
      ${kings(P, canals)}</div>
      <table class="mini"><tr style="color:var(--muted)"><td>Canal</td><td class="n">Pronos</td><td class="n">Avec cote</td><td class="n">Tout suivre</td><td class="n">Seulement « Bonne cote »</td><td class="n" title="Pronos dont la cote réelle chez Winamax est connue : gain calculé avec cette cote">Avec cotes Winamax</td><td class="n">Les « Cote trop basse »</td></tr>
      ${canals.map(cn => { const l = P.filter(p => p.canal === cn); return `<tr><td><button class="linkb" data-canal="${esc(cn)}" title="Voir ses paris des 30 derniers jours" style="all:unset;cursor:pointer;font-weight:700;color:var(--accent);text-decoration:underline dotted">${esc(cn)}</button></td><td class="n">${l.length}</td><td class="n">${l.filter(p => p.odd).length}</td>${cell(l)}${cell(l.filter(p => p.v === 'suivre'))}<td class="n">${cellOf(W.filter(p => p.canal === cn))}</td>${cell(l.filter(p => p.v === 'non'))}</tr>`; }).join('')}
      </table>
      ${openedCanal ? monthHtml(openedCanal, P, W, wxOf) : ''}
      <p class="muted" style="margin:8px 0 0">Peu de pronos pour l’instant : un bilan sur quelques jours ne prouve rien. Il devient parlant à partir de plusieurs centaines de pronos par canal.</p></div>`;
    const byDay = {}, nrDay = {};
    P.forEach(p => (byDay[dayKey(p.at)] = byDay[dayKey(p.at)] || []).push(p));
    (c.nrs || []).forEach(p => { (nrDay[dayKey(p.at)] = nrDay[dayKey(p.at)] || []).push(p); byDay[dayKey(p.at)] = byDay[dayKey(p.at)] || []; });
    // pronos que l'app n'a pas su relier à un pari calculé : affichés quand même, avec la raison
    const nrHtml = l => !l || !l.length ? '' : `<details class="cnr" open><summary>${l.length} prono${l.length > 1 ? 's' : ''} non reconnu${l.length > 1 ? 's' : ''} (pas de chance calculée)</summary>
      <table class="mini">${l.map(p => `<tr data-cpick style="cursor:pointer"><td class="num" style="color:var(--muted);white-space:nowrap">${new Date(p.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td><td>${esc(p.canal)}</td><td>« ${esc(String(p.line).slice(0, 110))} »<div style="color:var(--muted);font-size:11.5px">${p.match ? esc(p.match) + ' · ' : ''}${esc(p.why || '')}</div></td><td class="n">${od(p.odd)}</td><td class="n"><button class="pill" data-nrdel="${esc(nrKey(p))}" title="Retirer ce message de la liste">🗑</button></td></tr><tr class="cdet" hidden><td colspan="5"><div class="cmsg">${esc(p.texte)}</div></td></tr>`).join('')}</table></details>`;
    Object.keys(byDay).sort().reverse().forEach(day => {
      const l = byDay[day], dt = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8));
      html += `<div class="sect"><h3>${esc(dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))} <span style="color:var(--muted);font-size:14px">${l.length} prono${l.length > 1 ? 's' : ''}</span></h3>
        <table class="mini"><tr style="color:var(--muted)"><td>Reçu</td><td>Canal</td><td>Pari</td><td class="n">Cote canal</td><td class="n">Mise</td><td class="n">Analyste</td><td class="n">Cote mini</td><td>Verdict</td><td class="n">Résultat</td></tr>
        ${l.map(p => { const [vt, vc] = VERD[p.v] || [p.v, '']; return `<tr data-cpick title="Cliquer pour lire la publication complète" style="cursor:pointer">
          <td class="num" style="color:var(--muted);white-space:nowrap">${new Date(p.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
          <td>${esc(p.canal)}</td>
          <td><b>${esc(App.fr ? App.fr.label(p.label) : p.label)}</b><div style="color:var(--muted);font-size:11.5px">${esc(p.match)} · « ${esc(p.line.slice(0, 90))} »${p.gen ? ' · chance recalculée' : ''}${p.combo ? ` · dans un combiné @${String(p.combo.odd).replace('.', ',')}` : ''}</div>${playBtn(p)}</td>
          <td class="n">${od(p.odd)}</td><td class="n" title="${esc(p.conf || '')}">${String(mise(p)).replace('.', ',')} u</td><td class="n">${Math.round(p.p * 100)} %</td><td class="n">${od(p.min)}</td>
          <td class="${vc}" style="white-space:nowrap">${vt}</td>
          <td class="n">${p.res === 'won' ? '<b class="res-won">gagné</b>' : p.res === 'lost' ? '<b class="res-lost">perdu</b>' : p.res === 'void' ? 'remboursé' : p.ts > Date.now() ? '<span style="color:var(--muted)">à venir</span>' : (App.ui && App.ui.met && App.ui.met(betOf(p, p.canal).id)) ? App.ui.MET : esc(p.liveTxt || (p.ts > Date.now() ? 'à venir' : 'en attente'))}</td></tr>${detail(p)}`; }).join('')}
        </table>${nrHtml(nrDay[day])}</div>`;
    });
    if (!P.length) html += `<div class="sect"><div class="empty">Aucun prono reconnu pour l’instant. L’écoute des canaux (PC ou téléphone) doit tourner.</div></div>`;
    html += `<div class="sect"><h3>Comment lire cette page</h3><p class="recap">Chaque prono reçu de tes canaux est relu et comparé au calcul de l’Analyste du jour. <b>Bonne cote</b> : la cote annoncée par le canal dépasse la cote minimum de l’Analyste. <b>Cote trop basse</b> : elle est en dessous. Ce n’est pas un pronostic de défaite : un pari à cote trop basse peut très bien gagner, mais à force de jouer ce genre de pari on perd plus qu’on ne gagne. Le canal donne la cote de <b>son</b> bookmaker : sur Winamax, prends seulement si la cote est au moins égale à la cote minimum.<br>Bilans en <b>unités</b> (1 u = 1 % de ta bankroll), avec la mise que le canal conseille : 2 u « grosse confiance », 1,5 u « confiance », 1 u normal, 0,75 u avec une réserve (⚠️), 0,5 u « pas une confiance », « fun » ou rubrique grosses cotes ; une mise écrite (« 3 % ») est reprise telle quelle.</p></div>`;
    return html;
  }
  /* Capture d'écran du pari : choisie avec le bouton, GLISSÉE sur la ligne d'ajout, ou COLLÉE (Ctrl+V) dans le champ du prono.
     L'image reste en attente (avec un aperçu) jusqu'au clic sur « Ajouter ». */
  let pend = null, pendUrl = '', ocrMsg = '', ocrBusy = false, lu = null; // lu : dernier ticket lu (pour les combinés)
  const isImg = f => f && /^image\//.test(f.type || '');
  function prevHtml() {
    return pend ? `<span class="shotprev"><img src="${pendUrl}" alt="Capture en attente"><b>${esc(ocrMsg || 'Capture prête')}</b><button type="button" data-shotclear title="Retirer la capture">✕</button></span>` : '';
  }
  // lit le texte de la capture et pré-remplit « Mon prono » + la cote (sans écraser ce que l'utilisateur a déjà écrit)
  async function readShot(f) {
    const tx = document.getElementById('myp-txt'), od = document.getElementById('myp-odd');
    if (tx && tx.value.trim() && od && od.value.trim()) return;
    ocrBusy = true; ocrMsg = 'Lecture de la capture…'; paint();
    try {
      const r = await App.ocr.read(f, p => { if (pend === f) { ocrMsg = `Lecture de la capture… ${p} %`; paint(); } });
      if (pend !== f) return;
      lu = { f, r };
      const tx2 = document.getElementById('myp-txt'), od2 = document.getElementById('myp-odd');
      if (r.text && tx2 && !tx2.value.trim()) tx2.value = r.text;
      if (r.odd && od2 && !od2.value.trim()) od2.value = r.odd.replace('.', ',');
      // la date du ticket (jour du match) règle le calendrier : plus besoin de la choisir à la main
      const dy = document.getElementById('myp-day');
      if (r.date && dy && r.date <= dy.max && r.date >= '2026-01-01') dy.value = r.date;
      const RES = { won: ' (ticket GAGNÉ)', lost: ' (ticket PERDU)', void: ' (ticket annulé)' };
      ocrMsg = r.kind === 'combine' ? `Combiné lu : ${r.legs.length} matchs${r.complet ? '' : ' (incomplet ?)'} : vérifie puis Ajouter` : r.text ? `Ticket lu${RES[r.res] || ''} : vérifie puis Ajouter` : 'Rien de lisible : écris le prono';
    } catch (e) { ocrMsg = 'Lecture impossible : écris le prono'; }
    ocrBusy = false; if (pend === f) paint();
  }
  function paint() {
    const p = document.getElementById('myp-prev'); if (p) p.innerHTML = prevHtml();
    const l = document.querySelector('[data-shotlbl]'); if (l) l.textContent = pend ? '📷 Changer' : '📷 Capture (ou glisser une image ici)';
  }
  function setShot(f) {
    if (!isImg(f)) return false;
    if (pendUrl) URL.revokeObjectURL(pendUrl);
    pend = f; pendUrl = URL.createObjectURL(f); ocrMsg = ''; paint(); readShot(f); return true;
  }
  const clearShot = () => { if (pendUrl) URL.revokeObjectURL(pendUrl); pend = null; pendUrl = ''; ocrMsg = ''; ocrBusy = false; paint(); };
  document.addEventListener('change', e => {
    if (e.target.id === 'myp-shot') { setShot(e.target.files && e.target.files[0]); e.target.value = ''; }
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-shotclear]')) clearShot(); });
  const zone = e => e.target.closest && e.target.closest('.wal-add');
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => {
    const z = zone(e); if (!z) return;
    e.preventDefault(); z.classList.add('drag');
  }));
  document.addEventListener('dragleave', e => { const z = zone(e); if (z && !z.contains(e.relatedTarget)) z.classList.remove('drag'); });
  document.addEventListener('drop', e => {
    const z = zone(e); if (!z) return;
    e.preventDefault(); z.classList.remove('drag');
    const f = [...(e.dataTransfer && e.dataTransfer.files || [])].find(isImg);
    if (f) setShot(f);
  });
  document.addEventListener('paste', e => {
    if (!e.target || e.target.id !== 'myp-txt') return;
    const f = [...(e.clipboardData && e.clipboardData.items || [])].map(i => i.kind === 'file' ? i.getAsFile() : null).find(isImg);
    if (f) { e.preventDefault(); setShot(f); }
  });
  return { openCanal: n => { openedCanal = openedCanal === n ? null : n; }, avecEquipe, quelleEquipe, repair, shotPending: () => pend, shotClear: clearShot, prevHtml, render, play, addOwn, iaBilan, picks: async () => { const c = await load(); return c.err ? null : c.picks; }, reset: () => { cache = null; } };
})();
App.lecteur = (d, texte, at) => globalThis.Lecteur.lireMessage(d, texte, at);
