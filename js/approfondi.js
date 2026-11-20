/* Analyse approfondie d'un pari (remplace le court « Pourquoi ce pari ») : quatre parties —
   1. le pari en clair  2. le rapport de force  3. forme et contexte  4. ce qui peut faire perdre + verdict.
   Tout est calculé à partir des chiffres de l'analyse (buts attendus, forces, forme, absents, bookmakers…) ;
   rien n'est inventé : quand une donnée manque, la phrase correspondante est simplement omise. */
window.App = window.App || {};

App.deep = (() => {
  const { t } = App;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fr = s => (App.fr ? App.fr.label(s) : s);
  const n1 = v => t.num(v, 1);
  const pc = p => t.pct(p);
  const fois = p => { const x = Math.round(p * 20) / 2; return `${t.num(x, x % 1 ? 1 : 0)} fois sur 10`; };
  const has = (s, w) => w.some(x => s.toLowerCase().includes(x));
  const F = a => a.factors || [];
  const find = (a, re) => { for (const f of F(a)) { const m = f.match(re); if (m) return m; } return null; };
  const sent = arr => arr.filter(Boolean).join(' ');
  const poiss0 = l => 1 - Math.exp(-l); // probabilité de marquer au moins une fois

  const sign0 = b => (/(^|\s)-\d/.test(fr(b.label || '')) ? '-' : '+');

  /* ---------- 1. Le pari en clair ---------- */
  function plain(b, a) {
    const s = b.settle || {}, L = s.line, lab = fr(b.label || '');
    const sign = /(^|\s)-\d/.test(lab) ? '-' : '+';
    const H = a.match && a.match.h ? App.fr.team(a.match.h.short) : '', A = a.match && a.match.a ? App.fr.team(a.match.a.short) : '';
    const P = a.match && a.match.players ? a.match.players.map(p => p.name) : [];
    const who = (w, tennis) => tennis ? P[w] : (w === 'h' || w === 0 ? H : A);
    const opp = (w, tennis) => tennis ? P[1 - w] : (w === 'h' || w === 0 ? A : H);
    const T = n => t.num(n, 1);
    switch (b.sport === 'tennis' ? 't:' + s.k : s.k) {
      case 't:ghcp': { const w = who(s.who, 1), o = opp(s.who, 1), need = Math.floor(L) + 1;
        return sign === '+' ? `Pari gagné si ${w} remporte le match, ou le perd de peu : tant que ${o} ne fait pas au moins ${need} jeux de plus sur l'ensemble du match (par exemple 6-2 6-2 fait 8 jeux d'écart).`
          : `${w} doit gagner le match avec plus de ${T(L)} jeux d'avance au total.`; }
      case 't:games': return `Le pari porte sur le nombre total de jeux du match : il faut ${s.side === 'o' ? 'plus' : 'moins'} de ${T(L)} jeux.`;
      case 't:win': return `${who(s.who, 1)} doit gagner le match.`;
      case 't:set1': return `${who(s.who, 1)} doit gagner le premier set.`;
      case 't:oneSet': return `${who(s.who, 1)} doit gagner au moins un set : il suffit qu'il ne perde pas en deux sets secs.`;
      case 't:straight': return `${who(s.who, 1)} doit gagner le match sans perdre de set.`;
      case 't:nsets': return `Le match doit se jouer en ${s.side === 'u' ? '2 sets (pas de troisième set)' : '3 sets'}.`;
      case 't:setscore': return `Le match doit se terminer sur le score exact de ${s.sel} en sets.`;
      case 'tot': return `Le total ${b.sport === 'soccer' ? 'de buts' : 'de points'} du match doit être ${s.side === 'o' ? 'supérieur' : 'inférieur'} à ${T(L)}.`;
      case 'htot': return `Le nombre de buts de la ${s.half === 1 ? '1re' : '2e'} mi-temps doit être ${s.side === 'o' ? 'supérieur' : 'inférieur'} à ${T(L)}.`;
      case 'h1tot': return `Le total de points de la 1re mi-temps doit être ${s.side === 'o' ? 'supérieur' : 'inférieur'} à ${T(L)}.`;
      case 'team': return `${who(s.who)} doit marquer ${s.side === 'o' ? 'plus' : 'moins'} de ${T(L)} ${b.sport === 'soccer' ? 'buts' : 'points'}.`;
      case 'btts': return s.sel ? 'Les deux équipes doivent marquer au moins une fois.' : 'Au moins une équipe doit rester sans marquer.';
      case 'nil': return `${who(s.who)} doit ne pas encaisser de but.`;
      case 'hcp': return sign === '+' ? `${who(s.who)} peut perdre, mais pas de plus de ${Math.floor(L)} ${b.sport === 'soccer' ? 'but' + (L >= 2 ? 's' : '') : 'points'} d'écart.` : `${who(s.who)} doit gagner avec plus de ${T(L)} d'écart.`;
      case '1x2': return s.sel === 'X' ? 'Le match doit se terminer sur un nul.' : `${s.sel === '1' ? H : A} doit gagner (temps réglementaire).`;
      case 'dc': return `Le pari est gagné si ${s.sel === '12' ? `${H} ou ${A} gagne (le nul perd)` : s.sel === '1X' ? `${H} gagne ou fait match nul` : `${A} gagne ou fait match nul`}.`;
      case 'ht1x2': return `${s.sel === '1' ? H : s.sel === '2' ? A : 'Aucune équipe'} doit mener à la mi-temps.`;
      case 'htft': return `Scénario mi-temps / fin de match : ${fr(b.label)}.`;
      case 'bothHalves': return 'Il faut au moins un but dans chaque mi-temps.';
      case 'scorer': return `${s.pn} doit marquer au moins un but pendant le match (hors tirs au but).`;
      case 'cor': return `Le total de corners doit être ${s.side === 'o' ? 'supérieur' : 'inférieur'} à ${T(L)}.`;
      case 'card': return `Le total de cartons doit être ${s.side === 'o' ? 'supérieur' : 'inférieur'} à ${T(L)}.`;
      case 'cor1x2': return `${s.sel === '1' ? H : A} doit obtenir plus de corners que son adversaire.`;
      case 'win': case 'h1win': return `${who(s.who)} doit ${s.k === 'win' ? 'gagner le match' : 'mener à la mi-temps'}.`;
      default: return `${lab}.`;
    }
  }

  /* ---------- 2 et 3. Tennis, avec le dossier chiffré (forme, surface, ce tournoi, profil de jeux, fatigue, face-à-face) ---------- */
  const COURTS = [
    [/atp finals|nitto|turin|torino/i, { txt: 'en salle, surface dure rapide (Finals de Turin)', short: 'salle', fast: true }],
    [/wta finals|riyadh|riyad/i, { txt: 'en salle, surface dure (Finals WTA)', short: 'salle', fast: true }],
    [/paris|rolex paris|vienna|vienne|basel|bâle|stockholm|metz|moselle|antwerp|anvers|rotterdam|marseille|montpellier|sofia|dallas|belgrade|linz|ostrava|davis cup|billie jean king/i, { txt: 'en salle (pas de vent ni de soleil), surface plutôt rapide', short: 'salle', fast: true }],
    [/madrid|mutua/i, { txt: 'en altitude (environ 650 m) : balle plus vive, service plus efficace que sur terre ordinaire', short: 'altitude', fast: true }],
    [/gstaad/i, { txt: 'en altitude (environ 1 050 m) : balle plus vive', short: 'altitude', fast: true }],
    [/kitzb/i, { txt: 'en altitude (environ 760 m) : balle plus vive', short: 'altitude', fast: true }],
    [/bogot|quito/i, { txt: 'en très haute altitude : balle très vive, échanges courts', short: 'altitude', fast: true }]
  ];
  const courtCond = name => { const r = COURTS.find(([re]) => re.test(name)); return r ? r[1] : null; };
  function tennisDossier(b, a, D) {
    const P = a.match.players.map(p => p.name), s = b.settle || {}, fav = a.fav;
    const rapport = [], appui = [], contexte = [], risques = [];
    const ddt = ts => { const x = new Date(ts); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
    const plr = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
    rapport.push(`${fav.name} favori du calcul : ${pc(fav.pWin)} (${fois(fav.pWin)}), sur ${D.surfName}, en ${a.bestOf} sets gagnants.`);
    const rkTxt = D.p.map((x, i) => x.rank ? `${P[i]} ${x.rank}e` : '').filter(Boolean);
    if (rkTxt.length) rapport.push(`Classement : ${rkTxt.join(', ')}.`);
    D.p.forEach((x, i) => {
      const parts = [];
      if (x.l10.n >= 5) parts.push(`${x.l10.w} victoires sur ses ${x.l10.n} derniers matchs (${x.l10.seq})`);
      if (x.surf.n >= 3) parts.push(`${x.surf.w}-${x.surf.n - x.surf.w} sur ${D.surfName} depuis 12 mois`);
      if (x.here.n) parts.push(`${x.here.w}-${x.here.n - x.here.w} à ${D.tour}${x.here.years > 1 ? ` (sur ${x.here.years} éditions)` : ''}`);
      if (parts.length) rapport.push(`${P[i]} : ${parts.join(' ; ')}.`);
    });
    // profil de jeux sur la surface (sert aux paris jeux / sets)
    D.p.forEach((x, i) => { if (x.surf.n >= 4) contexte.push(`${P[i]} sur ${D.surfName} : ${t.num(x.surf.g, 1)} jeux par match en moyenne, ${x.surf.s3} match${x.surf.s3 > 1 ? 's' : ''} en 3 sets sur ${x.surf.n}, ${plr(x.surf.tb, 'tie-break')} joué${x.surf.tb > 1 ? 's' : ''}${x.surf.str ? `, ${x.surf.str} victoire${x.surf.str > 1 ? 's' : ''} en 2 sets secs` : ''}.`); });
    // fatigue
    D.p.forEach((x, i) => { if (x.sets3d >= 5 || x.m7 >= 4) contexte.push(`${P[i]} : ${plr(x.sets3d, 'set')} joué${x.sets3d > 1 ? 's' : ''} ces 3 derniers jours, ${plr(x.m7, 'match')} en 7 jours.`); });
    const r0 = D.p[0].rest, r1 = D.p[1].rest;
    if (r0 != null && r1 != null && Math.abs(r0 - r1) >= 2) contexte.push(`Repos : ${P[0]} ${t.num(r0, 0)} jours, ${P[1]} ${t.num(r1, 0)} jours depuis leur dernier match.`);
    // face-à-face
    const hh = D.h2h || [];
    if (hh.length) {
      const w0 = hh.filter(x => x.win).length;
      contexte.push(`Face-à-face (${hh.length} derniers) : ${P[0]} ${w0} - ${hh.length - w0} ${P[1]} ; ${hh.slice(0, 3).map(x => `${ddt(x.ts)} ${x.win ? P[0] : P[1]} ${x.sc ? `(${x.sc}${x.surf ? ', ' + x.surf : ''})` : ''}`).join(' ; ')}.`);
    }
    // appuis / risques selon le pari
    const who = s.who === 1 || s.who === 'a' ? 1 : 0, o = 1 - who, me = D.p[who], op = D.p[o];
    if (['win', 'set1', 'straight', 'oneSet', 'ghcp'].includes(s.k)) {
      const wantWin = s.k !== 'oneSet' && !(s.k === 'ghcp' && s.line > 0);
      if (wantWin) {
        if (me.l10.n >= 5 && me.l10.w >= 7) appui.push(`${P[who]} est en forme : ${me.l10.w} victoires sur ses ${me.l10.n} derniers matchs.`);
        if (me.surf.n >= 4 && me.surf.w / me.surf.n >= 0.65) appui.push(`${P[who]} gagne ${Math.round(me.surf.w / me.surf.n * 100)} % de ses matchs sur ${D.surfName} (${me.surf.w}-${me.surf.n - me.surf.w}).`);
        if (op.l10.n >= 5 && op.l10.w <= 4) appui.push(`${P[o]} n’a gagné que ${op.l10.w} de ses ${op.l10.n} derniers matchs.`);
        if (op.l10.n >= 5 && op.l10.w >= 7) risques.push(`${P[o]} est en forme : ${op.l10.w} victoires sur ${op.l10.n}${op.l10.lo.length ? `, battu seulement par ${op.l10.lo.join(', ')}` : ''}.`);
        if (op.surf.n >= 4 && op.surf.w / op.surf.n >= 0.6) risques.push(`${P[o]} est solide sur ${D.surfName} : ${op.surf.w}-${op.surf.n - op.surf.w} depuis 12 mois.`);
        if (s.k === 'straight' && me.surf.n >= 4 && me.surf.s3 >= Math.ceil(me.surf.n / 2)) risques.push(`${P[who]} va souvent en 3 sets sur ${D.surfName} (${me.surf.s3} fois sur ${me.surf.n}).`);
      } else {
        if (me.surf.n >= 4 && me.surf.s3 >= Math.ceil(me.surf.n / 3)) appui.push(`${P[who]} pousse souvent au 3e set sur ${D.surfName} (${me.surf.s3} matchs en 3 sets sur ${me.surf.n}).`);
        if (me.surf.tb >= 3) appui.push(`${P[who]} a joué ${me.surf.tb} tie-breaks sur ${D.surfName} depuis 12 mois : signe d’un service qui tient.`);
        if (op.surf.n >= 4 && op.surf.str >= Math.ceil(op.surf.n / 2)) risques.push(`${P[o]} gagne souvent en 2 sets secs sur ${D.surfName} (${op.surf.str} fois sur ${op.surf.n}).`);
      }
      const hw = hh.filter(x => who === 0 ? x.win : !x.win).length;
      if (hh.length >= 2) (hw >= hh.length / 2 ? appui : risques).push(`Face-à-face : ${P[who]} ${hw} - ${hh.length - hw}${hh[0] ? `, dernier gagné par ${hh[0].win === (who === 0) ? P[who] : P[o]} (${ddt(hh[0].ts)})` : ''}.`);
      if (me.here.n >= 3) (me.here.w / me.here.n >= 0.6 ? appui : risques).push(`${P[who]} à ${D.tour} : ${me.here.w}-${me.here.n - me.here.w}.`);
      if (me.sets3d >= 6 && op.sets3d <= 3) risques.push(`${P[who]} a joué ${me.sets3d} sets ces 3 derniers jours, ${P[o]} seulement ${op.sets3d}.`);
    } else if (s.k === 'games' && s.line != null) {
      const L = s.line, over = s.side === 'o';
      D.p.forEach((x, i) => { if (x.surf.n >= 4) ((over ? x.surf.g > L : x.surf.g < L) ? appui : risques).push(`${P[i]} : ${t.num(x.surf.g, 1)} jeux par match en moyenne sur ${D.surfName} (limite ${n1(L)}).`); });
      const hg = hh.filter(x => x.g).map(x => x.g);
      if (hg.length >= 2) { const k = hg.filter(g => g > L).length; ((over ? k >= hg.length / 2 : k < hg.length / 2) ? appui : risques).push(`Face-à-face : ${k} match${k > 1 ? 's' : ''} sur ${hg.length} au-dessus de ${n1(L)} jeux (${hg.join(', ')}).`); }
      if (!over) risques.push('Règle Winamax : en cas d’abandon, un « moins de » jeux n’est jamais gagné, seulement remboursé.');
    } else if (s.k === 'nsets') {
      const three = s.side === 'o';
      D.p.forEach((x, i) => { if (x.surf.n >= 4) { const r = x.surf.s3 / x.surf.n; ((three ? r >= 0.4 : r < 0.4) ? appui : risques).push(`${P[i]} : ${x.surf.s3} match${x.surf.s3 > 1 ? 's' : ''} en 3 sets sur ${x.surf.n} sur ${D.surfName}.`); } });
    }
    // conditions du court (cerveau É3/É5, YOUENN) : salle, altitude -> service plus dominant, plus de jeux tenus et de tie-breaks
    const cond = courtCond(`${D.tour || ''} ${(a.match && a.match.tour) || ''}`);
    if (cond) {
      contexte.push(`Conditions : ${cond.txt}.`);
      if (cond.fast && s.k === 'games' && s.line != null) (s.side === 'o' ? appui : risques).push(`Conditions rapides (${cond.short}) : le service domine, plus de jeux tenus et de tie-breaks, donc plus de jeux en général.`);
      if (cond.fast && s.k === 'ghcp' && s.line > 0) appui.push(`Conditions rapides (${cond.short}) : les breaks sont rares, un handicap de jeux positif est plus facile à tenir.`);
    }
    return { rapport, appui, contexte, risques };
  }

  function tennis(b, a) {
    if (a.dossier) return tennisDossier(b, a, a.dossier);
    const P = a.match.players.map(p => p.name), fav = a.fav, pw = fav.pWin;
    const other = P[1 - fav.side];
    const force = find(a, /Indice de force sur ([^:]+) : (\d+) contre (\d+)/), rank = find(a, /classement : (\d+) contre (\d+)/);
    const jeux = find(a, /Jeux attendus : ([\d,]+)/), h2h = find(a, /Face-à-face récents : (.+)/);
    const form = P.map(p => { const m = find(a, new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' : (\\d+) victoires? sur ses (\\d+)')); return m ? { n: +m[1], of: +m[2] } : null; });
    const surf = P.map(p => { const m = find(a, new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' sur ([^(]+)\\(12 mois\\) : (\\d+)-(\\d+)')); return m ? { s: m[1].trim(), w: +m[2], l: +m[3] } : null; });
    const rapport = [];
    rapport.push(`${fav.name} est le favori du calcul : ${pc(pw)} de chances de gagner le match${a.surface ? ` sur ${a.surface}` : ''}, soit ${fois(pw)}${fav.isFav ? '' : ' (avantage léger : le match est très ouvert)'}.`);
    if (force) { const d = Math.abs(+force[2] - +force[3]); const lead = +force[2] > +force[3] ? P[0] : P[1];
      rapport.push(`L'indice de force sur ${force[1].trim()} (qui combine classement et résultats récents sur cette surface) donne ${P[0]} ${force[2]} contre ${P[1]} ${force[3]} : ${d < 25 ? 'un écart minime' : d < 80 ? `un avantage net pour ${lead}` : `un net avantage pour ${lead}`} (${d} points).`); }
    if (rank) rapport.push(`Au classement, ${P[0]} est ${rank[1]}e et ${P[1]} ${rank[2]}e.`);
    const contexte = [];
    if (form[0] || form[1]) contexte.push(`Forme récente : ${form.map((f, i) => f ? `${P[i]} ${f.n} victoire${f.n > 1 ? 's' : ''} sur ${f.of}` : '').filter(Boolean).join(', ')}.`);
    if (surf[0] || surf[1]) contexte.push(`Bilan des 12 derniers mois sur cette surface : ${surf.map((f, i) => f ? `${P[i]} ${f.w}-${f.l} (${Math.round(f.w / Math.max(1, f.w + f.l) * 100)} % de victoires)` : '').filter(Boolean).join(' ; ')}.`);
    if (h2h) contexte.push(`Face-à-face récents : ${h2h[1]}.`);
    if (a.bestOf) contexte.push(`Format : match en ${a.bestOf} sets gagnants${a.bestOf === 3 ? ' : un seul set perdu relance totalement le match' : ''}.`);
    const s = b.settle || {};
    if (jeux && ['games', 'ghcp'].includes(s.k)) {
      const T = +jeux[1].replace(',', '.');
      contexte.push(s.k === 'games' ? `Le calcul attend ${jeux[1]} jeux au total pour une limite à ${n1(s.line)} : ${Math.abs(T - s.line) < 1.5 ? 'la marge est étroite, le moindre set serré fait basculer le pari' : `${T < s.line ? 'sous' : 'au-dessus de'} la limite avec ${n1(Math.abs(T - s.line))} jeux de marge`}.`
        : `Le calcul attend ${jeux[1]} jeux au total, un match long et serré garde l'écart de jeux faible, ce qui favorise un handicap en plus (+) et pénalise un handicap en moins (−).`);
    }
    const risques = [];
    if (s.k === 'ghcp') risques.push(sign0(b) === '+' ? `Ce pari est perdu si ${P[1 - s.who]} s'impose nettement, par exemple deux sets à 6-2 6-2 (8 jeux d'écart), ou si le match se termine sur abandon.` : `Ce pari est perdu si ${P[s.who]} gagne de justesse : un match serré, ou un troisième set perdu, suffit.`);
    if (s.k === 'games') risques.push(s.side === 'u' ? 'Deux sets très rapides pour un favori en forme, ou un abandon, peuvent faire perdre ce pari ; deux sets serrés qui vont jusqu\'au jeu décisif font l\'effet inverse.' : 'Une victoire rapide en deux sets de l\'un des joueurs ou un abandon peut faire perdre ce pari.');
    if (['win', 'set1', 'oneSet', 'straight', 'setscore'].includes(s.k)) risques.push('Le tennis reste un sport d\'un jeu décisif : un seul set perdu peut tout changer.');
    risques.push('Les horaires du tennis sont approximatifs : le match suit les précédents sur le court. Surveillez l\'heure réelle avant de jouer.');
    return { rapport, contexte, risques };
  }

  /* ---------- 2 et 3. Basket, avec le dossier chiffré ---------- */
  function basketDossier(b, a, D) {
    const H = App.fr.team(a.match.h.short || a.match.h.name).trim(), A = App.fr.team(a.match.a.short || a.match.a.name).trim(), N = { h: H, a: A };
    const s = b.settle || {}, rapport = [], appui = [], contexte = [], risques = [];
    const ddt = ts => { const x = new Date(ts); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}`; };
    rapport.push(`${App.fr.team(a.fav.name)} favori : ${pc(a.fav.pWin)} (${fois(a.fav.pWin)}) ; score attendu ${H} ${D.exp.ph} - ${D.exp.pa} ${A}.`);
    [['h', true], ['a', false]].forEach(([k, home]) => { const v = D[k].v; if (v) rapport.push(`${home ? 'À domicile' : 'À l’extérieur'}, ${N[k]} : ${v.w} V - ${v.n - v.w} D sur ses ${v.n} derniers matchs (${v.pf} points marqués, ${v.pa} encaissés par match).`); });
    [['h'], ['a']].forEach(([k]) => { const r = D[k].r; if (r) contexte.push(`${N[k]} sur ses ${r.n} derniers matchs : ${r.seq} (${r.pf}-${r.pa} de moyenne).`); });
    ['h', 'a'].forEach(k => { const x = D[k]; if (x.b2b) contexte.push(`${N[k]} a joué hier soir (2 matchs en 2 soirs).`); if (x.out.length) contexte.push(`${N[k]} : absents annoncés ${x.out.join(', ').replace(/\.+$/, '')}.`); });
    if (D.h.rest != null && D.a.rest != null && Math.abs(D.h.rest - D.a.rest) >= 2) contexte.push(`Repos : ${H} ${D.h.rest} jours, ${A} ${D.a.rest} jours.`);
    const hh = D.h2h || [];
    if (hh.length) contexte.push(`Confrontations (${hh.length} dernières) : ${hh.map(x => `${ddt(x.ts)} ${x.same ? `${H} ${x.ph}-${x.pa} ${A}` : `${A} ${x.pa}-${x.ph} ${H}`}`).join(' ; ')}.`);
    const side = ['win', 'hcp', 'team', 'h1win'].includes(s.k) ? (s.who === 'h' || s.who === 0 ? 'h' : 'a') : s.k === '1x2' ? (s.sel === '1' ? 'h' : s.sel === '2' ? 'a' : null) : null;
    if (side && s.k !== 'team') {
      const me = D[side], o = side === 'h' ? 'a' : 'h', op = D[o], home = side === 'h';
      if (me.v && me.v.w / me.v.n >= 0.65) appui.push(`${N[side]} a gagné ${me.v.w} de ses ${me.v.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`);
      if (op.v && op.v.w / op.v.n <= 0.35) appui.push(`${N[o]} n’a gagné que ${op.v.w} de ses ${op.v.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
      if (s.k === 'hcp' && s.line != null && me.v) { const L = s.line, k = me.v.mg.filter(m => m + L > 0).length; ((k >= me.v.n * 0.6) ? appui : risques).push(`${N[side]} ${home ? 'à domicile' : 'à l’extérieur'} : le handicap ${L > 0 ? '+' : ''}${n1(L)} serait passé ${k} fois sur ses ${me.v.n} derniers matchs (écarts ${me.v.mg.map(m => (m > 0 ? '+' : '') + m).join(', ')}).`); }
      if (op.v && op.v.w / op.v.n >= 0.6) risques.push(`${N[o]} gagne ${op.v.w} de ses ${op.v.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
      if (me.b2b && !op.b2b) risques.push(`${N[side]} enchaîne 2 matchs en 2 soirs, pas ${N[o]}.`);
      if (me.out.length >= 2) risques.push(`${N[side]} privé de ${me.out.join(', ')}.`);
      const lw = hh.find(x => side === 'h' ? x.ph < x.pa : x.pa < x.ph);
      if (lw && hh.indexOf(lw) <= 1) risques.push(`${N[o]} a battu ${N[side]} lors de leur dernière confrontation (${ddt(lw.ts)}).`);
    } else if ((s.k === 'tot' || s.k === 'team') && s.line != null) {
      const L = s.line, over = s.side === 'o';
      const oS = side === 'h' ? 'a' : 'h';
      const lists = s.k === 'team' ? [[side, D[side].v && D[side].v.gfl, `${N[side]} a marqué`], [oS, D[oS].v && D[oS].v.gal, `${N[oS]} a encaissé`]] : [['h', D.h.v && D.h.v.tt, `Matchs de ${H} à domicile`], ['a', D.a.v && D.a.v.tt, `Matchs de ${A} à l’extérieur`]];
      lists.forEach(([, l, lab]) => { if (!l || !l.length) return; const k = l.filter(x => x > L).length; ((over ? k >= l.length / 2 : k < l.length / 2) ? appui : risques).push(`${lab} : plus de ${n1(L)} points ${k} fois sur ${l.length} (${l.join(', ')}).`); });
      if (s.k === 'tot' && hh.length >= 2) { const k = hh.filter(x => x.ph + x.pa > L).length; ((over ? k >= hh.length / 2 : k < hh.length / 2) ? appui : risques).push(`Confrontations : total au-dessus de ${n1(L)} ${k} fois sur ${hh.length} (${hh.map(x => x.ph + x.pa).join(', ')}).`); }
    }
    return { rapport, appui, contexte, risques };
  }

  function basket(b, a) {
    if (a.dossier && a.sport === 'basket') return basketDossier(b, a, a.dossier);
    const H = a.match.h ? App.fr.team(a.match.h.short || a.match.h.name) : '', A = a.match.a ? App.fr.team(a.match.a.short || a.match.a.name) : '';
    const fav = a.fav;
    const rapport = [], contexte = [], risques = [];
    rapport.push(`${App.fr.team(fav.name)} est favori : ${pc(fav.pWin)} de chances de gagner${fav.isFav ? '' : ' (avantage léger)'}, soit ${fois(fav.pWin)}.`);
    const sc = find(a, /Score attendu : (\d+) - (\d+) \(écart ([\d,]+), total (\d+)\)/);
    if (sc) rapport.push(`Le calcul attend un score de ${sc[1]} - ${sc[2]} (écart de ${sc[3]} point${+sc[3].replace(',', '.') >= 2 ? 's' : ''}, total ${sc[4]}) : ${+sc[3].replace(',', '.') < 3 ? 'un match très équilibré' : 'un net avantage'}.`);
    F(a).filter(f => has(f, ['absents annoncés', 'victoires de suite', 'défaites de suite', 'derniers matchs', 'joué la veille', 'domicile', 'extérieur', 'repos'])).forEach(f => contexte.push(fr(f) + '.'));
    const s = b.settle || {};
    if (sc && s.k === 'team') { const mine = +(s.who === 'h' ? sc[1] : sc[2]); contexte.push(`Le calcul attend ${mine} points pour ${s.who === 'h' ? H : A} (limite : ${n1(s.line)}) : ${Math.abs(mine - s.line) < 4 ? 'la marge est faible, un bon ou mauvais soir suffit à faire basculer le pari' : mine < s.line ? 'une marge confortable sous la limite' : 'au-dessus de la limite'}.`); }
    else if (sc && ['tot', 'h1tot'].includes(s.k)) contexte.push(`Total attendu ${sc[4]} points pour une limite à ${n1(s.line)}${s.k === 'h1tot' ? ' en 1re mi-temps (environ la moitié du total, soit ' + t.num(+sc[4] / 2, 0) + ')' : ''} : ${Math.abs((s.k === 'h1tot' ? +sc[4] / 2 : +sc[4]) - s.line) < 4 ? 'marge faible, attention' : 'marge confortable'}.`);
    if (a.analysisType === 'marche') {
      rapport.push(`Cette compétition n'a pas d'historique détaillé gratuit : la probabilité vient de la moyenne des bookmakers, marge retirée. L'app ne voit donc pas les blessures ni la forme précise de ${H} et ${A}.`);
      risques.push('Sans données sur les absents, un forfait de dernière minute peut changer le match : réduisez la mise.');
    } else {
      risques.push('Un joueur clé absent ou ménagé annoncé tard (blessure, repos) peut décaler fortement le score : vérifiez les compositions avant le coup d\'envoi.');
      if (F(a).some(f => has(f, ['joué la veille']))) risques.push('Un match la veille pèse sur les jambes : la fin de match est plus incertaine.');
    }
    if (s.k === 'h1tot') risques.push('Une mi-temps est une courte période : un seul bon ou mauvais quart-temps suffit à faire basculer le total.');
    return { rapport, contexte, risques };
  }

  /* ---------- 2 et 3. Football, avec le dossier chiffré (grille PronoVision) ----------
     Règle : aucune phrase sans un chiffre ou un fait de CE match. Pas de fait = pas de phrase. */
  const pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const dd = ts => { const x = new Date(ts); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
  const rk = r => `${r}${r === 1 ? 'er' : 'e'}`;
  // côté du pari : 'h', 'a' ou null (nul, total, les deux marquent…)
  function sideOf(b, a) {
    const s = b.settle || {};
    if (['team', 'nil', 'hcp', 'win', 'h1win'].includes(s.k)) return s.who === 'h' || s.who === 0 ? 'h' : 'a';
    if (s.k === '1x2' || s.k === 'ht1x2') return s.sel === '1' ? 'h' : s.sel === '2' ? 'a' : null;
    if (s.k === 'dc') return s.sel === '1X' ? 'h' : s.sel === 'X2' ? 'a' : null;
    if (s.k === 'scorer' && a.dossier) { for (const k of ['h', 'a']) if ((a.dossier[k].sc || []).some(x => x.pn === s.pn)) return k; }
    return null;
  }
  const venueTxt = (name, home, v) => v ? `${home ? 'À domicile' : 'À l’extérieur'}, ${name} : ${v.w} V, ${v.d} N, ${v.l} D sur ses ${v.n} derniers matchs (${v.gf} buts marqués, ${v.ga} encaissés${v.cs ? `, ${pl(v.cs, 'match')} sans encaisser` : ''}${v.fts ? `, ${v.fts} sans marquer` : ''})` : '';
  function soccerDossier(b, a, D) {
    const H = App.fr.team(a.match.h.short).trim(), A = App.fr.team(a.match.a.short).trim(), N = { h: H, a: A }, s = b.settle || {};
    const rapport = [], appui = [], contexte = [], risques = [];
    const side = sideOf(b, a), opp = side === 'h' ? 'a' : side === 'a' ? 'h' : null;
    if (a.p1 !== undefined) rapport.push(`Chances : ${H} ${pc(a.p1)}, nul ${pc(a.pX)}, ${A} ${pc(a.p2)} ; buts attendus ${n1(a.lh)} - ${n1(a.la)}.`);
    if (a.market) rapport.push(`Les bookmakers : ${H} ${pc(a.market.p1)}, nul ${pc(a.market.pX)}, ${A} ${pc(a.market.p2)}${Math.abs(a.market.p1 - a.p1) > 0.05 ? ' — écart sensible avec le calcul, pris en compte dans le chiffre final' : ' — même lecture que le calcul'}.`);
    const st = k => D[k].st;
    if (st('h') && st('a')) {
      const t1 = (k, x) => `${N[k]} ${rk(x.rank)} (${x.pts} pts en ${x.gp} matchs, ${x.gf} buts marqués, ${x.ga} encaissés${x.rank === 1 && x.down != null ? `, ${pl(x.down, 'point')} d’avance sur le 2e` : x.up === 0 ? `, à égalité de points avec le ${rk(x.rank - 1)}` : x.up != null && x.up <= 3 ? `, à ${pl(x.up, 'point')} du ${rk(x.rank - 1)}` : ''}${x.of - x.rank <= 3 && x.down != null ? (x.down === 0 ? `, à égalité de points avec le ${rk(x.rank + 1)}` : `, ${pl(x.down, 'point')} au-dessus du ${rk(x.rank + 1)}`) : ''})`;
      rapport.push(`Classement : ${t1('h', st('h'))} ; ${t1('a', st('a'))}.`);
    }
    // enjeu calculé : lignes du classement, acquis / impossible, match à six points, rivaux qui jouent le même jour
    const EN = k => D[k] && D[k].en;
    ['h', 'a'].forEach(k => { const e = EN(k); if (!e) return;
      const parts = [...(e.nothing ? ['plus rien à jouer au classement'] : []), ...e.facts, ...e.lines];
      if (parts.length) contexte.push(`Enjeu pour ${N[k]} (${pl(e.R, 'match')} restant${e.R > 1 ? 's' : ''}) : ${parts.join(' ; ')}.`); });
    const e6 = ['h', 'a'].map(EN).find(e => e && e.six);
    if (e6) contexte.push(`Match à six points : les deux équipes se disputent la même place${e6.aller ? ` ; match aller ${e6.aller}, et dans ce championnat une égalité se départage d’abord aux confrontations directes` : e6.tb === 'gd' ? ' ; en cas d’égalité, c’est la différence de buts qui départage' : ''}.`);
    ['h', 'a'].forEach(k => { const e = EN(k); if (e && e.par && e.par.length) contexte.push(`Même journée, rivaux directs de ${N[k]} : ${e.par.join(', ')}.`); });
    if (side && EN(side) && EN(side).nothing) risques.push(`${N[side]} n’a plus rien à jouer au classement : la motivation peut manquer, surtout en fin de match.`);
    // contexte élargi lu par l'IA (actu.py) : nouvel entraîneur, priorité ailleurs, anciens du club, enjeu non calculé, émotion
    const CX = a.compo && a.compo.ctx;
    if (CX) {
      ['h', 'a'].forEach(k => { const c = CX[k]; if (!c) return;
        if (c.coach) contexte.push(`${N[k]} : nouvel entraîneur, ${c.coach.nom}${c.coach.depuis ? ` (depuis le ${c.coach.depuis.split('-').reverse().join('/')})` : ''}${c.coach.matchs != null ? `, ${pl(c.coach.matchs, 'match')} dirigé${c.coach.matchs > 1 ? 's' : ''}` : ''} — l’effet « nouvel entraîneur » rend la forme passée moins parlante.`);
        if (c.prio) (k === side ? risques : contexte).push(`${N[k]} : ${fr(c.prio)}.`);
        if (c.anciens) contexte.push(`Anciens de l’adversaire chez ${N[k]} : ${c.anciens.map(p => p.info ? `${p.nom} (${p.info})` : p.nom).join(', ')}.`);
      });
      if (CX.enjeu && !EN('h') && !EN('a')) contexte.push(`Enjeu (non calculé, d’après l’actualité) : ${fr(CX.enjeu)}.`);
      if (CX.emotion) contexte.push(`Contexte : ${fr(CX.emotion)}.`);
    }
    // météo au coup d'envoi (Open-Meteo, js/meteo.js)
    const W = a.meteo;
    if (W) {
      contexte.push(`Météo à ${W.city} au coup d’envoi : ${W.txt}${W.cold ? ' (grand froid)' : W.hot ? ' (forte chaleur : rythme qui baisse en 2e période)' : ''}.`);
      if (W.rough && ['tot', 'htot', 'h1tot', 'team'].includes(s.k) && s.line != null)
        (s.side === 'o' ? risques : appui).push(`Temps difficile prévu (${W.txt}) : ballon dur à maîtriser, souvent moins d’occasions franches et donc moins de buts.`);
    }
    if (opp && !(side && EN(side) && EN(side).nothing) && EN(opp) && EN(opp).nothing && EN(side) && EN(side).lines.length) appui.push(`${N[opp]} n’a plus rien à jouer, alors que ${N[side]} joue gros (${EN(side).lines[0]}).`);
    const vh = D.h.v, va = D.a.v;
    if (vh) rapport.push(venueTxt(H, true, vh) + '.');
    if (va) rapport.push(venueTxt(A, false, va) + '.');
    // forme toutes compétitions
    const rf = k => D[k].r ? `${N[k]} ${D[k].r.seq} (${D[k].r.gf}-${D[k].r.ga})` : '';
    if (D.h.r || D.a.r) contexte.push(`Forme sur les 6 derniers matchs, toutes compétitions, du plus récent au plus ancien : ${[rf('h'), rf('a')].filter(Boolean).join(' ; ')}.`);
    // confrontations directes
    const hh = D.h2h || [];
    if (hh.length) {
      const wH = hh.filter(x => x.gh > x.ga).length, wA = hh.filter(x => x.ga > x.gh).length, sm = hh.filter(x => x.same);
      const last = hh[0];
      contexte.push(`Confrontations directes (${hh.length} dernières) : ${H} ${wH} V, ${A} ${wA} V, ${hh.length - wH - wA} nul${hh.length - wH - wA > 1 ? 's' : ''} ; dernière le ${dd(last.ts)} : ${last.same ? `${H} ${last.gh}-${last.ga} ${A}` : `${A} ${last.ga}-${last.gh} ${H}`}${sm.length ? ` ; chez ${H} : ${sm.map(x => `${x.gh}-${x.ga}`).join(', ')}` : ''}.`);
      const scT = {}; hh.forEach(x => Object.entries(x.sc).forEach(([p, n]) => { scT[p] = (scT[p] || 0) + n; }));
      const best = Object.entries(scT).sort((x, y) => y[1] - x[1]).filter(x => x[1] >= 2).slice(0, 2);
      if (best.length) contexte.push(`Buteurs de ces confrontations : ${best.map(([p, n]) => `${p} ${pl(n, 'but')}`).join(', ')}.`);
    }
    // repos
    const rh = D.h.rest, ra = D.a.rest;
    if (rh != null && ra != null && (Math.abs(rh - ra) >= 2 || Math.min(rh, ra) <= 3 || Math.max(rh, ra) >= 12))
      contexte.push(`Repos : ${H} ${pl(rh, 'jour')}, ${A} ${pl(ra, 'jour')}${Math.max(rh, ra) >= 12 ? ' (retour de trêve)' : ''}.`);
    // buteurs des équipes
    ['h', 'a'].forEach(k => { const x = (D[k].sc || [])[0]; if (!x || (s.k === 'scorer' && x.pn !== s.pn && side === k)) return;
      contexte.push(`${x.pn} (${N[k]}) : ${pl(x.g, 'but')} cette saison${x.share ? `, ${x.share} % des buts de son équipe` : ''}${x.hot ? `, ${x.hot} sur les 4 derniers matchs` : x.since != null && x.since >= 3 ? `, plus marqué depuis ${x.since} matchs` : ''}${x.pen ? `, ${pl(x.pen, 'penalty')} marqué${x.pen > 1 ? 's' : ''}` : ''}${x.vs ? `, ${pl(x.vs, 'but')} en carrière contre ${N[k === 'h' ? 'a' : 'h']}` : ''}.`); });
    if (a.compo && a.compo.why && a.compo.why.length) a.compo.why.slice(0, 3).forEach(w => contexte.push('Compositions / absents : ' + fr(w) + '.'));
    F(a).filter(f => has(f, ['ancien club', 'derby'])).slice(0, 2).forEach(f => contexte.push(fr(f).replace(/\s+,/g, ',') + '.'));

    /* Ce qui soutient / ce qui contredit, selon le type de pari (chaque phrase = un fait de ce match) */
    const V = k => D[k].v, R = k => D[k].r;
    if (side) {
      const me = side, o = opp, vm = V(me), vo = V(o), rm = R(me), ro = R(o), home = me === 'h';
      const loseOk = s.k === 'dc' || (s.k === 'hcp' && s.line > 0); // pari qui survit à un nul (ou une petite défaite)
      if (s.k === 'scorer') {
        const x = (D[me].sc || []).find(y => y.pn === s.pn);
        if (x) {
          if (x.hot >= 2) appui.push(`${x.pn} a marqué lors de ${x.hot} des 4 derniers matchs de ${N[me]}.`);
          if (x.pen) appui.push(`Il tire les penaltys (${pl(x.pen, 'penalty')} marqué${x.pen > 1 ? 's' : ''} cette saison).`);
          if (x.vs >= 2) appui.push(`${pl(x.vs, 'but')} en carrière contre ${N[o]}.`);
          if (x.share >= 35) appui.push(`Il pèse ${x.share} % des buts de son équipe.`);
          if (x.since != null && x.since >= 3) risques.push(`${x.pn} n'a plus marqué depuis ${x.since} matchs.`);
          if (!x.pen) risques.push(`Il n’a marqué aucun penalty cette saison : pas de but « facile » à attendre.`);
        }
        if (vo && vo.cs >= Math.ceil(vo.n / 3)) risques.push(`${N[o]} n’a pas encaissé de but dans ${vo.cs} de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
      } else if (s.k === 'nil') {
        // l'équipe du pari ne doit pas encaisser
        if (vm && vm.cs >= 3) appui.push(`${N[me]} n'a pas encaissé de but dans ${vm.cs} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`);
        if (vo && vo.fts >= 3) appui.push(`${N[o]} est resté muet dans ${vo.fts} de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
        if (vo && vo.fts === 0) risques.push(`${N[o]} a marqué dans chacun de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
        if (vm && vm.cs <= 1) risques.push(`${N[me]} n’a gardé sa cage inviolée que ${vm.cs} fois sur ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`);
      } else if (s.k === 'team' && s.line != null) {
        // nombre de buts de l'équipe du pari : ses buts marqués à ce terrain, et ce que l'adversaire encaisse au sien
        const L = s.line, over = s.side === 'o', wm = home ? 'à domicile' : 'à l’extérieur', wo = home ? 'à l’extérieur' : 'à domicile';
        if (vm && vm.gfl) { const k2 = vm.gfl.filter(x => x > L).length; ((over ? k2 >= vm.n / 2 : k2 < vm.n / 2) ? appui : risques).push(`${N[me]} a marqué plus de ${n1(L)} buts dans ${k2 < vm.n / 2 ? 'seulement ' : ''}${k2} de ses ${vm.n} derniers matchs ${wm} (${vm.gf} buts en tout, ${n1(vm.gf / vm.n)} par match).`); }
        if (vo && vo.gal) { const k3 = vo.gal.filter(x => x > L).length; ((over ? k3 >= vo.n / 2 : k3 < vo.n / 2) ? appui : risques).push(`${N[o]} a encaissé plus de ${n1(L)} buts dans ${k3 < vo.n / 2 ? 'seulement ' : ''}${k3} de ses ${vo.n} derniers matchs ${wo} (${vo.ga} encaissés, ${vo.cs} sans encaisser).`); }
        if (hh.length >= 3) { const k4 = hh.filter(x => (me === 'h' ? x.gh : x.ga) > L).length; ((over ? k4 >= hh.length / 2 : k4 < hh.length / 2) ? appui : risques).push(`Dans les ${hh.length} dernières confrontations, ${N[me]} a dépassé ${n1(L)} buts ${k4} fois (${hh.map(x => me === 'h' ? x.gh : x.ga).join(', ')} buts).`); }
      } else {
        // résultat / double chance / handicap / vainqueur
        if (vm && vm.w >= Math.ceil(vm.n * 0.6)) appui.push(`${N[me]} a gagné ${vm.w} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`);
        if (vm && loseOk && vm.l <= 1) appui.push(`${N[me]} n'a perdu que ${vm.l} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`);
        if (vo && vo.l >= Math.ceil(vo.n * 0.5)) appui.push(`${N[o]} a perdu ${vo.l} de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
        if (rm && rm.w >= 4) appui.push(`${N[me]} reste sur ${rm.w} victoires en ${rm.n} matchs (${rm.seq}).`);
        if (hh.length >= 3) { const wm = hh.filter(x => me === 'h' ? x.gh > x.ga : x.ga > x.gh).length; if (wm >= Math.ceil(hh.length * 0.6)) appui.push(`${N[me]} a gagné ${wm} des ${hh.length} dernières confrontations.`); }
        if (s.k === 'hcp' && s.line < 0 && vm) { const need = Math.floor(-s.line) + 1; if (vm.w2 >= Math.ceil(vm.n / 2)) appui.push(`${N[me]} a gagné ${vm.w2} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'} par ${need} buts d’écart ou plus.`); else risques.push(`${N[me]} n’a gagné que ${vm.w2} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'} par ${need} buts d’écart ou plus.`); }
        // contre-signaux
        if (vm && vm.l >= 2) risques.push(`${N[me]} a perdu ${vm.l} de ses ${vm.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}${vm.lo.length ? ` (${vm.lo.join(', ')})` : ''}.`);
        if (vo && vo.w + vo.d >= Math.ceil(vo.n * 0.6)) risques.push(`${N[o]} n’a perdu que ${vo.l} de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'}.`);
        if (ro && ro.w >= 4) risques.push(`${N[o]} est en forme : ${ro.w} victoires sur ses ${ro.n} derniers matchs (${ro.seq}).`);
        if (rm && rm.l >= 2 && rm.seq.slice(0, 3).includes('D')) risques.push(`${N[me]} a perdu ${rm.l} de ses ${rm.n} derniers matchs (${rm.seq}).`);
        const lastLoss = hh.find(x => me === 'h' ? x.gh < x.ga : x.ga < x.gh);
        if (lastLoss && hh.indexOf(lastLoss) <= 2) risques.push(`${N[o]} a battu ${N[me]} le ${dd(lastLoss.ts)} (${lastLoss.same ? `${lastLoss.gh}-${lastLoss.ga}` : `${lastLoss.ga}-${lastLoss.gh}`}).`);
        if (s.k === 'hcp' && s.line > 0 && vo) { const k = Math.floor(s.line) + 1; if (vo.w2 >= 2) risques.push(`${N[o]} a gagné ${vo.w2} de ses ${vo.n} derniers matchs ${home ? 'à l’extérieur' : 'à domicile'} par 2 buts d’écart ou plus : ce pari tombe à ${k} buts d’écart.`); }
      }
      const rme = D[me].rest, rop = D[o].rest;
      if (rme != null && rop != null && rme <= 3 && rop >= rme + 2) risques.push(`${N[me]} a moins de repos : ${pl(rme, 'jour')} contre ${rop} pour ${N[o]}.`);
      const top = (D[me].sc || [])[0];
      if (s.k !== 'scorer' && top && top.share >= 40) risques.push(`${N[me]} dépend de ${top.pn} (${top.share} % des buts) : à vérifier dans la composition.`);
    } else if (['tot', 'htot'].includes(s.k) && s.line != null) {
      // total de buts : on compte les matchs au-dessus / au-dessous de la ligne dans les conditions du match
      const L = s.line, k = s.k === 'htot' ? null : L, over = s.side === 'o';
      const cnt = (v) => v ? v.tt.filter(x => x > L).length : null;
      if (k != null) {
        const ch = cnt(vh), ca = cnt(va), hhO = hh.filter(x => x.gh + x.ga > L).length;
        const line = (n, v, name, home) => n == null ? '' : `${name} : ${n} de ses ${v.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'} avec plus de ${n1(L)} buts`;
        const facts = [line(ch, vh, H, true), line(ca, va, A, false)].filter(Boolean);
        const nTot = (vh ? vh.n : 0) + (va ? va.n : 0), share = nTot ? ((ch || 0) + (ca || 0)) / nTot : 0.5;
        if (facts.length) ((over ? share >= 0.5 : share < 0.5) ? appui : risques).push(facts.join(' ; ') + '.');
        if (hh.length >= 3) (over === (hhO >= hh.length / 2) ? appui : risques).push(`${hhO} des ${hh.length} dernières confrontations ${hhO > 1 ? 'ont' : 'a'} dépassé ${n1(L)} buts (${hh.map(x => `${x.gh}-${x.ga}`).join(', ')}).`);
      }
      if (over) { [['h', vh, true], ['a', va, false]].forEach(([kk, v, home]) => { if (v && v.fts >= 3) risques.push(`${N[kk]} est resté muet dans ${v.fts} de ses ${v.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`); }); }
      else { [['h', vh, true], ['a', va, false]].forEach(([kk, v, home]) => { if (v && v.fts === 0 && v.n >= 5) risques.push(`${N[kk]} a marqué dans chacun de ses ${v.n} derniers matchs ${home ? 'à domicile' : 'à l’extérieur'}.`); }); }
    } else if (s.k === 'btts') {
      const yes = !!s.sel;
      [['h', vh, true], ['a', va, false]].forEach(([kk, v, home]) => {
        if (!v) return;
        const where = home ? 'à domicile' : 'à l’extérieur';
        if (yes) { if (v.btts >= Math.ceil(v.n * 0.6)) appui.push(`Les deux équipes ont marqué dans ${v.btts} des ${v.n} derniers matchs de ${N[kk]} ${where}.`); if (v.fts >= 2) risques.push(`${N[kk]} est resté muet dans ${v.fts} de ses ${v.n} derniers matchs ${where}.`); if (v.cs >= 3) risques.push(`${N[kk]} n’a pas encaissé dans ${v.cs} de ses ${v.n} derniers matchs ${where}.`); }
        else { if (v.cs + v.fts >= Math.ceil(v.n * 0.5)) appui.push(`${N[kk]} ${where} : ${v.cs} matchs sans encaisser et ${v.fts} sans marquer sur ${v.n}.`); if (v.btts >= Math.ceil(v.n * 0.6)) risques.push(`Les deux équipes ont marqué dans ${v.btts} des ${v.n} derniers matchs de ${N[kk]} ${where}.`); }
      });
      if (hh.length >= 3) { const bt = hh.filter(x => x.gh > 0 && x.ga > 0).length; (yes === (bt >= hh.length / 2) ? appui : risques).push(`Les deux équipes ont marqué dans ${bt} des ${hh.length} dernières confrontations.`); }
    }
    if ((b.notes || []).includes('Match piège')) risques.push('Match signalé « piège » : sur les saisons passées, ce type de favori a perdu plus souvent que son classement ne l’indique.');
    return { rapport, appui, contexte, risques };
  }

  function soccer(b, a) {
    if (a.dossier && a.analysisType !== 'marche') return soccerDossier(b, a, a.dossier);
    const H = App.fr.team(a.match.h.short), A = App.fr.team(a.match.a.short);
    const rapport = [], contexte = [], risques = [], s = b.settle || {};
    if (a.p1 !== undefined) rapport.push(`Chances de victoire : ${H} ${pc(a.p1)}, nul ${pc(a.pX)}, ${A} ${pc(a.p2)}.`);
    if (a.lh !== undefined) rapport.push(`Le calcul attend ${n1(a.lh)} but${a.lh >= 2 ? 's' : ''} pour ${H} et ${n1(a.la)} pour ${A} (${n1(a.lh + a.la)} au total) : ${poiss0(a.lh) >= 0.8 ? H + ' marque presque à coup sûr' : H + ' marque dans ' + pc(poiss0(a.lh)) + ' des cas'}, ${A} dans ${pc(poiss0(a.la))}.`);
    if (a.analysisType === 'marche') {
      rapport.push(`Ce championnat n'a pas d'historique détaillé gratuit : l'analyse repose sur la moyenne des bookmakers (marge retirée), avec Pinnacle comme référence quand elle est disponible. L'app ne voit ni la forme détaillée, ni les absents.`);
      risques.push('Sans absents ni compositions connus, un changement de dernière minute n\'est pas pris en compte : mise réduite conseillée.');
    } else {
      if (a.market) rapport.push(`Les bookmakers voient le match ainsi : ${H} ${pc(a.market.p1)}, nul ${pc(a.market.pX)}, ${A} ${pc(a.market.p2)}. ${Math.abs(a.market.p1 - a.p1) > 0.05 ? 'Leur avis diffère sensiblement du calcul : il est pris en compte dans le chiffre final.' : 'Il rejoint le calcul de l\'app, ce qui renforce la confiance.'}`);
      const sh = a.standings && a.standings.h, sa = a.standings && a.standings.a;
      if (sh && sa) contexte.push(`Au classement : ${H} ${sh.rank}e, ${A} ${sa.rank}e.`);
      if (a.forms && (a.forms.h || a.forms.a)) { const f = x => x ? x.slice(0, 6).map(y => y.r).join('') : ''; contexte.push(`Forme récente (du plus récent au plus ancien) : ${H} ${f(a.forms.h)}, ${A} ${f(a.forms.a)}.`); }
      F(a).filter(f => has(f, ['à domicile', 'à l’extérieur', "à l'extérieur", 'style', 'possession', 'reprend', 'trêve', 'derby', 'série', 'fatigue', 'maintien', 'enjeu', 'corners attendus', 'arbitre', 'absents'])).slice(0, 6).forEach(f => contexte.push(fr(f) + '.'));
      if (a.compo && a.compo.why && a.compo.why.length) a.compo.why.slice(0, 3).forEach(w => contexte.push('Compositions / absents : ' + fr(w) + '.'));
      if (a.scorers && a.scorers.length && s.k === 'scorer') { const sc = a.scorers.find(x => x.name === s.pn); if (sc) contexte.push(`${sc.name} : ${sc.g} but${sc.g > 1 ? 's' : ''} cette saison${sc.share ? `, ${Math.round(sc.share * 100)} % des buts de son équipe` : ''}.`); }
    }
    if (a.lh !== undefined) {
      if (s.k === 'btts') risques.push(`${poiss0(a.lh) < poiss0(a.la) ? H : A} est l'équipe qui marque le moins facilement : si elle reste muette, ce pari est perdu.`);
      if (s.k === 'tot' || s.k === 'htot') risques.push(s.side === 'u' ? 'Un but très tôt, ou un penalty, ouvre le match et menace tous les paris « moins de buts ».' : 'Un début de match fermé, un score vite acquis ou un bloc défensif font échouer les paris « plus de buts ».');
      if (['1x2', 'dc'].includes(s.k)) risques.push('Un résultat de football se joue sur un seul but : une expulsion, un penalty ou une erreur isolée suffisent à renverser un favori.');
    }
    if ((b.notes || []).includes('Match piège')) risques.push('Ce match est signalé « piège » : le favori y est plus fragile que son classement ne l\'indique.');
    return { rapport, contexte, risques };
  }

  /* ---------- 4. Verdict ---------- */
  function verdict(b, a, o, body) {
    o = o || {};
    const out = [`Probabilité calculée${o.past ? ' avant le match' : ''} : ${pc(b.p)} (${fois(b.p)}).`];
    // prix : cerveau É6 (cote minimum avec marge d'erreur, avantage corrigé × 0,6)
    const v = App.valeur ? (o.past ? App.valeur.evaluate(b, b.ts - 6 * 3600000, { odd: o.wx || null }) : App.valeur.evaluate(b)) : null;
    const mini = v ? v.minOdd : 1 / b.p;
    if (v && v.odd && v.status !== 'absent') {
      const was = o.past ? 'était' : 'est';
      out.push(`Cote Winamax ${o.past ? 'relevée le matin du match' : 'relevée ce matin'} : ${t.num(v.odd, 2)}${v.status === 'estime' ? ' (estimée)' : ''}, pour une cote minimum de ${t.num(mini, 2)} : ${v.value ? `elle ${was} au-dessus, avantage réel estimé à +${t.num(v.edge * 100, 1)} %.` : `elle ${was} en dessous : à ce prix, le pari ne ${o.past ? 'valait' : 'vaut'} pas le coup.`}`);
    } else if (v && v.status === 'absent') out.push('Ce pari n’est pas proposé par Winamax sur ce match.');
    else if (!o.past) out.push(`Pas de cote Winamax relevée : à jouer seulement à ${t.num(mini, 2)} ou plus.`);
    // niveau du cerveau (É7) et mise conseillée (É8)
    if (v && v.value && App.valeur.niveau) {
      const nv = App.valeur.niveau(b, v);
      if (nv) out.push(`Niveau : ${nv.lv} (${nv.signals} signaux pour, ${nv.risques} contre)${nv.stake ? ` — mise conseillée ${t.num(nv.stake * 100, 1)} % de la bankroll${b.sport === 'tennis' && App.valeur.tennisTier(b) < 1 ? ', réduite car petit tournoi' : ''}` : ''}.`);
    }
    // niveau, façon PronoVision : « ça aurait pu être une Confiance, mais… »
    if (body) {
      const nA = body.appui.length, nR = body.risques.length;
      if (nA >= 3 && !nR && (!v || !v.odd || v.value)) out.push(`Tous les voyants sont au vert : ${nA} chiffres de ce match vont dans le sens du pari, aucun contre.`);
      else if (nA >= 3 && nR) out.push(`Ça aurait pu être une Confiance, mais ${body.risques[0].charAt(0).toLowerCase() + body.risques[0].slice(1)}`);
      else if (nA <= 1 && nR >= 2) out.push(`Peu d’appuis (${nA}) et ${nR} signaux contraires : pari fragile, à jouer petit ou à laisser passer.`);
    }
    const c = b.conf;
    out.push(c >= 0.8 ? (o.past ? 'Données abondantes sur ce match : la confiance était haute.' : 'Données abondantes sur ce match : la confiance est haute.') : c >= 0.6 ? 'Données correctes mais incomplètes : confiance moyenne.' : 'Peu de données exploitables : confiance faible, à jouer petit ou à éviter.');
    if (o.result) out.push({ won: 'Résultat : pari gagné.', lost: 'Résultat : pari perdu — ' + (b.p >= 0.7 ? 'un cas sur ' + Math.round(1 / (1 - b.p)) + ' environ, cela arrive même aux paris les plus sûrs.' : 'cela fait partie des cas prévus par la probabilité.'), void: 'Résultat : pari annulé (remboursé).' }[o.result] || '');
    return out;
  }

  const sec = (title, arr, cls) => arr && arr.length ? `<h4>${title}</h4>${arr.length > 2 || cls === 'ul' ? `<ul>${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : arr.map(x => `<p>${esc(x)}</p>`).join('')}` : '';

  function deep(b, o) {
    const a = b && b.a;
    if (!a) return '';
    try {
      const body = a.sport === 'soccer' ? soccer(b, a) : a.sport === 'tennis' ? tennis(b, a) : basket(b, a);
      const dossier = !!body.appui; // analyse construite sur le dossier chiffré du match
      let risques = o && o.past ? body.risques.filter(x => !/horaires|compositions avant|avant de jouer/.test(x)) : body.risques;
      if (dossier && !risques.length) risques = [a.sport === 'tennis' ? 'Dans les chiffres de ce match (forme, surface, ce tournoi, face-à-face, fatigue), aucun signal ne va contre ce pari. Reste l’imprévu : blessure, abandon.'
        : a.sport === 'basket' ? 'Dans les chiffres de ce match (terrain, forme, repos, confrontations, absents), aucun signal ne va contre ce pari. Reste l’imprévu : un absent de dernière minute.'
        : 'Dans les chiffres de ce match (terrain, forme, confrontations, repos, buteurs), aucun signal ne va contre ce pari. Reste l’imprévu : composition, expulsion.'];
      return `<div class="deep"><div class="shl">Analyse approfondie</div>
        ${sec('Le pari en clair', [plain(b, a)])}
        ${sec('Rapport de force', body.rapport, dossier ? 'ul' : '')}
        ${dossier ? sec('Ce qui soutient ce pari', body.appui.length ? body.appui : ['Aucun chiffre de ce match ne soutient nettement ce pari : il repose surtout sur le calcul global.'], 'ul') : ''}
        ${sec('Forme et contexte', body.contexte, 'ul')}
        ${sec(o && o.past ? 'Ce qui pouvait faire perdre ce pari' : 'Ce qui peut faire perdre ce pari', risques, 'ul')}
        ${sec(o && o.past ? 'Bilan' : 'Verdict', verdict(b, a, o, dossier ? body : null))}</div>`;
    } catch (e) { console.warn('Analyse approfondie', e); return ''; }
  }
  // faits du match pour le cerveau (É7 : appuis et contre-signaux comptés pour fixer le niveau)
  deep.facts = b => {
    const a = b && b.a;
    if (!a || !a.dossier) return null;
    try { const body = a.sport === 'soccer' ? soccer(b, a) : a.sport === 'tennis' ? tennis(b, a) : basket(b, a); return body.appui ? { appui: body.appui, risques: body.risques } : null; }
    catch (e) { return null; }
  };
  return deep;
})();
