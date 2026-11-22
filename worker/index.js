/* L'Analyste — programme Cloudflare (Worker).
   1. Sert l'app à partir du dépôt GitHub privé, uniquement aux personnes qui ont un compte
      (identifiant + mot de passe). Le jeton GitHub (lecture seule) reste un secret du Worker.
   2. Déclenche à l'heure les tâches GitHub : surveillance des compos (seulement près des matchs de la
      sélection) et relevé des cotes du matin — le planning de GitHub saute souvent des lancements. */

const REPO = 'vinc-bou/feuille-du-jour';
const GH = 'https://api.github.com';
const CACHE_REV = '20261119-admin-password-1';
// seuls ces fichiers du dépôt sont servis (jamais les scripts, le cache, les résultats du PC…)
const ALLOWED = [/^index\.html$/, /^cgu\.html$/, /^manifest\.webmanifest$/, /^winamax\.json$/, /^js\/[\w.-]+\.js$/, /^css\/[\w.-]+\.css$/,
  /^icons\/[\w.-]+\.(png|svg|ico)$/, /^en-ligne\/[\w.-]+\.json$/, /^procureur\/[\w.-]+\.(html|js|css|json)$/];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon' };

/* ---------- Comptes individuels ----------
   Administrateur : identifiant ADMIN_ID (« vinc » par défaut) + mot de passe initial = secret APP_PASSWORD.
   Après un changement depuis le profil, son mot de passe est haché dans KV comme les autres comptes.
   Autres comptes : créés par l'administrateur dans les Réglages, rangés dans l'espace KV (clé u:<id>),
   mot de passe haché (PBKDF2 SHA-256, 100 000 tours, sel aléatoire). Session : cookie signé (HMAC) de 180 jours,
   annulé dès que le compte est supprimé ou que son mot de passe change (numéro de version v).
   Données synchronisées : clé d:<id> de l'espace KV. */
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const ADMIN = env => (env.ADMIN_ID || 'vinc').toLowerCase();
const DAY = 86400e3, LIFE = 180;
async function hmac(env, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode('analyste:' + env.APP_PASSWORD), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
function same(a, b) { // comparaison à temps constant
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function pbkdf2(pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, k, 256));
}
const okId = id => /^[a-z0-9._-]{2,24}$/.test(id);
const users = new Map(); // petit cache (60 s) pour ne pas lire l'espace KV à chaque fichier
async function getUser(env, id) {
  const c = users.get(id);
  if (c && Date.now() - c.t < 60e3) return c.u;
  const u = env.DB ? await env.DB.get('u:' + id, 'json') : null;
  users.set(id, { u, t: Date.now() });
  return u;
}
async function putUser(env, id, u) { await env.DB.put('u:' + id, JSON.stringify(u)); users.set(id, { u, t: Date.now() }); }
async function delUser(env, id) { await env.DB.delete('u:' + id); await env.DB.delete('d:' + id); await env.DB.delete('p:' + id); users.delete(id); }
async function adminUser(env) { return env.DB ? await env.DB.get('u:__admin__', 'json') : null; }

async function session(req, env) {
  if (!env.APP_PASSWORD) return null;
  const m = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)analyste=([a-z0-9._-]+)\.(\d+)\.(\d+)\.([0-9a-f]{64})/);
  if (!m || +m[3] < Date.now()) return null;
  const [, id, v, exp, sig] = m;
  if (!same(sig, await hmac(env, `${id}.${v}.${exp}`))) return null;
  if (id === ADMIN(env)) {
    const u = await adminUser(env);
    return (!u || String(u.v) === v) ? { id, admin: true } : null;
  }
  const u = await getUser(env, id);
  return u && String(u.v) === v ? { id, admin: false } : null;
}
async function cookieFor(env, id, v) {
  const exp = String(Date.now() + LIFE * DAY);
  return `analyste=${id}.${v}.${exp}.${await hmac(env, `${id}.${v}.${exp}`)}; Path=/; Max-Age=${LIFE * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

const LOGIN = err => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>L'Analyste</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#e8e8e8;font:16px system-ui,sans-serif}
form{background:#181b22;padding:28px;border-radius:14px;width:min(320px,86vw);display:grid;gap:14px}h1{margin:0;font-size:20px}
input,button{font:inherit;padding:12px;border-radius:9px;border:1px solid #333;background:#0f1115;color:inherit}button{background:#2f6fed;border:0;font-weight:600}
p{margin:0;color:#ff7a7a;font-size:14px}label{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:#b8bdc7;line-height:1.4}
input[type=checkbox]{padding:0;width:18px;height:18px;margin:0;flex:none}a{color:#7fb0ff}</style></head><body><form method="post" action="/connexion"><h1>L'Analyste</h1>
<input name="id" placeholder="Identifiant" autocomplete="username" autocapitalize="none" autofocus required>
<input type="password" name="mdp" placeholder="Mot de passe" autocomplete="current-password" required>
<label><input type="checkbox" name="cgu" required><span>Je suis majeur(e), j'ai lu et j'accepte les <a href="/cgu" target="_blank">conditions générales d'utilisation</a>. Jouer comporte des risques (aide : 09 74 75 13 13).</span></label>
${err ? `<p>${typeof err === 'string' ? err : 'Identifiant ou mot de passe incorrect.'}</p>` : ''}<button>Entrer</button></form></body></html>`;
const html = (body, status) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC } });

async function login(req, env) {
  const f = await req.formData().catch(() => null);
  const id = String((f && f.get('id')) || '').trim().toLowerCase(), p = String((f && f.get('mdp')) || '');
  let v = null;
  const cgu = !!(f && f.get('cgu')); // acceptation obligatoire, vérifiée ici et pas seulement dans le navigateur
  if (!cgu) return html(LOGIN(false, 'Vous devez accepter les conditions générales d\'utilisation pour entrer.'), 403);
  if (env.APP_PASSWORD && okId(id) && p) {
    if (id === ADMIN(env)) {
      const u = await adminUser(env);
      if (u ? same(await pbkdf2(p, u.salt), u.hash) : same(await hmac(env, 'pw:' + p), await hmac(env, 'pw:' + env.APP_PASSWORD))) v = u ? u.v : 0;
    } else {
      const u = await getUser(env, id);
      if (u && same(await pbkdf2(p, u.salt), u.hash)) {
        v = u.v;
        if (!u.cgu || !u.last || Date.now() - u.last > 6 * 3600e3) { u.last = Date.now(); u.cgu = { v: '2026-11-09', at: Date.now() }; await putUser(env, id, u); }
      }
    }
  }
  if (v === null) {
    await new Promise(r => setTimeout(r, 1500)); // freine les essais en série
    return html(LOGIN(true), 401);
  }
  return new Response(null, { status: 303, headers: { Location: '/', ...SEC, 'Set-Cookie': await cookieFor(env, id, v) } });
}

/* API de l'app (même origine ; l'en-tête X-Analyste empêche les requêtes forgées depuis un autre site) */
async function api(req, env, me, path) {
  if (req.method !== 'GET' && req.headers.get('X-Analyste') !== '1') return json({ err: 'refusé' }, 403);
  if (!env.DB) return json({ err: 'stockage absent' }, 503);
  if (path === 'api/espn' && req.method === 'GET') { // relais des données publiques ESPN (certaines refusent le navigateur)
    const u = new URL(req.url).searchParams.get('u') || '';
    if (!/^\/apis\/[\w./?=&%-]+$/.test(u) || u.includes('..')) return json({ err: 'adresse' }, 400);
    const r = await fetch('https://site.api.espn.com' + u, { headers: { 'User-Agent': 'L-Analyste/1.0' }, cf: { cacheTtl: 900, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=600', ...SEC } });
  }
  if (path === 'api/actu' && req.method === 'GET') { // actualité en français d'un club (flux public Google Actualités)
    const q = (new URL(req.url).searchParams.get('q') || '').replace(/["<>]/g, '').trim().slice(0, 60);
    if (!q) return json([]);
    const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${q}" when:14d`)}&hl=fr&gl=FR&ceid=FR:fr`,
      { headers: { 'User-Agent': 'L-Analyste/1.0' }, cf: { cacheTtl: 1800, cacheEverything: true } });
    if (!r.ok) return json([]);
    const x = await r.text();
    const tag = (s, t) => { const m = s.match(new RegExp(`<${t}[^>]*>([\s\S]*?)</${t}>`)); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;|&gt;/g, '').trim() : ''; };
    const items = (x.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 8).map(it => {
      const src = tag(it, 'source'), title = tag(it, 'title');
      return { title: src && title.endsWith(' - ' + src) ? title.slice(0, -(src.length + 3)) : title, link: tag(it, 'link'), date: Date.parse(tag(it, 'pubDate')) || null, source: src };
    }).filter(i => /^https:\/\//.test(i.link));
    return new Response(JSON.stringify(items), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=900', ...SEC } });
  }
  if (path === 'api/moi') return json({ id: me.id, admin: me.admin, profil: await env.DB.get('p:' + me.id, 'json') });
  if (path === 'api/profil' && req.method === 'PUT') { // fiche de l'adhérent (pseudo, mail, âge, région, sport, club)
    const b = await req.json().catch(() => ({}));
    const str = (x, n) => String(x || '').replace(/[<>]/g, '').trim().slice(0, n);
    const age = Math.round(+b.age);
    if (!str(b.pseudo, 30)) return json({ err: 'Pseudo obligatoire.' }, 400);
    if (b.mail && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(b.mail))) return json({ err: 'Adresse e-mail invalide.' }, 400);
    if (!(age >= 18 && age <= 110)) return json({ err: 'L’app est réservée aux personnes majeures (18 ans et plus).' }, 400);
    const c = b.club && typeof b.club === 'object' ? b.club : null;
    const p = { pseudo: str(b.pseudo, 30), mail: str(b.mail, 120), age, region: str(b.region, 40), sport: str(b.sport, 20),
      club: c && c.id ? { sp: str(c.sp, 20), lg: str(c.lg, 20), id: str(c.id, 12), name: str(c.name, 60), logo: /^https:\/\//.test(c.logo || '') ? str(c.logo, 200) : '' } : null,
      at: Date.now() };
    await env.DB.put('p:' + me.id, JSON.stringify(p));
    return json(p);
  }
  if (path === 'api/donnees') {
    if (req.method === 'GET') return json((await env.DB.get('d:' + me.id, 'json')) || { at: 0, data: null });
    if (req.method === 'PUT') {
      const t = await req.text();
      if (t.length > 20e6) return json({ err: 'trop gros' }, 413);
      const o = JSON.parse(t);
      if (!o || o.app !== 'L-Analyste' || !o.data) return json({ err: 'format' }, 400);
      const at = Date.now();
      await env.DB.put('d:' + me.id, JSON.stringify({ at, data: o.data }));
      return json({ at });
    }
  }
  if (path === 'api/mdp' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    if (String(b.nouveau || '').length < 8) return json({ err: 'Nouveau mot de passe trop court (8 caractères au moins).' }, 400);
    if (me.admin) {
      const old = await adminUser(env), ancien = String(b.ancien || '');
      const correct = old ? await same(await pbkdf2(ancien, old.salt), old.hash) : same(await hmac(env, 'pw:' + ancien), await hmac(env, 'pw:' + env.APP_PASSWORD));
      if (!correct) return json({ err: 'Ancien mot de passe incorrect.' }, 400);
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)), 16), v = (old ? old.v : 0) + 1;
      await env.DB.put('u:__admin__', JSON.stringify({ salt, hash: await pbkdf2(String(b.nouveau), salt), v }));
      return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json', ...SEC, 'Set-Cookie': await cookieFor(env, me.id, v) } });
    }
    const u = await getUser(env, me.id);
    if (!u || !(await same(await pbkdf2(String(b.ancien || ''), u.salt), u.hash))) return json({ err: 'Ancien mot de passe incorrect.' }, 400);
    u.salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    u.hash = await pbkdf2(String(b.nouveau), u.salt);
    u.v = (u.v || 0) + 1;
    await putUser(env, me.id, u);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json', ...SEC, 'Set-Cookie': await cookieFor(env, me.id, u.v) } });
  }
  if (path === 'api/canaux/relire' && me.admin && req.method === 'POST') return json(await relireCanaux(env, new URL(req.url).searchParams.get('essai') === '1'));
  if (path === 'api/canaux' && me.admin && req.method === 'GET') { // derniers messages reçus des canaux (plus récents d'abord)
    const ks = (await env.DB.list({ prefix: 'c:', limit: 1000 })).keys;
    const out = [];
    for (const k of ks) { const v = await env.DB.get(k.name, 'json'); if (v) out.push(v); }
    return json({ n: out.length, messages: out });
  }
  if (path === 'api/joues' && me.admin && req.method === 'GET') { // paris « Joué » de chaque compte (statistiques)
    const ids = [ADMIN(env), ...(await env.DB.list({ prefix: 'u:' })).keys.map(k => k.name.slice(2))];
    const out = [];
    for (const id of ids) {
      const d = await env.DB.get('d:' + id, 'json');
      const h = (d && d.data && d.data.history) || [];
      const bets = h.filter(([, v]) => v && v.played).map(([, v]) => ({
        day: v.day, type: v.type, result: v.result ?? null, at: v.playedAt || v.at,
        label: v.type === 'C' ? (v.legs || []).map(l => `${l.matchName} : ${l.label}`).join(' + ') : `${v.bet && v.bet.matchName} : ${v.bet && v.bet.label}`,
        comp: v.type === 'B' ? v.bet && v.bet.comp : '', odd: v.type === 'B' ? (v.wx || null) : null,
        p: v.type === 'B' ? v.bet && v.bet.p : v.p }));
      out.push({ id, sync: d ? d.at : null, bets });
    }
    return json(out);
  }
  if (path === 'api/comptes' && me.admin) {
    if (req.method === 'GET') {
      const out = [];
      for (const k of (await env.DB.list({ prefix: 'u:' })).keys) {
        const u = await env.DB.get(k.name, 'json');
        if (u) out.push({ id: k.name.slice(2), created: u.created, last: u.last || null, profil: await env.DB.get('p:' + k.name.slice(2), 'json') });
      }
      return json(out);
    }
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || '').trim().toLowerCase();
    if (!okId(id) || id === ADMIN(env)) return json({ err: 'Identifiant invalide (2 à 24 caractères : lettres minuscules, chiffres, . _ -).' }, 400);
    if (req.method === 'POST') { // créer le compte, ou remettre un mot de passe
      if (String(b.mdp || '').length < 8) return json({ err: 'Mot de passe trop court (8 caractères au moins).' }, 400);
      const old = await getUser(env, id);
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      await putUser(env, id, { salt, hash: await pbkdf2(String(b.mdp), salt), v: old ? (old.v || 0) + 1 : 1, created: old ? old.created : Date.now(), last: old ? old.last : null });
      return json({ ok: true, nouveau: !old });
    }
    if (req.method === 'DELETE') { await delUser(env, id); return json({ ok: true }); }
  }
  return json({ err: 'introuvable' }, 404);
}

/* ---------- Lecture d'un fichier du dépôt privé ---------- */
async function repoFile(path, env, ctx) {
  const cache = caches.default;
  // Une révision explicite évite de resservir un ancien JavaScript après un déploiement.
  const ck = new Request(`https://cache.local/${CACHE_REV}/${path}`);
  const hit = await cache.match(ck);
  if (hit) return hit;
  const r = await fetch(`${GH}/repos/${REPO}/contents/${path}?ref=main`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' },
  });
  if (!r.ok) return new Response('Introuvable', { status: r.status === 404 ? 404 : 502 });
  const ext = path.split('.').pop();
  // données : 60 s en cache ; fichiers de l'app : 10 min (ils sont versionnés ?v=…)
  const ttl = path.startsWith('en-ligne/') ? 60 : path === 'index.html' ? 60 : 600;
  const res = new Response(r.body, { headers: { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': `private, max-age=${Math.min(ttl, 60)}` } });
  ctx.waitUntil(cache.put(ck, new Response(res.clone().body, { headers: { ...Object.fromEntries(res.headers), 'Cache-Control': `max-age=${ttl}` } })));
  return res;
}

/* ---------- Déclenchement des tâches GitHub ---------- */
async function dispatch(env, workflow, inputs) {
  const r = await fetch(`${GH}/repos/${REPO}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'L-Analyste-worker' },
    body: JSON.stringify({ ref: 'main', ...(inputs ? { inputs } : {}) }),
  });
  return r.status;
}
// un match de la sélection (foot ou tennis) commence dans 80 min ou a commencé il y a moins de 20 min ?
async function matchSoon(env) {
  const r = await fetch(`${GH}/repos/${REPO}/contents/en-ligne/dernier.json?ref=main`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' },
  });
  if (!r.ok) return false;
  const d = await r.json(), now = Date.now();
  const idx = new Set((d.top || []).map(b => b.ai));
  return [...idx].some(i => {
    const a = d.analyses[i];
    return a && ['soccer', 'tennis'].includes(a.sport) && a.match.ts - 80 * 60e3 <= now && now <= a.match.ts + 20 * 60e3;
  });
}

/* Cerveau É11 : réception des messages des canaux Telegram envoyés par le téléphone Android (MacroDroid lit la
   notification et l'envoie ici). Pas de cookie possible : jeton secret CANAL_TOKEN (en-tête X-Canal-Token).
   Rangé dans l'espace KV (clé c:<date inversée>) 180 jours ; lecture réservée à l'administrateur (/api/canaux).
   Phase 1 = simple journal ; l'extraction du prono et la contre-analyse viendront plus tard. */
async function canal(req, env, ctx) {
  const tok = req.headers.get('X-Canal-Token') || '';
  if (!env.CANAL_TOKEN || !env.DB || !same(tok, env.CANAL_TOKEN)) return json({ err: 'refusé' }, 403);
  // JSON {canal, texte} ou texte brut (le plus sûr depuis MacroDroid : guillemets et retours à la ligne ne cassent rien),
  // le nom du canal étant alors dans ?canal=… ou l'en-tête X-Canal-Nom
  let b = null;
  const raw = await req.text();
  if (/json/i.test(req.headers.get('Content-Type') || '')) { try { b = JSON.parse(raw); } catch (e) { /* pas du JSON : texte brut */ } }
  const q = new URL(req.url).searchParams;
  const txt = String((b && (b.texte || b.text)) || (!b ? raw : '') || '').trim().slice(0, 4000);
  const name = String((b && (b.canal || b.title)) || q.get('canal') || req.headers.get('X-Canal-Nom') || '').trim().slice(0, 120);
  if (!txt) return json({ err: 'texte vide' }, 400);
  // anti-doublon : le même message peut arriver du PC (canaux_pc.py) et du téléphone (MacroDroid, texte parfois tronqué)
  const fp = nrm(txt).slice(0, 120);
  if (fp.length >= 8) {
    const dk = 'd:' + hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fp)))).slice(0, 32);
    if (await env.DB.get(dk)) return json({ ok: true, doublon: true });
    await env.DB.put(dk, '1', { expirationTtl: 1800 });
  }
  const at = Date.now(), key = 'c:' + String(9e15 - at).padStart(16, '0') + ':' + hex(crypto.getRandomValues(new Uint8Array(3)));
  await env.DB.put(key, JSON.stringify({ at, canal: name, texte: txt }), { expirationTtl: 180 * 86400 });
  if (ctx) ctx.waitUntil(verdict(env, key, { at, canal: name, texte: txt }).catch(() => null));
  return json({ ok: true });
}

/* Cerveau É11 complet : contre-analyse d'un prono de canal avec l'analyse du jour (en-ligne/dernier.json).
   Pour chaque ligne du message : match reconnu (équipes, joueurs de tennis, buteurs), type de pari (victoire, nul, double
   chance, plus/moins, buts d'équipe, les deux marquent, handicap, buteur), cote annoncée (« @1,85 », « à 1,85 »,
   « cote 1,85 », « (1,85) », nombre en fin de ligne). Les rubriques (« _BUTEURS », « LES DEUX ÉQUIPES MARQUENT ») valent
   pour les lignes qui suivent ; les lignes « Combiné @3,00 » ne sont pas des paris en plus.
   Paris foot absents du fichier (il ne garde qu'une partie des marchés) : recalculés par la grille de Poisson du match.
   Verdict : Suivre (cote ≥ cote minimum de l'app), Ne pas suivre (en dessous, ou l'app est contre), Prendre seulement à X
   ou plus (pas de cote), Attendre (buteur avant la compo), Non reconnu. Chaque pari reconnu garde de quoi être réglé
   (settle, ref, ts) : l'onglet Canaux de l'app compare canal et Analyste, résultats à l'appui. */
const nrm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9.,+\- ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOPW = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'club', 'de', 'la', 'le', 'les', 'real', 'city', 'united', 'sporting', 'athletic', 'stade', 'olympique', 'racing', 'union', 'team', 'basket', 'the', 'ville']);
const words = s => { const all = nrm(s).split(' ').filter(w => /[a-z]/.test(w) && !STOPW.has(w)); const long = all.filter(w => w.length >= 4); return long.length ? long : all.filter(w => w.length >= 3); };
const ERRK = { '1x2': 0.05, dc: 0.04, win: 0.05, tot: 0.06, team: 0.07, btts: 0.06, hcp: 0.06, scorer: 0.12, games: 0.07, set1: 0.06 };
const odx = x => x.toFixed(2).replace('.', ',');
const wre = w => new RegExp(`\\b${w}\\b`);
// cote annoncée dans la ligne brute
function oddOf(line) {
  const m = line.match(/(?:@\s*|cote\s*:?\s*|\bx\s?|(?:^|\s)[àa]\s+|\()(\d{1,2}[.,]\d{1,2})\b/i) || line.match(/(\d{1,2}[.,]\d{2})\s*\)?\s*[^\w\s]*\s*$/u);
  const v = m ? parseFloat(m[1].replace(',', '.')) : null;
  return v && v >= 1.01 && v <= 50 ? { v, rest: line.replace(m[0], ' ') } : { v: null, rest: line };
}
// paris foot recalculés depuis les buts attendus du match (même modèle que l'app : Poisson indépendant)
function poisBets(a, base) {
  if (!a || a.sport !== 'soccer' || !a.lh || !a.la) return [];
  const P = (l, n) => { const o = []; let p = Math.exp(-l); for (let k = 0; k <= n; k++) { o.push(p); p *= l / (k + 1); } return o; };
  const H = P(a.lh, 10), A = P(a.la, 10), m = a.match, N = { h: m.h.short, a: m.a.short };
  const sum = f => { let s = 0; H.forEach((x, i) => A.forEach((y, j) => { if (f(i, j)) s += x * y; })); return s; };
  const mk = (label, p, settle) => ({ ...base, label, p, settle, gen: true });
  const out = [mk('Les deux équipes marquent', sum((i, j) => i > 0 && j > 0), { k: 'btts', sel: true }), mk('Les deux équipes marquent : non', sum((i, j) => !(i > 0 && j > 0)), { k: 'btts', sel: false }),
    mk(`Victoire ${N.h}`, sum((i, j) => i > j), { k: '1x2', sel: '1' }), mk('Match nul', sum((i, j) => i === j), { k: '1x2', sel: 'X' }), mk(`Victoire ${N.a}`, sum((i, j) => i < j), { k: '1x2', sel: '2' }),
    mk(`${N.h} ou nul`, sum((i, j) => i >= j), { k: 'dc', sel: '1X' }), mk(`Nul ou ${N.a}`, sum((i, j) => i <= j), { k: 'dc', sel: 'X2' })];
  for (const l of [0.5, 1.5, 2.5, 3.5, 4.5]) {
    const o = sum((i, j) => i + j > l); out.push(mk(`+${String(l).replace('.', ',')} buts`, o, { k: 'tot', side: 'o', line: l }), mk(`-${String(l).replace('.', ',')} buts`, 1 - o, { k: 'tot', side: 'u', line: l }));
    for (const w of ['h', 'a']) { const t = sum((i, j) => (w === 'h' ? i : j) > l); out.push(mk(`${N[w]} +${String(l).replace('.', ',')} buts`, t, { k: 'team', who: w, side: 'o', line: l }), mk(`${N[w]} -${String(l).replace('.', ',')} buts`, 1 - t, { k: 'team', who: w, side: 'u', line: l })); }
  }
  return out;
}
/* d = analyse du jour, texte = message, now = heure du message. Renvoie les lignes de verdict. */
function lireMessage(d, texte, now) {
  const all = [...(d.top || []), ...(d.others || [])].filter(b => b && b.settle && b.ts > now - 3 * 3600e3);
  const byAi = new Map(); all.forEach(b => { (byAi.get(b.ai) || byAi.set(b.ai, []).get(b.ai)).push(b); });
  const betsOf = i => {
    const own = byAi.get(i) || []; if (!own.length) return own;
    const a = d.analyses[i], base = { ai: i, ref: own[0].ref, ts: own[0].ts, matchName: own[0].matchName, sport: own[0].sport };
    const gen = poisBets(a, base);
    // tennis, basket… : le fichier ne garde parfois qu'un des deux vainqueurs, l'autre s'en déduit
    const m = a.match || {}, nm = m.players ? m.players.map(p => p.name) : [m.h && m.h.short, m.a && m.a.short];
    own.filter(o => o.settle.k === 'win').forEach(o => {
      const other = typeof o.settle.who === 'number' ? 1 - o.settle.who : o.settle.who === 'h' ? 'a' : 'h', k = typeof other === 'number' ? other : other === 'h' ? 0 : 1;
      gen.push({ ...base, label: `Victoire ${nm[k]}${/prolongation/.test(o.label) ? ' (prolongation incluse)' : ''}`, p: 1 - o.p, settle: { k: 'win', who: other }, gen: true });
    });
    return [...own, ...gen.filter(g => !own.some(o => JSON.stringify(o.settle) === JSON.stringify(g.settle)))];
  };
  const names = (d.analyses || []).map((a, i) => {
    const m = (a && a.match) || {};
    const sides = m.players ? m.players.map(p => p.name) : [m.h && (m.h.name + ' ' + m.h.short + ' ' + (m.h.abbr || '')), m.a && (m.a.name + ' ' + m.a.short + ' ' + (m.a.abbr || ''))];
    return { i, a, sides: sides.map(s => words(s)) };
  }).filter(n => n.a);
  // buteurs connus du jour : nom de famille -> matchs
  const scorers = all.filter(b => b.settle.k === 'scorer').map(b => ({ b, ws: words(b.settle.pn) }));
  const lines = String(texte).split(/\n+/).map(l => l.trim()).filter(Boolean).slice(0, 80);
  const legs = [];
  let ctxMatch = null, section = '';
  for (const line of lines) {
    // t = ligne sans la cote (sinon « @1,55 » passerait pour une ligne « 1,5 »)
    const { v: odd, rest } = oddOf(line), t = nrm(rest);
    if (!t) continue;
    // rubrique : vaut pour les lignes suivantes
    if (!odd && t.length < 60) {
      if (/buteur/.test(t)) { section = 'buteur'; continue; }
      if (/(deux|2) equipes marquent|btts|ldem/.test(t) && !names.some(n => n.sides.some(ws => ws.some(w => wre(w).test(t))))) { section = 'btts'; continue; }
      if (/^_|^cotes? de|^nos selections|^tennis|^basket/.test(t)) { section = /tennis|basket/.test(t) ? '' : section; continue; }
    }
    if (/combine|combo/.test(t)) continue; // « Combiné @3,00 » : la cote du combiné, pas un pari de plus
    const tt = section && !/buteur|marque|equipes|btts|ldem|nul|victoire|gagne|plus de|moins de|over|under|handicap|\d[.,]5/.test(t) ? `${t} ${section === 'btts' ? 'ldem' : 'buteur'}` : t;
    // matchs nommés : le plus de noms, puis analysé aujourd'hui, puis le plus proche dans le temps
    let found = names.map(n => {
      const pos = n.sides.map(ws => { let p = -1; ws.forEach(w => { const m = t.match(wre(w)); if (m && (p < 0 || m.index < p)) p = m.index; }); return p; });
      const hit = pos.map(p => p >= 0); return { ...n, hit, pos, sc: hit.filter(Boolean).length };
    }).filter(n => n.sc).sort((x, y) => y.sc - x.sc || byAi.has(y.i) - byAi.has(x.i) || Math.abs((x.a.match || {}).ts - now) - Math.abs((y.a.match || {}).ts - now));
    // pas d'équipe nommée : un buteur du jour ? (« Schick @1,55 », « Jackson @2,20 (Aston Villa) »)
    let player = null;
    if (!found.length || /buteur|marque|decisif/.test(tt)) {
      const sc = scorers.filter(s => s.ws.some(w => w.length >= 4 && wre(w).test(t)));
      if (sc.length) { player = sc; if (!found.length) { const ai = new Set(sc.map(s => s.b.ai)); found = names.filter(n => ai.has(n.i)).map(n => ({ ...n, hit: [false, false], pos: [-1, -1], sc: 0 })); } }
    }
    const num = (t.match(/(\d+[.,]5)/) || [])[1]; const L = num ? parseFloat(num.replace(',', '.')) : null;
    const intent = /buteur|marque|score|equipes|btts|ldem|nul|draw|double chance|victoire|gagne|vainqueur|win|plus de|moins de|over|under|handicap|decisif|\d[.,]5/.test(tt);
    if (found.length && !intent && !odd) { ctxMatch = found[0]; continue; } // ligne-titre : « Bayern - Cologne »
    // sans match nommé ni cote, une ligne n'est un pari que si elle le dit elle-même (pas seulement par sa rubrique)
    if (found.length) ctxMatch = found[0]; else if (!ctxMatch || !(odd || (intent && tt === t))) continue;
    const tries = found.length ? found.slice(0, 4) : [ctxMatch];
    const over = /(\+\s*\d|plus de|over|\bo\s?\d)/.test(t), under = /(moins de|under|\bu\s?\d|(^|\s)-\s*\d)/.test(t);
    const lab = b => nrm(b.label);
    let b = null, M = tries[0], why = '';
    for (const TM of tries) {
      M = TM;
      const mine = betsOf(M.i);
      if (!mine.length) continue;
      // côté visé : celui nommé, ou le premier nommé quand les deux le sont (« Zverev à 1,47 contre Medvedev »)
      const sideOf = () => { const h = M.hit.map((x, k) => x ? k : -1).filter(k => k >= 0); return h.length === 1 ? h[0] : h.length === 2 ? (M.pos[0] <= M.pos[1] ? 0 : 1) : -1; };
      const sideName = k => (M.sides[k] || []);
      let cand = [];
      if (/decisif/.test(tt)) { why = 'pari « décisif » (but ou passe) non calculé par l’app'; continue; }
      if (/(deux|2) equipes marquent|btts|ldem/.test(tt) && L != null && (over || under)) { why = 'pari double (les deux marquent + buts) non calculé par l’app'; continue; }
      if (/buteur|marque|to score|anytime/.test(tt) && !/equipes marquent/.test(tt)) cand = mine.filter(x => x.settle.k === 'scorer' && words(x.settle.pn).some(w => wre(w).test(t)));
      else if (/(deux|2) equipes marquent|btts|ldem|both teams/.test(tt)) cand = mine.filter(x => x.settle.k === 'btts' && x.settle.sel === !/\bnon\b|\bno\b/.test(t));
      else if (/ ou nul|nul ou |double chance|\b1x\b|\bx2\b/.test(t)) {
        const k = sideOf(); cand = mine.filter(x => x.settle.k === 'dc' && x.settle.sel !== '12' && (k < 0 || sideName(k).some(w => lab(x).includes(w))));
      } else if (L != null && (over || under) && !/handicap|hcp/.test(t)) {
        const k = sideOf(), side = over && !under ? 'o' : 'u', one = M.hit.filter(Boolean).length === 1;
        // une seule équipe nommée (« Pau -2,5 buts ») : d'abord les buts de cette équipe, sinon le total du match
        if (one) cand = mine.filter(x => x.settle.k === 'team' && x.settle.line === L && x.settle.side === side && sideName(k).some(w => lab(x).includes(w)));
        if (!cand.length) cand = mine.filter(x => ['tot', 'games'].includes(x.settle.k) && x.settle.line === L && x.settle.side === side);
        if (!cand.length && k >= 0) cand = mine.filter(x => ['hcp', 'ghcp'].includes(x.settle.k) && Math.abs(x.settle.line) === L && sideName(k).some(w => lab(x).includes(w)));
      } else if (/\bnul\b|\bdraw\b/.test(t) && !/victoire|gagne/.test(t)) cand = mine.filter(x => x.settle.k === '1x2' && x.settle.sel === 'X');
      else {
        const k = sideOf();
        if (k >= 0) cand = mine.filter(x => ['1x2', 'win'].includes(x.settle.k) && x.settle.sel !== 'X' && sideName(k).some(w => lab(x).includes(w)));
      }
      b = cand.sort((x, y) => y.p - x.p)[0] || null;
      if (b) break;
    }
    const mName = M.a.match && (M.a.match.players ? M.a.match.players.map(p => p.name).join(' - ') : M.a.match.h ? `${M.a.match.h.short} - ${M.a.match.a.short}` : '');
    if (!b && !tries.some(TM => byAi.has(TM.i))) { legs.push({ line, odd, v: 'nr', match: mName, why: 'match déjà commencé ou non analysé par l’app' }); continue; }
    if (!b) { legs.push({ line, odd, v: 'nr', match: mName, why: why || (player ? 'buteur non calculé pour ce match' : 'pari non reconnu ou non calculé') }); continue; }
    const fair = 1 / b.p, mo = fair * (1 + (ERRK[b.settle.k] || 0.07) * 1.4);
    const leg = { line, label: b.label, match: b.matchName || mName, p: b.p, fair, min: mo, odd, settle: b.settle, ref: b.ref, ts: b.ts, sport: b.sport || M.a.sport, gen: !!b.gen };
    if (b.settle.k === 'scorer' && b.ts - now > 90 * 60e3 && !odd) { leg.v = 'attendre'; leg.why = 'attendre la compo officielle'; }
    else if (!odd) { leg.v = 'mini'; leg.why = `seulement à ${odx(mo)} ou plus`; }
    else if (odd >= mo) { leg.v = 'suivre'; leg.edge = (b.p * odd - 1) * 0.6; leg.why = `cote ${odx(odd)} ≥ ${odx(mo)}`; }
    else { leg.v = 'non'; leg.why = b.p * odd - 1 > 0 ? `avantage trop mince : il faudrait ${odx(mo)}` : `l’app ne voit pas de valeur (juste ${odx(fair)})`; }
    legs.push(leg);
  }
  if (!legs.length && /(@|cote|\d[.,]\d{2})/i.test(texte)) legs.push({ line: String(texte).split('\n')[0].slice(0, 80), v: 'nr', why: 'match introuvable dans l’analyse du jour' });
  return legs;
}
// analyse du jour : dernier.json, ou le fichier d'un jour donné (relecture des anciens messages)
async function analyseDu(env, day) {
  const get = async f => { const r = await fetch(`${GH}/repos/${REPO}/contents/en-ligne/${f}?ref=main`, { headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' } }); return r.ok ? r.json() : null; };
  if (day) { const d = await get(`${day}.json`); if (d) return d; }
  return get('dernier.json');
}
async function verdict(env, key, rec, opt = {}) {
  const d = opt.d || await analyseDu(env, opt.day);
  if (!d) return null;
  const legs = lireMessage(d, rec.texte, opt.now || Date.now());
  if (!legs.length) { if (opt.save !== false && opt.relire) await env.DB.put(key, JSON.stringify({ at: rec.at, canal: rec.canal, texte: rec.texte }), { expirationTtl: 180 * 86400 }); return legs; }
  const ICON = { suivre: '✅ Suivre', non: '❌ Ne pas suivre', mini: '⏳ Prendre à', attendre: '⏸ Attendre', nr: '❔ Non reconnu' };
  const msg = legs.map(l => l.v === 'nr' ? `❔ ${l.line.slice(0, 80)} : ${l.why}` : `${ICON[l.v]}${l.v === 'mini' ? '' : ' :'} ${l.label} (${l.match}) — l’app ${Math.round(l.p * 100)} %, ${l.why}${l.edge ? `, avantage ${Math.round(l.edge * 100)} %` : ''}`).join('\n');
  const main = legs.some(l => l.v === 'suivre') ? 'Suivre' : legs.some(l => l.v === 'non') ? 'Ne pas suivre' : legs.some(l => l.v === 'mini' || l.v === 'attendre') ? 'À surveiller' : 'Non reconnu';
  if (opt.save !== false) await env.DB.put(key, JSON.stringify({ at: rec.at, canal: rec.canal, texte: rec.texte, verdict: main, legs }), { expirationTtl: 180 * 86400 });
  if (!opt.silent && env.NTFY_TOPIC && legs.some(l => l.v !== 'nr')) await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: env.NTFY_TOPIC, title: `${rec.canal || 'Canal'} → ${main}`, message: msg.slice(0, 3500), tags: [main === 'Suivre' ? 'white_check_mark' : main === 'Ne pas suivre' ? 'x' : 'hourglass'] }) });
  return legs;
}
// jour (clé AAAAMMJJ, heure de Paris) d'un instant
const dayKey = t => new Date(t).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }).replace(/-/g, '');
/* Relecture des messages déjà reçus avec le lecteur actuel (administrateur) : chaque message est relu avec l'analyse de
   SON jour, sans notification. ?essai=1 : rien n'est enregistré, on renvoie seulement le bilan. */
async function relireCanaux(env, essai) {
  const ks = (await env.DB.list({ prefix: 'c:', limit: 1000 })).keys;
  const files = new Map(), st = { messages: 0, avecProno: 0, paris: 0, reconnus: 0, avecCote: 0, v: {} }, ex = [];
  for (const k of ks) {
    const rec = await env.DB.get(k.name, 'json'); if (!rec || !rec.texte) continue;
    st.messages++;
    const day = dayKey(rec.at);
    if (!files.has(day)) files.set(day, await analyseDu(env, day));
    const d = files.get(day); if (!d) continue;
    const legs = await verdict(env, k.name, rec, { d, now: rec.at, silent: true, save: !essai, relire: true }) || [];
    if (!legs.length) continue;
    st.avecProno++; st.paris += legs.length;
    legs.forEach(l => { st.v[l.v] = (st.v[l.v] || 0) + 1; if (l.v !== 'nr') st.reconnus++; if (l.odd) st.avecCote++; if (ex.length < 40) ex.push(`${rec.canal} | ${l.line.slice(0, 70)} | ${l.label || '-'} | cote ${l.odd || '-'} | ${l.v}${l.v === 'nr' ? ' : ' + l.why : ''}`); });
  }
  return { ...st, exemples: ex };
}

/* ---------- Alertes de situation en direct (cerveau É9) ----------
   Toutes les 5 minutes : matchs de la sélection en cours (en-ligne/direct.json, fichier léger fait après l'analyse),
   score ESPN, chance du favori selon le score et le temps restant -> notification « prends en live seulement à X ou plus ».
   Une alerte par match et par situation (KV l:<match>:<situation>, 1 jour). MÊME calcul que js/direct.js : garder identiques. */
const lpois = (l, n) => { const o = []; let p = Math.exp(-l); for (let k = 0; k <= n; k++) { o.push(p); p *= l / (k + 1); } return o; };
function soccerP(lh, la, fh, min, gh, ga) {
  const m = Math.max(0, Math.min(90, min));
  const rem = m < 45 ? fh * (45 - m) / 45 + (1 - fh) : (1 - fh) * (90 - m) / 45;
  const H = lpois(lh * rem, 10), A = lpois(la * rem, 10);
  let p1 = 0, pX = 0, p2 = 0;
  H.forEach((x, i) => A.forEach((y, j) => { const a = gh + i, b = ga + j; if (a > b) p1 += x * y; else if (a === b) pX += x * y; else p2 += x * y; }));
  return { p1, pX, p2 };
}
const matchFromSet = (s, bo) => bo === 5 ? s ** 3 * (1 + 3 * (1 - s) + 6 * (1 - s) ** 2) : s * s * (3 - 2 * s);
function setProb(p, bo) { let lo = 0.01, hi = 0.99; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (matchFromSet(m, bo) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
function tennisP(pFav, bo, won, lost) {
  const need = bo === 5 ? 3 : 2, s = setProb(pFav, bo);
  const f = (a, b) => a >= need ? 1 : b >= need ? 0 : s * f(a + 1, b) + (1 - s) * f(a, b + 1);
  return f(won, lost);
}
const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
const PhiInv = p => { let lo = -6, hi = 6; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (Phi(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; };
function basketP(pFav, diffFav, fracRem, sd = 12) {
  const M = sd * PhiInv(Math.min(0.99, Math.max(0.01, pFav)));
  if (fracRem <= 0) return diffFav > 0 ? 1 : 0;
  return Phi((diffFav + M * fracRem) / (sd * Math.sqrt(fracRem)));
}
const liveMin = p => (1 / p) * 1.10;
function situation(a, s) {
  if (!a || !s || !a.fav) return null;
  if (a.sport === 'soccer' && a.lh && a.la) {
    const F = a.fav.side, fav = F === 'h' ? a.match.h : a.match.a, pre = F === 'h' ? a.p1 : a.p2;
    if (!(pre >= 0.5) || s.min == null) return null;
    const gf = F === 'h' ? s.gh : s.ga, go = F === 'h' ? s.ga : s.gh;
    const behind = gf < go, draw = gf === go;
    if (!((behind && s.min >= 15) || (draw && (s.ht || s.min >= 40) && pre >= 0.6))) return null;
    const P = soccerP(a.lh, a.la, a.fh || 0.45, s.ht ? 45 : s.min, s.gh, s.ga);
    const pw = F === 'h' ? P.p1 : P.p2, pdc = pw + P.pX;
    if (pw < 0.12 || pw > 0.9) return null;
    return { key: `${s.gh}-${s.ga}`, p: pw, pre, min: liveMin(pw), txt: `${fav.short} ${behind ? 'est mené' : 'est accroché'} ${s.gh}-${s.ga} ${s.ht ? 'à la mi-temps' : `à la ${s.min}e`}. Avant-match ${Math.round(pre * 100)} %, maintenant ${Math.round(pw * 100)} %. Prends la victoire de ${fav.short} en live seulement à ${odx(liveMin(pw))} ou plus${behind && pdc < 0.9 ? ` ; « ${fav.short} ou nul » à ${odx(liveMin(pdc))} ou plus` : ''}.` };
  }
  if (a.sport === 'tennis' && s.sets) {
    const F = a.fav.side, pre = a.fav.pWin, bo = a.bestOf || 3;
    if (!(pre >= 0.6)) return null;
    const won = s.sets.filter(x => x[F] > x[1 - F]).length, lost = s.sets.length - won;
    if (!(lost > won)) return null;
    const pw = tennisP(pre, bo, won, lost);
    if (pw < 0.12) return null;
    return { key: `sets${won}-${lost}`, p: pw, pre, min: liveMin(pw), txt: `${a.fav.name} perd ${won}-${lost} en sets (${s.sets.map(x => `${x[0]}-${x[1]}`).join(' ')}). Avant-match ${Math.round(pre * 100)} %, maintenant ${Math.round(pw * 100)} %. Prends ${a.fav.name} en live seulement à ${odx(liveMin(pw))} ou plus.` };
  }
  if (a.sport === 'basket' && s.fracRem != null && s.brk) {
    const F = a.fav.side, pre = a.fav.pWin, fav = F === 'h' ? a.match.h : a.match.a;
    if (!(pre >= 0.55)) return null;
    const diff = F === 'h' ? s.ph - s.pa : s.pa - s.ph;
    if (diff > -6) return null;
    const pw = basketP(pre, diff, s.fracRem);
    if (pw < 0.12 || pw > 0.9) return null;
    return { key: `q${s.per}`, p: pw, pre, min: liveMin(pw), txt: `${fav.short} est mené de ${-diff} points ${s.per === 2 ? 'à la mi-temps' : `après le ${s.per}e quart-temps`} (${s.ph}-${s.pa}). Avant-match ${Math.round(pre * 100)} %, maintenant ${Math.round(pw * 100)} %. Prends ${fav.short} en live (prolongation incluse) seulement à ${odx(liveMin(pw))} ou plus.` };
  }
  return null;
}
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
async function liveCheck(env) {
  if (!env.DB || !env.NTFY_TOPIC) return;
  const r = await fetch(`${GH}/repos/${REPO}/contents/en-ligne/direct.json?ref=main`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' } });
  if (!r.ok) return;
  const now = Date.now(), D = await r.json();
  const on = (D.m || []).filter(e => e.ts && e.ts <= now && now <= e.ts + (e.sport === 'tennis' ? 5 : 3) * 3600e3);
  if (!on.length) return;
  const groups = {}; on.forEach(e => { const k = `${e.sport === 'soccer' ? 'soccer' : e.sport === 'tennis' ? 'tennis' : 'basketball'}/${e.lg}`; (groups[k] = groups[k] || []).push(e); });
  for (const [path, list] of Object.entries(groups)) {
    const sb = await fetch(`${ESPN}/${path}/scoreboard`).then(x => x.ok ? x.json() : null).catch(() => null);
    if (!sb) continue;
    const comps = [];
    (sb.events || []).forEach(ev => { (ev.competitions || []).forEach(c => comps.push({ ev, c })); (ev.groupings || []).forEach(g => (g.competitions || []).forEach(c => comps.push({ ev, c }))); });
    for (const e of list) {
      const hit = comps.find(x => String(x.c.id) === e.id || String(x.ev.id) === e.id); if (!hit) continue;
      const c = hit.c, stt = (c.status || hit.ev.status || {}), type = stt.type || {};
      if (type.state !== 'in') continue;
      const a = { sport: e.sport, fav: e.fav, p1: e.p1, p2: e.p2, lh: e.lh, la: e.la, fh: e.fh, bestOf: e.bestOf, match: { h: e.h, a: e.a, players: e.players } };
      let s = null;
      if (e.sport === 'soccer') {
        const H = (c.competitors || []).find(x => x.homeAway === 'home') || {}, A = (c.competitors || []).find(x => x.homeAway === 'away') || {};
        const ht = /HALFTIME/.test(type.name || ''), m = parseInt(stt.displayClock, 10);
        s = { gh: +H.score || 0, ga: +A.score || 0, ht, min: ht ? 45 : isNaN(m) ? null : m };
      } else if (e.sport === 'tennis') {
        const cs = c.competitors || [], nm = x => nrm((x.athlete && x.athlete.displayName) || (x.team && x.team.displayName) || '');
        const P = (e.players || []).map(n => cs.find(x => nm(x) === nrm(n)) || null);
        if (!P[0] || !P[1]) continue;
        const L0 = (P[0].linescores || []).map(x => +x.value), L1 = (P[1].linescores || []).map(x => +x.value), sets = [];
        L0.forEach((g, i) => { const o = L1[i]; if ((Math.max(g, o) >= 6 && Math.abs(g - o) >= 2) || Math.max(g, o) === 7) sets.push([g, o]); });
        s = { sets };
      } else {
        const H = (c.competitors || []).find(x => x.homeAway === 'home') || {}, A = (c.competitors || []).find(x => x.homeAway === 'away') || {};
        const per = +stt.period || 0, brk = /HALFTIME|END_PERIOD/.test(type.name || '');
        s = { ph: +H.score || 0, pa: +A.score || 0, per, brk, fracRem: per ? Math.max(0, (4 - per) / 4) : null };
      }
      const sit = situation(a, s); if (!sit) continue;
      const k = `l:${e.id}:${sit.key}`;
      if (await env.DB.get(k)) continue;
      await env.DB.put(k, '1', { expirationTtl: 86400 });
      const title = e.sport === 'tennis' ? (e.players || []).join(' - ') : `${(e.h || {}).short} - ${(e.a || {}).short}`;
      await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: env.NTFY_TOPIC, title: `⚡ Direct : ${title}`, message: sit.txt, tags: ['zap'] }) });
    }
  }
}

const SEC = { 'Strict-Transport-Security': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN' };

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/connexion' && req.method === 'POST') return login(req, env);
    if (url.pathname === '/deconnexion') return new Response(null, { status: 303, headers: { Location: '/', ...SEC, 'Set-Cookie': 'analyste=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' } });
    if (url.pathname === '/cgu') { // conditions générales : lisibles sans être connecté
      const res = await repoFile('cgu.html', env, ctx);
      const out = new Response(res.body, res);
      Object.entries(SEC).forEach(([k, v]) => out.headers.set(k, v));
      return out;
    }
    if (/^\/(manifest\.webmanifest|icons\/[\w.-]+\.(png|svg|ico))$/.test(url.pathname)) { // publics : le téléphone les lit sans être connecté (installation de l'app)
      const res = await repoFile(url.pathname.slice(1), env, ctx);
      const out = new Response(res.body, res);
      Object.entries(SEC).forEach(([k, v]) => out.headers.set(k, v));
      return out;
    }
    if (url.pathname === '/canal' && req.method === 'POST') return canal(req, env, ctx); // téléphone (MacroDroid) -> pronos des canaux
    const me = await session(req, env).catch(() => null);
    if (!me) return url.pathname.startsWith('/api/') ? json({ err: 'connexion' }, 401) : html(LOGIN(false), 401);
    if (url.pathname.startsWith('/api/')) return api(req, env, me, url.pathname.slice(1)).catch(e => json({ err: String(e.message || e) }, 500));
    let path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (path === '') path = 'index.html';
    if (path === 'procureur' || path === 'procureur/') path = 'procureur/index.html';
    if (!ALLOWED.some(re => re.test(path))) return new Response('Introuvable', { status: 404, headers: SEC });
    const res = await repoFile(path, env, ctx);
    const out = new Response(res.body, res);
    Object.entries(SEC).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  },
  async scheduled(event, env, ctx) {
    if (event.cron === '*/5 * * * *') { ctx.waitUntil(liveCheck(env).catch(() => null)); return; } // situations en direct
    if (event.cron === '*/30 * * * *') {
      if (await matchSoon(env).catch(() => false)) ctx.waitUntil(dispatch(env, 'compos.yml'));
    } else {
      // relevé des cotes : le script vérifie lui-même l'heure de Paris et ne refait rien s'il est complet
      ctx.waitUntil(dispatch(env, 'cotes.yml', { mode: 'auto' }));
    }
  },
};
