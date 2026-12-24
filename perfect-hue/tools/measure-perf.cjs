/**
 * Measures, in a real browser, how many frames the painting table draws at rest
 * and how long a frame takes while mixing and while painting. Usage (dev server on :5188):
 *   PW_CHROMIUM=/path/to/chromium node tools/measure-perf.cjs [width height]
 * Prints JSON; nothing is estimated. Without a GPU the numbers are those of software rendering.
 */
const { chromium } = require('playwright');
(async () => {
  const w = +(process.argv[2] || 1366), h = +(process.argv[3] || 768);
  const b = await chromium.launch({ ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto('http://127.0.0.1:5188/?nosdk&menu');
  await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
  await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const result = await p.evaluate(async () => {
    const H = window.__THREE_GAME_TEST_HOOKS__, P = H.app.paint, S = P.scene, R = S.renderer, gl = R.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const sample = async (ms, step) => {
      const f0 = R.info.render.frame, t0 = performance.now();
      let cpu = 0, n = 0;
      while (performance.now() - t0 < ms) { const a = performance.now(); step?.(n++); cpu += performance.now() - a; await new Promise((r) => requestAnimationFrame(r)); }
      const s = (performance.now() - t0) / 1000;
      return { drawnPerSec: +((R.info.render.frame - f0) / s).toFixed(1), stepsPerSec: +(n / s).toFixed(1), simMsPerStep: +(cpu / Math.max(1, n)).toFixed(2) };
    };
    P.adaptive = false;
    await sleep(2500);
    const out = { gpu, dpr: R.getPixelRatio(), rest: await sample(2000) };
    const run = async (label) => {
      P.select('knife');
      S.sim.bladeDown(80, 46);
      out[`mixing${label}`] = await sample(3000, (k) => { for (let q = 0; q < 4; q++) S.sim.bladeMove(99 + Math.cos((k + q / 4) / 4) * 22, 45 + Math.sin((k + q / 4) / 4) * 11); S.setHand('knife', S.gridToWorld(99, 45)); });
      S.sim.bladeUp();
    };
    await run('');
    const at = P.regionPoint(3);
    P.select('brush');
    S.setFocus('paint');
    await sleep(900);
    P.layer.beginStroke(at.u, at.v, [0.2, 0.5, 0.8], true, 0.03);
    out.painting = await sample(3000, (k) => { P.layer.strokeTo(at.u + Math.cos(k / 5) * 0.05, at.v + Math.sin(k / 5) * 0.05, 0.03, 1); S.setHand('brush', S.paintingToWorld(at.u, at.v)); });
    P.layer.endStroke();
    S.setFocus('mix');
    await sleep(900);
    while (S.scaleDown()) ;
    out.adaptedDpr = R.getPixelRatio();
    await run('AtLowestResolution');
    out.drawCalls = R.info.render.calls;
    out.triangles = R.info.render.triangles;
    return out;
  });
  console.log(JSON.stringify({ viewport: `${w}x${h}`, ...result }, null, 1));
  await b.close();
})();
