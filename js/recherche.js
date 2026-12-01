/* Recherche d'un match que l'app n'a pas analysé (onglet Matchs).
   On tape les équipes (« Olympiacos Real », « Sassuolo Genoa ») : l'app cherche dans TOUS les championnats et coupes de
   football qu'elle connaît (y compris ceux qui ne sont pas cochés dans les réglages), aujourd'hui et demain, chez ESPN.
   Trouvé dans un championnat : vraie analyse du match avec le modèle de l'app (forces, forme, domicile, buteurs…), comme
   pour le club de cœur. Pas trouvé : la source gratuite ne le couvre pas (exemple : le championnat grec). */
App.recherche = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pct = p => `${Math.round(p * 100)} %`, od = x => x ? x.toFixed(2).replace('.', ',') : '–';
  const ymd = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
  let found = [], catalogue = [], msg = '', busy = false;
  const done = new Map(); // id du match -> analyse

  async function search(q) {
    const ws = norm(q).split(/[^a-z0-9]+/).filter(w => w.length >= 3);
    if (!ws.length) return { list: [], msg: 'Tape au moins un nom d’équipe (3 lettres ou plus).' };
    const days = [ymd(Date.now()), ymd(Date.now() + 864e5)], out = new Map();
    await Promise.all(App.config.soccer.map(async cfg => {
      for (const y of days) {
        let l = [];
        try { l = await App.data.soccerDay(cfg.id, y); } catch (e) { continue; }
        (l || []).filter(x => x.st === 'pre').forEach(x => {
          const nm = norm(`${x.h.name} ${x.h.short || ''} ${x.a.name} ${x.a.short || ''}`);
          const hit = ws.filter(w => nm.includes(w)).length;
          if (hit === ws.length || hit >= 2) out.set(x.id, { cfg, x, hit });
        });
      }
    }));
    const list = [...out.values()].sort((a, b) => b.hit - a.hit || a.x.ts - b.x.ts).slice(0, 8);
    return { list, msg: list.length ? '' : 'Aucun match trouvé aujourd’hui ou demain dans les championnats suivis par ESPN (la source gratuite de l’app). Certains championnats n’y sont pas, par exemple la Grèce.' };
  }

  async function analyse(cfg, fx) {
    if (done.has(fx.id)) return done.get(fx.id);
    const already = (App.ui && App.ui.analyses ? App.ui.analyses() : []).find(a => String(a.match && a.match.id) === String(fx.id));
    if (already) { done.set(fx.id, already); return already; }
    if (cfg.type !== 'league') throw new Error('match de coupe : l’app ne sait analyser que les matchs de championnat pour l’instant');
    const hist = await App.data.soccerHistory(cfg.id), now = Date.now(), past = hist.filter(x => x.st === 'post' && x.ts < now);
    const L = App.soccer.buildLeague(cfg, past, now);
    if (!L) throw new Error('pas assez de matchs joués dans ce championnat pour l’analyser');
    const teamLeague = {};
    past.forEach(x => { teamLeague[x.h.id] = cfg.id; teamLeague[x.a.id] = cfg.id; });
    const a = App.soccer.analyzeMatch(fx, { leagues: { [cfg.id]: L }, global: App.soccer.buildGlobal(hist), all: hist, teamLeague, X: { ok: false }, rosters: {}, lgCfg: cfg, market: null });
    done.set(fx.id, a);
    return a;
  }

  function card(a) {
    const m = a.match, keep = ['1N2', 'Double chance', 'Buts', 'Les deux marquent', 'Buteur'];
    const bets = (a.bets || []).filter(b => keep.includes(b.group) && (b.group !== 'Buts' || [1.5, 2.5, 3.5].includes(b.settle.line)))
      .map(b => ({ ...b, a, sport: 'soccer', ts: m.ts, ref: { lg: m.lg, id: m.id, ts: m.ts } }));
    const rows = bets.map(b => { const v = App.valeur.evaluate(b) || {}; return `<tr><td>${esc(App.fr ? App.fr.label(b.label) : b.label)}</td><td class="n"><b>${pct(b.p)}</b></td><td class="n">${od(v.fair)}</td><td class="n">${od(v.minOdd)}</td></tr>`; }).join('');
    return `<div class="sect"><h3>${esc(m.h.name)} - ${esc(m.a.name)} <span style="color:var(--muted);font-size:14px">${new Date(m.ts).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</span></h3>
      <p class="muted" style="margin:0 0 8px">Analyse faite à la demande avec le modèle de l’app (buts attendus ${a.lh ? a.lh.toFixed(2).replace('.', ',') : '–'} - ${a.la ? a.la.toFixed(2).replace('.', ',') : '–'}). Sans l’avis des bookmakers ni la composition : un peu moins fiable que les matchs de la sélection. Sur Winamax, prends seulement à la cote minimum ou plus.</p>
      ${(a.factors || []).length ? `<p style="margin:0 0 8px">${a.factors.slice(0, 4).map(esc).join(' · ')}</p>` : ''}
      <table class="mini"><tr style="color:var(--muted)"><td>Pari</td><td class="n">Chance</td><td class="n">Cote juste</td><td class="n">Cote mini</td></tr>${rows}</table></div>`;
  }

  function html() {
    return `<div class="sect" id="rqbox"><h3>Chercher un match que l’app n’a pas analysé</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="rq" type="search" placeholder="Équipes, par ex. « Sassuolo Genoa »" style="flex:1;min-width:200px" autocomplete="off"><button class="btn2" data-rq>Chercher</button></div>
      <div id="rqres" style="margin-top:10px">${resHtml()}</div></div>`;
  }
  function resHtml() {
    let h = catalogue.length ? '<h4>Programme Winamax</h4><table class="mini">' + catalogue.map(e => `<tr><td>${esc(e.h)} – ${esc(e.a)}</td><td>${esc(e.lg)} · ${new Date(e.t).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit' })}</td></tr>`).join('') + '</table>' : '';
    if (busy) return h + '<div class="muted">Recherche dans les championnats de football…</div>';
    if (msg && !catalogue.length) h += `<div class="muted">${esc(msg)}</div>`;
    if (found.length) h += `<table class="mini">${found.map((f, i) => `<tr><td>${esc(f.x.h.name)} - ${esc(f.x.a.name)}<div style="color:var(--muted);font-size:11.5px">${esc(f.cfg.name)}${f.cfg.country ? ` (${esc(f.cfg.country)})` : ''} · ${new Date(f.x.ts).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div></td><td class="n"><button class="btn2" data-rqa="${i}">Analyser</button></td></tr>`).join('')}</table>`;
    return h + `<div id="rqcard"></div>`;
  }
  const put = () => { const el = document.getElementById('rqres'); if (el) el.innerHTML = resHtml(); };

  async function go() {
    const q = (document.getElementById('rq') || {}).value || '';
    const words = norm(q).trim().split(/\s+/).filter(Boolean);
    catalogue = words.length ? App.cotes.programme(App.d.window(0).key)
      .filter(e => words.every(w => norm([e.h, e.a, e.lg].join(' ')).includes(w))) : [];
    busy = true; found = []; msg = ''; put();
    try { const r = await search(q); found = r.list; msg = r.msg; } catch (e) { msg = 'Recherche impossible : ' + e.message; }
    busy = false; put();
  }
  document.addEventListener('click', async e => {
    if (e.target.closest('[data-rq]')) { e.preventDefault(); go(); return; }
    const b = e.target.closest('[data-rqa]');
    if (!b) return;
    e.preventDefault();
    const f = found[+b.dataset.rqa], box = document.getElementById('rqcard');
    if (!f || !box) return;
    box.innerHTML = '<div class="muted" style="margin-top:8px">Analyse du match…</div>';
    try { box.innerHTML = card(await analyse(f.cfg, f.x)); } catch (err) { box.innerHTML = `<div class="muted" style="margin-top:8px">Analyse impossible : ${esc(err.message)}.</div>`; }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'rq') { e.preventDefault(); go(); } });
  return { html, search, analyse };
})();
