/* Avis PROPRE de l'app pour les petits championnats (hockey, handball, volley, basket) analysés « par le marché » :
   notes Elo des équipes (teams_elo.py, chaque nuit -> en-ligne/<sport>-elo.json, résultats Flashscore). On n'enlève et ne remplace
   rien : la chance affichée reste celle des bookmakers ; l'avis de l'app est AJOUTÉ dans l'analyse, et un écart d'au moins
   12 points est signalé (« L'app voit autrement ») — c'est là que Winamax peut s'être trompé.
   Test 01/12/2026 sur les matchs récents mis de côté (log-loss, hasard 0,693) : hockey 0,638, handball 0,517, volley 0,526, basket 0,565. */
App.avisApp = (() => {
  const KEY = { hockey: 'hockey', handball: 'handball', volleyball: 'volley', basketball: 'basket' };
  const files = {};
  const load = async k => { if (k in files) return files[k]; try { const r = await fetch(`en-ligne/${k}-elo.json`, { cache: 'no-store' }); files[k] = r.ok ? await r.json() : null; } catch (e) { files[k] = null; } return files[k]; };
  const N = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set(['fc', 'hc', 'bc', 'vc', 'hk', 'sk', 'club', 'de', 'the', 'and', 'cf', 'ac', 'sc', 'us', 'as', 'ks', 'bk', 'if']);
  const toks = s => N(s).split(' ').filter(w => w.length >= 2 && !STOP.has(w));
  // nom API-Sports -> nom Flashscore : identique, sinon le plus de mots communs (sans ambiguïté)
  function find(E, name) {
    if (!E || !E.teams) return null;
    if (!E._idx) { E._idx = new Map(); Object.keys(E.teams).forEach(t => E._idx.set(N(t), t)); }
    const ex = E._idx.get(N(name)); if (ex) return ex;
    const a = toks(name); if (!a.length) return null;
    const fem = /\bw\b|women|fem/i.test(name);
    let best = null, bs = 0, second = 0;
    for (const [n, t] of E._idx) {
      if (fem !== /\bw\b|women|fem/.test(n)) continue;
      const b = n.split(' ').filter(w => w.length >= 2 && !STOP.has(w)); if (!b.length) continue;
      const c = a.filter(w => b.includes(w) || b.some(x => x.length >= 5 && w.length >= 5 && x.slice(0, 5) === w.slice(0, 5))).length;
      const s = c / Math.max(a.length, b.length);
      if (s > bs) { second = bs; bs = s; best = t; } else if (s > second) second = s;
    }
    return bs >= 0.5 && bs > second ? best : null;
  }
  async function annotate(analyses) {
    let n = 0;
    for (const a of analyses) {
      const k = KEY[a.match && a.match.apiSport]; if (!k || a.analysisType !== 'marche') continue;
      const E = await load(k), th = find(E, a.match.h.name), ta = find(E, a.match.a.name);
      if (!th || !ta) continue;
      const H = E.teams[th], A = E.teams[ta]; if (H[1] < 8 || A[1] < 8) continue;
      const p = 1 / (1 + 10 ** (-(H[0] + E.hfa - A[0]) / 400)); // domicile gagne (nul compté à moitié)
      const g = a.bets.find(b => b.settle && ((b.settle.k === 'win' && b.settle.who === 'h') || (b.settle.k === '1x2' && b.settle.sel === '1')));
      const gx = a.bets.find(b => b.settle && b.settle.k === '1x2' && b.settle.sel === 'X');
      // chance « bookmakers » sur la même échelle (nul compté à moitié) : paris du match, sinon résumé gardé dans l'analyse
      const pm = g ? g.p + (gx ? gx.p / 2 : 0) : a.p1 != null ? a.p1 + (a.pX || 0) / 2 : a.fav && a.fav.pWin ? (a.fav.side === 'h' ? a.fav.pWin : 1 - a.fav.pWin) : null;
      const hn = a.match.h.short || a.match.h.name;
      a.avis = { p, pm, ecart: pm == null ? null : p - pm };
      a.factors = [...(a.factors || []), `Avis de l'app (notes Elo, ${H[1]} et ${A[1]} matchs vus) : ${hn} ${Math.round(p * 100)} %${pm != null ? ` · bookmakers ${Math.round(pm * 100)} %` : ''}${pm != null && Math.abs(p - pm) >= 0.12 ? ` — l'app voit ${p > pm ? 'plus' : 'moins'} de chances pour ${hn} : à regarder de près sur Winamax` : ''}.`];
      if (pm != null && Math.abs(p - pm) >= 0.12) a.tags = [...(a.tags || []), "L'app voit autrement"];
      n++;
    }
    return n;
  }
  return { annotate };
})();
