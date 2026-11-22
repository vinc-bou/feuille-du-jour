/* Situations en direct (cerveau É9, « le reste » des phases) — pas de cotes live (quota) : l'app calcule la chance
   du favori selon le score et le temps restant, et dit « prends en live seulement à X ou plus ».
   Foot : buts restants au rythme d'avant-match (part de 1re mi-temps du championnat), grille de Poisson.
   Tennis : chance de gagner un set déduite de la chance d'avant-match, puis chance de remonter selon les sets.
   Basket : écart attendu sur le temps restant, loi normale (écart-type 12 points sur un match NBA).
   Le MÊME calcul tourne dans le Worker (worker/index.js, liveCheck) pour les alertes téléphone : garder les deux identiques. */
(function () {
  const pois = (l, n) => { const o = []; let p = Math.exp(-l); for (let k = 0; k <= n; k++) { o.push(p); p *= l / (k + 1); } return o; };
  function soccerP(lh, la, fh, min, gh, ga) {
    const m = Math.max(0, Math.min(90, min));
    const rem = m < 45 ? fh * (45 - m) / 45 + (1 - fh) : (1 - fh) * (90 - m) / 45;
    const H = pois(lh * rem, 10), A = pois(la * rem, 10);
    let p1 = 0, pX = 0, p2 = 0;
    H.forEach((x, i) => A.forEach((y, j) => { const a = gh + i, b = ga + j; if (a > b) p1 += x * y; else if (a === b) pX += x * y; else p2 += x * y; }));
    return { p1, pX, p2 };
  }
  // chance de gagner un set à partir de la chance de gagner le match (2 ou 3 sets gagnants)
  const matchFromSet = (s, bo) => bo === 5 ? s ** 3 * (1 + 3 * (1 - s) + 6 * (1 - s) ** 2) : s * s * (3 - 2 * s);
  function setProb(p, bo) { let lo = 0.01, hi = 0.99; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (matchFromSet(m, bo) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
  function tennisP(pFav, bo, won, lost) {
    const need = bo === 5 ? 3 : 2, s = setProb(pFav, bo);
    const f = (a, b) => a >= need ? 1 : b >= need ? 0 : s * f(a + 1, b) + (1 - s) * f(a, b + 1);
    return f(won, lost);
  }
  const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
  const PhiInv = p => { let lo = -6, hi = 6; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (Phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
  function basketP(pFav, diffFav, fracRem, sd = 12) {
    const M = sd * PhiInv(Math.min(0.99, Math.max(0.01, pFav)));
    if (fracRem <= 0) return diffFav > 0 ? 1 : 0;
    return Phi((diffFav + M * fracRem) / (sd * Math.sqrt(fracRem)));
  }
  const od = x => x.toFixed(2).replace('.', ',');
  const minOdd = p => (1 / p) * 1.10; // en direct : marge plus large (score qui bouge, cote qui bouge)

  /* Situation à signaler. a = analyse (sport, match, fav, lh/la/fh, bestOf) ; s = état normalisé :
     foot {min, gh, ga, ht} ; tennis {sets: [[jeux joueur 0, jeux joueur 1], …] terminés} ; basket {ph, pa, fracRem, per, brk} */
  function situation(a, s) {
  // toutes les issues avec leur cote minimum en live, de la plus probable à la moins probable : l'app ne voit pas
  // la cote live, c'est à toi de prendre l'issue que Winamax paie au-dessus de son minimum (souvent l'autre équipe)
  const offre = l => l.filter(([, p]) => p >= 0.05 && p <= 0.97).sort((x, y) => y[1] - x[1]).map(([n, p]) => `${n} ${Math.round(p * 100)} % → cote mini ${od(minOdd(p))}`).join(' · ');
    if (!a || !s || !a.fav) return null;
    if (a.sport === 'soccer' && a.lh && a.la) {
      const F = a.fav.side, fav = F === 'h' ? a.match.h : a.match.a, pre = F === 'h' ? a.p1 : a.p2;
      if (!(pre >= 0.5) || s.min == null) return null;
      const gf = F === 'h' ? s.gh : s.ga, go = F === 'h' ? s.ga : s.gh;
      const behind = gf < go, draw = gf === go;
      if (!((behind && s.min >= 15) || (draw && (s.ht || s.min >= 40) && pre >= 0.6))) return null;
      const P = soccerP(a.lh, a.la, a.fh || 0.45, s.ht ? 45 : s.min, s.gh, s.ga);
      const pw = F === 'h' ? P.p1 : P.p2, pdc = pw + P.pX;
      if (pw < 0.12 || pw > 0.9) return null;
      const H = a.match.h.short, A = a.match.a.short, lead = s.gh > s.ga ? H : A;
    return { key: `${s.gh}-${s.ga}`, p: pw, pre, min: minOdd(pw), txt: `${fav.short} ${behind ? 'est mené' : 'est accroché'} ${s.gh}-${s.ga} ${s.ht ? 'à la mi-temps' : `à la ${s.min}e`} (avant-match ${Math.round(pre * 100)} % pour ${fav.short}). Chances maintenant : ${offre([[`Victoire ${H}`, P.p1], ['Nul', P.pX], [`Victoire ${A}`, P.p2], ...(behind ? [[`${lead} ou nul`, (lead === H ? P.p1 : P.p2) + P.pX], [`${fav.short} ou nul`, pdc]] : [])])}. Prends seulement une issue payée au moins à sa cote mini sur Winamax.` };
    }
    if (a.sport === 'tennis' && s.sets) {
      const F = a.fav.side, pre = a.fav.pWin, bo = a.bestOf || 3;
      if (!(pre >= 0.6)) return null;
      const won = s.sets.filter(x => x[F] > x[1 - F]).length, lost = s.sets.length - won;
      if (!(lost > won)) return null;
      const pw = tennisP(pre, bo, won, lost);
      if (pw < 0.12) return null;
      const pl = (a.players || ((a.match && a.match.players) || []).map(x => x.name)), other = pl.find(n => n && n !== a.fav.name) || 'l’adversaire';
    return { key: `sets${won}-${lost}`, p: pw, pre, min: minOdd(pw), txt: `${a.fav.name} perd ${won}-${lost} en sets (${s.sets.map(x => `${x[0]}-${x[1]}`).join(' ')}), avant-match ${Math.round(pre * 100)} %. Chances maintenant : ${offre([[a.fav.name, pw], [other, 1 - pw]])}. Prends seulement un joueur payé au moins à sa cote mini sur Winamax.` };
    }
    if (a.sport === 'basket' && s.fracRem != null && s.brk) {
      const F = a.fav.side, pre = a.fav.pWin, fav = F === 'h' ? a.match.h : a.match.a;
      if (!(pre >= 0.55)) return null;
      const diff = F === 'h' ? s.ph - s.pa : s.pa - s.ph;
      if (diff > -6) return null;
      const pw = basketP(pre, diff, s.fracRem);
      if (pw < 0.12 || pw > 0.9) return null;
      const oth = F === 'h' ? a.match.a : a.match.h;
    return { key: `q${s.per}`, p: pw, pre, min: minOdd(pw), txt: `${fav.short} est mené de ${-diff} points ${s.per === 2 ? 'à la mi-temps' : `après le ${s.per}e quart-temps`} (${s.ph}-${s.pa}), avant-match ${Math.round(pre * 100)} %. Chances maintenant (prolongation incluse) : ${offre([[fav.short, pw], [oth.short, 1 - pw]])}. Prends seulement une équipe payée au moins à sa cote mini sur Winamax.` };
    }
    return null;
  }

  // état normalisé à partir du direct de l'app (App.engine.live -> x)
  function fromApp(a, x) {
    if (!x || x.st !== 'in') return null;
    const det = String(x.detail || '');
    if (a.sport === 'soccer') {
      const ht = /HT|mi-temps|half/i.test(det), m = parseInt(det, 10);
      return { gh: +x.h.g || 0, ga: +x.a.g || 0, ht, min: ht ? 45 : isNaN(m) ? null : m };
    }
    if (a.sport === 'tennis' && x.players) {
      const A = x.players[0].sets || [], B = x.players[1].sets || [], sets = [];
      A.forEach((g, i) => { const h = +g, o = +B[i]; if ((Math.max(h, o) >= 6 && Math.abs(h - o) >= 2) || Math.max(h, o) === 7) sets.push([h, o]); });
      return { sets };
    }
    if (a.sport === 'basket') {
      const half = /half|mi-temps/i.test(det), endQ = det.match(/end of (\d)(?:st|nd|rd|th)/i), q = det.match(/(\d)(?:st|nd|rd|th)|Q(\d)/i);
      const per = half ? 2 : endQ ? +endQ[1] : q ? +(q[1] || q[2]) : null;
      return { ph: +x.h.pts || 0, pa: +x.a.pts || 0, per, brk: !!(half || endQ), fracRem: per ? Math.max(0, (4 - per) / 4) : null };
    }
    return null;
  }

  App.direct = { situation, fromApp, soccerP, tennisP, basketP, setProb };
})();
