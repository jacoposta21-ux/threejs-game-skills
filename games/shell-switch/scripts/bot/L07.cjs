/* Level 7 bot: mascot dance route, referee red-card route, kick-off + wave secret, bus costume. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

async function toCentre(B, log) {
  await B.walkTo(0, -12, 0.6, 15000);
  await B.walkTo(0, -6, 0.6, 15000);
  await B.walkTo(0, 2.6, 0.5, 20000);
  log.push('at centre ' + JSON.stringify(await P(B)));
  check('part', await flagIs(B, 'part', 8000), log);
}

runRoutes('L07', {
  async mascot(B, log) {
    await B.start('L7'); await B.wait(500);
    await B.possess('rocco');
    await B.teleport(0, -13, 0); await B.wait(300);
    await B.walkTo(0, -10.2, 0.4, 10000); await B.face(0, -8.4);
    await B.press('ability', 6000);
    check('tank moved', await flagIs(B, 'tankMoved', 10000), log);
    check('solution mascot', await B.flag('sol:mascot'), log);
    await B.wait(1500);
    await toCentre(B, log);
  },
  async ref(B, log) {
    await B.start('L7'); await B.wait(500);
    await B.possess('ref');
    await B.teleport(0, -13, 0); await B.wait(300);
    await B.walkTo(0, -10.2, 0.4, 10000); await B.face(0, -8.4);
    log.push('prompt at tank: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('tank moved', await flagIs(B, 'tankMoved', 10000), log);
    check('solution ref', await B.flag('sol:ref'), log);
    await B.wait(2500);
    await toCentre(B, log);
  },
  async secret(B, log) {
    await B.start('L7'); await B.wait(500);
    await B.possess('ref');
    await B.teleport(-3.4, -14.4, 0); await B.wait(300);
    await B.walkTo(-3.4, -13.9, 0.3, 5000); await B.face(-3.4, -12.6);
    log.push('prompt at kickoff: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('kickoff', await flagIs(B, 'kickoff'), log);
    await B.possess('rocco');
    await B.teleport(5, -14.6, 0); await B.wait(300);
    await B.walkTo(5, -14.3, 0.3, 4000); await B.face(5, -12.8);
    log.push('prompt at podium: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('wave', await flagIs(B, 'wave', 12000), log);
    await B.walkTo(5, -13.2, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
    await B.teleport(12.2, -18, 0); await B.wait(300);
    await B.walkTo(12.2, -15.5, 0.4, 6000); await B.walkTo(18, -13.8, 0.4, 10000);
    log.push('bus ' + JSON.stringify(await P(B)) + ' costume ' + (await B.ev(() => !!window.__SHELL__.game.objects.find((x) => x.id === 'costume-L7')?.done)));
  },
});
