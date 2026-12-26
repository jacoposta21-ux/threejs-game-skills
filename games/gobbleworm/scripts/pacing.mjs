// node scripts/pacing.mjs [runs] [skill] [seed]: plays whole runs headlessly with the in-game bot and prints the economy curve.
import { chromium } from '@playwright/test';
const [runs = '20', skill = '0.6', seed = '11', url = 'http://127.0.0.1:5188'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_BROWSERS_PATH ? '/opt/pw-browsers/chromium' : undefined, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.stack));
await p.goto(url); await p.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 1);
const r = await p.evaluate(([n, s, k]) => { const h = window.__THREE_GAME_TEST_HOOKS__; h.seed(k); h.setPausedForScreenshot(true); return h.simulate(n, s); }, [+runs, +skill, +seed]);
for (const x of r) console.log(`#${x.r} isl${x.isl} s${x.season} ${x.sec}s eat${x.pct}% lv${x.lvl} gold ${x.gold} buy${x.bought} boss${x.land}${x.win ? ' UNLOCK' : ''} t=${x.min}m up ${x.up} ★${x.stars}`);
await b.close();
