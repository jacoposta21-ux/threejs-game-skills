/* Level 10 bot: decree route (song lures Gertie, mayor decrees), lockpick route, desk secret, launch + ending. */
const { runRoutes, check } = require('./lib.cjs');
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);
const P = (B) => B.pos().then((p) => p.map((v) => +v.toFixed(2)));

async function treasuryAndLaunch(B, log, from) {
  if (from === 'front') { await B.walkTo(0, 12, 0.6, 15000); }
  else { await B.walkTo(9, 17, 0.6, 15000); await B.walkTo(3, 15, 0.6, 15000); }
  await B.walkTo(0, 16.8, 0.4, 15000);
  log.push('treasury ' + JSON.stringify(await P(B)));
  check('part', await flagIs(B, 'part', 8000), log);
  await B.teleport(0, -11.8, Math.PI); await B.wait(400);
  await B.face(0, -15);
  log.push('prompt at saucer: ' + JSON.stringify(await B.prompts()));
  await B.press('interact', 600);
  check('launched', await flagIs(B, 'saucerFixed', 6000), log);
  check('ending or results', await B.until(() => ['ending', 'results'].includes(window.__SHELL__.game.menus.screen), null, 25000), log);
}

runRoutes('L10', {
  async decree(B, log) {
    await B.start('L10'); await B.wait(500);
    await B.possess('velvet');
    await B.teleport(-6.5, 0, -Math.PI / 2); await B.wait(300);
    await B.walkTo(-7.6, 0, 0.4, 6000);
    await B.press('ability', 5000);
    check('gertie moved', await flagIs(B, 'gertieMoved', 12000), log);
    await B.press('ability', 300);
    await B.possess('bumbleton');
    check('is mayor', (await B.host()) === 'mayor', log);
    await B.teleport(0, 6.4, 0); await B.wait(300);
    await B.walkTo(0, 7.8, 0.3, 5000); await B.face(0, 9);
    log.push('prompt at front: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('front door', await flagIs(B, 'door:front'), log);
    check('solution decree', await B.flag('sol:decree'), log);
    // secret on the way: sign Glim Day
    await B.walkTo(0, 12, 0.6, 10000); await B.walkTo(-8, 14.6, 0.4, 15000); await B.face(-8, 17);
    log.push('prompt at desk: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('glim day', await flagIs(B, 'glimDay', 10000), log);
    await B.walkTo(-8.6, 15.4, 0.3, 5000);
    check('secret star', await flagIs(B, 'secret'), log);
    await B.walkTo(-10.4, 20.2, 0.4, 8000);
    log.push('costume ' + (await B.ev(() => !!window.__SHELL__.game.objects.find((x) => x.id === 'costume-L10')?.done)));
    await treasuryAndLaunch(B, log, 'front');
  },
  async lockpick(B, log) {
    await B.start('L10'); await B.wait(500);
    await B.possess('slink');
    await B.teleport(14, 12, 0); await B.wait(300);
    await B.walkTo(13.4, 17, 0.3, 8000); await B.face(12, 17);
    log.push('prompt at back: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('back door', await flagIs(B, 'door:back', 12000), log);
    check('solution lockpick', await B.flag('sol:lockpick'), log);
    await B.wait(800);
    await treasuryAndLaunch(B, log, 'back');
  },
});
