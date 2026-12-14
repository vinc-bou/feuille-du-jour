/* Analyse avec la composition officielle (publiée ~1 h avant le match).
   La surveillance (PC ou GitHub) écrit compos.json : joueurs importants absents ou remplaçants, nombre de titulaires changés.
   Ici, l'app refait le calcul de buts du match avec ces informations et met à jour la fiabilité de chaque pari,
   en gardant la valeur de la nuit (b.p0) pour comparer. */
App.compo = (() => {
  const { t } = App;
  const pois = (l, max = 10) => { const out = [Math.exp(-l)]; for (let k = 1; k <= max; k++) out.push(out[k - 1] * l / k); return out; };
  const mat = (lh, la) => { const ph = pois(lh), pa = pois(la); return ph.map(x => pa.map(y => x * y)); };
  const sum = (M, f) => { let s = 0; M.forEach((r, i) => r.forEach((v, j) => { if (f(i, j)) s += v; })); return s; };
  const FH = 0.45; // part des buts en 1re mi-temps (valeur moyenne)
  // Probabilité brute d'un pari à partir des buts attendus (mêmes définitions que js/soccer.js)
  function raw(s, lh, la) {
    const M = mat(lh, la);
    switch (s.k) {
      case '1x2': return sum(M, (i, j) => s.sel === '1' ? i > j : s.sel === '2' ? i < j : i === j);
      case 'dc': return sum(M, (i, j) => s.sel === '1X' ? i >= j : s.sel === 'X2' ? i <= j : i !== j);
      case 'tot': { const o = sum(M, (i, j) => i + j > s.line); return s.side === 'o' ? o : 1 - o; }
      case 'team': { const o = sum(M, (i, j) => (s.who === 'h' ? i : j) > s.line); return s.side === 'o' ? o : 1 - o; }
      case 'btts': { const y = sum(M, (i, j) => i > 0 && j > 0); return s.sel ? y : 1 - y; }
      case 'nil': return sum(M, (i, j) => s.who === 'h' ? i > j && j === 0 : j > i && i === 0);
      case 'hcp': return sum(M, (i, j) => (s.who === 'h' ? i - j : j - i) + s.line > 0);
      case 'cs': return M[s.h] && M[s.h][s.a] || 0;
      case 'ht1x2': return sum(mat(lh * FH, la * FH), (i, j) => s.sel === '1' ? i > j : s.sel === '2' ? i < j : i === j);
      case 'htot': { const f = s.half === 1 ? FH : 1 - FH; const o = sum(mat(lh * f, la * f), (i, j) => i + j > s.line); return s.side === 'o' ? o : 1 - o; }
      case 'bothHalves': { const a = mat(lh * FH, la * FH)[0][0], b = mat(lh * (1 - FH), la * (1 - FH))[0][0]; return (1 - a) * (1 - b); }
      default: return null; // corners, cartons… : la compo ne change rien au calcul
    }
  }
  const pct = x => `${Math.round(x * 100)} %`;
  // Effet de la compo sur les deux équipes : attaque (buts marqués) et défense (buts encaissés)
  function effect(rec, an) {
    const f = { h: { att: 1, def: 1 }, a: { att: 1, def: 1 } }, why = [], perte = { h: 0, a: 0 }, tit = { h: [], a: [] };
    ['h', 'a'].forEach(s => {
      const S = rec.sides && rec.sides[s];
      if (!S) return;
      const out = S.out || [];
      // un buteur absent : sa part des buts disparaît en partie (son remplaçant marque aussi un peu) ; remplaçant : il peut entrer
      // poids : absent 1, remplaçant 0,7 (il peut entrer), incertain 0,4 (actualité lue par l'IA, avant la compo)
      const W = { Absent: 1, 'Remplaçant': 0.7, Incertain: 0.4 };
      const lost = out.reduce((acc, o) => acc + (o.share || 0) * (W[o.st] ?? 0.7), 0);
      perte[s] = lost; // part des buts de l'équipe qui manque (avertissement, pari phare)
      const lab = o => `${o.pn} ${o.st === 'Absent' ? 'absent' : o.st === 'Incertain' ? 'incertain' : 'remplaçant'}${o.raison ? ` (${o.raison})` : ''}`;
      if (lost > 0.005) {
        f[s].att *= 1 - Math.min(0.3, lost * 0.6);
        why.push(`${S.team} : ${out.map(lab).join(', ')} (${pct(lost)} des buts de l’équipe)`);
      } else if (out.length && rec.src === 'actu') why.push(`${S.team} : ${out.map(lab).join(', ')}`);
      // Titulaires habituels absents (poste + part des matchs commencés, effectif ESPN) : gardien et défenseurs
      // affaiblissent la défense, milieux un peu les deux, attaquants l'attaque (si leurs buts ne sont pas déjà comptés).
      // Effets volontairement prudents (estimation, pas encore validée sur des matchs passés).
      let dAtt = 1, dDef = 1;
      const regs = [];
      out.forEach(o => {
        if (!o.pos || !(o.start >= 0.4)) return;
        const w = (W[o.st] ?? 0.7) * o.start;
        if (o.pos === 'G') dDef *= 1 + 0.06 * w;
        else if (o.pos === 'D') dDef *= 1 + 0.035 * w;
        else if (o.pos === 'M') { dAtt *= 1 - 0.015 * w; dDef *= 1 + 0.015 * w; }
        else if (o.pos === 'F' && !(o.share > 0.005)) dAtt *= 1 - 0.025 * w;
        tit[s].push(o.pos);
        regs.push(`${o.pn} (${{ G: 'gardien', D: 'défenseur', M: 'milieu', F: 'attaquant' }[o.pos] || o.pos}, titulaire ${pct(o.start)} des matchs)`);
      });
      if (regs.length) {
        f[s].att *= Math.max(0.85, dAtt); f[s].def *= Math.min(1.15, dDef);
        why.push(`${S.team} : titulaires habituels touchés — ${regs.join(', ')}`);
      }
      const c = S.changes;
      if (c >= 3) {
        f[s].att *= 1 - 0.02 * (c - 2);
        f[s].def *= 1 + 0.015 * (c - 2);
        why.push(rec.src === 'actu' ? `${S.team} : rotation annoncée` : `${S.team} change ${c} titulaires par rapport à son dernier match`);
      } else if (c !== null && c !== undefined && !why.some(w => w.startsWith(S.team))) why.push(`${S.team} : équipe habituelle (${c} changement${c > 1 ? 's' : ''})`);
    });
    (rec.notes || []).forEach(n => why.push(n));
    /* Backtest du 25/11/2026 (174 matchs avec compo relevée avant le coup d'envoi, rejoués et comparés au score réel) : l'effet
       chiffré DÉGRADE les prévisions (log-loss 1N2 0,897 sans effet -> 0,911 avec ; −0,25 but prévu par match de trop).
       Buteurs absents et rotation en cause ; l'effet par poste ne s'appliquait jamais (poste absent des relevés). Les bookmakers
       intègrent déjà ces nouvelles. -> effet sur les probabilités coupé (K = 0), absences toujours affichées. À re-tester avec
       plus de matchs avant de le remettre. */
    // Blessés et suspendus connus avant la compo (js/sources.js) : appliqués à la SEULE part « modèle » du calcul. La part
    // « bookmakers » (70 % quand il y a des cotes) intègre déjà ces nouvelles : les compter deux fois avait dégradé les prévisions.
    const K = rec.src === 'blessures' ? (an && an.pure && an.pure.w != null ? 1 - an.pure.w : 1) : 0;
    ['h', 'a'].forEach(s => { f[s].att = 1 + (f[s].att - 1) * K; f[s].def = 1 + (f[s].def - 1) * K; });
    return { f, why, perte, tit };
  }
  const same = (rec, a) => String(rec.match_id) === String(a.match.id)
    || (rec.match && Math.abs(rec.kickoff * 1000 - a.match.ts) < 3 * 3600000 && a.match.h && String(rec.match || '').split(' - ').every(p => t.norm(`${a.match.h.short} ${a.match.a.short}`).includes(t.norm(p.trim()))));
  // Applique toutes les compos connues à une analyse chargée (r). Toujours recalculé à partir de la valeur de la nuit.
  function apply(r, compos) {
    if (!r || !compos || !compos.length) return [];
    const changed = [];
    const bets = [...new Set([...r.top, ...r.all])];
    r.analyses.filter(a => a.sport === 'soccer' && a.lh && a.la).forEach(a => {
      const rec = compos.find(c => same(c, a));
      if (!rec) return;
      const { f, why, perte, tit } = effect(rec, a);
      const lh2 = a.lh * f.h.att * f.a.def, la2 = a.la * f.a.att * f.h.def;
      a.compo = { at: rec.at * 1000, why, perte, tit, lh: lh2, la: la2, players: rec.players || {}, src: rec.src || 'compo', sources: rec.sources || [], ctx: rec.ctx || null };
      const markets = App.soccer.outcomes(lh2, la2, a.fh || FH);
      const ft = markets['1x2'];
      Object.assign(a, { p1: ft['1'], pX: ft.X, p2: ft['2'] });
      bets.filter(b => b.a === a).forEach(b => {
        if (b.p0 === undefined) b.p0 = b.p;
        let p = b.p0, note = '';
        const s = b.settle || {};
        const joint = markets[s.k]?.[s.sel];
        if (Number.isFinite(joint)) {
          p = joint;
        } else if (s.k === 'scorer') {
          const st = (rec.players || {})[s.pn];
          const side = (a.scorers || []).find(x => x.name === s.pn && x.team === a.match.a.short) ? 'a' : 'h';
          const ratio = side === 'h' ? lh2 / a.lh : la2 / a.la;
          if (st === 'Absent') { p = 0; note = 'Absent : pari en général remboursé'; } else if (st === 'Remplaçant') { p = b.p0 * 0.35; note = 'Remplaçant'; }
          else if (st === 'Incertain') { p = b.p0 * 0.6; note = 'Incertain (actualité)'; } else p = 1 - Math.pow(1 - b.p0, ratio);
          if (st) b.lineup = st;
        } else {
          const r0 = raw(s, a.lh, a.la), r1 = raw(s, lh2, la2);
          if (r0 !== null && r1 !== null) p = b.p0 + (App.m.temper(r1) - App.m.temper(r0));
        }
        if (!Number.isFinite(joint)) p = Math.max(0, Math.min(0.995, p));
        const before = b.p;
        b.p = p;
        if (b.score !== undefined) { if (b.score0 === undefined) b.score0 = b.score; b.score = b.score0 + (p - b.p0); }
        b.adj = { at: rec.at * 1000, p0: b.p0, why, note, src: rec.src || 'compo' };
        if (Math.abs(before - p) > 1e-6) changed.push(b);
      });
    });
    // nouveau classement de la sélection avec les valeurs à jour
    r.top.sort((x, y) => (y.score ?? y.p) - (x.score ?? x.p));
    r.top.forEach((b, i) => { b.rank = i + 1; });
    return changed;
  }
  // équipe sur laquelle mise un pari (null : le pari ne mise pas sur une équipe, ex. total de buts)
  function equipeDu(b) {
    const s = (b && b.settle) || {};
    if (s.k === '1x2' || s.k === 'ht1x2') return s.sel === '1' ? 'h' : s.sel === '2' ? 'a' : null;
    if (s.k === 'dc') return s.sel === '1X' ? 'h' : s.sel === 'X2' ? 'a' : null;
    if (['team', 'hcp', 'nil'].includes(s.k)) return s.side === 'u' && s.k === 'team' ? null : s.who || null;
    return null;
  }
  // part des buts qui manque à l'équipe sur laquelle le pari mise (0 si aucune)
  const perteDu = b => { const w = equipeDu(b), p = b && b.a && b.a.compo && b.a.compo.perte; return w && p ? p[w] || 0 : 0; };
  /* Avertissement sur l'équipe soutenue par un pari : buteurs absents (part des buts), gardien titulaire absent, titulaires
     habituels absents. grave = jamais en pari phare. null : rien à signaler. */
  function alerteDu(b) {
    const w = equipeDu(b), c = b && b.a && b.a.compo; if (!w || !c) return null;
    const p = (c.perte || {})[w] || 0, T = (c.tit || {})[w] || [], g = T.includes('G'), n = T.length, eq = w === 'h' ? b.a.match.h.short : b.a.match.a.short;
    const bits = [];
    if (p >= 0.15) bits.push(`${Math.round(p * 100)} % des buts absents`);
    if (g) bits.push('gardien titulaire absent');
    if (n >= 2) bits.push(`${n} titulaires habituels absents`);
    return bits.length ? { txt: `${eq} : ${bits.join(', ')}`, court: bits[0], grave: p >= 0.3 || g || n >= 3 } : null;
  }
  async function load() {
    const all = {};
    // actualité lue par l'IA (8 h, 16 h) : remplacée par la compo officielle dès qu'elle est connue
    try {
      const res = await fetch('en-ligne/actu.json', { cache: 'no-store' });
      if (res.ok) { const j = await res.json(); (j.rec || []).forEach(c => { all[c.match_id] = c; }); }
    } catch (e) { /* pas d'actualité */ }
    for (const url of ['/api/compos', 'en-ligne/compos.json']) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
          const j = await res.json();
          if (Array.isArray(j)) j.forEach(c => {
            const o = all[c.match_id];
            if (!o || o.src === 'actu' || o.at < c.at) all[c.match_id] = o && o.tv && !c.tv ? { ...c, tv: o.tv } : c; // la chaîne vérifiée par l'IA reste
          });
        }
      } catch (e) { /* source suivante */ }
    }
    // pas encore de compo ni d'actualité pour un match : blessés et suspendus connus (Transfermarkt, Sportsgambler, Premier League)
    const r = App.ui && App.ui.result && App.ui.result();
    if (r && !r.replay && App.sources && App.sources.recBlessures) {
      for (const a of r.analyses.filter(a => a.sport === 'soccer' && a.match && a.match.ts > Date.now() - 2 * 3600e3 && !all[a.match.id])) {
        const rec = await App.sources.recBlessures(a).catch(() => null);
        if (rec) all[a.match.id] = rec;
      }
    }
    return Object.values(all);
  }
  // Condition d'un pari sur le score final (i buts à domicile, j à l'extérieur) ; null si le pari ne dépend pas que du score
  function pred(s) {
    switch (s && s.k) {
      case '1x2': return (i, j) => s.sel === '1' ? i > j : s.sel === '2' ? i < j : i === j;
      case 'dc': return (i, j) => s.sel === '1X' ? i >= j : s.sel === 'X2' ? i <= j : i !== j;
      case 'tot': return (i, j) => (i + j > s.line) === (s.side === 'o');
      case 'team': return (i, j) => ((s.who === 'h' ? i : j) > s.line) === (s.side === 'o');
      case 'btts': return (i, j) => (i > 0 && j > 0) === !!s.sel;
      case 'nil': return (i, j) => s.who === 'h' ? i > j && j === 0 : j > i && i === 0;
      case 'hcp': return (i, j) => (s.who === 'h' ? i - j : j - i) + s.line > 0;
      case 'cs': return (i, j) => i === s.h && j === s.a;
      default: return null;
    }
  }
  /* Deux paris du même match joués ensemble : ils ne sont pas indépendants (ex. « Barça gagne » et « +1,5 buts »).
     On calcule la probabilité qu'ils passent tous les deux avec la grille des scores du match, puis on l'applique
     aux fiabilités de l'app (corrélation). Renvoie null si l'un des paris ne dépend pas que du score. */
  function joint(a, b1, b2) {
    const f1 = pred(b1.settle), f2 = pred(b2.settle);
    if (!f1 || !f2 || !a.lh || !a.la) return null;
    const lh = (a.compo && a.compo.lh) || a.lh, la = (a.compo && a.compo.la) || a.la;
    const M = mat(lh, la);
    const r1 = sum(M, f1), r2 = sum(M, f2), r12 = sum(M, (i, j) => f1(i, j) && f2(i, j));
    if (!(r1 > 0 && r2 > 0)) return null;
    const p = Math.min(b1.p, b2.p, b1.p * b2.p * (r12 / (r1 * r2)));
    return { p, nested: r12 >= 0.985 * Math.min(r1, r2) };
  }
  return { alerteDu, perteDu, apply, load, effect, joint };
})();
