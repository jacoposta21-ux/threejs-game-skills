// Trailer shot list for SHELL SWITCH 2.0. Each shot runs in the page with
// window.__T (see director.mjs). `w` widens framing for portrait.
export const SHOTS = [
  {
    name: 'crash',
    frames: 90,
    setup: (w) => {
      const T = window.__T;
      T.level('L1');
      T.me(-6, 50, Math.PI / 2);
      T.orbit(Math.PI / 2 + 0.3, 1.5, 4.4 * w, 1.2, -0.004, -0.004);
      T.cap('A tiny alien <b>crash-lands</b>...');
    },
  },
  {
    name: 'possess',
    frames: 105,
    setup: (w) => {
      const T = window.__T;
      T.level('L1');
      T.place('brick', 2.6, 49.2, -Math.PI / 2);
      T.me(0.4, 49.2, Math.PI / 2);
      T.orbit(0.15, 1.8, 4.6 * w, 1.1, 0.003);
      T.cap('...and <b>hops inside</b> anyone!');
    },
    frame: (i) => {
      const T = window.__T;
      if (i === 12) T.press('interact');
      if (i === 70) { const g = window.__SHELL__.game; g.say(g.controlled, 'I feel... roomy.', true); }
    },
  },
  {
    name: 'clown',
    frames: 90,
    setup: (w) => {
      const T = window.__T;
      T.level('L3');
      T.possess('noodle');
      T.me(1, -9, Math.PI);
      T.orbit(Math.PI - 0.4, 2.6, 4.6 * w, 1.2, 0.003);
      T.cap('Be a <b>clown</b>...');
    },
    frame: (i) => { if (i === 6) window.__T.press('ability'); },
  },
  {
    name: 'pigeon',
    frames: 90,
    setup: (w) => {
      const T = window.__T;
      T.level('L5');
      T.possess('gregory');
      T.me(-2, -6, 0.3);
      T.orbit(0.3 + Math.PI + 0.8, 1, 3.2 * w, 0.4, 0.005);
      T.cap('...a <b>pigeon</b>...');
      T.key('KeyW', true);
    },
    frame: (i) => {
      const T = window.__T;
      if (i === 4) T.press('jump');
      if (i > 10 && i % 9 === 0) T.press('ability');
      if (i === 89) T.key('KeyW', false);
    },
  },
  {
    name: 'conga',
    frames: 105,
    setup: (w) => {
      const T = window.__T;
      T.level('L2');
      T.possess('tano');
      T.me(-4, 1, 0.6);
      T.orbit(0.6 + 1.1, 3, 8 * w, 1, -0.003);
      T.cap('...or the <b>life of the party</b>');
    },
    frame: (i) => {
      const T = window.__T;
      if (i === 4) T.press('ability');
      if (i === 30) T.key('KeyW', true);
      if (i === 104) T.key('KeyW', false);
    },
  },
  {
    name: 'stadium',
    frames: 90,
    setup: (w) => {
      const T = window.__T;
      T.level('L7');
      T.possess('rocco');
      T.me(0, -10.2, 0);
      T.orbit(Math.PI - 0.5, 2.2, 5 * w, 1.3, 0.004);
      T.cap('Pull off <b>wild plans</b>');
    },
    frame: (i) => { if (i === 6) window.__T.press('ability'); },
  },
  {
    name: 'lab',
    frames: 90,
    setup: (w) => {
      const T = window.__T;
      T.level('L9');
      T.possess('volta');
      T.me(-14.4, -5, -Math.PI / 2);
      T.orbit(0.35, 1.7, 5 * w, 1.1, -0.003);
      T.cap('Find <b>more than one way</b>');
    },
    frame: (i) => { if (i === 10) window.__T.press('ability'); },
  },
  {
    name: 'chaos',
    frames: 105,
    setup: (w) => {
      const T = window.__T;
      T.level('chaos');
      T.possess('cx-lion');
      T.me(4, 4, Math.PI * 0.25);
      T.orbit(Math.PI * 0.25 + 0.5, 2, 5.5 * w, 0.9, 0.004);
      T.cap('Then cause <b>total chaos!</b>');
    },
    frame: (i) => {
      const T = window.__T;
      if (i === 6 || i === 60) T.press('ability');
      if (i === 20) T.key('KeyW', true);
      if (i === 50) T.key('KeyW', false);
    },
  },
  {
    name: 'map',
    frames: 60,
    setup: () => {
      const T = window.__T;
      const g = window.__SHELL__.game;
      T.orb = null;
      T.locked = null;
      window.__drift = null;
      g.openMap();
      g.menus.close();
      // Show the whole island: every level open, the first half already won.
      g.mapView.setProgress([...Array(10)].map((_, i) => i < 5), Array(10).fill(true), true);
      T.cap('<b>10 levels</b> · 26 bodies to borrow');
    },
  },
];
