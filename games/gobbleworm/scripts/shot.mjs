// node scripts/shot.mjs <state> <out.png> [WxH] [mobile] [lang]
import { chromium } from '@playwright/test';
const [state, out, size = '1280x720', mobile = '', lang = 'en', url = 'http://127.0.0.1:5188'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const b = await chromium.launch({ executablePath: process.env.CHROME || (process.env.CLAUDE_CODE_REMOTE || process.env.PLAYWRIGHT_BROWSERS_PATH ? '/opt/pw-browsers/chromium' : undefined), args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width, height }, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: 1 });
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 400)));
p.on('pageerror', (e) => console.log('PAGEERROR', e.stack));
await p.goto(`${url}/?lang=${lang}`);
await p.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 1, null, { timeout: 60000 });
if (state !== 'start') await p.evaluate((s) => { const h = window.__THREE_GAME_TEST_HOOKS__; h.seed(7); h.setState(s); }, state);
if (state !== 'shop' && state !== 'start') await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true));
await p.waitForTimeout(900);
await p.screenshot({ path: out });
console.log(JSON.stringify(await p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__)));
await b.close();
