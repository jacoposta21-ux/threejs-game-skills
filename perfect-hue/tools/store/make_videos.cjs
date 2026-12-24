/**
 * Store preview videos: real play, captured frame by frame at the game's own speed.
 * The page's clock is stepped 1/30 s per frame, so a slow machine still films smooth play
 * and nothing is sped up. Needs ffmpeg and the dev server on :5188, and the covers.
 * PW_CHROMIUM=/path node tools/store/make_videos.cjs <workdir> [format] [shot] [every nth frame]
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const FPS = 30;
const FORMATS = {
  landscape: { w: 1280, h: 720, dsf: 1.5, out: '1920x1080', cover: 'landscape-1920x1080' },
  portrait: { w: 540, h: 810, dsf: 2, out: '1080x1620', cover: 'portrait-800x1200' },
};
const TINTS = { 0: '#0E8C96', 1: '#B0124F', 2: '#A84A2A', 3: '#EA2F6C', 4: '#CB7A52', 5: '#FF7FA3', 6: '#FFBE96', 7: '#FFC21F', 8: '#FFE6D0' };
const [dir = 'artifacts/video', onlyF, onlyS, nth = '1'] = process.argv.slice(2);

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

/** Each shot: prepare (real time), then a pointer script per frame (t in seconds). */
const table = (tints) => async (p) => {
  await p.evaluate(async (tints) => {
    const h = __THREE_GAME_TEST_HOOKS__, a = h.db.artworkById('pearl-earring');
    h.app.save.data.stats.tutorialSeen = true;
    h.put('great-wave', 99); // no "first painting" extras
    delete h.app.save.data.restoration[a.id];
    h.app.progressFor(a).tints = tints;
    delete h.app.save.data.restoration['great-wave'];
    await h.app.openArtwork(a);
    h.app.paint.adaptive = false;
    h.app.paint.scene.renderer.setPixelRatio(devicePixelRatio);
    h.app.paint.layout();
  }, tints);
  await p.waitForTimeout(2500);
};
const D = (p) => p.evaluate(() => __THREE_GAME_TEST_HOOKS__.paint());
const PT = (p, u, v) => p.evaluate(([u, v]) => __THREE_GAME_TEST_HOOKS__.paintPoint(u, v), [u, v]);
const SHOTS = {
  squeeze: { s: 3.6, prep: async (p) => { await table({})(p); const d = await D(p); p.tube = [4, 0].map((k) => d.tubes[k]); }, act: async (p, t) => {
    const [a, b] = p.tube;
    if (t === 0.1) { await p.mouse.move(a.x, a.y); await p.mouse.down(); }
    if (t === 1.7) await p.mouse.up();
    if (t === 1.9) { await p.mouse.move(b.x, b.y); await p.mouse.down(); }
    if (t === 3.3) await p.mouse.up();
  } },
  mix: { s: 3.8, prep: async (p) => {
    await table({})(p);
    await p.evaluate(() => {
      const s = __THREE_GAME_TEST_HOOKS__.app.paint.scene, sim = s.sim, at = (k) => k; // tubes: white, black, yellow, blue, red
      const blob = (k, x, y, u) => { for (let i = 0; i < 40; i++) sim.deposit(at(k), x + Math.cos(i / 3) * i * 0.13, y + Math.sin(i / 3) * i * 0.12, u / 40, 3.1); };
      blob(4, 86, 60, 3); blob(0, 104, 62, 3); blob(2, 146, 84, 2.6); blob(3, 148, 48, 2.4); blob(2, 84, 98, 1.6);
      s.invalidate();
    });
    await p.locator('.ps-tool.t-knife').click();
    await p.waitForTimeout(800);
    p.pal = (await D(p)).palette;
  }, act: async (p, t) => {
    const { l, r, t: top, b } = p.pal, cx = l.x + (r.x - l.x) * 0.5, cy = (top.y + b.y) / 2 - (b.y - top.y) * 0.03;
    const k = Math.max(0, t - 0.2), a = k * 5.4, R = 0.17 * ease(Math.min(1, k * 2)) * (0.75 + 0.35 * Math.sin(k * 1.9));
    await p.mouse.move(cx + Math.cos(a) * R * (r.x - l.x), cy + Math.sin(a) * R * 0.8 * (b.y - top.y));
    if (t === 0.2) await p.mouse.down();
    if (t === 3.6) await p.mouse.up();
  } },
  paint: { s: 3.6, prep: async (p) => {
    await table({ 0: TINTS[0], 2: TINTS[2], 4: TINTS[4], 6: TINTS[6], 7: TINTS[7], 8: TINTS[8] })(p);
    await p.evaluate(() => {
      const s = __THREE_GAME_TEST_HOOKS__.app.paint.scene, sim = s.sim, at = (k) => k; // tubes: white, black, yellow, blue, red
      for (let i = 0; i < 160; i++) { sim.deposit(at(4), 96 + Math.cos(i / 3) * i * 0.09, 60 + Math.sin(i / 3) * i * 0.07, 0.026, 3.1); sim.deposit(at(0), 96 + Math.cos(i / 3) * i * 0.09, 60 + Math.sin(i / 3) * i * 0.07, 0.02, 3.1); }
      s.invalidate();
    });
    await p.locator('.ps-tool.t-brush').click();
    await p.waitForTimeout(600);
    const c = await p.evaluate(() => { const s = __THREE_GAME_TEST_HOOKS__.app.paint.scene; return s.gridToScreen(96, 60); });
    await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.waitForTimeout(400); await p.mouse.up();
    await p.waitForFunction(() => { const d = __THREE_GAME_TEST_HOOKS__.paint(); return d.focus === 'paint' && !d.moving; }, null, { timeout: 20000 });
    await p.evaluate(() => { const g = __THREE_GAME_TEST_HOOKS__.app.paint; g.brushSize = 2; g.syncButtons(); });
    p.start = await p.evaluate(() => [5, 3, 1].map((g) => { const H = __THREE_GAME_TEST_HOOKS__, q = H.regionPoint(g); return H.paintPoint(q.u, q.v); }));
    p.box = [await PT(p, 0.34, 0.16), await PT(p, 0.74, 0.36)];
  }, act: async (p, t) => {
    // Three strokes, one for each tone of the scarf, back and forth over it.
    const len = 1.15, n = Math.min(2, Math.floor((t - 0.1) / len)), k = (t - 0.1) / len - n, [a, b] = p.box;
    if (t < 0.1) return;
    if (k < 0.92) {
      const z = 0.5 + 0.5 * Math.sin(k * 15 - 1.57), q = { x: a.x + (b.x - a.x) * (0.08 + 0.9 * k), y: a.y + (b.y - a.y) * z };
      const m = lerp(p.start[n], q, ease(Math.min(1, k * 5)));
      await p.mouse.move(m.x, m.y);
      if (p.down !== n) { p.down = n; await p.mouse.down(); }
    } else if (p.down === n) { p.down = -1; await p.mouse.up(); p.down = -1 - n; }
  } },
  fill: { s: 1.7, prep: async (p) => {
    await table({})(p);
    await p.evaluate(() => {
      const g = __THREE_GAME_TEST_HOOKS__.app.paint, sim = g.scene.sim;
      for (let i = 0; i < 160; i++) for (const [k, u] of [[3, 0.013], [0, 0.02], [2, 0.004]]) sim.deposit(k, 96 + Math.cos(i / 3) * i * 0.09, 60 + Math.sin(i / 3) * i * 0.07, u, 3.1);
      g.scene.invalidate();
      g.select('brush');
      g.dip(96, 60, true);
      g.fillMode = true;
      g.scene.setFocus('paint');
      g.syncButtons();
    });
    await p.waitForTimeout(3000);
    p.at = await PT(p, 0.2, 0.3);
  }, act: async (p, t) => {
    await p.mouse.move(p.at.x, p.at.y);
    if (t === 0.2) await p.mouse.down();
    if (t === 0.3) await p.mouse.up();
  } },
  finale: { s: 2.4, prep: async (p) => {
    await table(TINTS)(p);
    await p.waitForTimeout(500);
    await p.evaluate(() => { const h = __THREE_GAME_TEST_HOOKS__; h.app.save.data.days = ['2026-01-01']; __clock.start(); h.app.paint.showFinale(); });
  }, act: async () => undefined },
  museum: { s: 2.8, prep: async (p) => {
    await p.evaluate(() => {
      const h = __THREE_GAME_TEST_HOOKS__, sets = [['#C8553D', '#2A6F77', '#E9C46A', '#6B4E8C', '#A9C27A', '#D98BA0'], ['#0E8C96', '#EA2F6C', '#FFD27A', '#F08A24', '#7A3BD0', '#FFE6D0'], ['#5B2A86', '#F9A03F', '#FFE0A3', '#1B998B', '#E84855', '#F4D35E']];
      h.db.ARTWORKS.slice(0, 20).forEach((a, i) => {
        h.put(a.id, 99, true);
        h.app.save.data.restoration[a.id].tints = Object.fromEntries(a.groups.map((_g, k) => [String(k), sets[i % 3][k % 6]]));
      });
      h.app.go('museum');
    });
    await p.waitForTimeout(3500);
    p.scroller = await p.evaluate(() => { const c = [...document.querySelectorAll('*')].filter((e) => (e.scrollWidth > e.clientWidth + 300 && /auto|scroll/.test(getComputedStyle(e).overflowX)) || (e.scrollHeight > e.clientHeight + 300 && /auto|scroll/.test(getComputedStyle(e).overflowY))).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; c.dataset.film = '1'; c.scrollTop = 0; c.scrollLeft = 0; c.style.scrollBehavior = 'auto'; c.style.scrollSnapType = 'none'; return c.scrollWidth > c.clientWidth + 300; });
  }, act: async (p, t) => p.evaluate(([t, x]) => { const c = document.querySelector('[data-film]'); c[x ? 'scrollLeft' : 'scrollTop'] = t * t * (3 - t) * 0.5 * 130; }, [t, p.scroller]) },
};
const ORDER = ['squeeze', 'mix', 'fill', 'paint', 'finale', 'museum'];

async function film(b, f, name) {
  const F = FORMATS[f], shot = SHOTS[name], out = `${dir}/${f}-${name}`;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const c = await b.newContext({ viewport: { width: F.w, height: F.h }, deviceScaleFactor: F.dsf });
  await c.addInitScript(clock);
  const p = await c.newPage();
  p.on('pageerror', (e) => console.error(f, name, e.message));
  await p.goto('http://127.0.0.1:5188/?nosdk&menu');
  await p.waitForSelector('#loading', { state: 'detached', timeout: 60000 });
  // The film shows play only: no tips and no toasts.
  await p.addStyleTag({ content: '.ps-tip,.ps-coach,.toast,.toasts{visibility:hidden!important}' });
  await shot.prep(p);
  await p.evaluate(() => __clock.on || __clock.start());
  const n = Math.round(shot.s * FPS), done = new Set(), stops = [0.1, 0.2, 0.3, 1.7, 1.9, 3.3, 3.6];
  for (let i = 0; i < n; i++) {
    // A pointer event scripted at time s happens on the first frame at or after s.
    const t = i / FPS, s = stops.find((x) => x <= t + 1e-6 && !done.has(x));
    if (s !== undefined) done.add(s);
    await shot.act(p, s ?? t + 1e-7);
    await p.evaluate((ms) => __clock.step(ms), 1000 / FPS);
    if (i % Number(nth) === 0) await p.screenshot({ path: `${out}/${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 95 });
  }
  await c.close();
  console.log(f, name, n);
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const jobs = Object.keys(FORMATS).filter((f) => !onlyF || onlyF === 'all' || f === onlyF).flatMap((f) => ORDER.filter((s) => !onlyS || onlyS === 'all' || s === onlyS).map((s) => [f, s]));
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await film(b, ...jobs.shift()); }));
  await b.close();
  if (nth !== '1' || (onlyS && onlyS !== 'all')) return;
  for (const [f, F] of Object.entries(FORMATS)) {
    if (onlyF && onlyF !== 'all' && f !== onlyF) continue;
    const [w, h] = F.out.split('x'), X = 0.3, len = [1.3, ...ORDER.map((s) => SHOTS[s].s)];
    const inputs = ['-loop', '1', '-framerate', '30', '-t', '1.3', '-i', `store/cover-${F.cover}.png`, ...ORDER.flatMap((s) => ['-framerate', '30', '-i', `${dir}/${f}-${s}/%04d.jpg`])];
    const g = len.map((_l, i) => `[${i}:v]scale=${w}:${h}:flags=lanczos,setsar=1,fps=30,format=yuv420p,settb=AVTB[v${i}]`);
    let last = 'v0', at = 0;
    for (let i = 1; i < len.length; i++) { at += len[i - 1] - X; g.push(`[${last}][v${i}]xfade=transition=fade:duration=${X}:offset=${at.toFixed(3)}[x${i}]`); last = `x${i}`; }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', g.join(';'), '-map', `[${last}]`, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `store/preview-${f}-${F.out}.mp4`]);
  }
})();
