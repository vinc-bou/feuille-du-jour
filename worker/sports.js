const PARIS_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });

function dateAllowed(date, now, pastDays) {
  const today = Date.parse(PARIS_DATE.format(now));
  const requested = Date.parse(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(requested)
    && new Date(requested).toISOString().slice(0, 10) === date
    && requested >= today - pastDays * 86400e3 && requested <= today + 86400e3;
}

export async function sportsData(path, params, env, ctx, json) {
  const schedule = path === 'api/nhl/matches';
  const hockey = path === 'api/nhl/boxscore';
  const id = params.get(hockey ? 'id' : 'date') || '';
  if (hockey ? !/^20\d{2}0[1-4]\d{4}$/.test(id) : !dateAllowed(id, new Date(), schedule ? 2 : 1)) {
    return json({ err: hockey ? 'Identifiant NHL invalide.' : 'Date hors de la fenêtre disponible.' }, 400);
  }
  const key = new Request(`https://cache.local/sports-v1/${path}/${id}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return json(await hit.json());

  if (!hockey && !schedule && !env.APIVOLLEY_KEY) return json({ err: 'Clé API-Sports absente.' }, 503);
  const url = hockey ? `https://api-web.nhle.com/v1/gamecenter/${id}/boxscore`
    : `https://v1.volleyball.api-sports.io/games?date=${id}&timezone=Europe%2FParis`;
  const headers = hockey || schedule ? {} : { 'x-apisports-key': env.APIVOLLEY_KEY };
  // Workers accepte « manual » et « follow ». Ne jamais transmettre la clé à une redirection.
  const response = schedule ? null : await fetch(url, { headers, redirect: 'manual' }).catch(() => null);
  if (response?.status === 404) return json({ err: 'Match introuvable.' }, 404);
  if (response?.status === 429) return json({ err: 'Quota de la source atteint.' }, 429);
  if (!schedule && !response?.ok) {
    return json({ err: response ? `La source sportive a répondu HTTP ${response.status}.` : 'Source sportive injoignable.' }, 502);
  }
  const data = schedule ? null : await response.json().catch(() => null);
  if (!schedule && !data) return json({ err: 'Réponse de la source illisible.' }, 502);

  let result;
  let ttl;
  if (schedule) {
    const previous = new Date(Date.parse(id) - 86400e3).toISOString().slice(0, 10);
    const days = await Promise.all([previous, id].map(async day => {
      const r = await fetch(`https://api-web.nhle.com/v1/score/${day}`, { redirect: 'manual' });
      if (!r.ok) throw new Error('Calendrier NHL indisponible.');
      const payload = await r.json();
      if (!Array.isArray(payload.games)) throw new Error('Calendrier NHL illisible.');
      return payload.games;
    })).catch(() => null);
    if (!days) return json({ err: 'Calendrier NHL indisponible.' }, 502);
    const matches = new Map();
    for (const game of days.flat()) {
      if (!game.startTimeUTC || !Number.isFinite(Date.parse(game.startTimeUTC)) || PARIS_DATE.format(new Date(game.startTimeUTC)) !== id) continue;
      const team = side => ({ name: game[side]?.name?.default ?? game[side]?.abbrev, abbrev: game[side]?.abbrev ?? null, score: game[side]?.score ?? null });
      matches.set(game.id, { id: game.id, date: game.startTimeUTC, status: game.gameState, home: team('homeTeam'), away: team('awayTeam') });
    }
    result = { source: 'NHL', date: id, matches: [...matches.values()].sort((a, b) => a.date.localeCompare(b.date)) };
    ttl = 180;
  } else if (hockey) {
    if (String(data.id) !== id) return json({ err: 'Match NHL absent de la réponse.' }, 502);
    const teams = data.playerByGameStats;
    const skaters = ['homeTeam', 'awayTeam'].flatMap(side =>
      ['forwards', 'defense'].flatMap(group => (teams?.[side]?.[group] || []).map(player => ({
        id: player.playerId, name: player.name?.default ?? null, team: data[side]?.abbrev ?? null,
        goals: player.goals ?? null, assists: player.assists ?? null,
        shotsOnGoal: player.sog ?? null, timeOnIce: player.toi ?? null,
      })))
    );
    result = { source: 'NHL', id: data.id, date: data.gameDate, status: data.gameState, skaters };
    ttl = ['OFF', 'FINAL'].includes(data.gameState) && skaters.length ? 86400 : 180;
  } else {
    if (!Array.isArray(data.response) || Object.keys(data.errors || {}).length) {
      return json({ err: 'API-Sports a refusé la requête volley.' }, 502);
    }
    result = { source: 'API-Sports', date: id, matches: data.response.filter(match => match.league?.id === 63) };
    ttl = 900;
  }
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `max-age=${ttl}` },
  })).catch(() => {}));
  return json(result);
}

/* ---------- Pronos joueurs NHL : buteur, au moins 1 point, 2 et 3 tirs ou plus ----------
   Modèle validé le 25/11/2026 sur 11 544 matchs-joueur de la saison (prévision faite avec les seuls matchs précédents) :
   - taux par match de la saison, lissé vers la saison passée (ou la moyenne du poste) : 12 matchs fictifs pour les buts,
     10 pour les points, 6 pour les tirs ;
   - adversaire : moitié de l'écart de ses buts encaissés (saison passée) à la moyenne de la ligue (buts et points seulement) ;
   - loi de Poisson, puis léger recalibrage (réglé sur la 1re moitié de saison, vérifié sur la 2e).
   Log-loss : buteur 0,416 (0,435 sans modèle), point 0,606 (0,654), 2 tirs 0,625 (0,682), 3 tirs 0,466 (0,525). */
const NHL = 'https://api-web.nhle.com/v1';
const POS = { g: { C: 0.24, L: 0.24, R: 0.24, D: 0.07 }, p: { C: 0.62, L: 0.55, R: 0.55, D: 0.38 }, s: { C: 2.2, L: 2.3, R: 2.3, D: 1.6 } };
const CAL = { goal: [0.85, -0.2], point: [1, 0], s2: [0.9, -0.1], s3: [0.85, -0.2] };
const cal = (p, [a, b]) => { const q = Math.min(0.995, Math.max(0.005, p)); return 1 / (1 + Math.exp(-(a * Math.log(q / (1 - q)) + b))); };
const atLeast = (l, k) => { let s = 0, t = Math.exp(-l); for (let i = 0; i < k; i++) { s += t; t *= l / (i + 1); } return 1 - s; };
function seasons(now = new Date()) {
  const y = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return { cur: `${y}${y + 1}`, prev: `${y - 1}${y}`, endPrev: `${y}-04-15` };
}
export async function nhlProps(params, ctx, json) {
  const h = params.get('h') || '', a = params.get('a') || '';
  if (!/^[A-Z]{3}$/.test(h) || !/^[A-Z]{3}$/.test(a)) return json({ err: 'Équipes NHL invalides.' }, 400);
  const key = new Request(`https://cache.local/nhl-props-v1/${h}-${a}`);
  const hit = await caches.default.match(key);
  if (hit) return json(await hit.json());
  const S = seasons();
  const get = u => fetch(`${NHL}${u}`, { redirect: 'follow', cf: { cacheTtl: 3600, cacheEverything: true } }).then(r => r.ok ? r.json() : null).catch(() => null);
  const [ch, ca, ph, pa, st] = await Promise.all([get(`/club-stats/${h}/${S.cur}/2`), get(`/club-stats/${a}/${S.cur}/2`), get(`/club-stats/${h}/${S.prev}/2`), get(`/club-stats/${a}/${S.prev}/2`), get(`/standings/${S.endPrev}`)]);
  if (!ch || !ca) return json({ err: 'Statistiques NHL indisponibles.' }, 502);
  const ga = {}; ((st && st.standings) || []).forEach(t => { ga[t.teamAbbrev.default] = t.goalAgainst / Math.max(1, t.gamesPlayed); });
  const lgGA = Object.values(ga).reduce((x, y) => x + y, 0) / Math.max(1, Object.keys(ga).length) || 3;
  const side = (cur, prev, opp, abbrev) => {
    const pv = new Map(((prev && prev.skaters) || []).map(p => [p.playerId, p]));
    const of = 1 + 0.5 * ((ga[opp] || lgGA) / lgGA - 1);
    return (cur.skaters || []).filter(p => p.gamesPlayed >= 3).map(p => {
      const q = pv.get(p.playerId), pos = p.positionCode in POS.g ? p.positionCode : 'C';
      const prior = (k, dflt) => q && q.gamesPlayed >= 20 ? q[k] / q.gamesPlayed : dflt;
      const rate = (k, K, dflt) => (p[k] + K * prior(k, dflt)) / (p.gamesPlayed + K);
      const lg = rate('goals', 12, POS.g[pos]) * of, lp = rate('points', 10, POS.p[pos]) * of, ls = rate('shots', 6, POS.s[pos]);
      return { id: p.playerId, n: `${p.firstName.default} ${p.lastName.default}`, team: abbrev, pos, gp: p.gamesPlayed, g: p.goals, a: p.assists, pts: p.points, sh: p.shots,
        toi: Math.round((p.avgTimeOnIcePerGame || 0) / 6) / 10, img: p.headshot || null,
        goal: +cal(1 - Math.exp(-lg), CAL.goal).toFixed(4), point: +cal(1 - Math.exp(-lp), CAL.point).toFixed(4),
        s2: +cal(atLeast(ls, 2), CAL.s2).toFixed(4), s3: +cal(atLeast(ls, 3), CAL.s3).toFixed(4) };
    }).sort((x, y) => y.point - x.point).slice(0, 12);
  };
  const result = { home: side(ch, ph, a, h), away: side(ca, pa, h, a), at: Date.now() };
  ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=21600' } })).catch(() => {}));
  return json(result);
}
