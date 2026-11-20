/* Marchés construits (cerveau É5, phase 3) — foot.
   1. MyMatch / combinés même match : probabilité exacte sur la grille des scores (les jambes sont liées), affichée en
      « Prends ce MyMatch seulement s'il est à X ou plus sur Winamax » (X = cote minimum É6, marge d'erreur × 1,5 car le
      modèle porte sur plusieurs issues à la fois). Winamax ne publie pas ces cotes gratuitement : l'utilisateur compare.
   2. Garantie « 2 buts d'écart » (offre Winamax sur certains matchs, case à cocher) : le pari victoire est payé si
      l'équipe mène de 2 buts à un moment, même si elle ne gagne pas. Calcul minute par minute (buts au rythme du match,
      part de 1re mi-temps du championnat).
   3. Fenêtres de temps : but avant la 30e, en 1re mi-temps, dans le dernier quart d'heure.
   4. Paliers d'une même idée : base (double chance), cœur (victoire), extension (par 2 buts, victoire + buts). */
(function () {
  const pct = p => Math.round(p * 100) + ' %';
  const od = x => x.toFixed(2).replace('.', ',');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const T = p => App.m && App.m.temper ? App.m.temper(p) : p;
  const sum = (M, f) => { let s = 0; for (let i = 0; i < M.length; i++) for (let j = 0; j < M[i].length; j++) if (f(i, j)) s += M[i][j]; return s; };
  const rates = a => ({ lh: (a.compo && a.compo.lh) || a.lh, la: (a.compo && a.compo.la) || a.la, fh: a.fh || 0.45 });

  // Minute par minute : probabilité de mener de 2 buts à un moment, et de gagner à la fin, pour l'équipe « who »
  function timeline(a, who) {
    const { lh, la, fh } = rates(a);
    const me = who === 'h' ? lh : la, op = who === 'h' ? la : lh;
    const O = 12, W = 25;
    let p = new Array(W).fill(0); p[O] = 1;
    let reached = 0, g30 = 0, gFirst = 0, noLate = 0;
    let none = 1; // aucun but encore
    for (let t = 0; t < 90; t++) {
      const sh = t < 45 ? fh / 45 : (1 - fh) / 45, qm = me * sh, qo = op * sh, q0 = Math.max(0, 1 - qm - qo);
      const n = new Array(W).fill(0);
      for (let d = 1; d < W - 1; d++) {
        const v = p[d]; if (!v) continue;
        n[d] += v * q0; n[d - 1] += v * qo;
        if (d + 1 - O >= 2) reached += v * qm; else n[d + 1] += v * qm;
      }
      p = n;
      none *= Math.exp(-(me + op) * sh);
      if (t === 29) g30 = 1 - none;
      if (t === 44) gFirst = 1 - none;
    }
    // dernier quart d'heure : buts de la 76e à la 90e
    const lateRate = (me + op) * (1 - fh) / 45 * 15; noLate = Math.exp(-lateRate);
    let winNot = 0; for (let d = O + 1; d < W; d++) winNot += p[d];
    return { reached, pG: reached + winNot, g30, gFirst, gLate: 1 - noLate };
  }

  // Marge d'erreur d'un marché construit : celle d'É6, × 1,5 (plusieurs issues modélisées ensemble)
  function minOdd(a, p, ref) {
    let m = 0.06, rel = 60;
    try { const r = App.valeur.reliability({ a, ref, ts: a.match.ts, conf: a.conf, sport: 'soccer' }); rel = r.r; } catch (e) { /* fiabilité par défaut */ }
    m = 0.06 * (1 + (100 - rel) / 100) * 1.5;
    return { fair: 1 / p, min: (1 / p) * (1 + m), rel };
  }

  // pari déjà calculé par l'app (pour reprendre sa cote Winamax)
  const sameS = (s, t) => s && t && s.k === t.k && s.sel === t.sel && s.who === t.who && s.line === t.line && s.side === t.side;
  const findBet = (pool, a, st) => (pool || []).find(b => b.a === a && sameS(b.settle, st));
  const wxOf = b => { try { const v = b && App.valeur.evaluate(b); return v && v.odd ? v : null; } catch (e) { return null; } };

  function build(a, pool) {
    if (!a || a.sport !== 'soccer' || !a.lh || !a.la || !App.soccer.scoreMatrix) return null;
    const { lh, la } = rates(a);
    const M = App.soccer.scoreMatrix(lh, la);
    const H = App.fr.team(a.match.h.short).trim(), A = App.fr.team(a.match.a.short).trim(), N = { h: H, a: A };
    const ref = pool && (pool.find(b => b.a === a) || {}).ref;
    const R = { h: (i, j) => i > j, a: (i, j) => j > i, x: (i, j) => i === j };
    const DC = { h: (i, j) => i >= j, a: (i, j) => j >= i };
    // 1. MyMatch : résultat + buts, résultat + les deux marquent, double chance + buts
    const mm = [];
    const push = (label, f, legs) => { const p = T(sum(M, f)); if (p >= 0.12 && p <= 0.88) mm.push({ label, p, legs, ...minOdd(a, p, ref) }); };
    ['h', 'a'].forEach(k => {
      [1.5, 2.5].forEach(l => push(`${N[k]} gagne et plus de ${String(l).replace('.', ',')} buts`, (i, j) => R[k](i, j) && i + j > l, 2));
      push(`${N[k]} gagne et moins de 3,5 buts`, (i, j) => R[k](i, j) && i + j < 3.5, 2);
      push(`${N[k]} gagne et les deux équipes marquent`, (i, j) => R[k](i, j) && i > 0 && j > 0, 2);
      push(`${N[k]} ou nul et moins de 3,5 buts`, (i, j) => DC[k](i, j) && i + j < 3.5, 2);
      push(`${N[k]} ou nul et les deux équipes marquent`, (i, j) => DC[k](i, j) && i > 0 && j > 0, 2);
      push(`${N[k]} gagne, plus de 1,5 buts et ${N[k === 'h' ? 'a' : 'h']} ne marque pas`, (i, j) => R[k](i, j) && i + j > 1.5 && (k === 'h' ? j : i) === 0, 3);
    });
    push('Match nul et moins de 2,5 buts', (i, j) => i === j && i + j < 2.5, 2);
    push('Les deux marquent et plus de 2,5 buts', (i, j) => i > 0 && j > 0 && i + j > 2.5, 2);
    mm.sort((x, y) => y.p - x.p);
    // 2. Garantie 2 buts d'écart
    const g = { h: timeline(a, 'h'), a: timeline(a, 'a') };
    const gar = ['h', 'a'].map(k => {
      const st = { k: '1x2', sel: k === 'h' ? '1' : '2' }, b = findBet(pool, a, st), v = wxOf(b);
      const p = T(g[k].pG), mo = minOdd(a, p, ref);
      return { k, name: N[k], pWin: b ? b.p : T(sum(M, R[k])), p, lead: g[k].reached, ...mo, odd: v ? v.odd : null, value: v ? p * v.odd - 1 : null };
    });
    // 3. Fenêtres de temps
    const t0 = g.h;
    const win = [
      { label: 'Un but avant la 30e minute', p: T(t0.g30) },
      { label: 'Un but en 1re mi-temps', p: T(t0.gFirst) },
      { label: 'Un but dans le dernier quart d’heure (76e-90e)', p: T(t0.gLate) }
    ].map(x => ({ ...x, ...minOdd(a, x.p, ref) }));
    // 4. Paliers de l'idée « le favori »
    const F = a.p1 >= a.p2 ? 'h' : 'a', O = F === 'h' ? 'a' : 'h';
    const steps = [
      { lvl: 'Base', label: `${N[F]} ou nul`, st: { k: 'dc', sel: F === 'h' ? '1X' : 'X2' }, f: DC[F] },
      { lvl: 'Cœur', label: `${N[F]} gagne`, st: { k: '1x2', sel: F === 'h' ? '1' : '2' }, f: R[F] },
      { lvl: 'Extension', label: `${N[F]} gagne par 2 buts ou plus`, st: { k: 'hcp', who: F, line: -1.5 }, f: (i, j) => (F === 'h' ? i - j : j - i) >= 2 },
      { lvl: 'Extension', label: `${N[F]} gagne et plus de 2,5 buts`, st: null, f: (i, j) => R[F](i, j) && i + j > 2.5 }
    ].map(s => { const b = s.st && findBet(pool, a, s.st), v = wxOf(b), p = b ? b.p : T(sum(M, s.f));
      const mo = minOdd(a, p, ref); if (v && v.minOdd) mo.min = v.minOdd; // pari simple déjà évalué : sa propre cote minimum (É6)
      return { ...s, p, ...mo, odd: v ? v.odd : null, value: v ? !!v.value : null }; });
    return { a, N, mm: mm.slice(0, 8), gar, win, steps, F, O };
  }

  const gKey = a => 'g2-' + a.match.id;
  const gOn = a => { try { return localStorage.getItem(gKey(a)) === '1'; } catch (e) { return false; } };
  const reg = {};
  function html(a, pool) {
    let C = null; try { C = build(a, pool); } catch (e) { console.warn('Marchés construits', e); }
    if (!C) return '';
    reg[a.match.id] = { a, pool };
    const on = gOn(a);
    const row = (x, extra = '') => `<tr><td>${esc(x.label)}${extra}</td><td class="n">${pct(x.p)}</td><td class="n">${od(x.fair)}</td><td class="n"><b>${od(x.min)}</b></td></tr>`;
    const head = '<tr><th></th><th class="n">Chance</th><th class="n">Cote juste</th><th class="n">Prends à partir de</th></tr>';
    const gar = C.gar.map(g => {
      const ok = g.odd && g.value > 0 && g.odd >= g.min, corr = (App.valeur && App.valeur.CORR) || 0.6;
      const val = g.odd ? (ok ? ` · Winamax ${od(g.odd)} : <b class="pos">rentable avec la garantie (+${Math.round(g.value * corr * 100)} %)</b>` : ` · Winamax ${od(g.odd)} : pas rentable même avec la garantie`) : '';
      return `<li><b>${esc(g.name)}</b> : gagne ${pct(g.pWin)} → payé ${pct(g.p)} avec la garantie (mène de 2 buts à un moment : ${pct(g.lead)}). Cote juste ${od(g.fair)}, à prendre à partir de <b>${od(g.min)}</b>${val}.</li>`;
    }).join('');
    const steps = C.steps.map(s => `<tr><td><span class="tier">${esc(s.lvl)}</span> ${esc(s.label)}</td><td class="n">${pct(s.p)}</td><td class="n">${od(s.min)}</td><td class="n">${s.odd ? `${od(s.odd)}${s.value ? ' <b class="pos">✓</b>' : ''}` : '<span class="muted">—</span>'}</td></tr>`).join('');
    return `<div class="construits" data-cm="${esc(a.match.id)}">
      <h4>MyMatch et combinés du même match</h4>
      <p class="muted">Les jambes d’un même match sont liées : la chance est calculée sur la grille des scores. Winamax ne publie pas ces cotes : <b>prends le MyMatch seulement si Winamax l’affiche à la cote de droite ou plus</b>.</p>
      <table class="mini">${head}${C.mm.map(x => row(x)).join('')}</table>
      <h4>Paliers de la même idée : ${esc(C.N[C.F])} favori</h4>
      <table class="mini"><tr><th></th><th class="n">Chance</th><th class="n">Prends à partir de</th><th class="n">Winamax</th></tr>${steps}</table>
      <h4>Fenêtres de temps</h4>
      <table class="mini">${head}${C.win.map(x => row(x)).join('')}</table>
      <h4>Garantie « 2 buts d’écart »</h4>
      <label class="g2"><input type="checkbox" data-g2="${esc(a.match.id)}" ${on ? 'checked' : ''}> Winamax propose la garantie sur ce match (l’équipe est payée gagnante dès qu’elle mène de 2 buts)</label>
      ${on ? `<ul class="g2l">${gar}</ul>` : '<p class="muted">Coche la case si l’offre est affichée sur ce match dans Winamax : l’app recalcule la victoire avec la garantie.</p>'}
    </div>`;
  }
  document.addEventListener('change', e => {
    const el = e.target; if (!el || !el.matches || !el.matches('[data-g2]')) return;
    const id = el.getAttribute('data-g2'), R = reg[id]; if (!R) return;
    try { localStorage.setItem(gKey(R.a), el.checked ? '1' : '0'); } catch (x) { /* stockage indisponible */ }
    const box = el.closest('.construits'); if (box) box.outerHTML = html(R.a, R.pool);
  });

  App.construits = { build, html, timeline };
})();
