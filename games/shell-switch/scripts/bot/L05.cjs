/* Level 5 bot: pigeon flutter route, gardener + beanstalk route, dog dig secret. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

/** Fly toward (x,z) flapping until standing at height >= y. */
async function flyTo(B, x, y, z, ms = 22000) {
  const t0 = Date.now();
  await B.ev(() => window.__SHELL__.key('KeyW', true));
  let lastFlap = 0;
  while (Date.now() - t0 < ms) {
    const s = await B.ev(([x, z]) => { const g = window.__SHELL__.game; const c = g.controlled; const d = Math.hypot(c.pos.x - x, c.pos.z - z); if (d > 0.35) window.__SHELL__.lookAt(x, z); return { y: c.pos.y, g: c.grounded, d }; }, [x, z]);
    if (s.g && s.y >= y - 0.15 && s.d < 1.2) break;
    if (s.d < 0.5 || s.y < y - 0.3) await B.ev(() => window.__SHELL__.key('KeyW', false));
    else await B.ev(() => window.__SHELL__.key('KeyW', true));
    if (s.y < y + (s.d < 0.8 ? -0.2 : 0.5) && Date.now() - lastFlap > 350) { await B.ev(() => window.__SHELL__.press('ability')); lastFlap = Date.now(); }
    await B.wait(70);
  }
  await B.ev(() => window.__SHELL__.key('KeyW', false));
  await B.wait(300);
}

runRoutes('L05', {
  async pigeon(B, log) {
    await B.start('L5'); await B.wait(500);
    await B.possess('gregory');
    check('is pigeon', (await B.host()) === 'pigeon', log);
    await B.teleport(3.4, 7.2, 0); await B.wait(300);
    for (const [x, y, z] of [[2.4, 2.7, 10.4], [-2.4, 5.2, 9.9], [-3.1, 7.7, 13.6], [-0.6, 10.2, 12.4]]) {
      await flyTo(B, x, y, z);
      log.push(`branch ${y}: ${JSON.stringify(await P(B))}`);
    }
    check('way up', await B.flag('wayUp'), log);
    await B.walkTo(0.9, 11.1, 0.3, 5000);
    check('part', await flagIs(B, 'part'), log);
    check('solution pigeon', await B.flag('sol:pigeon'), log);
  },
  async vine(B, log) {
    await B.start('L5'); await B.wait(500);
    await B.possess('fern');
    await B.teleport(-1.4, 3.5, 0); await B.wait(300);
    const hz = await B.npc('hazel');
    await B.walkTo(hz[0], hz[1] - 1.6, 0.4, 15000); await B.face(hz[0], hz[1]);
    log.push('prompt at hazel: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('hazel moved', await flagIs(B, 'hazelMoved', 10000), log);
    await B.walkTo(0, 6.6, 0.4, 15000); await B.face(0, 9);
    log.push('prompt at bed: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('vine grown', await flagIs(B, 'vineGrown', 10000), log);
    await B.wait(1500);
    await B.walkTo(0, 8.4, 0.4, 10000); await B.face(0, 12);
    log.push('prompt at vine: ' + JSON.stringify(await B.prompts()));
    await B.press('interact', 300);
    check('climbed', await flagIs(B, 'climbedVine', 10000), log);
    await B.wait(500);
    log.push('top: ' + JSON.stringify(await P(B)));
    await B.walkTo(0.9, 11.1, 0.3, 6000);
    check('part', await flagIs(B, 'part'), log);
    check('solution vine', await B.flag('sol:vine'), log);
  },
  async secret(B, log) {
    await B.start('L5'); await B.wait(500);
    await B.possess('biscotto');
    await B.teleport(-12, -1, Math.PI); await B.wait(300);
    await B.walkTo(-15.4, -2.1, 0.4, 15000); await B.face(-15.4, -2.6);
    log.push('prompt at mound: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('dug', await flagIs(B, 'dugTin', 10000), log);
    await B.walkTo(-15.4, -2.6, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
    await B.teleport(15, -4.5, Math.PI); await B.wait(300);
    for (const [x, z] of [[15, -6.5], [15, -8], [19, -8], [19, -10.1], [16.5, -10.1], [16, -12.6]]) await B.walkTo(x, z, 0.5, 8000);
    log.push('maze end ' + JSON.stringify(await P(B)) + ' costume ' + (await B.ev(() => { const o = window.__SHELL__.game.objects.find((x) => x.id === 'costume-L5'); return !!o?.done; })));
  },
});
