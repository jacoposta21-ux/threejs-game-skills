/**
 * Store preview videos: real play, captured frame by frame at the game's own speed.
 * The page's clock is stepped 1/30 s per frame, so a slow machine still films smooth play
 * and nothing is sped up. One uncut take of the whole cycle goes to the work folder, a 19 s cut of it to store/. Needs ffmpeg and the dev server on :5188.
 * PW_CHROMIUM=/path node tools/store/make_videos.cjs <workdir> [format|all] [every nth frame]
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const FPS = 30;
const FORMATS = {
  landscape: { w: 1280, h: 720, dsf: 1.5, out: '1920x1080' },
  portrait: { w: 540, h: 810, dsf: 2, out: '1080x1620' },
};
const [dir = 'artifacts/video', onlyF, nth = '1'] = process.argv.slice(2);

/** Clock under our control: time stands still between steps. */
const clock = () => {
  const now = performance.now.bind(performance), date = Date.now, st = window.setTimeout.bind(window), raf = window.requestAnimationFrame.bind(window), ct = window.clearTimeout.bind(window), caf = window.cancelAnimationFrame.bind(window);
  const v = (window.__clock = { on: false, t: 0, q: [], r: [], id: 1e7 });
  performance.now = () => (v.on ? v.t : now());
  Date.now = () => (v.on ? v.d + v.t : date());
  window.setTimeout = (f, ms = 0, ...a) => { if (!v.on) return st(f, ms, ...a); v.q.push({ id: ++v.id, at: v.t + ms, f: () => f(...a) }); return v.id; };
  window.clearTimeout = (id) => { v.q = v.q.filter((x) => x.id !== id); ct(id); };
  window.requestAnimationFrame = (f) => raf((t) => (v.on ? v.r.push({ id: 0, f }) : f(t)));
  window.cancelAnimationFrame = (id) => caf(id);
  v.start = () => { v.t = now(); v.d = date() - v.t; v.on = true; };
  v.step = (ms) => {
    v.t += ms;
    const due = v.q.filter((x) => x.at <= v.t);
    v.q = v.q.filter((x) => x.at > v.t);
    due.forEach((x) => x.f());
    v.r.splice(0).forEach((x) => x.f(v.t));
    for (const a of document.getAnimations()) {
      if (a.playState === 'running') a.pause();
      const end = a.effect.getComputedTiming().endTime, t = (Number(a.currentTime) || 0) + ms;
      if (t >= end) a.finish(); else a.currentTime = t;
    }
  };
};
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * One take, from the bare canvas to the finished work: tubes, knife, brush, finale.
 * The pointer follows a list of moves; every tap and drag is real input on the game.
 */
const D = (p) => p.evaluate(() => __THREE_GAME_TEST_HOOKS__.paint());
const cursor = '<svg width="30" height="36" viewBox="0 0 24 30"><path d="M3 2v21l5.500-5 3.700 8.500 4-1.800-3.700-8.200H20z" fill="#fff" stroke="#2a1a0e" stroke-width="1.800" stroke-linejoin="round"/></svg>';
async function script(p) {
  await p.evaluate(async (cursor) => {
    const h = __THREE_GAME_TEST_HOOKS__, a = h.db.artworkById('fine-wind');
    h.app.save.data.stats.tutorialSeen = true;
    h.app.save.data.settings.marks = false;
    h.app.applySettings();
    delete h.app.save.data.restoration[a.id];
    await h.app.openArtwork(a);
    h.app.paint.adaptive = false;
    h.app.paint.scene.renderer.setPixelRatio(devicePixelRatio);
    h.app.paint.layout();
    const c = document.createElement('div');
    c.innerHTML = cursor;
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))';
    document.body.append(c);
    // The system pointer is not part of a page's picture: draw one where the game shows none of its tools.
    addEventListener('pointermove', (e) => {
      c.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      c.style.display = getComputedStyle(document.querySelector('#game-canvas')).cursor === 'none' && e.target.id === 'game-canvas' ? 'none' : '';
    }, true);
  }, cursor);
  await p.waitForTimeout(1500);
  const d = await D(p), zone = (z) => p.evaluate((z) => { const h = __THREE_GAME_TEST_HOOKS__, q = h.zonePoint(z); return h.paintPoint(q.u, q.v); }, z);
  const grid = (x, y) => p.evaluate(([x, y]) => __THREE_GAME_TEST_HOOKS__.app.paint.scene.gridToScreen(x, y), [x, y]);
  const tube = (id) => d.tubes[d.pigments.indexOf(id)], S = d.spots, R = d.palette.w * 0.11;
  const track = [];
  let t = 0.35, at = { x: d.palette.x + d.palette.w * 0.6, y: d.palette.y + d.palette.h * 0.95 };
  const go = (to, s) => { const from = at; track.push({ t, s, f: (k) => lerp(from, to, ease(k)) }); t += s; at = to; };
  const wait = (s) => { t += s; };
  const tap = (to, s = 0.45, after = 0.3) => { go(to, s); track.push({ t: t + 0.02, down: true }, { t: t + 0.12, down: false }); t += 0.12 + after; };
  const drag = (pts, s) => {
    go(pts[0], 0.4);
    track.push({ t: t + 0.02, down: true });
    t += 0.05;
    const f = (k) => { const x = Math.min(pts.length - 1.001, k * (pts.length - 1)), i = Math.floor(x); return lerp(pts[i], pts[i + 1], x - i); };
    track.push({ t, s, f });
    t += s;
    at = pts.at(-1);
    track.push({ t: t + 0.02, down: false });
    t += 0.12;
  };
  const swirl = (c, n, turns) => Array.from({ length: n }, (_x, i) => ({ x: c.x + Math.cos((i / n) * turns * 6.283 - 1.6) * R * (1.15 - (0.45 * i) / n), y: c.y + Math.sin((i / n) * turns * 6.283 - 1.6) * R * 0.85 * (1.15 - (0.45 * i) / n) }));
  const box = async (sel) => { const b = await p.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const chip = (g) => box(`.ps-chip[data-g="${g}"]`), pic = (u, v) => p.evaluate(([u, v]) => __THREE_GAME_TEST_HOOKS__.paintPoint(u, v), [u, v]);
  const groupOf = (z) => p.evaluate((z) => __THREE_GAME_TEST_HOOKS__.app.paint.layer.groupOf(z), z);
  const cuts = (p.cuts = {});
  // The player chooses the colour of the mountain, then asks what is still bare.
  tap(await chip(await groupOf(2)), 0.7, 0.9);
  tap(await box('.t-left'), 0.6, 0.9);
  // Red and ochre yellow, half blended with the knife.
  tap(tube(3), 0.6, 0.55);
  tap(tube(2), 0.5, 0.6);
  const m1 = await grid(104, 72);
  drag([S[0], lerp(S[0], m1, 0.6), m1, lerp(S[1], m1, 0.4), S[1], lerp(S[1], m1, 0.7), ...swirl(m1, 40, 4)], 3.2);
  tap(m1, 0.3, 0.2);
  // One sweep over the slope: the stripes go where the paint arrives.
  drag([await pic(0.5, 0.6), await pic(0.58, 0.56), await pic(0.68, 0.53), await pic(0.77, 0.56), await pic(0.84, 0.62), await pic(0.72, 0.66), await pic(0.6, 0.67)], 1.3);
  wait(1.1);
  cuts.a = t;
  // Another target, chosen by hand: the sky.
  tap(await chip(await groupOf(0)), 0.7, 0.9);
  // Yellow on the woods, just to see. Any colour is accepted; one undo takes it back.
  tap(await grid(122, 118), 0.6, 0.2);
  tap(await zone(1), 0.6, 1.1);
  tap(await box('.t-undo'), 0.6, 0.9);
  // Blue and white for the sky.
  tap(tube(4), 0.6, 0.55);
  cuts.b = t - 1.2;
  tap(tube(0), 0.5, 0.6);
  const m2 = await grid(150, 62);
  drag([S[2], lerp(S[2], m2, 0.6), m2, lerp(S[3], m2, 0.4), S[3], lerp(S[3], m2, 0.7), ...swirl(m2, 30, 3).map((q) => lerp(m2, q, 0.8))], 2.5);
  tap(m2, 0.3, 0.2);
  drag([await pic(0.2, 0.08), await pic(0.42, 0.05), await pic(0.62, 0.09), await pic(0.8, 0.05), await pic(0.95, 0.1)], 1);
  wait(0.7);
  // Pure blue for the woods; the clouds in white.
  tap(await grid(146, 112), 0.55, 0.2);
  tap(await zone(1), 0.5, 0.6);
  tap(await grid(168, 92), 0.55, 0.2);
  const [a, b, c] = [await zone(5), await zone(4), await zone(3)];
  tap(a, 0.55, 0.35);
  tap(b, 0.4, 0.3);
  tap(c, 0.4, 0.1);
  const end = t;
  wait(1.1);
  go({ x: at.x, y: at.y + 60 }, 0.8);
  p.track = track;
  cuts.end = end + 6.4;
  return cuts.end;
}
/** Send the pointer events of the frame at time t. */
async function play(p, t) {
  for (const e of p.track) {
    if (e.done || e.t > t + 1e-6) continue;
    if (e.f) {
      const k = Math.min(1, (t - e.t) / e.s);
      // Two positions per frame, as a real mouse sends them.
      for (const h of e.s > 1 && k < 1 ? [Math.max(0, k - 0.5 / FPS / e.s), k] : [k]) { const q = e.f(h); await p.mouse.move(q.x, q.y); }
      e.done = k >= 1;
    } else {
      e.done = true;
      await (e.down ? p.mouse.down() : p.mouse.up());
    }
  }
}

async function film(b, f) {
  const F = FORMATS[f], out = `${dir}/${f}`;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const c = await b.newContext({ viewport: { width: F.w, height: F.h }, deviceScaleFactor: F.dsf });
  await c.addInitScript(clock);
  const p = await c.newPage();
  p.on('pageerror', (e) => console.error(f, e.message));
  await p.goto(`${process.env.BASE || 'http://127.0.0.1:5188'}/?nosdk&menu`);
  await p.waitForSelector('#loading', { state: 'detached', timeout: 60000 });
  // The film shows play only: no passing tips.
  await p.addStyleTag({ content: '.ps-coach,.toast,.toasts{visibility:hidden!important}' });
  const n = Math.round((await script(p)) * FPS);
  await p.evaluate(() => __clock.start());
  for (let i = 0; i < n; i++) {
    await play(p, i / FPS);
    await p.evaluate((ms) => __clock.step(ms), 1000 / FPS);
    if (i % Number(nth) === 0) await p.screenshot({ path: `${out}/${String(i / Number(nth)).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 94 });
  }
  fs.writeFileSync(`${dir}/${f}.json`, JSON.stringify(p.cuts));
  const d = await D(p);
  await c.close();
  console.log(f, n, 'frames', (n / FPS).toFixed(1), 's; cuts', JSON.stringify(p.cuts), 'complete:', d.complete, 'finale:', d.finale);
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const jobs = Object.keys(FORMATS).filter((f) => !onlyF || onlyF === 'all' || f === onlyF);
  await Promise.all(jobs.map((f) => film(b, f)));
  await b.close();
  if (nth !== '1') return;
  for (const f of jobs) {
    const F = FORMATS[f], [w, h] = F.out.split('x');
    const enc = ['-an', '-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
    const src = ['-framerate', '30', '-i', `${dir}/${f}/%04d.jpg`], size = `scale=${w}:${h}:flags=lanczos,setsar=1`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...src, '-vf', size, ...enc, '-crf', '19', `${dir}/full-cycle-${f}.mp4`]);
    // The store takes 15 to 20 seconds: the first colour as it is played, then the last areas and the reveal.
    const { a, end } = JSON.parse(fs.readFileSync(`${dir}/${f}.json`)), first = Math.min(a, 10.6), rest = 19.3 - first;
    const cut = `[0:v]${size},split[a][b];[a]trim=${(a - first).toFixed(2)}:${a.toFixed(2)},setpts=PTS-STARTPTS[A];[b]trim=${(end - rest).toFixed(2)}:${end.toFixed(2)},setpts=PTS-STARTPTS[B];[A][B]xfade=transition=fade:duration=0.3:offset=${(first - 0.3).toFixed(2)}[v]`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...src, '-filter_complex', cut, '-map', '[v]', ...enc, '-crf', '17', `store/preview-${f}-${F.out}.mp4`]);
  }
})();
