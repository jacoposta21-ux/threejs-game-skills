import * as THREE from 'three';
import { seedRng, range, pick, rnd } from '../core/rng';
import { Input } from '../core/input';
import * as sfx from '../core/audio';
import * as sdk from '../core/sdk';
import { fmt, t, type Key } from '../core/i18n';
import { fresh, load, store, type Mission, type Save } from '../core/save';
import { World, type Item } from './world';
import { Worm, SKINS } from './worm';
import { Fx } from './fx';
import { ISLANDS } from './islands';
import { buildGeo, POWERS } from './props';
import { propMaterial } from './geo';
import { cost, hpMul, LEVELS, maxed, stats, valMul, type Stats } from './economy';
import type { Ui } from '../ui/Ui';

type Phase = 'play' | 'ending' | 'shop' | 'pause';
interface Shell { x: number; z: number; t: number; dur: number; r: number; on: boolean; ring: THREE.Mesh; fill: THREE.Mesh; ball: THREE.Mesh; fx: number; fz: number }
export interface RunResult { gold: number; pct: number; best: boolean; cleared: boolean; unlocked: number; season: boolean; done: Array<{ m: Mission; stars: number }>; level: number }
const V = new THREE.Vector3();

export class Game {
  save: Save = fresh();
  phase: Phase = 'shop';
  st: Stats = stats(fresh().up);
  time = 0; maxTime = 1; level = 1; xp = 0; gold = 0; combo = 0; comboT = 0; frenzy = 0; magnet = 0;
  target: Item | null = null; targetT = 0; result: RunResult | null = null;
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 520);
  readonly renderer: THREE.WebGLRenderer;
  world: World; worm = new Worm(); fx = new Fx(); input: Input;
  private sun = new THREE.DirectionalLight(0xffffff, 2.6); private hemi = new THREE.HemisphereLight(0xffffff, 0x88aa66, 1.7);
  private shells: Shell[] = []; private powers: Array<{ kind: string; m: THREE.Mesh; x: number; z: number; on: boolean; t: number }> = []; private powerT = 0;
  private clock = 0; private frame = 0; private shake = 0; private slow = 0; private zoom = 1; private endT = 0; private trailT = 0; private kills: Record<string, number> = {}; private maxCombo = 0; private duckGot = 0; private landmarkDown = false; private leaps = 0; private hint = 0; private toughT = 0;
  private frozen = false; private shopAt = 0; private headless = false; private cam = new THREE.Vector3(0, 0, 40); private last = 0; private slowFrames = 0; private fastDpr = 1; private shadowsOn = true; private lowTier: boolean;
  private quality = { dpr: 1 };

  constructor(private canvas: HTMLCanvasElement, private ui: Ui) {
    const touch = matchMedia('(pointer: coarse)').matches, mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    this.lowTier = mem <= 4 || (navigator.hardwareConcurrency || 8) <= 4 || touch;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.quality.dpr = Math.min(devicePixelRatio || 1, this.lowTier ? 1.5 : 2);
    this.world = new World(this.lowTier ? 1024 : 2048);
    const sm = this.lowTier ? 1024 : 2048; this.sun.castShadow = true; this.sun.shadow.mapSize.set(sm, sm); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.world.group, this.worm.group, this.fx.group, this.sun, this.sun.target, this.hemi);
    const rg = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), cg = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), bg = new THREE.SphereGeometry(0.7, 12, 8);
    for (let i = 0; i < 8; i++) {
      const mk = (g: THREE.BufferGeometry, o: number): THREE.Mesh => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff2d3f, transparent: true, opacity: o, depthWrite: false })); m.visible = false; m.position.y = 0.1; this.scene.add(m); return m; };
      const ball = new THREE.Mesh(bg, new THREE.MeshLambertMaterial({ color: 0x2c313c })); ball.visible = false; ball.castShadow = true; this.scene.add(ball);
      this.shells.push({ x: 0, z: 0, t: 0, dur: 1, r: 3, on: false, ring: mk(rg, 0.95), fill: mk(cg, 0.35), ball, fx: 0, fz: 0 });
    }
    const pm = propMaterial();
    for (const kind of ['chili', 'magnet', 'clock', 'chili', 'magnet', 'clock']) { const m = new THREE.Mesh(buildGeo(POWERS[kind], false), pm); m.visible = false; m.castShadow = true; this.scene.add(m); this.powers.push({ kind, m, x: 0, z: 0, on: false, t: 0 }); }
    this.input = new Input(canvas, () => { V.copy(this.worm.head.position).project(this.camera); return { x: (V.x * 0.5 + 0.5) * canvas.clientWidth, y: (-V.y * 0.5 + 0.5) * canvas.clientHeight }; });
    addEventListener('keydown', (e) => { if (e.code === 'KeyP') this.togglePause(); if ((e.code === 'Enter' || e.code === 'Space') && this.phase === 'shop' && !e.repeat && performance.now() - this.shopAt > 900) this.ui.pressPlay(); });
    document.addEventListener('visibilitychange', () => { sfx.setMute({ hidden: document.hidden }); if (document.hidden && this.phase === 'play') this.togglePause(true); });
    for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, () => sfx.unlock());
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (this.phase === 'play') this.togglePause(); });
    this.installHooks();
  }

  start(): void {
    this.save = load(); sfx.setMute({ user: this.save.muted }); this.worm.setSkin(SKINS[this.save.skin]);
    this.fillMissions();
    this.newRun(); sdk.loadingDone();
    this.renderer.setAnimationLoop((ms) => this.tick(ms));
  }
  persist(): void { store(this.save); }

  // ---------------------------------------------------------------- run flow
  newRun(): void {
    const s = this.save; this.st = stats(s.up);
    this.world.build(s.island, hpMul(s)); if (!this.shadowsOn) this.world.setShadows(false);
    const isl = ISLANDS[s.island]; this.scene.background = new THREE.Color(isl.sky); this.sun.color.setHex(isl.sun); this.hemi.color.setHex(0xffffff).lerp(new THREE.Color(isl.sky), 0.35); this.hemi.groundColor.setHex(isl.hemi);
    this.worm.r = this.st.r; this.worm.viewR = this.st.r; this.worm.segs = 9; this.worm.setSoil(isl.soilHex); this.worm.reset(0, 40);
    this.maxTime = this.time = this.st.time; this.level = 1; this.xp = this.gold = this.combo = this.comboT = this.frenzy = this.magnet = 0;
    this.kills = {}; this.maxCombo = this.duckGot = this.leaps = 0; this.landmarkDown = false; this.target = null; this.shake = this.slow = 0; this.result = null;
    this.shells.forEach((h) => { h.on = h.ring.visible = h.fill.visible = h.ball.visible = false; }); this.powers.forEach((p) => { p.on = p.m.visible = false; }); this.powerT = 7;
    this.cam.set(0, 0, 38); this.input.takeLeap(); this.hint = s.runs === 0 ? 1 : 0;
    this.phase = 'play'; this.ui.showPlay(); sdk.gameplay(true); sfx.setIntensity(1);
  }
  /** `auto` = tab hidden: the portal asks games not to report gameplayStop on focus loss. */
  togglePause(auto = false): void {
    if (this.phase === 'play') { this.phase = 'pause'; this.ui.showPause(true); if (!auto) sdk.gameplay(false); sfx.setIntensity(0); sfx.setRumble(0, 1); }
    else if (this.phase === 'pause') { this.phase = 'play'; this.ui.showPause(false); sdk.gameplay(true); sfx.setIntensity(1); this.input.takeLeap(); }
  }
  endRun(cleared = false): void {
    if (this.phase !== 'play' && this.phase !== 'pause') return;
    this.ui.showPause(false); this.phase = 'ending'; this.endT = cleared || this.landmarkDown ? 1.5 : 1.1; sdk.gameplay(false); sfx.setIntensity(0); sfx.setRumble(0, 1);
    if (cleared) { this.gold *= 1.5; sfx.play.win(); this.ui.banner(t('cleared'), 'gold'); } else sfx.play.over();
    this.settle(cleared);
  }
  private settle(cleared: boolean): void {
    const s = this.save, pct = Math.min(100, Math.floor(100 * this.world.eaten / this.world.total)), best = pct > s.best[s.island];
    if (best) s.best[s.island] = pct;
    let unlocked = -1, season = false; const done: RunResult['done'] = [];
    if (this.landmarkDown && s.island === s.unlocked) {
      if (s.unlocked < ISLANDS.length - 1) { s.unlocked++; unlocked = s.unlocked; s.island = s.unlocked; }
      else { s.season++; s.unlocked = 0; s.island = 0; s.best = [0, 0, 0, 0, 0]; season = true; s.stars += 5; }
      sdk.happy(); sdk.reportProgress(Math.min(100, (s.season * 5 + s.unlocked) * 20));
    }
    for (const m of s.missions) {
      if (m.kind === 'level') m.got = Math.max(m.got, this.level); else if (m.kind === 'combo') m.got = Math.max(m.got, this.maxCombo); else m.got += this.kills[m.kind] ?? 0;
      if (m.got >= m.n) { done.push({ m, stars: 1 }); s.stars++; }
    }
    s.missions = s.missions.filter((m) => m.got < m.n); this.fillMissions();
    s.stars += this.duckGot; s.runs++; s.gold += Math.floor(this.gold);
    this.result = { gold: Math.floor(this.gold), pct, best, cleared, unlocked, season, done, level: this.level };
    this.persist();
  }
  private fillMissions(): void {
    const s = this.save, cap = s.unlocked + s.season * 5;
    const pool: Array<[string, number]> = [['critter', 25 + cap * 5], ['plant', 150 + cap * 20], ['vehicle', 6 + cap * 4], ['building', 6 + cap * 4], ['flyer', 3], ['level', Math.min(8, 4 + cap)], ['combo', 40 + cap * 15]];
    if (s.unlocked > 0) pool.push(['cannon', 4]);
    while (s.missions.length < 3) { const free = pool.filter(([k]) => !s.missions.some((m) => m.kind === k)); const [kind, n] = free[Math.floor(Math.random() * free.length)]; s.missions.push({ kind, n, got: 0 }); }
  }
  claimDaily(): number {
    const d = new Date(), key = (x: Date): string => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`, today = key(d); if (this.save.day === today || this.save.runs < 1) return 0;
    d.setDate(d.getDate() - 1); this.save.streak = this.save.day === key(d) ? this.save.streak + 1 : 1; this.save.day = today; const n = Math.min(5, this.save.streak); this.save.stars += n; this.persist(); return n;
  }
  buy(i: number): boolean {
    const s = this.save, c = cost(i, s.up[i]); if (maxed(i, s.up[i]) || s.gold < c) return false; s.gold -= c; s.up[i]++; this.st = stats(s.up); this.persist(); return true;
  }
  buySkin(i: number): boolean {
    const s = this.save; if (!s.skins.includes(i)) { if (s.stars < SKINS[i].cost) return false; s.stars -= SKINS[i].cost; s.skins.push(i); }
    s.skin = i; this.worm.setSkin(SKINS[i]); this.persist(); return true;
  }

  // ---------------------------------------------------------------- simulation
  private power(): number { return this.st.bite * 1.21 ** (this.level - 1) * (this.frenzy > 0 ? 2.2 : 1); }
  private step(dt: number, ix: number, iz: number, leap: boolean): void {
    const w = this.worm, W = this.world; this.clock += dt;
    this.frenzy = Math.max(0, this.frenzy - dt); this.magnet = Math.max(0, this.magnet - dt); this.toughT -= dt;
    this.comboT -= dt; if (this.comboT <= 0 && this.combo) { this.combo = 0; this.ui.combo(0, 1); }
    if (leap && w.leap()) { this.leaps++; sfx.play.leap(); this.fx.puff(w.x, w.z, 12, W.island.soilHex, w.r * 0.7, 5); this.fx.burst(w.x, 0.3, w.z, 12, W.island.soilHex, w.r * 0.3, 8, w.r * 0.7); W.stamp(w.x, w.z, w.r * 1.8); this.leapHit(1); }
    let grip = w.hurtT > 0 ? 0.5 : 1, gnaw = false;
    const reach = w.r * 1.3 * (this.magnet > 0 ? 2.1 : 1.35), P = this.power(), air = w.airborne;
    W.near(w.x, w.z, reach, (it, d) => {
      if (it.def.kind === 'flyer') { if (air && Math.abs(it.y - w.y) < 2.4 + w.r && d < w.r * 1.5) this.eat(it, 1); return; }
      if (air && w.y > it.def.h * 0.8 + 1) return;
      if (d > w.r * 1.3 && it.def.r > (this.magnet > 0 ? 1.2 : 0.6)) return; // small snacks get slurped from further away
      it.hp -= P * dt * (it.def.r < 1.2 ? 2.2 : 1);
      if (it.hp <= 0) { this.eat(it, 1); return; }
      W.hit(it, 1);
      if (it.def.r >= 1.2 || it.max > P * 0.4) {
        gnaw = true; this.focus(it); if (!air) grip = Math.min(grip, 0.42);
        if (this.toughT < 0 && it.max > P * 14 && it.def.kind === 'landmark') { this.toughT = 6; this.ui.pop(it.x, 4, it.z, t('bigger'), 'bad'); }
      }
    });
    if (gnaw) { w.chomp = Math.max(w.chomp, 0.75); sfx.play.gnaw(); if (this.target && Math.random() < dt * 22) this.fx.burst(w.x + w.dirX * w.r, 1, w.z + w.dirZ * w.r, 2, this.target.def.chip, 0.35, 7, w.r * 0.6); }
    const boost = this.frenzy > 0 ? 1.3 : 1;
    if (w.update(dt, ix, iz, this.st.speed * boost * (1 + 0.035 * (this.level - 1)), grip)) {
      w.cool = this.st.cool; sfx.play.land(w.r); this.shake = Math.max(this.shake, 0.35 + w.r * 0.09);
      const R = w.r * this.st.quake; this.fx.ring(w.x, w.z, R * 1.25, 0xffffff); this.fx.puff(w.x, w.z, 16, W.island.soilHex, w.r * 0.8, 8); this.fx.burst(w.x, 0.2, w.z, 16, W.island.soilHex, w.r * 0.3, 10, w.r); W.stamp(w.x, w.z, w.r * 2.1); this.leapHit(this.st.quake / 1.3);
    }
    if (!w.airborne) { W.stamp(w.x, w.z, w.r * 0.95); this.trailT -= dt * w.speed; if (this.trailT < 0) { this.trailT = w.r * 1.1; this.fx.puff(w.x - w.dirX * w.r, w.z - w.dirZ * w.r, 2, W.island.soilHex, w.r * 0.42, 1.6); } }
    this.updateHazards(dt); this.updatePowers(dt);
    this.targetT -= dt; if (this.targetT <= 0 || this.target?.state) this.target = null;
    W.update(dt, this.clock, w.x, w.z, w.y, w.r, true);
    const before = this.time; this.time -= dt;
    if (this.time < 8 && Math.ceil(before) !== Math.ceil(this.time)) sfx.play.tick();
    if (this.time <= 0) { this.time = 0; this.endRun(); } else if (W.eaten >= W.total - 1) this.endRun(true);
  }
  private leapHit(k: number): void {
    const w = this.worm, R = w.r * 1.3 * k, dmg = this.power() * this.st.leap;
    this.world.near(w.x, w.z, R, (it) => { if (it.def.kind === 'flyer') return; it.hp -= dmg; if (it.hp <= 0) this.eat(it, 1.25); else { this.world.hit(it, 2.6); this.focus(it); this.fx.burst(it.x, 1.5, it.z, 7, it.def.chip, 0.5, 11, it.def.r * 0.6); if (it.def.r > 1.2) this.ui.pop(it.x, it.def.h * 0.6, it.z, `-${fmt(dmg)}`, 'dmg'); } });
  }
  private focus(it: Item): void { if (this.target && this.target !== it && !this.target.state && this.target.max > it.max && this.targetT > 0.6) return; this.target = it; this.targetT = 1.6; }

  private eat(it: Item, bonus: number): void {
    if (it.state) return;
    it.hp = Math.max(0, it.hp); const d = it.def, w = this.worm, big = d.r >= 1.7;
    this.world.swallow(it);
    this.combo++; this.comboT = 1.7; this.maxCombo = Math.max(this.maxCombo, this.combo);
    const cm = 1 + Math.min(60, this.combo) * 0.02, v = d.val * valMul(this.save) * this.st.gold * cm * bonus;
    this.gold += v; this.xp += d.xp * this.st.growth; this.kills[d.kind] = (this.kills[d.kind] ?? 0) + 1;
    w.chomp = 1; this.ui.combo(this.combo, cm);
    if (big) {
      const land = d.kind === 'landmark'; sfx.play.crunch(land ? 1 : Math.min(1, d.hp / 500)); this.shake = Math.max(this.shake, land ? 1.6 : 0.55); this.slow = land ? 0.9 : 0.06;
      this.fx.burst(it.x, 1, it.z, land ? 70 : 24, d.chip, land ? 1 : 0.6, land ? 19 : 12, d.r * 0.7); this.fx.puff(it.x, it.z, land ? 26 : 12, 0xf2ead8, d.r * 0.6, 7); this.fx.gold(it.x, 1, it.z, land ? 40 : 9, 0.7); this.fx.ring(it.x, it.z, d.r * 2.2, 0xffd84a);
      this.world.stamp(it.x, it.z, d.r * 1.15);
      if (land) { this.landmarkDown = true; this.time = Math.min(this.maxTime, this.time + 12); this.ui.banner(t('gulp'), 'gold'); sfx.play.win(); if (this.save.island === this.save.unlocked) this.ui.toast(t(this.save.unlocked < 4 ? 'unlock' : 'season')); }
    } else { sfx.play.chomp(this.combo); this.fx.burst(it.x, 0.5, it.z, d.r > 0.6 ? 6 : 3, d.chip, 0.16 + d.r * 0.2, 6, d.r * 0.4); if (d.val > 5) this.fx.gold(it.x, 0.5, it.z, 2, 0.45); }
    if (d.kind === 'flyer') { this.time = Math.min(this.maxTime, this.time + 2); sfx.play.star(); this.fx.gold(it.x, it.y, it.z, 14, 0.6); if (it.type === 'golduck') { this.duckGot++; this.ui.pop(it.x, it.y, it.z, '+1', 'star'); } }
    if (d.val >= 4 || this.combo % 5 === 0) this.ui.pop(it.x, Math.min(5, d.h), it.z, `+${fmt(Math.max(1, v))}`, big ? 'big' : 'gold');
    while (this.level <= LEVELS.length && this.xp >= LEVELS[this.level - 1]) this.levelUp();
  }
  private levelUp(): void {
    this.level++; const w = this.worm; w.r = this.st.r * 1.115 ** (this.level - 1); w.segs = Math.min(44, 9 + (this.level - 1) * 4);
    this.time = Math.min(this.maxTime, this.time + 4); this.slow = Math.max(this.slow, 0.12); this.shake = Math.max(this.shake, 0.4);
    sfx.play.grow(); this.fx.ring(w.x, w.z, w.r * 5, 0xffe14a, 0.6); this.ui.banner(`${t('grow')} ${this.level}!`, 'grow'); this.ui.levelPulse();
  }
  private updateHazards(dt: number): void {
    const w = this.worm;
    for (const c of this.world.cannons) {
      if (c.state) continue; const dx = w.x - c.x, dz = w.z - c.z, d = Math.hypot(dx, dz);
      if (d < 27) { const a = Math.atan2(dx, dz); c.spinA += Math.atan2(Math.sin(a - c.spinA), Math.cos(a - c.spinA)) * Math.min(1, dt * 5); }
      c.cool -= dt; if (c.cool > 0 || d > 25 || d < 5 || w.airborne) continue;
      const h = this.shells.find((q) => !q.on); if (!h) continue;
      c.cool = range(3.2, 4.8); const lead = 0.75; h.on = true; h.t = 0; h.dur = 1.15; h.r = 2.6 + w.r * 0.55; h.x = w.x + w.dirX * w.speed * lead + range(-1.5, 1.5); h.z = w.z + w.dirZ * w.speed * lead + range(-1.5, 1.5); h.fx = c.x; h.fz = c.z;
      this.fx.puff(c.x, c.z, 5, 0xffffff, 0.7, 3); this.world.hit(c, 1.5); sfx.play.warn();
    }
    for (const h of this.shells) {
      if (!h.on) continue; h.t += dt / h.dur; const k = Math.min(1, h.t);
      h.ring.visible = h.fill.visible = h.ball.visible = true; h.ring.position.set(h.x, 0.14, h.z); h.fill.position.set(h.x, 0.12, h.z); h.ring.scale.setScalar(h.r); h.fill.scale.setScalar(h.r * k); h.ball.position.set(h.fx + (h.x - h.fx) * k, 1.5 + 44 * k * (1 - k) - k, h.fz + (h.z - h.fz) * k);
      if (h.t < 1) continue;
      h.on = h.ring.visible = h.fill.visible = h.ball.visible = false; this.fx.burst(h.x, 0.3, h.z, 14, 0x5b4636, 0.4, 11, 1); this.fx.puff(h.x, h.z, 10, 0xffb347, 1.1, 5); this.fx.ring(h.x, h.z, h.r * 1.2, 0xff7a3c); sfx.play.crunch(0.1);
      if (!w.airborne && Math.hypot(w.x - h.x, w.z - h.z) < h.r + w.r * 0.35) { this.time = Math.max(0.1, this.time - 4); w.hurtT = 0.7; this.shake = 0.9; this.combo = 0; this.ui.combo(0, 1); this.ui.hurt(); this.ui.pop(w.x, 3, w.z, `${t('ouch')} -4s`, 'bad'); sfx.play.hurt(); }
    }
  }
  private updatePowers(dt: number): void {
    const w = this.worm; this.powerT -= dt;
    if (this.powerT < 0) { this.powerT = 11; const c = this.powers.filter((p) => !p.on); if (c.length) { const p = pick(c), a = rnd() * 6.28, d = range(12, 24); const x = Math.max(-46, Math.min(46, w.x + Math.cos(a) * d)), z = Math.max(-46, Math.min(46, w.z + Math.sin(a) * d)); p.on = true; p.t = 0; p.x = x; p.z = z; p.m.visible = true; this.fx.ring(x, z, 3, 0xffffff); } }
    for (const p of this.powers) {
      if (!p.on) continue; p.t += dt; const s = Math.min(1, p.t * 4) * 1.5; p.m.scale.setScalar(s); p.m.position.set(p.x, 1 + Math.sin(this.clock * 3) * 0.3, p.z); p.m.rotation.y = this.clock * 2.2;
      if (p.t > 24) { p.on = p.m.visible = false; continue; }
      if (Math.hypot(p.x - w.x, p.z - w.z) < w.r * 1.3 + 1.4) { p.on = p.m.visible = false; sfx.play.power(); this.fx.ring(p.x, p.z, 7, 0xffe14a); if (p.kind === 'chili') this.frenzy = 6; else if (p.kind === 'magnet') this.magnet = 8; else this.time = Math.min(this.maxTime, this.time + 6); this.ui.banner(t(p.kind as Key), 'power'); }
    }
  }

  // ---------------------------------------------------------------- frame
  private tick(ms: number): void {
    const raw = Math.min(0.1, Math.max(0, (ms - this.last) / 1000)); this.last = ms; this.frame++;
    let dt = Math.min(raw, 0.05);
    if (this.frozen) { this.render(0); return; }
    this.adapt(raw);
    if (this.slow > 0) { this.slow -= raw; dt *= 0.25; }
    if (this.phase === 'play') {
      this.input.update(); this.step(dt, this.input.x, this.input.z, this.input.takeLeap());
      sfx.setRumble(this.worm.airborne ? 0.1 : Math.min(1, this.worm.speed / 12), this.worm.r);
      if (this.hint === 1 && this.world.eaten > 6) this.hint = 2; if (this.hint === 2 && this.leaps > 0) this.hint = 0;
      this.ui.hint(this.hint, this.input.mode);
    } else if (this.phase === 'ending') {
      this.clock += dt; this.endT -= raw; this.worm.update(dt, 0, 0, this.st.speed * 0.4, 1); this.world.update(dt, this.clock, this.worm.x, this.worm.z, this.worm.y, this.worm.r, false);
      if (this.endT <= 0) { this.phase = 'shop'; this.shopAt = performance.now(); this.ui.showShop(this.result); }
    } else if (this.phase === 'shop') { this.clock += dt; this.world.update(dt, this.clock, 999, 999, 0, 1, false); const a = this.clock * 0.55; this.worm.update(dt, Math.cos(a), Math.sin(a), 7, 1); }
    if (this.phase !== 'pause') this.fx.update(dt);
    this.render(this.phase === 'pause' ? 0 : dt);
  }
  private render(dt: number): void {
    const c = this.canvas, wd = c.clientWidth || 1, hg = c.clientHeight || 1, dpr = this.quality.dpr * this.fastDpr;
    if (Math.abs(c.width - Math.floor(wd * dpr)) > 1 || Math.abs(c.height - Math.floor(hg * dpr)) > 1) { this.renderer.setPixelRatio(dpr); this.renderer.setSize(wd, hg, false); this.camera.aspect = wd / hg; this.camera.updateProjectionMatrix(); }
    const w = this.worm; w.pose(dt, this.clock, 1 - this.time / this.maxTime);
    const asp = wd / hg, base = asp < 1 ? 1.35 : 1, want = (19 + w.r * 7.2) * base * (this.phase === 'shop' ? 1.25 : 1); this.zoom += (want - this.zoom) * (dt ? 1 - Math.exp(-dt * 3) : this.zoom < 5 ? 1 : 0);
    const la = this.phase === 'play' ? 3.2 : 0, k = 1 - Math.exp(-dt * 5.5); this.cam.x += (w.x + w.dirX * la - this.cam.x) * k; this.cam.z += (w.z + w.dirZ * la * 1.15 - this.cam.z) * k; this.cam.y += ((w.airborne ? w.y * 0.25 : 0) - this.cam.y) * k;
    this.shake *= Math.exp(-dt * 6); const s = this.shake * 0.55, T = this.clock * 60, sx = Math.sin(T * 1.1) * s, sy = Math.cos(T * 1.37) * s;
    this.camera.position.set(this.cam.x + sx, this.cam.y + this.zoom * 0.8 + sy, this.cam.z + this.zoom * 0.66); this.camera.lookAt(this.cam.x + sx * 0.5, this.cam.y, this.cam.z - 1.5);
    const e = this.zoom * 1.05; this.sun.target.position.set(this.cam.x, 0, this.cam.z - e * 0.15); this.sun.position.set(this.cam.x - 26, 52, this.cam.z + 20); const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - e) > 1.5) { sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 5; sc.far = 130; sc.updateProjectionMatrix(); }
    this.renderer.render(this.scene, this.camera);
    if (!this.headless) this.ui.frame(this); this.diagnostics();
  }
  /** Drops resolution, then shadows, when a device cannot hold ~45 fps. */
  private adapt(raw: number): void {
    if (this.frame < 90 || document.hidden) return;
    this.slowFrames = this.slowFrames * 0.985 + (raw > 1 / 42 ? 1 : 0) * 0.015;
    if (this.slowFrames > 0.55) { this.slowFrames = 0; if (this.fastDpr > 0.8) this.fastDpr = 0.75; else if (this.shadowsOn) { this.shadowsOn = false; this.sun.castShadow = false; this.world.setShadows(false); } else if (this.fastDpr > 0.6) this.fastDpr = 0.55; }
  }
  screen(x: number, y: number, z: number): { x: number; y: number; behind: boolean } { V.set(x, y, z).project(this.camera); return { x: (V.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-V.y * 0.5 + 0.5) * this.canvas.clientHeight, behind: V.z > 1 }; }
  levelFrac(): number { const a = this.level > 1 ? LEVELS[this.level - 2] : 0, b = LEVELS[this.level - 1]; return b ? Math.min(1, (this.xp - a) / (b - a)) : 1; }

  // ---------------------------------------------------------------- test surface
  private diagnostics(): void {
    const i = this.renderer.info, w = this.worm, c = this.canvas;
    window.__THREE_GAME_DIAGNOSTICS__ = { frame: this.frame, elapsed: this.clock, score: Math.floor(this.gold), targetScore: this.world.total, complete: this.phase === 'shop', phase: this.phase, time: this.time, level: this.level, eaten: this.world.eaten, airborne: w.airborne, player: { position: { x: w.x, y: w.y, z: w.z }, speed: w.speed }, renderer: { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures }, canvas: { clientWidth: c.clientWidth, clientHeight: c.clientHeight, width: c.width, height: c.height, dpr: this.quality.dpr * this.fastDpr } };
  }
  /** Greedy bot: heads for the most valuable thing it can finish quickly; `skill` 0-1 adds delay and wobble. */
  private bot(skill: number, mem: { t: number; it: Item | null; x: number; z: number }): [number, number, boolean] {
    const w = this.worm, P = this.power(); mem.t -= 1 / 60;
    if (mem.t <= 0 || !mem.it || mem.it.state) {
      mem.t = 0.5 + (1 - skill) * 0.7; let bs = -1; mem.it = null;
      for (const it of this.world.items) { if (it.state || it.def.kind === 'flyer') continue; const d = Math.hypot(it.x - w.x, it.z - w.z), eatT = it.hp / P * (it.def.r > 1.2 ? 1 : 0.4); if (eatT > Math.max(4, this.time * 0.8)) continue; const s = (it.def.val + it.def.xp * 2 * (this.level < 6 ? 1 : 0.3)) / (0.25 + d / this.st.speed + eatT) * (1 - (1 - skill) * rnd() * 0.8); if (s > bs) { bs = s; mem.it = it; } }
    }
    if (!mem.it) return [0, -1, false]; const dx = mem.it.x - w.x, dz = mem.it.z - w.z, d = Math.hypot(dx, dz) || 1; mem.x = dx / d; mem.z = dz / d;
    return [mem.x, mem.z, (mem.it.def.r > 1.2 && d < 7) || rnd() < 0.004 * skill];
  }
  /** Plays whole runs without rendering to measure pacing. Buys the cheapest useful upgrade between runs. */
  simulate(runs: number, skill: number): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [], keep = this.save, p = store; void p; this.headless = this.fx.quiet = true; this.ui.quiet = true; this.save = fresh(); const saveP = this.persist; this.persist = () => { /* sim never touches the real save */ }; this.fillMissions(); let clock = 0;
    for (let r = 0; r < runs; r++) {
      const isl = this.save.island, season = this.save.season; this.newRun(); const mem = { t: 0, it: null as Item | null, x: 0, z: 0 }; let n = 0;
      while (this.phase === 'play' && n++ < 60 * 240) { const [x, z, l] = this.bot(skill, mem); this.step(1 / 60, x, z, l); }
      clock += n / 60 + 12; const res = this.result!; let bought = 0;
      for (;;) { const c = this.save.up.map((l, i) => ({ i, c: maxed(i, l) ? Infinity : cost(i, l) * [0.55, 0.9, 1, 1.2, 1, 1.1, 1.3, 1.2][i] })).sort((a, b) => a.c - b.c)[0]; if (!this.buy(c.i)) break; bought++; }
      out.push({ r: r + 1, isl, season, sec: Math.round(n / 60), pct: res.pct, lvl: res.level, gold: fmt(res.gold), bought, win: res.unlocked >= 0 || res.season, min: +(clock / 60).toFixed(1), up: this.save.up.join('/'), stars: this.save.stars, land: +(1 - this.world.landmark.hp / this.world.landmark.max).toFixed(2) });
    }
    this.persist = saveP; this.save = keep; this.headless = this.fx.quiet = this.ui.quiet = false; this.newRun(); return out;
  }
  private installHooks(): void {
    if (!import.meta.env.DEV && import.meta.env.VITE_HOOKS !== '1') return;
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (v) => { seedRng(v); },
      setState: (name) => {
        const m = /^(active-play|late|shop|boss|leap)(?:-(\d))?$/.exec(name); if (!m) throw new Error(`Unknown test state: ${name}`);
        const isl = Number(m[2] ?? 0); this.save = fresh(); this.save.runs = 3; this.save.unlocked = this.save.island = isl; const u = isl * 5; this.save.up = [u + 2, u, Math.min(12, isl * 2 + 1), isl, isl, isl, isl, isl]; this.save.gold = 260 * ISLANDS[isl].val; this.fillMissions(); this.newRun(); this.zoom = 1;
        const late = m[1] !== 'active-play', mem = { t: 0, it: null as Item | null, x: 0, z: 0 }; this.save.island = isl;
        for (let i = 0; i < (late ? 60 * 22 : 60 * 5) && this.phase === 'play'; i++) { const [x, z, l] = this.bot(1, mem); this.step(1 / 60, x, z, l); this.fx.update(1 / 60); this.worm.pose(1 / 60, this.clock, 0); }
        if (m[1] === 'boss') { this.worm.reset(this.world.landmark.x, this.world.landmark.z + 9); for (let i = 0; i < 40; i++) { this.step(1 / 60, 0, -1, i === 2); this.fx.update(1 / 60); } }
        if (m[1] === 'leap') { this.worm.cool = 0; for (let i = 0; i < 60 && this.worm.airborne; i++) this.step(1 / 60, 0.6, -0.8, false); this.worm.cool = 0; for (let i = 0; i < 20; i++) { this.step(1 / 60, 0.7, -0.7, i === 0); this.fx.update(1 / 60); } }
        if (m[1] === 'shop') { this.endRun(); this.phase = 'shop'; this.ui.showShop(this.result); }
        this.cam.set(this.worm.x, 0, this.worm.z); this.shake = 0; this.slow = 0; this.zoom = 1; this.render(0); return { state: name };
      },
      setPausedForScreenshot: (p) => { this.frozen = p; }, setReducedMotion: (on) => { if (on) this.shake = 0; }, hideDebugUi: () => { /* no debug UI exists */ },
      simulate: (r: number, s: number) => this.simulate(r, s), game: this,
    };
  }
}
