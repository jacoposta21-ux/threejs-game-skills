// node scripts/gameplay.mjs <1|2> [draft] : records a gameplay clip (<30 s) of the real game with its HUD and its own sound.
// Needs a build with VITE_HOOKS=1 at GAME_URL. Time is virtual: every frame advances the game, the CSS and the audio by exactly 1/30 s.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [id = '1', draft] = process.argv.slice(2), FPS = 30, wide = id === '1';
const size = wide ? [1920, 1080] : [1080, 1920], view = wide ? [1280, 720] : [432, 768], dsf = draft ? 0.5 : size[0] / view[0];
const dir = `artifacts/gameplay-${id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const CLIPS = {
  1: [{ isl: 0, up: [5, 2, 3, 2, 1, 1, 0, 1], from: 0, sec: 10 }, { cont: 14, boss: true, sec: 10 }, { cont: 0, left: 2.2, sec: 3.3 }, { shop: true, sec: 4.7 }],
  2: [{ isl: 1, from: 4, bite: 4, sec: 6 }, { isl: 2, from: 9, bite: 4, sec: 6 }, { isl: 3, from: 12, bite: 5, sec: 6 }, { isl: 4, from: 14, bite: 4, boss: true, sec: 10 }],
}[id];
const total = CLIPS.reduce((a, c) => a + c.sec, 0);
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_BROWSERS_PATH ? '/opt/pw-browsers/chromium' : undefined, args: ['--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: view[0], height: view[1] }, deviceScaleFactor: dsf, hasTouch: !wide, isMobile: !wide });
const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.stack));
await p.addInitScript((sec) => {
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 });
  const now = performance.now.bind(performance), raf = requestAnimationFrame.bind(window), sto = setTimeout.bind(window), siv = setInterval.bind(window);
  const T = window.VT = { on: false, t: 0, t0: 0, q: [], timers: [], beats: [], id: 1e6, mute: false };
  performance.now = () => (T.on ? T.t : now());
  window.requestAnimationFrame = (f) => (T.on ? (T.q.push(f), ++T.id) : raf(f));
  window.setTimeout = (f, ms = 0, ...a) => { if (!T.on) return sto(f, ms, ...a); T.timers.push({ id: ++T.id, at: T.t + ms, f: () => f(...a) }); return T.id; };
  const cto = clearTimeout.bind(window); window.clearTimeout = (i) => { T.timers = T.timers.filter((q) => q.id !== i); cto(i); };
  window.setInterval = (f, ms, ...a) => { if (!T.on) return siv(f, ms, ...a); T.beats.push(f); return ++T.id; };
  window.AudioContext = function () { // the game's own synth, rendered offline against the virtual clock
    const c = new OfflineAudioContext(2, Math.ceil(sec * 48000), 48000); T.audio = c;
    Object.defineProperty(c, 'currentTime', { get: () => (T.t - T.t0) / 1000 }); Object.defineProperty(c, 'state', { get: () => 'running' });
    for (const k of ['createOscillator', 'createBufferSource']) { const mk = c[k].bind(c); c[k] = () => { const n = mk(), s = n.start.bind(n), e = n.stop.bind(n); n.start = (...a) => { if (!T.mute) { n.ok = 1; s(...a); } }; n.stop = (...a) => { if (n.ok) e(...a); }; return n; }; }
    return c;
  };
  const ages = new WeakMap();
  T.advance = (ms) => {
    T.t += ms; const due = T.timers.filter((q) => q.at <= T.t); T.timers = T.timers.filter((q) => q.at > T.t); due.forEach((q) => q.f()); T.beats.forEach((f) => f());
    const q = T.q; T.q = []; q.forEach((f) => f(T.t));
    for (const a of document.getAnimations()) { const n = (ages.get(a) ?? 0) + ms, end = a.effect.getComputedTiming().endTime; ages.set(a, n); if (n >= end) a.finish(); else { a.pause(); a.currentTime = n; } }
  };
}, total + 0.2);
await p.goto(`${process.env.GAME_URL || 'http://127.0.0.1:5188'}/?lang=en&noSdk`); await p.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 1);
await p.evaluate((q) => {
  const G = window.G = window.__THREE_GAME_TEST_HOOKS__.game, T = VT; T.t = T.t0 = performance.now(); T.on = true; G.adapt = () => {}; G.quality.dpr = q;
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
  // A steady hand on the stick: the bot picks targets, turns are eased like a player's.
  const D = window.D = { x: 0, z: -1, boss: false, t: 0, mem: { t: 0, it: null, x: 0, z: 0 } };
  D.steer = (dt) => {
    let [x, z, l] = G.bot(1, D.mem); const w = G.worm, m = G.world.landmark; D.t += dt;
    if (D.boss && D.t > 1.2 && !m.state) { const dx = m.x - w.x, dz = m.z - w.z, d = Math.hypot(dx, dz) || 1; x = dx / d; z = dz / d; l = d < 9; }
    const k = 1 - Math.exp(-dt * 7); D.x += (x - D.x) * k; D.z += (z - D.z) * k; const n = Math.hypot(D.x, D.z) || 1; return [D.x / n, D.z / n, l];
  };
  G.input.update = () => { const [x, z, l] = D.steer(1 / 30); G.input.x = x; G.input.z = z; if (l) G.input.leap(); };
  G.ui.hint = () => {}; document.querySelector('#hint').hidden = true;
}, dsf);
let n = 0; const frame = 1000 / FPS;
for (const c of CLIPS) {
  await p.evaluate((c) => {
    const H = window.__THREE_GAME_TEST_HOOKS__, g = G; VT.mute = true;
    const skip = (s) => { for (let i = 0; i < s * 60 && g.phase === 'play'; i++) { const [x, z, l] = D.steer(1 / 60); g.step(1 / 60, x, z, l); g.fx.update(1 / 60); g.worm.pose(1 / 60, g.clock, 0); } };
    if (c.isl !== undefined) {
      H.seed(21); H.setState(`active-play-${c.isl}`); if (c.up) g.save.up = c.up; const d = new Date(); g.save.day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; g.newRun(); D.mem = { t: 0, it: null, x: 0, z: 0 };
    }
    D.boss = false; D.t = 0;
    skip(c.from ?? c.cont ?? 0); if (c.isl || c.boss) g.time = Math.max(g.time, g.maxTime * 0.55); if (c.left) g.time = c.left;
    if (c.bite) g.st.bite *= c.bite;
    if (c.boss) { const m = g.world.landmark; g.worm.reset(m.x + 5, m.z + 24); g.st.bite = Math.max(g.st.bite, m.hp / 4 / 1.21 ** (g.level - 1)); } // an upgraded worm on its way to the landmark
    D.boss = !!c.boss; D.t = 0; g.slow = 0; g.shake = 0;
    if (!c.shop && !c.left) { g.cam.set(g.worm.x, 0, g.worm.z); g.zoom = 1; g.render(0); document.querySelectorAll('.show').forEach((e) => e.classList.remove('show')); }
    if (c.shop) g.save.gold = Math.max(g.save.gold, 2500);
    VT.mute = false;
  }, c);
  const N = Math.round(c.sec * FPS);
  for (let f = 0; f < N; f++, n++) {
    if (c.shop && [36, 58, 78, 96].includes(f)) await p.evaluate((i) => { [...document.querySelectorAll('#ups button')].filter((q) => !q.disabled)[i]?.click(); }, [0, 2, 0, 3][[36, 58, 78, 96].indexOf(f)]);
    await p.evaluate((ms) => VT.advance(ms), frame);
    if (draft && f % 20) continue;
    await p.screenshot({ path: `${dir}/${String(draft ? Math.floor(n / 20) : n).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 94, animations: 'allow', caret: 'initial' });
  }
  console.log(JSON.stringify(c), n, await p.evaluate(() => ({ phase: G.phase, t: G.time.toFixed(1), lvl: G.level, eaten: G.world.eaten, boss: G.landmarkDown })));
}
const wav = await p.evaluate(async () => { const buf = await OfflineAudioContext.prototype.startRendering.call(VT.audio), a = buf.getChannelData(0), r = buf.getChannelData(1), o = new Int16Array(a.length * 2); for (let i = 0; i < a.length; i++) { o[i * 2] = Math.max(-1, Math.min(1, a[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; } const u = new Uint8Array(o.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); });
writeFileSync(`${dir}/audio.pcm`, Buffer.from(wav, 'base64')); await b.close();
if (!draft) {
  const len = n / FPS; mkdirSync('release/store', { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}/%04d.jpg`, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', `${dir}/audio.pcm`, '-vf', `scale=${size.join(':')},setsar=1`, '-af', `loudnorm=I=-16:TP=-1.5,afade=t=out:st=${len - 0.6}:d=0.6`, '-ar', '48000', '-t', String(len), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', `release/store/gameplay-${id}-${size.join('x')}.mp4`]);
  rmSync(dir, { recursive: true, force: true });
}
