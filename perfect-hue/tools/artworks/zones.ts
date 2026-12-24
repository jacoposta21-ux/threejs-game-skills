/**
 * Writes the share of the canvas of every paintable zone into artworks.json
 * (group.zones). Zones come from the shipped masks through src/art/Zones.ts,
 * which the game runs too when a work opens; the masks are not touched.
 * Usage: npx tsx tools/artworks/zones.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { buildZones } from '../../src/art/Zones';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const file = join(root, 'src/data/artworks.json');
const db = JSON.parse(readFileSync(file, 'utf8'));
let total = 0, most = 0;
for (const a of db.artworks) {
  const p = PNG.sync.read(readFileSync(join(root, `public/art/${a.id}/labels.png`))), ch = p.data.length / (p.width * p.height);
  const labels = Uint8Array.from({ length: p.width * p.height }, (_x, i) => p.data[i * ch] / a.labelScale);
  const { zones } = buildZones(labels, p.width, p.height, a.groups.length);
  for (const g of a.groups) g.zones = [];
  for (const z of zones) a.groups[z.g].zones[z.k] = +(z.n / labels.length).toFixed(5);
  total += zones.length;
  most = Math.max(most, zones.length);
}
writeFileSync(file, JSON.stringify(db));
console.log(`${total} zones in ${db.artworks.length} works, at most ${most} in one`);
