// Demo mode: fake Surge API so the real UI runs with sample data (no network, no credentials).
(() => {
  const NOW = Date.now(), H = 3600e3, D = 24 * H;
  localStorage.setItem('sg.auth', JSON.stringify({ email: 'you@example.com', token: 'demo' }));
  const PROJ = [['nova-launch.surge.sh', 2 * 60e3, 128, 2.4e6], ['docs-example.surge.sh', H, 642, 18.2e6], ['my-portfolio.surge.sh', 5 * H, 37, 1.1e6],
    ['blog-2026.surge.sh', D, 412, 9.6e6], ['landing-v3.surge.sh', 3 * D, 24, 0.8e6], ['playground.surge.sh', 6 * D, 88, 3.2e6]];
  const projects = () => PROJ.map(([domain, a, n, s]) => ({ domain, rev: NOW - a, publicFileCount: n, publicTotalSize: s }));
  const revs = d => [0, 1, 2, 3, 4, 5].map(i => ({ rev: NOW - (i ? i * 7 * H + 3e5 : 90e3), current: i === 0, email: 'you@example.com', preview: `${i}-${d}`, publicFileCount: 128 - i * 3, publicTotalSize: 2.4e6 - i * 4e4 }));
  const days = 30, range = [...Array(days)].map((_, i) => new Date(NOW - (days - 1 - i) * D).toISOString().slice(0, 10));
  const visits = range.map((_, i) => Math.round(400 + 300 * Math.sin(i / 3) + i * 40 + (i % 7 === 5 ? 500 : 0)));
  const FILES = {
    'index.html': '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>Nova — Ship ideas at light speed</title>\n  <link rel="stylesheet" href="/style.css">\n</head>\n<body>\n  <main class="hero">\n    <h1>Ship ideas <span>at light speed.</span></h1>\n    <a class="btn" href="/signup">Get started</a>\n  </main>\n  <script src="/app.js"><\/script>\n</body>\n</html>\n',
    'style.css': ':root {\n  --bg: #05060a;\n  --fg: #ffffff;\n}\nbody {\n  margin: 0;\n  background: var(--bg);\n  color: var(--fg);\n}\n',
    'app.js': "document.querySelector('.btn').addEventListener('click', () => {\n  console.log('launch');\n});\n",
    'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l10 10-10 10L2 12z"/></svg>\n',
    'pricing/index.html': '<!doctype html>\n<title>Pricing</title>\n', 'robots.txt': 'User-agent: *\nAllow: /\n',
  };
  const enc = new TextEncoder();
  async function tgz() {
    const parts = [];
    for (const [n, c] of Object.entries(FILES)) {
      const data = enc.encode(c), h = new Uint8Array(512);
      const w = (s, o) => h.set(enc.encode(s), o);
      w('./' + n, 0); w('0000644\0', 100); w('0000000\0', 108); w('0000000\0', 116);
      w(data.length.toString(8).padStart(11, '0') + '\0', 124); w(Math.floor(NOW / 1000).toString(8).padStart(11, '0') + '\0', 136);
      w('        ', 148); w('0', 156); w('ustar\0' + '00', 257);
      let s = 0; for (const b of h) s += b; w(s.toString(8).padStart(6, '0') + '\0 ', 148);
      parts.push(h, data, new Uint8Array((512 - data.length % 512) % 512));
    }
    parts.push(new Uint8Array(1024));
    return new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  }
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  const real = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (u.origin !== location.origin || !u.pathname.startsWith('/api/s/')) return real(input, init);
    const p = u.pathname.replace(/^\/api\/s/, ''), m = (init.method || 'GET').toUpperCase(); let x;
    await new Promise(r => setTimeout(r, 120));
    if (p === '/account') return J({ email: 'you@example.com', plan: sessionStorage.demoPro ? { name: 'Pro', amount: 3000 } : { name: 'Free', amount: 0 } });
    if (p.startsWith('/list')) return J(projects());
    if ((x = p.match(/^\/([^/]+)\/list$/))) return J(revs(x[1]));
    if ((x = p.match(/^\/([^/]+)\/analytics$/))) return J({ range, traffic: { visits: { t: visits.reduce((a, b) => a + b), s: visits }, uniques: { t: 18240 }, connections: { t: 96112 } } });
    if ((x = p.match(/^\/([^/]+)\/status$/))) return J({ status: 'live' });
    if (/\/rev\/[^/]+\/pull$/.test(p)) { const b = await tgz(); return new Response(b, { headers: { 'content-type': 'application/gzip', 'content-length': String(b.byteLength) } }); }
    if ((x = p.match(/^\/([^/]+)\/settings$/)) && (!init.body || init.body === '{}')) return J({ force: 'https', redirect: null, cors: null, hsts: null, ttl: null, private: null });
    if ((x = p.match(/^\/([^/]+)\/owner$/)) && m === 'GET') return J({ domain: x[1], owner: { account: 'you@example.com' } });
    if (p === '/orgs' && m === 'GET') return J([]);
    if ((x = p.match(/^\/([^/]+)\/audit$/))) { const r = revs(x[1])[0]?.rev; return J(Object.fromEntries(['sfo-12', 'jfk-02', 'ams-06', 'nrt-01', 'syd-01'].map(n => [n + '.surge.sh', { rev: r, publicFileCount: 3, publicTotalSize: 2048, cert: { subject: { CN: '*.surge.sh' } } }]))); }
    if (m !== 'GET') return J({ messages: ['デモでは操作できません'] }, 400);
    return J({});
  };
  // keep the demo light like the page around it
  document.write('<style>@media (prefers-color-scheme:dark){:root{--bg:#fff;--bg2:#fafafa;--fg:#0a0a0a;--mute:#6b6b6b;--line:#eaeaea;--line2:#d4d4d4;--acc:#0a0a0a;--accfg:#fff;--ok:#0c8a4a;--okbg:#e8f6ee;--err:#d0302f;--errbg:#fdeeee;--sh:0 1px 2px rgba(0,0,0,.04),0 4px 16px rgba(0,0,0,.04)}}</style>');
})();
if (location.hash.endsWith('/files')) {
  const t = setInterval(() => { const el = [...document.querySelectorAll('#main *')].find(e => e.children.length === 0 && e.textContent === 'index.html' && !e.closest('.mute')); if (el) { clearInterval(t); (el.closest('[data-p],button,a,li,div') || el).click(); } }, 200);
  setTimeout(() => clearInterval(t), 8000);
}
