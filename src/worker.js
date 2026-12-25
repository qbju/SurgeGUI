// SurgeGUI edge: serves the app and relays /api/s/* to the Surge API (which sends no CORS headers).
// Nothing is stored here; credentials only pass through.
import HTML from './index.html.txt';
import FMT from './fmt.js.txt';
import APP from './app.js.txt';
import { mcp } from './mcp.js';

const UPSTREAM = 'https://surge.surge.sh';
const PASS_REQ = ['authorization', 'content-type', 'accept', 'version', 'file-count', 'project-size', 'carry-ticket', 'argv'];
// Build id: build.sh defines __BUILD__ as a SHA-256 of every shipped file; the fallback only covers unbundled runs.
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : String(HTML.length + APP.length + FMT.length);
const PASS_RES = ['content-type', 'reason', 'x-total-count'];

export default {
  async fetch(req, env = {}) {
    const url = new URL(req.url);
    if (env.SITE_PASSWORD) {
      const gate = await guard(req, url, env.SITE_PASSWORD);
      if (gate) return gate;
    }
    return route(req, url, env);
  },
};

// Optional password gate: set the SITE_PASSWORD secret to lock the whole deployment (cookie, 30 days).
// The cookie is a random session id + expiry, signed with HMAC-SHA256 under a key derived from the password with PBKDF2,
// so every login gets a different cookie and a leaked cookie is costly to brute-force. Use a long random password anyway.
let gateKey = null, gateFor = null;
async function gateHmac(pass) {
  if (gateFor !== pass) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    gateKey = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('surgegui-site-gate-v2'), iterations: 100000 }, base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
    gateFor = pass;
  }
  return gateKey;
}
const hex = u8 => [...new Uint8Array(u8)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array((s.match(/../g) || []).map(h => parseInt(h, 16)));
async function gateCookie(pass) {
  const id = hex(crypto.getRandomValues(new Uint8Array(16))), exp = Math.floor(Date.now() / 1000) + 2592000, msg = `${id}.${exp}`;
  return `${msg}.${hex(await crypto.subtle.sign('HMAC', await gateHmac(pass), new TextEncoder().encode(msg)))}`;
}
async function gateValid(pass, v) {
  const m = /^([0-9a-f]{32})\.(\d{1,12})\.([0-9a-f]{64})$/.exec(v || ''); if (!m || +m[2] < Date.now() / 1000) return false;
  return crypto.subtle.verify('HMAC', await gateHmac(pass), unhex(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
}
async function guard(req, url, pass) {
  if (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return null; // MCP carries its own Surge token
  const ck = (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith('sgp='));
  if (ck && await gateValid(pass, ck.slice(4))) return null;
  let bad = false;
  if (url.pathname === '/__auth' && req.method === 'POST') {
    const f = await req.formData().catch(() => null);
    if (f && f.get('p') === pass) return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': `sgp=${await gateCookie(pass)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
    bad = true;
  }
  if (url.pathname.startsWith('/api/')) return new Response('locked', { status: 401 });
  if (url.pathname === '/favicon.svg') return null;
  const acceptLanguage = (req.headers.get('accept-language') || '').toLowerCase();
  const language = /^zh(?:-|,|$)/.test(acceptLanguage) ? 'zh-CN' : /^en(?:-|,|$)/.test(acceptLanguage) ? 'en' : 'ja';
  const text = language === 'zh-CN' ? { password: '密码', invalid: '密码错误', continue: '继续' }
    : language === 'en' ? { password: 'Password', invalid: 'Incorrect password', continue: 'Continue' }
      : { password: 'パスワード', invalid: 'パスワードが違います', continue: '続ける' };
  return new Response(`<!doctype html><html lang=${language}><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Surge GUI</title><link rel=icon href=/favicon.svg><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#fafafa;color:#0a0a0a}form{display:grid;gap:10px;width:260px}input,button{font:inherit;padding:9px 12px;border-radius:6px;border:1px solid #eaeaea}button{background:#0a0a0a;color:#fff;border-color:#0a0a0a}p{margin:0;color:#e00;font-size:12px}</style><form method=post action=/__auth><b>Surge GUI</b><input type=password name=p placeholder="${text.password}" autofocus required>${bad ? `<p>${text.invalid}</p>` : ''}<button>${text.continue}</button></form></html>`, { status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
}
async function route(req, url, env = {}) {
  {
    if (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return mcp(req, url, env);
    if (url.pathname.startsWith('/api/s/')) return relay(req, url);
    if (url.pathname === '/api/copy' && req.method === 'POST') return copy(req);
    if (url.pathname === '/api/download' && req.method === 'POST') return download(req);
    if (url.pathname === '/api/state' && (req.method === 'GET' || req.method === 'PUT')) return stateApi(req, env);
    if (url.pathname === '/app.js') return new Response(APP, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': url.searchParams.get('v') === BUILD ? 'public, max-age=31536000, immutable' : 'no-cache' } });
    if (url.pathname === '/fmt.js') return new Response(FMT, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
    if (url.pathname === '/favicon.svg') {
      return new Response(ICON, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    }
    // New build → tell the browser to drop its cached copy of this origin once (login in localStorage is kept).
    const fresh = (req.headers.get('cookie') || '').includes('sgv=' + BUILD);
    return new Response(HTML.replace('/*BUILD*/', BUILD), {
      headers: {
        ...(fresh ? {} : { 'clear-site-data': '"cache"', 'set-cookie': `sgv=${BUILD}; Path=/; Max-Age=31536000; Secure; SameSite=Lax` }),
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.github.com; img-src 'self' data: blob:; frame-src https:; frame-ancestors 'none'",
      },
    });
  }
}

// Account creation (POST /token with an email:password) is throttled per IP, best effort per isolate.
const signups = new Map();
function signupLimited(req, ip) {
  const m = /^Basic\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  let user = ''; try { user = m ? atob(m[1]).split(':')[0] : ''; } catch {}
  if (!user || user === 'token') return false;
  const now = Date.now(), k = ip || '-', l = (signups.get(k) || []).filter(t => now - t < 3600e3);
  if (l.length >= 5) return true;
  l.push(now); signups.set(k, l); if (signups.size > 5000) signups.clear();
  return false;
}

async function relay(req, url) {
  // Collapse repeated/trailing slashes so /api/s//token or /api/s/token/ can't dodge the signup limit (and reach Surge the same way).
  const norm = ('/' + url.pathname.split('/').filter(Boolean).join('/')).replace(/^\/api\/s(?=\/|$)/, '') || '/';
  const path = norm + url.search;
  if (req.method === 'POST' && norm === '/token' && signupLimited(req, req.headers.get('cf-connecting-ip'))) return Response.json({ messages: ['試行回数が多すぎます。1時間ほど待ってください'] }, { status: 429 });
  const headers = new Headers();
  for (const k of PASS_REQ) { const v = req.headers.get(k); if (v) headers.set(k, v); }
  headers.set('user-agent', 'surgegui/0.1');
  const ip = req.headers.get('cf-connecting-ip'); if (ip) headers.set('x-forwarded-for', ip);
  const init = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method)) init.body = req.body;
  let res;
  try { res = await fetch(UPSTREAM + path, init); }
  catch (e) { return Response.json({ messages: ['Surge に接続できませんでした'] }, { status: 502 }); }
  const out = new Headers({ 'cache-control': 'no-store' });
  for (const k of PASS_RES) { const v = res.headers.get(k); if (v) out.set(k, v); }
  return new Response(res.body, { status: res.status, headers: out });
}

// Copy a revision to other domains without the browser: pull (tar.gz) is piped straight into publish.
async function copy(req) {
  const auth = req.headers.get('authorization');
  let j; try { j = await req.json(); } catch { return Response.json({ messages: ['bad request'] }, { status: 400 }); }
  const ok = d => typeof d === 'string' && /^[a-z0-9.-]+$/.test(d);
  if (!auth || !ok(j.from) || !/^\d+$/.test(String(j.rev)) || !Array.isArray(j.to) || !j.to.length || !j.to.every(ok)) return Response.json({ messages: ['bad request'] }, { status: 400 });
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), enc = new TextEncoder();
  const line = o => w.write(enc.encode(JSON.stringify(o) + '\n'));
  const base = { authorization: auth, version: '0.58.1', 'user-agent': 'surgegui/0.1' };
  (async () => {
    for (const to of j.to) {
      await line({ type: 'target', domain: to });
      try {
        const src = await fetch(`${UPSTREAM}/${j.from}/rev/${j.rev}/pull`, { method: 'POST', headers: { ...base, 'content-type': 'application/json', accept: 'application/gzip' }, body: '{}' });
        if (!src.ok) { await line({ type: 'copy-error', message: `pull ${src.status}` }); continue; }
        const dst = await fetch(`${UPSTREAM}/${to}`, { method: 'PUT', body: src.body, headers: { ...base, 'content-type': 'application/gzip', accept: 'application/x-ndjson', 'file-count': String(j.count || 0), 'project-size': String(j.size || 0) } });
        if (!dst.ok && !(dst.headers.get('content-type') || '').includes('ndjson')) { await line({ type: 'copy-error', message: dst.headers.get('reason') || `publish ${dst.status}` }); await dst.body?.cancel(); continue; }
        const rd = dst.body.getReader();
        for (;;) { const { value, done } = await rd.read(); if (done) break; await w.write(value); }
        await w.write(enc.encode('\n'));
      } catch (e) { await line({ type: 'copy-error', message: String(e.message || e) }); }
    }
    await w.close();
  })();
  return new Response(readable, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } });
}

async function download(req) {
  const fd = await req.formData().catch(() => null);
  const token = fd?.get('token'), d = fd?.get('domain'); let rev = fd?.get('rev') || '';
  const fail = (m, s = 400) => new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><body style="font:15px system-ui;padding:32px">${escHtml(m)}<p><a href="/">戻る</a>`, { status: s, headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (!token || !/^[a-z0-9.-]+$/.test(d || '') || (rev && !/^\d+$/.test(rev))) return fail('不正なリクエストです');
  const h = { authorization: 'Basic ' + btoa('token:' + token), version: '0.58.1', 'user-agent': 'surgegui/0.1' };
  if (!rev) {
    const l = await fetch(`${UPSTREAM}/${d}/list`, { headers: h }); if (!l.ok) return fail(`取得できませんでした (${l.status})`, l.status);
    const arr = await l.json(); rev = String((arr.find(r => r.current) || arr[0] || {}).rev || ''); if (!rev) return fail('デプロイがありません', 404);
  }
  const src = await fetch(`${UPSTREAM}/${d}/rev/${rev}/pull`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'application/gzip' }, body: '{}' });
  if (!src.ok) return fail(`取得できませんでした (${src.status})`, src.status);
  const out = new Headers({ 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${d}-${rev}.tar.gz"`, 'cache-control': 'no-store' });
  const len = src.headers.get('content-length'); if (len) out.set('content-length', len);
  return new Response(src.body, { headers: out });
}

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0a0a0a"/><path d="M9 21.5c2.2 1.7 4.6 2.5 7 2.5 3.6 0 6-1.8 6-4.4 0-2.4-1.7-3.5-5.2-4.3l-1.6-.4c-2-.5-2.7-1-2.7-2 0-1.1 1.1-1.9 2.9-1.9 1.7 0 3.3.6 4.7 1.7" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>`;

function escHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Per-account UI state (domain aliases, GitHub links) stored in Cloudflare KV when env.STATE is bound.
async function surgeAccountId(auth) {
  if (!auth) return null;
  const r = await fetch(`${UPSTREAM}/account`, { headers: { authorization: auth, accept: 'application/json', version: '0.58.1', 'user-agent': 'surgegui/0.1' } });
  if (!r.ok) return null;
  const a = await r.json().catch(() => null);
  return a?.id || a?.email || null;
}
async function stateApi(req, env) {
  if (!env.STATE) return Response.json({ stored: false }, { status: 501, headers: { 'cache-control': 'no-store' } });
  const auth = req.headers.get('authorization');
  const id = await surgeAccountId(auth);
  if (!id) return Response.json({ messages: ['unauthorized'] }, { status: 401, headers: { 'cache-control': 'no-store' } });
  const key = `acct:${id}`;
  if (req.method === 'GET') {
    let data;
    try { data = await env.STATE.get(key, 'json'); }
    catch { return Response.json({ messages: ['state unavailable'] }, { status: 503, headers: { 'cache-control': 'no-store' } }); }
    return Response.json({ stored: true, state: data || { aliases: {}, links: {} } }, { headers: { 'cache-control': 'no-store' } });
  }
  let body; try { body = await req.json(); } catch { return Response.json({ messages: ['bad request'] }, { status: 400 }); }
  const clean = { aliases: {}, links: {} };
  if (body?.aliases && typeof body.aliases === 'object') {
    for (const [k, v] of Object.entries(body.aliases)) {
      if (typeof k === 'string' && Array.isArray(v)) {
        const arr = [...new Set(v.filter(x => typeof x === 'string' && /^[a-z0-9.-]+$/.test(x) && x !== k))];
        if (arr.length) clean.aliases[k] = arr;
      }
    }
  }
  if (body?.links && typeof body.links === 'object') {
    for (const [k, v] of Object.entries(body.links)) {
      if (typeof k === 'string' && v && typeof v === 'object' && typeof v.repo === 'string') clean.links[k] = v;
    }
  }
  const raw = JSON.stringify(clean);
  if (raw.length > 262144) return Response.json({ messages: ['state too large'] }, { status: 413 });
  await env.STATE.put(key, raw);
  return Response.json({ stored: true, ok: true }, { headers: { 'cache-control': 'no-store' } });
}
