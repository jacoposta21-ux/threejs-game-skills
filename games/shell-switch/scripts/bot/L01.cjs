/* Level 1 bot: route A (Ugo + turnstiles) and route B (vent + staff door), secret star. */
const { launch, bot, check } = require('./lib.cjs');
const OUT = process.env.OUT || '/tmp';

async function routeA(B, log) {
  await B.start('L1');
  await B.wait(600);
  const br = await B.npc('brick');
  await B.walkTo(br[0] + 1.2, br[1], 1.0);
  log.push('prompt near brick: ' + JSON.stringify(await B.prompts()));
  await B.press('interact', 1600);
  check('possessed Brick', (await B.host()) === 'strongman', log);
  await B.walkTo(0, 47.4, 0.5);
  await B.ev(() => window.__SHELL__.lookAt(0, 46));
  log.push('prompt at trunk: ' + JSON.stringify(await B.prompts()));
  await B.press('ability', 1200);
  await B.walkTo(5, 50, 0.8);
  await B.press('ability', 1200);
  check('trunk moved', await B.flag('trunkMoved'), log);
  await B.press('exit', 900);
  check('back as Glim', (await B.host()) === 'alien', log);
  // Sneak around Ugo from behind.
  await B.walkTo(0, 45.5, 0.5);
  await B.walkTo(-6, 40, 0.8);
  let ok = false;
  for (let i = 0; i < 6 && !ok; i += 1) {
    const u = await B.npc('ugo');
    // Stand behind Ugo (opposite to where he faces).
    const bx = u[0] - Math.sin(u[2]) * 1.4;
    const bz = u[1] - Math.cos(u[2]) * 1.4;
    await B.walkTo(bx, bz, 0.5, 6000);
    await B.ev(([x, z]) => window.__SHELL__.lookAt(x, z), [u[0], u[1]]);
    log.push('prompt at ugo: ' + JSON.stringify(await B.prompts()));
    await B.press('interact', 1700);
    ok = (await B.host()) === 'inspector';
  }
  check('possessed Ugo', ok, log);
  await B.walkTo(0, 32.4, 0.6);
  await B.ev(() => window.__SHELL__.lookAt(0, 30));
  log.push('prompt at turnstile: ' + JSON.stringify(await B.prompts()));
  await B.press('ability', 200);
  await B.press('interact', 2000);
  check('turnstile open', await B.until(() => window.__SHELL__.game.flag('door:turnstile'), null, 9000), log);
  await B.walkTo(0, 27, 0.8);
  check('outside', await B.flag('outside'), log);
  await B.press('exit', 900);
  await B.walkTo(0, 25.6, 0.4);
  // Hop onto the rim, then onto the spout.
  for (let i = 0; i < 4 && !(await B.flag('part')); i += 1) {
    await B.ev(() => window.__SHELL__.lookAt(0, 22));
    await B.ev(() => { window.__SHELL__.key('KeyW', true); window.__SHELL__.press('jump'); });
    await B.wait(450);
    await B.ev(() => window.__SHELL__.press('jump'));
    await B.wait(700);
    await B.ev(() => window.__SHELL__.key('KeyW', false));
    await B.wait(300);
    log.push('fountain attempt pos ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
  }
  check('part collected', await B.flag('part'), log);
  check('results screen', await B.until(() => window.__SHELL__.game.state === 'results', null, 6000), log);
}

async function routeB(B, log) {
  await B.start('L1');
  await B.wait(600);
  await B.ev(() => window.__SHELL__.possess('brick'));
  await B.wait(800);
  await B.walkTo(0, 47.4, 0.5);
  await B.ev(() => window.__SHELL__.lookAt(0, 46));
  await B.press('ability', 1200);
  await B.walkTo(-5, 50, 0.8);
  await B.press('ability', 1200);
  await B.press('exit', 900);
  await B.walkTo(0, 45.5, 0.5);
  await B.walkTo(-7.5, 36.5, 0.6);
  await B.walkTo(-7.6, 33.35, 0.4);
  log.push('prompt at vent: ' + JSON.stringify(await B.prompts()));
  await B.walkTo(-11, 33.3, 0.5, 6000);
  log.push('in booth pos ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
  await B.walkTo(-12, 32.1, 0.4, 4000);
  await B.ev(() => window.__SHELL__.lookAt(-12, 30));
  log.push('prompt at staff door: ' + JSON.stringify(await B.prompts()));
  await B.press('interact', 1500);
  check('staff door open', await B.flag('door:staffdoor'), log);
  await B.walkTo(-12, 28, 0.8);
  check('outside via staff door', await B.flag('outside'), log);
}

async function secret(B, log) {
  await B.start('L1');
  await B.wait(600);
  await B.ev(() => window.__SHELL__.possess('pina'));
  await B.wait(800);
  await B.walkTo(13, 43, 0.8);
  await B.ev(() => window.__SHELL__.lookAt(13, 41.4));
  await B.press('ability', 2500);
  check('gertie on break', await B.until(() => window.__SHELL__.game.flag('gertieBreak'), null, 6000), log);
  await B.ev(() => window.__SHELL__.possess('brick'));
  await B.wait(800);
  await B.walkTo(0, 47.4, 0.5);
  await B.ev(() => window.__SHELL__.lookAt(0, 46));
  await B.press('ability', 1200);
  await B.walkTo(3, 50, 0.8);
  await B.press('ability', 1200);
  await B.walkTo(9, 50.7, 0.5);
  await B.ev(() => window.__SHELL__.lookAt(9, 52));
  log.push('prompt at crate: ' + JSON.stringify(await B.prompts()));
  await B.press('ability', 1200);
  await B.walkTo(0, 47.5, 0.6);
  await B.walkTo(0, 44, 0.6);
  await B.walkTo(13, 41.0, 0.4);
  await B.ev(() => window.__SHELL__.lookAt(13, 39));
  await B.press('ability', 1500);
  check('step crate on plate', await B.flag('stepPlaced'), log);
  await B.press('exit', 900);
  await B.walkTo(13, 41.2, 0.4);
  for (let i = 0; i < 4 && !(await B.flag('secret')); i += 1) {
    await B.ev(() => window.__SHELL__.lookAt(13, 37.5));
    await B.ev(() => { window.__SHELL__.key('KeyW', true); window.__SHELL__.press('jump'); });
    await B.wait(500);
    await B.ev(() => window.__SHELL__.press('jump'));
    await B.wait(900);
    await B.ev(() => window.__SHELL__.key('KeyW', false));
    await B.wait(300);
    log.push('newsstand attempt pos ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
  }
  check('secret star', await B.flag('secret'), log);
}

(async () => {
  const { browser, page, errors } = await launch();
  const B = bot(page);
  const log = []; const _p = log.push.bind(log); log.push = (...a) => { a.forEach((x) => console.log(x)); return _p(...a); };
  for (const [name, fn] of [['A', routeA], ['B', routeB], ['secret', secret]]) {
    if (process.argv[2] && process.argv[2] !== name) continue;
    log.push(`--- route ${name}`);
    try { await fn(B, log); } catch (e) { log.push('ERROR ' + e.message); }
    await B.shot(`${OUT}/L01-${name}.png`);
  }

  console.log(errors.slice(0, 10).join('\n') || 'no page errors');
  await browser.close();
})();
