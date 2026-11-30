#!/usr/bin/env node
// Packages dist/ into release/color-the-world-web.zip (static, relative paths — upload as-is).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'release');
const out = path.join(outDir, 'color-the-world-web.zip');
if (!existsSync(path.join(dist, 'index.html'))) throw new Error('Run `npm run build` first (dist/index.html missing).');
mkdirSync(outDir, { recursive: true });
rmSync(out, { force: true });
execFileSync('zip', ['-r', '-9', '-q', out, '.'], { cwd: dist, stdio: 'inherit' });
console.log(`Wrote ${path.relative(root, out)} (${(statSync(out).size / 1024).toFixed(0)} KB)`);
