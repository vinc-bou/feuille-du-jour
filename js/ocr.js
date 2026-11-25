/* Lecture d'une capture d'écran de pari (ticket Winamax, message de canal…) : le texte est lu DANS LE NAVIGATEUR
   (tesseract.js, chargé à la demande depuis jsDelivr, version fixée). L'image n'est envoyée à aucun serveur : seuls la
   bibliothèque et les données de langue (français + anglais) sont téléchargées, une fois. Le texte lu pré-remplit
   le champ « Mon prono » : l'utilisateur vérifie et corrige avant d'ajouter. */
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
  const SKIP = /^(mise|gain|gains|paris? simple|ticket|cote totale|total|mon pari|valider|partager|copier|joue|jou[ée] le|r[ée]f|id\b|num[ée]ro|statut|en cours|termin[ée]|winamax|accueil|mes paris|parier|connexion|solde)/i;
  const AMOUNT = /^[\s\d.,]+\s*(€|eur|euros?)?\s*$/i;
  // « 1,76 », « 2.05 » : une cote a deux décimales, sans le signe €
  const ODD = /(?<![\d.,])(\d{1,2}[.,]\d{2})(?![\d]|\s*€)/;
  function clean(raw) {
    const lines = String(raw || '').split(/\r?\n/).map(l => l.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(l => l.length >= 3);
    let odd = null;
    for (const l of lines) { const m = l.match(/cote\s*:?\s*(\d{1,2}[.,]\d{1,2})/i); if (m) { odd = m[1]; break; } }
    if (!odd) for (const l of lines) { if (/mise|gain|€/i.test(l)) continue; const m = l.match(ODD); if (m) { odd = m[1]; break; } }
    const keep = lines.filter(l => !SKIP.test(l) && !AMOUNT.test(l) && /[a-zà-ÿ]{3,}/i.test(l)).slice(0, 6);
    return { text: keep.join('\n'), odd: odd ? odd.replace(',', '.') : null, raw: lines.length };
  }
  async function read(file, onProgress) {
    const T = await load();
    const r = await T.recognize(file, 'fra+eng', { logger: m => { if (onProgress && m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); } });
    return clean(r.data.text);
  }
  return { read, clean };
})();
