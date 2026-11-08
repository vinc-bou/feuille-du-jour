/* Filtre « seulement ce que Winamax propose » : compétitions et types de paris (règles dans winamax.json). */
App.winamax = (() => {
  const { t } = App;
  let rules = null;
  const ready = fetch('winamax.json', { cache: 'no-store' }).then(r => r.json()).then(j => {
    const comp = {};
    Object.entries(j).forEach(([sp, byCountry]) => {
      if (sp.startsWith('_') || sp === 'bets') return;
      comp[sp] = Object.fromEntries(Object.entries(byCountry).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, new RegExp(v, 'i')]));
    });
    rules = { comp, groupsOut: new Set(j.bets.soccer_groups_out || []), labelsOut: (j.bets.labels_out || []).map(x => new RegExp(x, 'i')) };
  }).catch(() => { rules = null; }); // fichier absent : on ne filtre rien
  const nc = s => t.norm(s).replace(/-/g, ' ');
  // Compétition proposée par Winamax ? Les ligues suivies en détail (ESPN) sont toujours gardées.
  function compOk(a) {
    if (!rules || !a || a.analysisType !== 'marche') return true;
    const R = rules.comp[a.sport];
    if (!R) return true;
    const league = t.norm(String(a.comp || '').split(' · ').pop());
    const country = nc(a.country || String(a.comp || '').split(' · ')[0]);
    return (R[country] && R[country].test(league)) || (R['*'] && R['*'].test(league)) || false;
  }
  function betOk(b) {
    if (App.cotes && App.cotes.info(b) === false) return false; // relevé Winamax : ce pari n'y est pas proposé
    if (!rules) return true;
    if (b.a && b.a.sport === 'soccer' && rules.groupsOut.has(b.group)) return false;
    return !rules.labelsOut.some(re => re.test(b.label));
  }
  return { ready, compOk, betOk };
})();
