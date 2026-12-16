/* Lecture d'une capture d'écran de pari : carte Winamax « SIMPLE… GAGNÉ » partagée depuis l'appli, ou message de canal.
   Le texte est lu DANS LE NAVIGATEUR (tesseract.js, chargé à la demande depuis jsDelivr, version fixée) : l'image n'est
   envoyée à aucun serveur. Les cartes Winamax ont un décor chargé (billets, personnage) : on ne lit pas l'image entière
   mais ses ZONES UTILES (cote en haut à gauche, bandeau GAGNÉ/PERDU, bloc noir du bas avec le match, le marché et la cote).
   Le texte lu pré-remplit le champ « Mon prono » : l'utilisateur vérifie et corrige avant d'ajouter. */
App.ocr = (() => {
  const VER = '5.1.1';
  let lib = null;
  function load() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return lib || (lib = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = `https://cdn.jsdelivr.net/npm/tesseract.js@${VER}/dist/tesseract.min.js`;
      s.onload = () => res(window.Tesseract);
      s.onerror = () => { lib = null; rej(new Error('lecteur de capture indisponible (réseau)')); };
      document.head.appendChild(s);
    }));
  }
  function loadImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image illisible')); };
      im.src = url;
    });
  }
  // zone de l'image (fractions) -> canvas agrandi, en niveaux de gris, texte sombre sur fond clair
  // mode « blanc » : on ne garde que le texte BLANC/CLAIR (carte Winamax : texte blanc sur fond noir ou sur pastille verte)
  function crop(im, x0, y0, x1, y1, scale = 2, blanc = false) {
    const sx = Math.round(im.width * x0), sy = Math.round(im.height * y0), sw = Math.round(im.width * (x1 - x0)), sh = Math.round(im.height * (y1 - y0));
    const k = Math.min(scale, 2600 / Math.max(sw, 1));
    const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    const g = c.getContext('2d'); g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data; let sum = 0;
    if (blanc) { // clair partout (R, V et B hauts) = texte -> noir sur fond blanc ; le reste (noir, vert, décor) = fond
      for (let i = 0; i < p.length; i += 4) { const m = Math.min(p[i], p[i + 1], p[i + 2]), v = m > 150 ? 0 : 255; p[i] = p[i + 1] = p[i + 2] = v; }
      g.putImageData(d, 0, 0); return c;
    }
    for (let i = 0; i < p.length; i += 4) { const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = l; sum += l; }
    const dark = sum / (p.length / 4) < 120; // fond sombre (texte clair) : on inverse
    for (let i = 0; i < p.length; i += 4) { let l = dark ? 255 - p[i] : p[i]; l = l < 110 ? 0 : l > 170 ? 255 : (l - 110) * 255 / 60; p[i] = p[i + 1] = p[i + 2] = l; }
    g.putImageData(d, 0, 0);
    return c;
  }
  const ln = t => String(t || '').split(/\r?\n/).map(l => l.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(l => l.length >= 2);
  const num = s => { const m = String(s || '').match(/(\d{1,2})\s*[.,]\s*(\d{2})(?!\d)/); return m ? `${m[1]}.${m[2]}` : null; };
  const titre = s => s.toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (a, b, c) => b + c.toUpperCase());

  /* « Nombre de buts : Moins de 3 » -> « -2,5 buts » (Winamax : moins de N = au plus N-1 ; plus de N = au moins N+1) */
  function marche(label, sel, match) {
    const L = label.toLowerCase(), S = sel.toLowerCase();
    const n = (S.match(/(\d+(?:[.,]\d)?)/) || [])[1];
    if (/buts?|points?|corners?|cartons?/.test(L) && n && /(moins|plus)/.test(S)) {
      const unit = /point/.test(L) ? 'points' : /corner/.test(L) ? 'corners' : /carton/.test(L) ? 'cartons' : 'buts';
      const v = parseFloat(n.replace(',', '.')), line = Number.isInteger(v) ? (/moins/.test(S) ? v - 0.5 : v + 0.5) : v;
      return `${/moins/.test(S) ? '-' : '+'}${String(line).replace('.', ',')} ${unit}`;
    }
    if (/r[ée]sultat|vainqueur|1n2|issue/.test(L)) return /nul/.test(S) ? 'match nul' : `${titre(sel)} gagne`;
    if (/chance/.test(L)) return sel.replace(/\s+/g, ' ');
    if (/deux [ée]quipes marquent|btts/.test(L)) return /non/.test(S) ? 'les deux équipes ne marquent pas' : 'les deux équipes marquent';
    return `${label} ${sel}`.trim();
  }

  // carte Winamax : bloc du bas = match / date / marché : sélection / cote
  function carte(blocBas, haut, bandeau) {
    const L = ln(blocBas);
    const mi = L.findIndex(l => /\S\s+[-–—]\s+\S/.test(l) && /[A-Za-zÀ-ÿ]{3}/.test(l) && !/\d{2}\/\d{2}\/\d{4}/.test(l));
    if (mi < 0) return null;
    // on retire les caractères parasites de début de ligne (icône de ballon lue comme « 4 », « Q »…)
    const matchName = L[mi].replace(/^([^A-Za-zÀ-ÿ]+|\S\s+)+/, '').replace(/\s*[-–—]\s*/, ' - ');
    const dm = L.map(l => l.match(/(\d{2})\/(\d{2})\/(\d{4})/)).find(Boolean);
    const mk = L.slice(mi + 1).find(l => /[:：]/.test(l));
    let label = '', sel = '';
    if (mk) { const i = mk.search(/[:：]/); label = mk.slice(0, i).trim(); sel = mk.slice(i + 1).trim(); }
    const odd = num(ln(haut).join(' ')) || [...L].reverse().map(num).find(Boolean) || null;
    const res = /gagn|rentr/i.test(bandeau) ? 'won' : /perdu|rat[ée]/i.test(bandeau) ? 'lost' : /annul|rembours/i.test(bandeau) ? 'void' : null;
    const sport = /buts|r[ée]sultat|double chance|deux [ée]quipes/i.test(label) ? '' : '';
    const pari = label ? marche(label, sel, matchName) : '';
    return { kind: 'carte', text: `${titre(matchName)}${pari ? ' ' + pari : ''}`.trim(), odd, date: dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : null, res, sport };
  }

  // texte brut quelconque (message de canal, autre ticket) : lignes lisibles + première cote vraisemblable
  const SKIP = /^(mise|gain|gains|paris? simple|ticket|cote totale|total|mon pari|valider|partager|copier|joue|jou[ée] le|r[ée]f|id\b|num[ée]ro|statut|en cours|termin[ée]|winamax|accueil|mes paris|parier|connexion|solde)/i;
  const AMOUNT = /^[\s\d.,]+\s*(€|eur|euros?)?\s*$/i;
  function brut(raw) {
    const lines = ln(raw).filter(l => l.length >= 3);
    let odd = null;
    for (const l of lines) { const m = l.match(/cote\s*:?\s*(\d{1,2}[.,]\d{1,2})/i); if (m) { odd = m[1]; break; } }
    if (!odd) for (const l of lines) { if (/mise|gain|€/i.test(l)) continue; const m = l.match(/(?<![\d.,])(\d{1,2}[.,]\d{2})(?!\d|\s*€)/); if (m) { odd = m[1]; break; } }
    const keep = lines.filter(l => !SKIP.test(l) && !AMOUNT.test(l) && /[a-zà-ÿ]{3,}/i.test(l)).slice(0, 6);
    return { text: keep.join('\n'), odd: odd ? odd.replace(',', '.') : null, date: null, res: null };
  }

  /* Ticket COMBINÉ : une suite de blocs « MATCH / date / marché : sélection / cote ». -> null s'il y a moins de 2 matchs.
     « complet » : le produit des cotes lues retombe sur la cote totale du ticket (sinon des matchs ont été mal lus). */
  function combine(raw, haut, colonne = '') {
    const L = ln(raw), legs = [];
    const isMatch = l => /\S\s+[-–—]\s+\S/.test(l) && /[A-Za-zÀ-ÿ]{3}/.test(l) && !/\d{2}\/\d{2}\/\d{4}/.test(l) && !/[:：]/.test(l);
    let cur = null, entete = [];
    for (const l of L) {
      if (isMatch(l)) {
        cur = { match: titre(l.replace(/^([^A-Za-zÀ-ÿ]+|\S\s+)+/, '').replace(/\s+\d{1,2}[.,]\d{2}\s*$/, '').replace(/\s+[-–—]\s+/, ' - ')), date: null, label: '', sel: '', odd: null };
        legs.push(cur); continue;
      }
      if (!cur) { entete.push(l); continue; }
      const dm = l.match(/(\d{2})\/(\d{2})\/(\d{4})/);
      if (dm) { cur.date = `${dm[3]}-${dm[2]}-${dm[1]}`; continue; }
      const odd = num(l), mk = l.match(/^(.*?)[:：](.*)$/);
      if (mk && !cur.sel) { cur.label = mk[1].replace(/^[^A-Za-zÀ-ÿ]+(\S\s+)?/, '').trim(); cur.sel = mk[2].replace(/\s*\d{1,2}[.,]\d{2}\s*$/, '').trim(); }
      if (odd && !cur.odd && +odd >= 1.01) cur.odd = +odd;
    }
    const ok = legs.filter(x => x.sel && x.date); // un ticket date chaque match (un message de canal, non)
    if (ok.length < 2) return null;
    const col = ln(colonne).map(num).filter(x => +x >= 1.01).map(Number);
    if (col.length === ok.length) ok.forEach((x, i) => { x.odd = x.odd || col[i]; });
    ok.forEach(x => { x.pari = marche(x.label, x.sel, x.match); });
    const prod = ok.reduce((m, x) => m * (x.odd || 0), 1);
    const tete = [...entete, ...ln(haut)].map(l => (l.match(/(\d{1,4})\s*[.,]\s*(\d{2})(?!\d)/) || []).slice(1, 3).join('.')).filter(x => +x > 1.01).map(Number);
    const total = tete.find(x => prod && Math.abs(prod / x - 1) <= 0.05) || tete[0] || (prod ? Math.round(prod * 100) / 100 : null);
    const complet = !!(prod && total && Math.abs(prod / total - 1) <= 0.05);
    return { kind: 'combine', legs: ok, complet, text: `Combiné de ${ok.length} matchs : ${ok.map(x => x.sel).join(', ')}`, odd: total ? String(total) : null, date: ok.map(x => x.date).filter(Boolean).sort()[0] || null, res: null, sport: '' };
  }

  /* COUPON Winamax pas encore validé (onglets « Simple / Combiné (N) », « Gains potentiels », « Parier X € ») :
     par match « Équipe A - Équipe B » puis « Marché - Sélection  cote » (la sélection peut passer à la ligne). Pas de date. */
  const isCoupon = raw => /gains\s+potentiels|parier\s+\d|combin[ée]\s*\(\d|all[\s-]?in/i.test(raw);
  function coupon(raw) {
    let L = ln(raw);
    const deb = L.findIndex(l => /\bsimple\b.*combin|combin[ée]\s*\(\d/i.test(l));
    if (deb >= 0) L = L.slice(deb + 1);
    const fin = L.findIndex(l => /gains\s+potentiels|parier\s+\d|all[\s-]?in/i.test(l));
    const corps = fin >= 0 ? L.slice(0, fin) : L, pied = fin >= 0 ? L.slice(Math.max(0, fin - 3), fin + 1) : [];
    const COTE = /\s*(\d{1,2}\s*[.,]\s*\d{2})\s*$/, net = l => l.replace(/^([^A-Za-zÀ-ÿ]+|\S\s+(?=[A-ZÀ-Ý]))+/, '').replace(/\s+[x×✕X]\s*$/, '').trim();
    // ligne de pari = « Marché - Sélection » suivie de sa cote (ou marché connu) ; ligne de match = « A - B » sans cote, juste au-dessus
    const MARCHE = /^(double|chance|vainqueur|r[ée]sultat|1n2|nombre|total|handicap|les deux|score|mi[\s-]temps|buteur|qualifi|[ée]cart|set|manche|frame|corners?|cartons?)/i;
    const legs = []; let match = '', prev = null;
    for (const l0 of corps) {
      if (/€/.test(l0)) { prev = null; continue; }
      // match en cours : « Paris SG 0-0 Mamelodi Sundowns • » -> « Paris SG - Mamelodi Sundowns »
      const l1 = l0.replace(/([A-Za-zÀ-ÿ.)])\s+\d{1,2}\s*[-–—:]\s*\d{1,2}\s+(?=[A-Za-zÀ-ÿ])/, '$1 - ');
      const m = l1 !== l0 ? null : l0.match(COTE), odd = m ? +num(m[1]) : null, l = net(m ? l0.slice(0, m.index) : l1).replace(/[\s•●©®°*.,;:'"]+$/, ''), d = l.search(/\s[-–—]\s/);
      if (d < 0) { // suite d'une sélection coupée à la ligne (« nul »), sinon décor
        if (prev && /^[A-Za-zÀ-ÿ'. ]{2,30}$/.test(l)) { prev.sel = `${prev.sel} ${l}`; if (odd >= 1.01 && !prev.odd) prev.odd = odd; }
        prev = null; continue;
      }
      if (!/[A-Za-zÀ-ÿ]{2}/.test(l)) { prev = null; continue; }
      if (odd >= 1.01 || MARCHE.test(l)) {
        prev = { match: match ? titre(match) : '', date: null, label: l.slice(0, d).trim(), sel: l.slice(d + 3).trim(), odd: odd >= 1.01 ? odd : null };
        legs.push(prev); match = '';
      } else { match = l.replace(/\s+[-–—]\s+/, ' - '); prev = null; }
    }
    const ok = legs.filter(x => x.sel && x.label);
    if (!ok.length) return null;
    ok.forEach(x => { x.pari = marche(x.label, x.sel, x.match); if (!x.match) x.match = x.sel; });
    const prod = ok.reduce((m, x) => m * (x.odd || 0), 1);
    const tot = pied.flatMap(l => [...l.matchAll(/(\d{1,3}\s*[.,]\s*\d{2})(?!\s*€)/g)].map(m => +num(m[1]))).filter(x => x > 1.01);
    const total = tot.find(x => prod && Math.abs(prod / x - 1) <= 0.05) || (prod ? Math.round(prod * 100) / 100 : tot[0] || null);
    const mise = (L.join(' ').match(/parier\s+(\d{1,4}(?:[.,]\d{1,2})?)\s*€/i) || [])[1];
    if (ok.length === 1) { const x = ok[0]; return { kind: 'carte', text: (x.match !== x.sel ? `${x.match} ${x.pari}` : x.pari).trim(), odd: x.odd ? String(x.odd) : total ? String(total) : null, date: null, res: null, sport: '', mise: mise || null, leg: { match: x.match, label: x.label, sel: x.sel, pari: x.pari } }; }
    const complet = ok.every(x => x.odd) && tot.some(x => Math.abs(prod / x - 1) <= 0.05);
    return { kind: 'combine', legs: ok, complet, text: `Combiné de ${ok.length} matchs : ${ok.map(x => x.sel).join(', ')}`, odd: total ? String(total) : null, date: null, res: null, sport: '', mise: mise || null };
  }

  async function read(file, onProgress) {
    const [T, im] = await Promise.all([load(), loadImage(file)]);
    const w = await T.createWorker('fra+eng', 1, { logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); } });
    try {
      // carte Winamax (portrait) : zones utiles seulement
      if (im.height / im.width > 1.25) {
        // d'abord un combiné ? (plusieurs matchs les uns sous les autres) : image entière, texte clair seulement
        await w.setParameters({ tessedit_pageseg_mode: '6' });
        const tout = (await w.recognize(crop(im, 0, 0.2, 1, 1, 3, true))).data.text;
        const entete = (await w.recognize(crop(im, 0, 0, 0.6, 0.3, 3, true))).data.text;
        let k = combine(tout, entete);
        if (k && !k.complet) {
          const col = (await w.recognize(crop(im, 0.78, 0.2, 1, 1, 4, true))).data.text;
          k = combine(tout, entete, col);
        }
        if (k) return k;
        // coupon pas encore validé (texte gris et blanc sur cartes sombres) : image entière sous la barre d'état
        const plein = (await w.recognize(crop(im, 0, 0.12, 1, 1, 3))).data.text;
        if (isCoupon(plein + '\n' + tout)) { const c = coupon(plein); if (c) return c; }
        await w.setParameters({ tessedit_pageseg_mode: '6' });
        const bas = (await w.recognize(crop(im, 0, 0.775, 1, 0.935, 3, true))).data.text;
        await w.setParameters({ tessedit_pageseg_mode: '7' });
        const haut = (await w.recognize(crop(im, 0.12, 0.14, 0.34, 0.215, 3))).data.text;
        await w.setParameters({ tessedit_pageseg_mode: '6' });
        const band = (await w.recognize(crop(im, 0.0, 0.67, 1, 0.79))).data.text;
        const c = carte(bas, haut, band);
        if (c && c.text) return c;
      }
      // sinon : image entière (capture d'un message, d'un écran de paris…)
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      return brut((await w.recognize(crop(im, 0, 0, 1, 1, 1.5))).data.text);
    } finally { try { await w.terminate(); } catch (e) { /* déjà fermé */ } }
  }
  return { read, carte, combine, coupon, brut, marche };
})();
