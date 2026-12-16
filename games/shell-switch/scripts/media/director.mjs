// Shared in-page "director" for trailer and cover capture: drives the real game
// frame by frame (loop stopped), with the HUD hidden and optional captions.
import { chromium } from 'playwright';

export async function openDirector({ width, height, portrait = false, lang = 'en', scale = 1 }) {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((l) => localStorage.setItem('shell-switch-settings-v1', JSON.stringify({ lang: l, quality: 'high', showHints: false })), lang);
  await page.goto('http://127.0.0.1:4188/');
  await page.waitForFunction(() => window.__SHELL__, null, { timeout: 120000 });
  await page.evaluate((portrait) => {
    const S = window.__SHELL__;
    const g = S.game;
    g.loop.stop();
    const css = document.createElement('style');
    css.textContent = `
      #hud > *, #touch, #menus, #rotate, .world-prompt { display: none !important; }
      #cap { position: absolute; left: 50%; top: ${portrait ? '7%' : '5%'}; transform: translateX(-50%) rotate(-1.5deg);
        padding: ${portrait ? '16px 28px' : '14px 34px'}; background: #2f2a52; color: #fff; border: 5px solid #241d38; border-radius: 22px;
        box-shadow: 0 8px 0 #241d38; font: 900 ${portrait ? 50 : 58}px "Trebuchet MS", sans-serif; white-space: nowrap; z-index: 50; }
      #cap b { color: #ffe27a; }
      #cap.pop { animation: capPop .45s cubic-bezier(.2,1.6,.4,1); }
      @keyframes capPop { from { transform: translateX(-50%) rotate(-1.5deg) scale(.4); opacity: 0; } }
      .bubble { font-size: ${portrait ? 26 : 24}px !important; max-width: 360px !important; border-width: 4px !important; }
      #logo-ov { position: absolute; inset: 0; z-index: 40; pointer-events: none; display: none; }`;
    document.head.appendChild(css);
    const cap = document.createElement('div');
    cap.id = 'cap';
    cap.style.display = 'none';
    document.querySelector('#app').appendChild(cap);
    const ov = document.createElement('div');
    ov.id = 'logo-ov';
    document.querySelector('#app').appendChild(ov);
    const T = (window.__T = {});
    T.cap = (html) => {
      if (!html) { cap.style.display = 'none'; return; }
      cap.innerHTML = html;
      cap.style.display = 'block';
      cap.classList.remove('pop');
      void cap.offsetWidth;
      cap.classList.add('pop');
    };
    T.overlay = (html) => { ov.innerHTML = html || ''; ov.style.display = html ? 'block' : 'none'; };
    T.level = (id) => {
      T.locked = null;
      T.orb = null;
      window.__drift = null;
      S.start(id);
      g.menus.close();
      g.state = 'play';
      for (const n of g.npcs) if (n.ch.host) g.progress.discovered?.add?.(n.ch.host.kind ?? n.ch.kind);
      g.hud.clearTransient();
    };
    T.possess = (id) => { S.possess(id); g.menus.close(); g.state = 'play'; g.hud.clearTransient(); };
    T.npc = (id) => g.npcById.get(id);
    T.place = (id, x, z, yaw) => {
      const n = g.npcById.get(id);
      n.ch.place(x, n.ch.pos.y, z, yaw);
      n.home?.set?.(x, n.ch.pos.y, z);
    };
    T.me = (x, z, yaw) => { g.controlled.place(x, g.controlled.pos.y, z, yaw); g.controlled.targetYaw = yaw; g.cam.snap(g.controlled.pos); };
    T.cam = (yaw, pitch, dist) => {
      g.cam.yaw = yaw; g.cam.pitch = pitch; g.cam.targetDistance = dist; g.cam.distance = dist;
      g.cam.snap(g.controlled.pos);
    };
    // Orbit camera around the controlled body: a = direction from the body (its yaw = see its face).
    T.orbit = (a, h, dist, lookY = 1, da = 0, dd = 0) => { T.orb = { a, h, dist, lookY, da, dd }; T.locked = null; };
    T.lock = (p, l, drift) => { T.locked = p ? [p.slice(), l.slice()] : null; T.lockDrift = drift ?? null; };
    T.face = (x, z) => S.lookAt(x, z);
    T.key = (code, down) => S.key(code, down);
    T.press = (w) => (g.input.intent[w] = true);
    T.step = (dt) => {
      const d = window.__drift;
      if (d) { g.cam.yaw += d.yaw ?? 0; g.cam.pitch += d.pitch ?? 0; g.cam.targetDistance += d.dist ?? 0; }
      g.update(dt);
      if (T.locked) {
        const [p, l] = T.locked;
        g.camera.position.set(p[0], p[1], p[2]);
        g.camera.lookAt(l[0], l[1], l[2]);
        if (T.lockDrift) for (let k = 0; k < 3; k += 1) { p[k] += T.lockDrift[k]; l[k] += T.lockDrift[k + 3] ?? 0; }
      }
      if (T.orb) {
        const o = T.orb;
        const c = g.controlled.pos;
        g.camera.position.set(c.x + Math.sin(o.a) * o.dist, c.y + o.h, c.z + Math.cos(o.a) * o.dist);
        g.camera.lookAt(c.x, c.y + o.lookY, c.z);
        o.a += o.da;
        o.dist += o.dd;
      }
      g.render();
    };
  }, portrait);
  return { browser, page, errors };
}
