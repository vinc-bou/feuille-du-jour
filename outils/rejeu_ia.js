/* Test : un modèle de langage lit-il mieux les messages des canaux que les règles de js/lecteur.js ?
   1) node outils/rejeu_canaux.js outils/rejeu_regles.json     (lecture par les règles, sans clé)
   2) $env:ANTHROPIC_API_KEY = '...' ; node outils/rejeu_ia.js [nombre de messages, défaut 60]
   Écrit outils/rejeu_ia_rapport.json (messages privés : NE PAS publier, ignoré par git). La clé n'est jamais écrite. */
const fs = require('fs');
const KEY = process.env.ANTHROPIC_API_KEY, LOCAL = process.env.MODELE_LOCAL; // MODELE_LOCAL=qwen2.5:7b -> Ollama sur ce PC (gratuit, rien ne sort)
const MODEL = LOCAL || process.env.MODELE_IA || 'claude-haiku-5-5';
if (!KEY && !LOCAL) { console.error('ANTHROPIC_API_KEY absente (ou MODELE_LOCAL pour Ollama).'); process.exit(1); }
const N = +process.argv[2] || 60;
const R = JSON.parse(fs.readFileSync('outils/rejeu_regles.json', 'utf8'));
const SYS = `Tu lis un message d'un canal Telegram de pronostics sportifs (en français). Découpe-le et classe CHAQUE ligne qui parle d'un pari.
Réponds UNIQUEMENT par un tableau JSON, un objet par ligne utile :
{"ligne":"<début du texte>","type":"prono|combine|rappel|pub|commentaire","match":"<équipes ou joueurs tels qu'écrits, sinon null>","pari":"<ex: victoire Bayern, nul, plus de 2,5 buts, Nusa décisif, les deux équipes marquent, handicap -1,5 X>","cote":<nombre ou null>,"nb_pronos":<pour un combiné : combien de pronos il additionne, sinon null>}
Règles : "prono" = pari à jouer, annoncé maintenant. "rappel" = résultat d'un pari déjà joué (✅, validé, gagné, perdu). "combine" = ligne « Combiné @x » (la cote de plusieurs pronos multipliés). "pub" = bookmaker, lien, bonus, abonnement. "commentaire" = explication ou conseil sans pari nouveau. N'invente rien : si la cote n'est pas écrite, mets null.`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function askLocal(txt) {
  const r = await fetch('http://localhost:11434/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: LOCAL, stream: false, format: 'json', options: { temperature: 0, num_ctx: 4096 },
      messages: [{ role: 'system', content: SYS + ' Format : {"lignes":[ ... ]}' }, { role: 'user', content: txt.slice(0, 3000) }] }) });
  if (!r.ok) throw new Error(`HTTP ${r.status} Ollama`);
  const j = await r.json(); let v = {}; try { v = JSON.parse(j.message.content); } catch (e) {}
  return { rows: Array.isArray(v) ? v : v.lignes || [], usage: { input_tokens: j.prompt_eval_count, output_tokens: j.eval_count } };
}
async function ask(txt) {
  if (LOCAL) return askLocal(txt);
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, system: SYS, messages: [{ role: 'user', content: txt.slice(0, 4000) }] }) });
    if (r.status === 429 || r.status >= 500) { await sleep(3000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200).replace(KEY, '***')}`);
    const j = await r.json(), t = (j.content || []).map(c => c.text || '').join('');
    const m = t.match(/\[[\s\S]*\]/);
    return { rows: m ? JSON.parse(m[0]) : [], usage: j.usage || {} };
  }
  throw new Error('trop d’échecs');
}
(async () => {
  const sample = R.filter(r => r.txt && /@\s?\d|cote|\d[.,]\d\d/i.test(r.txt)).sort(() => 0.5 - Math.random()).slice(0, N);
  const out = []; let tin = 0, tout = 0;
  for (const r of sample) {
    try { const a = await ask(r.txt); tin += a.usage.input_tokens || 0; tout += a.usage.output_tokens || 0; out.push({ day: r.day, dir: r.dir, txt: r.txt, regles: r.legs, ia: a.rows }); }
    catch (e) { console.error('échec :', String(e.message || e)); if (/HTTP 40[13]/.test(e.message)) break; }
    await sleep(300);
  }
  fs.writeFileSync('outils/rejeu_ia_rapport.json', JSON.stringify(out));
  console.log(`messages lus par l'IA : ${out.length} ; jetons envoyés ${tin}, reçus ${tout} (moyenne ${out.length ? Math.round(tin / out.length) : 0} + ${out.length ? Math.round(tout / out.length) : 0} par message)`);
})();
