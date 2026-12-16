/* Level 9 bot: generators route, wheel + relay route (two hosts), teleporter secret, wheel-room costume. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

async function intoChamber(B, log) {
  check('chamber open', await flagIs(B, 'door:chamber', 8000), log);
  await B.wait(1200);
  await B.walkTo(0, 8, 0.6, 15000); await B.walkTo(0, 12.6, 0.4, 15000);
  log.push('chamber ' + JSON.stringify(await P(B)));
  check('part', await flagIs(B, 'part', 8000), log);
}

async function zapGens(B, log) {
  for (const z of [-5, 5]) {
    await B.teleport(-13.5, z, -Math.PI / 2); await B.wait(300);
    await B.walkTo(-14.4, z, 0.3, 5000); await B.face(-17, z);
    log.push(`prompt at gen ${z}: ` + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check(`gen ${z}`, await flagIs(B, z < 0 ? 'gen1' : 'gen2'), log);
  }
}

runRoutes('L09', {
  async zap(B, log) {
    await B.start('L9'); await B.wait(500);
    await B.possess('volta');
    await zapGens(B, log);
    check('solution zap', await flagIs(B, 'sol:zap', 4000), log);
    await B.teleport(0, 4, 0);
    await intoChamber(B, log);
  },
  async wheel(B, log) {
    await B.start('L9'); await B.wait(500);
    await B.possess('pancake');
    check('is guinea', (await B.host()) === 'guinea', log);
    await B.teleport(15, -8.5, 0); await B.wait(300);
    await B.walkTo(15, -5.4, 0.4, 10000); await B.walkTo(15, -1, 0.4, 10000); await B.walkTo(15, 1.2, 0.4, 8000);
    log.push('through tube ' + JSON.stringify(await P(B)));
    await B.walkTo(16.4, 4, 0.3, 8000); await B.face(18, 4);
    log.push('prompt at wheel: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('wheel', await flagIs(B, 'wheel', 10000), log);
    await B.walkTo(20.4, 6.6, 0.3, 6000);
    log.push('costume ' + (await B.ev(() => !!window.__SHELL__.game.objects.find((x) => x.id === 'costume-L9')?.done)));
    await B.possess('bolt');
    check('is robot', (await B.host()) === 'robot', log);
    await B.teleport(6.5, 2, 0); await B.wait(300);
    await B.walkTo(6.5, 6, 0.4, 15000);
    check('relay', await flagIs(B, 'relay', 6000), log);
    await B.press('exit', 2500);
    check('solution wheel', await flagIs(B, 'sol:wheel', 4000), log);
    await intoChamber(B, log);
  },
  async secret(B, log) {
    await B.start('L9'); await B.wait(500);
    await B.possess('volta');
    await zapGens(B, log);
    await B.teleport(-15, 9.5, 0); await B.wait(300);
    await B.walkTo(-15, 11.3, 0.3, 5000); await B.face(-15, 14);
    log.push('prompt at tp: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('teleported', await flagIs(B, 'teleported', 10000), log);
    await B.walkTo(-15, 13.4, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
  },
});
