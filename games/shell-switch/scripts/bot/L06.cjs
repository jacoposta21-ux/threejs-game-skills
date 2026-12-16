/* Level 6 bot: director "CUT!" route, stuntman collapse route, singer secret, roof costume. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

async function enterStage(B, log) {
  await B.teleport(0, -1, 0); await B.wait(300);
  await B.walkTo(0, 0.6, 0.4, 10000); await B.face(0, 3);
  log.push('prompt at stage door: ' + JSON.stringify(await B.prompts()));
  await B.press('ability', 300);
  check('stage door', await flagIs(B, 'door:stage'), log);
  await B.walkTo(0, 5, 0.6, 12000);
}

async function grabPart(B, log) {
  await B.walkTo(3.4, 13.2, 0.5, 15000); await B.face(4.5, 15.6);
  await B.press('jump', 400);
  await B.walkTo(3.9, 14.9, 0.4, 6000);
  log.push('near table ' + JSON.stringify(await P(B)));
  check('part', await flagIs(B, 'part', 8000), log);
}

runRoutes('L06', {
  async cut(B, log) {
    await B.start('L6'); await B.wait(500);
    await B.possess('vera');
    await enterStage(B, log);
    await B.walkTo(-3.9, 6.0, 0.4, 12000); await B.face(-5, 7);
    log.push('prompt at chair: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('prop free', await flagIs(B, 'propFree'), log);
    check('solution cut', await B.flag('sol:cut'), log);
    await grabPart(B, log);
  },
  async stunt(B, log) {
    await B.start('L6'); await B.wait(500);
    await B.possess('dash');
    await enterStage(B, log);
    await B.walkTo(7.8, 4.8, 0.4, 12000); await B.face(8, 7);
    log.push('prompt at tower: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('collapsed', await flagIs(B, 'setCollapsed'), log);
    check('solution stunt', await B.flag('sol:stunt'), log);
    await B.wait(800);
    log.push('after stunt ' + JSON.stringify(await P(B)));
    await B.walkTo(4.0, 15.0, 0.4, 8000);
    check('part', await flagIs(B, 'part', 8000), log);
  },
  async secret(B, log) {
    await B.start('L6'); await B.wait(500);
    await B.possess('velvet');
    await B.teleport(-15, 10, 0); await B.wait(300);
    await B.walkTo(-15, 12.2, 0.4, 8000); await B.press('jump', 300); await B.walkTo(-15, 14.6, 0.4, 8000); await B.face(-15, 16);
    log.push('prompt at number: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('big number', await flagIs(B, 'bigNumber', 12000), log);
    await B.walkTo(-15, 14.4, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
    // Costume on the catering truck roof via the crates.
    await B.press('exit', 2500);
    await B.teleport(17.2, -7.4, -Math.PI / 2); await B.wait(300);
    await B.walkTo(16.4, -7.4, 0.3, 5000);
    await B.press('jump', 600); await B.walkTo(15.4, -7.4, 0.3, 3000);
    log.push('on crate ' + JSON.stringify(await P(B)));
    await B.press('jump', 150); await B.ev(() => window.__SHELL__.key('KeyW', true)); await B.wait(900); await B.ev(() => window.__SHELL__.key('KeyW', false));
    await B.walkTo(13.5, -7, 0.4, 4000);
    log.push('roof ' + JSON.stringify(await P(B)) + ' costume ' + (await B.ev(() => !!window.__SHELL__.game.objects.find((x) => x.id === 'costume-L6')?.done)));
  },
});
