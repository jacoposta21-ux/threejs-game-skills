import * as THREE from 'three';
import { CameraController } from '../render/CameraController';
import { Environment, type TimeOfDay } from '../render/Environment';
import { createCityMaterials, type CityMaterials } from '../render/Materials';
import { EventProps } from '../render/EventProps';
import { LEVELS, levelById, type EventId, type LevelDef } from './levels';
import { World } from './World';
import { Session, DEFAULT_SANDBOX, type Mode, type SandboxSettings, type SessionHooks } from './Session';
import { UPGRADES, type UpgradeId } from './Upgrades';
import { SaveManager, type Settings } from '../save/Save';
import { AudioEngine } from '../audio/AudioEngine';
import { Platform } from '../platform/CrazyGames';
import { loadRapier, RapierCrashPhysics, SimpleCrashPhysics } from '../physics/CrashPhysics';
import { UI, modeInfo, type UIActions } from '../ui/UI';
import { t, tk, setLang, langFromLocale, onLangChange, type Lang } from '../i18n';
import type { SignalHead } from '../sim/Signals';
import type { Vehicle } from '../sim/Vehicle';
import { clamp } from '../core/math';

const FIXED_DT = 1 / 30;
type AppState = 'loading' | 'menu' | 'select' | 'playing' | 'paused' | 'results';
type RapierModule = typeof import('@dimforge/rapier3d-compat');

const LEVEL_TOD: Record<number, TimeOfDay> = { 1: 'day', 2: 'day', 3: 'day', 4: 'day', 5: 'dusk', 6: 'day', 7: 'dusk', 8: 'day', 9: 'night', 10: 'dusk' };
const IS_TOUCH = matchMedia('(pointer: coarse)').matches;

const TUTORIAL: { msg: string; detail: string }[] = [
  { msg: tk('Click the traffic light'), detail: tk('Tap the glowing light (or its stop line) where cars are queuing at red.') },
  { msg: tk('Let the waiting cars through'), detail: tk('The other direction turns yellow, then red — safely. Watch the queue drain.') },
  { msg: tk('Keep traffic moving'), detail: tk('The efficiency meter (top) drops when drivers wait. Switch back and forth to serve both roads.') },
  { msg: tk('Watch out for impatient drivers'), detail: tk('😠 marks drivers losing patience. Leave them too long and they may run the red!') },
];

/**
 * Owns the app: renderer, camera, environment, the current World + Session, UI state machine,
 * input picking, audio, save data and the CrazyGames platform wrapper.
 */
export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam: CameraController;
  readonly env: Environment;
  readonly mats: CityMaterials;
  readonly audio = new AudioEngine();
  readonly save = new SaveManager();
  readonly platform = new Platform();
  readonly ui: UI;
  readonly props = new EventProps();
  world: World | null = null;
  session: Session | null = null;
  state: AppState = 'loading';
  mode: Mode = 'career';
  level: LevelDef = LEVELS[0];
  sandbox: SandboxSettings = { ...DEFAULT_SANDBOX };
  speed = 1;
  private userPaused = false;
  private screenshotPaused = false;
  private adPaused = false;
  private acc = 0;
  private last = 0;
  private raf = 0;
  /** Recent crash positions (test hooks / scripted capture). */
  private crashLog: { x: number; z: number; t: number }[] = [];
  private realTime = 0;
  private slowT = 0;
  private rapier: RapierModule | null = null;
  private hovered: SignalHead | null = null;
  private selected: SignalHead | null = null;
  private selectedVehicle: Vehicle | null = null;
  private vpanelT = 0;
  private fxT = 0;
  private tut: { step: number; t: number; switches: number; delivered: number } | null = null;
  private seedOverride: number | null = null;
  private offs: (() => void)[] = [];
  private wet = 0;
  private wetTarget = 0;
  private frameTimes: number[] = [];
  private dprTimer = 0;
  private dpr = 1;
  private maxDpr = 2;
  private fpsAcc = { t: 0, n: 0, fps: 0, ms: 0 };
  private simMs = 0;
  private frameNo = 0;
  private markReady!: () => void;
  /** Resolves once boot has finished and the menu is live (test hooks wait on it). */
  readonly ready = new Promise<void>((r) => { this.markReady = r; });
  private menuWorldLevel = 4;
  private _v = new THREE.Vector3();
  private canvasRect: DOMRect;

  constructor(private canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.maxDpr = Math.min(devicePixelRatio || 1, IS_TOUCH ? 2 : 2);
    this.dpr = Math.min(this.maxDpr, IS_TOUCH ? 1.5 : 2);
    this.renderer.setPixelRatio(this.dpr);
    this.cam = new CameraController(canvas);
    this.env = new Environment(this.scene, this.renderer, IS_TOUCH ? 1024 : 2048);
    this.mats = createCityMaterials();
    this.scene.add(this.props.group);
    this.canvasRect = canvas.getBoundingClientRect();
    this.applyLanguage();
    this.ui = new UI(uiRoot, this.actions());
    onLangChange(() => this.relocalize());
    this.cam.onTap = (x, y, touch) => this.onTap(x, y, touch);
    this.cam.onHover = (x, y) => this.onHover(x, y);
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', () => this.save.flush());
    // audio must be unlocked by a user gesture (autoplay policy)
    const unlock = () => {
      this.audio.unlock();
      this.applyVolumes();
      if (this.state !== 'loading') this.audio.startMusic();
    };
    window.addEventListener('pointerdown', unlock, { once: false, capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    this.resize();
    this.installHooks();
  }

  // ------------------------------------------------------------------ boot
  async boot() {
    const bar = this.ui.showLoading();
    const setP = (p: number) => { bar.style.width = `${Math.round(p * 100)}%`; };
    setP(0.1);
    await this.platform.init();
    this.platform.loadingStart();
    this.platform.onMuteChange = (m) => this.audio.setExternalMute(m);
    this.platform.onAdPause = (p) => { this.adPaused = p; this.audio.setPaused(p); };
    if (this.platform.initialMute) this.audio.setExternalMute(true);
    this.applyLanguage();
    const backend = this.platform.dataBackend;
    if (backend) this.save.setBackend(backend);
    setP(0.35);
    // Rapier (WASM) streams in the background; levels started before it arrives use the simple integrator.
    void loadRapier().then((R) => { this.rapier = R; });
    setP(0.65);
    await new Promise((r) => setTimeout(r, 30));
    this.applyQuality();
    this.goMenu(true);
    setP(1);
    this.platform.loadingStop();
    this.markReady();
    if (this.save.corruptRecovered) this.ui.toast(t('Your save data was damaged and has been reset.'), 'warn', '⚠');
    this.start();
  }

  // ------------------------------------------------------------------ world/session lifecycle
  private buildWorld(level: LevelDef, mode: Mode | 'menu', seed?: number) {
    this.disposeSession();
    this.world?.dispose();
    this.props.clear();
    this.level = level;
    const w = new World(this.scene, this.mats, level, { seed: seed ?? this.seedOverride ?? level.id * 7 + 3 });
    this.world = w;
    // crash physics: Rapier when available, simple integrator otherwise
    if (this.rapier) {
      try {
        const phys = new RapierCrashPhysics(this.rapier, w.city.obstacles);
        phys.maxLift = mode === 'chaos' ? 7 : 4.5;
        phys.onPropertyHit = (x, z, s) => this.session?.onPropertyHit(x, z, s);
        w.sim.physics = phys;
      } catch (e) {
        console.warn('Rapier world failed, using simple physics', e);
        w.sim.physics = new SimpleCrashPhysics();
      }
    } else w.sim.physics = new SimpleCrashPhysics();
    const s = w.city.slab;
    this.mats.uniforms.uMask.value = w.city.roadMask;
    this.mats.uniforms.uMaskRect.value.set(s.minX, s.minZ, 1 / (s.maxX - s.minX), 1 / (s.maxZ - s.minZ));
    this.cam.setBounds({ minX: s.minX + 8, maxX: s.maxX - 8, minZ: s.minZ + 8, maxZ: s.maxZ - 8 });
    this.env.setThemeSky(w.city.theme.sky);
    this.env.apply(LEVEL_TOD[level.id] ?? 'day');
    this.setRain(0);
    // visual + audio reactions to sim events
    const ev = w.sim.events;
    this.offs.push(ev.on('crash', (e) => {
      this.crashLog.push({ x: e.x, z: e.z, t: this.realTime });
      if (this.crashLog.length > 50) this.crashLog.shift();
      const fx = w.effects;
      fx.flash(e.x, 1, e.z, 4 + e.impact * 0.3);
      fx.sparks(e.x, 0.8, e.z, Math.round(10 + e.impact * 1.5));
      const cols = [e.a.paint, e.b?.paint ?? '#888888'].map((c) => new THREE.Color(c).getHex());
      fx.debris(e.x, 0.7, e.z, Math.round(6 + e.impact), [...cols, 0x222222, 0xbfd8e8], mode === 'chaos' ? 1.4 : 1);
      fx.smoke(e.x, 0.8, e.z, { n: 6, color: 0x8a8a8a, size: 1.6 });
      fx.dust(e.x, e.z, 8);
      fx.ring(e.x, e.z, 3 + e.impact * 0.3, 0xffb040, 0.6);
    }));
    this.offs.push(ev.on('skid', ({ v }) => w.effects.skid(v.x, v.z, v.h, 1.6)));
    this.offs.push(ev.on('delivered', ({ v }) => { if (this.state === 'playing') w.effects.ring(v.x, v.z, 2.5, 0x6dffb0, 0.5); }));
    this.offs.push(ev.on('towArrived', ({ incident }) => w.effects.dust(incident.x, incident.z, 6)));
  }

  private warmUp(seconds: number, resetStats = true) {
    const w = this.world!;
    // denser spawning while warming so the player starts with queues at the red lights
    const m = w.sim.spawnMultiplier;
    w.sim.spawnMultiplier = m * 2.2;
    for (let i = 0; i < seconds * 30; i++) w.fixedStep(FIXED_DT);
    w.sim.spawnMultiplier = m;
    if (resetStats) {
      w.sim.delivered = 0; w.sim.accidents = 0; w.sim.gaveUp = 0; w.sim.redRuns = 0;
      w.peds.closeCalls = 0; w.peds.hits = 0; w.peds.crossed = 0;
    }
  }

  private disposeSession() {
    for (const o of this.offs) o();
    this.offs = [];
    this.session?.dispose();
    this.session = null;
    this.tut = null;
    this.selected = null;
    this.hovered = null;
    this.selectedVehicle = null;
  }

  goMenu(first = false) {
    if (this.state === 'playing' || this.state === 'paused') this.platform.gameplayStop();
    this.ui.hideHud();
    if (first || !this.world || this.state === 'results' || this.state === 'playing' || this.state === 'paused') {
      const lvl = levelById(this.menuWorldLevel) ?? LEVELS[0];
      this.buildWorld(lvl, 'menu', 11);
      for (const c of this.world!.signals) c.mode = 'auto';
      this.warmUp(30);
      const b = this.world!.net.bounds;
      this.cam.jumpTo((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, IS_TOUCH ? 62 : 56);
    }
    this.cam.autoOrbit = 0.035;
    this.cam.inputEnabled = false;
    this.state = 'menu';
    this.userPaused = false;
    this.speed = 1;
    this.ui.showMenu(this.save.data);
    this.audio.startMusic();
  }

  startLevel(mode: Mode, id: number, opts: { tutorial?: boolean; warm?: number } = {}) {
    const level = levelById(id) ?? LEVELS[0];
    this.mode = mode;
    this.ui.clearScreen();
    this.buildWorld(level, mode);
    const w = this.world!;
    for (const c of w.signals) { c.mode = 'manual'; c.independent = mode === 'chaos'; }
    if (mode === 'sandbox') this.applySandboxVisuals();
    // short warm-up so queues already wait at the red lights: first decision within seconds
    this.warmUp(opts.warm ?? (mode === 'chaos' ? 8 : level.id === 1 ? 22 : 12));
    const hooks = this.sessionHooks();
    this.session = new Session(mode, level, w, this.save.data, hooks, this.sandbox);
    const f = this.playFocus();
    this.cam.jumpTo(f.x, f.z, f.zoom, Math.PI / 4);
    this.cam.autoOrbit = 0;
    this.cam.inputEnabled = true;
    this.speed = 1;
    this.userPaused = false;
    this.slowT = 0;
    this.state = 'playing';
    this.ui.showHud(mode);
    if (mode === 'sandbox') this.ui.showSandbox(this.sandbox);
    const tutorial = opts.tutorial ?? (mode === 'career' && !!level.tutorial && !this.save.data.tutorialDone);
    if (tutorial) {
      this.tut = { step: 0, t: 0, switches: 0, delivered: 0 };
      this.session.tutorialActive = true;
      this.showTutStep();
    } else {
      const sub = t(mode === 'career' ? level.hint : mode === 'chaos' ? tk('Every light is independent. Cause pile-ups for combos — never hurt pedestrians.') : mode === 'emergency' ? tk('Give sirens a green path. Get them there on time.') : tk('Play with the sliders on the right.'));
      this.ui.banner(mode === 'career' ? `${t('Level {n}', { n: level.id })}: ${t(level.name)}` : `${modeInfo(mode).title} · ${t(level.name)}`, sub);
    }
    this.save.data.lastLevel = mode === 'career' ? level.id : this.save.data.lastLevel;
    this.save.data.hasSession = true;
    this.save.save();
    this.platform.gameplayStart();
    this.audio.whoosh();
  }

  /** Camera framing that covers every controllable junction. */
  private playFocus() {
    const js = [...this.world!.net.junctions.values()].filter((j) => j.kind !== 'edge');
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const j of js) { minX = Math.min(minX, j.x); maxX = Math.max(maxX, j.x); minZ = Math.min(minZ, j.z); maxZ = Math.max(maxZ, j.z); }
    if (!js.length) { minX = maxX = minZ = maxZ = 0; }
    const aspect = innerWidth / Math.max(1, innerHeight);
    // isometric footprint: the box's diagonal extent matters more than its axis extent
    const ext = Math.hypot(maxX - minX, maxZ - minZ);
    const need = Math.max(ext * 0.5 / Math.min(aspect, 1.6) * 1.05, ext * 0.38) + 16;
    return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, zoom: clamp(need, 24, 70) };
  }

  private applySandboxVisuals() {
    this.env.apply(this.sandbox.timeOfDay);
    this.setRain(this.sandbox.weather === 'rain' ? 0.8 : 0);
  }

  private sessionHooks(): SessionHooks {
    return {
      toast: (t, k, i) => this.ui.toast(t, k, i),
      float: (x, z, t, k) => this.floatAt(x, z, t, k),
      banner: (t, s) => this.ui.banner(t, s),
      shake: (a) => { if (!this.save.data.settings.reducedMotion) this.cam.shake(a); },
      slowmo: (x, z, d) => {
        if (this.save.data.settings.reducedMotion || this.slowT > 0) return;
        this.slowT = d;
        if (this.mode === 'chaos') this.cam.focus(x, z, Math.min(this.cam.zoom, 30));
      },
      sound: (n, x, z, a) => this.playSound(n, x, z, a),
      setRain: (r) => this.setRain(r),
      setTimeOfDay: (t) => this.env.apply(t),
      roadworks: (x, z, on, id) => this.props.roadworks(x, z, on, id),
      ducks: (list) => {
        this.props.setDucks(list, this.realTime);
        if (list.length && Math.random() < 0.03) this.playSound('quack', list[0].x, list[0].z);
      },
    };
  }

  private setRain(r: number) {
    this.env.setRain(r);
    this.wetTarget = r > 0 ? 1 : 0;
  }

  private finishSession() {
    const s = this.session!;
    const r = s.result!;
    const d = this.save.data;
    d.money += r.money;
    d.totalEarned += r.money;
    d.stats.delivered += r.delivered;
    d.stats.crashes += r.accidents;
    d.stats.playSeconds += Math.round(r.time);
    d.stats.lightsSwitched += s.lightsSwitched;
    if (r.mode === 'career') {
      const prev = d.levels[r.levelId] ?? { stars: 0, bestScore: 0, bestEfficiency: 0, bestDelivered: 0, bestAvgWait: 0, completed: false };
      d.levels[r.levelId] = {
        stars: Math.max(prev.stars, r.stars),
        bestScore: Math.max(prev.bestScore, r.passed ? r.score : 0),
        bestEfficiency: Math.max(prev.bestEfficiency, Math.round(r.efficiency)),
        bestDelivered: Math.max(prev.bestDelivered, r.delivered),
        bestAvgWait: r.passed ? (prev.bestAvgWait ? Math.min(prev.bestAvgWait, r.avgWait) : r.avgWait) : prev.bestAvgWait,
        completed: prev.completed || r.passed,
      };
      if (r.passed) d.lastLevel = Math.min(LEVELS.length, r.levelId + 1);
    } else if (r.mode === 'chaos') d.chaosBest = Math.max(d.chaosBest, r.score);
    else if (r.mode === 'emergency') d.emergencyBest = Math.max(d.emergencyBest, r.score);
    this.save.save();
    this.save.flush();
    this.platform.gameplayStop();
    if (r.stars >= 3) this.platform.happytime();
    this.state = 'results';
    this.ui.hideVehicle();
    this.ui.hideTutorial();
    this.ui.setMarkers([]);
    if (r.passed) this.audio.levelComplete(); else this.audio.fail();
    for (let i = 0; i < r.stars; i++) setTimeout(() => this.audio.star(i), 300 + i * 300);
    const hasNext = r.mode === 'career' && r.levelId < LEVELS.length;
    this.ui.showResults(r, this.level.name, hasNext);
  }

  // ------------------------------------------------------------------ UI actions
  private actions(): UIActions {
    return {
      sound: (n) => (n === 'click' ? this.audio.uiClick() : n === 'hover' ? this.audio.uiHover() : n === 'back' ? this.audio.uiBack() : this.audio.error()),
      continueGame: () => this.startLevel('career', Math.min(this.save.data.lastLevel, LEVELS.length)),
      play: () => this.startLevel('career', this.ui.nextCareerLevel(this.save.data)),
      openMode: (m) => { this.state = 'select'; this.ui.showLevelSelect(this.save.data, m); },
      startLevel: (m, id) => this.startLevel(m, id),
      buyUpgrade: (id) => this.buyUpgrade(id),
      setSetting: (k, v) => this.setSetting(k, v),
      setLanguage: (l) => {
        this.save.data.settings.lang = l;
        this.save.save();
        this.applyLanguage();
      },
      resetSave: () => { this.save.reset(); this.ui.toast(t('Progress reset'), 'info', '↺'); this.goMenu(); },
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => this.afterBreak(() => this.startLevel(this.mode, this.level.id, { tutorial: false })),
      quit: () => this.afterBreak(() => this.goMenu()),
      next: () => this.afterBreak(() => this.startLevel('career', Math.min(LEVELS.length, this.level.id + 1))),
      setSpeed: (n) => { this.speed = n; if (this.userPaused) this.togglePause(); },
      togglePause: () => this.togglePause(),
      cameraReset: () => {
        if (!this.world) return;
        const f = this.playFocus();
        this.cam.focus(f.x, f.z, f.zoom);
      },
      zoom: (f) => this.cam.zoomBy(f),
      rotate: (a) => this.cam.rotateBy(a),
      sandboxChange: (p) => {
        Object.assign(this.sandbox, p);
        if (this.session && this.mode === 'sandbox') {
          this.session.applySandbox();
          this.applySandboxVisuals();
        }
      },
      sandboxEvent: (id: EventId) => this.session?.startEvent(id),
      skipTutorial: () => this.endTutorial(true),
      closeVehicle: () => { this.selectedVehicle = null; this.ui.hideVehicle(); },
      towVehicle: () => {
        const v = this.selectedVehicle;
        if (!v || !this.world || !this.session) return;
        if (v.broken > 0) {
          this.world.sim.towNow(v);
          this.session.money = Math.max(0, this.session.money - 20);
          this.floatAt(v.x, v.z, t('Towed −$20'), 'info');
          this.world.effects.dust(v.x, v.z, 8);
        }
        this.selectedVehicle = null;
        this.ui.hideVehicle();
      },
      junctionMode: (m) => {
        const ctrl = this.selected?.junction.signal;
        if (!ctrl || !this.session) return;
        if (this.session.setJunctionMode(ctrl, m)) {
          this.ui.toast(t(m === 'manual' ? tk('Manual control') : m === 'auto' ? tk('Auto timer on') : tk('Smart sensors on')), 'info', m === 'manual' ? '✋' : m === 'auto' ? '⏱' : '📡');
        } else this.audio.error();
      },
      openUpgrades: () => { this.state = 'select'; this.ui.showUpgrades(this.save.data); },
      openSettings: () => this.ui.showSettings(this.save.data.settings, this.state === 'paused'),
      backToMenu: () => { this.state = 'menu'; this.ui.showMenu(this.save.data); },
    };
  }

  /** Natural break: a midgame ad may play (platform enforces play-time and cooldown). Never during the tutorial. */
  private async afterBreak(then: () => void) {
    const fromResults = this.state === 'results';
    if (fromResults && !this.tut) {
      this.ui.clearScreen();
      await this.platform.midgame();
    }
    then();
  }

  private buyUpgrade(id: UpgradeId) {
    const u = UPGRADES.find((x) => x.id === id);
    const d = this.save.data;
    if (!u || (d.upgrades[id] ?? 0) > 0 || d.money < u.cost) { this.audio.error(); return; }
    if (u.requires && !(d.upgrades[u.requires] ?? 0)) { this.audio.error(); return; }
    d.money -= u.cost;
    d.upgrades[id] = 1;
    this.save.save();
    this.audio.coin();
    this.ui.showUpgrades(d);
    this.ui.toast(t('{name} installed!', { name: t(u.name) }), 'good', u.icon);
  }

  private setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
    this.save.data.settings[k] = v;
    this.save.save();
    if (k === 'music' || k === 'sfx' || k === 'ambience') this.applyVolumes();
    if (k === 'quality') this.applyQuality();
    if (k === 'showFps' && !v) this.ui.setFps(null);
  }

  /** Settings choice, else the CrazyGames locale, else the browser language, else English. */
  private applyLanguage() {
    const pref = this.save.data.settings.lang;
    const l: Lang = pref !== 'auto' ? pref : langFromLocale(this.platform.locale ?? navigator.language);
    setLang(l);
  }

  /** Re-renders whatever is on screen in the new language. */
  private relocalize() {
    const cur = this.ui.current;
    if (cur === 'settings') this.ui.showSettings(this.save.data.settings, this.state === 'paused');
    else if (cur === 'menu') this.ui.showMenu(this.save.data);
    if (this.session && (this.state === 'playing' || this.state === 'paused')) {
      this.ui.showHud(this.mode);
      if (this.mode === 'sandbox') this.ui.showSandbox(this.sandbox);
    }
  }

  private applyVolumes() {
    const s = this.save.data.settings;
    this.audio.setVolumes(s.music, s.sfx, s.ambience);
  }

  private applyQuality() {
    const q = this.save.data.settings.quality;
    const shadows = q !== 'low';
    this.env.sun.castShadow = shadows;
    if (q === 'low') this.dpr = Math.min(1, this.maxDpr);
    else if (q === 'medium') this.dpr = Math.min(1.25, this.maxDpr);
    else if (q === 'high') this.dpr = this.maxDpr;
    else this.dpr = Math.min(this.maxDpr, IS_TOUCH ? 1.5 : 2);
    this.renderer.setPixelRatio(this.dpr);
    this.resize();
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    if (this.state === 'playing') this.platform.gameplayStop();
    this.state = 'paused';
    this.audio.setPaused(true);
    this.ui.showPause(this.mode, this.level.name, true);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.clearScreen();
    this.audio.setPaused(false);
    this.last = performance.now();
    this.platform.gameplayStart();
  }

  togglePause() {
    if (this.state !== 'playing') return;
    this.userPaused = !this.userPaused;
    this.ui.toast(t(this.userPaused ? tk('Paused — press Space to resume') : tk('Resumed')), 'info', this.userPaused ? '❚❚' : '▶');
  }

  /** M key: cycle the selected junction through the signal modes the player owns. */
  private cycleJunctionMode() {
    const ctrl = this.selected?.junction.signal;
    const s = this.session;
    if (!ctrl || !s || ctrl.independent || this.mode === 'chaos') { this.audio.error(); return; }
    const modes: ('manual' | 'auto' | 'smart')[] = ['manual'];
    if (s.has('autoTimers')) modes.push('auto');
    if (s.has('smartSensors')) modes.push('smart');
    if (modes.length === 1) { this.ui.toast(t('Buy Auto Timers to unlock signal modes'), 'info', '🔒'); this.audio.error(); return; }
    const m = modes[(modes.indexOf(ctrl.mode) + 1) % modes.length];
    if (s.setJunctionMode(ctrl, m)) this.ui.toast(t(m === 'manual' ? tk('Manual control') : m === 'auto' ? tk('Auto timer on') : tk('Smart sensors on')), 'info', m === 'manual' ? '✋' : m === 'auto' ? '⏱' : '📡');
    else this.audio.error();
  }

  // ------------------------------------------------------------------ input
  private onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.code === 'Escape') {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused' && this.ui.current === 'pause') this.resume();
      else if (this.state === 'paused') this.ui.showPause(this.mode, this.level.name, true);
      else if (this.state === 'select' || this.ui.current === 'settings') { this.state = 'menu'; this.ui.showMenu(this.save.data); }
      return;
    }
    if (this.state !== 'playing') return;
    if (e.code === 'Space') { e.preventDefault(); this.togglePause(); }
    else if (e.code === 'Digit1' || e.code === 'Numpad1') this.speed = 1;
    else if (e.code === 'Digit2' || e.code === 'Numpad2') this.speed = 2;
    else if (e.code === 'Digit3' || e.code === 'Numpad3') this.speed = 3;
    else if (e.code === 'KeyM') { this.cycleJunctionMode(); return; }
    else return;
    if (e.code.startsWith('Digit') || e.code.startsWith('Numpad')) { if (this.userPaused) this.userPaused = false; }
  };

  private onVisibility = () => {
    if (document.hidden) {
      this.save.flush();
      if (this.state === 'playing') this.pause();
    }
  };

  private project(x: number, y: number, z: number): { x: number; y: number; on: boolean } {
    this._v.set(x, y, z).project(this.cam.camera);
    const r = this.canvasRect;
    return { x: r.left + (this._v.x * 0.5 + 0.5) * r.width, y: r.top + (-this._v.y * 0.5 + 0.5) * r.height, on: Math.abs(this._v.x) < 1.05 && Math.abs(this._v.y) < 1.05 };
  }

  /** Finds the signal head under a screen point, using generous hit areas on the housing and stop line. */
  private pickHead(x: number, y: number, touch: boolean): SignalHead | null {
    const w = this.world;
    if (!w) return null;
    const thr = touch ? 60 : 46;
    let best: SignalHead | null = null, bestD = thr;
    for (const a of w.signalR.anchors) {
      for (const p of [a.housing, a.stopBar]) {
        const s = this.project(p.x, p.y, p.z);
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < bestD) { bestD = d; best = a.head; }
      }
    }
    if (best) return best;
    // world-space fallback: a ground click near a stop line
    const g = this.cam.groundAt(x, y, this.canvasRect);
    let bw = 4.5;
    for (const a of w.signalR.anchors) {
      const d = Math.hypot(a.stopBar.x - g.x, a.stopBar.z - g.z);
      if (d < bw) { bw = d; best = a.head; }
    }
    return best;
  }

  private onHover(x: number, y: number) {
    if (this.state !== 'playing' || IS_TOUCH) return;
    const h = this.pickHead(x, y, false);
    if (h !== this.hovered) {
      this.hovered = h;
      if (h) this.audio.uiHover();
    }
    this.canvas.classList.toggle('pointer', !!h);
  }

  private onTap(x: number, y: number, touch: boolean) {
    if (this.state !== 'playing' || !this.session || !this.world) return;
    this.audio.unlock();
    const head = this.pickHead(x, y, touch);
    if (head) {
      const r = this.session.tapHead(head);
      this.selected = head;
      const a = this.world.signalR.anchors.find((q) => q.head === head);
      const pan = this.panOf(head.x, head.z);
      if (r === 'malfunction') this.audio.error();
      else if (r === 'repair') this.audio.uiClick();
      else this.audio.lightSwitch(r === 'go' ? 'green' : r === 'stop' ? 'red' : 'yellow', pan);
      if (a) this.world.effects.ring(a.stopBar.x, a.stopBar.z, 3.2, r === 'stop' ? 0xff5a4a : 0x6dffb0, 0.45);
      if (this.tut && this.tut.step === 0) this.advanceTut();
      return;
    }
    const g = this.cam.groundAt(x, y, this.canvasRect);
    const v = this.world.sim.vehicleAt(g.x, g.z, touch ? 4.5 : 3.2);
    if (v) {
      this.selectedVehicle = v;
      this.vpanelT = 0;
      this.refreshVehiclePanel();
      this.audio.uiClick();
      return;
    }
    this.selected = null;
    if (this.selectedVehicle) { this.selectedVehicle = null; this.ui.hideVehicle(); }
  }

  private refreshVehiclePanel() {
    const v = this.selectedVehicle;
    if (!v || v.state === 'done' || !this.world?.sim.vehicles.includes(v)) {
      this.selectedVehicle = null;
      this.ui.hideVehicle();
      return;
    }
    const status = t(v.state === 'crashed' ? tk('Wrecked — waiting for the tow') : v.broken > 0 ? tk('Broken down') : v.status);
    this.ui.showVehicle({
      kind: t(v.spec.label), persIcon: v.pers.icon, persLabel: t(v.pers.label),
      quip: v.quip ? t(v.quip) : '…', status, speed: v.speedKmh, wait: v.wait, patience: v.patience, dest: v.dest?.name ?? '—',
      broken: v.broken > 0, emergency: v.emergency,
    });
  }

  // ------------------------------------------------------------------ tutorial
  private showTutStep() {
    if (!this.tut) return;
    const s = TUTORIAL[this.tut.step];
    this.ui.showTutorial(this.tut.step + 1, TUTORIAL.length, t(s.msg), t(s.detail));
  }

  private advanceTut() {
    if (!this.tut) return;
    this.tut.step++;
    this.tut.t = 0;
    this.tut.delivered = this.session?.delivered ?? 0;
    this.tut.switches = this.session?.lightsSwitched ?? 0;
    this.audio.objective();
    if (this.tut.step >= TUTORIAL.length) this.endTutorial(false);
    else this.showTutStep();
  }

  private endTutorial(skipped: boolean) {
    if (!this.tut) return;
    this.tut = null;
    if (this.session) this.session.tutorialActive = false;
    this.ui.hideTutorial();
    this.save.data.tutorialDone = true;
    this.save.save();
    this.ui.toast(skipped ? t('Tutorial skipped') : t('Tutorial complete — deliver {n} vehicles!', { n: this.session?.goal ?? 25 }), 'good', '🎓');
  }

  private updateTutorial(dt: number) {
    const t = this.tut, s = this.session, w = this.world;
    if (!t || !s || !w) return;
    t.t += dt;
    let pointAt: SignalHead | null = null;
    if (t.step === 0) {
      pointAt = s.hottestHead() ?? w.heads.find((h) => h.state === 'red') ?? null;
    } else if (t.step === 1) {
      if (s.delivered - t.delivered >= 3 || t.t > 14) this.advanceTut();
    } else if (t.step === 2) {
      if (t.t > 7 && s.lightsSwitched - t.switches >= 1) this.advanceTut();
      else if (t.t > 5) pointAt = s.hottestHead();
      if (t.t > 20) this.advanceTut();
    } else if (t.step === 3) {
      if (t.t > 8) this.advanceTut();
    }
    if (pointAt && this.tut) {
      const a = w.signalR.anchors.find((q) => q.head === pointAt);
      if (a) {
        const p = this.project(a.housing.x, a.housing.y, a.housing.z);
        this.ui.setPointer(p.x, p.y);
        return;
      }
    }
    this.ui.setPointer(null);
  }

  // ------------------------------------------------------------------ audio helpers
  private panOf(x: number, z: number) {
    this._v.set(x, 0, z).project(this.cam.camera);
    return clamp(this._v.x, -1, 1) * 0.8;
  }

  private volOf(x: number, z: number) {
    const d = Math.hypot(x - this.cam.target.x, z - this.cam.target.y);
    const r = this.cam.visibleRadius;
    return clamp(1.25 - d / r, 0.08, 1) * clamp(42 / this.cam.zoom, 0.45, 1.15);
  }

  private playSound(name: string, x?: number, z?: number, a?: number) {
    const au = this.audio;
    const pos = x !== undefined && z !== undefined;
    const vol = pos ? this.volOf(x!, z!) : 1;
    const pan = pos ? this.panOf(x!, z!) : 0;
    switch (name) {
      case 'honk': au.honk(vol * 0.8, pan, a ?? 1); break;
      case 'skid': au.skid(vol, pan); break;
      case 'crash': au.crash(a ?? 5, vol, pan); break;
      case 'delivered': if (this.state === 'playing') au.delivered(Math.min(8, a ?? 0)); break;
      case 'combo': au.combo(a ?? 2); break;
      case 'pedYelp': au.pedYelp(pan, vol * (a ?? 1)); break;
      case 'quack': au.quack(pan); break;
      case 'objective': au.objective(); break;
      case 'warning': au.warning(); break;
      case 'error': au.error(); break;
      case 'coin': au.coin(); break;
      default: break;
    }
  }

  private floatAt(x: number, z: number, text: string, kind: 'money' | 'bad' | 'combo' | 'info') {
    if (this.state !== 'playing') return;
    const p = this.project(x, 3, z);
    if (!p.on) return;
    this.ui.float(p.x, p.y, text, kind);
  }

  // ------------------------------------------------------------------ main loop
  start() {
    this.last = performance.now();
    const tick = (t: number) => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, Math.max(0, (t - this.last) / 1000));
      this.last = t;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private get simRunning() {
    if (this.screenshotPaused || this.adPaused) return false;
    if (this.state === 'menu' || this.state === 'select' || this.state === 'results') return true;
    return this.state === 'playing' && !this.userPaused;
  }

  frame(dt: number) {
    const w = this.world;
    if (!w) return;
    this.realTime += dt;
    let scale = this.state === 'playing' ? this.speed : 1;
    if (this.slowT > 0) { this.slowT -= dt; scale *= 0.28; }
    if (this.simRunning) {
      this.acc += dt * scale;
      let n = 0;
      const t0 = performance.now();
      while (this.acc >= FIXED_DT && n < 10) {
        w.fixedStep(FIXED_DT);
        if (this.state === 'playing' && this.session) {
          this.session.step(FIXED_DT);
          if (this.session.ended) break;
        }
        this.acc -= FIXED_DT;
        n++;
      }
      if (n >= 10) this.acc = 0;
      if (n) this.simMs = this.simMs * 0.9 + ((performance.now() - t0) / n) * 0.1;
      w.effects.update(dt * Math.min(scale, 1.5), this.cam.camera);
      this.session?.frame();
      this.ambientFx(dt);
      if (this.state === 'playing') {
        this.platform.tickPlay(dt);
        this.updateTutorial(dt);
      }
      if (this.session?.ended && this.state === 'playing') this.finishSession();
    }
    // camera, environment, wetness
    this.cam.update(dt);
    this.env.update(dt, this.cam.target.x, this.cam.target.y, this.cam.visibleRadius, this.cam.camera);
    this.wet += (this.wetTarget - this.wet) * Math.min(1, dt * 0.4);
    this.mats.uniforms.uWet.value = this.wet;
    this.mats.uniforms.uNight.value = this.env.night;
    this.mats.uniforms.uTime.value = this.realTime;
    this.cam.camera.getWorldDirection(this.mats.uniforms.uViewDir.value);
    const cutGoal = this.state === 'playing' || this.state === 'paused' ? 1 : 0;
    this.mats.uniforms.uCut.value += (cutGoal - this.mats.uniforms.uCut.value) * Math.min(1, dt * 4);
    // interaction visuals
    const focusHead = this.state === 'playing' ? this.hovered ?? this.selected : null;
    w.signalR.hovered = this.state === 'playing' ? this.hovered : null;
    w.signalR.selected = this.state === 'playing' ? this.selected : null;
    w.overlay.show(focusHead, this.realTime);
    w.vehicleR.highlightId = this.selectedVehicle?.id ?? -1;
    w.render(this.simRunning ? this.acc / FIXED_DT : 0, this.realTime, this.cam.camera, this.env.night);
    if (this.props.group.children.length > 1 || (this.session && this.session.activeEvents.some((e) => e.id === 'ducks'))) { /* ducks animated via session.frame */ }
    this.renderer.render(this.scene, this.cam.camera);
    this.updateOverlayUi(dt);
    this.updateAudio(dt);
    this.updatePerf(dt);
  }

  private ambientFx(dt: number) {
    const w = this.world!;
    this.fxT -= dt;
    if (this.fxT > 0) return;
    this.fxT = 0.35;
    let n = 0;
    for (const v of w.sim.vehicles) {
      if (v.state === 'crashed' && n < 8) {
        n++;
        w.effects.smoke(v.x, v.y + 1.2, v.z, { n: 1, color: 0x6e6e6e, size: 1.1, rise: 1.6, life: 2.2, alpha: 0.45 });
      }
      if (v.broken > 0 && n < 10) {
        n++;
        w.effects.smoke(v.x + Math.sin(v.h) * v.length * 0.4, 1.2, v.z + Math.cos(v.h) * v.length * 0.4, { n: 1, color: 0xdedede, size: 0.8, rise: 1.4, life: 1.6, alpha: 0.5 });
      }
    }
    const r = this.cam.visibleRadius * 1.2;
    for (const c of w.city.chimneys) {
      if (Math.hypot(c.x - this.cam.target.x, c.z - this.cam.target.y) > r) continue;
      if (Math.random() < 0.6) w.effects.smoke(c.x, c.y, c.z, { n: 1, color: 0xcfcac2, size: 1.4, rise: 2.2, life: 3.5, alpha: 0.35, spread: 0.3 });
    }
  }

  private markerT = 0;
  private updateOverlayUi(dt: number) {
    const s = this.session, w = this.world;
    if (this.state !== 'playing' || !s || !w) return;
    this.canvasRect = this.canvas.getBoundingClientRect();
    this.ui.updateHud({
      levelLabel: this.mode === 'career' ? t('Level {n}', { n: this.level.id }) : `${modeInfo(this.mode).title.toUpperCase()} · ${t(this.level.name)}`,
      title: t(this.mode === 'career' ? this.level.name : this.mode === 'chaos' ? tk('Unleash the chaos') : this.mode === 'emergency' ? tk('Clear the way') : tk('Free play')),
      objectives: s.objectiveStatus(),
      progress: this.mode === 'career' ? s.delivered / s.goal : this.mode === 'emergency' ? s.emergencyOnTime / s.goal : this.mode === 'chaos' ? s.time / s.duration : -1,
      efficiency: s.efficiency,
      effReason: s.effReason,
      timeLeft: s.timeLeft,
      money: s.money,
      score: s.score,
      speed: this.speed,
      paused: this.userPaused,
      combo: s.combo,
    });
    if (this.selectedVehicle) {
      this.vpanelT -= dt;
      if (this.vpanelT <= 0) { this.vpanelT = 0.25; this.refreshVehiclePanel(); }
    }
    // world-anchored markers
    this.markerT -= dt;
    if (this.markerT > 0) return;
    this.markerT = 0.05;
    const list: { x: number; y: number; text: string; kind: 'warn' | 'queue' | 'emoji' }[] = [];
    for (const a of w.signalR.anchors) {
      const h = a.head;
      if (h.state === 'green' || h.queue < 3 || h.maxWait < 14) continue;
      const p = this.project(a.stopBar.x, 1.5, a.stopBar.z);
      if (!p.on) continue;
      list.push({ x: p.x, y: p.y, text: h.maxWait > 35 ? `! ${Math.round(h.maxWait)}s` : `⏳ ${Math.round(h.maxWait)}s`, kind: h.maxWait > 35 ? 'warn' : 'queue' });
      if (list.length >= 8) break;
    }
    for (const c of w.signals) {
      if (!c.malfunction) continue;
      const p = this.project(c.junction.x, 4, c.junction.z);
      if (p.on) list.push({ x: p.x, y: p.y, text: `⚡ ${t('Tap a light to repair')}`, kind: 'warn' });
    }
    let angry = 0;
    for (const v of w.sim.vehicles) {
      if (v.state !== 'drive') continue;
      let text = '';
      if (v.broken > 0) text = '🛠';
      else if (v.siren) text = '🚨';
      else if (v.patience < 0.3 && v.v < 0.5 && angry < 6) { text = '😠'; angry++; }
      if (!text) continue;
      const p = this.project(v.x, v.spec.height + 1.2, v.z);
      if (p.on) list.push({ x: p.x, y: p.y, text, kind: 'emoji' });
      if (list.length > 22) break;
    }
    this.ui.setMarkers(list);
  }

  private updateAudio(dt: number) {
    const w = this.world;
    if (!w) return;
    let moving = 0, idle = 0;
    const r = this.cam.visibleRadius;
    const sirens: { id: number; vol: number; pan: number; kind: string }[] = [];
    for (const v of w.sim.vehicles) {
      const d = Math.hypot(v.x - this.cam.target.x, v.z - this.cam.target.y);
      if (d < r) { if (v.v > 2) moving++; else idle++; }
      if (v.siren && v.state === 'drive') sirens.push({ id: v.id, vol: this.volOf(v.x, v.z), pan: this.panOf(v.x, v.z), kind: v.kind });
    }
    const audible = this.state !== 'loading';
    this.audio.updateAmbience(dt, { moving: audible ? moving : 0, idle: audible ? idle : 0, rain: w.sim.cfg.rain, peds: w.peds.peds.length, zoom: this.cam.zoom });
    sirens.sort((a, b) => b.vol - a.vol);
    this.audio.updateSirens(this.state === 'playing' || this.state === 'menu' ? sirens.slice(0, 2) : []);
  }

  private updatePerf(dt: number) {
    const f = this.fpsAcc;
    f.t += dt; f.n++;
    if (f.t >= 0.5) { f.fps = f.n / f.t; f.ms = (f.t / f.n) * 1000; f.t = 0; f.n = 0; }
    const info = this.renderer.info;
    const diag = {
      renderer: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
      frame: ++this.frameNo, fps: Math.round(f.fps), frameMs: +f.ms.toFixed(2), simMs: +this.simMs.toFixed(3), dpr: this.dpr,
      vehicles: this.world?.sim.vehicles.length ?? 0, peds: this.world?.peds.peds.length ?? 0, state: this.state,
      physics: this.rapier ? 'rapier' : 'simple',
    };
    (window as unknown as Record<string, unknown>).__THREE_GAME_DIAGNOSTICS__ = diag;
    if (this.save.data.settings.showFps) this.ui.setFps(`${diag.fps} fps · ${diag.frameMs} ms · sim ${diag.simMs} ms · ${diag.vehicles} cars · ${diag.renderer.calls} calls · dpr ${this.dpr.toFixed(2)}`);
    // adaptive resolution (auto quality only)
    if (this.save.data.settings.quality !== 'auto' || this.screenshotPaused) return;
    this.frameTimes.push(dt);
    this.dprTimer += dt;
    if (this.dprTimer < 2) return;
    this.dprTimer = 0;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes = [];
    const med = sorted[Math.floor(sorted.length / 2)] ?? 0.016;
    const target = IS_TOUCH ? 1 / 30 : 1 / 55;
    let next = this.dpr;
    if (med > target * 1.15) next = Math.max(0.7, this.dpr - 0.2);
    else if (med < target * 0.7) next = Math.min(this.maxDpr, this.dpr + 0.1);
    if (Math.abs(next - this.dpr) > 0.01) {
      this.dpr = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  private resize = () => {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.cam.resize(w, h);
    this.canvasRect = this.canvas.getBoundingClientRect();
  };

  // ------------------------------------------------------------------ test hooks
  private installHooks() {
    const states = ['menu', 'playing', 'tutorial', 'chaos', 'sandbox', 'emergency', 'night', 'rain', 'paused', 'results', 'level-select', 'upgrades', 'settings', 'vehicle-panel',
      ...LEVELS.map((l) => `level-${l.id}`)];
    const hooks = {
      states,
      setState: async (name: string) => {
        if (!states.includes(name)) throw new Error(`Unknown state "${name}". Known: ${states.join(', ')}`);
        await this.ready;
        this.screenshotPaused = false;
        this.save.data.tutorialDone = true;
        switch (name) {
          case 'menu': this.state = 'results'; this.goMenu(); break;
          case 'playing': this.startLevel('career', 2, { tutorial: false, warm: 40 }); this.selectBusy(); break;
          case 'tutorial': this.startLevel('career', 1, { tutorial: true }); break;
          case 'chaos': this.startLevel('chaos', 4, { warm: 30 }); this.forceChaos(); break;
          case 'sandbox': this.startLevel('sandbox', 3, { warm: 30 }); break;
          case 'emergency': this.startLevel('emergency', 2, { warm: 20 }); this.session?.dispatchEmergency('ambulance'); this.session?.dispatchEmergency('firetruck'); this.warmUp(4, false); break;
          case 'night': this.startLevel('career', 4, { tutorial: false, warm: 35 }); this.env.apply('night'); break;
          case 'rain': this.startLevel('career', 2, { tutorial: false, warm: 35 }); this.session?.startEvent('rain'); this.wet = 1; break;
          case 'paused': this.startLevel('career', 2, { tutorial: false, warm: 30 }); this.pause(); break;
          case 'results': {
            this.startLevel('career', 1, { tutorial: false, warm: 30 });
            const s = this.session!;
            s.delivered = s.goal; s.score = 640; s.money = 185;
            s.finish(true, t('Objective complete!'));
            this.finishSession();
            break;
          }
          case 'level-select': this.state = 'results'; this.goMenu(); this.state = 'select'; this.ui.showLevelSelect(this.save.data, 'career'); break;
          case 'upgrades': this.state = 'results'; this.goMenu(); this.state = 'select'; this.ui.showUpgrades(this.save.data); break;
          case 'settings': this.state = 'results'; this.goMenu(); this.ui.showSettings(this.save.data.settings, false); break;
          case 'vehicle-panel': {
            this.startLevel('career', 3, { tutorial: false, warm: 30 });
            const v = this.world!.sim.vehicles.find((q) => q.state === 'drive' && q.pers.id === 'impatient') ?? this.world!.sim.vehicles[0];
            if (v) { this.selectedVehicle = v; this.cam.jumpTo(v.x, v.z, 24); this.refreshVehiclePanel(); }
            break;
          }
          default: {
            const id = Number(name.split('-')[1]);
            this.startLevel('career', id, { tutorial: false, warm: 35 });
          }
        }
        // let the frame loop render once with the new state
        this.frame(0.016);
        return { state: name };
      },
      setPausedForScreenshot: (p: boolean) => { this.screenshotPaused = p; },
      /** Screen positions and states of every signal head (for input tests). */
      heads: () => (this.world?.signalR.anchors ?? []).map((a) => {
        const p = this.project(a.housing.x, a.housing.y, a.housing.z);
        return { x: p.x, y: p.y, on: p.on, state: a.head.state, queue: a.head.queue, junction: a.head.junction.id };
      }),
      session: () => this.session && ({ time: this.session.time, delivered: this.session.delivered, switched: this.session.lightsSwitched, tutorialStep: this.tut?.step ?? -1, state: this.state, speed: this.speed, paused: this.userPaused, ui: this.ui.current }),
      setReducedMotion: (r: boolean) => { this.save.data.settings.reducedMotion = r; },
      hideDebugUi: () => this.ui.setFps(null),
      seed: (n: number) => { this.seedOverride = n; },
      /** Benchmarks the sim + renderer with N vehicles on a large map; returns timing stats. */
      bench: async (n: number, seconds = 5, levelId = 4) => {
        await this.ready;
        this.save.data.tutorialDone = true;
        this.sandbox = { ...DEFAULT_SANDBOX, density: 3, spawnRate: 120, pedestrians: 30 };
        this.startLevel('sandbox', levelId, { warm: 0 });
        const w = this.world!;
        w.sim.cfg.maxVehicles = n;
        let guard = 0;
        while (w.sim.vehicles.length < n * 0.95 && guard++ < 30 * 240) {
          w.fixedStep(FIXED_DT);
          if (w.sim.vehicles.length < n) w.sim.spawnVehicle({ force: true });
        }
        const b = w.net.bounds;
        this.cam.jumpTo((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, 60);
        const times: number[] = [];
        let simT = 0, simN = 0;
        await new Promise<void>((resolve) => {
          const t0 = performance.now();
          let last = t0;
          const loop = () => {
            const now = performance.now();
            times.push(now - last);
            last = now;
            const s0 = performance.now();
            w.fixedStep(FIXED_DT);
            simT += performance.now() - s0; simN++;
            if (now - t0 < seconds * 1000) requestAnimationFrame(loop); else resolve();
          };
          requestAnimationFrame(loop);
        });
        times.shift();
        times.sort((a, c) => a - c);
        const avg = times.reduce((s, t) => s + t, 0) / Math.max(1, times.length);
        const info = this.renderer.info;
        return {
          requested: n, vehicles: w.sim.vehicles.length, frames: times.length, avgFrameMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1),
          p95FrameMs: +(times[Math.floor(times.length * 0.95)] ?? 0).toFixed(2), simStepMs: +(simT / Math.max(1, simN)).toFixed(3),
          calls: info.render.calls, triangles: info.render.triangles, dpr: this.dpr,
        };
      },
      /** Deterministic capture: stop the rAF loop so frames advance only through step(). */
      freeze: (on: boolean) => {
        cancelAnimationFrame(this.raf);
        if (!on) this.start();
      },
      /** Advances the game by n frames of dt seconds (use with freeze for frame-exact video capture). */
      step: (dt = 1 / 30, n = 1) => { for (let i = 0; i < n; i++) this.frame(dt); },
      /** Camera control for scripted shots: snap (jump) or ease (focus) to a target. */
      camera: (o: { x?: number; z?: number; zoom?: number; yaw?: number; snap?: boolean }) => this.cam.shot(o),
      /** Recent crash positions and times (seconds of game-loop time). */
      crashes: () => this.crashLog.slice(),
      /** Advances the simulation by `seconds` without rendering. */
      simulate: (seconds: number) => this.warmUp(seconds, false),
      /** World positions of the current level's junctions. */
      junctions: () => [...(this.world?.net.junctions.values() ?? [])].map((j) => ({ id: j.id, name: j.name, x: j.x, z: j.z, signal: !!j.signal })),
    };
    (window as unknown as Record<string, unknown>).__THREE_GAME_TEST_HOOKS__ = hooks;
  }

  private selectBusy() {
    const s = this.session;
    if (!s) return;
    const h = s.hottestHead();
    if (h) this.hovered = h;
  }

  private forceChaos() {
    const w = this.world;
    if (!w) return;
    // flip every light green so crashes happen immediately for the capture
    for (const c of w.signals) for (const h of c.heads) if (h.state !== 'green') c.request(h);
    for (let i = 0; i < 30 * 12; i++) { w.fixedStep(FIXED_DT); this.session?.step(FIXED_DT); }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.disposeSession();
    this.world?.dispose();
    this.props.dispose();
    this.cam.dispose();
    this.env.dispose();
    this.mats.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
