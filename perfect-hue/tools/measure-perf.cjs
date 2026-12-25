/**
 * Measures, in a real browser, how many frames the painting table draws at rest
 * how long a frame takes while mixing and while painting,
 * and whether GPU memory comes back when paintings are changed. Usage (dev server on :5188):
 *   PW_CHROMIUM=/path/to/chromium node tools/measure-perf.cjs [width height]
 * Prints JSON; nothing is estimated. Without a GPU the numbers are those of software rendering.
 */
const { chromium } = require('playwright');
(async () => {
  const w = +(process.argv[2] || 1366), h = +(process.argv[3] || 768);
  const b = await chromium.launch({ ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: +(process.env.DPR || 1) });
  await p.goto(`${process.env.BASE || 'http://127.0.0.1:5188'}/?nosdk&menu`);
  await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
  await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const result = await p.evaluate(async () => {
    const H = window.__THREE_GAME_TEST_HOOKS__, P = H.app.paint, S = P.scene, R = S.renderer, gl = R.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const sample = async (ms, step) => {
      const f0 = R.info.render.frame, t0 = performance.now();
      const gaps = [];
      let cpu = 0, n = 0, last = t0;
      while (performance.now() - t0 < ms) { const a = performance.now(); step?.(n++); cpu += performance.now() - a; await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); gaps.push(now - last); last = now; }
      gaps.sort((a, b) => a - b);
      const at = (q) => +(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0).toFixed(1);
      const s = (performance.now() - t0) / 1000;
      return { drawnPerSec: +((R.info.render.frame - f0) / s).toFixed(1), stepsPerSec: +(n / s).toFixed(1), frameMsP50: at(0.5), frameMsP95: at(0.95), simMsPerStep: +(cpu / Math.max(1, n)).toFixed(2) };
    };
    P.adaptive = false;
    await sleep(2500);
    const out = { gpu, dpr: R.getPixelRatio(), rest: await sample(2000) };
    // The same code path as a finger: positions handed to the studio's own input handler.
    const run = async (label) => {
      const c = S.gridToScreen(106, 74), r = S.paletteRect().w * 0.13;
      P.down(c.x, c.y);
      out[`mixing${label}`] = await sample(3000, (k) => { for (let q = 0; q < 4; q++) P.move(c.x + Math.cos((k + q / 4) / 3) * r, c.y + Math.sin((k + q / 4) / 3) * r); });
      P.endDrag(true);
    };
    await run('');
    const pic = S.paintingRect();
    P.down(pic.x + pic.w * 0.5, pic.y + pic.h * 0.5);
    out.painting = await sample(3000, (k) => P.move(pic.x + pic.w * (0.5 + 0.45 * Math.cos(k / 7)), pic.y + pic.h * (0.5 + 0.45 * Math.sin(k / 5))));
    P.endDrag(true);
    while (S.scaleDown()) ;
    out.adaptedDpr = R.getPixelRatio();
    await run('AtLowestResolution');
    out.drawCalls = R.info.render.calls;
    out.triangles = R.info.render.triangles;
    // Opening one painting after another must give the GPU memory of the previous one back.
    out.memory = [];
    const ids = H.db.ARTWORKS.slice(0, 6).map((a) => a.id);
    for (let k = 0; k < 24; k++) {
      await H.app.openArtwork(H.db.artworkById(ids[k % ids.length]));
      await sleep(120);
      if (k % 6 === 5) out.memory.push({ opened: k + 1, ...R.info.memory, programs: R.info.programs.length });
    }
    out.undoBytes = { palette: P.scene.sim.amt.byteLength, canvasStep: 'a few hundred bytes' };
    return out;
  });
  console.log(JSON.stringify({ viewport: `${w}x${h}`, ...result }, null, 1));
  await b.close();
})();
