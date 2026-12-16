/* Level 8 bot: cashier PA route, brat tantrum route, ball pit secret, cold-room vent costume. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

async function toOffice(B, log) {
  await B.wait(2500);
  for (const [x, z] of [[14, 9], [14, 13.5], [17, 15.3]]) await B.walkTo(x, z, 0.5, 15000);
  log.push('office ' + JSON.stringify(await P(B)));
  check('part', await flagIs(B, 'part', 8000), log);
}

runRoutes('L08', {
  async pa(B, log) {
    await B.start('L8'); await B.wait(500);
    await B.possess('clara');
    await B.teleport(-11.1, -15.6, 0); await B.wait(300);
    await B.walkTo(-11.1, -15.2, 0.3, 4000); await B.face(-11.1, -14.1);
    log.push('prompt at PA: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('facet moved', await flagIs(B, 'facetMoved'), log);
    check('solution pa', await B.flag('sol:pa'), log);
    await B.teleport(12, 8, 0);
    await toOffice(B, log);
  },
  async tantrum(B, log) {
    await B.start('L8'); await B.wait(500);
    await B.possess('pip');
    await B.teleport(12, 7, 0); await B.wait(300);
    await B.walkTo(13, 8.5, 0.4, 6000);
    await B.press('ability', 300);
    check('facet moved', await flagIs(B, 'facetMoved', 10000), log);
    check('solution tantrum', await B.flag('sol:tantrum'), log);
    await toOffice(B, log);
  },
  async secret(B, log) {
    await B.start('L8'); await B.wait(500);
    await B.possess('pip');
    await B.teleport(12.5, -6, Math.PI / 2); await B.wait(300);
    await B.walkTo(13.5, -6, 0.3, 5000); await B.face(17, -6);
    log.push('prompt at pit: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('ball pit', await flagIs(B, 'ballPit', 10000), log);
    await B.walkTo(14.2, -5.2, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
    await B.press('exit', 2500);
    await B.teleport(-17, 10, 0); await B.wait(300);
    await B.walkTo(-17, 13.5, 0.4, 8000); await B.walkTo(-15, 17.5, 0.4, 8000);
    log.push('cold room ' + JSON.stringify(await P(B)) + ' costume ' + (await B.ev(() => !!window.__SHELL__.game.objects.find((x) => x.id === 'costume-L8')?.done)));
  },
});
