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
  const REPAIR_VER = 4;
  const dayKey = t => new Date(t).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
  const files = new Map(), results = new Map();
  let cache = null, cacheAt = 0;

  async function analyse(day) {
    if (!files.has(day)) files.set(day, (async () => {
      const r = await fetch(`en-ligne/${day}.json`, { cache: 'no-store' });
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

  async function load() {
    if (cache && Date.now() - cacheAt < 10 * 60e3) return cache;
    const r = await fetch('/api/canaux', { cache: 'no-store' });
    if (r.status === 401 || r.status === 403 || r.status === 404) return { err: 'L’onglet Canaux est réservé au compte administrateur (celui qui reçoit les messages des canaux).' };
    if (!r.ok) return { err: `Messages des canaux indisponibles (erreur ${r.status}).` };
    const msgs = ((await r.json()).messages || []).filter(m => m && m.texte);
    const picks = [], seen = new Map();
    let nr = 0;
    for (const m of msgs) {
      const d = await analyse(dayKey(m.at));
      if (!d) continue;
      for (const l of App.lecteur(d, m.texte, m.at)) {
        if (l.v === 'nr') { if (l.odd) nr++; continue; }
        // un canal répète souvent le même prono (rappel, « validé ») : on le garde une fois, avec sa cote si elle a été donnée
        const key = `${m.canal}|${l.match}|${l.label}`, prev = seen.get(key);
        if (prev) { if (!prev.odd && l.odd) Object.assign(prev, { ...l, at: prev.at, canal: m.canal, texte: m.texte, at2: m.at }); continue; }
        const p = { ...l, at: m.at, canal: m.canal || 'Canal', texte: m.texte };
        seen.set(key, p); picks.push(p);
      }
    }
    await Promise.all(picks.map(async p => { const r = await settle(p); p.res = r === null ? null : r === 'void' ? 'void' : r ? 'won' : 'lost'; }));
    cache = { picks: picks.sort((a, b) => b.at - a.at), nr, n: msgs.length }; cacheAt = Date.now();
    return cache;
  }

  /* ---- « Mon compte » : pronos des canaux que je joue + mes propres pronos (historique, joué) ---- */
  const mineKey = (day, id) => `${day}|B|${id}`;
  const betOf = (l, src) => ({ id: `m:${l.ref ? l.ref.id : 'x'}:${l.label}`, label: l.label, matchName: l.match, p: l.p, conf: 0.6, settle: l.settle, ref: l.ref,
    ts: l.ts, sport: l.sport || 'soccer', comp: src, wx: l.odd || null, notes: [] });
  async function addBet(day, bet, extra) {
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
    if (v && v.played) await App.db.del('history', k);
    else {
      const d = await analyse(day); // photo de l'analyse du match : l'analyse approfondie reste visible dans le détail du pari
      if (d && p.ai != null && d.analyses[p.ai]) bet.an = App.engine.snap(d.analyses[p.ai]);
      await addBet(day, bet, { src: 'canal', canal: p.canal });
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
  async function addOwn(text, odd, jour, file, opts = {}) {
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
    const extra = { src: 'perso', txt: String(text).slice(0, 300),...(shot ? { shot } : {}), ...(past ? { late: true } : {}), ...(opts.reread ? { reread: REPAIR_VER } : {}) };
    const d = await analyse(day);
    text = await avecEquipe(d, text);
    const inText = globalThis.Lecteur.oddOf(text).v;
    const legs = d ? App.lecteur(d, odd && !inText ? `${text} @${odd}` : text, past ? t0 : now).filter(l => l.v !== 'nr' && l.ref && l.settle) : [];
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
    if (!odd) return `L’app ne reconnaît pas ce pari dans les matchs analysés le ${dd}. Indique au moins la cote pour l’ajouter : tu mettras toi-même le résultat.`;
    const ts = past ? t0 + 9 * 3600e3 : now; // midi de la journée choisie
    await addBet(day, { id: `m:perso:${now}`, label: text.slice(0, 90), matchName: 'Mon prono', p: Math.min(0.97, 0.95 / odd), conf: 0.6, settle: null,
      ref: { src: 'perso', id: `perso${now}`, ts }, ts, sport: 'soccer', comp: 'Mon prono', wx: odd, notes: [] }, { ...extra, manual: true, ...(opts.res ? { result: opts.res } : {}) }
    );
    return `Pari non reconnu par l’app : ajouté quand même pour le ${dd}${lateTxt}. Indique son résultat (gagné / perdu) dans Mon compte quand le match est fini.${shotTxt}`;
  }

  /* Réparation : les captures ajoutées avant la lecture « carte Winamax » ont un libellé illisible (charabia). On relit leur
     capture enregistrée avec le lecteur actuel et on refait le pari proprement (reconnu par l'app, résultat suivi comme les autres). */
  let repairing = false;
  /* Prono qui ne nomme qu'un joueur (« Kimmich décisif », « Fabian Ruiz buteur ») : on cherche le joueur dans les effectifs des
     matchs de foot du jour (ESPN, en cache 24 h) et on ajoute le nom de son équipe pour que le lecteur trouve le match. */
  async function avecEquipe(d, text) {
    if (!d || !/d[ée]cisif|buteur|marque|passe d/i.test(text)) return text;
    const N = globalThis.Lecteur.nrm, t = ' ' + N(text) + ' ';
    const foot = (d.analyses || []).filter(a => a && a.match && a.match.sp === 'soccer' && a.match.h && a.match.a);
    const found = [];
    await Promise.all(foot.flatMap(a => [a.match.h, a.match.a].map(async s => {
      const ro = await App.data.soccerRoster(a.match.lg, s.id).catch(() => null);
      (ro || []).forEach(n => {
        const ws = N(n).split(' ').filter(w => w.length >= 3), last = ws[ws.length - 1];
        if (!last || last.length < 4 || !t.includes(` ${last} `)) return;
        found.push({ team: s.name, n, sc: ws.filter(w => t.includes(` ${w} `)).length });
      });
    })));
    if (!found.length) return text;
    found.sort((x, y) => y.sc - x.sc);
    if (found.length > 1 && found[1].sc === found[0].sc && found[1].team !== found[0].team) return text; // deux joueurs possibles : on ne devine pas
    // nom complet du joueur à la place de ce qui a été écrit (« fabian ruiz » -> « Fabián Ruiz ») : le règlement le retrouve sûrement
    const f = found[0], last = N(f.n).split(' ').pop();
    const words = text.split(/\s+/), iL = words.findIndex(w => N(w) === last);
    const firsts = N(f.n).split(' ').slice(0, -1);
    let i0 = iL; while (i0 > 0 && firsts.includes(N(words[i0 - 1]))) i0--;
    if (iL >= 0) words.splice(i0, iL - i0 + 1, f.n);
    return `${f.team} : ${words.join(' ')}`;
  }

  // ce pari manuel serait-il reconnu aujourd'hui ? (le lecteur progresse : « joueur décisif », nouveaux formats…)
  async function recognizable(text, odd, jour) {
    const day = jour.replace(/-/g, ''), d = await analyse(day);
    if (!d || !text) return false;
    const t0 = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8), 3).getTime();
    text = await avecEquipe(d, text);
    const inText = globalThis.Lecteur.oddOf(text).v;
    return App.lecteur(d, odd && !inText ? `${text} @${odd}` : text, t0).some(l => l.v !== 'nr' && l.ref && l.settle);
  }
  async function repair() {
    if (repairing || !App.ocr) return 0;
    repairing = true;
    let n = 0;
    try {
      const list = (await App.db.all('history')).filter(([k, v]) => v.src === 'perso' && v.manual && v.result == null && v.reread !== REPAIR_VER);
      for (const [k, v] of list) {
        const keep = async () => { v.reread = REPAIR_VER; await App.db.put('history', k, v); };
        try {
          const day = `${v.day.slice(0, 4)}-${v.day.slice(4, 6)}-${v.day.slice(6, 8)}`;
          let file = null, text = null, odd = v.bet.wx, jour = day, res = null;
          if (v.shot) {
            const blob = await (await fetch(v.shot)).blob();
            file = new File([blob], 'ticket.jpg', { type: blob.type || 'image/jpeg' });
            const r = await App.ocr.read(file).catch(() => null);
            if (r && r.kind === 'carte' && r.text) { text = r.text; odd = r.odd || odd; jour = r.date || day; res = r.res; }
          }
          // pas de ticket lisible : on retente le texte écrit à la main avec le lecteur actuel
          if (!text && await recognizable(v.bet.label, odd, day)) text = v.bet.label;
          if (!text) { await keep(); continue; }
          await App.db.del('history', k);
          try { await addOwn(text, odd, jour, file, { reread: true, res }); n++; }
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
  const cell = l => { const x = done(l); if (!x.length) return '<td class="n" style="color:var(--muted)">–</td>'; const g = gain(x); return `<td class="n"><b class="${g >= 0 ? 'res-won' : 'res-lost'}">${eur(g)}</b><div style="color:var(--muted);font-size:11.5px">${wl(x)} gagnés</div></td>`; };
  const VERD = { suivre: ['✅ Bonne cote', 'res-won'], non: ['❌ Cote trop basse', 'res-lost'], mini: ['⏳ Cote à vérifier', ''], attendre: ['⏸ Attendre la compo', ''] };

  // publication réelle (message complet reçu du canal) : la ligne qui a donné le pari est surlignée
  function detail(p) {
    if (!p.texte) return '';
    const key = String(p.line || '').trim().slice(0, 60);
    const body = String(p.texte).split('\n').map(l => { const h = key && l.includes(key.slice(0, Math.min(key.length, 40))); return h ? `<mark class="cl">${esc(l)}</mark>` : esc(l); }).join('\n');
    const when = new Date(p.at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    return `<tr class="cdet" hidden><td colspan="9"><div style="color:var(--muted);font-size:12px">Publication de <b>${esc(p.canal)}</b> reçue le ${esc(when)}</div>
      <div class="cmsg">${body}</div>
      <div style="color:var(--muted);font-size:12px">Lu par l’app : <b>${esc(App.fr ? App.fr.label(p.label) : p.label)}</b> · ${esc(p.match || '')}${p.odd ? ` · cote du canal ${od(p.odd)}` : ' · pas de cote donnée'}${p.why ? ` · ${esc(p.why)}` : ''}</div></td></tr>`;
  }
  document.addEventListener('click', e => {
    const tr = e.target.closest && e.target.closest('tr[data-cpick]');
    if (!tr || e.target.closest('button, a')) return;
    const d = tr.nextElementSibling;
    if (d && d.classList.contains('cdet')) d.hidden = !d.hidden;
  });
  async function render() {
    const c = await load();
    if (c.err) return `<div class="sect"><h3>Canaux</h3><div class="empty">${esc(c.err)}</div></div>`;
    const P = c.picks, canals = [...new Set(P.map(p => p.canal))].sort();
    const H = new Map(await App.db.all('history'));
    const playBtn = p => { if (!p.ref || p.ts <= Date.now()) return ''; const on = !!(H.get(mineKey(dayKey(p.at), betOf(p).id)) || {}).played;
      return `<button class="pill ${on ? 'on' : ''}" data-cplay="${P.indexOf(p)}" style="margin-top:4px"><i>${on ? '✓' : ''}</i>${on ? 'Joué' : 'Je le joue'}</button>`; };
    const withOdd = P.filter(p => p.odd);
    let html = `<div class="sect"><h3>Canaux Telegram face à l’Analyste</h3>
      <p class="recap">Chaque prono reçu de tes canaux est relu et comparé au calcul de l’Analyste du jour. <b>Bonne cote</b> : la cote annoncée par le canal dépasse la cote minimum de l’Analyste. <b>Cote trop basse</b> : elle est en dessous. Ce n’est pas un pronostic de défaite : un pari à cote trop basse peut très bien gagner, mais à force de jouer ce genre de pari on perd plus qu’on ne gagne. Le canal donne la cote de <b>son</b> bookmaker : sur Winamax, prends seulement si la cote est au moins égale à la cote minimum.<br>Bilans en <b>unités</b> (1 u = 1 % de ta bankroll), avec la mise que le canal conseille : 2 u « grosse confiance », 1,5 u « confiance », 1 u normal, 0,75 u avec une réserve (⚠️), 0,5 u « pas une confiance », « fun » ou rubrique grosses cotes ; une mise écrite (« 3 % ») est reprise telle quelle.</p>
      <div class="kpis">
        <div class="kpi"><div class="l">Messages reçus</div><div class="v num">${c.n}</div></div>
        <div class="kpi"><div class="l">Pronos reconnus</div><div class="v num">${P.length}</div><div class="l">${withOdd.length} avec une cote · ${c.nr} non reconnus</div></div>
        <div class="kpi"><div class="l">Tout suivre</div><div class="v num ${gain(done(P)) >= 0 ? 'res-won' : 'res-lost'}">${done(P).length ? eur(gain(done(P))) : '–'}</div><div class="l">${wl(P)} gagnés</div></div>
        <div class="kpi"><div class="l">Seulement « Bonne cote »</div><div class="v num ${gain(done(P.filter(p => p.v === 'suivre'))) >= 0 ? 'res-won' : 'res-lost'}">${done(P.filter(p => p.v === 'suivre')).length ? eur(gain(done(P.filter(p => p.v === 'suivre')))) : '–'}</div><div class="l">${wl(P.filter(p => p.v === 'suivre'))} gagnés</div></div>
      </div>
      <table class="mini"><tr style="color:var(--muted)"><td>Canal</td><td class="n">Pronos</td><td class="n">Avec cote</td><td class="n">Tout suivre</td><td class="n">Seulement « Bonne cote »</td><td class="n">Les « Cote trop basse »</td></tr>
      ${canals.map(cn => { const l = P.filter(p => p.canal === cn); return `<tr><td><b>${esc(cn)}</b></td><td class="n">${l.length}</td><td class="n">${l.filter(p => p.odd).length}</td>${cell(l)}${cell(l.filter(p => p.v === 'suivre'))}${cell(l.filter(p => p.v === 'non'))}</tr>`; }).join('')}
      </table>
      <p class="muted" style="margin:8px 0 0">Peu de pronos pour l’instant : un bilan sur quelques jours ne prouve rien. Il devient parlant à partir de plusieurs centaines de pronos par canal.</p></div>`;
    const byDay = {};
    P.forEach(p => (byDay[dayKey(p.at)] = byDay[dayKey(p.at)] || []).push(p));
    Object.keys(byDay).sort().reverse().forEach(day => {
      const l = byDay[day], dt = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8));
      html += `<div class="sect"><h3>${esc(dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))} <span style="color:var(--muted);font-size:14px">${l.length} prono${l.length > 1 ? 's' : ''}</span></h3>
        <table class="mini"><tr style="color:var(--muted)"><td>Reçu</td><td>Canal</td><td>Pari</td><td class="n">Cote canal</td><td class="n">Mise</td><td class="n">Analyste</td><td class="n">Cote mini</td><td>Verdict</td><td class="n">Résultat</td></tr>
        ${l.map(p => { const [vt, vc] = VERD[p.v] || [p.v, '']; return `<tr data-cpick title="Cliquer pour lire la publication complète" style="cursor:pointer">
          <td class="num" style="color:var(--muted);white-space:nowrap">${new Date(p.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
          <td>${esc(p.canal)}</td>
          <td><b>${esc(App.fr ? App.fr.label(p.label) : p.label)}</b><div style="color:var(--muted);font-size:11.5px">${esc(p.match)} · « ${esc(p.line.slice(0, 90))} »${p.gen ? ' · chance recalculée' : ''}</div>${playBtn(p)}</td>
          <td class="n">${od(p.odd)}</td><td class="n" title="${esc(p.conf || '')}">${String(mise(p)).replace('.', ',')} u</td><td class="n">${Math.round(p.p * 100)} %</td><td class="n">${od(p.min)}</td>
          <td class="${vc}" style="white-space:nowrap">${vt}</td>
          <td class="n">${p.res === 'won' ? '<b class="res-won">gagné</b>' : p.res === 'lost' ? '<b class="res-lost">perdu</b>' : p.res === 'void' ? 'remboursé' : p.ts > Date.now() ? '<span style="color:var(--muted)">à venir</span>' : '<span style="color:var(--muted)">en attente</span>'}</td></tr>${detail(p)}`; }).join('')}
        </table></div>`;
    });
    if (!P.length) html += `<div class="sect"><div class="empty">Aucun prono reconnu pour l’instant. L’écoute des canaux (PC ou téléphone) doit tourner.</div></div>`;
    return html;
  }
  /* Capture d'écran du pari : choisie avec le bouton, GLISSÉE sur la ligne d'ajout, ou COLLÉE (Ctrl+V) dans le champ du prono.
     L'image reste en attente (avec un aperçu) jusqu'au clic sur « Ajouter ». */
  let pend = null, pendUrl = '', ocrMsg = '', ocrBusy = false;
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
      const tx2 = document.getElementById('myp-txt'), od2 = document.getElementById('myp-odd');
      if (r.text && tx2 && !tx2.value.trim()) tx2.value = r.text;
      if (r.odd && od2 && !od2.value.trim()) od2.value = r.odd.replace('.', ',');
      // la date du ticket (jour du match) règle le calendrier : plus besoin de la choisir à la main
      const dy = document.getElementById('myp-day');
      if (r.date && dy && r.date <= dy.max && r.date >= '2026-01-01') dy.value = r.date;
      const RES = { won: ' (ticket GAGNÉ)', lost: ' (ticket PERDU)', void: ' (ticket annulé)' };
      ocrMsg = r.text ? `Ticket lu${RES[r.res] || ''} : vérifie puis Ajouter` : 'Rien de lisible : écris le prono';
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
  return { avecEquipe, repair, shotPending: () => pend, shotClear: clearShot, prevHtml, render, play, addOwn, picks: async () => { const c = await load(); return c.err ? null : c.picks; }, reset: () => { cache = null; } };
})();
App.lecteur = (d, texte, at) => globalThis.Lecteur.lireMessage(d, texte, at);
