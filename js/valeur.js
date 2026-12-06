/* Cerveau, étages 1 et 6 (voir C:\Users\Vinc\ExportTelegram\CERVEAU_ANALYSTE.md et REGLES_WINAMAX.md).
   É1 : règle Winamax de chaque pari (ce qui est payé, ce qui est annulé).
   É6 : cote juste, cote minimum (marge d'erreur selon la fiabilité), avantage corrigé (× 0,6 : l'avantage affiché
        surestime toujours le vrai, constaté chez BSM/Dorado), badges. JAMAIS de filtre : un risque = un badge. */
App.valeur = (() => {
  // avantage réel ≈ 60 % de l'avantage affiché (bot BSM de Dorado : CLV +2,19 % pour des edges affichés de 2 à 5 %)
  let CORR = 0.6;
  /* É10 / phase 7 : calibrage automatique de ce facteur sur le journal « cote du matin / cote finale » (en-ligne/clv.json).
     Avantage affiché le matin = p × cote du matin − 1 ; avantage réel estimé = cote du matin / cote finale sans marge − 1
     (cote finale sans marge = cote finale / taux de retour Winamax appris). Facteur mesuré = réel / affiché, sur les
     paris où l'app voyait de la valeur. < 300 paris : 0,6 gardé (bruit) ; 300 à 1 000 : mélange progressif ; ≥ 1 000 : mesuré. */
  const CAL = { n: 0, est: null, used: 0.6, etat: 'défaut' };
  function calibrate(rec) {
    try {
      const rows = (rec || []).filter(r => r && r.p > 0 && r.mo > 1 && r.co > 1 && r.p * r.mo - 1 > 0 && r.p * r.mo - 1 < RED); // erreurs probables exclues
      CAL.n = rows.length;
      if (!rows.length) return CAL;
      const tr = k => (App.cotes && App.cotes.factor && App.cotes.factor('value', k)) || 0.92;
      const kOf = r => { try { return JSON.parse(String(r.id).split('|').slice(2).join('|')).k; } catch (e) { return '*'; } };
      let shown = 0, real = 0;
      rows.forEach(r => { shown += r.p * r.mo - 1; real += r.mo * tr(kOf(r)) / r.co - 1; });
      CAL.est = Math.max(0.1, Math.min(1, real / shown));
      const w = CAL.n < 300 ? 0 : Math.min(1, (CAL.n - 300) / 700);
      CORR = CAL.used = Math.round((0.6 + (CAL.est - 0.6) * w) * 1000) / 1000;
      CAL.etat = CAL.n < 300 ? 'bruit' : CAL.n < 1000 ? 'mélange' : 'mesuré';
    } catch (e) { /* calibrage indisponible : 0,6 */ }
    return CAL;
  }
  const ORANGE = 0.15, RED = 0.25; // alertes BSM 15-18 % = souvent des erreurs ; ≥ 25 % = erreur presque sûre
  // marge d'erreur de base par type de pari (plus le marché est fin ou incertain, plus elle est large)
  const ERR = { '1x2': .03, dc: .03, win: .03, tot: .035, team: .04, btts: .04, hcp: .04, set1: .04, nil: .05, ht1x2: .05,
    htot: .05, h1win: .05, h1tot: .05, nsets: .05, games: .05, ghcp: .05, setscore: .07, htft: .08, scorer: .08, cs: .10 };

  /* ---------- É1 : règles du Règlement des paris Winamax ---------- */
  function rule(b) {
    const k = b.settle && b.settle.k, sp = b.sport;
    if (sp === 'soccer') {
      if (k === 'scorer') return 'Buteur : temps réglementaire. Annulé (remboursé) s’il ne joue pas ; but contre son camp non compté.';
      return 'Temps réglementaire + arrêts de jeu (prolongation et tirs au but non comptés).';
    }
    if (sp === 'basket') {
      if (k === '1x2') return 'Résultat : temps réglementaire seulement (match nul possible).';
      if (k === 'h1win') return 'Vainqueur de la mi-temps : remboursé en cas d’égalité.';
      return 'Prolongation incluse.';
    }
    if (sp === 'tennis') {
      if (k === 'set1') return 'Payé dès que le 1er set est terminé, même si un joueur abandonne ensuite.';
      if (k === 'games') return 'Abandon : annulé si le seuil n’est pas encore dépassé (un « Moins de » n’est jamais gagné par abandon).';
      if (k === 'nsets') return 'Abandon : validé si le nombre de sets était déjà certain à la fin d’un set.';
      return 'Abandon ou disqualification : annulé (remboursé).';
    }
    if (sp === 'hockey') return k === 'win' ? 'Vainqueur : prolongation et tirs au but inclus.' : 'Temps réglementaire (60 min).';
    if (sp === 'handball' || sp === 'rugby') return k === 'win' ? 'Vainqueur : prolongation incluse.' : 'Temps réglementaire.';
    return '';
  }

  /* ---------- É6 : fiabilité (remplace la liquidité Pinnacle, introuvable gratuitement) ---------- */
  const lgCoef = id => { const c = (App.config.soccer || []).find(x => x.id === id); return c && c.coef != null ? c.coef : null; };
  function reliability(b, now = Date.now()) {
    const a = b.a || {}, why = [];
    let r = 55;
    const mk = !!a.market || a.analysisType === 'marche';
    if (mk) { r += 15; why.push('avis des bookmakers disponible'); } else why.push('pas d’avis des bookmakers');
    const c = b.ref && lgCoef(b.ref.lg);
    if (c != null) { const d = Math.max(-15, Math.min(15, (c - 0.75) * 60)); r += d; if (d >= 5) why.push('grand championnat'); else if (d <= -5) why.push('championnat secondaire'); }
    else if (b.ref && /nba|atp|wta/i.test(String(b.ref.lg || b.comp || ''))) { r += 8; why.push('circuit majeur'); }
    const h = (b.ts - now) / 3600000;
    if (h > 24) { r -= 8; why.push('ligne encore jeune (plus de 24 h)'); } else if (h >= 0 && h < 3) r += 5;
    if (typeof b.conf === 'number') r += (b.conf - 0.6) * 30;
    return { r: Math.round(Math.max(5, Math.min(95, r))), why };
  }
  /* tennis : backtest du 25/11/2026 sur 3 150 paris réglés (10-24/11) : bien calibré en moyenne (58,6 % prévus, 58,0 % réels) ;
     au-dessus de 75 % (387 paris) le meilleur facteur est ×0,98, sur la sélection (98 paris) ×0,95 -> compromis ×0,97 */
  const pAdj = b => b.sport === 'tennis' ? b.p * 0.97 : b.p;
  function marketP(b) {
    const m = b.a && b.a.market, s = b.settle;
    if (!m || m.p1 === undefined || !s) return null;
    if (s.k === '1x2') return s.sel === '1' ? m.p1 : s.sel === '2' ? m.p2 : m.pX;
    if (s.k === 'dc') return s.sel === '1X' ? m.p1 + m.pX : s.sel === 'X2' ? m.pX + m.p2 : m.p1 + m.p2;
    if (s.k === 'tot' && s.line === 2.5 && m.pO !== undefined) return s.side === 'o' ? m.pO : 1 - m.pO;
    return null;
  }

  /* Évaluation complète d'un pari. status : 'ok' (vraie cote) | 'estime' | 'absent' (pas proposé par Winamax) */
  // past = { odd } : évaluation d'un pari de l'historique avec la cote Winamax relevée ce jour-là (null = pas relevée)
  function evaluate(b, now = Date.now(), past = null) {
    if (!b || !b.settle || !(b.p > 0)) return null;
    const p = pAdj(b), fair = 1 / p, rel = reliability(b, now);
    const k = b.settle.k;
    const margin = (ERR[k] || 0.06) * (1 + (100 - rel.r) / 100) + (b.sport === 'tennis' ? 0.01 : 0);
    const minOdd = fair * (1 + margin);
    const info = past ? (past.odd ? { odd: past.odd } : null) : App.cotes.info(b), meta = past ? null : App.cotes.meta(), badges = [];
    let odd = null, status;
    if (info === false) status = 'absent';
    else if (info) { odd = info.odd; status = 'ok'; }
    else if (past) status = 'sans'; // historique : on ne réinvente pas une cote qui n'a pas été relevée
    else {
      const pm = marketP(b);
      if (pm) { odd = (App.cotes.factor('value', k) || 0.875) / pm; status = 'estime'; }
      else status = 'sans';
    }
    const out = { p, fair, minOdd, margin, rel: rel.r, relWhy: rel.why, rule: rule(b), status, odd, badges };
    if (status === 'absent') { badges.push({ c: 'grey', t: 'Pas sur Winamax' }); return out; }
    if (!odd) { badges.push({ c: 'info', t: `Prendre à partir de ${minOdd.toFixed(2).replace('.', ',')}` }); return out; }
    const raw = p * odd - 1, edge = raw > 0 ? raw * CORR : raw;
    Object.assign(out, { raw, edge, need: 1 / odd, value: edge > 0 && odd >= minOdd });
    if (status === 'estime') badges.push({ c: 'info', t: 'Cote estimée' });
    if (status === 'ok' && meta && meta.made && now / 1000 - meta.made > 14 * 3600) badges.push({ c: 'info', t: 'Cote ancienne' });
    if (raw >= RED) badges.push({ c: 'red', t: 'Erreur probable' });
    else if (raw >= ORANGE) badges.push({ c: 'orange', t: 'À vérifier' });
    return out;
  }
  const fmt = x => x.toFixed(2).replace('.', ',');
  // phrase claire pour l'infobulle et la fiche du pari
  function explain(v) {
    if (!v) return '';
    const parts = [`Cote juste ${fmt(v.fair)} · à prendre à partir de ${fmt(v.minOdd)} (marge d’erreur ${Math.round(v.margin * 100)} %, fiabilité ${v.rel}/100 : ${v.relWhy.join(', ')})`];
    if (v.odd) parts.push(`Winamax ${fmt(v.odd)}${v.status === 'estime' ? ' (estimée)' : ''} : il faut ${Math.round(v.need * 100)} % de réussite pour être gagnant, l’app estime ${Math.round(v.p * 100)} %`);
    const pc = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(1).replace('.', ',');
    if (v.edge !== undefined) parts.push(`Avantage ${pc(v.raw)} % affiché, ${pc(v.edge)} % réel estimé (× 0,6)`);
    if (v.rule) parts.push(`Règle Winamax : ${v.rule}`);
    return parts.join('\n');
  }
  /* É7 + É8 : niveau du pari et mise conseillée (seuils tirés des canaux, voir CERVEAU_ANALYSTE.md).
     Signaux indépendants = appuis chiffrés du match + prix au-dessus de la cote minimum + accord avec les bookmakers +
     données abondantes. Contre-signal = chaque risque chiffré du match. Le niveau CLASSE, il ne cache jamais rien. */
  const CAP = { Confiance: 0.04, Sélection: 0.02, 'Grosse cote': 0.0075, 'Value pure': 0.015 };
  function tennisTier(b) {
    if (b.sport !== 'tennis') return 1;
    const c = String(b.comp || '').toLowerCase();
    if ((App.config.slams || []).some(k => c.includes(k)) || /finals/.test(c)) return 1;
    if (/masters|1000/.test(c)) return 1;
    if (/500/.test(c)) return 0.75;
    return 0.5; // ATP / WTA 250 et autres petits tournois : plus de surprises (YOUENN)
  }
  function niveau(b, v) {
    v = v || evaluate(b);
    if (!v) return null;
    const f = App.deep && App.deep.facts ? App.deep.facts(b) : null;
    const appui = f ? f.appui.length : 0, risques = f ? f.risques.length : 0;
    const m = b.a && b.a.market, mp = m && b.a.p1 !== undefined ? Math.abs(m.p1 - b.a.p1) <= 0.03 : false;
    const signals = appui + (v.value ? 1 : 0) + (mp ? 1 : 0) + (b.conf >= 0.8 ? 1 : 0);
    let lv;
    const red = v.badges.some(x => x.c === 'red'), orange = v.badges.some(x => x.c === 'orange');
    if (v.status === 'absent') lv = 'Pas sur Winamax';
    else if (!v.odd) lv = 'Cote à vérifier';
    else if (red) lv = 'À vérifier'; // avantage ≥ 25 % : presque toujours une erreur de cote ou d'appariement -> aucune mise conseillée
    else if (!v.value) lv = 'Non recommandé';
    // il faut des faits PROPRES au match (appuis), pas seulement un bon prix : Confiance ≥ 3 appuis, Sélection ≥ 1
    else if (signals >= 5 && appui >= 3 && !risques) lv = 'Confiance';
    else if (signals >= 3 && appui >= 1 && risques <= 1) lv = 'Sélection';
    else if (v.odd >= 3 && signals >= 2) lv = 'Grosse cote';
    else lv = 'Value pure';
    // mise : Kelly 1/4 × fiabilité, plafonnée par niveau, × niveau du tournoi au tennis
    let stake = 0;
    if (CAP[lv] && v.odd > 1) {
      const kelly = Math.max(0, v.edge) / (v.odd - 1);
      stake = Math.min(CAP[lv], 0.25 * kelly * (v.rel / 100)) * tennisTier(b) * (orange ? 0.5 : 1); // 🟠 15-25 % : mise divisée par deux
    }
    return { lv, signals, appui, risques, stake, why: risques && f ? f.risques[0] : '' };
  }

  /* Historique : évaluation gardée au moment de l'analyse (bet.vb, depuis le 20/11) ou, pour les paris plus anciens,
     recalculée avec la cote Winamax relevée le matin (v.wx). Renvoie { v, again } ; again = recalculée après coup. */
  function ofHistory(h) {
    const b = h && h.bet; if (!b) return null;
    const wx = h.wx || (h.app && h.app.wx) || null, at = h.at || h.savedAt || (b.ts - 6 * 3600000);
    const v = evaluate(b, at, { odd: wx });
    if (!v) return null;
    const s = b.vb;
    if (s && s.min) { // valeurs figées au moment de l'analyse : elles priment
      Object.assign(v, { fair: s.fair || v.fair, minOdd: s.min, rel: s.rel ?? v.rel });
      if (s.odd && !wx) { v.odd = s.odd; v.raw = s.raw; v.edge = s.edge; v.need = 1 / s.odd; v.status = s.st; v.value = s.edge > 0 && s.odd >= s.min; }
      if (s.bd) v.badges = s.bd.map(t => ({ c: /Erreur/.test(t) ? 'red' : /vérifier/.test(t) ? 'orange' : /Pas sur/.test(t) ? 'grey' : 'info', t }));
    }
    if (v.odd && v.status !== 'estime') v.value = v.edge > 0 && v.odd >= v.minOdd;
    return { v, again: !(s && s.min) };
  }
  /* É9 : moment de prise. Suivi des cotes Winamax du jour (relevés 0 h 30 / 5 h 30 / 17 h / 1 h avant).
     - pari qui dépend de la compo (buteur, joueur) et coup d'envoi dans plus de 75 min : attendre la compo ;
     - cote qui baisse depuis le premier relevé (le marché va dans notre sens) : prendre maintenant ;
     - forte baisse juste après une actualité (absent) : attendre, sur-réaction possible ;
     - cote qui monte : méfiance (étude 06/12, 53 777 matchs : l'équipe gagne alors moins souvent que prévu).
     Un mouvement est une information, jamais un pari en soi. */
  function timing(b, v, now = Date.now()) {
    if (!b || !(b.ts > now)) return null;
    const k = b.settle && b.settle.k, mins = (b.ts - now) / 60000;
    if (['scorer', 'player'].includes(k) && mins > 75 && !b.lineup) return { t: 'wait', txt: 'Attendre la compo', why: 'pari qui dépend de la composition officielle (connue ~1 h avant)' };
    let tr = []; try { tr = App.cotes.track(b) || []; } catch (e) { tr = []; }
    if (tr.length < 2) return null;
    const first = tr[0].odd, last = tr[tr.length - 1].odd, ch = last / first - 1;
    const news = b.a && b.a.compo && b.a.compo.src === 'actu' && (b.a.compo.why || []).length;
    if (ch <= -0.08 && news) return { t: 'wait', txt: 'Attendre', why: `cote passée de ${first.toFixed(2)} à ${last.toFixed(2)} après une actualité : sur-réaction possible` };
    if (ch <= -0.03) return { t: 'now', txt: 'Prendre maintenant', why: `la cote baisse (${first.toFixed(2)} → ${last.toFixed(2)}) : le marché va dans le sens du pari` };
    if (ch >= 0.03) return { t: 'warn', txt: 'Méfiance', why: `la cote monte (${first.toFixed(2)} → ${last.toFixed(2)}) : le marché y croit moins ; sur 53 777 matchs, l’équipe gagne alors moins souvent que prévu` };
    return null;
  }
  return { evaluate, explain, rule, reliability, ofHistory, niveau, tennisTier, timing, calibrate, CAL, get CORR() { return CORR; }, ORANGE, RED };
})();
