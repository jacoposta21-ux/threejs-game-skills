// Game orchestrator: boot, main loop (explicit update order), interactions, progression, persistence.
import * as THREE from 'three';
import { World } from '../world/World';
import { Environment } from '../world/env';
import { Player } from '../player/Player';
import { Input } from '../core/Input';
import { PaintSystem } from './PaintSystem';
import { sharedPaintUniforms } from '../paint/PaintMaterial';
import { CRYSTALS, DISTRICTS, DISTRICT_BY_ID, MOUNTAIN_PEAK, SPAWN, STATIONS, districtAt, type DistrictId } from '../world/layout';
import { TOOLS, TOOL_BY_ID, UPGRADE_BY_ID, ECONOMY, dronePrice, type ToolId, type UpgradeId } from '../config/economy';
import { newState, upgradeValue, type GameState, type Settings } from './State';
import { ToolController } from './Tools';
import { Particles } from '../fx/Particles';
import { Projectiles } from '../fx/Projectiles';
import { Audio } from '../audio/Audio';
import { SaveManager } from '../save/Save';
import { DroneSystem } from './Drones';
import { Life } from './Life';
import { ACHIEVEMENTS, Crystals, Towers } from './Progression';
import { UI, type UIActions } from '../ui/UI';
import { MapView } from '../ui/MapView';
import { Platform } from '../platform/Platform';
import { harborInfo } from '../world/districts/harbor';
import { cityInfo } from '../world/districts/city';
import { waterfalls } from '../world/districts/forest';

type Mode = 'loading' | 'title' | 'playing' | 'menu' | 'cinematic' | 'photo';
type Quality = 'low' | 'medium' | 'high';

const QUALITY: Record<Quality, { shadow: number; dpr: number; far: number; particles: number; cull: number }> = {
  low: { shadow: 0, dpr: 1, far: 300, particles: 250, cull: 0.6 },
  medium: { shadow: 1024, dpr: 1.5, far: 480, particles: 600, cull: 0.85 },
  high: { shadow: 2048, dpr: 2, far: 650, particles: 900, cull: 1.15 },
};

const TUTORIAL = [
  'Move the mouse to look around',
  'Walk toward the fountain (W A S D)',
  'Hold Left Click on the fountain to paint',
  'Keep painting — restore your first object',
  'Nice! Restoring earns Color Coins',
  'Visit the Upgrade Workshop (press Tab)',
];

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.1, 650);
  readonly input: Input;
  readonly audio = new Audio();
  readonly saves = new SaveManager();
  world!: World;
  env!: Environment;
  player!: Player;
  paint!: PaintSystem;
  tools!: ToolController;
  particles!: Particles;
  projectiles!: Projectiles;
  drones!: DroneSystem;
  life!: Life;
  towers!: Towers;
  crystals!: Crystals;
  ui!: UI;
  map!: MapView;
  state: GameState = newState();
  mode: Mode = 'loading';
  private clock = 0;
  private last = performance.now();
  private waypoint: { x: number; z: number; label: string } | null = null;
  private shake = 0;
  private fovCurrent = 75;
  private coinAcc = 0;
  private coinAccT = 0;
  private bigCoinAcc = 0;
  private milestoneT = 0;
  private achT = 0;
  private saveT = 0;
  private minimapT = 0;
  private composeT = 0;
  private hudT = 0;
  private tutorialLook = 0;
  private tutorialWalk = 0;
  private quality: Quality = 'high';
  private fpsEma = 60;
  private lowFpsTime = 0;
  private frameMs = 16;
  private waves: { center: THREE.Vector3; radius: number; t: number; mesh: THREE.Mesh; lastR: number }[] = [];
  private cinematic: { kind: 'tower' | 'final'; t: number; duration: number; target: THREE.Vector3; district?: DistrictId } | null = null;
  private pausedForScreenshot = false;
  private noSave = false;
  private visitedDistricts = new Set<DistrictId>();
  private lastDistrict: DistrictId = 'village';
  private nearWorkshop = false;
  private debug = new URLSearchParams(location.search).has('debug');
  private photoHud = true;
  private aimZoom = 0;
  private lastSaveText = '';
  private autoPaintOn = false;
  private _v = new THREE.Vector3();
  private _d = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.renderer.autoClear = false;
    this.input = new Input(canvas);
  }

  private readyResolve!: () => void;
  private ready = new Promise<void>((r) => (this.readyResolve = r));

  async boot(): Promise<void> {
    // Test hooks exist immediately and wait for the world (inspector/QA tooling may call them early).
    const early = (name: string) => async (...args: unknown[]) => {
      await this.ready;
      return (window.__THREE_GAME_TEST_HOOKS__ as Record<string, (...a: unknown[]) => unknown>)[name](...args);
    };
    window.__THREE_GAME_TEST_HOOKS__ = { setState: early('setState'), setPausedForScreenshot: early('setPausedForScreenshot'), seed: early('seed') };
    const ui = (this.ui = new UI(this.actions(), this.input));
    ui.loading(0.1, 'Mixing paint…');
    Platform.loadingStart();
    await Platform.init();
    await new Promise((r) => setTimeout(r, 30));
    ui.loading(0.3, 'Shaping Chromatic Island…');
    await new Promise((r) => setTimeout(r, 30));
    this.world = new World();
    this.scene.add(this.world.root);
    ui.loading(0.75, 'Draining the colours…');
    await new Promise((r) => setTimeout(r, 20));
    const saved = this.saves.loadState();
    if (saved) this.state = saved;
    this.quality = this.state.settings.quality === 'auto' ? (this.input.touchActive ? 'medium' : 'high') : this.state.settings.quality;
    this.env = new Environment(this.scene, this.world.terrain, QUALITY[this.quality].shadow);
    this.player = new Player(this.world);
    this.particles = new Particles(900);
    this.projectiles = new Projectiles(this.world, 64);
    this.scene.add(this.particles.mesh, this.projectiles.mesh);
    this.paint = new PaintSystem(this.world, {
      coins: (n, at, src) => this.onCoins(n, at, src),
      surfaceComplete: () => {},
      objectComplete: (o, bonus) => this.onObjectComplete(o.name, o.center, bonus),
      restorableComplete: (r) => {
        const near = r.center.distanceTo(this.player.position) < 30;
        if (near) this.particles.burst(r.center, new THREE.Vector3(0, 1, 0), '#ffffff', 8, 2.5, 0.06);
        if (this.paint.currentSource === 'player' && near) {
          // props count as restored objects for the player (benches, lamps, trees…)
          this.state.stats.objects++;
          if (this.state.stats.firstObjectAt < 0) this.state.stats.firstObjectAt = Math.round(this.state.playtime);
          this.audio.sfx('complete');
          this.spawnFloater(`✓ ${r.name.replace(/([A-Z])/g, ' $1').toLowerCase()}`, r.center, true);
          if (this.state.tutorial === 3) this.advanceTutorial();
        }
      },
    });
    this.tools = new ToolController(this.world, this.paint, this.particles, this.projectiles, {
      sfx: (n, i) => this.audio.sfx(n, i),
      shake: (a) => (this.shake = Math.max(this.shake, this.state.settings.reducedMotion ? a * 0.2 : a)),
      noPaint: () => {
        // warn once per empty tank (re-armed when the tank is refilled), not every second
        if (this.outOfPaintWarned) return;
        this.outOfPaintWarned = true;
        this.audio.sfx('nopaint');
        this.ui.toast('Out of paint!', 'Refill at a paint station — follow the marker', '#e0453c', false, 4000);
        this.setNearestRefillWaypoint();
      },
      wave: (c, r) => this.startWave(c, r),
      droneFocus: (p) => {
        this.drones.focus = p;
        if (p) this.ui.toast('Drones focusing here', '', '#59cd90', false, 1600);
      },
      recallDrones: () => this.drones.recallAll(),
    });
    this.scene.add(this.tools.beamMesh);
    this.projectiles.onImpact = (p, hit) => this.onImpact(p, hit);
    this.drones = new DroneSystem(this.world, this.paint, this.particles);
    this.scene.add(this.drones.group);
    this.life = new Life(this.world);
    this.scene.add(this.life.group);
    this.towers = new Towers(this.world, this.paint, this.scene);
    this.crystals = new Crystals(this.world);
    this.scene.add(this.crystals.mesh);
    this.buildWaterfalls();
    this.map = new MapView(this.world);
    ui.loading(0.9, 'Restoring your progress…');
    if (saved) await this.loadMasks();
    this.applySettings(this.state.settings);
    this.installHooks();
    ui.loading(1, 'Ready');
    Platform.loadingStop();
    this.mode = 'title';
    this.ui.showTitle(this.saves.hasSave());
    this.placeTitleCamera();
    this.setupLifecycle();
    requestAnimationFrame(this.frame);
    this.readyResolve();
  }

  // ------------------------------------------------------------------ lifecycle
  private setupLifecycle(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.audio.suspend();
        if (this.mode === 'playing') this.pause();
        void this.save();
      } else if (this.mode !== 'title') this.audio.resume();
    });
    window.addEventListener('pagehide', () => void this.save());
    this.canvas.addEventListener('click', () => {
      this.audio.unlock();
      if (this.mode === 'playing' && !this.input.locked) this.input.requestLock();
    });
    document.getElementById('click-to-play')!.addEventListener('click', () => {
      this.audio.unlock();
      this.input.requestLock();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].dpr));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private placeTitleCamera(): void {
    this.camera.position.set(30, 38, 95);
    this.camera.lookAt(0, 8, 10);
  }

  private actions(): UIActions {
    return {
      buyTool: (id) => this.buyTool(id),
      buyUpgrade: (id) => this.buyUpgrade(id),
      buyDrone: () => this.buyDrone(),
      assignDrone: (i, d) => {
        this.state.drones.assign[i] = d;
        this.drones.sync(this.state);
        this.drones.drones[i] && (this.drones.drones[i].mode === 'idle' || this.drones.drones[i].mode === 'charging') && null;
      },
      recallDrones: () => this.drones.recallAll(),
      selectTool: (id) => this.selectTool(id),
      setWaypoint: (p) => {
        this.waypoint = p ? { ...p, label: 'Marker' } : null;
        this.ui.closeModal();
      },
      resume: () => this.resume(),
      newGame: () => {
        if (this.saves.hasSave()) this.ui.confirm('Start a new game?', 'This erases your current island, coins and upgrades. This cannot be undone.', () => void this.startNew());
        else void this.startNew();
      },
      continueGame: () => this.startPlaying(),
      quitToTitle: () => void this.quitToTitle(),
      resetPosition: () => this.resetPosition(),
      settingsChanged: (s) => this.applySettings(s),
      toggleCreative: () => void this.toggleCreative(),
      photoMode: () => this.enterPhoto(),
      setPalette: (i) => {
        this.state.palette = i;
        sharedPaintUniforms.uPalette.value = i;
      },
      setSkin: (i) => {
        this.state.skin = i;
        this.tools.applySkin(i);
      },
      modalOpened: (open) => {
        if (open) {
          this.input.exitLock();
          if (this.mode === 'playing') this.mode = 'menu';
        } else if (this.mode === 'menu') this.resume();
      },
    };
  }

  // ------------------------------------------------------------------ flow
  private startPlaying(): void {
    this.audio.unlock();
    this.mode = 'playing';
    this.ui.showGame();
    const p = this.state.player;
    if (p.y === 0 && p.x === SPAWN.x && p.z === SPAWN.z) this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
    else {
      this.player.position.set(p.x, p.y, p.z);
      this.player.yaw = p.yaw;
      this.player.pitch = p.pitch;
    }
    this.env.dayPhase = this.state.dayPhase;
    this.tools.equip(this.state.tool);
    this.tools.applySkin(this.state.skin);
    sharedPaintUniforms.uPalette.value = this.state.palette;
    this.paint.creative = this.state.creative;
    this.drones.sync(this.state);
    this.input.requestLock();
    Platform.gameplayStart();
    if (this.state.tutorial < TUTORIAL.length) this.ui.hint(this.tutorialText(this.state.tutorial));
  }

  private starting = false;

  private async startNew(): Promise<void> {
    if (this.starting) return; // ignore double clicks while the old save is being wiped
    this.starting = true;
    document.getElementById('title')!.classList.add('hidden');
    try {
      await this.saves.wipe();
    } finally {
      this.starting = false;
    }
    const settings = this.state.settings;
    this.state = newState(settings);
    this.world.atlas.clearAll();
    for (const r of this.world.restorables.items) this.world.restorables.setProgress(r, 0);
    this.world.restorables.flush();
    this.paint.recomputeProgress();
    this.paint.totalAreaRestored = 0;
    for (const d of [...this.drones.drones]) this.drones.group.remove(d.mesh);
    this.drones.drones.length = 0;
    this.waypoint = null;
    this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
    this.state.player = { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z, yaw: SPAWN.yaw, pitch: -0.05 };
    this.ui.closeModal();
    this.startPlaying();
  }

  private async quitToTitle(): Promise<void> {
    await this.save();
    this.ui.closeModal();
    this.mode = 'title';
    this.input.exitLock();
    Platform.gameplayStop();
    this.ui.showTitle(true);
    this.placeTitleCamera();
  }

  private pause(): void {
    if (this.mode !== 'playing' && this.mode !== 'photo') return;
    if (this.mode === 'photo') this.exitPhoto();
    this.ui.pauseMenu(this.state.completed, this.state.creative);
    this.ui.saveStatus(this.lastSaveText);
    this.ui.renderSettings(this.state.settings);
    this.ui.renderAchievements(this.state.achievements);
    Platform.gameplayStop();
  }

  private resume(): void {
    if (this.mode === 'title') {
      this.ui.closeModal();
      return;
    }
    this.mode = 'playing';
    this.ui.closeModal();
    this.input.requestLock();
    Platform.gameplayStart();
  }

  private enterPhoto(): void {
    this.ui.closeModal();
    this.mode = 'photo';
    this.photoHud = false;
    this.ui.setHudVisible(false);
    this.input.requestLock();
    this.ui.toast('Photo mode', 'P / Esc to exit · T advances time · scroll to zoom', '#b07de8');
  }

  private exitPhoto(): void {
    this.mode = 'playing';
    this.photoHud = true;
    this.ui.setHudVisible(true);
    this.fovCurrent = this.state.settings.fov;
  }

  private async toggleCreative(): Promise<void> {
    if (!this.state.completed) return;
    if (!this.state.creative) {
      await this.save();
      this.noSave = true;
      this.state.creative = true;
      this.paint.creative = true;
      this.world.atlas.clearAll();
      for (const r of this.world.restorables.items) this.world.restorables.setProgress(r, 0);
      this.world.restorables.flush();
      this.paint.recomputeProgress();
      for (const t of TOOLS) if (!this.state.tools.includes(t.id)) this.state.tools.push(t.id);
      this.ui.toast('Creative Mode', 'Unlimited paint, every tool — your progress is safely stored', '#b07de8', true);
    } else {
      this.state.creative = false;
      this.paint.creative = false;
      this.noSave = false;
      await this.loadMasks();
      this.ui.toast('Back to your restored island', '', '#7fc97a');
    }
    this.resume();
  }

  private resetPosition(): void {
    const st = this.nearestStation('refill');
    this.player.resetTo(new THREE.Vector3(st.pos.x + 3, 0, st.pos.z + 3));
    this.ui.toast('Position reset', 'Moved to the nearest paint station', '#5aa9e6');
    this.resume();
  }

  // ------------------------------------------------------------------ economy
  private outOfPaintWarned = false;

  /** Purchases work anywhere (Tab); workshops are where you open it with E. */
  private atWorkshop(): boolean {
    return true;
  }

  private buyTool(id: ToolId): void {
    const def = TOOL_BY_ID[id];
    if (this.state.tools.includes(id)) return this.selectTool(id);
    if (!this.atWorkshop()) return this.denied('Visit a Workshop to buy tools');
    if (this.state.coins < def.price || this.paint.islandProgress() * 100 < def.requiresIsland) return this.denied('Not enough coins');
    this.state.coins -= def.price;
    this.state.tools.push(id);
    this.state.stats.toolUnlockTimes[id] = Math.round(this.state.playtime);
    if (this.state.stats.firstUpgradeAt < 0) this.state.stats.firstUpgradeAt = Math.round(this.state.playtime);
    if (id === 'drones') {
      this.state.drones.count = Math.max(1, this.state.drones.count);
      this.drones.sync(this.state);
    }
    this.audio.sfx('upgrade');
    this.ui.toast(`${def.name} unlocked!`, def.blurb, def.color, true);
    this.selectTool(id);
    Platform.happytime();
  }

  private buyUpgrade(id: UpgradeId): void {
    const def = UPGRADE_BY_ID[id];
    const lvl = this.state.upgrades[id];
    if (lvl >= def.prices.length) return;
    if (!this.atWorkshop()) return this.denied('Visit a Workshop to buy upgrades');
    const price = def.prices[lvl];
    if (this.state.coins < price) return this.denied('Not enough coins');
    this.state.coins -= price;
    this.state.upgrades[id] = lvl + 1;
    if (this.state.stats.firstUpgradeAt < 0) this.state.stats.firstUpgradeAt = Math.round(this.state.playtime);
    if (id === 'capacity') this.state.paint = upgradeValue(this.state, 'capacity');
    this.audio.sfx('upgrade');
    this.ui.toast(`${def.name} → ${def.format(def.levels[lvl + 1])}`, '', '#7fc97a');
    if (this.state.tutorial === 5) this.advanceTutorial();
  }

  private buyDrone(): void {
    if (!this.state.tools.includes('drones')) return;
    if (!this.atWorkshop()) return this.denied('Visit a Workshop to buy drones');
    const price = dronePrice(this.state.drones.count);
    if (this.state.coins < price || this.state.drones.count >= ECONOMY.drone.maxDrones) return this.denied('Not enough coins');
    this.state.coins -= price;
    this.state.drones.count++;
    this.drones.sync(this.state);
    this.audio.sfx('upgrade');
    this.ui.toast(`Drone ${this.state.drones.count} deployed`, '', '#59cd90');
  }

  private denied(msg: string): void {
    this.audio.sfx('denied');
    this.ui.toast(msg, '', '#e0453c', false, 1800);
  }

  private selectTool(id: ToolId): void {
    if (!this.state.tools.includes(id)) {
      const def = TOOL_BY_ID[id];
      this.ui.toast(`${def.name} — ${def.price.toLocaleString()} coins`, 'Buy it at a Workshop (Tab)', def.color, false, 1800);
      return;
    }
    if (this.state.tool === id) return;
    this.state.tool = id;
    this.tools.equip(id);
    this.ui.announceTool(id);
    this.ui.shopDirty = true;
  }

  private onCoins(n: number, at: THREE.Vector3, src: string): void {
    this.state.coins += n;
    this.state.stats.coinsEarned += n;
    if (src === 'player') {
      this.coinAcc += n;
    } else if (src === 'drone') {
      if (at.distanceTo(this.player.position) < 40) this.spawnFloater(`+${n}`, at, false);
    } else this.bigCoinAcc += n;
    if (this.state.tutorial === 4 && this.state.coins >= 15) this.advanceTutorial();
  }

  private spawnFloater(text: string, at: THREE.Vector3 | null, bonus: boolean): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!at) {
      this.ui.floater(text, w / 2 + 18 + Math.random() * 20, h / 2 - 20 - Math.random() * 10, bonus);
      return;
    }
    const s = this.ui.worldToScreen(at, this.camera, w, h);
    if (s.visible) this.ui.floater(text, s.x, s.y, bonus);
  }

  private onObjectComplete(name: string, center: THREE.Vector3, bonus: number): void {
    this.state.stats.objects++;
    if (this.state.stats.firstObjectAt < 0) this.state.stats.firstObjectAt = Math.round(this.state.playtime);
    const near = center.distanceTo(this.player.position) < 60;
    if (near && this.paint.currentSource !== 'tower') {
      this.audio.sfx('complete');
      this.ui.toast(`${name} restored!`, bonus ? `+${bonus} bonus` : '', '#7fc97a', false, 2200);
      for (let i = 0; i < 3; i++) this.particles.burst(center.clone().add(new THREE.Vector3(0, i, 0)), new THREE.Vector3(0, 1, 0), ['#ff7a59', '#ffd166', '#5aa9e6'][i], 10, 4, 0.09);
      if (bonus) this.spawnFloater(`+${bonus} ✦`, center, true);
    }
    if (this.state.tutorial === 3) this.advanceTutorial();
  }

  private onImpact(p: { radius: number; amount: number; color: THREE.Color; kind: string; pos: THREE.Vector3 }, hit: import('../world/World').PaintHit): void {
    this.paint.setSource('player', hit.point);
    const area = this.paint.stamp(hit.point, p.radius, p.amount, null, null, null);
    this.tools.consumeImpact(this.state, p.kind === 'shell' ? 'cannon' : 'paintball', area, this.state.creative);
    const n = p.kind === 'shell' ? 40 : 14;
    this.particles.burst(hit.point.clone().addScaledVector(hit.normal, 0.1), hit.normal, '#' + p.color.getHexString(), n, p.kind === 'shell' ? 9 : 5, p.kind === 'shell' ? 0.1 : 0.07);
    if (hit.color) this.particles.burst(hit.point, hit.normal, hit.color, Math.floor(n / 2), 4, 0.07);
    const d = hit.point.distanceTo(this.player.position);
    this.audio.sfx(p.kind === 'shell' ? 'boom' : 'splat', Math.max(0.2, 1 - d / 80));
    if (p.kind === 'shell' && d < 40) this.shake = Math.max(this.shake, (this.state.settings.reducedMotion ? 0.05 : 0.3) * (1 - d / 40));
  }

  // ------------------------------------------------------------------ waves
  private startWave(center: THREE.Vector3, radius: number): void {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    mesh.position.copy(center);
    this.scene.add(mesh);
    this.waves.push({ center, radius, t: 0, mesh, lastR: 0 });
    this.audio.sfx('tower');
    this.shake = Math.max(this.shake, this.state.settings.reducedMotion ? 0.05 : 0.2);
  }

  private updateWaves(dt: number): void {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.t += dt;
      const k = Math.min(1, w.t / 2.2);
      const r = w.radius * (1 - Math.pow(1 - k, 2));
      w.mesh.scale.setScalar(Math.max(0.1, r));
      (w.mesh.material as THREE.MeshBasicMaterial).color.setHSL((w.t * 0.4) % 1, 0.8, 0.7);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - k);
      if (r - w.lastR > 1.2 || k >= 1) {
        this.paint.setSource('wave', w.center);
        this.paint.stamp(w.center, r, 255, null, null, null);
        w.lastR = r;
      }
      if (k >= 1) {
        this.scene.remove(w.mesh);
        w.mesh.geometry.dispose();
        this.waves.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ main loop
  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const rawDt = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(0.05, Math.max(0, rawDt));
    const t0 = performance.now();
    if (this.mode === 'loading') return;
    if (!this.pausedForScreenshot) this.clock += dt;
    this.update(this.pausedForScreenshot ? 0 : dt);
    this.render();
    this.frameMs = performance.now() - t0;
    this.fpsEma = this.fpsEma * 0.95 + (rawDt > 0 ? 1 / rawDt : 60) * 0.05;
    this.adaptQuality(dt);
    this.input.endFrame();
  };

  private update(dt: number): void {
    const s = this.state;
    const t = this.clock;
    const i = this.input;
    const playing = this.mode === 'playing' || this.mode === 'photo';

    // global keys
    if (i.consume('F3') || i.consume('Backquote')) {
      s.settings.showFps = !s.settings.showFps;
    }
    if (this.mode === 'title') {
      this.camera.position.set(Math.cos(t * 0.05) * 110, 48, Math.sin(t * 0.05) * 110 + 10);
      this.camera.lookAt(0, 6, 0);
      this.env.update(dt, t, this.camera.position, this.scene, this.paint.islandProgress(), 0.5);
      this.animateWorld(dt, t);
      return;
    }
    if (this.mode === 'menu') {
      if (i.consume('Escape') || i.consume('Tab') || i.consume('KeyM')) this.ui.closeModal();
      if (this.ui.openModal === 'shop') this.ui.renderShop(s, this.droneViews(), this.paint.islandProgress());
      if (this.ui.openModal === 'map') this.drawMap();
      this.env.update(dt * 0.0, t, this.player.position, this.scene, this.paint.islandProgress(), 0);
      return;
    }
    if (this.mode === 'cinematic') {
      this.updateCinematic(dt, t);
      this.animateWorld(dt, t);
      this.paint.flush();
      this.env.update(dt, t, this.player.position, this.scene, this.paint.islandProgress(), 1);
      return;
    }
    if (!playing) return;

    s.playtime += dt;
    // ---- input intents
    if (i.consume('Escape') || i.consume('Unlocked')) {
      if (this.mode === 'photo') this.exitPhoto();
      if (!this.input.touchActive) this.pause();
      return;
    }
    if (this.mode === 'photo') {
      if (i.consume('KeyP')) this.exitPhoto();
      if (i.keys.has('KeyT')) this.env.dayPhase = (this.env.dayPhase + dt * 0.05) % 1;
      if (i.wheel) this.fovCurrent = THREE.MathUtils.clamp(this.fovCurrent + i.wheel * 3, 20, 100);
    } else {
      if (i.consume('Tab')) return this.openShop();
      if (i.consume('KeyM')) return this.openMap();
      if (i.consume('KeyP')) return this.enterPhoto();
      for (const tool of TOOLS) if (i.consume(`Digit${tool.key}`)) this.selectTool(tool.id);
      if (i.wheel !== 0) this.cycleTool(Math.sign(i.wheel));
      if (i.consume('KeyR') && i.keys.has('ShiftLeft')) this.resetPosition();
    }
    if (!this.input.locked && !this.input.touchActive) {
      this.ui.clickToPlay(true);
    } else this.ui.clickToPlay(false);

    // ---- look
    const sens = 0.0022 * s.settings.sensitivity * (this.fovCurrent / 75);
    const dx = i.lookDX, dy = i.lookDY * (s.settings.invertY ? -1 : 1);
    this.player.yaw -= dx * sens;
    this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - dy * sens, -1.52, 1.52);
    if (s.tutorial === 0) {
      this.tutorialLook += Math.abs(dx) + Math.abs(dy);
      if (this.tutorialLook > 250) this.advanceTutorial();
    }

    // ---- movement
    this.player.walkSpeed = upgradeValue(s, 'move');
    this.player.sprintSpeed = upgradeValue(s, 'sprint');
    const wasGrounded = this.player.grounded;
    const before = this.player.position.clone();
    this.player.update(dt, i.axis(), i.keys.has('ShiftLeft') || i.keys.has('ShiftRight'), i.keys.has('Space'));
    if (wasGrounded && !this.player.grounded && this.player.velocity.y > 3) this.audio.sfx('jump');
    s.stats.distance += before.distanceTo(this.player.position);
    if (s.tutorial === 1) {
      this.tutorialWalk += before.distanceTo(this.player.position);
      if (this.tutorialWalk > 1.2) this.advanceTutorial();
    }

    // ---- camera
    const eye = this.player.eye(this._v);
    const reduced = s.settings.reducedMotion;
    const bob = reduced ? 0 : Math.sin(this.player.bob * 2.2) * 0.045 * (this.player.grounded ? 1 : 0);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = this.shake * this.shake;
    this.camera.position.set(eye.x + (Math.random() - 0.5) * sh, eye.y + bob + (Math.random() - 0.5) * sh, eye.z);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
    const def = TOOL_BY_ID[s.tool];
    this.aimZoom = THREE.MathUtils.lerp(this.aimZoom, i.aimHeld && def.range > 8 ? 1 : 0, 1 - Math.exp(-dt * 10));
    if (this.mode !== 'photo') {
      const sprintFov = this.player.sprinting && !reduced ? 5 : 0;
      this.fovCurrent = THREE.MathUtils.lerp(this.fovCurrent, s.settings.fov + sprintFov - this.aimZoom * 28, 1 - Math.exp(-dt * 8));
    }
    if (Math.abs(this.camera.fov - this.fovCurrent) > 0.01) {
      this.camera.fov = this.fovCurrent;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();

    // ---- painting
    const dir = this.player.forward(this._d);
    let held = i.paintHeld;
    if (s.settings.autoPaint) {
      if (i.consume('Aim')) {
        /* aim stays aim */
      }
      if (i.paintHeld && !this.autoPaintOn) this.autoPaintOn = true;
      held = this.autoPaintOn || i.paintHeld;
      if (i.consume('KeyQ')) this.autoPaintOn = false;
    }
    if (this.mode === 'photo') held = false;
    const moving = Math.min(1, Math.hypot(this.player.velocity.x, this.player.velocity.z) / 5);
    this.tools.update(dt, t, s, eye, dir, this.camera, held, i.aimHeld, moving, reduced, s.creative);
    if (s.tutorial === 2 && this.paint.totalAreaRestored > 0.4) this.advanceTutorial();
    this.projectiles.update(dt);
    this.updateWaves(dt);

    // ---- interactions & stations
    this.updateInteractions(dt);

    // ---- drones
    const here = districtAt(this.player.position.x, this.player.position.z).id;
    this.drones.update(dt, t, s, this.player.position, here, s.creative);

    // ---- towers / milestones
    this.towers.updateVisuals(s, t);
    this.milestoneT -= dt;
    if (this.milestoneT <= 0) {
      this.milestoneT = 0.5;
      this.checkMilestones();
    }
    this.achT -= dt;
    if (this.achT <= 0) {
      this.achT = 2;
      this.checkAchievements(here);
    }

    // ---- crystals
    this.crystals.update(t, s);
    const ci = this.crystals.check(this.player.position, s);
    if (ci >= 0) {
      s.crystals.push(ci);
      if (!s.creative) s.coins += ECONOMY.crystalReward;
      this.audio.sfx('crystal');
      this.particles.burst(this.crystals.position(ci), new THREE.Vector3(0, 1, 0), '#9be7ff', 24, 4, 0.08);
      this.ui.toast(`Color Crystal ${s.crystals.length}/30`, `${CRYSTALS[ci].hint} · +${ECONOMY.crystalReward}${s.crystals.length % 10 === 0 ? ' · new tool finish unlocked!' : ''}`, '#9be7ff', true);
    }

    // ---- coins feedback
    this.coinAccT -= dt;
    if (this.coinAccT <= 0) {
      this.coinAccT = 0.28;
      if (this.coinAcc > 0) {
        this.spawnFloater(`+${this.coinAcc}`, null, false);
        this.audio.sfx('coin', Math.min(1, 0.4 + this.coinAcc / 20));
        this.coinAcc = 0;
      }
      if (this.bigCoinAcc > 0) {
        this.spawnFloater(`+${this.bigCoinAcc.toLocaleString()}`, null, true);
        this.bigCoinAcc = 0;
      }
    }

    this.animateWorld(dt, t);
    if (here !== this.lastDistrict) {
      this.lastDistrict = here;
      const d = DISTRICT_BY_ID[here];
      this.ui.toast(d.name, `${Math.floor(this.paint.districtProgress(here) * 100)}% restored`, d.color, false, 2200);
    }
    this.visitedDistricts.add(here);

    // ---- HUD
    this.hudT -= dt;
    if (this.hudT <= 0) {
      this.hudT = 1 / 20;
      this.updateHud(here, dir);
    }
    this.minimapT -= dt;
    this.composeT -= dt;
    if (this.composeT <= 0) {
      this.composeT = 2;
      this.map.compose(this.progressMap(), this.paint.islandProgress());
    }
    if (this.minimapT <= 0) {
      this.minimapT = 1 / 15;
      this.map.drawMini(document.getElementById('minimap') as HTMLCanvasElement, this.player.position.x, this.player.position.z, this.player.yaw, this.waypoint);
    }

    // ---- autosave
    this.saveT += dt;
    if (this.saveT > 30) {
      this.saveT = 0;
      void this.save();
    }
    s.player = { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z, yaw: this.player.yaw, pitch: this.player.pitch };
    s.dayPhase = this.env.dayPhase;
  }

  /** Shared world animation (also runs on the title screen and in cinematics). */
  private animateWorld(dt: number, t: number): void {
    const progress = this.progressMap();
    sharedPaintUniforms.uTime.value = t;
    for (const a of this.world.ctx.animated) a.update(dt, t, progress[a.district]);
    this.world.restorables.syncDynamic();
    this.particles.update(dt);
    this.life.update(dt, t, progress, this.mode === 'title' ? this.camera.position : this.player.position, this.env.night, this.state.settings.reducedMotion, this.particles);
    this.paint.flush();
    const island = this.paint.islandProgress();
    if (this.mode !== 'menu') this.env.update(dt, t, this.mode === 'title' ? this.camera.position : this.player.position, this.scene, island, this.mode === 'photo' ? 0 : 1);
    sharedPaintUniforms.uNight.value = this.env.night;
    for (const d of DISTRICTS) this.world.districtGlow[d.id].value = THREE.MathUtils.smoothstep(progress[d.id], 0.2, 0.55);
    // lighthouse
    if (harborInfo.beam) {
      harborInfo.beam.visible = progress.harbor >= 0.5;
      harborInfo.beam.rotation.y = t * 0.8;
      (harborInfo.beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + this.env.night * 0.22;
    }
    for (const wf of this.waterfallMeshes) {
      const u = (wf.material as THREE.ShaderMaterial).uniforms;
      u.uTime.value = t;
      u.uColor.value = progress[wf.userData.district as DistrictId];
    }
    // distance culling of instanced props
    const cam = this.mode === 'title' ? this.camera.position : this.player.position;
    const q = QUALITY[this.quality].cull;
    for (const k of this.world.restorables.kinds) {
      const bs = k.mesh.boundingSphere;
      if (!bs || k.count === 1) continue;
      const small = k.localRadius < 1.6;
      const limit = (small ? 110 : 320) * q;
      k.mesh.visible = bs.center.distanceTo(cam) - bs.radius < limit;
    }
  }

  private waterfallMeshes: THREE.Mesh[] = [];
  private buildWaterfalls(): void {
    for (const w of waterfalls) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uColor: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform float uTime; uniform float uColor; varying vec2 vUv;
          void main(){ float s = fract(vUv.y * 3.0 + uTime * 1.4 + sin(vUv.x * 18.0) * 0.08); float streak = smoothstep(0.0, 0.4, s) * (1.0 - smoothstep(0.6, 1.0, s));
          vec3 grey = vec3(0.78); vec3 blue = mix(vec3(0.55,0.85,0.95), vec3(1.0), streak * 0.6);
          vec3 c = mix(grey, blue, uColor); float a = (0.55 + streak * 0.35) * (0.6 + uColor * 0.4) * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          gl_FragColor = vec4(c, a); }`,
      });
      const geo = new THREE.PlaneGeometry(w.width, w.height, 1, 6);
      geo.translate(0, w.height / 2, 0);
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(w.pos);
      m.rotation.y = w.ry;
      m.userData.district = w.district;
      this.scene.add(m);
      this.waterfallMeshes.push(m);
    }
  }

  private render(): void {
    this.renderer.info.reset();
    this.world.atlas.upload(this.renderer);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if ((this.mode === 'playing') && this.photoHud) {
      this.renderer.clearDepth();
      this.renderer.render(this.tools.viewScene, this.tools.viewCamera);
    }
  }

  // ------------------------------------------------------------------ interactions
  private updateInteractions(dt: number): void {
    const s = this.state;
    const p = this.player.position;
    const cap = upgradeValue(s, 'capacity');
    this.nearWorkshop = false;
    let prompt: string | null = null;
    for (const st of this.world.stations) {
      const d = Math.hypot(st.pos.x - p.x, st.pos.z - p.z);
      if (d > st.radius + 1.2) continue;
      if (st.def.kind === 'refill' && s.paint < cap) {
        s.paint = Math.min(cap, s.paint + ECONOMY.refillRate * dt);
        prompt = 'Refilling paint…';
        if (Math.random() < dt * 8) this.audio.sfx('refill');
        if (Math.random() < dt * 30) this.particles.emit(st.pos.clone().add(new THREE.Vector3(0, 2.4, 0)), new THREE.Vector3((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2), ['#ff7a59', '#ffd166', '#5aa9e6'][Math.floor(Math.random() * 3)], 0.08, 0.7);
      } else if (st.def.kind === 'refill') prompt = 'Paint tank full';
      if (st.def.kind === 'workshop') {
        this.nearWorkshop = true;
        prompt = '<b>E</b>Open Workshop';
        if (this.input.consume('KeyE')) this.openShop();
      }
    }
    if (s.paint > cap * 0.2) this.outOfPaintWarned = false;
    // portable pump
    const pump = upgradeValue(s, 'portable');
    if (pump > 0 && !this.tools.firing) s.paint = Math.min(cap, s.paint + pump * dt);
    // towers
    for (const tw of this.world.towers) {
      const d = Math.hypot(tw.pos.x - p.x, tw.pos.z - p.z);
      if (d > 9) continue;
      if (this.towers.ready(s, tw.district)) {
        prompt = `<b>E</b>Activate the ${tw.name}`;
        if (this.input.consume('KeyE')) this.beginTowerCinematic(tw.district);
      } else if (!s.towers[tw.district]) {
        prompt = `${tw.name} — dormant · restore ${DISTRICT_BY_ID[tw.district].name} to 90%`;
      }
    }
    // elevators
    for (const el of cityInfo.elevators) {
      const atBottom = p.distanceTo(el.bottom) < 3.2;
      const atTop = Math.hypot(p.x - el.top.x, p.z - el.top.z) < 4 && Math.abs(p.y - el.top.y) < 3;
      if (atBottom || atTop) {
        prompt = `<b>E</b>${atBottom ? 'Take the elevator to the roof' : 'Take the elevator down'} — ${el.name}`;
        if (this.input.consume('KeyE')) {
          const to = atBottom ? el.top : el.bottom;
          this.player.position.copy(to).add(new THREE.Vector3(0, 0.3, 0));
          this.player.velocity.set(0, 0, 0);
          this.audio.sfx('ping');
        }
      }
    }
    this.currentPrompt = prompt;
  }

  private currentPrompt: string | null = null;

  private beginTowerCinematic(id: DistrictId): void {
    const run = this.towers.start(this.state, id);
    if (!run) return;
    this.mode = 'cinematic';
    this.cinematic = { kind: 'tower', t: 0, duration: run.duration + 1.0, target: run.tower.pos.clone().add(new THREE.Vector3(0, run.tower.height * 0.6, 0)), district: id };
    this.ui.cinema(true, `${run.tower.name} awakens`);
    this.ui.setHudVisible(false);
    this.audio.sfx('tower');
    this.input.releaseAll();
  }

  private updateCinematic(dt: number, t: number): void {
    const c = this.cinematic!;
    c.t += dt;
    if (c.kind === 'tower') {
      const a = c.t * 0.35 + this.player.yaw;
      const r = 34 + c.t * 3;
      this.camera.position.set(c.target.x + Math.sin(a) * r, c.target.y + 14 + c.t * 2.2, c.target.z + Math.cos(a) * r);
      this.camera.lookAt(c.target);
      const done = this.towers.update(dt, this.state);
      if (done) {
        const reward = this.towers.reward(c.district!);
        if (!this.state.creative) this.state.coins += reward;
        this.state.stats.coinsEarned += reward;
        this.ui.toast(`${DISTRICT_BY_ID[c.district!].name} fully restored!`, `+${reward.toLocaleString()} Color Coins`, DISTRICT_BY_ID[c.district!].color, true, 4500);
        this.audio.sfx('milestone');
        Platform.happytime();
      }
      if (done || (c.t > c.duration + 3 && !this.towers.run)) this.endCinematic();
    } else {
      // final celebration flight around the island
      const k = c.t / c.duration;
      const a = k * Math.PI * 2 + 1.2;
      const r = 150 - Math.sin(k * Math.PI) * 30;
      this.camera.position.set(Math.cos(a) * r, 70 + Math.sin(k * Math.PI * 2) * 15, Math.sin(a) * r - 10);
      this.camera.lookAt(0, 10, -10);
      const ring = this.finalRing;
      if (ring) {
        ring.position.set(MOUNTAIN_PEAK.x, 20, MOUNTAIN_PEAK.z);
        ring.scale.setScalar(5 + k * 420);
        (ring.material as THREE.MeshBasicMaterial).color.setHSL((t * 0.2) % 1, 0.8, 0.7);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k);
      }
      this.env.dayPhase = 0.68 + k * 0.08;
      if (c.t >= c.duration) {
        this.endCinematic();
        if (this.finalRing) this.scene.remove(this.finalRing);
        this.ui.celebrate([
          'Creative Mode — repaint a fresh grey canvas with unlimited paint (Pause menu)',
          'Alternative palettes: Candy, Sunset, Vivid (Workshop → Style)',
          'Photo Mode — press P to hide the HUD',
          'Permanent reward: the Rainbow tool finish and +100,000 coins',
          `Playtime ${Math.round(this.state.playtime / 60)} min · ${this.state.stats.objects} objects restored · ${this.state.crystals.length}/30 crystals`,
        ]);
        this.mode = 'menu';
      }
    }
  }

  private finalRing: THREE.Mesh | null = null;

  private endCinematic(): void {
    this.cinematic = null;
    this.mode = 'playing';
    this.ui.cinema(false);
    this.ui.setHudVisible(true);
    this.input.requestLock();
  }

  private beginFinale(): void {
    this.state.completed = true;
    if (this.state.crystals.length < 30) this.state.skin = 3;
    this.state.coins += 100000;
    this.mode = 'cinematic';
    this.cinematic = { kind: 'final', t: 0, duration: 16, target: new THREE.Vector3() };
    this.finalRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 96), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
    this.finalRing.rotation.x = Math.PI / 2;
    this.scene.add(this.finalRing);
    this.ui.cinema(true, 'Chromatic Island is alive again');
    this.ui.setHudVisible(false);
    this.audio.sfx('tower');
    setTimeout(() => this.audio.sfx('milestone'), 2500);
    Platform.happytime();
  }

  // ------------------------------------------------------------------ progression checks
  private progressMap(): Record<DistrictId, number> {
    const out = {} as Record<DistrictId, number>;
    for (const d of DISTRICTS) out[d.id] = this.paint.districtProgress(d.id);
    return out;
  }

  private checkMilestones(): void {
    if (this.state.creative) return;
    const s = this.state;
    for (const d of DISTRICTS) {
      const p = this.paint.districtProgress(d.id);
      const got = (s.milestones[d.id] ??= []);
      for (const m of [25, 50, 75, 90]) {
        if (p * 100 >= m && !got.includes(m)) {
          got.push(m);
          const reward = ECONOMY.milestoneRewards[m] ?? 0;
          s.coins += reward;
          const msg: Record<number, string> = {
            25: 'Life stirs — the first inhabitants return',
            50: 'Neighbours, animals and greenery are back',
            75: 'The district hums with activity',
            90: 'The Chromatic Tower is ready to activate!',
          };
          this.ui.toast(`${d.name} ${m}%`, `${msg[m]}${reward ? ` · +${reward}` : ''}`, d.color, true, 4200);
          this.audio.sfx('milestone');
          if (m === 90) this.waypoint = { x: d.tower.x, z: d.tower.z, label: 'Tower' };
        }
      }
    }
    if (!s.completed && DISTRICTS.every((d) => s.towers[d.id])) this.beginFinale();
  }

  private checkAchievements(here: DistrictId): void {
    const s = this.state;
    for (const a of ACHIEVEMENTS) {
      if (s.achievements.includes(a.id)) continue;
      let ok = a.test(s, this.paint);
      if (a.id === 'summit') ok = this.player.position.y > MOUNTAIN_PEAK.height - 8;
      if (a.id === 'explorer') ok = this.visitedDistricts.size >= 7;
      if (ok) {
        s.achievements.push(a.id);
        this.ui.toast(`Achievement · ${a.name}`, a.desc, '#ffd166');
      }
    }
    void here;
  }

  private advanceTutorial(): void {
    this.state.tutorial++;
    this.audio.sfx('click');
    if (this.state.tutorial < TUTORIAL.length) this.ui.hint(this.tutorialText(this.state.tutorial));
    else {
      this.ui.hint(null);
      this.ui.toast('You\'re a natural!', 'Restore districts, buy tools, and bring the island back to life', '#7fc97a');
    }
  }

  private tutorialText(i: number): string {
    if (!this.input.touchActive) return TUTORIAL[i];
    return ['Drag on the right side to look around', 'Use the left stick to walk to the fountain', 'Hold the paint button while aiming at the fountain', TUTORIAL[3], TUTORIAL[4], 'Visit the Upgrade Workshop (⚒ button)'][i];
  }

  private objectiveText(here: DistrictId): string {
    const s = this.state;
    if (s.creative) return 'Creative Mode — paint freely';
    const cap = upgradeValue(s, 'capacity');
    if (s.paint < cap * 0.1) return 'Low on paint — head to a refill station';
    for (const d of DISTRICTS) if (this.towers.ready(s, d.id)) return `Activate the ${d.name} Chromatic Tower`;
    const next = TOOLS.find((t) => !s.tools.includes(t.id));
    if (next && s.coins >= next.price * 0.6) {
      const req = this.paint.islandProgress() * 100 < next.requiresIsland ? ` (needs ${next.requiresIsland}% island)` : '';
      return `Save up for the ${next.name}: ${Math.floor(s.coins).toLocaleString()} / ${next.price.toLocaleString()}${req}`;
    }
    const p = this.paint.districtProgress(here);
    if (p < 0.9) return `Restore ${DISTRICT_BY_ID[here].name} — next milestone ${[25, 50, 75, 90].find((m) => m > p * 100)}%`;
    const weakest = [...DISTRICTS].sort((a, b) => this.paint.districtProgress(a.id) - this.paint.districtProgress(b.id))[0];
    return `Explore ${weakest.name} (${Math.floor(this.paint.districtProgress(weakest.id) * 100)}%)`;
  }

  private updateHud(here: DistrictId, dir: THREE.Vector3): void {
    const s = this.state;
    const hit = this.tools.lastHit;
    let cross: 'none' | 'target' | 'done' | 'far' = 'none';
    const def = TOOL_BY_ID[s.tool];
    if (def.range > 0) {
      const h = hit ?? this.world.raycastPaint(this.camera.position, dir, def.range * upgradeValue(s, 'range'));
      if (h) {
        const done = h.surface ? h.surface.complete : h.restorable ? h.restorable.progress >= 1 : false;
        cross = done ? 'done' : 'target';
      } else cross = 'far';
    }
    this.ui.updateHud(s, {
      capacity: upgradeValue(s, 'capacity'),
      district: here,
      districtPct: this.paint.districtProgress(here),
      island: this.paint.islandProgress(),
      objective: this.objectiveText(here),
      prompt: this.currentPrompt,
      crosshair: cross,
      cooldown: s.tool === 'wave' ? this.tools.waveCooldown / TOOL_BY_ID.wave.interval : 0,
      creative: s.creative,
    });
    // waypoint marker
    if (this.waypoint) {
      const wp = new THREE.Vector3(this.waypoint.x, this.world.groundHeight(this.waypoint.x, this.waypoint.z) + 4, this.waypoint.z);
      const dist = wp.distanceTo(this.player.position);
      if (dist < 6) this.waypoint = null;
      else {
        const sc = this.ui.worldToScreen(wp, this.camera, this.canvas.clientWidth, this.canvas.clientHeight);
        const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
        const x = THREE.MathUtils.clamp(sc.visible ? sc.x : (wp.clone().sub(this.camera.position).dot(new THREE.Vector3(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw))) > 0 ? w - 40 : 40), 40, w - 40);
        const y = THREE.MathUtils.clamp(sc.visible ? sc.y : h / 2, 60, h - 100);
        this.ui.waypoint({ x, y, visible: sc.visible, dist, label: this.waypoint.label });
      }
    } else this.ui.waypoint(null);
    if (s.settings.showFps || this.debug) {
      const info = this.renderer.info;
      this.ui.perf(
        `FPS        ${this.fpsEma.toFixed(0)}\nframe      ${this.frameMs.toFixed(2)} ms (cpu)\ndraw calls ${info.render.calls}\ntriangles  ${(info.render.triangles / 1000).toFixed(1)}k\nparticles  ${this.particles.active}\nNPCs       ${this.life.active}\ndrones     ${this.drones.drones.length}\nmask mem   ${(this.world.atlas.memoryBytes() / 1048576).toFixed(1)} MB\natlas use  ${(this.world.buildStats.atlasUse * 100).toFixed(0)}%\nquality    ${this.quality}${s.settings.quality === 'auto' ? ' (auto)' : ''}`,
      );
    } else this.ui.perf(null);
  }

  private droneViews() {
    return this.drones.drones.map((d) => ({ status: this.drones.statusLabel(d), battery: d.battery, paint: d.paint, assign: d.assign }));
  }

  private openShop(): void {
    this.ui.open('shop');
    this.ui.renderShop(this.state, this.droneViews(), this.paint.islandProgress());
    if (this.state.tutorial === 5 && this.nearWorkshop) this.advanceTutorial();
  }

  private openMap(): void {
    this.ui.open('map');
    this.drawMap();
    this.ui.renderMapSide(this.progressMap(), this.state.towers, (p, label) => {
      this.waypoint = { x: p.x, z: p.z, label };
      this.ui.closeModal();
    });
    const mc = document.getElementById('map-canvas') as HTMLCanvasElement;
    mc.onclick = (e) => {
      const r = mc.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 400 - 200;
      const z = ((e.clientY - r.top) / r.height) * 400 - 200;
      this.waypoint = { x, z, label: 'Marker' };
      this.ui.closeModal();
    };
    document.getElementById('map-sub')!.textContent = `${(this.paint.islandProgress() * 100).toFixed(1)}% of the island restored · click to place a marker`;
  }

  private drawMap(): void {
    const prog = this.progressMap();
    this.map.compose(prog, this.paint.islandProgress());
    this.map.drawFull(document.getElementById('map-canvas') as HTMLCanvasElement, this.player.position.x, this.player.position.z, this.player.yaw, prog, this.state.towers, this.waypoint, this.state.crystals.length);
  }

  private cycleTool(dir: number): void {
    const owned = TOOLS.filter((t) => this.state.tools.includes(t.id));
    const idx = owned.findIndex((t) => t.id === this.state.tool);
    const next = owned[(idx + dir + owned.length) % owned.length];
    this.selectTool(next.id);
  }

  private nearestStation(kind: 'refill' | 'workshop') {
    const p = this.player.position;
    return STATIONS.filter((s) => s.kind === kind).sort((a, b) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) - Math.hypot(b.pos.x - p.x, b.pos.z - p.z))[0];
  }

  private setNearestRefillWaypoint(): void {
    const st = this.nearestStation('refill');
    this.waypoint = { x: st.pos.x, z: st.pos.z, label: 'Refill' };
  }

  // ------------------------------------------------------------------ settings & quality
  applySettings(s: Settings): void {
    this.state.settings = s;
    this.audio.setVolume('music', s.music);
    this.audio.setVolume('sfx', s.sfx);
    this.audio.setVolume('ambience', s.ambience);
    this.fovCurrent = s.fov;
    if (s.quality !== 'auto') this.setQuality(s.quality);
  }

  private setQuality(q: Quality): void {
    if (q === this.quality && this.env) return;
    this.quality = q;
    const cfg = QUALITY[q];
    this.resize();
    this.camera.far = cfg.far;
    this.camera.updateProjectionMatrix();
    if (this.scene.fog) (this.scene.fog as THREE.Fog).far = cfg.far * 0.85;
    this.particles && (this.particles.limit = cfg.particles);
    if (this.env) {
      this.env.sun.castShadow = cfg.shadow > 0;
      this.renderer.shadowMap.enabled = cfg.shadow > 0;
      if (cfg.shadow > 0) {
        this.env.sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
        this.env.sun.shadow.map?.dispose();
        this.env.sun.shadow.map = null;
      }
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
  }

  private adaptQuality(dt: number): void {
    if (this.state.settings.quality !== 'auto' || this.mode !== 'playing') return;
    if (this.fpsEma < 40) this.lowFpsTime += dt;
    else this.lowFpsTime = Math.max(0, this.lowFpsTime - dt * 0.5);
    if (this.lowFpsTime > 5) {
      this.lowFpsTime = 0;
      if (this.quality === 'high') this.setQuality('medium');
      else if (this.quality === 'medium') this.setQuality('low');
    }
  }

  // ------------------------------------------------------------------ persistence
  private masks() {
    const rest = new Uint8Array(this.world.restorables.items.length);
    this.world.restorables.items.forEach((r, i) => (rest[i] = Math.round(r.progress * 255)));
    return { atlas: this.world.atlas.data, restorables: rest };
  }

  async save(): Promise<void> {
    if (this.noSave || this.mode === 'loading' || this.mode === 'title') return;
    const t0 = performance.now();
    await this.saves.save(this.state, this.masks());
    this.lastSaveText = `Saved · ${(this.saves.lastMaskBytes / 1024).toFixed(0)} KB mask · ${Math.round(performance.now() - t0)} ms`;
  }

  private async loadMasks(): Promise<void> {
    const m = await this.saves.loadMasks(this.world.atlas.data.length, this.world.restorables.items.length);
    if (m) {
      this.world.atlas.data.set(m.atlas);
      this.world.atlas.recount();
      this.world.restorables.items.forEach((r, i) => this.world.restorables.setProgress(r, (m.restorables[i] ?? 0) / 255));
      this.world.restorables.flush();
    } else {
      this.world.atlas.clearAll();
    }
    this.paint.recomputeProgress();
    for (const d of DISTRICTS) for (const r of this.world.restorables.items) if (r.district === d.id && this.state.towers[d.id]) this.world.restorables.setProgress(r, 1);
  }

  // ------------------------------------------------------------------ test hooks / diagnostics
  private installHooks(): void {
    const game = this;
    const vp = (fx: number, fz: number, tx: number, tz: number, district: DistrictId, ty = 0) => {
      const fy = game.world.groundHeight(fx, fz) + 1.6;
      const ty2 = game.world.groundHeight(tx, tz) + ty;
      const dx = tx - fx, dz = tz - fz;
      return { x: fx, z: fz, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(ty2 - fy, Math.hypot(dx, dz)), district };
    };
    const viewpoints: Record<string, { x: number; z: number; yaw: number; pitch: number; y?: number; district: DistrictId }> = {
      village: { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, pitch: -0.05, district: 'village' },
      farm: vp(80, -76, 122, -98, 'farm', 6),
      forest: vp(-92, -50, -118, -86, 'forest', 5),
      harbor: vp(78, 126, 112, 166, 'harbor', 0),
      city: vp(-66, 100, -126, 100, 'city', 12),
      industry: vp(104, 40, 150, 24, 'industry', 6),
      summit: vp(-6, -138, 6, 20, 'mountain', 26),
    };
    const setView = (v: (typeof viewpoints)[string]) => {
      game.player.spawn(v.x, v.z, v.yaw);
      game.player.pitch = v.pitch;
      if (v.y !== undefined) game.player.position.y = v.y;
      game.lastDistrict = v.district;
    };
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: () => ({ ok: true }),
      setPausedForScreenshot: (p: boolean) => {
        game.pausedForScreenshot = p;
        return { paused: p };
      },
      setState: async (name: string) => {
        game.noSave = true;
        const [view, variant] = name.split('-') as [string, string | undefined];
        if (name === 'title') {
          game.mode = 'title';
          game.ui.showTitle(true);
          return { state: name };
        }
        const v = viewpoints[view];
        if (!v) throw new Error(`unknown state ${name}`);
        if (game.mode !== 'playing') {
          game.ui.closeModal();
          game.mode = 'playing';
          game.ui.showGame();
          game.tools.equip(game.state.tool);
        }
        game.ui.hint(null);
        game.ui.testMode = true;
        game.env.dayPhase = variant === 'night' ? 0.92 : 0.36;
        if (variant === 'restored' || variant === 'night') game.debugRestore(v.district, 1);
        else if (variant === 'half') game.debugRestore(v.district, 0.55);
        setView(v);
        game.update(1 / 60);
        game.render();
        return { state: name };
      },
      debugRestore: (d: DistrictId, f: number) => game.debugRestore(d, f),
      /** Accelerated-test helpers (never evidence of normal balance). */
      debugGive: (coins: number) => {
        game.state.coins += coins;
        return game.state.coins;
      },
      debugTeleport: (x: number, z: number, yaw: number, pitch: number) => {
        game.player.spawn(x, z, yaw);
        game.player.pitch = pitch;
      },
      debugSetPaint: (v: number) => (game.state.paint = v),
      debugSave: () => game.save(),
      debugTowerReady: (d: DistrictId) => game.debugRestore(d, 0.92),
      debugCompleteAllButTowers: () => {
        for (const dd of DISTRICTS) game.debugRestore(dd.id, 0.95);
        for (const dd of DISTRICTS) game.state.towers[dd.id] = false;
      },
      game,
    };
    const info = this.renderer.info;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      get renderer() {
        return { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures };
      },
      get canvas() {
        const c = game.canvas;
        return { clientWidth: c.clientWidth, clientHeight: c.clientHeight, width: c.width, height: c.height, dpr: game.renderer.getPixelRatio() };
      },
      get frame() {
        return Math.round(game.clock * 60);
      },
      get state() {
        return {
          mode: game.mode,
          coins: game.state.coins,
          paint: game.state.paint,
          tool: game.state.tool,
          island: game.paint.islandProgress(),
          districts: game.progressMap(),
          tutorial: game.state.tutorial,
          fps: game.fpsEma,
          quality: game.quality,
          build: game.world.buildStats,
        };
      },
      get player() {
        return { position: game.player.position.clone(), speed: Math.hypot(game.player.velocity.x, game.player.velocity.z), yaw: game.player.yaw, pitch: game.player.pitch, grounded: game.player.grounded };
      },
    };
  }

  /** Debug/test only: restore a fraction of a district instantly (never used by normal gameplay). */
  debugRestore(id: DistrictId, fraction: number): void {
    const surfaces = this.paint.surfacesOf(id);
    const rests = this.paint.restorablesOf(id);
    const before = this.state.coins;
    const wasCreative = this.paint.creative;
    this.paint.creative = true;
    for (let i = 0; i < surfaces.length; i++) if (i / surfaces.length < fraction) this.world.atlas.fillSurface(surfaces[i]);
    for (let i = 0; i < rests.length; i++) if (i / rests.length < fraction) this.world.restorables.setProgress(rests[i], 1);
    this.world.restorables.flush();
    this.paint.recomputeProgress();
    this.paint.flush();
    this.paint.creative = wasCreative;
    this.state.coins = before;
    if (fraction >= 1) this.state.towers[id] = true;
    this.state.milestones[id] = [25, 50, 75, 90].filter((m) => m <= fraction * 100);
  }
}

declare global {
  interface Window {
    __THREE_GAME_TEST_HOOKS__?: Record<string, unknown>;
    __THREE_GAME_DIAGNOSTICS__?: Record<string, unknown>;
  }
}
