// Store covers rendered from the real game: a staged crowd of possessable
// characters in Fizzwick Square with Glim up front and the title logo.
// usage: node covers.mjs <outDir>   (needs `npx vite preview --port 4188`)
import fs from 'node:fs';
import { openDirector } from './director.mjs';

const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

const FORMATS = [
  { name: 'landscape', width: 1920, height: 1080 },
  { name: 'portrait', width: 800, height: 1200 },
  { name: 'square', width: 800, height: 800 },
];

for (const f of FORMATS) {
  const { browser, page, errors } = await openDirector({ width: f.width, height: f.height, scale: 2 });
  await page.evaluate((fmt) => {
    const T = window.__T;
    const g = window.__SHELL__.game;
    T.level('chaos');
    const tall = fmt.height > fmt.width;
    const sq = fmt.height === fmt.width;
    // [npc, x, z, pose, emotion] around Glim, everybody facing the camera (+z).
    const cast = [
      ['cx-strongman', -3.2, 6.6, 'flex', 'happy'],
      ['cx-lion', 2.9, 7.4, 'none', 'happy'],
      ['cx-clown', 4.9, 5.6, 'perform', 'happy'],
      ['cx-mayor', -5.4, 5.2, 'proclaim', 'smug'],
      ['cx-bride', -1.3, 4.9, 'wave', 'love'],
      ['cx-robot', 1.4, 4.4, 'wave', 'happy'],
      ['cx-singer', -7.4, 3.6, 'sing', 'happy'],
      ['cx-mascot', 7.3, 3.8, 'dance', 'happy'],
      ['cx-ghost', -3.6, 3.0, 'none', 'happy'],
      ['cx-chef', 3.9, 2.9, 'cheer', 'happy'],
      ['cx-pigeon', 0.2, 6.2, 'none', 'happy'],
      ['cx-dog', -0.9, 8.4, 'none', 'happy'],
    ];
    const keep = new Set(cast.map((c) => c[0]));
    // Clear the plaza: everyone else goes far away.
    for (const n of g.npcs) if (!keep.has(n.spawn.id)) n.ch.place(90, 0, 90, 0);
    const st = document.createElement('style');
    st.textContent = '#world-layer, .bubble { display: none !important; }';
    document.head.appendChild(st);
    // Stage just outside the ring of lamps, along axis TH, with the fountain as backdrop.
    const TH = 0.4;
    const D = 9;
    const W = (x, z) => [x * Math.cos(TH) + (z + D) * Math.sin(TH), -x * Math.sin(TH) + (z + D) * Math.cos(TH)];
    // Throwable crates/trunks would block the view.
    for (const o of g.objects) if (String(o.id).startsWith('ch-crate')) for (const v of Object.values(o)) if (v && v.isObject3D) v.visible = false;
    const me = g.controlled;
    const camZ = tall ? 14.6 : sq ? 14.4 : 15;
    const SX = tall ? 0.5 : sq ? 0.56 : 1;
    const camY = tall ? 2.2 : 2.1;
    const [cx, cz] = W(0.4, camZ);
    const [lx, lz] = W(0, sq ? 5.6 : 5.2);
    T.lock([cx, camY, cz], [lx, tall ? 2.7 : sq ? 1.65 : 1.6, lz]);
    window.__stage = () => {
      const [gx, gz] = W(0, tall || sq ? 9.7 : 10.5);
      me.place(gx, 0, gz, TH + Math.PI * 0);
      me.model.emotion = 'happy';
      me.model.pose = 'wave';
      me.model.update(1 / 30, 0, false, true, 0, g.time);
      for (const [id, x, z, pose, emo] of cast) {
        const n = g.npcById.get(id);
        if (!n) continue;
        const [wx, wz] = W(x * SX, z);
        n.ch.place(wx, 0, wz, TH + Math.atan2(0.4 - x * SX, camZ - z) * 0.7);
        n.ch.model.pose = pose;
        n.ch.model.emotion = emo;
        n.ch.model.update(1 / 30, 0, false, true, 0, g.time);
      }
    };
    const logoSize = tall ? 120 : sq ? 104 : 150;
    T.overlay(`<div style="position:absolute;left:0;right:0;top:${tall ? 5 : sq ? 4 : 5}%;display:flex;justify-content:center">
      <div class="logo" style="transform:rotate(-3deg)"><span class="l1" style="font-size:${logoSize}px;-webkit-text-stroke:${logoSize / 22}px #241d38;text-shadow:0 ${logoSize / 13}px 0 #241d38">SHELL</span><span class="l2" style="font-size:${logoSize}px;-webkit-text-stroke:${logoSize / 22}px #241d38;text-shadow:0 ${logoSize / 13}px 0 #241d38">SWITCH</span></div></div>`);
  }, f);
  for (let i = 0; i < 24; i += 1) {
    await page.evaluate(() => { window.__SHELL__.game.update(1 / 30); window.__stage(); const T = window.__T; T.step(0); window.__stage(); window.__SHELL__.game.render(); });
  }
  const png = `${out}/${f.name}@2x.png`;
  await page.screenshot({ path: png });
  console.log(f.name, errors.join(' | ') || 'ok');
  await browser.close();
}
