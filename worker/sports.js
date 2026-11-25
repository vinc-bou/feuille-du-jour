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
      const team = side => ({ name: game[side]?.name?.default ?? game[side]?.abbrev, score: game[side]?.score ?? null });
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
