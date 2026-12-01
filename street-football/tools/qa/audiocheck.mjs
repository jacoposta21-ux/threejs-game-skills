// Venue music and city sounds: each court's loop renders (in the worker), crossfades in,
// follows the music volume, and the city one-shots fire. node tools/qa/audiocheck.mjs [baseUrl]
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://127.0.0.1:5188/?qa=1';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
await page.goto(base);
await page.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__?.phase === 'lobby', null, { timeout: 120000 });
await page.mouse.click(320, 180);
await page.waitForFunction(() => window.__RUA10__.audio.ctx?.state === 'running', null, { timeout: 20000 });
const res = [];
for (const id of ['brazil', 'newyork', 'london', 'tokyo', 'barcelona']) {
  const t0 = Date.now();
  await page.evaluate((id) => window.__RUA10__.setVenue(id), id);
  await page.waitForFunction((id) => window.__RUA10__.audio.music?.id === id, id, { timeout: 30000 });
  const r = await page.evaluate(() => {
    const a = window.__RUA10__.audio;
    const v = a.venueAudio.get(a.venue);
    return { secs: +v.music.duration.toFixed(2), gain: +v.gain.toFixed(3), sounds: v.sounds.length, worker: !!a.worker };
  });
  res.push({ id, ms: Date.now() - t0, ...r });
}
console.log(JSON.stringify(res));
// The city one-shot fires when its timer runs out; the music fader reaches the group.
const misc = await page.evaluate(() => {
  const a = window.__RUA10__.audio;
  let started = 0;
  const orig = a.ctx.createBufferSource.bind(a.ctx);
  a.ctx.createBufferSource = () => { started += 1; return orig(); };
  a.cityTimer = 0;
  a.update(0.016);
  a.ctx.createBufferSource = orig;
  a.setVolume('music', 0.25);
  const after = a.settings.music;
  a.setVolume('music', 0.6);
  return { cityShot: started, musicSetting: after, timerReset: a.cityTimer > 20, slider: !!document.getElementById('vol-music') };
});
console.log(JSON.stringify(misc));
console.log('errors', JSON.stringify(errors));
await browser.close();
