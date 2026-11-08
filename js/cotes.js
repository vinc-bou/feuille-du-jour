/* Vraies cotes Winamax du jour (en-ligne/cotes.json), relevées vers 5 h 30 par des API de cotes
   (PulseScore, The Odds API) — jamais en lisant winamax.fr. cotes_api.py relie chaque match de l'analyse à sa cote. */
App.cotes = (() => {
  let C = null, F = null;
  // facteurs de marge appris (en-ligne/marge.json, 30 jours de vraies cotes) : cote Winamax ≈ cote juste × facteur
  fetch('en-ligne/marge.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { F = j && j.fac; }).catch(() => {});
  const factor = (kind, k) => { const g = F && F[kind]; const x = g && (g[k] || g['*']); return x ? x.f : null; };
  const load = () => fetch('en-ligne/cotes.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
    .then(j => { const ch = JSON.stringify(j && [j.made, j.ids]) !== JSON.stringify(C && [C.made, C.ids]); C = j; return ch; })
    .catch(() => false);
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
  const meta = () => C ? { day: C.day, made: C.made, n: Object.keys(C.ids || {}).length, src: C.src } : null;
  return { ready, load, info, odd, meta, factor };
})();
