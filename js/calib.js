/* Calibrage mesuré (cerveau É10) : en-ligne/calib.json, fait chaque nuit par calib.py (prévu contre réel sur 14 jours).
   « Les deux équipes marquent » : la chance du modèle est rapprochée de la fréquence réelle observée pour les matchs
   semblables (interpolation entre les tranches mesurées). Force de la correction selon le nombre de matchs mesurés
   (règle du labo) : moins de 300 = moitié du chemin, 300 à 1 000 = trois quarts, au-delà = correction complète.
   Moins de 100 matchs : aucune correction. */
App.calib = (() => {
  let C = null;
  const ready = fetch('en-ligne/calib.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { C = j; return j; }).catch(() => null);
  const weight = n => n < 100 ? 0 : n < 300 ? 0.5 : n < 1000 ? 0.75 : 1;
  function curve(pts, p) {
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    if (p <= xs[0]) return p + (ys[0] - xs[0]);
    if (p >= xs[xs.length - 1]) return p + (ys[ys.length - 1] - xs[xs.length - 1]);
    for (let i = 0; i < xs.length - 1; i++) if (p >= xs[i] && p <= xs[i + 1]) { const t = (p - xs[i]) / (xs[i + 1] - xs[i] || 1); return ys[i] + t * (ys[i + 1] - ys[i]); }
    return p;
  }
  function btts(p) {
    const B = C && C.btts;
    if (!B || !B.pts || B.pts.length < 2) return p;
    const w = weight(B.n);
    if (!w) return p;
    return Math.min(0.95, Math.max(0.05, p + w * (curve(B.pts, p) - p)));
  }
  return { ready, btts, get info() { return C; }, weight };
})();
