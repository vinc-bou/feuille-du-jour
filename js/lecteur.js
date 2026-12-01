/* Lecteur des messages des canaux Telegram (cerveau É11) — fichier COMMUN :
   - le serveur (worker/index.js) l'importe pour le verdict envoyé sur le téléphone à chaque message ;
   - l'app (onglet Canaux) le charge pour relire tous les messages reçus et comparer canal et Analyste.
   Rien d'autre ici que du calcul : pas de réseau, pas de stockage. */
(function () {
  /* Cerveau É11 complet : contre-analyse d'un prono de canal avec l'analyse du jour (en-ligne/dernier.json).
     Pour chaque ligne du message : match reconnu (équipes, joueurs de tennis, buteurs), type de pari (victoire, nul, double
     chance, plus/moins, buts d'équipe, les deux marquent, handicap, buteur), cote annoncée (« @1,85 », « à 1,85 »,
     « cote 1,85 », « (1,85) », nombre en fin de ligne). Les rubriques (« _BUTEURS », « LES DEUX ÉQUIPES MARQUENT ») valent
     pour les lignes qui suivent ; les lignes « Combiné @3,00 » ne sont pas des paris en plus.
     Paris foot absents du fichier (il ne garde qu'une partie des marchés) : recalculés par la grille de Poisson du match.
     Verdict : Suivre (cote ≥ cote minimum de l'app), Ne pas suivre (en dessous, ou l'app est contre), Prendre seulement à X
     ou plus (pas de cote), Attendre (buteur avant la compo), Non reconnu. Chaque pari reconnu garde de quoi être réglé
     (settle, ref, ts) : l'onglet Canaux de l'app compare canal et Analyste, résultats à l'appui. */
  const nrm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9.,+\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const STOPW = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'club', 'de', 'la', 'le', 'les', 'real', 'city', 'united', 'sporting', 'athletic', 'stade', 'olympique', 'racing', 'union', 'team', 'basket', 'the', 'ville']);
  const words = s => { const all = nrm(s).split(' ').filter(w => /[a-z]/.test(w) && !STOPW.has(w)); const long = all.filter(w => w.length >= 4); return long.length ? long : all.filter(w => w.length >= 3); };
  const ERRK = { '1x2': 0.05, dc: 0.04, win: 0.05, tot: 0.06, team: 0.07, btts: 0.06, hcp: 0.06, scorer: 0.12, games: 0.07, set1: 0.06 };
  const odx = x => x.toFixed(2).replace('.', ',');
  const wre = w => new RegExp(`\\b${w}\\b`);
  // cote annoncée dans la ligne brute
  function oddOf(line) {
    // 1 à 3 décimales (Pinnacle donne « 1.367 »)
    const m = line.match(/(?:@\s*|c[oô]te\s*:?\s*@?\s*)(\d+(?:[.,]\d{1,3})?)\b/i) ||
      line.match(/(?:\bx\s?|(?:^|\s)[àa]\s+|\()(\d{1,2}[.,]\d{1,3})\b/i) || line.match(/(\d{1,2}[.,]\d{2,3})\s*\)?\s*[^\w\s]*\s*$/u);
    const v = m ? parseFloat(m[1].replace(',', '.')) : null;
    return Number.isFinite(v) && v > 1 ? { v, rest: line.replace(m[0], ' ') } : { v: null, rest: line };
  }
  // noms français ou surnoms des équipes NBA -> noms ESPN (« Philadelphie Sixers » -> Philadelphia 76ers)
  const ALIAS = [[/\bsixers\b/g, '76ers'], [/\bphiladelphie\b/g, 'philadelphia'], [/\bnouvelle orleans\b/g, 'new orleans'], [/\bcavs\b/g, 'cavaliers'],
    [/\bmavs\b/g, 'mavericks'], [/\bwolves\b/g, 'timberwolves'], [/\bblazers\b/g, 'trail blazers'], [/\bdubs\b/g, 'warriors'],
    // noms français des clubs étrangers (le fichier garde les noms officiels)
    [/\bbruges\b/g, 'brugge'], [/\bnaples\b/g, 'napoli'], [/\bbarcelone\b/g, 'barcelona'], [/\bseville\b/g, 'sevilla'], [/\blisbonne\b/g, 'lisbon'],
    [/\bturin\b/g, 'torino'], [/\bcopenhague\b/g, 'copenhagen'], [/\bbale\b/g, 'basel'],
    // notation des paris : « 1/N » = équipe à domicile ou nul, « N/2 » = nul ou équipe à l'extérieur (le « / » est déjà retiré)
    [/(^|\s)1 ?n(?=\s|$)/g, '$1 1x '], [/(^|\s)n ?2(?=\s|$)/g, '$1 x2 ']];
  const alias = t => ALIAS.reduce((s, [re, v]) => s.replace(re, v), t);
  /* Quarts-temps NBA (paris de Dorado en direct) : écart et total d'un quart-temps = un quart de ceux du match attendu,
     écart-type mesuré en NBA ≈ 7 points pour l'écart et ≈ 8,5 pour le total d'un quart-temps. Quart-temps à égalité :
     pari remboursé (règle Pinnacle / Winamax), d'où la chance calculée hors égalité. */
  const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
  function quarterBets(a, base) {
    const e = a && a.sport === 'basket' && a.dossier && a.dossier.exp, m = a && a.match;
    if (!e || !m || m.lg !== 'nba') return [];
    const M = (e.ph - e.pa) / 4, T = (e.ph + e.pa) / 4, SM = 7, ST = 8.5, N = { h: m.h.short, a: m.a.short }, out = [];
    const over = (mean, sd, l) => 1 - Phi((l - mean) / sd), fl = v => String(v).replace('.', ',');
    for (let q = 1; q <= 4; q++) {
      const ph = over(M, SM, 0.5), pa = 1 - over(M, SM, -0.5), tie = 1 - ph - pa;
      out.push({ ...base, label: `${N.h} gagne le ${q === 1 ? '1er' : q + 'e'} quart-temps`, p: ph / (1 - tie), settle: { k: 'qwin', q, who: 'h' }, gen: true },
        { ...base, label: `${N.a} gagne le ${q === 1 ? '1er' : q + 'e'} quart-temps`, p: pa / (1 - tie), settle: { k: 'qwin', q, who: 'a' }, gen: true });
      for (const l of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]) for (const s of [1, -1]) {
        const ph2 = over(M, SM, -s * l); // l'équipe à domicile avec un handicap de s*l
        out.push({ ...base, label: `${N.h} ${s > 0 ? '+' : '-'}${fl(l)} points (${q === 1 ? '1er' : q + 'e'} quart-temps)`, p: ph2, settle: { k: 'qhcp', q, who: 'h', line: s * l }, gen: true },
          { ...base, label: `${N.a} ${s > 0 ? '-' : '+'}${fl(l)} points (${q === 1 ? '1er' : q + 'e'} quart-temps)`, p: 1 - ph2, settle: { k: 'qhcp', q, who: 'a', line: -s * l }, gen: true });
      }
      const c = Math.round(T) + 0.5;
      for (let l = c - 10; l <= c + 10; l++) {
        const po = over(T, ST, l);
        out.push({ ...base, label: `+${fl(l)} points (${q === 1 ? '1er' : q + 'e'} quart-temps)`, p: po, settle: { k: 'qtot', q, side: 'o', line: l }, gen: true },
          { ...base, label: `-${fl(l)} points (${q === 1 ? '1er' : q + 'e'} quart-temps)`, p: 1 - po, settle: { k: 'qtot', q, side: 'u', line: l }, gen: true });
      }
    }
    return out;
  }
  // numéro de quart-temps cité (« 2QT », « Q3 », « 1er quart-temps », « 4th quarter »)
  function quarterOf(t) {
    const m = t.match(/\b([1-4])\s*(?:qt|q|e quart|er quart|eme quart|th quarter|st quarter|nd quarter|rd quarter)\b|\bq\s*([1-4])\b|\b(premier|deuxieme|troisieme|quatrieme|dernier) quart/);
    if (!m) return null;
    return +(m[1] || m[2]) || { premier: 1, deuxieme: 2, troisieme: 3, quatrieme: 4, dernier: 4 }[m[3]];
  }
  // paris foot recalculés depuis les buts attendus du match (même modèle que l'app : Poisson indépendant)
  function poisBets(a, base) {
    if (!a || a.sport !== 'soccer' || !a.lh || !a.la) return [];
    const P = (l, n) => { const o = []; let p = Math.exp(-l); for (let k = 0; k <= n; k++) { o.push(p); p *= l / (k + 1); } return o; };
    const H = P(a.lh, 10), A = P(a.la, 10), m = a.match, N = { h: m.h.short, a: m.a.short };
    const sum = f => { let s = 0; H.forEach((x, i) => A.forEach((y, j) => { if (f(i, j)) s += x * y; })); return s; };
    const mk = (label, p, settle) => ({ ...base, label, p, settle, gen: true });
    const out = [mk('Les deux équipes marquent', sum((i, j) => i > 0 && j > 0), { k: 'btts', sel: true }), mk('Les deux équipes marquent : non', sum((i, j) => !(i > 0 && j > 0)), { k: 'btts', sel: false }),
      mk(`Victoire ${N.h}`, sum((i, j) => i > j), { k: '1x2', sel: '1' }), mk('Match nul', sum((i, j) => i === j), { k: '1x2', sel: 'X' }), mk(`Victoire ${N.a}`, sum((i, j) => i < j), { k: '1x2', sel: '2' }),
      mk(`${N.h} ou nul`, sum((i, j) => i >= j), { k: 'dc', sel: '1X' }), mk(`Nul ou ${N.a}`, sum((i, j) => i <= j), { k: 'dc', sel: 'X2' })];
    for (const l of [0.5, 1.5, 2.5, 3.5, 4.5]) {
      for (const who of ['h', 'a']) for (const line of [l, -l]) {
        out.push(mk(`Handicap ${N[who]} ${line > 0 ? '+' : ''}${line}`, sum((i,j) => (who === 'h' ? i-j : j-i) + line > 0), { k: 'hcp', who, line }));
      }
      const o = sum((i, j) => i + j > l); out.push(mk(`+${String(l).replace('.', ',')} buts`, o, { k: 'tot', side: 'o', line: l }), mk(`-${String(l).replace('.', ',')} buts`, 1 - o, { k: 'tot', side: 'u', line: l }));
      for (const w of ['h', 'a']) { const t = sum((i, j) => (w === 'h' ? i : j) > l); out.push(mk(`${N[w]} +${String(l).replace('.', ',')} buts`, t, { k: 'team', who: w, side: 'o', line: l }), mk(`${N[w]} -${String(l).replace('.', ',')} buts`, 1 - t, { k: 'team', who: w, side: 'u', line: l })); }
    }
    return out;
  }
  /* Mise conseillée par le canal, en unités (1 unité = 1 % de la bankroll) : mise écrite (« 2 % », « mise 3 »,
     « 4/10 »), sinon niveau de confiance (« grosse confiance » 2, « confiance » 1,5, normal 1, « ⚠️ » 0,75,
     « pas une confiance », « risqué », « fun », rubrique grosses cotes 0,5). */
  function miseOf(line, t, risky) {
    // « 2 % », « mise 3 », « Mise : 0.78U » (unités, comme Dorado)
    const pc = line.match(/(\d+(?:[.,]\d+)?)\s*%/) || t.match(/\bmise\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:u\b|unites?\b|\b)/) || t.match(/\b(\d+(?:[.,]\d+)?)\s*u\b/), on10 = t.match(/\b(\d{1,2})\s*\/\s*10\b/);
    if (pc) { const v = parseFloat(pc[1].replace(',', '.')); if (v > 0 && v <= 10) return { mise: v, conf: `mise annoncée ${pc[1]} %` }; }
    if (on10) { const v = +on10[1]; if (v > 0 && v <= 10) return { mise: Math.max(0.5, v / 4), conf: `confiance ${v}/10` }; }
    if (/pas (une |de )?confiance|pas (un |de )?safe|risque|risqu|petite mise|\bfun\b|folie|tentative|a tenter|outsider/.test(t)) return { mise: 0.5, conf: 'faible confiance' };
    // « ça aurait pu être une confiance mais la cote n'est pas assez intéressante » : pas une confiance
    if (/aurait (pu|ete)|aurait pu etre|pas assez|sans confiance/.test(t) && /confiance/.test(t)) return { mise: 1, conf: 'mise normale (confiance écartée par le canal)' };
    if (/grosse confiance|forte confiance|max confiance|confiance max|\bbanco\b|\bsafe\b/.test(t)) return { mise: 2, conf: 'grosse confiance' };
    if (/\bconfiance\b/.test(t)) return { mise: 1.5, conf: 'confiance' };
    if (risky) return { mise: 0.5, conf: 'rubrique grosses cotes' };
    if (/⚠/.test(line)) return { mise: 0.75, conf: 'avec une réserve' };
    return { mise: 1, conf: 'mise normale' };
  }
  // dates écrites dans un message (« 30/11/2026 », « LUN 30NOVEMBRE2026 », « 30 novembre ») -> ['20261130', …] ; l'année du message par défaut
  const MOIS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
  function datesOf(texte, annee) {
    const s = nrm(texte), out = [], P = n => String(n).padStart(2, '0');
    for (const m of String(texte).matchAll(/(?<![\d/])(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4}|\d{2})(?!\d)/g)) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; if (+m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) out.push(y + P(m[2]) + P(m[1])); }
    for (const m of s.matchAll(/(?<!\d)(\d{1,2})\s*(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s*(\d{4})?/g)) if (+m[1] >= 1 && +m[1] <= 31) out.push((m[3] || annee) + P(MOIS[m[2]]) + P(m[1]));
    return out;
  }
  /* d = analyse du jour, texte = message, now = heure du message. Renvoie les lignes de verdict. */
  function lireMessage(d, texte, now) {
    const all = [...(d.top || []), ...(d.others || [])].filter(b => b && b.settle && b.ts > now - 3 * 3600e3);
    const byAi = new Map(); all.forEach(b => { (byAi.get(b.ai) || byAi.set(b.ai, []).get(b.ai)).push(b); });
    const betsOf = i => {
      const own = byAi.get(i) || []; if (!own.length) return own;
      const a = d.analyses[i], base = { ai: i, ref: own[0].ref, ts: own[0].ts, matchName: own[0].matchName, sport: own[0].sport };
      const gen = [...poisBets(a, base), ...quarterBets(a, base)];
      // tennis, basket… : le fichier ne garde parfois qu'un des deux vainqueurs, l'autre s'en déduit
      const m = a.match || {}, nm = m.players ? m.players.map(p => p.name) : [m.h && m.h.short, m.a && m.a.short];
      own.filter(o => o.settle.k === 'win').forEach(o => {
        const other = typeof o.settle.who === 'number' ? 1 - o.settle.who : o.settle.who === 'h' ? 'a' : 'h', k = typeof other === 'number' ? other : other === 'h' ? 0 : 1;
        gen.push({ ...base, label: `Victoire ${nm[k]}${/prolongation/.test(o.label) ? ' (prolongation incluse)' : ''}`, p: 1 - o.p, settle: { k: 'win', who: other }, gen: true });
      });
      return [...own, ...gen.filter(g => !own.some(o => JSON.stringify(o.settle) === JSON.stringify(g.settle)))];
    };
    const names = (d.analyses || []).map((a, i) => {
      const m = (a && a.match) || {};
      const sides = m.players ? m.players.map(p => [p.name]) : [m.h && [m.h.name, m.h.short, m.h.abbr], m.a && [m.a.name, m.a.short, m.a.abbr]];
      // nom complet + nom court + sigle, chacun lu à part : « PSG » (3 lettres) n'est plus écarté à cause de « Paris Saint-Germain »
      return { i, a, sides: sides.map(l => [...new Set((l || []).filter(Boolean).flatMap(x => words(x)))]) };
    }).filter(n => n.a);
    // buteurs connus du jour : nom de famille -> matchs
    const scorers = all.filter(b => b.settle.k === 'scorer').map(b => ({ b, ws: words(b.settle.pn) }));
    const source = String(texte).normalize('NFKC');
    if (/j.ai ceux l[aà] en attente depuis/i.test(source)) return [];
    const active = source.split(/(?:nos\s+)?pronos?\s+abandonn[ée]s/i)[0];
    if (!active.trim()) return [];
    // ticket (capture, rappel) dont TOUTES les dates écrites sont avant le jour du message : match déjà joué, pas un pronostic du jour.
    // (Sinon « CAGLIARI - MILAN AC 30/11/2026 » posté le 1/12 se rattachait à un match d'aujourd'hui.) Messages longs : on ne tranche pas.
    const aujourdhui = new Date(now).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
    const dts = datesOf(active, aujourdhui.slice(0, 4)), nbl = active.split('\n').filter(x => x.trim()).length;
    if (dts.length && dts.every(x => x < aujourdhui) && nbl <= 14 && !/✅|valid[ée]/i.test(active)) {
      const j = [...new Set(dts)].sort().pop(), cote = active.split('\n').map(l => oddOf(l).v).find(Boolean);
      return [{ line: active.split('\n').find(x => /\p{L}{2,}\s+[-–]\s+\p{L}{2,}/u.test(x)) || active.split('\n').find(x => /\p{L}{3}/u.test(x) && !/^\W*(?:pari|lun|mar|mer|jeu|ven|sam|dim)/i.test(x.trim())) || active.slice(0, 80), odd: cote || null, v: 'nr', sourceOnly: true,
        why: `ticket daté du ${j.slice(6)}/${j.slice(4, 6)}/${j.slice(0, 4)} : match déjà joué, pas un pronostic du jour` }];
    }
    const lines = active.replace(/(handicap[^\n]*)\n\s*(\([+-]\d+[.,]\d+\))/gi, '$1 $2')
      .split(/\n+/).map(l => l.trim()).filter(Boolean);
    const legs = [];
    let ctxMatch = null, section = '', risky = false, prevLine = '', cut = 0; // cut = début du bloc de pronos que « Combiné @x » additionne
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (/^\W*(?:notre analyse|confiance|bénéfice potentiel|total de la mise|victoire potentielle)\b/i.test(line)) continue;
      // prix, promos, abonnements (« Formation SHARP : 697 € 487,90 € ») : pas un pari, et « 87,90 » n'est pas une cote
      if (/[€$£]|\beuros?\b|\beur\b|code promo|abonnement/i.test(line)) continue;
      if (/handicap/i.test(line)) line = line.replace(/(\([+-]\d+[.,])S\)/gi, (_, start) => start + '5)');
      // « Joueur décisif » seul sur sa ligne, le nom juste dessous (« Antonio Nusa ») : on les réunit
      if (/^\W*(?:joueur\s+)?(?:d[ée]cisif|buteur)\W*$/i.test(line.trim()) && /^\s*\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){0,2}\s*$/u.test(lines[i+1] || '')) line = `${line.trim()} ${lines[++i].trim()}`;
      const teamTotal = /(?:team|[ée]quipe)\s*([12])\s*[-–•]?\s*total de buts/i.exec(line);
      const ticketTotal = /^total de buts\s*[•:]/i.test(line);
      if ((teamTotal || ticketTotal) && /\s(?:vs?\.?|contre)\s/i.test(lines[i+1] || '')) line += ' · ' + lines[++i];
      if (/handicap/i.test(line) && /^[\p{L} .’'-]{1,60}\s*\([+-]\d+[.,]\d+\)$/u.test(lines[i+1] || '')) line += ' ' + lines[++i];
      // t = ligne sans la cote (sinon « @1,55 » passerait pour une ligne « 1,5 »)
      const { v: odd, rest } = oddOf(line), t = alias(nrm(rest)).replace(/\bnea salamina\b/g, 'nea salamis');
      if (/^(?:combine|combo|aigus|cote)\b/.test(nrm(line)) && odd && !/\bvs\b/.test(t)) {
        // « Combiné @3,55 » = les pronos du bloc multipliés : on le vérifie (1,85 × 1,90 = 3,52) au lieu de le prendre pour un pari inconnu
        const bloc = legs.slice(cut).filter(l => l.odd && l.v !== 'combo'), prod = bloc.reduce((x, l) => x * l.odd, 1);
        const combine = /^(?:combine|combo|aigus)\b/.test(nrm(line));
        if (bloc.length >= (combine ? 2 : 1) && Math.abs(prod / odd - 1) <= 0.08) {
          bloc.forEach(l => { if (l.label) l.combo = { odd, n: bloc.length }; });
          legs.push({ line, odd, v: 'combo', n: bloc.length, prod });
        } else if (!lines.some(l => /(?:total de buts|handicap de buts)/i.test(l) && oddOf(l).v)) {
          legs.push({ line, odd, v:'nr', sourceOnly:true, why: bloc.length >= 2 ? `Combiné annoncé à ${odx(odd)} : ne correspond pas aux ${bloc.length} pronos juste au-dessus (leur produit fait ${odx(prod)})` : 'Cote publiée pour le ticket entier' });
        }
        cut = legs.length;
        continue;
      }
      if (!t) continue;
      if (teamTotal && !/\s(?:vs?\.?|contre)\s/i.test(line)) {
        legs.push({line, odd, v:'nr', sourceOnly:true, why:'Total d’équipe : affiche absente du texte lu'}); ctxMatch=null; continue;
      }
      // rubrique : vaut pour les lignes suivantes (« _COTES DE » = grosses cotes, mise réduite)
      if (!odd && t.length < 60) {
        if (/buteur/.test(t)) { section = 'buteur'; risky = false; ctxMatch = null; cut = legs.length; continue; }
        if (/(deux|2) equipes marquent|btts|ldem/.test(t) && !names.some(n => n.sides.some(ws => ws.some(w => wre(w).test(t))))) { section = 'btts'; risky = false; ctxMatch = null; cut = legs.length; continue; }
        if (/^_|^cotes? de|^nos selections|^tennis|^basket/.test(t)) { section = /tennis|basket/.test(t) ? '' : section; risky = /cotes? de|fun|folie|outsider|risque/.test(t); ctxMatch = null; cut = legs.length; continue; }
      }
      if (!odd && t.length > 140) continue; // longue phrase d'analyse sans cote (« on l'a déjà joué et gagné… ») : un commentaire, pas un prono
      if (/combine|combo/.test(t)) continue; // « Combiné @3,00 » : la cote du combiné, pas un pari de plus
      // ligne de commentaire juste après un prono (« 💡 Pas une confiance… ») : elle règle la mise de ce prono
      const last = legs[legs.length - 1];
      if (!odd && last && last.label && last.conf === 'mise normale' && last.line === prevLine && /confiance|safe|banco|risqu|fun\b|petite mise|\bmise\b/.test(t)) { Object.assign(last, miseOf(line, t, false)); prevLine = line; continue; }
      prevLine = line;
      const tt = section && !/decisif|buteur|marque\b|equipes marquent|btts|ldem|nul|victoire|gagne|plus de|moins de|over|under|handicap|\d[.,]5/.test(t.split(/\s[-–]\s/)[0]) ? `${t} ${section === 'btts' ? 'ldem' : 'buteur'}` : t;
      const ball = /⚽/.test(line), vsLine = /[a-zà-ÿ]\s+(?:vs?|contre)\s+[a-zà-ÿ]/i.test(line);
      // ligne qui n'est QUE « Équipe A - Équipe B » (« CAGLIARI - MILAN AC ») : les deux équipes doivent être celles du match (sinon Milan AC tombait sur Inter Milan - Genoa)
      const dashLine = /^[\p{L}][\p{L}.'’ ]{2,}\s[-–]\s[\p{L}][\p{L}.'’ ]{2,}$/u.test(line.trim());
      // matchs nommés : le plus de noms, puis analysé aujourd'hui, puis le plus proche dans le temps
      const femMsg = /f[ée]min|women|femmes|\(f\)|\bwsl\b|nwsl|lyonnes|\bliga f\b|premiere ligue|a league women/.test(t), fem = n => (n.a && n.a.fem && !femMsg) ? 1 : 0; // à noms égaux, le match masculin d'abord
      let found = names.map(n => {
        const pos = n.sides.map(ws => { let p = -1; ws.forEach(w => { const m = t.match(wre(w)); if (m && (p < 0 || m.index < p)) p = m.index; }); return p; });
        const hit = pos.map(p => p >= 0), nw = n.sides.reduce((c, ws) => c + ws.filter(w => wre(w).test(t)).length, 0);
        const foot = /buteur|marque|decisif/.test(t) && n.a && n.a.match && n.a.match.sp === 'soccer' ? 1 : 0;
        return { ...n, hit, pos, sc: hit.filter(Boolean).length, nw, foot };
      // ⚽ = match de foot ; « A vs B » = les deux équipes doivent être celles du match (Fribourg vs Twente ≠ Fribourg - Zug en hockey)
      }).filter(n => n.sc && !(ball && n.a && n.a.match && n.a.match.sp && n.a.match.sp !== 'soccer') && !((vsLine || dashLine) && n.sc < 2)).sort((x, y) => y.sc - x.sc || (fem(x) - fem(y)) || y.foot - x.foot || y.nw - x.nw || byAi.has(y.i) - byAi.has(x.i) || Math.abs((x.a.match || {}).ts - now) - Math.abs((y.a.match || {}).ts - now));
      // pas d'équipe nommée : un buteur du jour ? (« Schick @1,55 », « Jackson @2,20 (Aston Villa) »)
      let player = null;
      if (!found.length || /buteur|marque|decisif/.test(tt)) {
        // le NOM de famille doit y être (« Luis Suarez » ne tombe plus sur Luis Díaz) ; à égalité, le plus de mots en commun
        const sur = s => s.ws[s.ws.length - 1] || '', hits = s => s.ws.filter(w => wre(w).test(t)).length;
        // sinon (surnom : « Cucho » pour Cucho Hernández) n'importe quel mot du nom de 4 lettres ou plus
        let sc0 = scorers.filter(s => sur(s).length >= 3 && wre(sur(s)).test(t));
        if (!sc0.length) sc0 = scorers.filter(s => s.ws.some(w => w.length >= 4 && wre(w).test(t)));
        const top = Math.max(0, ...sc0.map(hits)), sc = sc0.filter(s => hits(s) === top);
        if (sc.length) { player = sc; if (!found.length) { const ai = new Set(sc.map(s => s.b.ai)); found = names.filter(n => ai.has(n.i)).map(n => ({ ...n, hit: [false, false], pos: [-1, -1], sc: 0 })); } }
      }
      const num = (t.match(/(\d+[.,]5)/) || [])[1]; const L = num ? parseFloat(num.replace(',', '.')) : null;
      if (!found.length && ticketTotal && vsLine) {
        legs.push({line, q: rest, fixtureTotal: true, odd, v: 'nr', why: 'Affiche à rechercher dans les résultats sportifs'});
        ctxMatch = null;
        continue;
      }
      const intent = /\b1x\b|\bx2\b|buteur|marque|score|equipes|btts|ldem|nul|draw|double chance|victoire|gagne|vainqueur|\bwin\b|plus de|moins de|over|under|handicap|decisif|\d[.,]5/.test(tt);
      // commentaire, rappel de résultat ou pub SANS cote : ce n'est pas un pari (« Shelton a gagné en 2 sets, ce qui implique… », « LIEN D'INSCRIPTION »)
      if (/\b(?:1xbet|betwinner|melbet|stake|linebet|1win|sportybet)\b|as giving/.test(t)) continue; // publicités de bookmakers
      if (!odd && (/inscription|bonus|code promo|parrain|rejoin|\blien\b|abonn|notre objectif|play and|gagner du temps|valide|bravo|dommage|felicit|\ba gagne\b|\bont gagne\b|\ba perdu\b|\bperdu\b/.test(t)
        || (t.split(' ').length > 7 && !/^\W*(?:victoire|plus de|moins de|over|under|handicap|nul|double chance|les deux|btts)\b/.test(t)))) { continue; }
      if (found.length && !intent && !odd) { ctxMatch = found[0]; continue; } // ligne-titre : « Bayern - Cologne »
      // sans match nommé ni cote, une ligne n'est un pari que si elle le dit elle-même (pas seulement par sa rubrique)
      if (!found.length && !player && odd && /\bvs?\b|\s[-–]\s\S.*@|\([^)]{3,}\)/.test(line)) { legs.push({ line, q: tt, odd, v: 'nr', why: 'match non analysé par l’app' }); continue; }
      if (found.length) ctxMatch = found[0]; else if (!ctxMatch || !(odd || (intent && tt === t))) {
        if (odd && (intent || /@/.test(line))) legs.push({line, odd, v:'nr', why:'Sélection publiée : match à identifier'});
        continue;
      }
      const tries = found.length ? found.slice(0, 4) : [ctxMatch];
      const over = /(\+\s*\d|plus de|over|\bo\s?\d)/.test(t), under = /(moins de|under|\bu\s?\d|(^|\s)-\s*\d)/.test(t);
      const lab = b => nrm(b.label);
      let b = null, M = tries[0], why = '';
      for (const TM of tries) {
        M = TM;
        if (/(?:decisif|buteur|marque un but)/.test(tt) && M.a.sport !== 'soccer') {
          why = 'Match de football du joueur à identifier';
          continue;
        }
        const mine = betsOf(M.i);
        if (!mine.length) continue;
        const exact = /\bscore\s+exacte?\b/i.test(rest);
        const pair = rest.match(/(?:^|\s)(\d{1,2})\s*[-–:]\s*(\d{1,2})(?=\s|$)/) ||
          ((exact || /(?:^|\s)0\.\d(?=\s|$)/.test(rest)) && rest.match(/(?:^|\s)(\d)\.(\d)(?=\s|$)/));
        if (exact || (pair && M.a.sport === 'soccer' && !/handicap|mi-temps|total|buts? de/i.test(rest))) {
          if (!pair || M.a.sport !== 'soccer' || /mi-temps/i.test(rest)) { why = 'score exact à préciser'; continue; }
          const reverse = M.pos[1] >= 0 && M.pos[0] > M.pos[1];
          const h = +pair[reverse ? 2 : 1], a = +pair[reverse ? 1 : 2];
          const pmf = (lambda, n) => { let p = Math.exp(-lambda); for (let i = 1; i <= n; i++) p *= lambda / i; return p; };
          const p = M.a.lh && M.a.la ? pmf(M.a.lh, h) * pmf(M.a.la, a) : odd && 0.95 / odd;
          if (!p) { why = 'score exact : cote nécessaire'; continue; }
          b = { ...mine[0], label: `Score exact ${h}-${a}`, p, settle: { k: 'cs', h, a }, gen: true };
          break;
        }
        // côté visé : celui nommé, ou le premier nommé quand les deux le sont (« Zverev à 1,47 contre Medvedev »)
        const sideOf = () => {
          const h = M.hit.map((x, k) => x ? k : -1).filter(k => k >= 0); if (h.length !== 2) return h.length === 1 ? h[0] : -1;
          // les deux équipes nommées (« Lille - Bayern : victoire Bayern ») : celle collée au mot du pari, sinon la première nommée
          const kw = t.search(/victoire|gagne|vainqueur|qualifi|ou nul|nul ou|handicap|marque/);
          if (kw >= 0) { const dist = k => Math.min(...sideName(k).flatMap(w => [...t.matchAll(new RegExp(`\\b${w}\\b`, 'g'))].map(m => Math.abs(m.index - kw)))); const d0 = dist(0), d1 = dist(1); if (d0 !== d1) return d0 < d1 ? 0 : 1; }
          return M.pos[0] <= M.pos[1] ? 0 : 1;
        };
        const sideName = k => (M.sides[k] || []);
        let cand = [];
        // buteur nommé sans pari buteur calculé par l'app ce jour-là : réglé comme « décisif » mais sur le seul but
        const butN = !/decisif/.test(tt) && /buteur|marque/.test(tt) && !/equipes marquent/.test(tt) && !mine.some(x => x.settle.k === 'scorer' && words(x.settle.pn).some(w => wre(w).test(t)));
        if (/decisif/.test(tt) || butN) {
          // « joueur décisif » = but OU passe décisive : l'app ne le calcule pas (pas de chance propre), mais elle sait le VÉRIFIER
          // après le match (ESPN : buteur + passeur). La chance affichée est celle que la cote suppose, sans avantage supposé.
          const nm = (line.match(/: ((?:[A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'’.-]*\s+){0,2}[A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'’.-]*)\s+(?:d[ée]cisif|buteur|marque)/i) || []).length ? line.match(/: ((?:[A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'’.-]*\s+){0,2}[A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'’.-]*)\s+(?:d[ée]cisif|buteur|marque)/i)[1] : butN ? null : (line.match(/d[ée]cisif\s*:?\s*(?:de\s+)?((?:[A-ZÀ-Ý][\wÀ-ÿ'’.-]*\s*){1,3})/) || line.match(/((?:[A-ZÀ-Ý][\wÀ-ÿ'’.-]*\s+){0,2}[A-ZÀ-Ý][\wÀ-ÿ'’.-]*)\s+[dD][ÉéEe][cC][iI][sS][iI][fF]/) || [])[1];
          const rawName = nm || (butN && line.match(/^\P{L}*([\p{L}’'.-]+(?:\s+[\p{L}’'.-]+){0,2})\s+(?:buteur\b|@)/iu)?.[1]);
          let pn = rawName && rawName.trim().replace(/\s+\d.*$/, '').replace(/(^|\s)\S/g, c => c.toUpperCase());
          // « Joueur décisif » : « Joueur » n'est pas un nom (ni buteur, passe, etc.) : sans vrai nom, le pari n'est pas reconnu
          if (pn && GENERIC.test(nrm(pn))) pn = '';
          if (!pn) { why = butN ? 'buteur : nom du joueur non trouvé' : 'pari « décisif » : nom du joueur non trouvé'; continue; }
          const own0 = mine[0];
          b = { label: butN ? `${pn} buteur` : `${pn} décisif (but ou passe)`, matchName: own0.matchName, p: odd ? Math.min(0.9, 0.95 / odd) : 0.4, settle: { k: butN ? 'buteurn' : 'decisif', pn }, ref: own0.ref, ts: own0.ts, sport: 'soccer', ai: M.i, gen: true };
          break;
        }
        const qn = quarterOf(t);
        if (qn) { // pari sur un quart-temps (NBA)
          const k = sideOf(), q = mine.filter(x => ['qwin', 'qhcp', 'qtot'].includes(x.settle.k) && x.settle.q === qn);
          if (!q.length) { why = 'quart-temps : calculé seulement pour la NBA'; continue; }
          const sg = (t.match(/([+-])\s*\d+[.,]5/) || [])[1];
          // ligne de 20 points ou plus = total du quart-temps (≈ 55), en dessous = handicap
          if (L != null && L >= 20 && (over || under)) cand = q.filter(x => x.settle.k === 'qtot' && x.settle.line === L && x.settle.side === (over && !under ? 'o' : 'u'));
          else if (L != null && L < 20 && sg && k >= 0) cand = q.filter(x => x.settle.k === 'qhcp' && x.settle.who === (k === 0 ? 'h' : 'a') && x.settle.line === (sg === '-' ? -L : L));
          else if (k >= 0) cand = q.filter(x => x.settle.k === 'qwin' && x.settle.who === (k === 0 ? 'h' : 'a'));
          b = cand[0] || null;
          if (b) break;
          continue;
        }
        if (/(deux|2) equipes marquent|btts|ldem/.test(tt) && L != null && (over || under)) { why = 'pari double (les deux marquent + buts) non calculé par l’app'; continue; }
        if (/buteur|marque|to score|anytime/.test(tt) && !/equipes marquent/.test(tt)) cand = mine.filter(x => x.settle.k === 'scorer' && words(x.settle.pn).some(w => wre(w).test(t)));
        else if (/(deux|2) equipes marquent|btts|ldem|both teams/.test(tt)) cand = mine.filter(x => x.settle.k === 'btts' && x.settle.sel === !/\bnon\b|\bno\b/.test(t));
        else if (/ ou nul|nul ou |double chance|\b1x\b|\bx2\b/.test(t)) {
          // l'équipe est celle écrite JUSTE AVANT « ou nul » (ou juste après « nul ou ») : « Club Bruges ou nul (vs Liverpool) »
          // Les noms peuvent différer (Bruges / Brugge), donc on regarde aussi quel côté n'est PAS collé à l'expression.
          let k = sideOf();
          const iA = t.indexOf(' ou nul'), iB = t.indexOf('nul ou ');
          if (/\b1x\b/.test(t)) k = 0; else if (/\bx2\b/.test(t)) k = 1;
          else if (iA >= 0 || iB >= 0) {
            const near = (iA >= 0 ? t.slice(Math.max(0, iA - 30), iA) : t.slice(iB + 7, iB + 37));
            const hitK = [0, 1].filter(s => sideName(s).some(w => near.includes(w)));
            if (hitK.length === 1) k = hitK[0];
            else if (!hitK.length) { const other = [0, 1].filter(s => sideName(s).some(w => t.includes(w))); if (other.length === 1) k = 1 - other[0]; }
          }
          cand = mine.filter(x => x.settle.k === 'dc' && x.settle.sel !== '12' && (k < 0 || sideName(k).some(w => lab(x).includes(w))));
        } else if (/handicap|hcp/.test(t)) {
          const signed = t.match(/([+-])\s*(\d+[.,]\d+)/), k=sideOf();
          if (signed && k >= 0) cand=mine.filter(x=>x.settle.k==='hcp' && x.settle.who===(k===0?'h':'a') && x.settle.line===Number(signed[1]+signed[2].replace(',','.')));
        } else if (teamTotal) {
          cand=mine.filter(x=>x.settle.k==='team' && x.settle.who===(teamTotal[1]==='1'?'h':'a') && x.settle.line===L && x.settle.side===(under?'u':'o'));
        } else if (L != null && (over || under) && !/handicap|hcp/.test(t)) {
          const k = sideOf(), side = over && !under ? 'o' : 'u', one = M.hit.filter(Boolean).length === 1;
          // une seule équipe nommée (« Pau -2,5 buts ») : d'abord les buts de cette équipe, sinon le total du match
          if (one) cand = mine.filter(x => x.settle.k === 'team' && x.settle.line === L && x.settle.side === side && sideName(k).some(w => lab(x).includes(w)));
          if (!cand.length) cand = mine.filter(x => ['tot', 'games'].includes(x.settle.k) && x.settle.line === L && x.settle.side === side);
          if (!cand.length && k >= 0) cand = mine.filter(x => ['hcp', 'ghcp'].includes(x.settle.k) && Math.abs(x.settle.line) === L && sideName(k).some(w => lab(x).includes(w)));
        } else if (/\bnul\b|\bdraw\b/.test(t) && !/victoire|gagne/.test(t)) cand = mine.filter(x => x.settle.k === '1x2' && x.settle.sel === 'X');
        else if (/points|passes|rebonds|rebounds|assists|\bpra\b|tirs cadres|3 pts|paniers/.test(t)) why = 'pari sur les statistiques d’un joueur : non calculé par l’app';
        else {
          const k = sideOf();
          if (k >= 0) cand = mine.filter(x => ['1x2', 'win'].includes(x.settle.k) && x.settle.sel !== 'X' && sideName(k).some(w => lab(x).includes(w)));
        }
        b = cand.sort((x, y) => y.p - x.p)[0] || null;
        if (b) break;
      }
      const mName = M.a.match && (M.a.match.players ? M.a.match.players.map(p => p.name).join(' - ') : M.a.match.h ? `${M.a.match.h.short} - ${M.a.match.a.short}` : '');
      if (!b && why === 'Match de football du joueur à identifier') { legs.push({ line, odd, v: 'nr', sourceOnly: true, why }); ctxMatch = null; continue; }
      if (!b && !tries.some(TM => byAi.has(TM.i))) { legs.push({ line, q: tt, odd, v: 'nr', match: mName, why: 'match déjà commencé ou non analysé par l’app' }); continue; }
      if (!b) { legs.push({ line, q: tt, odd, v: 'nr', match: mName, why: why || (player ? 'buteur non calculé pour ce match' : 'pari non reconnu ou non calculé') }); continue; }
      // buteurs : chances vérifiées sur 612 paris réels (23/11 : prévu ≈ réel) → petite marge seulement
      const fair = 1 / b.p, mo = fair * (b.settle.k === 'scorer' ? 1.05 : 1 + (ERRK[b.settle.k] || 0.07) * 1.4);
      const leg = { line, label: b.label, match: b.matchName || mName, p: b.p, fair, min: mo, odd, settle: b.settle, ref: b.ref, ts: b.ts, sport: b.sport || M.a.sport, gen: !!b.gen, ai: b.ai, ...miseOf(line, t, risky) };
      if (b.settle.k === 'scorer' && b.ts - now > 90 * 60e3 && !odd) { leg.v = 'attendre'; leg.why = 'attendre la compo officielle'; }
      else if (!odd) { leg.v = 'mini'; leg.why = `seulement à ${odx(mo)} ou plus`; }
      else if (odd >= mo) { leg.v = 'suivre'; leg.edge = (b.p * odd - 1) * 0.6; leg.why = `cote ${odx(odd)} ≥ ${odx(mo)}`; }
      else { leg.v = 'non'; leg.why = b.p * odd - 1 > 0 ? `avantage trop mince : il faudrait ${odx(mo)}` : `l’app ne voit pas de valeur (juste ${odx(fair)})`; }
      legs.push(leg);
    }
    if (!legs.length && /(@|cote|\d[.,]\d{2})/i.test(texte) && !/1xbet|betwinner|melbet|stake|linebet|1win|sportybet|code promo|inscription/i.test(texte)) legs.push({ line: String(texte).split('\n')[0].slice(0, 80), v: 'nr', why: 'match introuvable dans l’analyse du jour' });
    return legs;
  }
  const GENERIC = /^(joueur|player|buteur|decisif|marque|passe|pari|prono|un|une|le|la|les|nouveau|team|equipe|match)$/;
  globalThis.Lecteur = { nrm, words, oddOf, poisBets, lireMessage, miseOf, ERRK, odx };
})();
