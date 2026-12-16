/* Level 4 bot: keys route (Otto opens security room), ghost route (through the bars), secret (Slink picks the curator door), mummy costume. */
const { runRoutes, check } = require('./lib.cjs');
const F = (f) => () => window.__SHELL__.game.flag(f);
const flagIs = (B, f, ms = 9000) => B.until(new Function(`return window.__SHELL__.game.flag(${JSON.stringify(f)})`), null, ms);

async function pullLeverAndGrabPart(B, log) {
  await B.walkTo(12, 1.6, 0.4, 20000); await B.face(12, 2.8);
  log.push('prompt at lever: ' + JSON.stringify(await B.prompts()));
  await B.press('interact', 300);
  check('lasers off', await flagIs(B, 'lasersOff'), log);
}

runRoutes('L04', {
  async keys(B, log) {
    await B.start('L4'); await B.wait(500);
    await B.possess('otto');
    await B.teleport(5.5, 0, Math.PI / 2); await B.wait(300);
    await B.walkTo(6.8, 0, 0.4, 20000); await B.face(8, 0);
    log.push('prompt at sec door: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('door open', await flagIs(B, 'door:secdoor'), log);
    await B.walkTo(10, 0, 0.6, 20000);
    await pullLeverAndGrabPart(B, log);
    check('solution keys', await B.flag('sol:keys'), log);
    for (const [x, z] of [[10, 0], [6, 0], [6, -6], [12, -6], [12, -10], [0, -10], [0, -4], [0, 3]]) { const ok = await B.walkTo(x, z, 0.8, 30000); log.push(`wp ${x},${z} ok=${ok} at ${JSON.stringify((await B.pos()).map((v) => +v.toFixed(1)))} caught=${await B.ev(() => window.__SHELL__.game.progress.stat('caught'))} host=${await B.host()}`); }
    await B.walkTo(0, 9, 0.8, 30000); await B.walkTo(0, 14.9, 0.5, 30000); await B.face(0, 16); await B.press('jump', 200); await B.walkTo(0, 15.8, 0.4, 4000);
    log.push('pos at part ' + JSON.stringify((await B.pos()).map((v) => +v.toFixed(2))));
    check('part', await flagIs(B, 'part'), log);
  },
  async ghost(B, log) {
    await B.start('L4'); await B.wait(500);
    await B.possess('mopewell');
    check('is ghost', (await B.host()) === 'ghost', log);
    await B.teleport(18.5, 0, -Math.PI / 2); await B.wait(300);
    log.push('prompt at bars: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 600);
    await B.walkTo(14, 0.4, 0.5, 25000);
    const p = await B.pos();
    log.push('after bars ' + JSON.stringify(p.map((v) => +v.toFixed(2))));
    check('through bars', p[0] < 15.5, log);
    await pullLeverAndGrabPart(B, log);
    check('solution ghost', await B.flag('sol:ghost'), log);
    // mummy costume through the Egypt case
    await B.teleport(-13, -4, -Math.PI / 2); await B.wait(300); await B.press('ability', 600);
    await B.walkTo(-16, -4, 0.4, 20000);
    log.push('costume pickup done: ' + (await B.ev(() => { const o = window.__SHELL__.game.objects.find((x) => x.id === 'costume-L4'); return o ? !!o.done : 'missing'; })));
  },
  async secret(B, log) {
    await B.start('L4'); await B.wait(500);
    await B.possess('slink');
    await B.teleport(-14, -11.5, Math.PI); await B.wait(300);
    await B.walkTo(-14, -13.6, 0.4, 20000); await B.face(-14, -15);
    log.push('prompt at curator: ' + JSON.stringify(await B.prompts()));
    await B.press('ability', 300);
    check('curator open', await flagIs(B, 'door:curator', 12000), log);
    await B.walkTo(-14, -17, 0.6, 20000); await B.walkTo(-14, -19.2, 0.5, 20000);
    check('secret star', await flagIs(B, 'secret'), log);
  },
});
void F;
