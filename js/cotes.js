/* Vraies cotes Winamax du jour (en-ligne/cotes.json), relevées vers 5 h 30 par des API de cotes
   (PulseScore, The Odds API) — jamais en lisant winamax.fr. cotes_api.py relie chaque match de l'analyse à sa cote. */
App.cotes = (() => {
  let C = null, F = null, programmeDirect = null;
  // facteurs de marge appris (en-ligne/marge.json, 30 jours de vraies cotes) : cote Winamax ≈ cote juste × facteur
  fetch('en-ligne/marge.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { F = j && j.fac; }).catch(() => {});
  const factor = (kind, k) => { const g = F && F[kind]; const x = g && (g[k] || g['*']); return x ? x.f : null; };
  const loadCotes = () => fetch('en-ligne/cotes.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
    .then(j => { const ch = JSON.stringify(j && [j.made, j.ids]) !== JSON.stringify(C && [C.made, C.ids]); C = j; return ch; })
    .catch(() => false);
  async function loadProgramme() {
    try {
      const r = await fetch('en-ligne/programme-winamax.json', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j.day || !Array.isArray(j.ev) || !j.ev.length) return false;
      const changed = JSON.stringify(programmeDirect) !== JSON.stringify(j);
      programmeDirect = j;
      return changed;
    } catch { return false; }
  }
  const load = async () => (await Promise.all([loadCotes(), loadProgramme()])).some(Boolean);
  // on n'attend jamais plus de 4 s (sans cotes, l'app marche comme avant)
  const ready = Promise.race([load(), new Promise(r => setTimeout(r, 4000))]);
  const L = x => String(Math.round(+x * 100) / 100);
  const nm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const hw = (who, sw) => { const h = who === 0 || who === 'h'; return (h !== !!sw) ? 'h' : 'a'; };
  const flipSel = s => s.split('').map(c => c === '1' ? '2' : c === '2' ? '1' : c).join('');
  // clé du pari (même écriture que ps_keys dans cotes_api.py)
  function keyOf(s, sport, sw) {
    switch (s.k) {
      case '1x2': return `1x2:${sw ? flipSel(s.sel) : s.sel}`;
      case 'dc': return `dc:${sw ? flipSel(s.sel).split('').reverse().join('') : s.sel}`;
      case 'tot': return `tot:${s.side}:${L(s.line)}`;
      case 'team': return `team:${hw(s.who, sw)}:${s.side}:${L(s.line)}`;
      case 'btts': return `btts:${s.sel ? 1 : 0}`;
      case 'nil': return `nil:${hw(s.who, sw)}`;
      case 'hcp': return `hcp:${hw(s.who, sw)}:${L(s.line)}`;
      case 'cs': return `cs:${sw ? `${s.a}-${s.h}` : `${s.h}-${s.a}`}`;
      case 'ht1x2': return `ht1x2:${sw ? flipSel(s.sel) : s.sel}`;
      case 'htot': return `htot:${s.half}:${s.side}:${L(s.line)}`;
      case 'htft': return `htft:${sw ? flipSel(s.sel) : s.sel}`;
      case 'win': return `win:${hw(s.who, sw)}`;
      case 'h1win': return `h1win:${hw(s.who, sw)}`;
      case 'h1tot': return `h1tot:${s.side}:${L(s.line)}`;
      case 'set1': return `set1:${hw(s.who, sw)}`;
      case 'nsets': return `nsets:${s.side}:${L(s.line)}`;
      case 'games': return `games:${s.side}:${L(s.line)}`;
      case 'ghcp': return `ghcp:${hw(s.who, sw)}:${L(s.line)}`;
      case 'setscore': return `setscore:${sw ? s.sel.split('-').reverse().join('-') : s.sel}`;
      default: return null;
    }
  }
  function eventOf(b) {
    if (!C || !C.ids) return null;
    const id = String((b.ref && b.ref.id) || (b.a && b.a.match && b.a.match.id) || '');
    const v = C.ids[id];
    if (v === undefined) return null;
    const [i, sw] = Array.isArray(v) ? v : [v, 0];
    // la cote vaut pour la journée du relevé seulement
    const y = +C.day.slice(0, 4), m = +C.day.slice(4, 6) - 1, dd = +C.day.slice(6, 8), t0 = new Date(y, m, dd, 6).getTime();
    if (b.ts && (b.ts < t0 - 3600000 || b.ts > t0 + 30 * 3600000)) return null;
    return C.ev[i] ? { e: C.ev[i], sw: !!sw } : null;
  }
  /* { odd, src } = cote Winamax trouvée ; false = match relevé mais ce pari n'y est pas proposé ; null = on ne sait pas */
  function info(b) {
    const s = b.settle, x = eventOf(b);
    if (!s || !x) return null;
    const o = x.e.o, src = x.e.src === 'oa' ? 'The Odds API' : 'PulseScore';
    if (s.k === 'scorer') {
      const p = nm(s.pn);
      if (!p.length) return null;
      const keys = Object.keys(o).filter(k => k.startsWith('sc:'));
      if (!keys.length) return null;
      const k = keys.find(k => { const q = k.slice(3).split(' '); return q[q.length - 1] === p[p.length - 1] && q[0][0] === p[0][0]; })
        || keys.find(k => { const q = k.slice(3).split(' '); return q[q.length - 1] === p[p.length - 1]; });
      return k ? { odd: o[k], src } : false;
    }
    const k = keyOf(s, b.sport || (b.a && b.a.sport), x.sw);
    if (!k) return null;
    if (o[k]) return { odd: o[k], src };
    const fam = k.split(':')[0] + ':', nFam = new Set(Object.keys(o).map(z => z.split(':')[0])).size;
    // « pas proposé » seulement si Winamax a bien ce type de pari pour ce match (sinon : donnée manquante)
    return nFam >= 3 && Object.keys(o).some(z => z.startsWith(fam)) && x.e.src === 'ps' ? false : null;
  }
  const odd = b => { const r = info(b); return r ? r.odd : null; };
  /* ---------- Évolution de la cote dans la journée : 0 h 30 → 5 h 30 → 17 h → 1 h avant le match ---------- */
  let S = null, K = null;
  fetch('en-ligne/cotes-suivi.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { S = j; }).catch(() => {});
  fetch('en-ligne/clv.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { K = j && j.rec; if (App.valeur && App.valeur.calibrate) App.valeur.calibrate(K); }).catch(() => {});
  function oddIn(c, b) {
    if (!c || !c.ids) return null;
    const v = c.ids[String((b.ref && b.ref.id) || '')];
    if (v === undefined) return null;
    const [i, sw] = Array.isArray(v) ? v : [v, 0];
    const e = c.ev && c.ev[i], k = e && keyOf(b.settle, b.sport, !!sw);
    return k && e.o[k] ? e.o[k] : null;
  }
  // liste [{ lab, t, odd }] dans l'ordre du temps (seulement les relevés où ce pari a une cote)
  function track(b) {
    const out = [];
    const y = S && S.day, t0 = y ? new Date(+y.slice(0, 4), +y.slice(4, 6) - 1, +y.slice(6, 8), 6).getTime() : 0;
    if (S && b.ts >= t0 && b.ts < t0 + 86400000) S.snaps.forEach(x => { const o = oddIn(x, b); if (o) out.push({ lab: x.lab, t: x.t * 1000, odd: o }); });
    const m = odd(b);
    if (m && C) out.push({ lab: '5 h 30', t: C.made * 1000, odd: m });
    const c = K && K.find(r => r.id === b.id && Math.abs(r.ts - b.ts) < 3600000);
    if (c && c.co) out.push({ lab: '1 h avant', t: b.ts - 3600000, odd: c.co });
    // relevé horaire du téléphone / PC (programme Winamax, sans quota) : pari principal seulement (1N2 ou vainqueur)
    wxTrack(b).forEach(p => { if (!out.some(q => Math.abs(q.t - p.t) < 20 * 60000)) out.push(p); });
    return out.sort((x, y2) => x.t - y2.t);
  }
  const teamsOf = b => {
    const m = b.a && b.a.match;
    if (m && m.h && m.a) return [`${m.h.name || ''} ${m.h.short || ''}`, `${m.a.name || ''} ${m.a.short || ''}`];
    if (m && m.players && m.players.length === 2) return [m.players[0].name, m.players[1].name];
    const p = String(b.matchName || '').split(/\s+(?:-|–|vs\.?)\s+/i);
    return p.length === 2 ? p : null;
  };
  function wxTrack(b) {
    const s = b.settle, ev = programmeDirect && programmeDirect.ev;
    if (!s || !ev || !b.ts || !App.journee || !App.journee.pair) return [];
    const i3 = s.k === '1x2' && /^[1X2]$/.test(String(s.sel)) ? '1X2'.indexOf(String(s.sel)) : -1;
    const i2 = s.k === 'win' ? (s.who === 0 || s.who === 'h' ? 0 : 1) : -1;
    if (i3 < 0 && i2 < 0) return [];
    const T = teamsOf(b);
    if (!T) return [];
    for (const e of ev) {
      const oh = e.oh || (e.o && e.ot ? [[e.ot, e.o]] : null);
      if (!oh || Math.abs(e.t - b.ts) > 2 * 3600000) continue;
      const n = oh[0][1].length;
      if ((i3 >= 0 && n !== 3) || (i2 >= 0 && n !== 2)) continue;
      const pr = App.journee.pair(e, T[0], T[1]);
      if (!pr) continue;
      let i = i3 >= 0 ? i3 : i2;
      if (pr === 'envers') i = n - 1 - i;
      return oh.filter(([, o]) => o && o[i] > 1).map(([t, o]) => ({
        lab: new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h '), t: t * 1000, odd: o[i] }));
    }
    return [];
  }
  const meta = () => C ? { day: C.day, made: C.made, n: Object.keys(C.ids || {}).length, src: C.src } : null;
  function programme(day) {
    const matches = new Map();
    const direct = programmeDirect && programmeDirect.day === day ? programmeDirect.ev : [];
    const sportCodes = { 'Football': 'soccer', 'Basketball': 'basket', 'Hockey sur glace': 'hockey', 'Volley-ball': 'volley', 'Tennis': 'tennis', 'Handball': 'handball', 'Snooker': 'snooker', 'Rugby à XV': 'rugby' };
    const teams = e => [e.h, e.a].map(x => x.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()).sort().join('|');
    const directTimes = new Map();
    for (const e of direct) {
      const key = (sportCodes[e.s] || e.s) + '|' + teams(e);
      if (!directTimes.has(key)) directTimes.set(key, []);
      directTimes.get(key).push(e.t);
    }
    const add = e => {
      if (!e?.h || !e.a || !Number.isFinite(e.t)) return;
      const times = directTimes.get(e.s + '|' + teams(e));
      if (times?.some(ts => Math.abs(ts - e.t) <= 30 * 60000)) return;
      const key = JSON.stringify([e.s, e.h.trim().toLowerCase(), e.a.trim().toLowerCase(), e.t]);
      if (!matches.has(key)) matches.set(key, e);
    };
    if (C?.day === day) (C.ev || []).forEach(add);
    if (S?.day === day) (S.snaps || []).forEach(s => (s.programme || s.ev || []).forEach(add));
    return [...direct, ...matches.values()].sort((a, b) => a.t - b.t);
  }
  return { ready, load, info, odd, meta, factor, track, programme };
})();
