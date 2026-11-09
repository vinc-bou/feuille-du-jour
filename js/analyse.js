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
        return sign === '+' ? `${w} gagne ce pari s'il gagne le match, ou s'il le perd de peu : tant que ${o} ne le devance pas d'au moins ${need} jeux sur l'ensemble du match (par exemple 6-2 6-2 fait 8 jeux d'écart).`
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

  /* ---------- 2 et 3. Tennis ---------- */
  function tennis(b, a) {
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

  /* ---------- 2 et 3. Basket et autres sports collectifs ---------- */
  function basket(b, a) {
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

  /* ---------- 2 et 3. Football ---------- */
  function soccer(b, a) {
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
  function verdict(b, a, o) {
    o = o || {};
    const out = [`Probabilité calculée${o.past ? ' avant le match' : ''} : ${pc(b.p)} (${fois(b.p)}). Cote minimale pour que le pari soit rentable à long terme : ${t.odd(b.p)}.`];
    const w = App.cotes && App.cotes.info ? App.cotes.info(b) : (o.wx ? { odd: o.wx } : null);
    if (w && w.odd) {
      const ev = w.odd * b.p - 1, V = o.past ? ['était', 'dépassait', 'était', 'était', 'ne valait pas'] : ['est', 'dépasse', 'est', 'est', 'ne vaut pas'];
      out.push(`La cote Winamax relevée ${o.past ? 'le matin du match' : 'ce matin'} ${V[0]} de ${t.num(w.odd, 2)} : ${ev >= 0.03 ? `elle ${V[1]} la cote minimale, valeur positive estimée à ${Math.round(ev * 100)} %.` : ev >= -0.01 ? `elle ${V[2]} à peu près au niveau de la cote minimale : pari correct, sans avantage net.` : `elle ${V[3]} en dessous de la cote minimale : à ce prix, le pari ${V[4]} le coup.`}`);
    } else if (!o.past) out.push('Vérifiez la cote sur Winamax au moment de jouer : en dessous de la cote minimale, passez votre tour.');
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
      return `<div class="deep"><div class="shl">Analyse approfondie</div>
        ${sec('Le pari en clair', [plain(b, a)])}
        ${sec('Rapport de force', body.rapport)}
        ${sec('Forme et contexte', body.contexte, 'ul')}
        ${sec(o && o.past ? 'Ce qui pouvait faire perdre ce pari' : 'Ce qui peut faire perdre ce pari', o && o.past ? body.risques.filter(x => !/horaires|compositions avant|avant de jouer/.test(x)) : body.risques, 'ul')}
        ${sec(o && o.past ? 'Bilan' : 'Verdict', verdict(b, a, o))}</div>`;
    } catch (e) { console.warn('Analyse approfondie', e); return ''; }
  }
  return deep;
})();
