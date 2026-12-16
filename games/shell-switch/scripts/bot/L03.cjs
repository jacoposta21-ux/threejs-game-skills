const { runRoutes, check } = require('./lib.cjs');
runRoutes('L03', {
  async clown(B, log) {
    await B.start('L3'); await B.wait(500);
    await B.possess('noodle');
    await B.walkTo(0, -8, 0.8); await B.walkTo(1, 0, 0.8); await B.walkTo(4, 7, 0.5); await B.face(5, 9.8);
    await B.press('ability', 4000);
    check('moose moved', await B.until(() => window.__SHELL__.game.flag('mooseMoved'), null, 6000), log);
    check('solution clown', await B.flag('sol:clown'), log);
    await B.wait(2500);
    await B.walkTo(5, 10.6, 0.4, 20000); await B.face(5, 12);
    log.push('prompt at ladder: ' + JSON.stringify(await B.prompts()) + ' pos ' + JSON.stringify(await B.pos()));
    await B.press('interact', 1800);
    check('up top', await B.until(() => window.__SHELL__.game.flag('upTop'), null, 8000), log);
    check('part', await B.until(() => window.__SHELL__.game.flag('part'), null, 4000), log);
  },
  async lion(B, log) {
    await B.start('L3'); await B.wait(500);
    await B.possess('bruno');
    await B.walkTo(-13, -8.2, 0.4); await B.face(-13, -10);
    log.push('prompt at cage: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('cage open', await B.until(() => window.__SHELL__.game.flag('door:cage'), null, 8000), log);
    await B.possess('tibbles');
    check('is lion', (await B.host()) === 'lion', log);
    await B.walkTo(-13, -7, 0.6); await B.walkTo(0, -6, 0.8); await B.walkTo(1, 0, 0.8); await B.walkTo(4, 6.5, 0.5); await B.face(5, 9.8);
    await B.press('ability', 2000);
    check('moose moved', await B.until(() => window.__SHELL__.game.flag('mooseMoved'), null, 6000), log);
    check('solution lion', await B.flag('sol:lion'), log);
  },
  async secret(B, log) {
    await B.start('L3'); await B.wait(500);
    await B.possess('bruno');
    await B.walkTo(-13, -8.2, 0.4); await B.face(-13, -10);
    await B.press('ability', 300);
    await B.until(() => window.__SHELL__.game.flag('door:cage'), null, 8000);
    await B.possess('tibbles');
    await B.walkTo(-13, -7, 0.6); await B.walkTo(-2, -4, 0.8); await B.walkTo(-4, -0.4, 0.5); await B.face(-4, 2);
    log.push('prompt at cannon: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 3500); await B.press('ability', 3500);
    check('aimed', await B.until(() => window.__SHELL__.game.flag('cannonAimed'), null, 8000), log);
    await B.walkTo(-9, -4, 0.8, 20000);
    await B.press('exit', 2500);
    await B.walkTo(-1.5, -2, 0.6, 20000); await B.walkTo(-2.6, 0.3, 0.5, 20000); await B.face(-4, 2);
    log.push('prompt cannon glim: ' + JSON.stringify(await B.prompts()));
    await B.press('interact', 8000);
    log.push('after launch ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
    check('secret star', await B.until(() => window.__SHELL__.game.flag('secret'), null, 4000), log);
  },
});
