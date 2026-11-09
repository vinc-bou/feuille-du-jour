/* Tout en français : noms de pays, de compétitions et mentions des sources (ESPN, API) traduits à l'affichage.
   Les noms propres (clubs, tournois, ligues comme « LaLiga » ou « Serie A ») restent tels quels. */
App.fr = (() => {
  const PAYS = {
    England: 'Angleterre', Scotland: 'Écosse', Wales: 'Pays de Galles', Spain: 'Espagne', Italy: 'Italie', Germany: 'Allemagne', Portugal: 'Portugal',
    France: 'France', Netherlands: 'Pays-Bas', Belgium: 'Belgique', Denmark: 'Danemark', Romania: 'Roumanie', Sweden: 'Suède', Norway: 'Norvège',
    Finland: 'Finlande', Hungary: 'Hongrie', Poland: 'Pologne', Bulgaria: 'Bulgarie', Croatia: 'Croatie', Serbia: 'Serbie', Slovenia: 'Slovénie',
    Slovakia: 'Slovaquie', 'Czech Republic': 'Tchéquie', 'Czech-Republic': 'Tchéquie', Austria: 'Autriche', Switzerland: 'Suisse', Greece: 'Grèce',
    Turkey: 'Turquie', Türkiye: 'Turquie', Cyprus: 'Chypre', Israel: 'Israël', Russia: 'Russie', Ukraine: 'Ukraine', Ireland: 'Irlande',
    'Northern Ireland': 'Irlande du Nord', Iceland: 'Islande', Brazil: 'Brésil', Argentina: 'Argentine', Peru: 'Pérou', Chile: 'Chili',
    Colombia: 'Colombie', Uruguay: 'Uruguay', Mexico: 'Mexique', USA: 'États-Unis', 'United States': 'États-Unis', Canada: 'Canada',
    Japan: 'Japon', 'South Korea': 'Corée du Sud', China: 'Chine', Australia: 'Australie', 'Saudi Arabia': 'Arabie saoudite',
    Qatar: 'Qatar', Egypt: 'Égypte', Morocco: 'Maroc', 'United Kingdom': 'Royaume-Uni', Europe: 'Europe', World: 'Monde', International: 'International'
  };
  const MOTS = [
    [/\s+(Presentado por|presented by|powered by|présenté par)\s+.+$/i, ''],
    [/\bPrimera Divisi[oó]n Femenina\b/i, '1re division féminine'],
    [/\bPrimera Divisi[oó]n\b/i, '1re division'], [/\bSegunda Divisi[oó]n\b/i, '2e division'],
    [/^1\. Division\b/i, '1re division'], [/^I\. Liga\b/i, '1re ligue'], [/^First League\b/i, '1re ligue'],
    [/^Serie B\b/, 'Série B'], [/^Hungarian Cup\b/i, 'Coupe de Hongrie'], [/^European Cup Women\b/i, 'Coupe d’Europe féminine'],
    [/^Nations Championship\b/i, 'Championnat des nations'], [/^World Rugby Nations Cup\b/i, 'Coupe des nations (World Rugby)'],
    [/^Premiership Rugby Cup\b/i, 'Coupe de Premiership (rugby)'], [/\bFemenina\b/i, 'féminine'],
    [/\bWomen's\b/i, 'féminine'], [/\bWomen\b/i, 'féminine']
  ];
  const GEN = [[/\bCup\b/, 'Coupe'], [/\bLeague\b/, 'Ligue']]; // seulement après un nom de pays (« FA Cup » reste « FA Cup »)
  const cache = new Map();
  function comp(s) {
    if (!s || typeof s !== 'string') return s;
    if (cache.has(s)) return cache.get(s);
    let out = s;
    const m = s.match(/^([^·]+?)\s*·\s*(.+)$/);
    let pays = '', rest = s;
    if (m && PAYS[m[1].trim()]) { pays = PAYS[m[1].trim()]; rest = m[2]; }
    for (const [re, to] of MOTS) rest = rest.replace(re, to);
    if (pays) for (const [re, to] of GEN) rest = rest.replace(re, to);
    out = pays ? `${pays} · ${rest}` : rest;
    cache.set(s, out);
    return out;
  }
  const pays = s => PAYS[s] || s;
  // équipes féminines : « Valencia W » -> « Valencia (F) »
  const team = s => typeof s === 'string' ? s.replace(/ W$/, ' (F)') : s;
  const label = s => typeof s === 'string' ? s.replace(/ W(?= |$)/g, ' (F)') : s;
  // traduit toute une analyse (une seule fois)
  function result(r) {
    if (!r || r._fr) return r;
    const seen = new Set();
    const fix = o => {
      if (!o || typeof o !== 'object' || seen.has(o)) return;
      seen.add(o);
      if (typeof o.comp === 'string') o.comp = comp(o.comp);
      if (typeof o.label === 'string') o.label = label(o.label);
      if (typeof o.matchName === 'string') o.matchName = label(o.matchName);
      if (o.match && typeof o.match === 'object') ['h', 'a'].forEach(k => { const t = o.match[k]; if (t) { t.name = team(t.name); t.short = team(t.short); } });
    };
    (r.analyses || []).forEach(fix);
    [r.top, r.all, r.surprises].forEach(l => (l || []).forEach(fix));
    (r.app || []).forEach(x => fix(x.b || x.bet));
    ['doubles', 'triples', 'hard'].forEach(k => ((r.combos || {})[k] || []).forEach(c => (c.legs || []).forEach(fix)));
    r._fr = true;
    return r;
  }
  return { comp, pays, team, label, result };
})();
