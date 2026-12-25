// Shared binary helpers for the browser app and the MCP worker: tar (USTAR + GNU LongLink + PAX path), base64, zip, path checks.
// Pure functions, no DOM: tested with `node --test test/`.

// tar entries go under "project/" (the Surge API strips the first segment). files: [{ path, file: Blob } | { path, data: Uint8Array }]
export function pack(files) {
  const enc = new TextEncoder(); const parts = [];
  const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
  const header = (name, size, type) => {
    const hd = new Uint8Array(512);
    const put = (v, off, len) => hd.set((typeof v === 'string' ? enc.encode(v) : v).slice(0, len), off);
    put(name, 0, 100); put('0000644\0', 100, 8); put(oct(0, 8), 108, 8); put(oct(0, 8), 116, 8);
    put(oct(size, 12), 124, 12); put(oct(0, 12), 136, 12); put('        ', 148, 8); put(type, 156, 1); put('ustar  \0', 257, 8);
    let sum = 0; for (const b of hd) sum += b; put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    return hd;
  };
  const pad = n => { const p = (512 - n % 512) % 512; if (p) parts.push(new Uint8Array(p)); };
  for (const f of files) {
    const body = f.file ?? f.data, size = f.file ? f.file.size : f.data.length;
    const full = enc.encode('project/' + f.path);
    if (full.length > 100) { const ln = new Uint8Array(full.length + 1); ln.set(full); parts.push(header('././@LongLink', ln.length, 'L'), ln); pad(ln.length); }
    parts.push(header(full.subarray(0, 100), size, '0'), body); pad(size);
  }
  parts.push(new Uint8Array(1024));
  return new Blob(parts);
}

export function untar(buf) {
  const dec = new TextDecoder(); const out = [];
  const str = (o, l) => { const b = buf.subarray(o, o + l); const z = b.indexOf(0); return dec.decode(z < 0 ? b : b.subarray(0, z)); };
  let off = 0, longName = null, paxPath = null;
  while (off + 512 <= buf.length) {
    if (buf.subarray(off, off + 512).every(b => b === 0)) break;
    const sizeField = str(off + 124, 12).trim();
    const size = buf[off + 124] & 0x80 ? NaN : parseInt(sizeField || '0', 8);
    if (!Number.isFinite(size) || size < 0 || off + 512 + size > buf.length) throw new Error('tar: corrupt or truncated entry');
    const type = String.fromCharCode(buf[off + 156] || 48);
    let name = str(off, 100); const pre = str(off + 345, 155); if (pre && str(off + 257, 6) === 'ustar') name = pre + '/' + name;
    const data = buf.subarray(off + 512, off + 512 + size);
    if (type === 'L') longName = dec.decode(data).replace(/\0+$/, '');
    else if (type === 'x') { const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(dec.decode(data)); paxPath = m ? m[1] : null; }
    else if (type === 'g') { /* global PAX header: ignored */ }
    else {
      if (type === '0' || type === '\0' || type === '7') out.push({ path: (paxPath || longName || name).replace(/^\.?\//, ''), data });
      longName = null; paxPath = null;
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

export function bytesToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
export function b64ToBytes(s) {
  const b = atob(String(s || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '')); const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u;
}

// A safe relative site path, or null (no "..", no empty segments, no directories). Backslashes and drive letters are normalised.
export function cleanPath(p) {
  p = String(p ?? '').replace(/\\/g, '/').replace(/^[a-zA-Z]:\//, '').replace(/^(\.?\/)+/, '');
  if (!p || p.endsWith('/') || p.split('/').some(seg => seg === '..' || seg === '' || seg === '.') || /[\0-\x1f]/.test(p)) return null;
  return p;
}

// Inflate raw-deflate with hard output and compression-ratio caps, so a zip bomb is stopped while streaming instead of after it fills memory.
async function inflateCapped(comp, cap, ratioCap = Infinity) {
  const limit = Math.min(cap, ratioCap);
  const rd = new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = []; let n = 0;
  try {
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      n += value.length;
      if (n > limit) {
        await rd.cancel().catch(() => {});
        throw new Error(n > cap ? 'OVER_CAP' : 'OVER_RATIO');
      }
      chunks.push(value);
    }
  } finally {
    rd.releaseLock();
  }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// Without the UTF-8 flag, Japanese Windows zips store names as Shift_JIS. Try UTF-8 first (many tools omit the flag).
function zipName(bytes, flags) {
  if (!(flags & 0x800)) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {}
    try { return new TextDecoder('shift_jis', { fatal: true }).decode(bytes); } catch {}
  }
  return new TextDecoder().decode(bytes);
}

// Minimal zip reader (store + deflate) via the central directory. Sizes are counted from the real output, never trusted from headers.
// Strips one top folder shared by every entry (e.g. dist/). Throws on encryption, zip64, unsafe paths, or totals over maxBytes / maxFiles.
export async function unzip(u8, { maxBytes = 20 * 1024 * 1024, maxFiles = 1000, maxRatio = 200, ratioMinBytes = 64 * 1024 } = {}) {
  const len = u8.length, dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); const dec = new TextDecoder();
  const need = (o, n) => { if (o < 0 || o + n > len) throw new Error('zip is truncated or corrupt'); };
  let eocd = -1; for (let i = len - 22; i >= Math.max(0, len - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a valid zip (no end-of-directory record)');
  const n = dv.getUint16(eocd + 10, true); let off = dv.getUint32(eocd + 16, true);
  if (n === 0xffff || off === 0xffffffff) throw new Error('zip64 archives are not supported');
  if (n > maxFiles) throw new Error(`Too many files (max ${maxFiles})`);
  const out = []; let total = 0; const ranges = []; let maxEnd = 0;
  for (let k = 0; k < n; k++) {
    need(off, 46);
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('zip central directory is corrupt');
    const flags = dv.getUint16(off + 8, true), method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), usize = dv.getUint32(off + 24, true);
    const nl = dv.getUint16(off + 28, true), xl = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lho = dv.getUint32(off + 42, true);
    need(off + 46, nl); const name = zipName(u8.subarray(off + 46, off + 46 + nl), flags); off += 46 + nl + xl + cl;
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) continue;
    if (flags & 1) throw new Error(`${name}: encrypted zips are not supported`);
    if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff) throw new Error('zip64 archives are not supported');
    need(lho, 30);
    if (dv.getUint32(lho, true) !== 0x04034b50) throw new Error(`${name}: bad local header`);
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    need(start, csize);
    if (csize > 0) {
      const end = start + csize;
      if (start < maxEnd && ranges.some(([s, e]) => start < e && s < end)) throw new Error(`${name}: overlapping zip entries`);
      ranges.push([start, end]); if (end > maxEnd) maxEnd = end;
    }
    const comp = u8.subarray(start, start + csize), left = maxBytes - total;
    const ratioCap = maxRatio > 0 && csize > 0 ? Math.max(ratioMinBytes, csize * maxRatio) : Infinity;
    let data;
    if (method === 0) { if (csize > left) throw new Error(`Deploy is over ${maxBytes >> 20} MB`); data = comp.slice(); }
    else if (method === 8) {
      try { data = await inflateCapped(comp, left, ratioCap); }
      catch (e) {
        if (e.message === 'OVER_CAP') throw new Error(`Deploy is over ${maxBytes >> 20} MB once unzipped`);
        if (e.message === 'OVER_RATIO') throw new Error(`${name}: suspicious compression ratio (over ${maxRatio}x)`);
        throw new Error(`${name}: could not inflate (${e.message})`);
      }
    } else throw new Error(`${name}: compression method ${method} is not supported (use deflate or store)`);
    total += data.length;
    const path = cleanPath(name); if (!path) throw new Error(`zip entry has an unsafe path: ${JSON.stringify(name)}`);
    out.push({ path, data });
  }
  const tops = new Set(out.map(f => f.path.includes('/') ? f.path.split('/')[0] : ''));
  if (out.length && tops.size === 1 && !tops.has('')) { const pre = [...tops][0].length + 1; out.forEach(f => { f.path = f.path.slice(pre); }); }
  return out;
}
