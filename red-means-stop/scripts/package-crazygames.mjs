#!/usr/bin/env node
/**
 * Packages dist/ as a CrazyGames upload: npm run build:crazygames
 *
 * Checks the limits from docs.crazygames.com/requirements/technical (verified 2026-12-21):
 * at most 1500 files, at most 250 MB in total, relative paths only, and an initial download of
 * at most 50 MB (20 MB to qualify for the mobile homepage). Writes release/red-means-stop-crazygames.zip
 * with Node's built-in zlib, so no extra dependency is needed.
 */
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const outDir = join(root, 'release');
const outZip = join(outDir, 'red-means-stop-crazygames.zip');

const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
})(dist);

const MB = 1024 * 1024;
const total = files.reduce((s, f) => s + statSync(f).size, 0);
const problems = [];
if (files.length > 1500) problems.push(`${files.length} files (limit 1500)`);
if (total > 250 * MB) problems.push(`${(total / MB).toFixed(1)} MB total (limit 250 MB)`);
const html = readFileSync(join(dist, 'index.html'), 'utf8');
for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const u = m[1];
  if (u.startsWith('/') || /^https?:\/\//.test(u)) problems.push(`absolute path in index.html: ${u}`);
}
if (problems.length) { console.error('CrazyGames package check failed:\n - ' + problems.join('\n - ')); process.exit(1); }

// --- minimal zip writer (deflate, CRC32) ---
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const local = [], central = [];
let offset = 0;
for (const f of files.sort()) {
  const name = Buffer.from(relative(dist, f).split(sep).join('/'));
  const data = readFileSync(f);
  const comp = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
  h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22);
  h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
  local.push(h, name, comp);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
  c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
  c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
  central.push(c, name);
  offset += 30 + name.length + comp.length;
}
const cdSize = central.reduce((s, b) => s + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
mkdirSync(outDir, { recursive: true });
writeFileSync(outZip, Buffer.concat([...local, ...central, end]));

const zipSize = statSync(outZip).size;
console.log(`CrazyGames package: ${relative(root, outZip)}`);
console.log(`  ${files.length} files, ${(total / MB).toFixed(2)} MB uncompressed, ${(zipSize / MB).toFixed(2)} MB zipped`);
console.log(`  initial download ≤ 50 MB: ${total <= 50 * MB ? 'yes' : 'NO'}; mobile homepage ≤ 20 MB: ${total <= 20 * MB ? 'yes' : 'no'}`);
