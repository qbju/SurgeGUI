import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/mcp.js';
import { unzip } from '../src/tar.js';

const res = (body, status = 200) => new Response(body, { status });
const allowed = ['deploy', 'dns_remove'].map(name => ({ name }));
const call = (name, args, token) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, token, allowed, { destructive: true });

function stub(t, fn) {
  const seen = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { seen.push([init.method || 'GET', String(url)]); return fn(String(url), init); };
  t.after(() => { globalThis.fetch = real; });
  return seen;
}

test('keep_existing does not publish when the live revision cannot be pulled', async t => {
  const seen = stub(t, url => url.endsWith('.surge.sh/list') ? res('[{"rev":1,"current":true}]') : url.includes('/pull') ? res('', 500) : res('[]'));
  const r = await call('deploy', { domain: 'x.surge.sh', keep_existing: true, files: [{ path: 'a.css', content: 'x' }] }, 'keep-token');
  assert.equal(r.result.isError, true);
  assert.ok(!seen.some(([m]) => m === 'PUT'));
});

test('dns_remove rejects dot segments', async t => {
  const seen = stub(t, () => res('{}'));
  for (const id of ['.', '..', '']) {
    const r = await call('dns_remove', { domain: 'example.com', id }, 'dns-token-' + id);
    assert.equal(r.result.isError, true);
  }
  assert.equal(seen.length, 0);
});

test('zip names without the UTF-8 flag are read as Shift_JIS', async () => {
  const name = [0x82, 0xa0, 0x2e, 0x74, 0x78, 0x74]; // "あ.txt"
  const le = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
  const local = [...le(0x04034b50, 4), ...Array(22).fill(0), ...le(name.length, 2), 0, 0, ...name];
  const central = [...le(0x02014b50, 4), ...Array(24).fill(0), ...le(name.length, 2), ...Array(16).fill(0), ...name];
  const end = [...le(0x06054b50, 4), 0, 0, 0, 0, 1, 0, 1, 0, ...le(central.length, 4), ...le(local.length, 4), 0, 0];
  const [file] = await unzip(new Uint8Array([...local, ...central, ...end]));
  assert.equal(file.path, 'あ.txt');
});
