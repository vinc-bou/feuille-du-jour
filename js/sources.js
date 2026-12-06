/* Sources complémentaires (relevées toutes les 3 h par outils/sources.py) affichées dans la fiche d'un pari ou d'un match :
   - le marché : cotes Pinnacle (bookmaker de référence) en probabilités sans marge, et Kalshi pour la Premier League ;
   - les absents du foot : Transfermarkt (blessés, valeur du joueur) et Sportsgambler (blessés et suspendus) ;
   - tennis : Elo Tennis Abstract (général et par surface) ; NHL : part des buts attendus (MoneyPuck) ; NFL : rapport de blessures (nflverse).
   OBSERVATION : rien ici ne change les chances calculées par l'app. Un bloc vide n'est pas affiché. */
App.sources = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NZ = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const STOP = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'as', 'sv', 'fk', 'sk', 'cd', 'ud', 'rc', 'club', 'de', 'la', 'le', 'the', 'and', 'city', 'united', 'utd', 'real', 'sporting', 'stade', 'olympique', 'women', 'w']);
  const toks = s => NZ(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w));
  const ALIAS = { psg: 'paris saint germain', 'man city': 'manchester city', 'man utd': 'manchester united', spurs: 'tottenham', inter: 'internazionale', 'bayern munich': 'bayern munchen', 'bayern munchen': 'bayern munchen', 'stade rennais fc': 'rennes', 'stade rennais': 'rennes', 'olympique lyonnais': 'lyon', 'olympique de marseille': 'marseille', 'paris saint germain': 'paris saint germain',
    'sporting cp': 'sporting lisbonne', 'sporting lisbon': 'sporting lisbonne', 'sporting clube de portugal': 'sporting lisbonne' };
  // qualificatifs qui distinguent deux clubs d'une même ville (ignorés dans toks) : « Real Madrid » n'est pas « Atlético Madrid »,
  // « Manchester City » n'est pas « Manchester United ». Refus seulement si les DEUX noms en ont un et qu'ils diffèrent
  // (« Leicester City » = « Leicester », « Real Betis » = « Betis »).
  const QUAL = { real: 'real', atletico: 'atletico', athletic: 'athletic', city: 'city', united: 'united', utd: 'united', sporting: 'sporting', racing: 'racing' };
  const quals = s => new Set(NZ(ALIAS[NZ(s)] || s).split(' ').map(w => QUAL[w]).filter(Boolean));
  const qualOk = (a, b) => { const A = quals(a), B = quals(b); return !A.size || !B.size || [...A].some(x => B.has(x)); };
  const same = (a, b) => { // au moins un vrai mot en commun (ou un début commun de 5 lettres)
    if (!qualOk(a, b)) return false;
    const A = toks(ALIAS[NZ(a)] || a), B = toks(ALIAS[NZ(b)] || b);
    return A.some(x => B.some(y => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y.slice(0, 5)) || y.startsWith(x.slice(0, 5))))));
  };
  // pour les absents : tous les mots distinctifs doivent concorder (« Slavia Sofia » n'est pas « Slavia Prague »)
  const strict = (a, b) => {
    const res = x => /\b(ii|b|jong|univ\w*|university|u1\d|u2\d|w|women|reserves?|youth)\b/.test(NZ(x)); if (res(a) !== res(b)) return false; // équipe réserve ou féminine : jamais l'équipe première
    if (!qualOk(a, b)) return false;
    const A = toks(ALIAS[NZ(a)] || a), B = toks(ALIAS[NZ(b)] || b); if (!A.length || !B.length) return false;
    const hit = x => B.some(y => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y.slice(0, 5)) || y.startsWith(x.slice(0, 5)))));
    return A.filter(hit).length >= Math.min(A.length, B.length, 2);
  };
  const pc = p => Math.round(p * 100) + ' %';
  const n2 = x => (+x).toFixed(2).replace('.', ',');
  const files = {};
  const load = f => { const m = files[f]; if (m && Date.now() - m.t < 15 * 60e3) return m.p; files[f] = { t: Date.now(), p: fetch(`en-ligne/${f}.json`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) }; return files[f].p; };

  const SPORT = { soccer: 'soccer', tennis: 'tennis', basket: 'basket', hockey: 'hockey', handball: 'handball', volley: 'volley', darts: 'darts', snooker: 'snooker', rugby: 'rugby', nfl: 'nfl', ncaa: 'nfl' };
  function sides(a) {
    const m = a && a.match; if (!m) return null;
    if (m.h && m.a) return [m.h.name || m.h.short, m.a.name || m.a.short, m.h, m.a];
    if (m.players && m.players.length === 2) return [m.players[0].name, m.players[1].name, m.players[0], m.players[1]];
    return null;
  }
  async function pinnacle(a) {
    const D = await load('marche'), s = sides(a); if (!D || !s) return null;
    const sp = SPORT[a.sport], ts = a.match.ts;
    const c = (D.ev || []).filter(e => e.sp === sp && Math.abs(e.t - ts) < 3 * 3600e3);
    const direct = c.find(e => same(e.h, s[0]) && same(e.a, s[1]));
    if (direct) return { e: direct, inv: false };
    const inv = c.find(e => same(e.h, s[1]) && same(e.a, s[0]));
    return inv ? { e: inv, inv: true } : null;
  }
  async function kalshi(a) {
    const D = await load('marche'), s = sides(a); if (!D || !s || a.sport !== 'soccer') return null;
    return (D.kalshi || []).find(k => { const n = Object.keys(k.issues); return n.some(x => same(x, s[0])) && n.some(x => same(x, s[1])); }) || null;
  }
  async function absents(a) {
    if (a.sport !== 'soccer') return null;
    const [D0, TMf] = await Promise.all([load('blesses'), load('blesses-tm')]), s = sides(a); if ((!D0 && !TMf) || !s) return null;
    const D = { ...(D0 || {}), tm: (TMf && TMf.tm) || [] };
    const pour = nom => {
      const out = new Map();
      (D.tm || []).filter(x => strict(x.eq, nom)).forEach(x => out.set(NZ(x.j), { j: x.j, etat: 'blessé', quoi: x.quoi, retour: x.retour, val: x.val, poste: x.poste, src: 'Transfermarkt' }));
      (D.sg || []).filter(x => strict(x.eq, nom)).forEach(x => {
        const k = [...out.keys()].find(k => k.split(' ').pop() === NZ(x.j).split(' ').pop());
        if (k) { const o = out.get(k); if (x.etat !== 'blessé') o.etat = x.etat; if (x.retour && !o.retour) o.retour = x.retour; o.src += ' + Sportsgambler'; }
        else out.set(NZ(x.j), { j: x.j, etat: x.etat, quoi: x.quoi, retour: x.retour, poste: x.poste, matchs: x.matchs, src: 'Sportsgambler' });
      });
      return [...out.values()];
    };
    return [[s[0], pour(s[0])], [s[1], pour(s[1])]];
  }
  async function tennis(a) {
    if (a.sport !== 'tennis') return null;
    const D = await load('tennis-ta'), s = sides(a); if (!D || !s) return null;
    const all = [...(D.atp || []), ...(D.wta || [])];
    const find = n => { const t = NZ(n).split(' '); return all.find(p => { const q = NZ(p.n).split(' '); return q[q.length - 1] === t[t.length - 1] && (q[0][0] === t[0][0] || t.length === 1); }); };
    const p1 = find(s[0]), p2 = find(s[1]); if (!p1 || !p2) return null;
    const surf = String((a.match && (a.match.surface || a.match.court)) || '').toLowerCase();
    const k = /clay|terre/.test(surf) ? 'terre' : /grass|gazon/.test(surf) ? 'gazon' : /hard|dur/.test(surf) ? 'dur' : 'elo';
    const e1 = p1[k] || p1.elo, e2 = p2[k] || p2.elo;
    return { p1, p2, k, prob: 1 / (1 + Math.pow(10, (e2 - e1) / 400)) };
  }
  const MP = { TB: 'TBL', NJ: 'NJD', SJ: 'SJS', LA: 'LAK', UTAH: 'UTA' };
  async function hockey(a) {
    if (a.sport !== 'hockey') return null;
    const D = await load('moneypuck'), s = sides(a); if (!D || !s) return null;
    const ab = t => { const x = String((t && (t.abbr || t.abbrev || t.short)) || '').toUpperCase(); return D.eq[MP[x] || x] ? (MP[x] || x) : null; };
    const h = ab(s[2]), w = ab(s[3]); return h && w ? { h: D.eq[h], a: D.eq[w], hn: s[0], an: s[1] } : null;
  }
  const NFL = { WSH: 'WAS', LAR: 'LA' };
  async function nfl(a) {
    if (!['nfl', 'ncaa'].includes(a.sport)) return null;
    const D = await load('blesses'), s = sides(a); if (!D || !s || !(D.nfl || []).length) return null;
    const ab = t => { const x = String((t && (t.abbr || t.abbrev)) || '').toUpperCase(); return NFL[x] || x; };
    return [[s[0], D.nfl.filter(x => x.eq === ab(s[2]))], [s[1], D.nfl.filter(x => x.eq === ab(s[3]))]].filter(x => x[1].length);
  }

  /* ---------- Absents pour le CALCUL (js/compo.js) ----------
     Un enregistrement au format des compos : joueurs absents ou incertains de chaque équipe, avec leur part des buts
     (buteurs connus de l'analyse, ou Fantasy Premier League), leur poste et leur part de titularisations. */
  let fplP = null;
  const fpl = () => fplP || (fplP = fetch('/api/fpl', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null));
  const FPLN = { 'man city': 'manchester city', 'man utd': 'manchester united', spurs: 'tottenham', "nott'm forest": 'nottingham forest' };
  const POS = p => { const x = NZ(p); return /^g$|gard|goal/.test(x) ? 'G' : /^d$|defen|arriere|back/.test(x) ? 'D' : /^m$|milieu|mid/.test(x) ? 'M' : /^(f|a)$|ailier|avant|attaq|forw|wing|striker/.test(x) ? 'F' : ''; };
  async function recBlessures(a) {
    if (!a || a.sport !== 'soccer' || !a.match || !a.match.h) return null;
    const [A, F, D0] = await Promise.all([absents(a), fpl(), load('blesses')]);
    const side = (k, team, list) => {
      const out = [];
      const sc = (a.scorers || []).filter(x => x.team === team.short);
      const sgTeam = ((D0 && D0.sg) || []).filter(x => strict(x.eq, team.name));
      const maxM = Math.max(1, ...sgTeam.map(x => +x.matchs || 0));
      const shareOf = n => { const t = NZ(n).split(' ').pop(); const s = sc.find(x => NZ(x.name).split(' ').pop() === t); return s ? +s.share || 0 : 0; };
      (list || []).forEach(x => {
        const st = /incertain/.test(x.etat) ? 'Incertain' : 'Absent';
        out.push({ pn: x.j, st, share: shareOf(x.j), pos: POS(x.poste), start: x.matchs && +x.matchs ? Math.min(1, +x.matchs / maxM) : null, raison: x.quoi || '' });
      });
      // Premier League : état officiel (Fantasy Premier League), avec buts et titularisations de la saison
      if (F && F.teams && F.elements) {
        const n = NZ(team.name).replace(/\b(fc|afc|hotspur|and|albion|wanderers)\b/g, ' ').replace(/\s+/g, ' ').trim();
        const T = F.teams.find(t => { const f = NZ(FPLN[t.name.toLowerCase()] || t.name); return f === n || n.startsWith(f + ' ') || f.startsWith(n + ' '); });
        if (T) {
          const mates = F.elements.filter(p => p.team === T.id), tg = Math.max(1, mates.reduce((s, p) => s + (p.goals_scored || 0), 0)), ms = Math.max(1, ...mates.map(p => p.starts || 0));
          mates.filter(p => ['i', 's', 'd'].includes(p.status) && !(p.status === 'd' && (p.chance_of_playing_next_round || 0) >= 75)).forEach(p => {
            const nm = `${p.first_name} ${p.second_name}`, dup = out.find(o => NZ(o.pn).split(' ').pop() === NZ(p.second_name).split(' ').pop());
            const rec = { pn: p.web_name, st: p.status === 'd' ? 'Incertain' : 'Absent', share: (p.goals_scored || 0) / tg || shareOf(nm), pos: { 1: 'G', 2: 'D', 3: 'M', 4: 'F' }[p.element_type], start: (p.starts || 0) / ms, raison: p.news || '' };
            if (dup) Object.assign(dup, rec); else out.push(rec);
          });
        }
      }
      // seuls comptent les joueurs qui pèsent : buteurs ou titulaires habituels
      return { team: team.short, out: out.filter(o => o.share > 0.005 || (o.pos && o.start >= 0.4)) };
    };
    const L = new Map((A || []).map(([n, l]) => [n, l]));
    const s = sides(a);
    const h = side('h', a.match.h, L.get(s[0])), w = side('a', a.match.a, L.get(s[1]));
    if (!h.out.length && !w.out.length) return null;
    return { match_id: a.match.id, match: `${a.match.h.short} - ${a.match.a.short}`, kickoff: Math.round(a.match.ts / 1000), at: Math.round(((D0 && D0.made) || Date.now() / 1000)), src: 'blessures', sides: { h, a: w } };
  }

  async function html(a, b) {
    if (!a || !a.match) return '';
    const [P, K, A, T, H, N] = await Promise.all([pinnacle(a), kalshi(a), absents(a), tennis(a), hockey(a), nfl(a)].map(p => p.catch(() => null)));
    const s = sides(a), parts = [];
    if (P) {
      const e = P.e, ml = e.ml, inv = P.inv;
      const hP = inv ? ml.a : ml.h, aP = inv ? ml.h : ml.a, hC = inv ? e.c.a : e.c.h, aC = inv ? e.c.h : e.c.a;
      let t = `<b>${esc(s[0])}</b> ${pc(hP)} <span class="muted">(${n2(hC)})</span>${ml.d != null ? ` · nul ${pc(ml.d)} <span class="muted">(${n2(e.c.d)})</span>` : ''} · <b>${esc(s[1])}</b> ${pc(aP)} <span class="muted">(${n2(aC)})</span>`;
      if (e.tot && e.tot.l != null) t += `<br>Total : plus de ${String(e.tot.l).replace('.', ',')} ${pc(e.tot.o)}, moins ${pc(1 - e.tot.o)}`;
      if (b && b.p) t += `<br><span class="muted">L’app donne à son pari « ${esc(App.fr ? App.fr.label(b.label) : b.label)} » ${pc(b.p)}.</span>`;
      parts.push(`<p class="why"><b>Le marché (Pinnacle, sans sa marge)</b><br>${t}</p>`);
    }
    if (K) parts.push(`<p class="why"><b>Kalshi (marché de prédiction)</b> : ${Object.entries(K.issues).map(([n, p]) => `${esc(n === 'Tie' ? 'nul' : n)} ${pc(p)}`).join(' · ')}</p>`);
    if (T) parts.push(`<p class="why"><b>Elo Tennis Abstract</b>${T.k !== 'elo' ? ` (${T.k})` : ''} : ${esc(T.p1.n)} ${Math.round(T.p1[T.k] || T.p1.elo)} · ${esc(T.p2.n)} ${Math.round(T.p2[T.k] || T.p2.elo)} → ${esc(s[0])} gagne ${pc(T.prob)} du temps selon ce classement.</p>`);
    if (H) parts.push(`<p class="why"><b>Buts attendus (MoneyPuck, saison)</b> : ${esc(H.hn)} ${pc(H.h.xg)} des xG de ses matchs · ${esc(H.an)} ${pc(H.a.xg)} <span class="muted">(50 % = équilibré)</span></p>`);
    if (A && A.some(x => x[1].length)) {
      const row = x => `<tr><td>${esc(x.j)}${x.poste ? ` <span class="muted">${esc(x.poste)}</span>` : ''}</td><td>${esc(x.etat)}</td><td class="muted" style="white-space:normal">${esc(x.quoi || '')}${x.retour ? ` · retour ${esc(x.retour)}` : ''}${x.val ? ` · ${esc(x.val)}` : ''}</td></tr>`;
      parts.push(`<div class="why"><b>Absents signalés</b> <span class="muted">(Transfermarkt, Sportsgambler)</span>${A.map(([n, l]) => `<div style="margin-top:6px">${esc(n)} : ${l.length ? `${l.length}` : 'aucun signalé'}</div>${l.length ? `<table class="mini">${l.slice(0, 10).map(row).join('')}</table>` : ''}`).join('')}</div>`);
    }
    if (N && N.length) parts.push(`<div class="why"><b>Rapport de blessures NFL</b>${N.map(([n, l]) => `<div style="margin-top:6px">${esc(n)}</div><table class="mini">${l.slice(0, 10).map(x => `<tr><td>${esc(x.j)} <span class="muted">${esc(x.poste)}</span></td><td>${esc(x.etat)}</td><td class="muted">${esc(x.quoi)}</td></tr>`).join('')}</table>`).join('')}</div>`);
    if (!parts.length) return '';
    return `<section class="srcbox"><div class="shl">Autres sources</div>${parts.join('')}<p class="muted" style="font-size:12px">Relevé toutes les 3 h. En observation : ces informations ne changent pas les chances calculées par l’app.</p></section>`;
  }

  // remplit les emplacements [data-src-bet] (fiche d'un pari) et [data-src-match] (fiche d'un match) dès qu'ils apparaissent
  async function fill(el) {
    if (el.dataset.srcDone) return; el.dataset.srcDone = '1';
    const r = App.ui.result && App.ui.result(); if (!r) return;
    let a = null, b = null;
    if (el.dataset.srcBet) { b = [...r.top, ...(r.all || [])].find(x => x.id === el.dataset.srcBet); a = b && b.a; }
    else a = (r.analyses || []).find(x => String(x.match.id) === el.dataset.srcMatch);
    const h = await html(a, b).catch(e => { console.warn('sources', e); return ''; });
    if (el.isConnected) el.innerHTML = h;
  }
  new MutationObserver(() => document.querySelectorAll('[data-src-bet]:not([data-src-done]), [data-src-match]:not([data-src-done])').forEach(fill)).observe(document.body, { childList: true, subtree: true });
  return { html, load, recBlessures };
})();
