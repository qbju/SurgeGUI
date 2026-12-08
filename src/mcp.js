// MCP endpoint (Streamable HTTP, stateless, JSON responses) so AI clients can drive Surge through this deployment.
// Auth: "Authorization: Bearer <surge token>" (or Basic token:<surge token>). The token only passes through, as with /api/s.
const UPSTREAM = 'https://surge.surge.sh';
const CLI = '0.58.1';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DOMAIN = { type: 'string', description: 'Site domain, e.g. example.surge.sh or your custom domain' };
const REV = { type: 'string', description: 'Revision id (from list_revisions)' };
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const RO = { readOnlyHint: true, openWorldHint: true };
const WR = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const DEL = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

const TOOLS = [
  ['whoami', 'Show the Surge account (email, plan) this token belongs to.', obj(), RO],
  ['list_sites', 'List the sites (domains) on the account with file count, size and last deploy.', obj({ query: { type: 'string', description: 'Optional substring filter' } }), RO],
  ['list_revisions', 'List the deploy history of a site. The live one has current: true.', obj({ domain: DOMAIN }, ['domain']), RO],
  ['list_files', 'List the files of a revision (default: the live one).', obj({ domain: DOMAIN, rev: REV }, ['domain']), RO],
  ['read_file', 'Read one file from a revision (default: the live one). Text is returned as-is, binary as base64.', obj({ domain: DOMAIN, path: { type: 'string' }, rev: REV }, ['domain', 'path']), RO],
  ['deploy', 'Publish files to a domain (creates the site if the name is free). Send either files (each {path, content}) or zip_base64 (a whole .zip, base64), or both (files override zip entries). Replaces the whole site unless keep_existing is true, which overlays these files on the live revision.', obj({
    domain: DOMAIN,
    files: { type: 'array', items: obj({ path: { type: 'string', description: 'Relative path, e.g. index.html or css/app.css' }, content: { type: 'string' }, encoding: { type: 'string', enum: ['utf8', 'base64'], default: 'utf8' } }, ['path', 'content']) },
    zip_base64: { type: 'string', description: 'A .zip of the whole site, base64-encoded. If every entry sits in one top folder (e.g. dist/), that folder becomes the site root.' },
    keep_existing: { type: 'boolean', default: false },
  }, ['domain']), WR],
  ['rollback', 'Make the previous revision live.', obj({ domain: DOMAIN }, ['domain']), WR],
  ['set_live_revision', 'Make a specific revision live.', obj({ domain: DOMAIN, rev: REV }, ['domain', 'rev']), WR],
  ['delete_revision', 'Delete a revision that is not live.', obj({ domain: DOMAIN, rev: REV }, ['domain', 'rev']), DEL],
  ['teardown', 'Delete a whole site. Cannot be undone.', obj({ domain: DOMAIN, confirm: { type: 'string', description: 'Must repeat the domain exactly' } }, ['domain', 'confirm']), DEL],
  ['purge_cache', 'Clear the edge cache of a site.', obj({ domain: DOMAIN }, ['domain']), WR],
  ['analytics', 'Traffic numbers for a site.', obj({ domain: DOMAIN }, ['domain']), RO],
  ['get_settings', 'Read delivery settings (force HTTPS, redirects, CORS, HSTS, private).', obj({ domain: DOMAIN }, ['domain']), RO],
  ['update_settings', 'Change delivery settings. Pass only the keys to change, as returned by get_settings.', obj({ domain: DOMAIN, settings: { type: 'object' } }, ['domain', 'settings']), WR],
  ['domain_status', 'DNS / certificate status of a domain.', obj({ domain: DOMAIN }, ['domain']), RO],
  ['issue_certificate', 'Request a Let\u2019s Encrypt certificate for a custom domain.', obj({ domain: DOMAIN }, ['domain']), WR],
  ['dns_list', 'List DNS records (apex custom domains only).', obj({ domain: DOMAIN }, ['domain']), RO],
  ['dns_add', 'Add a DNS record (apex custom domains only).', obj({ domain: DOMAIN, type: { type: 'string', description: 'A, AAAA, CNAME, MX, TXT, ...' }, name: { type: 'string', description: '@ for the apex' }, value: { type: 'string' }, priority: { type: 'number' } }, ['domain', 'type', 'name', 'value']), WR],
  ['dns_remove', 'Remove a DNS record by id (from dns_list).', obj({ domain: DOMAIN, id: { type: 'string' } }, ['domain', 'id']), DEL],
  ['audit', 'Check which revision every edge node serves.', obj({ domain: DOMAIN }, ['domain']), RO],
].map(([name, description, inputSchema, annotations]) => ({ name, description, inputSchema, annotations }));

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', 'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id', 'access-control-expose-headers': 'mcp-session-id, www-authenticate' };

// Abuse guard: destructive tools are off unless the deployment sets MCP_DESTRUCTIVE=1; /mcp/ro/... is read-only;
// writes and new sites are rate-limited per token (best effort, per isolate). Revisions stay, so rollback undoes a bad deploy.
const DESTRUCTIVE = new Set(['teardown', 'delete_revision', 'dns_remove']);
const READONLY = new Set(TOOLS.filter(t => t.annotations.readOnlyHint).map(t => t.name));
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now(), l = (hits.get(key) || []).filter(t => now - t < ms);
  if (l.length >= max) return true;
  l.push(now); hits.set(key, l); if (hits.size > 5000) hits.clear(); return false;
}
async function tid(t) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(''); }

export async function mcp(req, url = new URL(req.url), env = {}) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return new Response('Use POST (stateless MCP, JSON responses)', { status: 405, headers: { ...CORS, allow: 'POST, OPTIONS' } });
  let msg; try { msg = await req.json(); } catch { return rpcOut({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  // ChatGPT's web connector can't send headers, so /mcp/<token> is accepted too (use a dedicated, revocable token).
  const pm = /^\/mcp(\/ro)?(?:\/([A-Za-z0-9._-]{8,}))?\/?$/.exec(url.pathname);
  if (!pm) return new Response('Not found', { status: 404, headers: CORS });
  const token = tokenOf(req) || pm[2] || null;
  const mode = { readOnly: !!pm[1] || /^(1|true|read-?only)$/i.test(req.headers.get('x-mcp-read-only') || ''), destructive: env.MCP_DESTRUCTIVE === '1' };
  const allowed = TOOLS.filter(t => mode.readOnly ? READONLY.has(t.name) : (mode.destructive || !DESTRUCTIVE.has(t.name)));
  const batch = Array.isArray(msg), list = batch ? msg : [msg];
  if (list.some(m => m?.method === 'tools/call') && !token) {
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: list[0]?.id ?? null, error: { code: -32001, message: 'Send your Surge token as "Authorization: Bearer <token>" (get one with `surge token`).' } }), { status: 401, headers: { ...CORS, 'content-type': 'application/json', 'www-authenticate': 'Bearer realm="surge"' } });
  }
  const out = (await Promise.all(list.map(m => handle(m, token, allowed, mode)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202, headers: CORS });
  return rpcOut(batch ? out : out[0]);
}
const rpcOut = o => new Response(JSON.stringify(o), { headers: { ...CORS, 'content-type': 'application/json' } });
function tokenOf(req) {
  const a = req.headers.get('authorization') || '';
  let m = /^Bearer\s+(\S+)/i.exec(a); if (m) return m[1];
  m = /^Basic\s+(\S+)/i.exec(a); if (m) { try { const [u, p] = atob(m[1]).split(':'); return u === 'token' ? p : null; } catch {} }
  return null;
}

async function handle(m, token, allowed, mode) {
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
  if (m.id === undefined) return null; // notification
  const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
  switch (m.method) {
    case 'initialize': {
      const want = m.params?.protocolVersion;
      return ok({ protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'surgegui', title: 'Surge (via SurgeGUI)', version: '0.1.0' }, instructions: 'Manage surge.sh sites: list, deploy files (or a whole zip via zip_base64), roll back, settings, domains, DNS. deploy replaces the whole site unless keep_existing is true; prefer keep_existing for edits and always tell the user the domain before deploying. A bad deploy can be undone with rollback. Never deploy to many new domains.' });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: allowed });
    case 'tools/call': {
      const { name, arguments: args = {} } = m.params || {};
      if (!TOOLS.some(t => t.name === name)) return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: `Unknown tool: ${name}` } };
      if (!allowed.some(t => t.name === name)) return ok({ content: [{ type: 'text', text: `Error: ${name} is disabled on this endpoint (${DESTRUCTIVE.has(name) && !mode.destructive ? 'destructive tools need MCP_DESTRUCTIVE=1 on the deployment' : 'read-only endpoint'}).` }], isError: true });
      try {
        if (!READONLY.has(name)) {
          const k = await tid(token);
          if (limited('w:' + k, 30, 3600e3) || limited('m:' + k, 5, 60e3)) throw new Error('Rate limit: too many write calls (5/min, 30/hour). Wait and try again.');
        }
        const r = await call(name, args, token);
        return ok({ content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }], ...(r && typeof r === 'object' && !Array.isArray(r) ? { structuredContent: r } : {}) });
      } catch (e) { return ok({ content: [{ type: 'text', text: 'Error: ' + (e.message || String(e)) }], isError: true }); }
    }
    default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
  }
}

// ----- Surge calls -----
function S(token) {
  const auth = 'Basic ' + btoa('token:' + token);
  const base = { authorization: auth, version: CLI, 'user-agent': 'surgegui-mcp/0.1' };
  const api = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const init = { method, headers: { ...base, accept: 'application/json', ...headers } };
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
    const r = await fetch(UPSTREAM + path, init);
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw new Error(r.headers.get('reason') || j?.messages?.[0] || j?.message || `${method} ${path} failed (${r.status})`);
    return j ?? (t || { ok: true });
  };
  return { api, base };
}
const dom = d => { d = String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!d.includes('.')) d += '.surge.sh'; if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) throw new Error('Invalid domain'); return d; };
const revId = r => { if (!/^\d+$/.test(String(r))) throw new Error('Invalid revision id'); return String(r); };

async function call(name, a, token) {
  const { api, base } = S(token);
  const d = a.domain !== undefined ? dom(a.domain) : null;
  const liveRev = async () => { const l = await api(`/${d}/list`); const r = (l.find(x => x.current) || l[0])?.rev; if (!r) throw new Error('No deploys on this site'); return String(r); };
  const pull = async rev => {
    const r = await fetch(`${UPSTREAM}/${d}/rev/${rev}/pull`, { method: 'POST', body: '{}', headers: { ...base, 'content-type': 'application/json', accept: 'application/gzip' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'That revision can no longer be pulled' : `pull failed (${r.status})`);
    return untar(new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())).filter(f => f.path);
  };
  switch (name) {
    case 'whoami': { const x = await api('/account'); return { email: x.email, plan: x.plan?.name || x.plan?.id || x.plan || null, verified: x.verified ?? x.email_verified ?? null }; }
    case 'list_sites': {
      const q = (a.query || '').toLowerCase(); const l = await api('/list?limit=200');
      const sites = l.filter(p => !q || p.domain.includes(q)).map(p => ({ domain: p.domain, files: p.publicFileCount, bytes: p.publicTotalSize, lastDeploy: p.rev ? new Date(+p.rev).toISOString() : null }));
      return { count: sites.length, sites };
    }
    case 'list_revisions': { const l = await api(`/${d}/list`); return { domain: d, revisions: l.map(r => ({ rev: String(r.rev), current: !!r.current, at: r.rev ? new Date(+r.rev).toISOString() : null, files: r.publicFileCount, bytes: r.publicTotalSize, message: r.message || undefined })) }; }
    case 'list_files': { const rev = a.rev ? revId(a.rev) : await liveRev(); const f = await pull(rev); return { domain: d, rev, files: f.map(x => ({ path: x.path, bytes: x.data.length })) }; }
    case 'read_file': {
      const rev = a.rev ? revId(a.rev) : await liveRev(); const p = String(a.path).replace(/^\.?\/+/, '');
      const f = (await pull(rev)).find(x => x.path === p); if (!f) throw new Error(`${p} not found in rev ${rev}`);
      if (f.data.length > 512 * 1024) throw new Error(`File is ${f.data.length} bytes; limit is 512 KB`);
      let text = null; try { text = new TextDecoder('utf-8', { fatal: true }).decode(f.data); } catch {}
      return text !== null && !/\0/.test(text) ? text : { path: p, encoding: 'base64', content: b64(f.data) };
    }
    case 'deploy': {
      let files = [...(a.zip_base64 ? await unzip(unb64(String(a.zip_base64).replace(/^data:[^,]*,/, '').replace(/\s+/g, ''))) : []), ...normFiles(a.files)];
      const seen = new Map(); for (const f of files) seen.set(f.path, f); files = [...seen.values()];
      if (!files.length) throw new Error('Nothing to deploy: send files [{path, content}] or zip_base64');
      if (a.keep_existing) {
        let old = []; try { old = await pull(await liveRev()); } catch {}
        const set = new Set(files.map(f => f.path)); files = [...old.filter(f => !set.has(f.path) && f.path !== 'CNAME'), ...files];
      }
      if (files.length > 1000) throw new Error('Too many files for one MCP deploy (max 1000)');
      const mine = (await api('/list?limit=200')).some(p => p.domain === d);
      if (!mine && limited('n:' + await tid(token), 3, 3600e3)) throw new Error('Rate limit: at most 3 new sites per hour via MCP');
      const total = files.reduce((n, f) => n + f.data.length, 0);
      if (total > 20 * 1024 * 1024) throw new Error('Deploy is over 20 MB; use the CLI or the GUI');
      const body = await new Response(new Blob([pack(files)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      const r = await fetch(`${UPSTREAM}/${d}`, { method: 'PUT', body, headers: { ...base, 'content-type': 'application/gzip', accept: 'application/x-ndjson', 'file-count': String(files.length), 'project-size': String(total) } });
      const t = await r.text(); let info = null, err = null;
      for (const line of t.split('\n')) { let o; try { o = JSON.parse(line); } catch { continue; } if (o.type === 'info') info = o; if (o.type === 'error') err = o.error?.message || o.message || JSON.stringify(o); }
      if (!r.ok && !err) err = r.headers.get('reason') || `publish failed (${r.status})`;
      if (err) throw new Error(err);
      if (!info) throw new Error('Surge did not confirm the publish');
      await api(`/${d}/cache`, { method: 'DELETE' }).catch(() => {});
      return { ok: true, url: `https://${d}`, files: files.length, bytes: total, rev: info.revision?.rev ? String(info.revision.rev) : undefined };
    }
    case 'rollback': await api(`/${d}/rollback`, { method: 'POST', body: {} }); return { ok: true, domain: d };
    case 'set_live_revision': await api(`/${d}/rev/${revId(a.rev)}`, { method: 'PUT', body: {} }); return { ok: true, domain: d, rev: String(a.rev) };
    case 'delete_revision': await api(`/${d}/rev/${revId(a.rev)}`, { method: 'DELETE' }); return { ok: true, domain: d, deleted: String(a.rev) };
    case 'teardown': if (dom(a.confirm) !== d) throw new Error('confirm must repeat the domain'); await api(`/${d}`, { method: 'DELETE' }); return { ok: true, removed: d };
    case 'purge_cache': await api(`/${d}/cache`, { method: 'DELETE' }); return { ok: true, domain: d };
    case 'analytics': return api(`/${d}/analytics`);
    case 'get_settings': return api(`/${d}/settings`, { method: 'PUT', body: {} });
    case 'update_settings': return api(`/${d}/settings`, { method: 'PUT', body: a.settings || {} });
    case 'domain_status': return api(`/${d}/status`);
    case 'issue_certificate': await api(`/${d}/encrypt`, { method: 'PUT', headers: { accept: 'application/x-ndjson' } }); return { ok: true, domain: d, note: 'Issuing started; check domain_status in a minute.' };
    case 'dns_list': return api(`/${d}/dns`);
    case 'dns_add': { const body = { type: String(a.type).toUpperCase(), name: a.name, value: a.value }; if (a.priority != null) body.priority = a.priority; return api(`/${d}/dns`, { method: 'POST', body }); }
    case 'dns_remove': await api(`/${d}/dns/${encodeURIComponent(a.id)}`, { method: 'DELETE' }); return { ok: true, domain: d, removed: a.id };
    case 'audit': {
      const [x, live] = await Promise.all([api(`/${d}/audit`), liveRev().catch(() => null)]);
      const nodes = Object.entries(x || {}).map(([node, v]) => ({ node, rev: v?.rev != null ? String(v.rev) : null, files: v?.publicFileCount, cert: v?.cert?.subject?.CN }));
      return { domain: d, liveRev: live, inSync: nodes.every(n => n.rev === live), nodes };
    }
  }
  throw new Error('unknown tool');
}

// ----- deploy input helpers -----
// Accepts what clients actually send: [{path|name|filename|file, content|data|text, encoding}], an object map {"index.html": "..."}, or a JSON string of either.
function cleanPath(p) {
  p = String(p ?? '').replace(/\\/g, '/').replace(/^[a-zA-Z]:\//, '').replace(/^(\.?\/)+/, '');
  if (!p || p.endsWith('/') || p.split('/').some(seg => seg === '..' || seg === '')) return null;
  return p;
}
function normFiles(input) {
  if (input == null) return [];
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch { throw new Error('files must be an array of {path, content}'); } }
  const list = Array.isArray(input) ? input : Object.entries(input).map(([path, v]) => (v && typeof v === 'object' ? { path, ...v } : { path, content: v }));
  return list.map((f, i) => {
    const raw = f?.path ?? f?.name ?? f?.filename ?? f?.file ?? f?.filePath;
    const path = cleanPath(raw);
    if (!path) throw new Error(`files[${i}]: needs a relative path like "index.html" (got ${raw === undefined ? 'no path; keys were ' + JSON.stringify(Object.keys(f || {})) : JSON.stringify(raw)})`);
    const content = f.content ?? f.data ?? f.text ?? f.body ?? '';
    const enc = String(f.encoding || '').toLowerCase();
    const data = enc === 'base64' || enc === 'b64' ? unb64(String(content).replace(/^data:[^,]*,/, '').replace(/\s+/g, '')) : new TextEncoder().encode(String(content));
    return { path, data };
  });
}
// Minimal zip reader (stored + deflate) using the central directory; strips a single shared top folder.
async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); const dec = new TextDecoder();
  let eocd = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip_base64 is not a valid zip (no end-of-directory record)');
  const n = dv.getUint16(eocd + 10, true); let off = dv.getUint32(eocd + 16, true); const out = [];
  if (n > 1000) throw new Error('Too many files for one MCP deploy (max 1000)');
  let total = 0;
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('zip central directory is corrupt');
    const flags = dv.getUint16(off + 8, true), method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), usize = dv.getUint32(off + 24, true);
    const nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lho = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nl)); off += 46 + nl + xl + cl;
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) continue;
    if (flags & 1) throw new Error(`${name}: encrypted zips are not supported`);
    if (csize === 0xffffffff || usize === 0xffffffff) throw new Error('zip64 archives are not supported');
    total += usize; if (total > 20 * 1024 * 1024) throw new Error('Deploy is over 20 MB; use the CLI or the GUI');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const comp = u8.subarray(start, start + csize);
    let data;
    if (method === 0) data = comp.slice();
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new Error(`${name}: zip compression method ${method} is not supported (use deflate or store)`);
    const path = cleanPath(name); if (!path) throw new Error(`zip entry has an unsafe path: ${JSON.stringify(name)}`);
    out.push({ path, data });
  }
  const tops = new Set(out.map(f => f.path.includes('/') ? f.path.split('/')[0] : ''));
  if (out.length && tops.size === 1 && !tops.has('')) { const pre = [...tops][0].length + 1; out.forEach(f => { f.path = f.path.slice(pre); }); }
  return out;
}

// ----- tar helpers (USTAR + GNU LongLink, "project/" prefix as the CLI sends) -----
function pack(files) {
  const enc = new TextEncoder(); const parts = [];
  const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
  const header = (name, size, type) => {
    const hd = new Uint8Array(512);
    const put = (v, off, len) => hd.set((typeof v === 'string' ? enc.encode(v) : v).slice(0, len), off);
    put(name, 0, 100); put('0000644\0', 100, 8); put(oct(0, 8), 108, 8); put(oct(0, 8), 116, 8);
    put(oct(size, 12), 124, 12); put(oct(Math.floor(Date.now() / 1000), 12), 136, 12); put('        ', 148, 8); put(type, 156, 1); put('ustar  \0', 257, 8);
    let sum = 0; for (const b of hd) sum += b; put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    return hd;
  };
  const pad = n => { const p = (512 - n % 512) % 512; if (p) parts.push(new Uint8Array(p)); };
  for (const f of files) {
    const full = enc.encode('project/' + f.path);
    if (full.length > 100) { const ln = new Uint8Array(full.length + 1); ln.set(full); parts.push(header('././@LongLink', ln.length, 'L'), ln); pad(ln.length); }
    parts.push(header(full.subarray(0, 100), f.data.length, '0'), f.data); pad(f.data.length);
  }
  parts.push(new Uint8Array(1024));
  return new Blob(parts);
}
function untar(buf) {
  const dec = new TextDecoder(); const out = [];
  const str = (o, l) => { const b = buf.subarray(o, o + l); const z = b.indexOf(0); return dec.decode(z < 0 ? b : b.subarray(0, z)); };
  let off = 0, longName = null;
  while (off + 512 <= buf.length) {
    if (buf.subarray(off, off + 512).every(b => b === 0)) break;
    const size = parseInt(str(off + 124, 12).trim() || '0', 8); const type = String.fromCharCode(buf[off + 156] || 48);
    let name = str(off, 100); const pre = str(off + 345, 155); if (pre) name = pre + '/' + name;
    const data = buf.subarray(off + 512, off + 512 + size);
    if (type === 'L') longName = dec.decode(data).replace(/\0+$/, '');
    else if (type === '0' || type === '\0') { out.push({ path: (longName || name).replace(/^\.?\//, ''), data }); longName = null; }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const b = atob(String(s || '')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
