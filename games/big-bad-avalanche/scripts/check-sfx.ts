/** Renders every synthesised sound in Node and checks it is finite, audible and unclipped. `node scripts/check-sfx.ts [outDir]` writes WAVs too. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { RATE, rumbleLoop, SFX } from '../src/audio/synth.ts';
import type { SfxId } from '../src/audio/synth.ts';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
let bad = 0;
let total = 0;
const all: [string, () => Float32Array][] = [...(Object.keys(SFX) as SfxId[]).map((k) => [k, SFX[k]] as [string, () => Float32Array]), ['rumble', rumbleLoop]];
for (const [name, f] of all) {
  const t = performance.now();
  const b = f();
  const ms = performance.now() - t;
  total += ms;
  let peak = 0;
  let sq = 0;
  let zc = 0;
  for (let i = 0; i < b.length; i += 1) { peak = Math.max(peak, Math.abs(b[i])); sq += b[i] * b[i]; if (i && b[i] > 0 !== b[i - 1] > 0) zc += 1; }
  const ok = Number.isFinite(sq) && peak > 0.2 && peak <= 1 && (name === 'rumble' ? Math.abs(b[b.length - 1] - b[0]) : Math.abs(b[b.length - 1])) < 0.12;
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok ' : 'BAD'} ${name.padEnd(9)} ${(b.length / RATE).toFixed(2)}s peak ${peak.toFixed(2)} rms ${Math.sqrt(sq / b.length).toFixed(3)} zc ${Math.round(zc / (b.length / RATE) / 2)}Hz ${ms.toFixed(0)}ms`);
  if (out) {
    const w = Buffer.alloc(44 + b.length * 2);
    w.write('RIFF', 0); w.writeUInt32LE(36 + b.length * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
    w.writeUInt32LE(RATE, 24); w.writeUInt32LE(RATE * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(b.length * 2, 40);
    for (let i = 0; i < b.length; i += 1) w.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(b[i] * 32767))), 44 + i * 2);
    writeFileSync(`${out}/${name}.wav`, w);
  }
}
console.log(`total ${total.toFixed(0)}ms, bad ${bad}`);
process.exit(bad ? 1 : 0);
