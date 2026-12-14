import '../js/lecteur.js';
/* L'Analyste — programme Cloudflare (Worker).
   1. Sert l'app à partir du dépôt GitHub privé, uniquement aux personnes qui ont un compte
      (identifiant + mot de passe). Le jeton GitHub (lecture seule) reste un secret du Worker.
   2. Déclenche à l'heure les tâches GitHub : surveillance des compos (seulement près des matchs de la
      sélection) et relevé des cotes du matin — le planning de GitHub saute souvent des lancements. */

import { sportsData, nhlProps } from './sports.js';

const REPO = 'vinc-bou/feuille-du-jour';
const GH = 'https://api.github.com';
const CACHE_REV = '20261130-live';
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
// version des conditions générales : tout compte invité doit avoir accepté CETTE version pour ouvrir une session et télécharger l'app
const CGU_V = '2026-12-01';
const DAY = 86400e3, LIFE = 180;
async function hmac(env, msg) {
  // secret dédié aux sessions (SESSION_SECRET) : le changer déconnecte tout le monde sans toucher au mot de passe ; à défaut, l'ancien
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET ? 'session:' + env.SESSION_SECRET : 'analyste:' + env.APP_PASSWORD), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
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
const okId = id => /^[a-z0-9][a-z0-9._-]{1,23}$/.test(id);
const users = new Map(); // petit cache (60 s) pour ne pas lire l'espace KV à chaque fichier
async function getUser(env, id) {
  const c = users.get(id);
  if (c && Date.now() - c.t < 60e3) return c.u;
  const u = env.DB ? await env.DB.get('u:' + id, 'json') : null;
  users.set(id, { u, t: Date.now() });
  return u;
}
async function putUser(env, id, u) { await env.DB.put('u:' + id, JSON.stringify(u)); users.set(id, { u, t: Date.now() }); }
const SHARE0 = { paris: [], canaux: [], sources: [], installSf: false, iptv: false };
const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cleanIds = (v, fallback) => Array.isArray(v) ? [...new Set(v.map(x => String(x).slice(0, 200)))].slice(0, 2000) : fallback;

// activation d'un compte invité : lien à usage unique, mot de passe choisi par l'invité, CGU acceptées
async function invitation(req, env, url) {
  const tok = url.searchParams.get('t') || '';
  const pageErr = (m, c) => html(`<!doctype html><meta charset="utf-8"><title>Invitation</title><body style="font-family:system-ui;background:#0f1115;color:#eee;padding:24px"><p>${m}</p></body>`, c);
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(tok)) return pageErr('Lien invalide.', 400);
  const h = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok))));
  const inv = await env.DB.get('inv:' + h, 'json');
  if (!inv || inv.used || inv.exp < Date.now()) return pageErr('Ce lien a déjà été utilisé ou a expiré. Demandez un nouveau lien à l\'administrateur.', 410);
  if (req.method === 'GET') {
    return html(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Activer mon compte – L'Analyste</title>
<body style="font-family:system-ui;background:#0f1115;color:#eee;margin:0;padding:24px;max-width:460px">
<h1 style="font-size:22px">Activer mon compte</h1>
<p>Identifiant : <b>${inv.id}</b></p>
<form method="POST" action="/invitation?t=${tok}">
<p><label>Mot de passe (8 caractères au moins)<br><input name="mdp" type="password" minlength="8" required style="width:100%;padding:8px"></label></p>
<p><label><input type="checkbox" name="cgu" required> J'ai lu et j'accepte les <a href="/cgu" target="_blank">conditions générales d'utilisation</a>, y compris le point sur les paris visibles par l'administrateur (article 6).</label></p>
<p><button style="padding:10px 16px">Activer</button></p></form></body></html>`);
  }
  const f = await req.formData().catch(() => null);
  const mdp = String((f && f.get('mdp')) || '');
  if (!f || !f.get('cgu')) return pageErr('Vous devez accepter les conditions générales pour activer le compte.', 400);
  if (mdp.length < 8) return pageErr('Mot de passe trop court (8 caractères au moins).', 400);
  if (await getUser(env, inv.id)) return pageErr('Ce compte existe déjà.', 409);
  // marquer utilisé AVANT de créer, pour qu'un double envoi ne crée rien deux fois
  await env.DB.put('inv:' + h, JSON.stringify({ ...inv, used: true }), { expirationTtl: 86400 });
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  await putUser(env, inv.id, { salt, hash: await pbkdf2(mdp, salt), v: 1, created: Date.now(), last: null, cgu: { v: CGU_V, at: Date.now() } });
  return pageErr(`Compte activé. Vous pouvez vous connecter à <a href="/" style="color:#7cc4ff">L'Analyste</a> avec l'identifiant <b>${inv.id}</b>.`, 200);
}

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
    return (u ? String(u.v) === v : v === '0') ? { id, admin: true } : null;
  }
  const u = await getUser(env, id);
  // CGU : un compte qui n'a pas accepté la version en vigueur ne reçoit plus de session (donc plus d'application ni de fichiers)
  return u && String(u.v) === v && u.cgu && u.cgu.v === CGU_V ? { id, admin: false } : null;
}
async function cookieFor(env, id, v) {
  const exp = String(Date.now() + LIFE * DAY);
  return `analyste=${id}.${v}.${exp}.${await hmac(env, `${id}.${v}.${exp}`)}; Path=/; Max-Age=${LIFE * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

const LOGIN = (err, msg) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>L'Analyste</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#e8e8e8;font:16px system-ui,sans-serif}
form{background:#181b22;padding:28px;border-radius:14px;width:min(320px,86vw);display:grid;gap:14px}h1{margin:0;font-size:20px}
input,button{font:inherit;padding:12px;border-radius:9px;border:1px solid #333;background:#0f1115;color:inherit}button{background:#2f6fed;border:0;font-weight:600}
p{margin:0;color:#ff7a7a;font-size:14px}label{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:#b8bdc7;line-height:1.4}
input[type=checkbox]{padding:0;width:18px;height:18px;margin:0;flex:none}a{color:#7fb0ff}</style></head><body><form method="post" action="/connexion"><h1>L'Analyste</h1>
<input name="id" placeholder="Identifiant" autocomplete="username" autocapitalize="none" autofocus required>
<input type="password" name="mdp" placeholder="Mot de passe" autocomplete="current-password" required>
<label><input type="checkbox" name="cgu" required><span>Je suis majeur(e), j'ai lu et j'accepte les <a href="/cgu" target="_blank">conditions générales d'utilisation</a>. Jouer comporte des risques (aide : 09 74 75 13 13).</span></label>
${msg || err ? `<p>${msg || 'Identifiant ou mot de passe incorrect.'}</p>` : ''}<button>Entrer</button></form></body></html>`;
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
        // acceptation de la version en vigueur, horodatée, à chaque connexion où la case est cochée
        u.last = Date.now(); u.cgu = { v: CGU_V, at: Date.now() }; await putUser(env, id, u);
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
async function api(req, env, me, path, ctx) {
  if (req.method === 'GET' && path === 'api/nhl/props') return nhlProps(new URL(req.url).searchParams, ctx, json);
  if (req.method === 'GET' && ['api/nhl/matches', 'api/nhl/boxscore', 'api/volley/matches'].includes(path)) {
    return sportsData(path, new URL(req.url).searchParams, env, ctx, json);
  }
  if (req.method !== 'GET' && req.headers.get('X-Analyste') !== '1') return json({ err: 'refusé' }, 403);
  if (!env.DB) return json({ err: 'stockage absent' }, 503);
  if (path === 'api/espn' && req.method === 'GET') { // relais des données publiques ESPN (certaines refusent le navigateur)
    const u = new URL(req.url).searchParams.get('u') || '';
    if (!/^\/apis\/[\w./?=&%-]+$/.test(u) || u.includes('..')) return json({ err: 'adresse' }, 400);
    const ttl = /\/scoreboard(?:\?|$)|\/summary(?:\?|$)/.test(u) ? 55 : 900;
    const r = await fetch('https://site.api.espn.com' + u, { headers: { 'User-Agent': 'L-Analyste/1.0' }, cf: { cacheTtl: ttl, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `private, max-age=${Math.min(ttl, 600)}`, ...SEC } });
  }
  if (path === 'api/euro' && req.method === 'GET') { // relais de l'API officielle de l'Euroligue / EuroCup (calendrier et scores), lue en XML
    const q = new URL(req.url).searchParams, kind = q.get('kind') || '', code = q.get('code') || '';
    if (!['schedules', 'results'].includes(kind) || !/^[EU]\d{4}$/.test(code)) return json({ err: 'paramètres' }, 400);
    const r = await fetch(`https://api-live.euroleague.net/v1/${kind}?seasonCode=${code}`, { headers: { 'User-Agent': 'L-Analyste/1.0' }, cf: { cacheTtl: 300, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'private, max-age=300', ...SEC } });
  }
  if (path === 'api/fs' && req.method === 'GET') { // relais des résultats publiés par Flashscore (tous sports), pour régler les paris sans attendre
    const q = new URL(req.url).searchParams, sp = q.get('sp') || '', off = q.get('off') || '0', st = q.get('st') || '', hh = q.get('hh') || '', su = q.get('su') || '';
    if (!/^(1|3|4|5|7|8|12|14|15)$/.test(sp) || !/^-?[0-7]$/.test(off) || (st && !/^[A-Za-z0-9]{8}$/.test(st)) || (hh && !/^[A-Za-z0-9]{8}$/.test(hh)) || (su && !/^[A-Za-z0-9]{8}$/.test(su))) return json({ err: 'paramètres' }, 400);
    // st = statistiques d'un match (corners, cartons) pour régler les paris de n'importe quel championnat
    const r = await fetch(`https://www.flashscore.com/x/feed/${su ? `df_sui_${sp}_${su}` : st ? `df_st_${sp}_${st}` : hh ? `df_hh_${sp}_${hh}` : `f_${sp}_${off}_1_en_1`}`, { headers: { 'User-Agent': 'Mozilla/5.0', 'x-fsign': 'SW9D1eZo' }, cf: { cacheTtl: 55, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=55', ...SEC } });
  }
  if (path === 'api/pin' && req.method === 'GET') { // Pinnacle en direct (API publique « guest », sans clé) : juste prix de chaque match, sans marge
    const sp = +new URL(req.url).searchParams.get('sp');
    if (![29, 33, 4, 19, 18, 34, 10, 28, 27, 15].includes(sp)) return json({ err: 'sport' }, 400);
    return json(await pinLive(sp));
  }
  if (path === 'api/bourse' && req.method === 'GET') { // bourse Matchbook en direct (API publique, sans compte) : prix entre parieurs
    const sp = +new URL(req.url).searchParams.get('sp');
    if (!MB_SPORT[sp]) return json({ err: 'sport' }, 400);
    return json(await bourseLive(sp));
  }
  if (path === 'api/fpl' && req.method === 'GET') { // état des joueurs de Premier League (Fantasy Premier League, officiel et public)
    const r = await fetch('https://fantasy.premierleague.com/api/bootstrap-static/', { headers: { 'User-Agent': 'Mozilla/5.0' }, cf: { cacheTtl: 1800, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=1800', ...SEC } });
  }
  if (path === 'api/fm' && req.method === 'GET') { // relais FotMob (fiches équipes et joueurs : classements, xG, statistiques et centiles)
    const u = new URL(req.url).searchParams.get('u') || '';
    if (!/^data\/(search\/suggest\?term=[^&]{1,60}|playerData\?id=\d{1,9}|teams\?id=\d{1,9}|leagues\?id=\d{1,9}|matchDetails\?matchId=\d{1,9})$/.test(u)) return json({ err: 'paramètres' }, 400);
    // FotMob a fermé son API (401, interdite aux programmes par son robots.txt) : on lit ses PAGES publiques, rendues telles
    // quelles en TEXTE (jamais en HTML) ; l'app en tire les données. Seule la recherche passe encore par l'API.
    const m = u.match(/^data\/(\w+)\?\w+=(\d+)$/), PAGE = { playerData: i => `players/${i}/x`, teams: i => `teams/${i}/overview/x`, leagues: i => `leagues/${i}/overview/x`, matchDetails: i => `match/${i}` };
    const r = await fetch(`https://www.fotmob.com/${m ? PAGE[m[1]](m[2]) : `api/${u}`}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, cf: { cacheTtl: 3600, cacheEverything: true } });
    return new Response(r.body, { status: r.status, headers: { 'Content-Type': `${m ? 'text/plain' : 'application/json'}; charset=utf-8`, 'Cache-Control': 'private, max-age=3600', ...SEC } });
  }
  if (path === 'api/actu' && req.method === 'GET') { // actualité en français d'un club (flux public Google Actualités)
    const q = (new URL(req.url).searchParams.get('q') || '').replace(/["<>]/g, '').trim().slice(0, 60);
    if (!q) return json([]);
    const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`"${q}" when:14d`)}&hl=fr&gl=FR&ceid=FR:fr`,
      { headers: { 'User-Agent': 'L-Analyste/1.0' }, cf: { cacheTtl: 1800, cacheEverything: true } });
    if (!r.ok) return json([]);
    const x = await r.text();
    const tag = (s, t) => { const m = s.match(new RegExp(`<${t}[^>]*>([^]*?)</${t}>`)); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;|&gt;/g, '').trim() : ''; };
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
  if (path === 'api/erreurs' && me.admin) { // journal d'erreurs : lecture, et nettoyage (?reglees=1 : seulement les réglées)
    const ks = (await env.DB.list({ prefix: 'e:', limit: 500 })).keys, out = [];
    for (const k of ks) { const v = await env.DB.get(k.name, 'json'); if (v) out.push(v); }
    if (req.method === 'DELETE') {
      const seul = new URL(req.url).searchParams.get('reglees') === '1';
      for (const v of out) if (!seul || v.resolu) await env.DB.delete(v.id);
      return json({ ok: true });
    }
    out.sort((a, b) => (b.dernier || 0) - (a.dernier || 0));
    return json({ erreurs: out });
  }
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
  // ---- partages : l'administrateur choisit ce que chaque invité voit (par défaut : rien) ----
  if (path === 'api/partages' && me.admin) {
    if (req.method === 'GET') { // liste des invités et de leurs partages
      const out = [];
      for (const k of (await env.DB.list({ prefix: 'u:' })).keys) {
        const id = k.name.slice(2); if (id === ADMIN(env)) continue;
        out.push({ id, partages: (await env.DB.get('sh:' + id, 'json')) || SHARE0 });
      }
      return json(out);
    }
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || '').trim().toLowerCase();
    if (!(await getUser(env, id))) return json({ err: 'compte introuvable' }, 404);
    const cur = (await env.DB.get('sh:' + id, 'json')) || SHARE0;
    const nw = { ...cur, paris: cleanIds(b.paris, cur.paris), canaux: cleanIds(b.canaux, cur.canaux), sources: cleanIds(b.sources, cur.sources),
      installSf: b.installSf === undefined ? cur.installSf : !!b.installSf, iptv: b.iptv === undefined ? cur.iptv : !!b.iptv, at: Date.now() };
    await env.DB.put('sh:' + id, JSON.stringify(nw));
    return json({ ok: true, partages: nw }); // effet immédiat : vérifié à chaque lecture
  }
  if (path === 'api/invitation' && me.admin && req.method === 'POST') { // lien d'activation à usage unique
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || '').trim().toLowerCase();
    if (!okId(id) || id === ADMIN(env)) return json({ err: 'Identifiant invalide.' }, 400);
    if (await getUser(env, id)) return json({ err: 'Ce compte existe déjà.' }, 409);
    const tok = b64u(crypto.getRandomValues(new Uint8Array(32)));
    const h = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok))));
    await env.DB.put('inv:' + h, JSON.stringify({ id, exp: Date.now() + 15 * 86400e3, used: false, created: Date.now() }), { expirationTtl: 15 * 86400 });
    await env.DB.put('sh:' + id, JSON.stringify({ ...SHARE0, at: Date.now() })); // rien partagé à la création
    return json({ ok: true, lien: `/invitation?t=${tok}`, expire_dans_jours: 15 });
  }
  // ---- espace de l'invité : lecture seule de ce qui lui est partagé ----
  if (path === 'api/partages/moi' && req.method === 'GET') {
    if (me.admin) return json({ err: 'réservé aux invités' }, 403);
    const sh = (await env.DB.get('sh:' + me.id, 'json')) || SHARE0;
    // paris de l'administrateur : seulement ceux cochés, et seulement les champs utiles (jamais le reste de l'historique)
    const adm = (await env.DB.get('d:' + ADMIN(env), 'json')) || {};
    const hist = (adm.data && Array.isArray(adm.data.history)) ? adm.data.history : [];
    const pick = hist.map(([, v]) => v).filter(v => v && v.bet && sh.paris.includes(String(v.bet.id)))
      .map(v => ({ id: v.bet.id, label: v.bet.label, matchName: v.bet.matchName, comp: v.bet.comp, sport: v.bet.sport, ts: v.bet.ts, wx: v.bet.wx || null, day: v.day, result: v.result || null }));
    return json({ paris: pick, canaux: sh.canaux, sources: sh.sources, installSf: sh.installSf, iptv: sh.iptv });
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
async function repoFile(path, env, ctx, ver) {
  const cache = caches.default;
  // Une révision explicite évite de resservir un ancien JavaScript après un déploiement ; la version du fichier (?v=…,
  // changée dans index.html à chaque modification) fait partie de la clé : un nouveau ?v est relu tout de suite sur GitHub
  // (avant le 14/12, l'ancien code restait servi jusqu'à 10 min après la mise en ligne).
  const vv = ver && /^[\w.-]{1,20}$/.test(ver) ? `?v=${ver}` : '';
  const ck = new Request(`https://cache.local/${CACHE_REV}/${path}${vv}`);
  const hit = await cache.match(ck);
  if (hit) return hit;
  // dernière bonne copie, resservie si GitHub ne répond pas (sinon un seul fichier raté = app plantée)
  const sk = new Request(`https://cache.local/secours/${path}`);
  let r = null, st = 0;
  // à l'ouverture, ~50 fichiers sont demandés d'un coup : GitHub en refuse parfois un (surcharge) → on réessaie
  for (let i = 0; i < 3 && !r; i++) {
    if (i) await new Promise(s => setTimeout(s, 400 * i + Math.random() * 400));
    const x = await fetch(`${GH}/repos/${REPO}/contents/${path}?ref=main`, {
      headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' },
    }).catch(() => null);
    st = x ? x.status : 0;
    if (st === 404) return new Response('Introuvable', { status: 404 });
    if (x && x.ok) r = x;
  }
  if (!r) {
    const old = await cache.match(sk);
    // jamais gardée par le navigateur : la vraie version reviendra au prochain chargement
    if (old) return new Response(old.body, { headers: { 'Content-Type': old.headers.get('Content-Type'), 'Cache-Control': 'no-store' } });
    return new Response(`Indisponible (GitHub ${st || 'injoignable'})`, { status: 502 });
  }
  const ext = path.split('.').pop();
  // données : 60 s en cache ; fichiers de l'app : 10 min (ils sont versionnés ?v=…)
  const data = path.startsWith('en-ligne/');
  const ttl = data ? 60 : path === 'index.html' ? 60 : 600;
  const body = await r.arrayBuffer();
  const type = TYPES[ext] || 'application/octet-stream';
  ctx.waitUntil(Promise.all([
    cache.put(ck, new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': `max-age=${ttl}` } })),
    // copie de secours : 1 h pour les données (jamais de vieilles cotes), 7 jours pour les fichiers de l'app
    cache.put(sk, new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': `max-age=${data ? 3600 : 604800}` } })),
  ]));
  return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': `private, max-age=${Math.min(ttl, 60)}` } });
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
const ABSENTE = 'Analyse du jour absente : relancée par le serveur', MUET = 'Aucun programme du jour reçu du téléphone';
// un téléphone arrêté ne peut pas signaler sa propre panne : le serveur regarde le matin et à midi si le programme est du jour
/* Pinnacle (même calcul que outils/sources.py) : matchs à venir d'un sport, cotes principales converties en probabilités
   sans marge. Mis en cache 5 min par Cloudflare : l'app compare ainsi les cotes Winamax à un juste prix récent. */
async function pinLive(sp) {
  const base = `https://guest.api.arcadia.pinnacle.com/0.1/sports/${sp}/`;
  const get = u => fetch(base + u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, cf: { cacheTtl: 300, cacheEverything: true } }).then(r => r.ok ? r.json() : null).catch(() => null);
  const [M, P] = await Promise.all([get('matchups?withSpecials=false'), get('markets/straight?primaryOnly=true&withSpecials=false')]);
  if (!Array.isArray(M) || !Array.isArray(P)) return { made: Math.floor(Date.now() / 1000), ev: [], err: 'Pinnacle indisponible' };
  const dec = us => 1 + (us > 0 ? us / 100 : 100 / -us);
  const fair = c => { const inv = c.map(x => 1 / x), s = inv.reduce((a, b) => a + b, 0); return inv.map(x => +(x / s).toFixed(4)); };
  const par = new Map();
  P.forEach(m => { if (m.period === 0 && !m.isAlternate && m.type === 'moneyline') par.set(m.matchupId, m); });
  const ev = [];
  for (const x of M) {
    if (x.type !== 'matchup' || x.parentId || x.isLive) continue;
    const parts = Object.fromEntries((x.participants || []).map(p => [p.alignment, p.name]));
    const m = par.get(x.id); if (!parts.home || !parts.away || !m) continue;
    const pr = Object.fromEntries((m.prices || []).map(p => [p.designation, p.price]));
    if (pr.home == null || pr.away == null) continue;
    const keys = pr.draw != null ? ['home', 'draw', 'away'] : ['home', 'away'];
    const c = keys.map(k => dec(pr[k])), f = fair(c);
    ev.push({ lg: x.league && x.league.name, t: Date.parse(x.startTime), h: parts.home, a: parts.away,
      ml: Object.fromEntries(keys.map((k, i) => [k[0], f[i]])), c: Object.fromEntries(keys.map((k, i) => [k[0], +c[i].toFixed(3)])) });
  }
  return { made: Math.floor(Date.now() / 1000), ev };
}

// Bourse Matchbook : même calcul que bourse() de outils/sources.py. Clé = numéro de sport Pinnacle.
// 1N2 (foot, hockey hors prolongation, rugby, handball) ou vainqueur (autres sports), comme le pari principal Winamax.
const MB_SPORT = { 29: '15', 33: '9', 4: '4', 19: '6', 18: '1326054153540017', 34: '1939998342510016', 10: '116', 28: '120', 27: '18', 15: '1' };
const MB_1N2 = new Set([29, 19, 27, 18]);
async function bourseLive(sp) {
  const made = Math.floor(Date.now() / 1000), fin = Date.now() + 36 * 3600e3;
  let st = 0;
  const d = await fetch(`https://api.matchbook.com/edge/rest/events?sport-ids=${MB_SPORT[sp]}&states=open&per-page=500&include-prices=true&price-depth=1&market-types=one_x_two,money_line&before=${fin}`,
    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', Accept: 'application/json',
      'Accept-Language': 'en-GB,en;q=0.9', Referer: 'https://www.matchbook.com/', Origin: 'https://www.matchbook.com' },
      cf: { cacheTtlByStatus: { '200-299': 180, '300-599': 0 }, cacheEverything: true } })
    .then(r => { st = r.status; return r.ok ? r.json() : null; }).catch(e => { st = String(e).slice(0, 80); return null; });
  if (!d || !Array.isArray(d.events)) return { made, ev: [], err: `bourse indisponible (${st})` };
  const ev = [];
  for (const e of d.events) {
    if (e['in-running-flag']) continue;
    const mk = (e.markets || []).filter(m => (m['market-type'] === 'one_x_two' || m['market-type'] === 'money_line') && m.status === 'open')
      .sort((x, y) => ((x['market-type'] === 'one_x_two') !== MB_1N2.has(sp)) - ((y['market-type'] === 'one_x_two') !== MB_1N2.has(sp)));
    // marché liquide seulement : écart serré entre la cote pour parier et la cote pour contrer
    if (!mk.length || !((mk[0]['back-overround'] || 999) <= 105) || !((mk[0]['lay-overround'] || 0) >= 95)) continue;
    let h, a;
    if (e.name.includes(' vs ')) [h, a] = [e.name.slice(0, e.name.indexOf(' vs ')), e.name.slice(e.name.indexOf(' vs ') + 4)];
    else if (e.name.includes(' at ')) [a, h] = [e.name.slice(0, e.name.indexOf(' at ')), e.name.slice(e.name.indexOf(' at ') + 4)]; // « extérieur at domicile »
    else continue;
    const p = {}, autres = [];
    let ok = true;
    for (const r of mk[0].runners || []) {
      const b = (r.prices || []).find(x => x.side === 'back'), l = (r.prices || []).find(x => x.side === 'lay');
      if (!b || !l) { ok = false; break; }
      const v = (1 / b.odds + 1 / l.odds) / 2;
      if (r.name.toLowerCase() === 'draw') p.d = v; else if (r.name === h) p.h = v; else if (r.name === a) p.a = v; else autres.push(v);
    }
    if (!ok) continue;
    for (const k of ['h', 'a']) if (p[k] == null && autres.length) p[k] = autres.shift(); // noms différents : ordre de la bourse
    if (p.h == null || p.a == null || autres.length) continue;
    const s = Object.values(p).reduce((x, y) => x + y, 0);
    const lg = ((e['meta-tags'] || []).find(t => t.type === 'COMPETITION') || {}).name || '';
    ev.push({ lg, t: Date.parse(e.start), h, a, ml: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, +(v / s).toFixed(4)])), v: Math.round(mk[0].volume || 0) });
  }
  return { made, ev };
}

async function telephoneMuet(env, jour, h) {
  const r = await fetch(`${GH}/repos/${REPO}/contents/en-ligne/programme-winamax.json?ref=main`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'L-Analyste-worker' },
  });
  if (!r.ok) return;
  const d = await r.json();
  if (String(d.day) === jour) return regler(env, 'programme-winamax', MUET);
  await trace(env, 'programme-winamax', MUET, `à ${h} le ${jour}, le dernier reçu date du ${d.day} : rouvrir Termux et relancer « crond »`);
}
// marque réglée UNE panne précise (sans toucher aux autres de la même source)
async function regler(env, source, titre) {
  if (!env.DB) return;
  const id = await idPanne(source, titre), v = await env.DB.get(id, 'json');
  if (v && !v.resolu) { v.resolu = Date.now(); await env.DB.put(id, JSON.stringify(v), { expirationTtl: 30 * 864e2 }); }
}
const idPanne = async (source, titre) => 'e:' + hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source + '\n' + titre)))).slice(0, 16);
// GitHub saute parfois TOUS ses déclenchements planifiés de la nuit (vu le 2 décembre) : le serveur, ponctuel, vérifie que
// l'analyse du jour existe à 0 h 30, 1 h 30, 3 h et 6 h (Paris) et la lance sinon. Créneaux espacés : jamais deux en parallèle.
async function analyseManquante(env, when) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(when)).map(x => [x.type, x.value]));
  const h = `${p.hour}:${p.minute}`;
  if (['07:00', '12:00'].includes(h)) return telephoneMuet(env, p.year + p.month + p.day, h);
  if (!['00:30', '01:30', '03:00', '06:00'].includes(h)) return;
  const jour = p.year + p.month + p.day;
  const r = await fetch(`${GH}/repos/${REPO}/contents/en-ligne/${jour}.json?ref=main`, {
    method: 'HEAD', headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'L-Analyste-worker' },
  });
  if (r.status === 200) return regler(env, 'serveur', ABSENTE); // l'analyse est là : la relance a réussi
  if (r.status !== 404) return;
  const s = await dispatch(env, 'analyse.yml');
  await trace(env, 'serveur', ABSENTE, `${jour} à ${p.hour}:${p.minute} (réponse GitHub ${s})`);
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

/* Journal d'erreurs (Réglages, administrateur). Chaque source (téléphone, PC, GitHub, Worker) signale ses pannes ici :
   POST /erreur avec le jeton CANAL_TOKEN et {source, titre, detail} ; {source, ok:true} marque les pannes de cette source comme réglées.
   Une même panne répétée n'ajoute pas de ligne : elle compte (n) et garde la première et la dernière date. Conservé 60 jours. */
async function trace(env, source, titre, detail) {
  if (!env.DB) return;
  source = String(source || '?').slice(0, 40); titre = String(titre || '').slice(0, 160); detail = String(detail || '').slice(0, 600);
  const id = await idPanne(source, titre);
  const cur = await env.DB.get(id, 'json'), now = Date.now();
  const ouvert = cur && !cur.resolu;
  await env.DB.put(id, JSON.stringify({ id, source, titre, detail, premier: ouvert ? cur.premier : now, dernier: now, n: ouvert ? cur.n + 1 : 1, resolu: null }), { expirationTtl: 60 * 864e2 });
}
async function erreur(req, env) {
  const tok = req.headers.get('X-Canal-Token') || '';
  if (!env.CANAL_TOKEN || !env.DB || !same(tok, env.CANAL_TOKEN)) return json({ err: 'refusé' }, 403);
  let b = null;
  try { b = JSON.parse(await req.text()); } catch (e) { return json({ err: 'JSON attendu' }, 400); }
  if (!b || !b.source) return json({ err: 'source manquante' }, 400);
  if (b.ok) { // la source fonctionne de nouveau : ses pannes ouvertes sont marquées réglées
    let n = 0;
    for (const k of (await env.DB.list({ prefix: 'e:', limit: 500 })).keys) {
      const v = await env.DB.get(k.name, 'json');
      if (v && !v.resolu && v.source === String(b.source).slice(0, 40)) { v.resolu = Date.now(); await env.DB.put(k.name, JSON.stringify(v), { expirationTtl: 30 * 864e2 }); n++; }
    }
    return json({ ok: true, reglees: n });
  }
  await trace(env, b.source, b.titre, b.detail);
  return json({ ok: true });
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
  const txt = String((b && (b.texte || b.text)) || (!b ? raw : '') || '').trim();
  const name = String((b && (b.canal || b.title)) || q.get('canal') || req.headers.get('X-Canal-Nom') || '').trim().slice(0, 120);
  if (!txt) return json({ err: 'texte vide' }, 400);
  // anti-doublon : le même message peut arriver du PC (canaux_pc.py) et du téléphone (MacroDroid, texte parfois tronqué)
  const messageId = q.get('message_id');
  const identified = /^\d+$/.test(messageId || '') && Number(q.get('at')) > 0;
  const fp = name + '\n' + txt;
  if (!identified && fp.length >= 8) {
    const dk = 'd:' + hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fp)))).slice(0, 32);
    if (await env.DB.get(dk)) return json({ ok: true, doublon: true });
    await env.DB.put(dk, '1', { expirationTtl: 1800 });
  }
  // ?at= : heure réelle d'un message rattrapé (écoute du PC relancée après une coupure), 3 jours au plus
  const now = Date.now(), atq = +q.get('at'), at = atq > now - 3 * 864e5 && atq <= now ? atq : now;
  const suffix = identified ? encodeURIComponent(name) + ':' + messageId : hex(crypto.getRandomValues(new Uint8Array(3)));
  const key = 'c:' + String(9e15 - at).padStart(16, '0') + ':' + suffix;
  if (q.get('ia_seul') === '1') { // OBSERVATION : étiquettes de l'IA locale (PC) jointes à un message déjà reçu ; aucun nouveau verdict ni notification
    const ia = b && Array.isArray(b.ia) ? b.ia.slice(0, 40).map(x => ({ l: String((x && x.l) || '').slice(0, 60), t: String((x && x.t) || '').slice(0, 12) })) : null;
    const old = identified ? await env.DB.get(key, 'json') : null;
    if (!old || !ia) return json({ ok: true, ignore: true });
    await env.DB.put(key, JSON.stringify({ ...old, ia }), { expirationTtl: 180 * 86400 });
    return json({ ok: true, ia: ia.length });
  }
  await env.DB.put(key, JSON.stringify({ at, canal: name, texte: txt }), { expirationTtl: 180 * 86400 });
  // message rattrapé de plus de 3 h : verdict enregistré, sans notification (pas d'avalanche d'alertes périmées)
  if (ctx) ctx.waitUntil(verdict(env, key, { at, canal: name, texte: txt }, { now: at, silent: q.get('replay') === '1' || now - at > 3 * 3600e3 }).catch(() => null));
  return json({ ok: true });
}

/* Lecteur des messages : js/lecteur.js (commun avec l'app) */
const { nrm, words, lireMessage, odx } = globalThis.Lecteur;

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
  const cur = opt.save !== false ? await env.DB.get(key, 'json') : null, keepIa = cur && cur.ia ? { ia: cur.ia } : {}; // étiquettes de l'IA locale déjà jointes : on les garde
  if (!legs.length) { if (opt.save !== false && opt.relire) await env.DB.put(key, JSON.stringify({ at: rec.at, canal: rec.canal, texte: rec.texte, ...keepIa }), { expirationTtl: 180 * 86400 }); return legs; }
  const ICON = { suivre: '✅ Suivre', non: '❌ Ne pas suivre', mini: '⏳ Prendre à', attendre: '⏸ Attendre', nr: '❔ Non reconnu' };
  const msg = legs.map(l => l.v === 'nr' ? `❔ ${l.line.slice(0, 80)} : ${l.why}` : `${ICON[l.v]}${l.v === 'mini' ? '' : ' :'} ${l.label} (${l.match}) — l’app ${Math.round(l.p * 100)} %, ${l.why}${l.edge ? `, avantage ${Math.round(l.edge * 100)} %` : ''}`).join('\n');
  const main = legs.some(l => l.v === 'suivre') ? 'Suivre' : legs.some(l => l.v === 'non') ? 'Ne pas suivre' : legs.some(l => l.v === 'mini' || l.v === 'attendre') ? 'À surveiller' : 'Non reconnu';
  if (opt.save !== false) await env.DB.put(key, JSON.stringify({ at: rec.at, canal: rec.canal, texte: rec.texte, verdict: main, legs, ...keepIa }), { expirationTtl: 180 * 86400 });
  // téléphone : seulement les très gros coups (cote du canal nettement au-dessus de la cote mini, avantage affiché ≥ 12 %
  // et < 25 %, cote ≥ 1,40, pas de buteur). Tout le reste est visible dans l'onglet Canaux, sans notification.
  const gros = legs.filter(l => l.v === 'suivre' && l.odd >= 1.40 && l.settle && !['scorer', 'player'].includes(l.settle.k) && l.p * l.odd - 1 >= 0.12 && l.p * l.odd - 1 < 0.25);
  if (!opt.silent && env.NTFY_TOPIC && gros.length) await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: env.NTFY_TOPIC, title: `🔥 Gros coup · ${rec.canal || 'Canal'}`, priority: 4, tags: ['fire'],
      message: gros.map(l => `${l.label} (${l.match}) à ${odx(l.odd)} : l’app ${Math.round(l.p * 100)} %, cote mini ${odx(l.min)}, avantage ${Math.round((l.p * l.odd - 1) * 100)} %`).join('\n') + '\nCote du canal (son bookmaker) : sur Winamax, prends seulement au-dessus de la cote mini.' }) });
  return legs;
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
  // toutes les issues avec leur cote minimum en live, de la plus probable à la moins probable : l'app ne voit pas
  // la cote live, c'est à toi de prendre l'issue que Winamax paie au-dessus de son minimum (souvent l'autre équipe)
  const offre = l => l.filter(([, p]) => p >= 0.05 && p <= 0.97).sort((x, y) => y[1] - x[1]).map(([n, p]) => `${n} ${Math.round(p * 100)} % → cote mini ${odx(liveMin(p))}`).join(' · ');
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
    const H = a.match.h.short, A = a.match.a.short, lead = s.gh > s.ga ? H : A;
    return { key: `${s.gh}-${s.ga}`, p: pw, pre, min: liveMin(pw), txt: `${fav.short} ${behind ? 'est mené' : 'est accroché'} ${s.gh}-${s.ga} ${s.ht ? 'à la mi-temps' : `à la ${s.min}e`} (avant-match ${Math.round(pre * 100)} % pour ${fav.short}). Chances maintenant : ${offre([[`Victoire ${H}`, P.p1], ['Nul', P.pX], [`Victoire ${A}`, P.p2], ...(behind ? [[`${lead} ou nul`, (lead === H ? P.p1 : P.p2) + P.pX], [`${fav.short} ou nul`, pdc]] : [])])}. Prends seulement une issue payée au moins à sa cote mini sur Winamax.` };
  }
  if (a.sport === 'tennis' && s.sets) {
    const F = a.fav.side, pre = a.fav.pWin, bo = a.bestOf || 3;
    if (!(pre >= 0.6)) return null;
    const won = s.sets.filter(x => x[F] > x[1 - F]).length, lost = s.sets.length - won;
    if (!(lost > won)) return null;
    const pw = tennisP(pre, bo, won, lost);
    if (pw < 0.12) return null;
    const pl = (a.players || ((a.match && a.match.players) || []).map(x => x.name)), other = pl.find(n => n && n !== a.fav.name) || 'l’adversaire';
    return { key: `sets${won}-${lost}`, p: pw, pre, min: liveMin(pw), txt: `${a.fav.name} perd ${won}-${lost} en sets (${s.sets.map(x => `${x[0]}-${x[1]}`).join(' ')}), avant-match ${Math.round(pre * 100)} %. Chances maintenant : ${offre([[a.fav.name, pw], [other, 1 - pw]])}. Prends seulement un joueur payé au moins à sa cote mini sur Winamax.` };
  }
  if (a.sport === 'basket' && s.fracRem != null && s.brk) {
    const F = a.fav.side, pre = a.fav.pWin, fav = F === 'h' ? a.match.h : a.match.a;
    if (!(pre >= 0.55)) return null;
    const diff = F === 'h' ? s.ph - s.pa : s.pa - s.ph;
    if (diff > -6) return null;
    const pw = basketP(pre, diff, s.fracRem);
    if (pw < 0.12 || pw > 0.9) return null;
    const oth = F === 'h' ? a.match.a : a.match.h;
    return { key: `q${s.per}`, p: pw, pre, min: liveMin(pw), txt: `${fav.short} est mené de ${-diff} points ${s.per === 2 ? 'à la mi-temps' : `après le ${s.per}e quart-temps`} (${s.ph}-${s.pa}), avant-match ${Math.round(pre * 100)} %. Chances maintenant (prolongation incluse) : ${offre([[fav.short, pw], [oth.short, 1 - pw]])}. Prends seulement une équipe payée au moins à sa cote mini sur Winamax.` };
  }
  return null;
}
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
async function liveCheck(env) {
  if (!env.DB || !env.NTFY_TOPIC || env.LIVE_NTFY !== '1') return; // alertes téléphone en direct coupées (voir plus bas)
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
      // plus de notification téléphone (souhait de l'utilisateur : seulement les très gros coups) ; la situation reste
      // affichée dans l'onglet En direct de l'app. Remettre LIVE_NTFY = "1" dans les variables du Worker pour les réactiver.
      if (env.LIVE_NTFY !== '1') continue;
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
    if (url.pathname === '/erreur' && req.method === 'POST') return erreur(req, env); // PC, téléphone, GitHub -> journal d'erreurs
    if (url.pathname === '/canal' && req.method === 'POST') return canal(req, env, ctx); // téléphone (MacroDroid) -> pronos des canaux
    if (url.pathname === '/invitation') return invitation(req, env, url);
    const me = await session(req, env).catch(() => null);
    if (!me) return url.pathname.startsWith('/api/') ? json({ err: 'connexion' }, 401) : html(LOGIN(false), 401);
    if (url.pathname.startsWith('/api/')) return api(req, env, me, url.pathname.slice(1), ctx).catch(e => { console.error(e); ctx.waitUntil(trace(env, 'serveur', url.pathname + ' : ' + (e && e.message || e), String(e && e.stack || '')).catch(() => {})); return json({ err: 'Erreur du serveur, réessayez.' }, 500); });
    let path;
    try { path = decodeURIComponent(url.pathname).replace(/^\/+/, ''); } catch (e) { return new Response('Adresse invalide', { status: 400, headers: SEC }); }
    if (path === '') path = 'index.html';
    if (path === 'procureur' || path === 'procureur/') path = 'procureur/index.html';
    if (!ALLOWED.some(re => re.test(path))) return new Response('Introuvable', { status: 404, headers: SEC });
    const res = await repoFile(path, env, ctx, url.searchParams.get('v'));
    const out = new Response(res.body, res);
    Object.entries(SEC).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  },
  async scheduled(event, env, ctx) {
    if (event.cron === '*/5 * * * *') { ctx.waitUntil(liveCheck(env).catch(() => null)); return; } // situations en direct
    if (event.cron === '*/30 * * * *') {
      ctx.waitUntil(analyseManquante(env, event.scheduledTime).catch(() => null));
      if (await matchSoon(env).catch(() => false)) ctx.waitUntil(dispatch(env, 'compos.yml'));
    } else {
      // relevé des cotes : le script vérifie lui-même l'heure de Paris et ne refait rien s'il est complet
      ctx.waitUntil(dispatch(env, 'cotes.yml', { mode: 'auto' }));
    }
  },
};
