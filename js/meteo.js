/* Météo du match (cerveau É2) — Open-Meteo, gratuit, sans clé.
   Ville du stade (ESPN) -> coordonnées (géocodage Open-Meteo, gardé en mémoire locale) -> prévision heure par heure
   au coup d'envoi : température, pluie, vent, rafales. Seulement pour les matchs de foot des 5 prochains jours, en plein air.
   Ne change pas les probabilités : c'est un fait du match, montré dans l'analyse (risque / appui selon le type de pari). */
(function () {
  const GEO = 'https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=';
  const FC = 'https://api.open-meteo.com/v1/forecast?hourly=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m&timezone=UTC&forecast_days=7';
  const KEY = 'meteo-geo-v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const save = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* stockage indisponible */ } };
  const tmo = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('délai')), ms))]);
  const getJ = url => tmo(fetch(url).then(r => r.ok ? r.json() : null), 6000).catch(() => null);

  async function geo(city, country, cache) {
    const k = (city + '|' + (country || '')).toLowerCase();
    if (k in cache) return cache[k];
    const j = await getJ(GEO + encodeURIComponent(city));
    const r = j && j.results && j.results[0];
    cache[k] = r ? [Math.round(r.latitude * 100) / 100, Math.round(r.longitude * 100) / 100] : null;
    return cache[k];
  }

  // Phrase et effet selon le temps prévu
  function read(w) {
    const bits = [`${Math.round(w.t)} °C`];
    if (w.rain >= 0.3) bits.push(w.rain >= 4 ? `forte pluie (${w.rain.toFixed(1)} mm/h)` : `pluie (${w.rain.toFixed(1)} mm/h)`);
    else bits.push('sec');
    bits.push(`vent ${Math.round(w.wind)} km/h${w.gust >= 45 ? `, rafales à ${Math.round(w.gust)}` : ''}`);
    const rough = w.rain >= 4 || w.wind >= 35 || w.gust >= 60, cold = w.t <= -2, hot = w.t >= 30;
    return { txt: bits.join(', '), rough, cold, hot };
  }

  async function attach(list) {
    const now = Date.now();
    const todo = list.filter(a => a && a.match && a.match.city && !a.match.indoor && a.match.ts > now - 3 * 3600000 && a.match.ts < now + 5 * 86400000);
    if (!todo.length) return;
    const cache = load();
    const cities = [...new Set(todo.map(a => a.match.city + '|' + (a.match.country || '')))].slice(0, 40);
    for (const c of cities) { const [ci, co] = c.split('|'); await geo(ci, co, cache); }
    save(cache);
    const pts = {};
    todo.forEach(a => { const g = cache[(a.match.city + '|' + (a.match.country || '')).toLowerCase()]; if (g) (pts[g.join(',')] = pts[g.join(',')] || []).push(a); });
    const keys = Object.keys(pts); if (!keys.length) return;
    // une requête pour tous les lieux (Open-Meteo accepte plusieurs coordonnées séparées par des virgules)
    for (let i = 0; i < keys.length; i += 25) {
      const part = keys.slice(i, i + 25);
      const j = await getJ(`${FC}&latitude=${part.map(k => k.split(',')[0]).join(',')}&longitude=${part.map(k => k.split(',')[1]).join(',')}`);
      if (!j) continue;
      const arr = Array.isArray(j) ? j : [j];
      part.forEach((k, n) => {
        const h = arr[n] && arr[n].hourly; if (!h || !h.time) return;
        const times = h.time.map(t => Date.parse(t + 'Z'));
        pts[k].forEach(a => {
          let best = -1, d = Infinity;
          times.forEach((t, x) => { const dd = Math.abs(t - a.match.ts); if (dd < d) { d = dd; best = x; } });
          if (best < 0 || d > 2 * 3600000) return;
          const nx = Math.min(best + 1, times.length - 1); // le match dure ~2 h : on prend le pire des deux heures
          const w = { t: h.temperature_2m[best], rain: Math.max(h.precipitation[best] || 0, h.precipitation[nx] || 0),
            wind: Math.max(h.wind_speed_10m[best] || 0, h.wind_speed_10m[nx] || 0), gust: Math.max(h.wind_gusts_10m[best] || 0, h.wind_gusts_10m[nx] || 0) };
          a.meteo = { ...w, ...read(w), city: a.match.city };
        });
      });
    }
  }

  App.meteo = { attach, read };
})();
