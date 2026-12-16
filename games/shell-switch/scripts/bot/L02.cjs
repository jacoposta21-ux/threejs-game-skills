const { runRoutes, check } = require('./lib.cjs');
runRoutes('L02', {
  async bouquet(B, log) {
    await B.start('L2'); await B.wait(500);
    await B.possess('rosa');
    check('is bride', (await B.host()) === 'bride', log);
    await B.walkTo(0, 3.5, 0.5); await B.face(0, 9.2);
    await B.press('ability', 2500);
    check('prim moved', await B.until(() => window.__SHELL__.game.flag('primMoved'), null, 6000), log);
    check('solution bouquet', await B.flag('sol:bouquet'), log);
    await B.wait(2500);
    await B.walkTo(0, 12, 0.6); await B.walkTo(0, 14.2, 0.4, 5000);
    check('part', await B.until(() => window.__SHELL__.game.flag('part'), null, 4000), log);
    log.push('pos ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
  },
  async conga(B, log) {
    await B.start('L2'); await B.wait(500);
    await B.possess('tano');
    check('is uncle', (await B.host()) === 'uncle', log);
    await B.walkTo(-4, 4, 0.8); await B.walkTo(-0.5, 6.5, 0.6);
    await B.press('ability', 500);
    await B.walkTo(-1.5, 7.5, 0.5, 3000);
    check('prim moved', await B.until(() => window.__SHELL__.game.flag('primMoved'), null, 6000), log);
    check('solution conga', await B.flag('sol:conga'), log);
  },
  async secret(B, log) {
    await B.start('L2'); await B.wait(500);
    await B.possess('bun');
    await B.walkTo(-14, -6, 0.8); await B.walkTo(-12, -2.1, 0.4); await B.face(-12, 0);
    log.push('prompt at cake: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 2000);
    check('cake cut', await B.until(() => window.__SHELL__.game.flag('cakeCut'), null, 9000), log);
    await B.walkTo(-12, -1.6, 0.3, 3000);
    check('secret star', await B.until(() => window.__SHELL__.game.flag('secret'), null, 3000), log);
  },
  async bride_door(B, log) {
    await B.start('L2'); await B.wait(500);
    await B.possess('rosa');
    await B.walkTo(8, -2, 0.8); await B.walkTo(11, -6, 0.5); await B.face(12, -6);
    log.push('prompt at tent: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 1500);
    check('tent open', await B.until(() => window.__SHELL__.game.flag('door:bridal'), null, 9000), log);
    await B.walkTo(15.6, -4.6, 0.4, 6000);
    check('costume', await B.flag('costumeBox'), log);
  },
});
