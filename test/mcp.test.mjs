import test from 'node:test';
import assert from 'node:assert/strict';
import { normFiles, dom, handle } from '../src/mcp.js';

const dec = u => new TextDecoder().decode(u);

test('normFiles accepts the shapes clients send', () => {
  assert.deepEqual(normFiles([{ name: '/index.html', content: 'x' }]).map(f => [f.path, dec(f.data)]), [['index.html', 'x']]);
  assert.deepEqual(normFiles({ 'a/b.html': 'y' }).map(f => f.path), ['a/b.html']);
  assert.deepEqual(normFiles(JSON.stringify([{ path: 'c.txt', content: 'aGk=', encoding: 'base64' }])).map(f => dec(f.data)), ['hi']);
  assert.throws(() => normFiles([{ content: 'x' }]), /keys were \["content"\]/);
  assert.throws(() => normFiles([{ path: '../x', content: 'x' }]), /relative path/);
});

test('dom', () => {
  assert.equal(dom('https://Foo.surge.sh/path'), 'foo.surge.sh');
  assert.equal(dom('bar'), 'bar.surge.sh');
  assert.throws(() => dom('bad domain!'), /Invalid domain/);
});

test('JSON-RPC dispatch', async () => {
  const tools = [{ name: 'whoami' }];
  assert.equal((await handle({ jsonrpc: '2.0', id: 1, method: 'ping' }, null, tools, {})).result && true, true);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, null, tools, {}), null);
  assert.equal((await handle({ jsonrpc: '2.0', id: 2, method: 'nope' }, null, tools, {})).error.code, -32601);
  assert.equal((await handle({ id: 3 }, null, tools, {})).error.code, -32600);
  const init = await handle({ jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, null, tools, {});
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await handle({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, null, tools, {})).result.tools, tools);
});
