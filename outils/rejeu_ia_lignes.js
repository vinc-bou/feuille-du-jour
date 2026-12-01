/* IA locale (Ollama) qui lit les messages LIGNE PAR LIGNE avec des exemples réels des canaux (elle ne peut plus sauter de ligne).
   Usage : MODELE_LOCAL=qwen2.5:7b node outils/rejeu_ia_lignes.js   (après outils/rejeu_ia.js, dont il reprend les 60 messages)
   Écrit outils/rejeu_ia_lignes_rapport.json (messages privés, ignoré par git). */
const fs = require('fs');
const MODEL = process.env.MODELE_LOCAL || 'qwen2.5:7b';
const EX = [
  ['⚽️ Sinayoko décisif @1.85 🇲🇱 (Paris FC) - décisif 13 fois en 9 matchs', 'prono'],
  ['⚽️ Fullkrug @2.60 🇩🇪 (Werder) - 8 buts sur ses 5 derniers matchs.', 'prono'],
  ['🎾 Victoire Arthur Fils @3.00 🇫🇷 (20h30)', 'prono'],
  ['Plus de 21,5 jeux entre Medvedev et Cobolli à 1,51.', 'prono'],
  ['⚽️ Auxerre vs Paris FC @1.65 🇫🇷 - comme dans 8 des 9 matchs d’Auxerre', 'prono'],
  ['⚽️ Victoire Brighton @1.80 ✅', 'rappel'],
  ['Ça a failli passer pour Archer @3.50 et le combiné @12.95 🥵', 'rappel'],
  ['Kecmanovic gagne un set ✅ il a même gagné le match contre Rinderknech 💪', 'rappel'],
  ['👉 Combiné @3.55 😎', 'combine'],
  ['Combiné @12.95', 'combine'],
  ['Shelton a gagné en 2 sets, ce qui implique deux choses :', 'commentaire'],
  ['Vous êtes chauds pour aujourd’hui l’équipe ?! 🔥', 'commentaire'],
  ['⚠️ À 3.00, la cote est intéressante MAIS le plus sage reste d’attendre', 'commentaire'],
  ['⚡ ➡️ LIEN D’INSCRIPTION BETWINNER', 'pub'],
  ['SUPER FUN 1XBET 🚀', 'pub'],
  ['Play and win 🤩🤩', 'pub'],
  ['CAGLIARI - MILAN AC', 'titre'],
  ['_BUTEURS', 'titre'],
];
const SYS = `Tu classes UNE ligne d'un message de canal de pronostics sportifs (français), avec la ligne précédente comme contexte.
Types : prono = pari NOUVEAU à jouer (avec ou sans cote) ; rappel = résultat d'un pari déjà joué (✅, validé, gagné, perdu, « ça a failli passer ») ; combine = cote d'un combiné (plusieurs pronos multipliés) ; pub = bookmaker, lien, bonus, abonnement ; commentaire = explication, conseil, salutation, sans pari nouveau ; titre = nom de rubrique ou de match sans pari.
Réponds UNIQUEMENT par {"type":"...","cote":<nombre écrit dans la ligne ou null>}.
Exemples réels :
` + EX.map(([l, t]) => `« ${l} » -> {"type":"${t}"}`).join('\n');
async function classe(ligne, prev) {
  const r = await fetch('http://localhost:11434/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, stream: false, format: 'json', keep_alive: '30m', options: { temperature: 0, num_ctx: 4096, num_predict: 40 },
      messages: [{ role: 'system', content: SYS }, { role: 'user', content: `Ligne précédente : « ${(prev || '').slice(0, 120)} »\nLigne à classer : « ${ligne.slice(0, 300)} »` }] }) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); try { return JSON.parse(j.message.content); } catch (e) { return { type: '?' }; }
}
(async () => {
  const msgs = JSON.parse(fs.readFileSync('outils/rejeu_ia_rapport.json', 'utf8'));
  const out = []; const t0 = Date.now(); let n = 0;
  for (const m of msgs) {
    const lines = m.txt.split(/\n+/).map(s => s.trim()).filter(s => /\p{L}|\d/u.test(s)); const rows = [];
    for (let i = 0; i < lines.length; i++) { const c = await classe(lines[i], lines[i - 1]); rows.push({ ligne: lines[i], ...c }); n++; }
    out.push({ day: m.day, dir: m.dir, regles: m.regles, lignes: rows });
  }
  fs.writeFileSync('outils/rejeu_ia_lignes_rapport.json', JSON.stringify(out));
  console.log(`${n} lignes classées en ${Math.round((Date.now() - t0) / 1000)} s`);
})();
