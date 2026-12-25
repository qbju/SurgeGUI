import { lang, locale, nextLang, nextLangLabel, setLang, startI18n } from './i18n.js';
// API origin of the relay worker (same origin by default).
const API = '';
import nacl from 'tweetnacl';
import { blake2b } from 'blakejs';
import { pack, untar, unzip, bytesToB64, b64ToBytes } from './tar.js';

const CLI_VERSION = '0.58.1';
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (strs, ...vals) => strs.reduce((a, s, i) => a + s + (i < vals.length ? (vals[i] && vals[i].__raw ? vals[i].s : esc(vals[i])) : ''), '');
const raw = s => ({ __raw: true, s });
// CSP has no 'unsafe-inline' for scripts, so no inline handlers: [data-reload] buttons are wired here.
document.addEventListener('click', e => { if (e.target.closest?.('[data-reload]')) location.reload(); });

// ---------- state ----------
let stateMode = 'unknown', stateLoadedFor = null, remoteState = { aliases: {}, links: {} };
const legacyLocalState = () => {
  const aliases = {}, links = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith('sg.alias.')) { try { const v = JSON.parse(localStorage.getItem(k)); if (Array.isArray(v) && v.length) aliases[k.slice(9)] = v; } catch {} }
    else if (k?.startsWith('sg.link.')) { try { const v = JSON.parse(localStorage.getItem(k)); if (v?.repo) links[k.slice(8)] = v; } catch {} }
  }
  return { aliases, links };
};
async function saveRemoteState() {
  if (stateMode !== 'remote' || !store.auth) return;
  try {
    const r = await fetch(API + '/api/state', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Basic ' + btoa('token:' + store.auth.token) },
      body: JSON.stringify(remoteState),
    });
    if (!r.ok) throw new Error(r.status);
  } catch { toast('設定を保存できませんでした'); }
}
async function ensureState() {
  const a = store.auth;
  if (!a) { stateLoadedFor = null; stateMode = 'unknown'; remoteState = { aliases: {}, links: {} }; return; }
  if (stateLoadedFor === a.token) return;
  stateLoadedFor = a.token;
  try {
    const r = await fetch(API + '/api/state', { headers: { accept: 'application/json', authorization: 'Basic ' + btoa('token:' + a.token) } });
    if (r.ok) {
      const j = await r.json();
      if (j?.stored) {
        stateMode = 'remote';
        remoteState = { aliases: j.state?.aliases || {}, links: j.state?.links || {} };
        if (!localStorage.getItem('sg.migrated') && !Object.keys(remoteState.aliases).length && !Object.keys(remoteState.links).length) {
          const leg = legacyLocalState();
          if (Object.keys(leg.aliases).length || Object.keys(leg.links).length) {
            remoteState = leg;
            await saveRemoteState();
          }
        }
        localStorage.setItem('sg.migrated', '1');
        return;
      }
    }
    if (!r.ok && r.status !== 501) stateLoadedFor = null; // try again on the next view
  } catch { stateLoadedFor = null; }
  stateMode = 'local';
}
const store = {
  get auth() { try { return JSON.parse(localStorage.getItem('sg.auth')); } catch { return null; } },
  set auth(v) {
    v ? localStorage.setItem('sg.auth', JSON.stringify(v)) : localStorage.removeItem('sg.auth');
    if (!v) { stateLoadedFor = null; stateMode = 'unknown'; remoteState = { aliases: {}, links: {} }; }
  },
  get gh() { return localStorage.getItem('sg.gh') || ''; },
  set gh(v) { v ? localStorage.setItem('sg.gh', v) : localStorage.removeItem('sg.gh'); },
  allAliases() {
    if (stateMode === 'remote') return { ...remoteState.aliases };
    return legacyLocalState().aliases;
  },
  aliases(d, v) {
    if (stateMode === 'remote') {
      if (v === undefined) return remoteState.aliases[d] || [];
      if (v.length) remoteState.aliases[d] = [...new Set(v)]; else delete remoteState.aliases[d];
      return saveRemoteState();
    }
    const k = 'sg.alias.' + d;
    if (v === undefined) { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }
    v.length ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k);
  },
  link(d, v) {
    if (stateMode === 'remote') {
      if (v === undefined) return remoteState.links[d] || null;
      if (v) remoteState.links[d] = v; else delete remoteState.links[d];
      return saveRemoteState();
    }
    const k = 'sg.link.' + d;
    if (v === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
    v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k);
  },
};

// ---------- api ----------
class ApiError extends Error { constructor(m, s) { super(m); this.status = s; } }
async function api(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const hd = { accept: 'application/json', ...headers };
  const a = store.auth;
  if (auth && a) hd.authorization = 'Basic ' + btoa('token:' + a.token);
  if (body !== undefined && !(body instanceof Uint8Array) && typeof body !== 'string') { body = JSON.stringify(body); hd['content-type'] = 'application/json'; }
  const r = await fetch(API + '/api/s' + path, { method, headers: hd, body });
  const t = await r.text();
  let d; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (r.status === 401 && auth && a) { store.auth = null; go('/'); throw new ApiError('セッションが切れました', 401); }
  if (!r.ok) throw new ApiError((d && (d.messages?.[0] || d.errors?.[0])) || r.headers.get('reason') || `エラー (${r.status})`, r.status);
  return d;
}
async function gh(path, { method = 'GET', body, token = store.gh } = {}) {
  const r = await fetch('https://api.github.com' + path, {
    method,
    headers: { accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text(); let d; try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (!r.ok) { const e = new ApiError(d?.message || `GitHub エラー (${r.status})`, r.status); throw e; }
  return d;
}

// ---------- helpers ----------
const fmtSize = n => n == null ? '—' : n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const fmtNum = n => (n ?? 0).toLocaleString(locale);
function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'たった今'; if (s < 3600) return Math.floor(s / 60) + '分前';
  if (s < 86400) return Math.floor(s / 3600) + '時間前'; if (s < 86400 * 30) return Math.floor(s / 86400) + '日前';
  return new Date(ms).toLocaleDateString(locale);
}
const when = v => { if (!v) return ''; const t = Date.parse(v); return isNaN(t) ? String(v) : ago(t); };
const fullTime = ms => new Date(ms).toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function hue(s) { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % 360; }
const fav = d => `<span class="fav" style="background:linear-gradient(135deg,hsl(${hue(d)} 65% 55%),hsl(${(hue(d) + 40) % 360} 70% 45%))">${esc(d[0].toUpperCase())}</span>`;
let toastT;
function toast(m) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = m; document.body.append(el);
  clearTimeout(toastT); toastT = setTimeout(() => el.remove(), 3200);
}
const go = p => { if (location.hash !== '#' + p) location.hash = p; else route(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const WORDS = ['amber', 'birch', 'cobalt', 'delta', 'ember', 'fjord', 'grove', 'harbor', 'indigo', 'juniper', 'kite', 'lumen', 'maple', 'nova', 'orbit', 'pine', 'quartz', 'ripple', 'sierra', 'tide', 'umber', 'vale', 'willow', 'zephyr'];
const randName = () => `${WORDS[Math.random() * 24 | 0]}-${WORDS[Math.random() * 24 | 0]}-${100 + (Math.random() * 900 | 0)}`;
const normDomain = v => { v = v.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return v && !v.includes('.') ? v + '.surge.sh' : v; };

// ---------- layout ----------
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor"/><path d="M9 21.5c2.2 1.7 4.6 2.5 7 2.5 3.6 0 6-1.8 6-4.4 0-2.4-1.7-3.5-5.2-4.3l-1.6-.4c-2-.5-2.7-1-2.7-2 0-1.1 1.1-1.9 2.9-1.9 1.7 0 3.3.6 4.7 1.7" fill="none" stroke="var(--bg)" stroke-width="2.4" stroke-linecap="round"/></svg>`;
function shell(content, crumb = '') {
  const a = store.auth;
  $app.innerHTML = `
  <header class="top"><div class="bar${crumb ? ' has-crumb' : ''}">
    <a class="brand" href="#/">${LOGO}<span>Surge GUI</span></a>
    ${crumb ? `<span class="crumb"><span class="sl">/</span>${crumb}</span>` : ''}
    <span class="sp"></span>
    ${a ? `<a class="btn sm pri" href="#/new">新規デプロイ</a><button class="av" id="av" aria-label="アカウント"></button>` : ''}
  </div></header>
  <main id="main">${content}</main>`;
  const av = document.getElementById('av');
  if (av) av.onclick = e => {
    e.stopPropagation();
    if (document.querySelector('.menu')) return document.querySelector('.menu').remove();
    const m = document.createElement('div'); m.className = 'menu card';
    m.innerHTML = `<a class="who" href="#/account"><div class="trunc">${esc(a.email)}</div><div class="mute" style="font-size:12px">アカウント設定</div></a><a href="#/tokens">トークン</a><a href="#/orgs">チーム（Org）</a><a href="#/mcp">MCP（AI 連携）</a><hr><div class="lr"><button id="lang" class="mute" data-no-i18n>${nextLangLabel()}</button><button id="lo" class="mute">ログアウト</button></div>`;
    document.querySelector('header.top').append(m);
    m.querySelector('#lo').onclick = () => { store.auth = null; go('/'); };
    m.querySelector('#lang').onclick = () => setLang(nextLang());
    document.addEventListener('click', () => m.remove(), { once: true });
  };
}

// ---------- routes ----------
async function route() {
  document.querySelector('.menu')?.remove();
  const p = location.hash.slice(1) || '/';
  if (!store.auth) return viewLogin();
  const seg = p.split('/').filter(Boolean);
  try {
    await ensureState();
    if (!seg.length) return await viewProjects();
    if (seg[0] === 'new') return viewNew();
    if (seg[0] === 'account') return await viewAccount();
    if (seg[0] === 'tokens') return await viewTokens();
    if (seg[0] === 'mcp') return viewMcp();
    if (seg[0] === 'orgs') return await viewOrgs(seg[1] ? decodeURIComponent(seg[1]) : null);
    if (seg[0] === 'p' && seg[1]) return await viewProject(decodeURIComponent(seg[1]), seg[2] || 'overview');
    go('/');
  } catch (e) {
    if (e.status === 401) return;
    shell(`<div class="card empty"><h2>読み込めませんでした</h2><p>${esc(e.message)}</p><button class="btn" data-reload>再読み込み</button></div>`);
  }
}
window.addEventListener('hashchange', route);

// ----- login (code) -----
let loginRun = 0;
async function viewLogin() {
  const run = ++loginRun;
  $app.innerHTML = `
  <header class="top"><div class="bar"><span class="brand">${LOGO}<span>Surge GUI</span></span></div></header>
  <div class="center"><div class="auth">
    <h1>ログイン</h1>
    <div class="mute">Surge アカウントで続行</div>
    <div class="card pad" id="box"><div class="code-box"><span class="spin"></span></div></div>
    <div class="row" style="margin-top:16px;justify-content:center"><button class="btn sm" id="tk" style="border:0;color:var(--mute)">トークンでログイン</button><button class="btn sm" id="su" style="border:0;color:var(--mute)">アカウントを作成</button></div>
    <div class="row" style="margin-top:8px;justify-content:center"><button class="btn sm" id="lang" data-no-i18n style="border:0;color:var(--mute);font-size:12px">${nextLangLabel()}</button></div>
  </div></div>`;
  document.getElementById('lang').onclick = () => setLang(nextLang());
  document.getElementById('tk').onclick = () => {
    loginRun++;
    document.getElementById('box').innerHTML = `
      <form id="tf"><div class="field"><label>メールアドレス</label><input class="input" name="e" type="email" required autocomplete="username"></div>
      <div class="field"><label>Surge トークン</label><input class="input mono" name="t" required autocomplete="off" placeholder="surge token で表示される値"></div>
      <button class="btn pri" style="width:100%">続行</button>
      <button type="button" class="btn sm" id="rs" style="width:100%;margin-top:8px;border:0;color:var(--mute)">パスワードを忘れた</button></form>`;
    document.getElementById('rs').onclick = async () => {
      const e = prompt('登録したメールアドレス', document.querySelector('#tf [name=e]').value || ''); if (!e) return;
      try { await api('/token/reset/' + encodeURIComponent(e.trim()), { method: 'POST', body: {}, auth: false }); toast('再設定用のメールを送信しました'); } catch (er) { toast(er.message); }
    };
    document.getElementById('tf').onsubmit = async ev => {
      ev.preventDefault(); const f = new FormData(ev.target);
      store.auth = { email: f.get('e'), token: String(f.get('t')).replace(/^token:/, '').trim() };
      try { await api('/account'); go('/'); } catch (e) { store.auth = null; toast(e.message); }
    };
  };
  document.getElementById('su').onclick = () => { loginRun++; signupForm(); };
  let s, wait = 10;
  for (;;) {
    try { s = await api('/login/session', { method: 'POST', body: { host: 'Surge GUI' }, auth: false }); break; }
    catch (e) {
      if (run !== loginRun) return;
      if (e.status !== 429) { document.getElementById('box').innerHTML = `<p class="mute" style="text-align:center">${esc(e.message)}</p><button class="btn" style="width:100%" data-reload>再試行</button>`; return; }
      document.getElementById('box').innerHTML = `<div class="code-box"><span class="spin"></span><div class="mute" style="font-size:13px">混み合っています。自動で再試行します</div></div>`;
      await sleep(wait * 1000); wait = Math.min(wait * 2, 60); if (run !== loginRun) return;
    }
  }
  if (run !== loginRun) return;
  document.getElementById('box').innerHTML = `
    <div class="code-box">
      <div class="mute" style="font-size:13px">このコードを Surge の画面で確認</div>
      <div class="code">${esc(s.code)}</div>
      <a class="btn pri" style="width:100%" href="${esc(s.url)}" target="_blank" rel="noopener">Surge で承認する</a>
      <div class="mute row" style="font-size:12px;justify-content:center"><span class="spin" style="width:12px;height:12px"></span>承認を待っています</div>
    </div>`;
  const deadline = Date.now() + (s.expires_in || 600) * 1000;
  while (run === loginRun && Date.now() < deadline) {
    await sleep((s.interval || 2) * 1000);
    if (run !== loginRun) return;
    let r; try { r = await api(`/login/session/${s.uuid}/poll`, { method: 'POST', body: { poll: s.poll }, auth: false }); } catch { continue; }
    if (r?.status === 'approved') { store.auth = { email: r.email, token: r.token }; toast('ログインしました'); go('/'); return; }
    if (r?.status === 'gone') break;
  }
  if (run === loginRun) viewLogin();
}

// ----- sign up (POST /token with a new email creates the account) -----
function signupForm() {
  const box = document.getElementById('box');
  document.querySelector('.auth h1').textContent = 'アカウントを作成';
  box.innerHTML = `
    <form id="sf"><div class="field"><label>メールアドレス</label><input class="input" name="e" type="email" required autocomplete="email"></div>
    <div class="field"><label>メールアドレス（確認）</label><input class="input" name="e2" type="email" required autocomplete="off"></div>
    <div class="field"><label>パスワード</label><input class="input" name="p" type="password" required minlength="8" autocomplete="new-password"></div>
    <div class="field"><label>パスワード（確認）</label><input class="input" name="p2" type="password" required minlength="8" autocomplete="new-password"></div>
    <p class="mute" style="font-size:12px;margin:0 0 12px">確認メールが届きます。未確認のうちは公開回数に制限があります。</p>
    <button class="btn pri" style="width:100%">作成</button></form>`;
  box.querySelector('#sf').onsubmit = async ev => {
    ev.preventDefault(); const f = new FormData(ev.target);
    const e = String(f.get('e')).trim().toLowerCase(), p = String(f.get('p'));
    if (e !== String(f.get('e2')).trim().toLowerCase()) return toast('メールアドレスが一致しません');
    if (p !== f.get('p2')) return toast('パスワードが一致しません');
    const b = ev.target.querySelector('button'); b.disabled = true; b.innerHTML = '<span class="spin" style="width:12px;height:12px"></span>';
    try {
      const r = await fetch(API + '/api/s/token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', authorization: 'Basic ' + btoa(unescape(encodeURIComponent(e + ':' + p))), 'x-sg-signup': '1' }, body: JSON.stringify({ msg: 'Surge GUI' }) });
      const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = null; }
      if (!r.ok || !d?.token) throw new Error((d && (d.messages?.[0] || d.errors?.[0])) || r.headers.get('reason') || (r.status === 401 ? 'このメールアドレスは登録済みです（パスワードが違います）' : `失敗しました (${r.status})`));
      store.auth = { email: d.email || e, token: d.token };
      toast(r.status === 201 ? 'アカウントを作成しました。確認メールを開いてください' : '既存のアカウントにログインしました');
      go('/');
    } catch (x) { toast(x.message); b.disabled = false; b.textContent = '作成'; }
  };
}

// ----- projects -----
async function viewProjects() {
  shell(`<div class="head"><h1>プロジェクト</h1><span class="sp"></span><input class="input" id="q" placeholder="検索" style="max-width:240px"></div><div class="grid" id="list">${'<div class="card proj"><div class="skel" style="width:60%"></div><div class="skel" style="width:40%"></div></div>'.repeat(6)}</div>`);
  const list = await api('/list?limit=200');
  const el = document.getElementById('list');
  if (!el) return; // a newer view replaced this one while loading
  const allAl = store.allAliases();
  const domSet = new Set(list.map(p => p.domain));
  const aliasOf = new Map();
  for (const [pri, als] of Object.entries(allAl)) {
    if (!domSet.has(pri)) continue;
    for (const a of als) if (a !== pri && domSet.has(a)) aliasOf.set(a, pri);
  }
  const draw = q => {
    const rows = list.filter(p => q ? p.domain.includes(q) : !aliasOf.has(p.domain));
    if (!list.length) { el.outerHTML = `<div class="card empty"><h2>まだプロジェクトがありません</h2><p>フォルダをアップロードして最初のサイトを公開しましょう。</p><a class="btn pri" href="#/new">新規デプロイ</a></div>`; return; }
    el.innerHTML = rows.map(p => {
      const als = (allAl[p.domain] || []).filter(a => domSet.has(a));
      const par = aliasOf.get(p.domain);
      return `
      <a class="card proj" href="#/p/${encodeURIComponent(p.domain)}">
        <div class="t">${fav(p.domain)}<span class="trunc">${esc(p.domain)}</span>${als.length ? `<span class="badge" style="margin-left:auto">+${als.length}</span>` : ''}${par ? `<span class="badge" style="margin-left:auto">→ ${esc(par)}</span>` : ''}</div>
        <div class="meta"><span class="row" style="gap:6px"><span class="dot"></span>${esc(ago(p.rev))}</span><span>${fmtNum(p.publicFileCount)} ファイル</span><span>${fmtSize(p.publicTotalSize)}</span></div>
        ${store.link(p.domain) ? `<div class="meta"><span class="mono trunc">⎇ ${esc(store.link(p.domain).repo)}</span></div>` : ''}
      </a>`;
    }).join('') || '<p class="mute">一致するプロジェクトはありません</p>';
  };
  draw('');
  document.getElementById('q').oninput = e => draw(e.target.value.trim().toLowerCase());
}

// ----- deploy (folder upload) -----
async function gzip(blob) { return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob(); }
const MAX_UP = 95 * 1024 * 1024;
const IGNORE = /(^|\/)(\.git|node_modules|\.DS_Store|Thumbs\.db)(\/|$)/;
async function collect(dt) {
  const out = [];
  const walk = async (entry, base) => {
    if (entry.isFile) { const f = await new Promise((r, j) => entry.file(r, j)); out.push({ path: base + f.name, file: f }); }
    else if (entry.isDirectory) {
      const rd = entry.createReader(); let batch;
      do { batch = await new Promise((r, j) => rd.readEntries(r, j)); for (const e of batch) await walk(e, base + entry.name + '/'); } while (batch.length);
    }
  };
  const items = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (items.length === 1 && items[0].isDirectory) {
    const rd = items[0].createReader(); let batch;
    do { batch = await new Promise((r, j) => rd.readEntries(r, j)); for (const e of batch) await walk(e, ''); } while (batch.length);
  } else for (const e of items) await walk(e, '');
  return out;
}
// A single .zip dropped or picked is unpacked and its contents deployed (one shared top folder is stripped, e.g. dist/).
const isZip = f => /\.zip$/i.test(f.path || f.file?.name || '') || /zip/.test(f.file?.type || '');
async function expandZip(files) {
  if (files.length !== 1 || !isZip(files[0])) return files;
  const out = await unzip(new Uint8Array(await files[0].file.arrayBuffer()), { maxBytes: 500 * 1024 * 1024, maxFiles: 50000 });
  if (!out.length) throw new Error('Zip の中にファイルがありません');
  return out.map(f => ({ path: f.path, file: new Blob([f.data]) }));
}
function fromInput(fl) {
  const arr = [...fl]; const strip = arr[0]?.webkitRelativePath?.includes('/');
  return arr.map(f => ({ path: strip ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name, file: f }));
}
async function publish(domain, files, onLine) {
  files = files.filter(f => f.path && !IGNORE.test(f.path));
  if (!files.length) throw new Error('ファイルがありません');
  onLine?.({ type: 'stage', text: `${files.length} ファイルを圧縮中` });
  const data = files;
  const total = data.reduce((n, f) => n + f.file.size, 0);
  const body = await gzip(pack(data));
  if (body.size > MAX_UP) throw new Error(`圧縮後 ${fmtSize(body.size)} はブラウザからの上限（約95MB）を超えています。Git 連携か Surge CLI を使ってください`);
  onLine?.({ type: 'stage', text: `アップロード中 (${fmtSize(body.size)})` });
  // XHR instead of fetch: fetch has no upload progress. The ndjson reply is parsed as it streams in.
  let buf = '', seen = 0, ok = false, err = null, info = null;
  const eat = text => {
    buf += text.slice(seen); seen = text.length;
    let i; while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'info') { ok = true; info = o; }
      if (o.type === 'error') err = o.error?.message || o.message || JSON.stringify(o);
      onLine?.(o);
    }
  };
  await new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', API + '/api/s/' + domain);
    const hd = { authorization: 'Basic ' + btoa('token:' + store.auth.token), 'content-type': 'application/gzip', accept: 'application/x-ndjson', version: CLI_VERSION, 'file-count': String(data.length), 'project-size': String(total) };
    for (const k in hd) x.setRequestHeader(k, hd[k]);
    x.upload.onprogress = e => onLine?.({ type: 'upload', loaded: e.loaded, total: e.lengthComputable ? e.total : body.size });
    x.upload.onload = () => onLine?.({ type: 'stage', text: 'Surge で処理中' });
    x.onprogress = () => { if (x.status >= 200 && x.status < 300) eat(x.responseText); };
    x.onerror = () => reject(new Error('アップロードに失敗しました（ネットワーク）'));
    x.onload = () => {
      if (x.status < 200 || x.status >= 300) { let m = x.getResponseHeader('reason'); try { m = m || JSON.parse(x.responseText).messages?.[0]; } catch {} return reject(new Error(m || `失敗しました (${x.status})`)); }
      eat(x.responseText + '\n'); resolve();
    };
    x.send(body);
  });
  if (err) throw new Error(/permission|taken|not.*authori|owned/i.test(err) ? `${domain} は既に他の人が使っています` : err);
  if (!ok) throw new Error('公開を確認できませんでした');
  await assertOwned(domain);
  await purge(domain);
  return info;
}
// Files of a failed deploy stay here (per target, this tab only) so a retry doesn't need the folder again.
const held = new Map();
function deployer(el, domainFixed, done) {
  el.innerHTML = `
    ${domainFixed ? '' : `<div class="field"><label>ドメイン</label><div class="ig"><input class="input mono" id="dom" value="${esc(randName())}" spellcheck="false" autocapitalize="off"><span class="suf mono">.surge.sh</span></div></div>`}
    <div class="drop" id="drop"><b>フォルダか Zip をドロップ</b><span class="mute">またはクリックしてフォルダを選択</span>
      <input type="file" id="fi" webkitdirectory multiple hidden><input type="file" id="zi" accept=".zip,application/zip,application/x-zip-compressed" hidden></div>
    <div style="margin-top:8px;text-align:center"><button class="btn sm" id="zb">Zip を選択</button>${domainFixed ? '' : ' <button class="btn sm pri" id="go">続行</button>'}</div>
    <div id="st" style="margin-top:16px"></div>`;
  const drop = el.querySelector('#drop'), fi = el.querySelector('#fi'), zi = el.querySelector('#zi'), st = el.querySelector('#st');
  const key = domainFixed || '';
  const targetDomain = () => {
    let domain = domainFixed || el.querySelector('#dom').value.trim().toLowerCase();
    if (!domainFixed) domain = domain.includes('.') ? domain : domain + '.surge.sh';
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) { toast('ドメインが正しくありません'); return null; }
    return domain;
  };
  const run = async files => {
    if (files?.length) {
      try { files = await expandZip(files); } catch (e) { st.innerHTML = `<div class="card pad" style="border-color:var(--err)"><span class="badge err">失敗</span> <span>${esc(e.message)}</span></div>`; fi.value = zi.value = ''; return; }
      held.set(key, files);
    } else files = held.get(key);
    if (!files?.length) return;
    const domain = targetDomain();
    if (!domain) return;
    drop.style.pointerEvents = 'none'; drop.style.opacity = .5;
    st.innerHTML = `<div class="row" style="margin-bottom:8px"><span class="spin"></span><span id="sx">準備中</span></div><div class="prog"><i id="pg"></i></div><div class="log" id="lg" hidden></div>`;
    const sx = st.querySelector('#sx'), pg = st.querySelector('#pg'), lg = st.querySelector('#lg');
    try {
      await publish(domain, files, o => {
        if (o.type === 'stage') sx.textContent = o.text;
        else if (o.type === 'upload') { const p = o.total ? o.loaded / o.total : 0; pg.style.width = Math.min(100, p * 100) + '%'; sx.textContent = `アップロード中 ${Math.floor(p * 100)}% (${fmtSize(o.loaded)} / ${fmtSize(o.total)})`; }
        else if (o.type === 'progress') { const p = o.total ? o.written / o.total : (o.percent || 0) / 100; pg.style.width = Math.min(100, p * 100) + '%'; sx.textContent = o.id ? 'CDN に配信中' : sx.textContent; }
        else if (o.type === 'error') { lg.hidden = false; lg.textContent += (o.error?.message || JSON.stringify(o)) + '\n'; }
      });
      for (const al of domainFixed ? store.aliases(domainFixed) : []) {
        sx.textContent = `${al} に公開中`;
        await publish(al, files);
      }
      pg.style.width = '100%';
      st.innerHTML = `<div class="card pad row" style="justify-content:space-between"><span class="row"><span class="badge ok">● 公開済み</span><a class="mono" href="https://${esc(domain)}" target="_blank" rel="noopener">${esc(domain)}</a></span><a class="btn sm" href="https://${esc(domain)}" target="_blank" rel="noopener">開く ↗</a></div>`;
      held.delete(key);
      done?.(domain);
    } catch (e) {
      st.innerHTML = `<div class="card pad" style="border-color:var(--err)"><div><span class="badge err">失敗</span> <span>${esc(e.message)}</span></div>
        <div class="row" style="margin-top:12px"><span class="mute" style="font-size:13px">${files.length} ファイルを保持中${domainFixed ? '' : '（ドメインを変えて再試行できます）'}</span><span class="sp"></span><button class="btn sm" id="rc">破棄</button><button class="btn sm pri" id="rt">再試行</button></div></div>`;
      st.querySelector('#rt').onclick = () => run();
      st.querySelector('#rc').onclick = () => { held.delete(key); st.innerHTML = ''; };
    } finally { drop.style.pointerEvents = ''; drop.style.opacity = ''; fi.value = ''; zi.value = ''; }
  };
  if (held.get(key)?.length) st.innerHTML = `<div class="card pad row"><span class="mute" style="font-size:13px">前回失敗した ${held.get(key).length} ファイルを保持中</span><span class="sp"></span><button class="btn sm" id="rc">破棄</button><button class="btn sm pri" id="rt">再試行</button></div>`, st.querySelector('#rt').onclick = () => run(), st.querySelector('#rc').onclick = () => { held.delete(key); st.innerHTML = ''; };
  drop.onclick = () => fi.click();
  fi.onchange = () => fi.files.length && run(fromInput(fi.files));
  el.querySelector('#zb').onclick = () => zi.click();
  zi.onchange = () => zi.files.length && run([{ path: zi.files[0].name, file: zi.files[0] }]);
  if (!domainFixed) el.querySelector('#go').onclick = async () => {
    if (held.get(key)?.length) return run();
    const domain = targetDomain();
    if (!domain) return;
    try { if ((await api('/list?limit=200')).some(p => p.domain === domain)) return toast('このドメインには既にサイトがあります'); }
    catch (e) { return toast(e.message); }
    if (!await emptyDlg()) return;
    run([{ path: 'index.html', file: new Blob([''], { type: 'text/html' }) }]);
  };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('hot'); };
  drop.ondragleave = () => drop.classList.remove('hot');
  drop.ondrop = async e => { e.preventDefault(); drop.classList.remove('hot'); run(await collect(e.dataTransfer)); };
}

// Pulled revisions are kept in memory (last 2) so reopening Files / copying again is instant.
const pullCache = new Map();
function pullRev(d, rev, onProg) {
  const key = d + '@' + rev;
  if (pullCache.has(key)) { const p = pullCache.get(key); pullCache.delete(key); pullCache.set(key, p); return p; }
  const p = (async () => {
    const r = await fetch(`${API}/api/s/${d}/rev/${rev}/pull`, { method: 'POST', body: '{}', headers: { authorization: 'Basic ' + btoa('token:' + store.auth.token), 'content-type': 'application/json', accept: 'application/gzip' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'このリビジョンはもう取得できません' : `取得に失敗しました (${r.status})`);
    const total = +r.headers.get('content-length') || 0; let got = 0;
    const counted = r.body.pipeThrough(new TransformStream({ transform(c, ctl) { got += c.length; onProg?.(got, total); ctl.enqueue(c); } }));
    return new Uint8Array(await new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  })();
  p.catch(() => pullCache.delete(key));
  pullCache.set(key, p); while (pullCache.size > 2) pullCache.delete(pullCache.keys().next().value);
  return p;
}
async function revFiles(d, rev) {
  return untar(await pullRev(d, rev)).filter(f => f.path && f.path !== 'CNAME').map(f => ({ path: f.path, file: new Blob([f.data]) }));
}
// Server-side copy: the edge streams the pulled revision straight into each target, so size doesn't matter.
async function copyRev(from, rev, targets, onLine) {
  const l = await api(`/${from}/list`); const r = l.find(x => String(x.rev) === String(rev)) || {};
  const count = (r.publicFileCount || 0) + (r.privateFileCount || 0), size = (r.publicTotalSize || 0) + (r.privateTotalSize || 0);
  const res = await fetch(API + '/api/copy', { method: 'POST', headers: { authorization: 'Basic ' + btoa('token:' + store.auth.token), 'content-type': 'application/json' }, body: JSON.stringify({ from, rev, to: targets, count, size }) });
  if (!res.ok) throw new Error(`コピーに失敗しました (${res.status})`);
  const rd = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', cur = null; const done = new Set(), errs = {};
  for (;;) {
    const { value, done: end } = await rd.read(); if (end) break; buf += value;
    let i; while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'target') cur = o.domain;
      else if (o.type === 'info' && cur) done.add(cur);
      else if ((o.type === 'error' || o.type === 'copy-error') && cur) errs[cur] = o.error?.message || o.message || '失敗';
      onLine?.(o, cur);
    }
  }
  const bad = targets.filter(t => !done.has(t));
  if (bad.length) throw new Error(`${bad.join(', ')}: ${errs[bad[0]] || '公開を確認できませんでした'}`);
}
// Surge can answer a publish to someone else's domain without an error line; confirm it is really ours.
async function assertOwned(d) {
  let r; try { r = await fetch(`${API}/api/s/${d}/list`, { headers: { accept: 'application/json', authorization: 'Basic ' + btoa('token:' + store.auth.token) } }); } catch { return; }
  if (r.status >= 500) return;
  if (r.ok) { const l = await r.json().catch(() => null); if (Array.isArray(l) && l.length) return; }
  throw new Error(`${d} は既に他の人が使っています。別の名前にしてください`);
}
// Clear Surge's edge cache so the new files show immediately. Never fails the caller.
const purge = d => api(`/${d}/cache`, { method: 'DELETE' }).catch(() => {});
async function copyOrPublish(from, rev, target) {
  try { await copyRev(from, rev, [target]); await assertOwned(target); await purge(target); }
  catch (e) { const files = await revFiles(from, rev); await publish(target, files).catch(e2 => { throw new Error(e.message + ' / ' + e2.message); }); }
}
// Streams the revision's tar.gz straight from Surge as a file download (works for huge sites and on iOS).
function downloadSite(d, rev) {
  const f = document.createElement('form'); f.method = 'POST'; f.action = API + '/api/download'; f.style.display = 'none';
  for (const [k, v] of Object.entries({ token: store.auth.token, domain: d, rev: rev || '' })) { const i = document.createElement('input'); i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f); f.submit(); f.remove(); toast('ダウンロードを開始しました');
}
async function currentRev(d) { const l = await api(`/${d}/list`); return (l.find(r => r.current) || l[0])?.rev; }

function viewNew() {
  shell(`<div class="head"><h1>新規デプロイ</h1></div>
    <div class="seg" style="margin-bottom:16px"><button data-m="up" class="on">アップロード</button><button data-m="git">Git リポジトリ</button></div>
    <div class="card pad" style="max-width:640px" id="dp"></div>`, '<b>新規</b>');
  const box = document.getElementById('dp');
  const mode = m => {
    document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    if (m === 'up') return deployer(box, null, d => setTimeout(() => go('/p/' + encodeURIComponent(d)), 900));
    box.innerHTML = `<div class="field"><label>ドメイン</label><div class="ig"><input class="input mono" id="gdom" value="${esc(randName())}" spellcheck="false" autocapitalize="off"><span class="suf mono">.surge.sh</span></div></div><div id="gx"></div>`;
    tabGit(box.querySelector('#gx'), null, {
      peekDomain: () => { const v = box.querySelector('#gdom').value.trim().toLowerCase(); return v.includes('.') ? v : v + '.surge.sh'; },
      getDomain: () => {
        let v = box.querySelector('#gdom').value.trim().toLowerCase(); v = v.includes('.') ? v : v + '.surge.sh';
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v)) { toast('ドメインが正しくありません'); return null; }
        return v;
      },
      done: d => go('/p/' + encodeURIComponent(d) + '/git'),
    }).catch(e => { box.querySelector('#gx').innerHTML = `<span class="badge err">失敗</span> ${esc(e.message)}`; });
  };
  document.querySelectorAll('.seg button').forEach(b => b.onclick = () => mode(b.dataset.m));
  mode('up');
}

// ----- project -----
const TABS = [['overview', '概要'], ['files', 'ファイル'], ['deployments', 'デプロイ'], ['analytics', 'アナリティクス'], ['domains', 'ドメイン'], ['git', 'Git'], ['settings', '設定']];
async function viewProject(d, tab) {
  shell(`
    <div class="head">${fav(d)}<h1 class="trunc" style="min-width:0">${esc(d)}</h1><span class="sp"></span>
      <button class="btn" id="dlsite" title="サイトをダウンロード">↓ ダウンロード</button><a class="btn" href="https://${esc(d)}" target="_blank" rel="noopener">サイトを開く ↗</a></div>
    <nav class="tabs">${TABS.map(([k, l]) => `<a href="#/p/${encodeURIComponent(d)}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div id="tab"><div class="skel" style="width:40%"></div></div>`, `<b>${esc(d)}</b>`);
  const el = document.getElementById('tab');
  document.getElementById('dlsite').onclick = () => downloadSite(d);
  anaP.delete(d); fetchAna(d).catch(() => {});
  ({ overview: tabOverview, deployments: tabDeploys, analytics: tabAnalytics, git: tabGit, domains: tabDomains, files: tabFiles, settings: tabSettings }[tab] || tabOverview)(el, d);
}
async function tabOverview(el, d) {
  const revs = await api(`/${d}/list`);
  const cur = revs.find(r => r.current) || revs[0];
  const link = store.link(d);
  el.innerHTML = `
    <div class="ov">
      <div class="card"><div class="prev" data-l="${esc(d)}"><iframe src="https://${esc(d)}" loading="lazy" sandbox="allow-scripts allow-same-origin" tabindex="-1"></iframe></div>
        <div class="pad" style="padding:16px 20px"><a class="mono" href="https://${esc(d)}" target="_blank" rel="noopener">${esc(d)}</a></div></div>
      <div class="card pad"><h2>本番デプロイ</h2>
        ${cur ? `<dl class="kv">
          <dt>状態</dt><dd><span class="badge ok">● Ready</span></dd>
          <dt>公開</dt><dd>${esc(fullTime(cur.rev))}<span class="mute"> · ${esc(ago(cur.rev))}</span></dd>
          <dt>リビジョン</dt><dd class="mono">${esc(cur.rev)}</dd>
          <dt>ファイル</dt><dd>${fmtNum(cur.publicFileCount)} · ${fmtSize(cur.publicTotalSize)}</dd>
          <dt>公開者</dt><dd class="trunc">${esc(cur.email)}</dd>
          <dt>ソース</dt><dd>${link ? `<a class="mono" href="https://github.com/${esc(link.repo)}" target="_blank" rel="noopener">${esc(link.repo)}</a> <span class="mute">(${esc(link.branch)})</span>` : `<a href="#/p/${encodeURIComponent(d)}/git">GitHub を接続</a>`}</dd>
        </dl>` : '<p class="mute">デプロイがありません</p>'}
      </div>
    </div>
    <div class="card pad" style="margin-top:16px"><h2>再デプロイ</h2><div id="dp"></div></div>`;
  deployer(el.querySelector('#dp'), d, () => setTimeout(() => tabOverview(el, d), 1200));
}
async function tabDeploys(el, d) {
  const revs = await api(`/${d}/list`);
  el.innerHTML = `
    <div class="row" style="margin-bottom:14px"><span class="mute">${revs.length} 件（最新 100 件まで保持）</span><span class="sp"></span>
      <button class="btn sm" id="rb">ひとつ前に戻す</button><button class="btn sm" id="rf">ひとつ先へ進める</button></div>
    <div class="card" style="overflow:hidden"><table>
      <thead><tr><th>デプロイ</th><th class="hide-s">サイズ</th><th>状態</th><th></th></tr></thead>
      <tbody>${revs.map(r => `<tr>
        <td><div class="mono trunc"><a href="https://${esc(r.preview)}" target="_blank" rel="noopener">${esc(r.rev)}</a></div><div class="mute" style="font-size:12px">${esc(fullTime(r.rev))} · ${esc(r.email)}</div></td>
        <td class="hide-s">${fmtNum(r.publicFileCount)} · ${fmtSize(r.publicTotalSize)}</td>
        <td>${r.current ? '<span class="badge ok">● 本番</span>' : '<span class="badge">待機</span>'}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-dl="${esc(r.rev)}" title="ダウンロード">↓</button> ${r.current ? '' : `<button class="btn sm" data-rev="${esc(r.rev)}">本番にする</button> <button class="btn sm dng" data-del="${esc(r.rev)}" title="このリビジョンを削除">✕</button>`}</td></tr>`).join('')}</tbody></table></div>`;
  const act = async (p, m, msg) => { try { await api(p, { method: m }); await purge(d); toast(msg); tabDeploys(el, d); } catch (e) { toast(e.message); } };
  el.querySelector('#rb').onclick = () => act(`/${d}/rollback`, 'POST', '前のデプロイに戻しました');
  el.querySelector('#rf').onclick = () => act(`/${d}/rollfore`, 'POST', '次のデプロイへ進めました');
  el.querySelectorAll('[data-rev]').forEach(b => b.onclick = () => act(`/${d}/rev/${b.dataset.rev}`, 'PUT', '本番を切り替えました'));
  el.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => downloadSite(d, b.dataset.dl));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('このリビジョンを削除しますか？元に戻せません。')) return;
    try { await api(`/${d}/rev/${b.dataset.del}`, { method: 'DELETE' }); toast('リビジョンを削除しました'); tabDeploys(el, d); } catch (e) { toast(e.message); }
  });
}
// Surge's analytics endpoint takes seconds: fetch once per project view (prefetched on open), show the last result instantly.
const anaP = new Map();
const fetchAna = d => {
  if (!anaP.has(d)) anaP.set(d, api(`/${d}/analytics`).then(a => { try { localStorage.setItem('sg.ana.' + d, JSON.stringify({ at: Date.now(), a })); } catch {} return a; }).catch(e => { anaP.delete(d); throw e; }));
  return anaP.get(d);
};
async function tabAnalytics(el, d) {
  let c = null; try { c = JSON.parse(localStorage.getItem('sg.ana.' + d)); } catch {}
  if (c) drawAna(el, c.a, c.at); else el.innerHTML = '<div class="row"><span class="spin"></span><span class="mute">集計を取得中</span></div>';
  try { const a = await fetchAna(d); if (el.isConnected) drawAna(el, a); }
  catch (e) { if (!c) el.innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}
function drawAna(el, a, at) {
  const t = a.traffic || {};
  const series = t.visits?.s || [];
  const max = Math.max(1, ...series);
  const k = (lab, o) => `<div><div class="k">${lab}</div><div class="v">${fmtNum(o?.t)}</div></div>`;
  const r = a.range || [];
  el.innerHTML = `
    <div class="stats" style="margin-bottom:16px">${k('訪問', t.visits)}${k('ユニーク', t.uniques)}${k('接続', t.connections)}</div>
    <div class="card"><div class="row" style="padding:16px 18px 0"><h2 style="margin:0">訪問数</h2><span class="sp"></span><span class="mute" style="font-size:12px">過去 ${r.length} 日</span></div>
      <div class="chart">${series.map((v, i) => `<i style="height:${(v / max) * 100}%" title="${esc(r[i])}: ${v}"></i>`).join('')}</div>
      <div class="xax"><span>${esc(r[0] || '')}</span><span>${esc(r[r.length - 1] || '')}</span></div></div>
    ${at ? `<p class="mute row" style="font-size:12px;margin-top:10px"><span class="spin" style="width:12px;height:12px"></span>${esc(ago(at))}の集計を表示中・更新しています</p>` : ''}`;
}


// ----- files (browse / edit / publish or commit) -----
const TEXT_EXT = /\.(html?|css|m?js|cjs|ts|tsx|jsx|json|webmanifest|md|txt|xml|svg|csv|ya?ml|toml|ini|map|gmi|vue|svelte|py|sh|rb|go|rs|c|h|java|kt|php|sql|gitignore|lock)$|(^|\/)(CNAME|AUTH|CORS|ROUTER|LICENSE|README|Dockerfile|Makefile)$/i;
const IMG_EXT = /\.(png|jpe?g|gif|webp|avif|ico|bmp|svg)$/i;
const fmtParser = p => /\.(html?|vue|css|scss|less|m?js|cjs|jsx|tsx?|json|webmanifest|md|ya?ml|svg)$/i.test(p);
let fmtP; const loadFmt = () => fmtP ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = API + '/fmt.js'; s.onload = () => res(window.sgFmt); s.onerror = () => { fmtP = null; rej(new Error('読み込み失敗')); }; document.head.appendChild(s); });
// Unsaved edits (including ones whose publish/commit failed) are kept per site for this tab session.
const drafts = new Map();
async function tabFiles(el, d) {
  const link = store.gh ? store.link(d) : null;
  el.innerHTML = '<div class="row"><span class="spin"></span><span class="mute">ファイルを読み込み中</span></div>';
  // F: path -> { data?, sha?, orig?, text?, del?, isNew? }
  const draft = drafts.get(d);
  const F = draft && draft.link === (link ? link.repo + '#' + link.branch : '') ? draft.F : new Map();
  let headSha = F.size ? draft.headSha : null;
  let baseRev = F.size ? draft.baseRev : null;
  if (F.size) {} else if (link) {
    const ref = await gh(`/repos/${link.repo}/git/ref/heads/${encodeURIComponent(link.branch)}`);
    headSha = ref.object.sha;
    const tree = await gh(`/repos/${link.repo}/git/trees/${headSha}?recursive=1`);
    for (const t of tree.tree) if (t.type === 'blob') F.set(t.path, { sha: t.sha, size: t.size });
  } else {
    const rev = await currentRev(d);
    if (!rev) { el.innerHTML = '<div class="card empty"><h2>ファイルがありません</h2><p>先にデプロイしてください。</p></div>'; return; }
    const st = el.querySelector('.mute');
    baseRev = String(rev);
    const buf = await pullRev(d, rev, (g, t) => { if (st) st.textContent = `ファイルを読み込み中 ${fmtSize(g)}${t ? ' / ' + fmtSize(t) : ''}`; });
    for (const f of untar(buf)) if (f.path && f.path !== 'CNAME') F.set(f.path, { data: f.data, size: f.data.length });
  }
  let cur = null, q = '';
  const enc = new TextEncoder();
  const bytesOf = f => f.text !== undefined && f.text !== f.orig ? enc.encode(f.text) : f.data;
  const utf8 = data => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); } catch { return null; } };
  const changed = f => f.del || f.isNew || f.up || (f.text !== undefined && f.text !== f.orig);
  const dirty = () => [...F.entries()].filter(([, f]) => changed(f));
  el.innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <span class="badge">${link ? `⎇ ${esc(link.repo)} · ${esc(link.branch)}` : '公開中のファイル'}</span>
      <span class="mute" id="cnt" style="font-size:13px"></span><span class="sp"></span>
      <button class="btn sm" id="up">アップロード</button><input type="file" id="upi" multiple hidden>
      <button class="btn sm" id="nf">新規ファイル</button>
      <button class="btn sm pri" id="save" disabled>${link ? 'コミット' : '公開'}</button>
    </div>
    <div class="fb card">
      <div class="ft"><input class="input" id="fq" placeholder="ファイルを検索" style="height:34px;border-radius:0;border:0;border-bottom:1px solid var(--line);flex:none"><div id="tree"></div></div>
      <div class="fe" id="ed"><div class="empty mute">ファイルを選択</div></div>
    </div>`;
  const tree = el.querySelector('#tree'), ed = el.querySelector('#ed'), save = el.querySelector('#save'), fb = el.querySelector('.fb');
  const refresh = () => {
    const ch = dirty(); save.disabled = !ch.length;
    if (ch.length) drafts.set(d, { F, headSha, baseRev, link: link ? link.repo + '#' + link.branch : '' }); else drafts.delete(d);
    save.textContent = (link ? 'コミット' : '公開') + (ch.length ? ` (${ch.length})` : '');
    el.querySelector('#cnt').textContent = `${[...F.values()].filter(f => !f.del).length} ファイル`;
  };
  let shown = 500;
  const drawTree = () => {
    const all = [...F.keys()].filter(p => !q || p.toLowerCase().includes(q)).sort();
    const paths = all.slice(0, shown);
    tree.innerHTML = paths.map(p => {
      const f = F.get(p); const name = p.split('/').pop(); const dir = p.split('/').slice(0, -1).join('/');
      const mark = f.del ? 'D' : f.isNew ? 'A' : changed(f) ? 'M' : '';
      return `<button class="fi${p === cur ? ' on' : ''}${f.del ? ' del' : ''}" data-p="${esc(p)}"><span class="trunc">${dir ? `<span class="mute">${esc(dir)}/</span>` : ''}${esc(name)}</span>${mark ? `<span class="mk mk${mark}">${mark}</span>` : ''}</button>`;
    }).join('') + (all.length > shown ? `<button class="fi" id="more"><span class="mute">さらに表示（残り ${fmtNum(all.length - shown)}）</span></button>` : '') || '<div class="pad mute" style="font-size:13px">該当なし</div>';
    const mo = tree.querySelector('#more'); if (mo) mo.onclick = () => { shown += 500; drawTree(); };
    tree.querySelectorAll('[data-p]').forEach(b => b.onclick = () => open(b.dataset.p));
    refresh();
  };
  const load = async p => {
    const f = F.get(p);
    if (f.data === undefined && link) { const bl = await gh(`/repos/${link.repo}/git/blobs/${f.sha}`); f.data = b64ToBytes(bl.content); }
    return f;
  };
  const isText = (p, data) => TEXT_EXT.test(p) || (!IMG_EXT.test(p) && data && data.length < 2e6 && !data.subarray(0, 8000).includes(0));
  const open = async p => {
    cur = p; drawTree(); fb.classList.add('editing');
    ed.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    let f; try { f = await load(p); } catch (e) { ed.innerHTML = `<div class="empty mute">${esc(e.message)}</div>`; return; }
    if (cur !== p) return;
    const size = f.text !== undefined ? new TextEncoder().encode(f.text).length : f.data.length;
    const head = `<div class="eh"><button class="btn sm fb-back" id="bk">←</button><span class="mono trunc" style="flex:1">${esc(p)}</span><span class="mute" style="font-size:12px">${fmtSize(size)}</span>
      <button class="btn sm" id="fdl" title="ダウンロード">↓</button>${!f.del && fmtParser(p) ? '<button class="btn sm" id="fmt">整形</button>' : ''}${f.del ? '<button class="btn sm" id="ud">元に戻す</button>' : '<button class="btn sm dng" id="rm">削除</button>'}</div>`;
    const asText = isText(p, f.data) && !(IMG_EXT.test(p) && !p.endsWith('.svg')) && (f.text !== undefined || utf8(f.data) !== null);
    if (!asText && IMG_EXT.test(p)) {
      const url = URL.createObjectURL(new Blob([f.data]));
      ed.innerHTML = head + `<div class="empty"><img src="${url}" style="max-width:100%;max-height:60vh;border-radius:6px"></div>`;
      const img = ed.querySelector('img'); img.onload = img.onerror = () => URL.revokeObjectURL(url);
    } else if (asText) {
      if (f.text === undefined) { f.orig = utf8(f.data); f.text = f.orig; }
      ed.innerHTML = head + `<textarea class="code-ed" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>`;
      const ta = ed.querySelector('textarea'); ta.value = f.text; ta.readOnly = !!f.del;
      ta.oninput = () => { f.text = ta.value; drawTreeSoon(); };
      ta.onkeydown = e => {
        if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.oninput(); }
        if (e.shiftKey && e.altKey && (e.key === 'F' || e.key === 'f' || e.code === 'KeyF')) { e.preventDefault(); ed.querySelector('#fmt')?.click(); }
        if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!save.disabled) save.click(); }
      };
    } else ed.innerHTML = head + `<div class="empty mute">プレビューできないファイルです</div>`;
    ed.querySelector('#fdl').onclick = () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytesOf(f)]));
      a.download = p.split('/').pop(); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    ed.querySelector('#fmt')?.addEventListener('click', async ev => {
      const ta = ed.querySelector('textarea'); if (!ta) return; const b = ev.currentTarget; b.disabled = true;
      try { const F2 = await loadFmt(); const out = await F2.format(ta.value, F2.parser(p)); if (out !== ta.value) { ta.value = out; ta.oninput(); } toast('整形しました'); }
      catch (e) { toast('整形できません: ' + String(e.message).split('\n')[0]); } finally { b.disabled = false; }
    });
    ed.querySelector('#bk').onclick = () => { cur = null; fb.classList.remove('editing'); drawTree(); };
    ed.querySelector('#rm')?.addEventListener('click', () => {
      if (f.isNew) { F.delete(p); cur = null; fb.classList.remove('editing'); ed.innerHTML = '<div class="empty mute">ファイルを選択</div>'; drawTree(); }
      else { f.del = true; open(p); }
    });
    ed.querySelector('#ud')?.addEventListener('click', () => { f.del = false; open(p); });
  };
  let tt; const drawTreeSoon = () => { clearTimeout(tt); tt = setTimeout(drawTree, 250); };
  el.querySelector('#fq').oninput = e => { q = e.target.value.trim().toLowerCase(); shown = 500; drawTreeSoon(); };
  el.querySelector('#nf').onclick = () => {
    const def = (link && normDir(link.root) !== '.' ? normDir(link.root) + '/' : '') + 'new.html';
    const p = (prompt('ファイルのパス', def) || '').trim().replace(/^\/+/, '');
    if (!p) return; if (F.has(p) && !F.get(p).del) return open(p);
    F.set(p, { data: new Uint8Array(), orig: null, text: '', isNew: true }); open(p);
  };
  const base = link && normDir(link.root) !== '.' ? normDir(link.root) + '/' : '';
  const addFiles = async list => {
    let n = 0, last;
    for (const { file, path } of list) {
      const p = (base + path).replace(/^\/+/, ''); if (!p || /(^|\/)\.git\//.test(p)) continue;
      const data = new Uint8Array(await file.arrayBuffer()); const old = F.get(p);
      F.set(p, { data, size: data.length, sha: old?.sha, up: true, isNew: !old || old.isNew }); n++; last = p;
    }
    if (!n) return; toast(`${n} 件を追加しました`); if (n === 1) open(last); else drawTree();
  };
  const upi = el.querySelector('#upi');
  el.querySelector('#up').onclick = () => upi.click();
  upi.onchange = () => { addFiles([...upi.files].map(f => ({ file: f, path: f.name }))); upi.value = ''; };
  const ftEl = el.querySelector('.ft');
  ftEl.addEventListener('dragover', e => { e.preventDefault(); ftEl.classList.add('drop'); });
  ftEl.addEventListener('dragleave', () => ftEl.classList.remove('drop'));
  ftEl.addEventListener('drop', async e => { e.preventDefault(); ftEl.classList.remove('drop'); addFiles(await collect(e.dataTransfer)); });
  save.onclick = async () => {
    const ch = dirty(); if (!ch.length) return;
    if (link) {
      const msg = prompt('コミットメッセージ', ch.length === 1 ? `Update ${ch[0][0]}` : `Update ${ch.length} files`); if (!msg) return;
      save.disabled = true; save.innerHTML = '<span class="spin" style="width:12px;height:12px"></span>';
      try {
        // Blobs go up 4 at a time (GitHub rate-limits bursts), keeping the tree in the original order.
        const items = new Array(ch.length); let next = 0;
        const worker = async () => { for (let i; (i = next++) < ch.length;) {
          const [p, f] = ch[i];
          if (f.del) { items[i] = f.isNew ? null : { path: p, mode: '100644', type: 'blob', sha: null }; continue; }
          const b = await gh(`/repos/${link.repo}/git/blobs`, { method: 'POST', body: { content: bytesToB64(bytesOf(f)), encoding: 'base64' } });
          items[i] = { path: p, mode: '100644', type: 'blob', sha: b.sha };
        } };
        await Promise.all(Array.from({ length: Math.min(4, ch.length) }, worker));
        items.splice(0, items.length, ...items.filter(Boolean));
        const ref = await gh(`/repos/${link.repo}/git/ref/heads/${encodeURIComponent(link.branch)}`);
        if (ref.object.sha !== headSha && !confirm('リモートに新しいコミットがあります。その上に重ねてコミットしますか？')) throw new Error('中止しました');
        const base = await gh(`/repos/${link.repo}/git/commits/${ref.object.sha}`);
        const t = await gh(`/repos/${link.repo}/git/trees`, { method: 'POST', body: { base_tree: base.tree.sha, tree: items } });
        const c = await gh(`/repos/${link.repo}/git/commits`, { method: 'POST', body: { message: msg, tree: t.sha, parents: [ref.object.sha] } });
        await gh(`/repos/${link.repo}/git/refs/heads/${encodeURIComponent(link.branch)}`, { method: 'PATCH', body: { sha: c.sha } });
        toast(`コミットしました (${c.sha.slice(0, 7)})。自動デプロイが始まります`);
        drafts.delete(d); tabFiles(el, d);
      } catch (e) { toast(e.message); refresh(); }
    } else {
      if (!confirm(`${ch.length} 件の変更を ${d} に公開しますか？`)) return;
      save.disabled = true; save.innerHTML = '<span class="spin" style="width:12px;height:12px"></span>';
      try {
        const files = [...F.entries()].filter(([, f]) => !f.del).map(([p, f]) => ({ path: p, file: new Blob([bytesOf(f)]) }));
        if (String(await currentRev(d)) !== baseRev && !confirm('公開中のサイトが更新されています。上書きしますか？')) throw new Error('中止しました');
        await publish(d, files);
        const al = store.aliases(d);
        if (al.length) { const rev = await currentRev(d); for (const x of al) await copyOrPublish(d, rev, x); }
        drafts.delete(d); toast('公開しました'); tabFiles(el, d);
      } catch (e) { toast(e.message); refresh(); }
    }
  };
  drawTree();
}

// ----- git (GitHub Actions auto deploy) -----
function seal(pubB64, value) {
  const pk = Uint8Array.from(atob(pubB64), c => c.charCodeAt(0));
  const eph = nacl.box.keyPair();
  const n = new Uint8Array(eph.publicKey.length + pk.length); n.set(eph.publicKey); n.set(pk, eph.publicKey.length);
  const nonce = blake2b(n, undefined, 24);
  const ct = nacl.box(new TextEncoder().encode(value), nonce, pk, eph.secretKey);
  const out = new Uint8Array(eph.publicKey.length + ct.length); out.set(eph.publicKey); out.set(ct, eph.publicKey.length);
  return btoa(String.fromCharCode(...out));
}
const b64u = s => btoa(unescape(encodeURIComponent(s)));
const PRESETS = [
  { id: 'static', name: '静的サイト', build: '', out: '.', env: 'none' },
  { id: 'vite', name: 'Vite', build: 'npm ci && npm run build', out: 'dist', env: 'node', spa: true, detect: ['vite.config.js', 'vite.config.ts', 'vite.config.mjs'] },
  { id: 'astro', name: 'Astro', build: 'npm ci && npm run build', out: 'dist', env: 'node', detect: ['astro.config.mjs', 'astro.config.ts', 'astro.config.js'] },
  { id: 'next', name: 'Next.js (static export)', build: 'npm ci && npx next build', out: 'out', env: 'node', detect: ['next.config.js', 'next.config.mjs', 'next.config.ts'] },
  { id: 'nuxt', name: 'Nuxt (generate)', build: 'npm ci && npx nuxi generate', out: '.output/public', env: 'node', detect: ['nuxt.config.ts', 'nuxt.config.js'] },
  { id: 'sveltekit', name: 'SvelteKit (adapter-static)', build: 'npm ci && npm run build', out: 'build', env: 'node', detect: ['svelte.config.js'] },
  { id: 'eleventy', name: 'Eleventy', build: 'npm ci && npx @11ty/eleventy', out: '_site', env: 'node', detect: ['.eleventy.js', 'eleventy.config.js', 'eleventy.config.mjs'] },
  { id: 'docusaurus', name: 'Docusaurus', build: 'npm ci && npm run build', out: 'build', env: 'node', detect: ['docusaurus.config.js', 'docusaurus.config.ts'] },
  { id: 'vitepress', name: 'VitePress', build: 'npm ci && npx vitepress build docs', out: 'docs/.vitepress/dist', env: 'node', detect: ['docs/.vitepress'] },
  { id: 'cra', name: 'Create React App', build: 'npm ci && npm run build', out: 'build', env: 'node', spa: true },
  { id: 'hugo', name: 'Hugo', build: 'hugo --minify', out: 'public', env: 'hugo', detect: ['hugo.toml', 'hugo.yaml', 'config.toml'] },
  { id: 'jekyll', name: 'Jekyll', build: 'bundle exec jekyll build', out: '_site', env: 'ruby', detect: ['_config.yml', 'Gemfile'] },
  { id: 'mkdocs', name: 'MkDocs', build: 'pip install mkdocs-material && mkdocs build', out: 'site', env: 'python', detect: ['mkdocs.yml'] },
  { id: 'hexo', name: 'Hexo', build: 'npm ci && npx hexo generate', out: 'public', env: 'node', detect: ['_config.landscape.yml'] },
  { id: 'gatsby', name: 'Gatsby', build: 'npm ci && npx gatsby build', out: 'public', env: 'node', detect: ['gatsby-config.js', 'gatsby-config.ts', 'gatsby-config.mjs'] },
  { id: 'parcel', name: 'Parcel', build: 'npm ci && npm run build', out: 'dist', env: 'node', detect: ['.parcelrc'] },
  { id: 'angular', name: 'Angular', build: 'npm ci && npm run build', out: 'dist/app/browser', env: 'node', spa: true, detect: ['angular.json'] },
  { id: 'reactrouter', name: 'React Router (SPA)', build: 'npm ci && npm run build', out: 'build/client', env: 'node', spa: true, detect: ['react-router.config.ts', 'react-router.config.js'] },
  { id: 'zola', name: 'Zola', build: 'zola build', out: 'public', env: 'zola' },
  { id: 'mdbook', name: 'mdBook', build: 'mdbook build', out: 'book', env: 'mdbook', detect: ['book.toml'] },
  { id: 'sphinx', name: 'Sphinx', build: 'pip install sphinx && sphinx-build -b html . _build/html', out: '_build/html', env: 'python', detect: ['conf.py'] },
  { id: 'pelican', name: 'Pelican', build: 'pip install pelican && pelican content -o output -s pelicanconf.py', out: 'output', env: 'python', detect: ['pelicanconf.py'] },
  { id: 'harp', name: 'Harp', build: 'npx -y harp . www', out: 'www', env: 'node', detect: ['harp.json', '_data.json'] },
  { id: 'h4rp', name: 'Harp (qbju/h4rp)', build: 'npx -y github:qbju/h4rp . www', out: 'www', env: 'node', detect: ['_data.js'] },
  { id: 'custom', name: 'カスタム', build: '', out: '.', env: 'node' },
];
const normDir = p => { p = (p || '.').trim().replace(/^\.?\/+/, '').replace(/\/+$/, ''); return p || '.'; };
function workflow({ branch, dir, build, domain, root = '.', env = build ? 'node' : 'none', node = '22', spa = false, paths = true }) {
  const all = [domain, ...store.aliases(domain)];
  const q = s => JSON.stringify(s);
  root = normDir(root); dir = normDir(dir);
  const setup = {
    none: '',
    node: `      - uses: actions/setup-node@v4\n        with:\n          node-version: ${q(String(node || '22'))}\n`,
    hugo: `      - uses: peaceiris/actions-hugo@v3\n        with:\n          hugo-version: latest\n          extended: true\n`,
    ruby: `      - uses: ruby/setup-ruby@v1\n        with:\n          ruby-version: "3.3"\n          bundler-cache: true\n${root !== '.' ? `          working-directory: ${q(root)}\n` : ''}`,
    python: `      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.12"\n`,
    zola: `      - uses: taiki-e/install-action@v2\n        with:\n          tool: zola\n`,
    mdbook: `      - uses: taiki-e/install-action@v2\n        with:\n          tool: mdbook\n`,
  }[env] || '';
  return `# Generated by Surge GUI
name: Deploy to Surge
on:
  push:
    branches: [${q(branch)}]
${root !== '.' && paths ? `    paths: [${q(root + '/**')}, ".github/workflows/surge.yml"]\n` : ''}  workflow_dispatch:
concurrency:
  group: surge-${domain.replace(/[^a-z0-9]/g, '-')}
  cancel-in-progress: true
jobs:
  deploy:
    runs-on: ubuntu-latest
${root !== '.' ? `    defaults:\n      run:\n        working-directory: ${q(root)}\n` : ''}    steps:
      - uses: actions/checkout@v4
${env !== 'node' && all.length ? `      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n` : ''}${setup}${build ? `      - name: Build\n        run: ${q(build)}\n` : ''}${spa ? `      - name: SPA fallback\n        run: cp ${q(dir + '/index.html')} ${q(dir + '/200.html')}\n` : ''}${all.map(x => `      - name: Publish ${x}
        run: |
          npx -y surge@${CLI_VERSION} ${q(dir)} ${q(x)}
          curl -fsS -X DELETE -u "token:$SURGE_TOKEN" https://surge.surge.sh/${x}/cache || true
        env:
          SURGE_LOGIN: \${{ secrets.SURGE_LOGIN }}
          SURGE_TOKEN: \${{ secrets.SURGE_TOKEN }}
`).join('')}`;
}
async function tabGit(el, d, opts = {}) {
  if (!store.gh) {
    el.innerHTML = `<div class="${opts.getDomain ? '' : 'card pad'}" style="max-width:640px${opts.getDomain ? ';margin-top:8px' : ''}"><h2>GitHub に接続</h2>
      <p class="mute" style="margin:0 0 16px">権限: Contents・Secrets・Workflows の読み書き（Fine-grained token）</p>
      <form id="gf"><div class="field"><label>Personal access token</label><input class="input mono" name="t" required autocomplete="off" placeholder="github_pat_…"></div>
      <div class="row"><button class="btn pri">接続</button><a class="btn" href="https://github.com/settings/personal-access-tokens/new?name=Surge+GUI&description=Surge+GUI+auto+deploy&expires_in=90&contents=write&secrets=write&workflows=write&actions=read" target="_blank" rel="noopener">トークンを作成 ↗</a></div></form></div>`;
    el.querySelector('#gf').onsubmit = async e => {
      e.preventDefault(); const t = new FormData(e.target).get('t').trim();
      try { await gh('/user', { token: t }); store.gh = t; tabGit(el, d, opts); } catch (x) { toast(x.message); }
    };
    return;
  }
  const link = opts.getDomain ? null : store.link(d);
  if (link) return gitLinked(el, d, link);
  el.innerHTML = '<div class="skel" style="width:30%"></div>';
  const [me, repos] = await Promise.all([gh('/user'), gh('/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member')]);
  el.innerHTML = `<div class="${opts.getDomain ? '' : 'card pad'}" style="max-width:640px${opts.getDomain ? ';margin-top:8px' : ''}"><div>
    <div class="row" style="margin-bottom:16px"><h2 style="margin:0">${opts.getDomain ? 'リポジトリ' : 'リポジトリを接続'}</h2><span class="sp"></span><span class="mute" style="font-size:13px">${esc(me.login)}</span><button class="btn sm" id="dc">切断</button></div>
    <form id="lf">
      <div class="field"><label>リポジトリ</label><select class="input" name="repo">${repos.map(r => `<option value="${esc(r.full_name)}" data-b="${esc(r.default_branch)}">${esc(r.full_name)}${r.private ? ' 🔒' : ''}</option>`).join('')}</select></div>
      <div class="g2">
        <div class="field"><label>ブランチ</label><select class="input mono" name="branch"></select></div>
        <div class="field"><label>ルートディレクトリ</label><input class="input mono" name="root" value="." spellcheck="false" autocapitalize="off"></div>
      </div>
      <div class="field"><label>テンプレート <span class="mute" id="det"></span></label><select class="input" name="preset">${PRESETS.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
      <div class="field"><label>ビルドコマンド <span class="mute">任意</span></label><input class="input mono" name="build" placeholder="npm ci && npm run build" spellcheck="false" autocapitalize="off"></div>
      <div class="g2">
        <div class="field"><label>公開ディレクトリ <span class="mute">ルートから</span></label><input class="input mono" name="dir" value="." spellcheck="false" autocapitalize="off"></div>
        <div class="field"><label>Node.js</label><select class="input mono" name="node">${['24', '22', '20', '18'].map(v => `<option${v === '22' ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      </div>
      <label class="row" style="gap:8px;margin:2px 0 16px;font-size:13.5px"><input type="checkbox" name="spa"> SPA フォールバック（200.html）</label>
      <details style="margin-bottom:16px"><summary class="mute" style="cursor:pointer;font-size:13px">ワークフローをプレビュー</summary><pre class="wfcode" id="wfp" style="margin-top:8px;max-height:320px;overflow:auto"></pre></details>
      <button class="btn pri" id="go">接続してデプロイ</button>
    </form><div id="gs" style="margin-top:14px"></div></div></div>`;
  const f = el.querySelector('#lf');
  const applyPreset = (id, keep) => {
    const p = PRESETS.find(x => x.id === id) || PRESETS[0]; f.preset.value = p.id;
    if (!keep) { f.build.value = p.build; f.dir.value = p.out; f.spa.checked = !!p.spa; }
    f.node.closest('.field').style.opacity = p.env === 'node' ? 1 : .45; preview();
  };
  const curCfg = () => {
    const p = PRESETS.find(x => x.id === f.preset.value);
    const root = normDir(f.root.value), out = normDir(f.dir.value);
    return { repo: f.repo.value, branch: f.branch.value || 'main', build: f.build.value.trim(), root, dir: out, preset: p.id,
      env: p.id === 'custom' || p.id === 'static' ? (f.build.value.trim() ? 'node' : 'none') : p.env, node: f.node.value, spa: f.spa.checked,
      domain: (opts.getDomain ? (opts.peekDomain?.() || 'example.surge.sh') : d) };
  };
  const preview = () => { el.querySelector('#wfp').textContent = workflow(curCfg()); };
  let detTok = 0;
  const detect = async () => {
    const t = ++detTok, det = el.querySelector('#det'); det.textContent = '検出中…';
    try {
      const root = normDir(f.root.value);
      const ls = await gh(`/repos/${f.repo.value}/contents/${root === '.' ? '' : root.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(f.branch.value)}`);
      if (t !== detTok) return;
      const names = new Set(ls.map(x => x.name)); let hit = PRESETS.find(p => p.detect?.some(n => !n.includes('/') && names.has(n)));
      if (hit?.id === 'jekyll' && names.has('scaffolds')) hit = PRESETS.find(p => p.id === 'hexo');
      // Nested markers (docs/.vitepress) need a look inside the first folder.
      for (const p of hit ? [] : PRESETS.filter(p => p.detect?.some(n => n.includes('/') && names.has(n.split('/')[0])))) {
        const n = p.detect.find(n => n.includes('/')), [dir, sub] = [n.slice(0, n.lastIndexOf('/')), n.slice(n.lastIndexOf('/') + 1)];
        try { const inner = await gh(`/repos/${f.repo.value}/contents/${[...(root === '.' ? [] : root.split('/')), ...dir.split('/')].map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(f.branch.value)}`); if (inner.some(x => x.name === sub)) { hit = p; break; } } catch {}
      }
      if (t !== detTok) return;
      if (!hit && names.has('package.json')) {
        try { const pj = JSON.parse(new TextDecoder().decode(b64ToBytes((await gh(`/repos/${f.repo.value}/contents/${root === '.' ? '' : root + '/'}package.json?ref=${encodeURIComponent(f.branch.value)}`)).content)));
          const dep = { ...pj.dependencies, ...pj.devDependencies };
          hit = PRESETS.find(p => ({ vite: 'vite', astro: 'astro', next: 'next', nuxt: 'nuxt', sveltekit: '@sveltejs/kit', eleventy: '@11ty/eleventy', docusaurus: '@docusaurus/core', vitepress: 'vitepress', cra: 'react-scripts', hexo: 'hexo', gatsby: 'gatsby', parcel: 'parcel', angular: '@angular/core', reactrouter: '@react-router/dev', harp: 'harp' })[p.id] in dep);
          if (!hit && pj.scripts?.build) hit = { ...PRESETS.find(p => p.id === 'custom') };
        } catch {}
      }
      hit ||= PRESETS[0]; applyPreset(hit.id); det.textContent = `· ${hit.name} を検出`;
    } catch { if (t === detTok) { det.textContent = ''; preview(); } }
  };
  const loadBranches = async () => {
    const def = f.repo.selectedOptions[0].dataset.b; f.branch.innerHTML = `<option>${esc(def)}</option>`;
    try { const bs = await gh(`/repos/${f.repo.value}/branches?per_page=100`); f.branch.innerHTML = [def, ...bs.map(b => b.name).filter(n => n !== def)].map(n => `<option>${esc(n)}</option>`).join(''); } catch {}
    detect();
  };
  f.repo.onchange = loadBranches; f.branch.onchange = detect;
  let rt; f.root.oninput = () => { clearTimeout(rt); rt = setTimeout(detect, 500); preview(); };
  f.preset.onchange = () => applyPreset(f.preset.value);
  for (const n of ['build', 'dir', 'node', 'spa']) f[n].addEventListener('input', preview), f[n].addEventListener('change', preview);
  if (repos.length) loadBranches();
  el.querySelector('#dc').onclick = () => { store.gh = ''; tabGit(el, d, opts); };
  f.onsubmit = async e => {
    e.preventDefault();
    const dom = opts.getDomain ? opts.getDomain() : d; if (!dom) return;
    const cfg = { ...curCfg(), domain: dom };
    const gs = el.querySelector('#gs'); const step = t => gs.innerHTML = `<div class="row"><span class="spin"></span>${esc(t)}</div>`;
    el.querySelector('#go').disabled = true;
    try {
      step('デプロイ用トークンを発行中');
      let ci;
      try { const t = await api('/token', { method: 'POST', body: { msg: `Surge GUI · ${cfg.repo}` } }); ci = t.token; } catch { ci = store.auth.token; }
      step('Secrets を設定中');
      const key = await gh(`/repos/${cfg.repo}/actions/secrets/public-key`);
      for (const [n, v] of [['SURGE_TOKEN', ci], ['SURGE_LOGIN', store.auth.email]])
        await gh(`/repos/${cfg.repo}/actions/secrets/${n}`, { method: 'PUT', body: { encrypted_value: seal(key.key, v), key_id: key.key_id } });
      step('ワークフローを追加中');
      const path = '.github/workflows/surge.yml';
      let sha; try { sha = (await gh(`/repos/${cfg.repo}/contents/${path}?ref=${encodeURIComponent(cfg.branch)}`)).sha; } catch {}
      await gh(`/repos/${cfg.repo}/contents/${path}`, { method: 'PUT', body: { message: `Deploy ${dom} with Surge`, content: b64u(workflow(cfg)), branch: cfg.branch, ...(sha ? { sha } : {}) } });
      store.link(dom, cfg); toast('接続しました。push で自動デプロイされます'); opts.done ? opts.done(dom) : gitLinked(el, dom, cfg);
    } catch (x) { gs.innerHTML = `<span class="badge err">失敗</span> ${esc(x.message)}`; el.querySelector('#go').disabled = false; }
  };
}
async function syncWorkflow(d) {
  const link = store.link(d); if (!link || !store.gh) return false;
  const path = '.github/workflows/surge.yml';
  let sha; try { sha = (await gh(`/repos/${link.repo}/contents/${path}?ref=${encodeURIComponent(link.branch)}`)).sha; } catch {}
  await gh(`/repos/${link.repo}/contents/${path}`, { method: 'PUT', body: { message: `Update Surge domains for ${d}`, content: b64u(workflow(link)), branch: link.branch, ...(sha ? { sha } : {}) } });
  return true;
}
async function gitLinked(el, d, link) {
  el.innerHTML = `<div class="card sect"><div class="body row">
      <div style="min-width:0"><div class="mute" style="font-size:12px">接続中のリポジトリ</div><a class="mono" href="https://github.com/${esc(link.repo)}" target="_blank" rel="noopener">${esc(link.repo)}</a> <span class="badge">⎇ ${esc(link.branch)}</span></div>
      <span class="sp"></span><button class="btn sm" id="rn">今すぐデプロイ</button><button class="btn sm dng" id="ul">接続解除</button></div></div>
    <h2>実行履歴</h2><div class="card" id="runs" style="overflow:hidden"><div class="pad"><div class="skel" style="width:50%"></div></div></div>`;
  el.querySelector('#ul').onclick = () => { store.link(d, null); toast('接続を解除しました（ワークフローはリポジトリに残ります）'); tabGit(el, d); };
  el.querySelector('#rn').onclick = async () => {
    try { await gh(`/repos/${link.repo}/actions/workflows/surge.yml/dispatches`, { method: 'POST', body: { ref: link.branch } }); toast('デプロイを開始しました'); setTimeout(load, 2500); } catch (x) { toast(x.message); }
  };
  const load = async () => {
    const box = el.querySelector('#runs'); if (!box) return;
    try {
      const r = await gh(`/repos/${link.repo}/actions/workflows/surge.yml/runs?per_page=10`);
      const st = x => x.status !== 'completed' ? '<span class="badge"><span class="spin" style="width:10px;height:10px;border-width:1.5px"></span>実行中</span>' : x.conclusion === 'success' ? '<span class="badge ok">● 成功</span>' : `<span class="badge err">● ${esc(x.conclusion)}</span>`;
      box.innerHTML = r.workflow_runs.length ? `<table><tbody>${r.workflow_runs.map(x => `<tr>
        <td><div class="trunc"><a href="${esc(x.html_url)}" target="_blank" rel="noopener">${esc(x.display_title)}</a></div><div class="mute mono" style="font-size:12px">${esc(x.head_sha.slice(0, 7))} · ${esc(x.event)}</div></td>
        <td>${st(x)}</td><td class="mute hide-s" style="text-align:right">${esc(ago(Date.parse(x.created_at)))}</td></tr>`).join('')}</tbody></table>` : '<div class="pad mute">まだ実行されていません</div>';
      if (r.workflow_runs.some(x => x.status !== 'completed')) setTimeout(load, 5000);
    } catch (x) { box.innerHTML = `<div class="pad mute">${esc(x.message)}</div>`; }
  };
  load();
}


const STATUS = { live: ['ok', '● 公開中'], securing: ['', '証明書を発行中'], 'waiting on dns': ['err', 'DNS 待ち'], ready: ['', 'メール確認待ち'] };
async function domainCard(dom, primary, d) {
  let st = null; try { st = await api(`/${dom}/status`); } catch {}
  const [cls, lab] = STATUS[st?.status] || ['', st?.status || '—'];
  const rec = st?.records || {}; const sub = subLabel(dom); const isSub = !!sub;
  const custom = !dom.endsWith('.surge.sh');
  const needs = custom && st && st.status !== 'live';
  return `<div class="card sect"><div class="body">
    <div class="row"><a class="mono" href="https://${esc(dom)}" target="_blank" rel="noopener" style="font-weight:500">${esc(dom)}</a>
      <span class="badge ${cls}">${esc(lab)}</span>${primary ? '<span class="badge">プライマリ</span>' : ''}<span class="sp"></span>
      ${custom ? `<button class="btn sm" data-ref="${esc(dom)}">再確認</button><button class="btn sm" data-enc="${esc(dom)}" title="証明書を今すぐ発行">証明書を発行</button>` : ''}${primary ? '' : `<button class="btn sm" data-sync="${esc(dom)}">同期</button><button class="btn sm" data-pri="${esc(dom)}">プライマリにする</button><button class="btn sm" data-unlink="${esc(dom)}">紐付け解除</button><button class="btn sm dng" data-rm="${esc(dom)}">削除</button>`}</div>
    ${needs ? `<div style="margin-top:14px"><div class="mute" style="font-size:13px;margin-bottom:8px">DNS プロバイダで次のレコードを設定</div>
      <div class="card" style="overflow:hidden;box-shadow:none"><table><thead><tr><th>タイプ</th><th>名前</th><th>値</th></tr></thead><tbody>
      ${isSub ? `<tr><td class="mono">CNAME</td><td class="mono">${esc(sub)}</td><td class="mono">${esc(rec.cname || 'geo.surge.world')}</td></tr>`
        : (rec.a || ['138.197.235.123']).map(a => `<tr><td class="mono">A</td><td class="mono">@</td><td class="mono">${esc(a)}</td></tr>`).join('')}
      </tbody></table></div>
      ${isSub ? '' : `<div class="mute" style="font-size:12px;margin-top:8px">または ネームサーバーを ns1〜ns4.surge.world に変更</div>`}
      ${st?.evidence?.dns ? `<div class="mute mono" style="font-size:12px;margin-top:8px">現在: ${esc([...(st.evidence.dns.addresses || []), st.evidence.dns.cname].filter(Boolean).join(', ') || '未解決')}</div>` : ''}
    </div>` : ''}
  </div></div>`;
}
async function tabDomains(el, d) {
  const al = store.aliases(d);
  el.innerHTML = `<div id="dl"><div class="skel" style="width:40%"></div></div>
    <div class="card sect"><div class="body"><h2>ドメインを追加</h2>
      <form id="af" class="row" style="flex-wrap:nowrap"><input class="input mono" name="dom" placeholder="www.example.com" autocapitalize="off" spellcheck="false" required><button class="btn pri" id="ab">追加</button></form>
      <div id="as" style="margin-top:12px"></div>
      <div id="exbox"></div></div></div>`;
  const list = el.querySelector('#dl');
  const [cards, sites] = await Promise.all([
    Promise.all([d, ...al].map((x, i) => domainCard(x, i === 0, d))),
    api('/list?limit=200').catch(() => []),
  ]);
  list.innerHTML = cards.join('');
  const used = new Set([d, ...al]);
  const avail = (sites || []).map(s => s.domain).filter(x => !used.has(x));
  if (avail.length) {
    el.querySelector('#exbox').innerHTML = `<hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
      <h2 style="font-size:14px;margin-bottom:8px">既存のサイトを紐付け</h2>
      <form id="ef" class="row" style="gap:8px;flex-wrap:wrap">
        <select class="input mono" name="dom" style="flex:1;min-width:200px">${avail.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select>
        <label class="row" style="gap:6px;font-size:13px"><input type="checkbox" name="sync"> 同期する</label>
        <button class="btn" id="eb">紐付け</button>
      </form>`;
    el.querySelector('#ef').onsubmit = async e => {
      e.preventDefault();
      const x = e.target.dom.value, doSync = e.target.sync.checked;
      el.querySelector('#eb').disabled = true;
      try {
        if (doSync) { const rev = await currentRev(d); if (!rev) throw new Error('先にデプロイしてください'); await copyOrPublish(d, rev, x); }
        await store.aliases(d, [...store.aliases(d), x]);
        if (await syncWorkflow(d).catch(() => false)) toast('紐付けました（GitHub からのデプロイにも反映）'); else toast('紐付けました');
        tabDomains(el, d);
      } catch (er) { toast(er.message); el.querySelector('#eb').disabled = false; }
    };
  }
  list.querySelectorAll('[data-ref]').forEach(b => b.onclick = () => tabDomains(el, d));
  list.querySelectorAll('[data-enc]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.innerHTML = '<span class="spin" style="width:12px;height:12px"></span>';
    try { await api(`/${b.dataset.enc}/encrypt`, { method: 'PUT', headers: { accept: 'application/x-ndjson' } }); toast('証明書の発行を開始しました'); tabDomains(el, d); }
    catch (e) { toast(e.message); b.disabled = false; b.textContent = '証明書を発行'; }
  });
  for (const x of [d, ...al].filter(isApex)) { const c = document.createElement('div'); list.append(c); dnsCard(c, x); }
  list.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => {
    const x = b.dataset.unlink;
    if (!confirm(`${x} の紐付けを解除しますか？（Surge 上のサイトは削除されません）`)) return;
    await store.aliases(d, store.aliases(d).filter(y => y !== x));
    syncWorkflow(d).catch(() => {});
    toast('紐付けを解除しました'); tabDomains(el, d);
  });
  list.querySelectorAll('[data-pri]').forEach(b => b.onclick = async () => {
    const x = b.dataset.pri;
    if (!confirm(`${x} をプライマリドメインにしますか？`)) return;
    const nextAl = [d, ...store.aliases(d).filter(y => y !== x)];
    await store.aliases(d, []);
    await store.aliases(x, nextAl);
    const lnk = store.link(d);
    if (lnk) { await store.link(x, { ...lnk, domain: x }); await store.link(d, null); syncWorkflow(x).catch(() => {}); }
    toast('プライマリを切り替えました');
    go('/p/' + encodeURIComponent(x) + '/domains');
  });
  list.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    const x = b.dataset.rm;
    if (!await confirmDlg('ドメインを削除', `${x} の公開を停止して Surge から削除します。`, x, '削除する')) return;
    try { await api(`/${x}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) return toast(e.message); }
    await store.aliases(d, store.aliases(d).filter(y => y !== x)); syncWorkflow(d).catch(() => {}); toast('削除しました'); tabDomains(el, d);
  });
  el.querySelectorAll('[data-sync]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.innerHTML = '<span class="spin" style="width:12px;height:12px"></span>';
    try { const rev = await currentRev(d); await copyOrPublish(d, rev, b.dataset.sync); toast(`${b.dataset.sync} を同期しました`); tabDomains(el, d); }
    catch (e) { toast(e.message); b.disabled = false; b.textContent = '同期'; }
  });
  el.querySelector('#af').onsubmit = async e => {
    e.preventDefault();
    const x = normDomain(e.target.dom.value);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x)) return toast('ドメインが正しくありません');
    if (x === d || al.includes(x)) return toast('すでに追加されています');
    const as = el.querySelector('#as'); el.querySelector('#ab').disabled = true;
    as.innerHTML = '<div class="row"><span class="spin"></span>現在のデプロイをコピー中</div>';
    try {
      const rev = await currentRev(d); if (!rev) throw new Error('先にデプロイしてください');
      await copyOrPublish(d, rev, x);
      await store.aliases(d, [...store.aliases(d), x]);
      if (await syncWorkflow(d).catch(() => false)) toast('追加しました（GitHub からのデプロイにも反映）'); else toast('追加しました');
      tabDomains(el, d);
    } catch (er) { as.innerHTML = `<span class="badge err">失敗</span> ${esc(er.message)}`; el.querySelector('#ab').disabled = false; }
  };
}

function emptyDlg() {
  return new Promise(res => {
    const dl = document.createElement('dialog');
    dl.innerHTML = `<form method="dialog"><div class="body"><p style="margin:0">空で作成しますか？</p></div>
      <div class="foot"><button class="btn" value="no">キャンセル</button><button class="btn pri" value="yes">作成</button></div></form>`;
    document.body.append(dl);
    dl.onclose = () => { res(dl.returnValue === 'yes'); dl.remove(); };
    dl.showModal();
  });
}

// ----- settings -----
function confirmDlg(title, body, word, label) {
  return new Promise(res => {
    const dl = document.createElement('dialog');
    dl.innerHTML = `<form method="dialog"><div class="body"><h2>${esc(title)}</h2><p class="mute" style="margin:0 0 16px">${esc(body)}</p>
      <div class="field"><label>確認のため <span class="mono">${esc(word)}</span> と入力</label><input class="input mono" autocomplete="off"></div></div>
      <div class="foot"><button class="btn" value="no">キャンセル</button><button class="btn dng fill" value="yes" disabled>${esc(label)}</button></div></form>`;
    document.body.append(dl); const inp = dl.querySelector('input'), ok = dl.querySelector('[value=yes]');
    inp.oninput = () => ok.disabled = inp.value.trim() !== word;
    dl.onclose = () => { res(dl.returnValue === 'yes'); dl.remove(); };
    dl.showModal();
  });
}
async function tabSettings(el, d) {
  el.innerHTML = `
    <div class="card sect"><div class="body"><h2>キャッシュ</h2><p>CDN のキャッシュを今すぐ破棄します。</p></div><div class="foot"><span></span><button class="btn sm" id="bust">キャッシュを削除</button></div></div>
    <div class="card sect" id="cfg"><div class="body"><h2>配信設定</h2><div class="mute">読み込み中…</div></div></div>
    <div id="pro"></div>
    <div class="card sect" id="certbox"><div class="body"><h2>SSL 証明書</h2><div id="certs" class="mute">読み込み中…</div></div></div>
    <div class="card sect" id="own"><div class="body"><h2>所有者と譲渡</h2><div class="mute">読み込み中…</div></div></div>
    <div class="card sect" id="aud"><div class="body"><div class="row"><h2 style="margin:0">エッジ診断</h2><span class="sp"></span><button class="btn sm" id="audb">調べる</button></div><p>各配信ノードが同じリビジョンを持っているか確認します。</p><div id="audr"></div></div></div>
    <div class="card sect danger"><div class="body"><h2>プロジェクトを削除</h2><p>${esc(d)} を Surge から完全に削除します。元に戻せません。</p></div>
      <div class="foot"><span></span><button class="btn sm dng fill" id="td">削除</button></div></div>`;
  el.querySelector('#bust').onclick = async () => { try { await api(`/${d}/cache`, { method: 'DELETE' }); toast('キャッシュを削除しました'); } catch (e) { toast(e.message); } };
  el.querySelector('#td').onclick = async () => {
    if (!await confirmDlg('プロジェクトを削除', 'すべてのリビジョンが削除されます。', d, '削除する')) return;
    try { await api(`/${d}`, { method: 'DELETE' }); await store.link(d, null); await store.aliases(d, []); toast('削除しました'); go('/'); } catch (e) { toast(e.message); }
  };
  proFeatures(el.querySelector('#pro'), d);
  configCard(el.querySelector('#cfg'), d);
  ownerCard(el.querySelector('#own'), d);
  el.querySelector('#audb').onclick = () => auditCard(el.querySelector('#audr'), d);
  api(`/${d}/certs`).then(c => {
    const list = Array.isArray(c) ? c : (c?.certs || []);
    el.querySelector('#certs').innerHTML = list.length ? list.map(x => `<div class="row"><span class="badge ok">有効</span><span class="mono">${esc(x.subject || '')}</span><span class="mute">${x.expInDays != null ? `残り ${esc(x.expInDays)} 日` : esc(x.notAfter || '')}</span></div>`).join('') : '証明書はまだありません';
  }).catch(() => { el.querySelector('#certs').textContent = d.endsWith('.surge.sh') ? '*.surge.sh のワイルドカード証明書で配信中' : '取得できませんでした'; });
}

// ----- Pro features (AUTH / ROUTER files). Locked with an upgrade prompt on the Free plan. -----
const LOCK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const PRO = [
  { file: 'AUTH', title: 'パスワード保護', desc: 'サイト全体や特定のパスに、パスワードやメールアドレスでのサインインを付けます。',
    ex: '# パス  許可する人\n/*         viewer:letmein\n/admin/*   you@example.com\n/drafts/*  *@example.com collaborators', doc: 'https://surge.sh/docs/platform/auth' },
  { file: 'ROUTER', title: 'リダイレクト', desc: '古い URL を新しい URL に転送します（301 / 302 / 307）。',
    ex: '# コード  元のパス  転送先\n301   /contact          /about\n301   /blog/:slug       /articles/:slug\n307   /code             https://github.com/you/repo', doc: 'https://surge.sh/docs/platform/redirects' },
];
async function proFeatures(box, d) {
  let a = null; try { a = await api('/account'); } catch {}
  const paid = !!a?.plan && (+a.plan.amount > 0 || (a.plan.name && !/free/i.test(a.plan.name)));
  box.innerHTML = PRO.map(f => `
    <div class="card sect pro${paid ? '' : ' locked'}" data-f="${f.file}"><div class="body">
      <div class="row"><h2 style="margin:0">${esc(f.title)}</h2><span class="badge">${paid ? '' : LOCK}Pro</span><span class="sp"></span><a class="mute" style="font-size:12px" href="${f.doc}" target="_blank" rel="noopener">書き方 ↗</a></div>
      <p>${esc(f.desc)}</p>
      <textarea class="input mono" rows="5" spellcheck="false" autocapitalize="off" autocomplete="off" style="height:auto;padding:10px 12px;margin-top:12px;resize:vertical" placeholder="${esc(f.ex)}" disabled></textarea>
    </div><div class="foot">${paid
      ? `<span class="mute st" style="font-size:12px">読み込み中…</span><button class="btn sm pri sv" disabled>保存して公開</button>`
      : `<span class="row" style="font-size:13px;gap:6px">${LOCK}<span>この機能は Surge Pro（$30/月）で使えます。課金してください</span></span><a class="btn sm pri" href="#/account">アップグレード</a>`}</div></div>`).join('');
  if (!paid) return;
  let files;
  try { files = await revFiles(d, await currentRev(d)); }
  catch (e) { box.querySelectorAll('.st').forEach(x => x.textContent = '現在のファイルを取得できませんでした'); return; }
  for (const f of PRO) {
    const card = box.querySelector(`[data-f="${f.file}"]`), ta = card.querySelector('textarea'), st = card.querySelector('.st'), sv = card.querySelector('.sv');
    const cur = files.find(x => x.path === f.file);
    ta.value = cur ? await cur.file.text() : ''; ta.disabled = false; const orig = ta.value;
    const upd = () => { sv.disabled = ta.value === orig; st.textContent = ta.value === orig ? (orig.trim() ? '有効' : '未設定') : '未保存の変更があります'; };
    ta.oninput = upd; upd();
    sv.onclick = async () => {
      sv.disabled = true; ta.disabled = true; st.textContent = '公開中…';
      try {
        const next = files.filter(x => x.path !== f.file);
        if (ta.value.trim()) next.push({ path: f.file, file: new Blob([ta.value.replace(/\s*$/, '\n')]) });
        await publish(d, next);
        const al = store.aliases(d);
        if (al.length) { const rev = await currentRev(d); for (const x of al) await copyOrPublish(d, rev, x); }
        toast(`${f.title}を更新しました`); proFeatures(box, d);
      } catch (e) { toast(e.message); ta.disabled = false; upd(); }
    };
  }
}

// ----- account -----
async function viewAccount() {
  shell('<div class="skel" style="width:30%"></div>', '<b>アカウント</b>');
  const main = document.getElementById('main');
  const [a, pl, sub] = await Promise.all([api('/account'), api('/plans').catch(() => null), api('/subscription').catch(() => null)]);
  const plans = pl?.list || [];
  const money = p => +p.amount ? `$${(+p.amount / 100).toFixed(0)}<span class="mute" style="font-size:13px;font-weight:400"> / 月</span>` : '無料';
  if (!main.isConnected) return;
  main.innerHTML = `
    <div class="head"><h1>アカウント</h1></div>
    <div class="card sect"><div class="body"><dl class="kv">
      <dt>メール</dt><dd>${esc(a.email)} ${a.email_verified_at ? '<span class="badge ok">確認済み</span>' : '<span class="badge">未確認</span> <button class="btn sm" id="vr">確認メールを再送</button>'}</dd>
      <dt>プラン</dt><dd>${esc(a.plan?.name || '—')}</dd>
      <dt>ID</dt><dd class="mono">${esc(a.id)}</dd>
    </dl></div></div>
    <div class="row" style="margin:28px 0 12px"><h2 style="margin:0">プラン</h2><span class="sp"></span>${sub?.subscription ? '<button class="btn sm" id="bill">支払いを管理 ↗</button>' : ''}</div>
    <div class="grid" style="margin-bottom:20px">${(plans.length ? plans : [a.plan]).filter(Boolean).map(p => `
      <div class="card pad" style="display:flex;flex-direction:column;gap:12px${p.current ? ';border-color:var(--fg)' : ''}">
        <div class="row"><b style="font-size:15px">${esc(p.name)}</b>${p.current ? '<span class="badge ok">現在のプラン</span>' : ''}</div>
        <div style="font-size:26px;font-weight:600;letter-spacing:-.02em">${money(p)}</div>
        <ul style="margin:0;padding-left:18px;color:var(--mute);font-size:13px;flex:1">${(p.perks || []).map(x => `<li>${esc(x.replace('[everything in the Free plan]', 'Free プランのすべて'))}</li>`).join('')}</ul>
        ${p.current ? '' : `<button class="btn ${+p.amount ? 'pri' : ''}" data-plan="${esc(p.id)}">${+p.amount > +(a.plan?.amount || 0) ? 'アップグレード' : '変更'} ↗</button>`}
      </div>`).join('')}</div>
    <div class="card sect"><div class="body"><h2>コードを使う</h2><p>Org の招待コードやドメインの譲渡コードを受け取ったら、ここに入力します。</p>
      <form id="cf" class="row" style="flex-wrap:nowrap;margin-top:12px"><input class="input mono" name="c" placeholder="コード" autocomplete="off" autocapitalize="off" spellcheck="false" required><button class="btn pri" name="go" value="claim">受け取る</button><button class="btn" name="go" value="scrap">取り消す</button></form></div></div>
    <div class="card sect"><div class="body row"><div><h2 style="margin:0">ログアウト</h2></div><span class="sp"></span><button class="btn" id="lo">ログアウト</button></div></div>
    <p class="mute" style="font-size:13px;margin:20px 0"><a href="https://surgegui.surge.sh/" target="_blank" rel="noopener">Surge GUI のソースコード ↗</a></p>
    <div class="card sect danger"><div class="body"><h2>アカウントを削除</h2><p>Surge アカウントと、すべてのプロジェクトを削除します。元に戻せません。</p></div>
      <div class="foot"><span></span><button class="btn sm dng fill" id="nuke">アカウントを削除</button></div></div>`;
  claimForm(document.getElementById('cf'));
  document.getElementById('nuke').onclick = async () => {
    if (!await confirmDlg('アカウントを削除', 'すべてのプロジェクトとトークンが削除されます。', a.email, '削除する')) return;
    try { await api('/account', { method: 'DELETE' }); store.auth = null; toast('アカウントを削除しました'); go('/'); } catch (e) { toast(e.message); }
  };
  document.getElementById('lo').onclick = () => { store.auth = null; go('/'); };
  document.getElementById('vr')?.addEventListener('click', async ev => { ev.target.disabled = true; try { await api('/verification', { method: 'POST', body: {} }); toast('確認メールを送信しました'); } catch (e) { toast(e.message); ev.target.disabled = false; } });
  const openLink = async (path, body) => {
    const w = window.open('about:blank', '_blank');
    try { const r = await api(path, { method: 'POST', body }); if (!r?.url) throw new Error('リンクを取得できませんでした'); w ? (w.location.href = r.url) : (location.href = r.url); }
    catch (e) { w?.close(); toast(e.message); }
  };
  document.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => openLink('/upgrade/link', { plan: b.dataset.plan }));
  document.getElementById('bill')?.addEventListener('click', () => openLink('/billing/link', {}));
}
// ----- MCP -----
function viewMcp() {
  shell('', '<b>MCP（AI 連携）</b>');
  let tok = null, ro = false;
  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="head"><h1>MCP（AI 連携）</h1></div>
    <p class="mute" style="margin:-8px 0 20px">Claude や ChatGPT などの AI から、サイトの一覧・デプロイ・ロールバック・設定変更ができます。</p>
    <div class="card sect"><div class="body">
      <h2>1. 専用トークン</h2>
      <p>AI ごとに専用トークンを作ると、あとでそれだけ失効できます。</p>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="mk">MCP 用トークンを作成</button><span class="mute" id="tk" style="font-size:13px">未作成（URL には &lt;トークン&gt; と表示）</span></div>
    </div></div>
    <div class="card sect"><div class="body">
      <h2>2. 権限</h2>
      <div class="row" style="gap:16px;margin-top:8px">
        <label class="row" style="gap:6px"><input type="radio" name="md" value="rw" checked> デプロイも許可</label>
        <label class="row" style="gap:6px"><input type="radio" name="md" value="ro"> 読み取りのみ</label>
      </div>
      <p class="mute" style="font-size:13px;margin-top:10px">サイト削除・リビジョン削除・DNS 削除は AI からはできません。書き込みは 1 分 5 回・1 時間 30 回、新しいサイトは 1 時間 3 つまで。変なデプロイはロールバックで戻せます。</p>
    </div></div>
    <div class="card sect"><div class="body" id="cfg"></div></div>`;
  const cp = v => { navigator.clipboard.writeText(v); toast('コピーしました'); };
  const line = (label, v) => `<div style="margin:12px 0 4px;font-size:13px" class="mute">${label}</div><div class="row" style="flex-wrap:nowrap"><code class="mono trunc" style="flex:1">${esc(v)}</code><button class="btn sm" data-cp="${esc(v)}">コピー</button></div>`;
  const draw = () => {
    const base = location.origin + '/mcp' + (ro ? '/ro' : ''), t = tok || (lang === 'ja' ? '<トークン>' : '<token>');
    const json = JSON.stringify({ mcpServers: { surge: { type: 'http', url: base, headers: { Authorization: 'Bearer ' + t } } } }, null, 2);
    document.getElementById('cfg').innerHTML = `
      <h2>3. 接続</h2>
      <h3 style="margin:16px 0 0;font-size:14px">ChatGPT</h3>
      <p class="mute" style="font-size:13px">カスタム MCP サーバーとして追加し、認証は「なし」にします。</p>
      ${line('サーバー URL', base + '/' + t)}
      <h3 style="margin:22px 0 0;font-size:14px">Claude・Cursor・VS Code など</h3>
      ${line('URL', base)}${line('ヘッダー', 'Authorization: Bearer ' + t)}
      <div style="margin:12px 0 4px;font-size:13px" class="mute">設定 JSON</div>
      <div style="position:relative"><pre class="mono" style="margin:0;padding:12px;background:var(--bg2);border-radius:8px;overflow:auto;font-size:12px">${esc(json)}</pre><button class="btn sm" data-cp="${esc(json)}" style="position:absolute;top:8px;right:8px">コピー</button></div>
      ${tok ? '' : '<p class="mute" style="font-size:13px;margin-top:12px">トークンを作ると、ここに入った状態でコピーできます。</p>'}`;
    main.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => cp(b.dataset.cp));
  };
  main.querySelectorAll('[name=md]').forEach(r => r.onchange = () => { ro = r.value === 'ro' && r.checked; draw(); });
  document.getElementById('mk').onclick = async ev => {
    ev.target.disabled = true;
    try { const r = await api('/token', { method: 'POST', body: { msg: 'MCP ' + new Date().toISOString().slice(0, 10) } }); tok = r.token;
      document.getElementById('tk').textContent = '作成しました（この画面を閉じると再表示できません。不要になったらトークン画面で失効）'; draw(); }
    catch (e) { toast(e.message); ev.target.disabled = false; }
  };
  draw();
}
async function viewTokens() {
  shell('<div class="skel" style="width:30%"></div>', '<b>トークン</b>');
  const main = document.getElementById('main');
  const draw = async () => {
    const list = await api('/tokens');
    if (!main.isConnected) return;
    main.innerHTML = `
      <div class="head"><h1>トークン</h1><span class="sp"></span><button class="btn pri" id="nt">トークンを作成</button></div>
      <div id="nv"></div>
      <div class="card" style="overflow:hidden"><table><thead><tr><th>名前</th><th class="hide-s">ID</th><th class="hide-s">作成</th><th></th></tr></thead><tbody>
      ${(list || []).map(t => `<tr><td class="trunc">${esc(t.msg || '—')}</td><td class="mono hide-s">${esc(t.id)}</td><td class="mute hide-s">${esc(when(t.created_at))}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-tx="${esc(t.id)}" title="Org へ移す">Org へ移す</button> <button class="btn sm dng" data-id="${esc(t.id)}">失効</button></td></tr>`).join('') || '<tr><td colspan="4" class="mute">トークンはありません</td></tr>'}
      </tbody></table></div>`;
    document.getElementById('nt').onclick = async () => {
      const msg = prompt('トークン名', 'CI'); if (msg == null) return;
      try { const t = await api('/token', { method: 'POST', body: { msg } }); await draw(); document.getElementById('nv').innerHTML = `<div class="card pad sect"><div class="mute" style="font-size:12px;margin-bottom:6px">この値は一度しか表示されません</div><div class="row"><code class="mono trunc" style="flex:1">${esc(t.token)}</code><button class="btn sm" id="cp">コピー</button></div></div>`; document.getElementById('cp').onclick = () => { navigator.clipboard.writeText(t.token); toast('コピーしました'); }; } catch (e) { toast(e.message); }
    };
    document.querySelectorAll('[data-id]').forEach(b => b.onclick = async () => {
      if (!confirm('このトークンを失効させますか？')) return;
      try { await api('/tokens/' + b.dataset.id, { method: 'DELETE' }); toast('失効しました'); draw(); } catch (e) { toast(e.message); }
    });
    document.querySelectorAll('[data-tx]').forEach(b => b.onclick = async () => {
      const org = await pickOrg(); if (!org) return;
      try { await api('/tokens/' + b.dataset.tx, { method: 'PUT', body: { org } }); toast(`${org} に移しました`); draw(); } catch (e) { toast(e.message); }
    });
  };
  await draw();
}

// ----- DNS (apex custom domains only; Surge refuses DNS on subdomains) -----
const MULTI_TLD = /\.(?:(?:co|ne|or|ac|ad|ed|go|gr|lg|com|net|org|edu|gov|me)\.[a-z]{2}|uk\.com|eu\.com|us\.com|jp\.net|uk\.net)$/i;
const apexOf = d => { const p = d.split('.'), m = MULTI_TLD.test(d) ? 3 : 2; return p.length <= m ? d : p.slice(-m).join('.'); };
const subLabel = d => { const a = apexOf(d); return d.length > a.length ? d.slice(0, d.length - a.length - 1) : ''; };
const isApex = x => !x.endsWith('.surge.sh') && x === apexOf(x);
const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'ALIAS', 'MX', 'TXT', 'CAA', 'NS', 'SRV'];
async function dnsCard(box, dom) {
  box.innerHTML = `<div class="card sect"><div class="body"><h2>DNS レコード <span class="mono mute" style="font-weight:400">${esc(dom)}</span></h2><div class="dr mute">読み込み中…</div></div></div>`;
  let r; try { r = await api(`/${dom}/dns`); }
  catch (e) { box.querySelector('.dr').innerHTML = e.status === 405 ? 'ネームサーバーを Surge に向けると、ここで DNS を管理できます。' : esc(e.message); return; }
  const recs = r?.records || [];
  box.querySelector('.dr').outerHTML = `
    <div class="card" style="overflow:hidden;box-shadow:none;margin:10px 0 14px"><table><thead><tr><th>名前</th><th>タイプ</th><th>値</th><th></th></tr></thead><tbody>
    ${recs.map(x => `<tr><td class="mono">${esc(x.name)}</td><td class="mono">${esc(x.type)}</td><td class="mono trunc" style="max-width:280px">${x.priority != null && x.priority !== '' ? esc(x.priority) + ' ' : ''}${esc(x.value)}</td>
      <td style="text-align:right">${x.id ? `<button class="btn sm dng" data-rr="${esc(x.id)}">削除</button>` : '<span class="mute" style="font-size:12px">自動</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="mute">レコードはありません</td></tr>'}
    </tbody></table></div>
    <form class="row dnsf" style="gap:8px">
      <select class="input" name="type" style="width:auto">${DNS_TYPES.map(t => `<option>${t}</option>`).join('')}</select>
      <input class="input mono" name="name" placeholder="名前（@ / www）" style="flex:1;min-width:90px" autocapitalize="off" spellcheck="false" required>
      <input class="input mono" name="priority" placeholder="優先度" style="width:80px;display:none" inputmode="numeric">
      <input class="input mono" name="value" placeholder="値" style="flex:2;min-width:140px" autocapitalize="off" spellcheck="false" required>
      <button class="btn pri">追加</button></form>`;
  const f = box.querySelector('.dnsf');
  f.type.onchange = () => f.priority.style.display = f.type.value === 'MX' ? '' : 'none';
  f.onsubmit = async e => {
    e.preventDefault();
    const body = { type: f.type.value, name: f.name.value.trim(), value: f.value.value.trim() };
    if (body.type === 'MX') body.priority = f.priority.value.trim() || '10';
    try { await api(`/${dom}/dns`, { method: 'POST', body }); toast('レコードを追加しました'); dnsCard(box, dom); } catch (er) { toast(er.message); }
  };
  box.querySelectorAll('[data-rr]').forEach(b => b.onclick = async () => {
    if (!confirm('このレコードを削除しますか？')) return;
    try { await api(`/${dom}/dns/${b.dataset.rr}`, { method: 'DELETE' }); toast('レコードを削除しました'); dnsCard(box, dom); } catch (e) { toast(e.message); }
  });
}

// ----- project config (PUT /:domain/settings; {} reads the current values) -----
async function configCard(box, d) {
  let c; try { c = await api(`/${d}/settings`, { method: 'PUT', body: {} }); }
  catch (e) { box.querySelector('.mute').textContent = e.message; return; }
  box.innerHTML = `<form class="body cfgf"><h2>配信設定</h2>
    <div class="field"><label>HTTPS を強制</label><select class="input" name="force"><option value="">しない</option><option value="https">HTTPS へ転送</option><option value="http">HTTP へ転送</option></select></div>
    <div class="field"><label>ドメインごと転送</label><input class="input mono" name="redirect" placeholder="example.com（空欄で無効）" autocapitalize="off" spellcheck="false"></div>
    <div class="field"><label>CORS（許可するオリジン）</label><input class="input mono" name="cors" placeholder="* または https://example.com" autocapitalize="off" spellcheck="false"></div>
    <div class="field"><label>HSTS（秒）</label><input class="input mono" name="hsts" placeholder="31536000" inputmode="numeric"></div>
    <label class="row" style="gap:8px;font-size:14px"><input type="checkbox" name="private"> 非公開（公開できる人だけが見られる）</label>
  </form><div class="foot"><span class="mute st" style="font-size:12px"></span><button class="btn sm pri sv" disabled>保存</button></div>`;
  const f = box.querySelector('.cfgf'), sv = box.querySelector('.sv'), st = box.querySelector('.st');
  const fill = c => { f.force.value = c.force || ''; f.redirect.value = c.redirect || ''; f.cors.value = c.cors || ''; f.hsts.value = c.hsts ?? ''; f.private.checked = c.private === true || c.private === 'true'; };
  const read = () => ({ force: f.force.value || null, redirect: f.redirect.value.trim() || null, cors: f.cors.value.trim() || null, hsts: f.hsts.value.trim() || null, private: f.private.checked });
  fill(c); const orig = JSON.stringify(read());
  f.oninput = f.onchange = () => { const ch = JSON.stringify(read()) !== orig; sv.disabled = !ch; st.textContent = ch ? '未保存の変更があります' : ''; };
  f.onsubmit = e => e.preventDefault();
  sv.onclick = async () => {
    sv.disabled = true; const v = read();
    const body = { ...v, private: undefined, [v.private ? 'private' : 'public']: true };
    try { await api(`/${d}/settings`, { method: 'PUT', body }); toast('配信設定を保存しました'); configCard(box, d); }
    catch (e) { toast(e.message); sv.disabled = false; }
  };
}

// ----- owner / transfer -----
async function ownerCard(box, d) {
  let o, orgs = []; try { [o, orgs] = await Promise.all([api(`/${d}/owner`), api('/orgs').catch(() => [])]); }
  catch (e) { box.querySelector('.mute').textContent = e.message; return; }
  const ow = o?.owner || {}, label = ow.org ? `${ow.org.slug}（Org）` : (ow.account || '—');
  box.innerHTML = `<div class="body"><h2>所有者と譲渡</h2><dl class="kv"><dt>所有者</dt><dd class="trunc">${esc(label)}</dd></dl>
    <p style="margin-top:12px">譲渡コードを渡すと、受け取った人のアカウントにこのドメインが移ります。</p>
    <div class="row" style="margin-top:10px;gap:8px"><button class="btn sm" id="txc">譲渡コードを発行</button>
      ${orgs.length ? `<select class="input" id="txo" style="width:auto">${orgs.map(g => `<option value="${esc(g.slug)}">${esc(g.slug)}</option>`).join('')}</select><button class="btn sm" id="txg">Org に移す</button>` : ''}
      ${ow.org ? `<button class="btn sm" id="txm">自分のアカウントに戻す</button>` : ''}</div><div id="txr" style="margin-top:12px"></div></div>`;
  box.querySelector('#txc').onclick = async () => {
    try { const r = await api(`/${d}/owner/code`, { method: 'POST', body: {} });
      const link = `https://auth.surge.sh/claim/${encodeURIComponent(r.code)}`;
      box.querySelector('#txr').innerHTML = `<div class="card pad" style="box-shadow:none"><div class="mute" style="font-size:12px;margin-bottom:6px">新しいコードを出すと前のコードは無効になります</div>
        <div class="row"><code class="mono trunc" style="flex:1">${esc(r.code)}</code><button class="btn sm" data-cp="${esc(r.code)}">コピー</button></div>
        <div class="row" style="margin-top:6px"><a class="mono trunc" style="flex:1;font-size:12px" href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a><button class="btn sm" data-cp="${esc(link)}">コピー</button></div></div>`;
      box.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => { navigator.clipboard.writeText(b.dataset.cp); toast('コピーしました'); });
    } catch (e) { toast(e.message); }
  };
  const move = async to => { try { await api(`/${d}/owner`, { method: 'PUT', body: { to } }); toast('所有者を変更しました'); ownerCard(box, d); } catch (e) { toast(e.message); } };
  box.querySelector('#txg')?.addEventListener('click', () => { const g = box.querySelector('#txo').value; if (confirm(`${d} を ${g} に移しますか？`)) move(g); });
  box.querySelector('#txm')?.addEventListener('click', () => move(store.auth.email));
}

// ----- edge audit -----
async function auditCard(box, d) {
  box.innerHTML = '<div class="row"><span class="spin"></span><span class="mute">各ノードに問い合わせ中</span></div>';
  try {
    const [a, cur] = await Promise.all([api(`/${d}/audit`), currentRev(d)]);
    const rows = Object.entries(a || {}).filter(([, v]) => v && typeof v === 'object' && 'rev' in v);
    const bad = rows.filter(([, v]) => String(v.rev) !== String(cur)).length;
    box.innerHTML = `<div style="margin:6px 0 10px">${bad ? `<span class="badge err">${bad} ノードが古いリビジョン</span>` : `<span class="badge ok">全 ${rows.length} ノードが最新</span>`}</div>
      <div class="card" style="overflow:hidden;box-shadow:none"><table><thead><tr><th>ノード</th><th>リビジョン</th><th class="hide-s">ファイル</th><th class="hide-s">証明書</th></tr></thead><tbody>
      ${rows.map(([n, v]) => `<tr><td class="mono">${esc(n.replace(/\.surge\.sh$/, ''))}</td><td class="mono">${String(v.rev) === String(cur) ? '<span class="badge ok">最新</span>' : esc(v.rev)}</td>
        <td class="hide-s">${fmtNum(v.publicFileCount)} · ${fmtSize(v.publicTotalSize)}</td><td class="mono hide-s">${esc(v.cert?.subject?.CN || '—')}</td></tr>`).join('')}</tbody></table></div>`;
  } catch (e) { box.innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}

// ----- claim / scrap codes -----
function claimForm(f) {
  f.onsubmit = async e => {
    e.preventDefault(); const code = f.c.value.trim(), act = e.submitter?.value || 'claim';
    try {
      if (act === 'scrap') { if (!confirm('このコードを取り消しますか？')) return; await api('/scrap', { method: 'POST', body: { code } }); toast('コードを取り消しました'); f.reset(); return; }
      const c = await api('/claim', { method: 'POST', body: { code, check: true } });
      const what = c?.domain ? `ドメイン ${c.domain}` : c?.org ? `Org ${c.org.slug || c.org.name}` : 'このコード';
      if (!confirm(`${what} を受け取りますか？`)) return;
      await api('/claim', { method: 'POST', body: { code } }); toast('受け取りました'); f.reset();
    } catch (er) { toast(er.message); }
  };
}

// ----- orgs -----
async function pickOrg() {
  const orgs = await api('/orgs').catch(() => []);
  if (!orgs.length) { toast('先に Org を作成してください'); return null; }
  const s = prompt(`移す先の Org（${orgs.map(o => o.slug).join(', ')}）`, orgs[0].slug);
  return s && s.trim();
}
async function viewOrgs(slug) {
  shell('<div class="skel" style="width:30%"></div>', slug ? `<a href="#/orgs">チーム（Org）</a><span class="sl">/</span><b>${esc(slug)}</b>` : '<b>チーム（Org）</b>');
  const main = document.getElementById('main');
  if (!slug) {
    const orgs = await api('/orgs');
    main.innerHTML = `<div class="head"><h1>チーム（Org）</h1><span class="sp"></span><button class="btn pri" id="no">Org を作成</button></div>
      <p class="mute" style="margin:-6px 0 16px">Org に入れたドメインは、メンバー全員が公開・管理できます。</p>
      <div class="grid">${orgs.map(o => `<a class="card pad" href="#/orgs/${encodeURIComponent(o.slug)}" style="display:block"><b>${esc(o.name || o.slug)}</b><div class="mono mute" style="font-size:12px">${esc(o.slug)}</div><div style="margin-top:8px"><span class="badge">${esc(o.role === 'admin' ? '管理者' : 'メンバー')}</span></div></a>`).join('') || '<div class="card empty"><p>まだ Org がありません</p></div>'}</div>
      <div class="card sect" style="margin-top:20px"><div class="body"><h2>招待コードで参加</h2><form id="cf" class="row" style="flex-wrap:nowrap;margin-top:12px"><input class="input mono" name="c" placeholder="コード" autocomplete="off" autocapitalize="off" spellcheck="false" required><button class="btn pri" name="go" value="claim">参加</button></form></div></div>`;
    claimForm(main.querySelector('#cf'));
    main.querySelector('#no').onclick = async () => {
      const s = prompt('Org の ID（英小文字・数字・ハイフン）'); if (!s) return;
      const name = prompt('表示名（省略可）', s) || undefined;
      try { const o = await api('/orgs', { method: 'POST', body: { slug: s.trim().toLowerCase(), name } }); toast('Org を作成しました'); go('/orgs/' + encodeURIComponent(o?.slug || s.trim().toLowerCase())); } catch (e) { toast(e.message); }
    };
    return;
  }
  const S = encodeURIComponent(slug);
  const [o, mem, toks] = await Promise.all([api(`/orgs/${S}`), api(`/orgs/${S}/members`).catch(() => []), api(`/orgs/${S}/tokens`).catch(() => null)]);
  const admin = o?.role === 'admin';
  const members = Array.isArray(mem) ? mem : (mem?.members || o?.members || []);
  main.innerHTML = `<div class="head"><h1>${esc(o?.name || slug)}</h1><span class="mono mute">${esc(slug)}</span><span class="sp"></span>
      ${admin ? '<button class="btn" id="rn">名前を変更</button><button class="btn pri" id="inv">招待コードを発行</button>' : ''}</div>
    <div id="iv"></div>
    <h2 style="margin:20px 0 10px">メンバー</h2>
    <div class="card" style="overflow:hidden"><table><thead><tr><th>メール</th><th>役割</th><th></th></tr></thead><tbody>
    ${members.map(m => `<tr><td class="trunc">${esc(m.email || m.hint || '—')}${m.pending ? ' <span class="badge">招待中</span>' : ''}${m.bot ? ' <span class="badge">bot</span>' : ''}</td><td>${esc(m.role === 'admin' ? '管理者' : 'メンバー')}</td>
      <td style="text-align:right;white-space:nowrap">${admin && m.email && m.email !== store.auth.email ? `<button class="btn sm" data-role="${esc(m.email)}" data-to="${m.role === 'admin' ? 'member' : 'admin'}">${m.role === 'admin' ? '管理者を外す' : '管理者にする'}</button> <button class="btn sm dng" data-kick="${esc(m.email)}">外す</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="mute">メンバーはいません</td></tr>'}
    </tbody></table></div>
    ${toks ? `<div class="row" style="margin:24px 0 10px"><h2 style="margin:0">Org トークン</h2><span class="sp"></span>${admin ? '<button class="btn sm" id="nt">トークンを作成</button>' : ''}</div><div id="nv"></div>
    <div class="card" style="overflow:hidden"><table><thead><tr><th>名前</th><th class="hide-s">ID</th><th></th></tr></thead><tbody>
    ${(Array.isArray(toks) ? toks : toks.tokens || []).map(t => `<tr><td class="trunc">${esc(t.msg || '—')}</td><td class="mono hide-s">${esc(t.id)}</td><td style="text-align:right">${admin ? `<button class="btn sm dng" data-tk="${esc(t.id)}">失効</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="mute">トークンはありません</td></tr>'}
    </tbody></table></div>` : ''}
    <div class="card sect danger" style="margin-top:24px"><div class="body row"><div><h2 style="margin:0">${admin ? 'Org を削除' : 'Org から抜ける'}</h2><p style="margin:4px 0 0">${admin ? 'ドメインを持っている間は削除できません。' : ''}</p></div><span class="sp"></span>
      ${admin ? '<button class="btn sm dng fill" id="rm">削除</button>' : ''}<button class="btn sm dng" id="lv">抜ける</button></div></div>`;
  const re = () => viewOrgs(slug), $ = q => main.querySelector(q);
  $('#inv')?.addEventListener('click', async () => {
    const asAdmin = confirm('管理者として招待しますか？（キャンセルでメンバー）');
    try { const r = await api(`/orgs/${S}/invites`, { method: 'POST', body: asAdmin ? { role: 'admin' } : {} });
      $('#iv').innerHTML = `<div class="card pad sect"><div class="mute" style="font-size:12px;margin-bottom:6px">このコードを相手に渡してください${r.expires_at ? `（期限 ${esc(when(r.expires_at))}）` : ''}</div><div class="row"><code class="mono trunc" style="flex:1">${esc(r.code)}</code><button class="btn sm" id="cpi">コピー</button></div></div>`;
      $('#cpi').onclick = () => { navigator.clipboard.writeText(r.code); toast('コピーしました'); };
    } catch (e) { toast(e.message); }
  });
  $('#rn')?.addEventListener('click', async () => { const n = prompt('表示名', o?.name || slug); if (!n) return; try { await api(`/orgs/${S}`, { method: 'PUT', body: { name: n } }); re(); } catch (e) { toast(e.message); } });
  main.querySelectorAll('[data-role]').forEach(b => b.onclick = async () => { try { await api(`/orgs/${S}/members/${encodeURIComponent(b.dataset.role)}`, { method: 'PUT', body: { role: b.dataset.to } }); re(); } catch (e) { toast(e.message); } });
  main.querySelectorAll('[data-kick]').forEach(b => b.onclick = async () => { if (!confirm(`${b.dataset.kick} を外しますか？`)) return; try { await api(`/orgs/${S}/members/${encodeURIComponent(b.dataset.kick)}`, { method: 'DELETE' }); re(); } catch (e) { toast(e.message); } });
  main.querySelectorAll('[data-tk]').forEach(b => b.onclick = async () => { if (!confirm('このトークンを失効させますか？')) return; try { await api(`/orgs/${S}/tokens/${encodeURIComponent(b.dataset.tk)}`, { method: 'DELETE' }); re(); } catch (e) { toast(e.message); } });
  $('#nt')?.addEventListener('click', async () => {
    const msg = prompt('トークン名', 'CI'); if (msg == null) return;
    try { const t = await api(`/orgs/${S}/tokens`, { method: 'POST', body: { msg } }); await re();
      main.querySelector('#nv').innerHTML = `<div class="card pad sect"><div class="mute" style="font-size:12px;margin-bottom:6px">この値は一度しか表示されません</div><div class="row"><code class="mono trunc" style="flex:1">${esc(t.token)}</code><button class="btn sm" id="cpt">コピー</button></div></div>`;
      main.querySelector('#cpt').onclick = () => { navigator.clipboard.writeText(t.token); toast('コピーしました'); };
    } catch (e) { toast(e.message); }
  });
  $('#rm')?.addEventListener('click', async () => { if (!await confirmDlg('Org を削除', 'メンバーとトークンも消えます。', slug, '削除する')) return; try { await api(`/orgs/${S}`, { method: 'DELETE' }); toast('Org を削除しました'); go('/orgs'); } catch (e) { toast(e.message); } });
  $('#lv').onclick = async () => { if (!confirm(`${slug} から抜けますか？`)) return; try { await api(`/orgs/${S}/members/${encodeURIComponent(store.auth.email)}`, { method: 'DELETE' }); toast('抜けました'); go('/orgs'); } catch (e) { toast(e.message); } };
}

startI18n();
route();
