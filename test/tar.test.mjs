// node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { pack, untar, unzip, cleanPath, bytesToB64, b64ToBytes } from '../src/tar.js';

const enc = s => new TextEncoder().encode(s), dec = u => new TextDecoder().decode(u);

// Build a zip by hand; `lie` overrides the uncompressed size written in the headers.
function zip(entries) {
  const locals = [], central = []; let off = 0;
  for (const { name, data, store = false, lie } of entries) {
    const n = enc(name), body = store ? data : deflateRawSync(data), usize = lie ?? data.length;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(store ? 0 : 8, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(usize, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(store ? 0 : 8, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(usize, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); central.push(ch, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, e]));
}

test('pack → untar round trip, incl. long names and Blob/Uint8Array bodies', async () => {
  const long = 'a/'.repeat(60) + 'x.txt';
  const tar = new Uint8Array(await pack([{ path: 'index.html', data: enc('<h1>hi</h1>') }, { path: long, file: new Blob(['blob body']) }]).arrayBuffer());
  const out = untar(tar);
  assert.deepEqual(out.map(f => [f.path, dec(f.data)]), [['project/index.html', '<h1>hi</h1>'], ['project/' + long, 'blob body']]);
});

test('untar rejects a truncated archive instead of returning partial data', async () => {
  const tar = new Uint8Array(await pack([{ path: 'a.txt', data: new Uint8Array(2000) }]).arrayBuffer());
  assert.throws(() => untar(tar.subarray(0, 900)), /corrupt or truncated/);
});

test('untar reads PAX path headers', () => {
  const rec = '30 path=very/long/pax/name.txt\n';
  const hdr = (name, size, type) => { const h = new Uint8Array(512); h.set(enc(name)); h.set(enc(size.toString(8).padStart(11, '0')), 124); h[156] = type.charCodeAt(0); h.set(enc('ustar\0'), 257); return h; };
  const pad = n => new Uint8Array((512 - n % 512) % 512);
  const buf = new Uint8Array(Buffer.concat([hdr('PaxHeader', rec.length, 'x'), enc(rec), pad(rec.length), hdr('short', 2, '0'), enc('ok'), pad(2), new Uint8Array(1024)]));
  assert.deepEqual(untar(buf).map(f => [f.path, dec(f.data)]), [['very/long/pax/name.txt', 'ok']]);
});

test('base64 helpers round trip and accept data: URLs and whitespace', () => {
  const u = new Uint8Array([0, 1, 2, 250, 255]);
  assert.deepEqual(b64ToBytes(bytesToB64(u)), u);
  assert.deepEqual(b64ToBytes('data:application/zip;base64,AAEC\n+v8='), u);
});

test('cleanPath', () => {
  assert.equal(cleanPath('./index.html'), 'index.html');
  assert.equal(cleanPath('/css/a.css'), 'css/a.css');
  assert.equal(cleanPath('C:\\site\\a.html'), 'site/a.html');
  for (const bad of ['', '../x', 'a/../b', 'a//b', 'dir/', 'a/./b', 'a\0b']) assert.equal(cleanPath(bad), null, bad);
});

test('unzip: deflate + store, strips one shared top folder, skips __MACOSX', async () => {
  const z = zip([{ name: 'dist/index.html', data: enc('<h1>x</h1>') }, { name: 'dist/css/a.css', data: enc('a{}'), store: true }, { name: '__MACOSX/dist/._index.html', data: enc('junk') }]);
  assert.deepEqual((await unzip(z)).map(f => [f.path, dec(f.data)]), [['index.html', '<h1>x</h1>'], ['css/a.css', 'a{}']]);
});

test('unzip: a lying size header cannot get past the cap (zip bomb)', async () => {
  const z = zip([{ name: 'bomb.bin', data: new Uint8Array(3 * 1024 * 1024), lie: 10 }]);
  await assert.rejects(unzip(z, { maxBytes: 1024 * 1024, maxRatio: 0 }), /over 1 MB once unzipped/);
});

test('unzip: rejects suspicious compression ratio even under maxBytes', async () => {
  const z = zip([{ name: 'ratio.bin', data: new Uint8Array(3 * 1024 * 1024) }]);
  await assert.rejects(unzip(z, { maxBytes: 10 * 1024 * 1024, maxRatio: 200 }), /suspicious compression ratio/);
});

test('unzip: rejects overlapping or duplicate-offset entries', async () => {
  const z = zip([{ name: 'a.txt', data: enc('hello') }, { name: 'b.txt', data: enc('world') }]);
  const dup = z.slice(); const dv = new DataView(dup.buffer);
  const cdOff = dv.getUint32(dup.length - 6, true);
  const nl1 = dv.getUint16(cdOff + 28, true), xl1 = dv.getUint16(cdOff + 30, true), cl1 = dv.getUint16(cdOff + 32, true);
  const cd2 = cdOff + 46 + nl1 + xl1 + cl1;
  dv.setUint32(cd2 + 42, dv.getUint32(cdOff + 42, true), true);
  await assert.rejects(unzip(dup), /overlapping zip entries/);
});

test('unzip: bad offsets and unsafe paths fail cleanly', async () => {
  const z = zip([{ name: 'a.txt', data: enc('a') }]);
  const bad = z.slice(); new DataView(bad.buffer).setUint32(bad.length - 22 - 46 - 5 + 42, 0x7fffffff, true);
  await assert.rejects(unzip(bad), /truncated or corrupt/);
  await assert.rejects(unzip(zip([{ name: '../evil.html', data: enc('x') }])), /unsafe path/);
  await assert.rejects(unzip(new Uint8Array(10)), /not a valid zip/);
});
