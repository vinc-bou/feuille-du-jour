/* L'Analyste — programme Cloudflare (Worker).
   1. Sert l'app à partir du dépôt GitHub privé, uniquement aux personnes autorisées (Cloudflare Access :
      connexion par code reçu par e-mail). Le jeton GitHub (lecture seule) reste un secret du Worker.
   2. Déclenche à l'heure les tâches GitHub : surveillance des compos (seulement près des matchs de la
      sélection) et relevé des cotes du matin — le planning de GitHub saute souvent des lancements. */

const REPO = 'vinc-bou/feuille-du-jour';
const GH = 'https://api.github.com';
// seuls ces fichiers du dépôt sont servis (jamais les scripts, le cache, les résultats du PC…)
const ALLOWED = [/^index\.html$/, /^manifest\.webmanifest$/, /^winamax\.json$/, /^js\/[\w.-]+\.js$/, /^css\/[\w.-]+\.css$/,
  /^icons\/[\w.-]+\.(png|svg|ico)$/, /^en-ligne\/[\w.-]+\.json$/];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon' };

/* ---------- Vérification de la connexion Cloudflare Access (jeton signé) ---------- */
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
let certs = null, certsAt = 0;
async function accessOk(req, env) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return false; // pas encore configuré : on refuse (fermé par défaut)
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) return false;
  const [h, p, sig] = jwt.split('.');
  if (!sig) return false;
  const head = JSON.parse(new TextDecoder().decode(b64u(h)));
  const pay = JSON.parse(new TextDecoder().decode(b64u(p)));
  const aud = Array.isArray(pay.aud) ? pay.aud : [pay.aud];
  if (!aud.includes(env.ACCESS_AUD) || !(pay.exp * 1000 > Date.now()) || pay.iss !== `https://${env.ACCESS_TEAM}.cloudflareaccess.com`) return false;
  if (!certs || Date.now() - certsAt > 3600e3) {
    certs = (await (await fetch(`https://${env.ACCESS_TEAM}.cloudflareaccess.com/cdn-cgi/access/certs`)).json()).keys;
    certsAt = Date.now();
  }
  const jwk = certs.find(k => k.kid === head.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(sig), new TextEncoder().encode(`${h}.${p}`));
}

/* ---------- Lecture d'un fichier du dépôt privé ---------- */
async function repoFile(path, env, ctx) {
  const cache = caches.default;
  const ck = new Request(`https://cache.local/${path}`);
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

const SEC = { 'Strict-Transport-Security': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN' };

export default {
  async fetch(req, env, ctx) {
    if (!(await accessOk(req, env).catch(() => false))) {
      return new Response('Accès réservé. Connectez-vous avec une adresse autorisée.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SEC } });
    }
    const url = new URL(req.url);
    let path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (path === '') path = 'index.html';
    if (!ALLOWED.some(re => re.test(path))) return new Response('Introuvable', { status: 404, headers: SEC });
    const res = await repoFile(path, env, ctx);
    const out = new Response(res.body, res);
    Object.entries(SEC).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  },
  async scheduled(event, env, ctx) {
    if (event.cron === '*/30 * * * *') {
      if (await matchSoon(env).catch(() => false)) ctx.waitUntil(dispatch(env, 'compos.yml'));
    } else {
      // relevé des cotes : le script vérifie lui-même l'heure de Paris et ne refait rien s'il est complet
      ctx.waitUntil(dispatch(env, 'cotes.yml', { mode: 'auto' }));
    }
  },
};
