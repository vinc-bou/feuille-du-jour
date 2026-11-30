/* Calendriers et statistiques joueurs de l'onglet Matchs. */
(() => {
  const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
  const hourFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  const saved = new Map();

  function load(path) {
    const cached = saved.get(path);
    if (cached && cached.until > Date.now()) return cached.promise;
    const promise = fetch(path).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.err || 'Source indisponible.');
      return data;
    }).catch(error => {
      saved.delete(path);
      throw error;
    });
    saved.set(path, { promise, until: Date.now() + 60_000 });
    return promise;
  }

  function add(parent, tag, text, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  }

  function playerStats(parent, match) {
    const details = add(parent, 'details');
    add(details, 'summary', 'Stats joueurs NHL');
    const body = add(details, 'div', '', 'hm');
    details.addEventListener('toggle', async () => {
      if (!details.open || body.dataset.loaded) return;
      body.dataset.loaded = '1';
      body.textContent = 'Chargement des statistiques…';
      try {
        const { skaters } = await load('/api/nhl/boxscore?id=' + encodeURIComponent(match.id));
        const points = player => (player.goals ?? 0) + (player.assists ?? 0);
        body.textContent = skaters.length ? '' : 'Statistiques pas encore disponibles.';
        if (!skaters.length) delete body.dataset.loaded;
        for (const player of [...skaters].sort((a, b) => points(b) - points(a))) {
          const team = player.team ? ' · ' + player.team : '';
          add(body, 'div', `${player.name || 'Joueur'}${team} · Buts ${player.goals ?? '—'} · Passes ${player.assists ?? '—'}`);
        }
      } catch {
        body.textContent = 'Statistiques indisponibles. Rouvre le détail pour réessayer.';
        delete body.dataset.loaded;
      }
    });
  }

  /* Pronos joueurs d'un match NHL à venir : buteur, au moins 1 point, 2 et 3 tirs ou plus (modèle validé sur 11 544 matchs-joueur) */
  function playerProps(parent, match) {
    if (!match.home.abbrev || !match.away.abbrev) return;
    const details = add(parent, 'details', '', 'nhlp');
    add(details, 'summary', 'Pronos joueurs (buteur, points, tirs)');
    const body = add(details, 'div', '', 'hm');
    const pct = p => Math.round(p * 100) + ' %';
    const odd = p => (1 / p).toFixed(2).replace('.', ',');
    details.addEventListener('toggle', async () => {
      if (!details.open || body.dataset.loaded) return;
      body.dataset.loaded = '1';
      body.textContent = 'Calcul des chances…';
      try {
        const data = await load(`/api/nhl/props?h=${encodeURIComponent(match.home.abbrev)}&a=${encodeURIComponent(match.away.abbrev)}`);
        body.textContent = '';
        add(body, 'p', 'Chance de chaque pari et cote à partir de laquelle il vaut le coup. Calcul : la saison du joueur (lissée vers la saison passée), la défense adverse, puis recalibrage mesuré sur 11 544 matchs-joueur de cette saison.', 'muted');
        for (const [team, list] of [[match.home.name, data.home], [match.away.name, data.away]]) {
          add(body, 'h5', team);
          const wrap = add(body, 'div', '', 'ftab');
          const table = add(wrap, 'table', '', 'mini');
          const head = add(table, 'tr');
          ['Joueur', 'Saison', 'Buteur', '1 point', '2 tirs +', '3 tirs +'].forEach(t => add(head, 'th', t));
          for (const p of list) {
            const tr = add(table, 'tr');
            const td = add(tr, 'td');
            if (p.img) { const im = add(td, 'img', '', 'fimg ph'); im.src = p.img; im.alt = ''; im.loading = 'lazy'; im.onerror = () => im.remove(); }
            Object.assign(add(td, 'span', `${p.n} `, 'ent').dataset, { ent: 'player', n: p.n, sp: 'hockey', lg: 'nhl' }); // clic : fiche du joueur
            add(td, 'span', p.pos, 'muted');
            add(tr, 'td', `${p.gp} m · ${p.g} b · ${p.pts} pts · ${p.sh} tirs · ${p.toi} min`, 'muted');
            for (const k of ['goal', 'point', 's2', 's3']) {
              const c = add(tr, 'td', '', 'num');
              add(c, 'b', pct(p[k]));
              add(c, 'span', ` ≥ ${odd(p[k])}`, 'muted');
            }
          }
        }
      } catch (error) {
        body.textContent = 'Pronos joueurs indisponibles : ' + error.message;
        delete body.dataset.loaded;
      }
    });
  }

  async function fixtures(root, date, hockey, offset) {
    const section = add(root, 'section', '', 'mgroup');
    add(section, 'h3', hockey ? 'Hockey · NHL' : 'Volley · Ligue A');
    if (!hockey && offset < -1) {
      add(section, 'div', 'Calendrier disponible d’hier à demain.', 'empty');
      return;
    }
    const list = add(section, 'div', 'Chargement…', 'hlist');
    list.setAttribute('aria-live', 'polite');
    try {
      const path = hockey ? '/api/nhl/matches' : '/api/volley/matches';
      const { matches } = await load(path + '?date=' + encodeURIComponent(date));
      list.textContent = matches.length ? '' : 'Aucun match pour cette date.';
      for (const match of matches) {
        const home = hockey ? match.home : match.teams.home;
        const away = hockey ? match.away : match.teams.away;
        const row = add(list, 'div', '', 'hc');
        add(row, 'i', '', 'hs').setAttribute('aria-hidden', 'true');
        const body = add(row, 'div', '', 'hb');
        add(body, 'div', home.name + ' – ' + away.name, 'ht');
        const status = hockey ? match.status : match.status.short;
        const label = { LIVE:'En direct', CRIT:'En direct', OFF:'Terminé', FINAL:'Terminé', FT:'Terminé',
          POST:'Reporté', CANC:'Annulé', SUSP:'Suspendu' }[status];
        const time = hourFormat.format(new Date(match.date));
        add(body, 'div', label ? time + ' · ' + label : time, 'hm');
        if (hockey && ['LIVE', 'CRIT', 'OFF', 'FINAL'].includes(status)) playerStats(body, match);
        if (hockey && ['FUT', 'PRE'].includes(status)) playerProps(body, match);
        const score = hockey ? { home: home.score, away: away.score } : match.scores;
        if (score?.home != null && score?.away != null) add(row, 'div', score.home + '–' + score.away, 'hr');
      }
    } catch (error) {
      list.textContent = (hockey ? 'Calendrier NHL indisponible. ' : 'Calendrier volley indisponible. ') + error.message;
    }
  }

  App.sports = {
    load,
    mount(root, offset) {
      if (!root) return;
      const day = new Date(dateFormat.format(new Date()) + 'T12:00:00Z');
      day.setUTCDate(day.getUTCDate() + offset);
      const date = day.toISOString().slice(0, 10);
      fixtures(root, date, false, offset);
      fixtures(root, date, true, offset);
    },
  };
})();
