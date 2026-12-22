/**
 * Measures how many frames each canvas actually draws, at rest and while
 * pouring, in a real browser. Usage (dev server on :5188):
 *   PW_CHROMIUM=/path/to/chromium node tools/measure-perf.cjs [width height]
 * Prints JSON; nothing is estimated.
 */
const { chromium } = require('playwright');
(async () => {
  const w = +(process.argv[2] || 1366), h = +(process.argv[3] || 768);
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto('http://127.0.0.1:5188/?nosdk');
  await p.waitForFunction(() => window.__THREE_GAME_TEST_HOOKS__);
  await p.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setState('active-play'));
  const result = await p.evaluate(async () => {
    const app = window.__THREE_GAME_TEST_HOOKS__.app;
    const lab = app.scene.renderer, art = app.restore.renderer.renderer;
    const gl = lab.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const sample = async (ms) => {
      const l0 = lab.info.render.frame, a0 = art.info.render.frame, f0 = app.scene.frame, t0 = performance.now();
      await new Promise((r) => setTimeout(r, ms));
      const s = (performance.now() - t0) / 1000;
      // rafFps: display frames the lab loop was offered; labFps/artFps: frames actually drawn.
      return { labFps: +((lab.info.render.frame - l0) / s).toFixed(1), artFps: +((art.info.render.frame - a0) / s).toFixed(1), rafFps: +((app.scene.frame - f0) / s).toFixed(1) };
    };
    await new Promise((r) => setTimeout(r, 3500)); // let the lab come to rest
    const rest = await sample(3000);
    // Active: a soak-in animation on the painting while the lab is poked.
    app.restore.renderer.prog[0] = 0;
    const anim = app.restore.renderer.restore(app.group);
    const iv = setInterval(() => app.scene.poke(), 100);
    const active = await sample(1400);
    clearInterval(iv);
    await anim;
    return { gpu, rest, active, dpr: devicePixelRatio, ua: navigator.userAgent };
  });
  console.log(JSON.stringify({ viewport: `${w}x${h}`, ...result }, null, 1));
  await b.close();
})();
