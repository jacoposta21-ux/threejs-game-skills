import * as THREE from 'three';
import { createRenderer, resizeRenderer, IS_MOBILE } from '../core/Renderer';
import { Loop } from '../core/Loop';
import { AutoQuality, MANUAL_HIGH, MANUAL_LOW, TIERS, type QualityTier } from '../core/AutoQuality';
import { Input } from '../core/Input';
import { CameraRig } from '../core/CameraRig';
import { Materials } from '../world/Materials';
import { CollisionWorld } from '../world/Collision';
import { KitBuilder } from '../world/GeoBuilder';
import { Props } from '../world/Props';
import { SignAtlas } from '../world/Signs';
import { buildBackdrop, buildClouds, buildSky, type AreaCtx } from '../world/World';
import { Vfx } from '../fx/Vfx';
import { AudioSystem } from '../audio/AudioSystem';
import { Character } from '../characters/Character';
import { Npc } from '../characters/Npc';
import { HOSTS, HOST_ORDER, NAMED, civilianSpec, type ControlKind, type HostKind, shortName } from '../characters/Archetypes';
import type { Pose } from '../characters/CharacterModel';
import { CHAT, PICKED, POSSESS_SEEN } from '../characters/Lines';
import { setLang, detectLang, trStatic, tr } from '../i18n/i18n';
import { Progress, loadSettings, saveSettings, type Settings } from '../gameplay/Progress';
import { ITEM_INFO, type AreaId, type ItemId, type NpcSpawn } from '../gameplay/types';
import { Crate, Plate, Postcard, type WorldObject } from '../gameplay/Objects';
import { Pickup } from '../gameplay/Objects2';
import { StarBits, type BitDef } from '../gameplay/StarBits';
import { ACHIEVEMENTS } from '../gameplay/Achievements';
import { Hud } from '../ui/Hud';
import { Menus } from '../ui/Menus';
import { renderPortraits } from '../ui/Portraits';
import { createSeededRandom } from '../utils/random';
import { Platform } from '../platform/Platform';
import { ICON, ITEM_ICONS } from '../ui/Icons';
import { Save } from './Save';
import { costumeById, glimSpec } from './Costumes';
import { CHAOS_LEVEL, LEVELS, levelById } from '../levels/registry';
import type { LevelDef, LevelStep, Target } from '../levels/types';
import { abilityLabel, continuousAbilities, useAbility, ABILITY_STATE } from './Abilities';
import { ChaosRun, type Chaos, type ChaosResult } from './Chaos';
import { MapDiorama } from '../world/MapDiorama';

interface Act {
  label: string;
  info?: boolean;
  pos: THREE.Vector3;
  dist: number;
  run: () => void;
}

export interface PostcardInfo {
  id: string;
  area: AreaId;
  title: string;
  text: string;
}

export interface LevelResult {
  level: LevelDef;
  time: number;
  stars: [boolean, boolean, boolean];
  newStars: [boolean, boolean, boolean];
  coins: number;
  bits: [number, number];
  postcards: [number, number];
  costume: boolean;
  solutions: { name: string; found: boolean; now: boolean; teaser: string }[];
  caught: number;
  best: boolean;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmp2 = new THREE.Vector2();

export type GameState = 'title' | 'map' | 'play' | 'paused' | 'card' | 'results' | 'cutscene';

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  readonly mats = new Materials();
  col = new CollisionWorld();
  readonly vfx = new Vfx();
  readonly audio = new AudioSystem();
  readonly input: Input;
  readonly cam: CameraRig;
  readonly hud: Hud;
  readonly menus: Menus;
  save: Save = Save.load();
  /** Level-local state (flags, items, collected, stats): fresh every attempt. */
  progress: Progress = new Progress();
  readonly settings: Settings = loadSettings();
  readonly characters: Character[] = [];
  readonly npcs: Npc[] = [];
  readonly npcById = new Map<string, Npc>();
  readonly hostChars = new Map<HostKind, Character>();
  readonly objects: WorldObject[] = [];
  readonly objById = new Map<string, WorldObject>();
  readonly crates: Crate[] = [];
  readonly postcards: PostcardInfo[] = [];
  bits!: StarBits;
  glim!: Character;
  controlled!: Character;
  carrying: Crate | null = null;
  /** Rects [minX,maxX,minZ,maxZ] where heavy objects may not be set down. */
  readonly noDropZones: [number, number, number, number][] = [];
  portraits = {} as Record<HostKind, string>;
  time = 0;
  private rngFn = createSeededRandom(7);
  state: GameState = 'title';
  private readonly loop: Loop;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private sky!: THREE.Mesh;
  action: { t: number; dur: number; label: string; pose: Pose; cb: () => void; shady: boolean } | null = null;
  ejecting = false;
  private ejectT = 0;
  launching = false;
  private launchS: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; kind: 'perfect' | 'miss' } | null = null;
  private possessS: { from: THREE.Vector3; target: Character; t: number; hop: boolean } | null = null;
  /** Level id of the loaded level ('' before the first load). */
  currentArea: AreaId = '';
  level: LevelDef | null = null;
  mode: 'story' | 'chaos' = 'story';
  chaos: Chaos | null = null;
  /** Ability timers (performing, singing, phasing, conga...). */
  readonly ab = { ...ABILITY_STATE };
  private hitstopT = 0;
  private shadowT = 0;
  private pausedForScreenshot = false;
  private reducedMotion = false;
  private titleT = 0;
  private bitsTotal = 0;
  suspicionMax = 0;
  private levelRoot = new THREE.Group();
  private signs: SignAtlas | null = null;
  private lampLights: THREE.PointLight[] = [];
  testMode = false;
  levelT = 0;
  private completeT = -1;
  private checkpointIdx = 0;
  private lastStep = -1;
  stepT = 0;
  private hintLevel = 0;
  private pendingNext: string | null = null;
  readonly extraDefs = new Map<string, unknown>();
  private mapView: MapDiorama | null = null;
  private readonly mapLook = new THREE.Vector3(0, 0, 4);
  private mapFocusId = '';
  private mapT = 0;

  /** Kept for systems that check the post-game "anyone" mode (now: Chaos mode). */
  get storyDone(): boolean {
    return this.mode === 'chaos';
  }

  portraitOf(ch: Character): string {
    const h = ch.host ?? HOSTS.alien;
    return this.portraits[h.id as HostKind] ?? '';
  }

  private hadLock = false;
  private readonly frameInfo = { calls: 0, triangles: 0 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.input = new Input(canvas, document.querySelector('#touch')!, document.querySelector('#stick')!, document.querySelector('#knob')!);
    this.input.onFirstGesture = () => this.audio.unlock();
    this.cam = new CameraRig(this.camera);
    setLang(this.settings.lang || detectLang());
    trStatic(document.querySelector('#app')!);
    this.hud = new Hud(this.camera);
    this.menus = new Menus(this);
    this.vfx.rng = () => this.rngFn();
    this.scene.add(this.vfx.points);
    this.buildLights();
    this.applySettings();
    this.portraits = renderPortraits(this.renderer, this.mats);
    this.bindUi();
    this.loop = new Loop(
      (dt) => this.update(dt),
      () => this.render(),
    );
    this.installHooks();
    if (IS_MOBILE) document.body.classList.add('touch');
    this.setupRotatePrompt();
    document.addEventListener('visibilitychange', () => {
      this.autoQ.reset();
      if (document.hidden && this.state === 'play') this.pause();
      if (document.hidden) this.save.write();
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) this.hadLock = true;
      else if (this.hadLock) {
        this.hadLock = false;
        if (this.state === 'play') this.pause();
      }
    });
    window.addEventListener('beforeunload', () => this.save.write());
  }

  rng(): number {
    return this.rngFn();
  }

  get hostKind(): ControlKind {
    return this.controlled?.host?.id ?? 'alien';
  }

  get actionPose(): Pose | null {
    return this.action?.pose ?? null;
  }

  start(): void {
    this.loop.start();
    this.hud.show(false);
    // Title backdrop: the first level, seen from its showcase camera.
    this.loadLevel(LEVELS[0]);
    this.state = 'title';
    this.menus.title();
    this.audio.setMusic('menu');
    this.bindPlatform();
    requestAnimationFrame(() => requestAnimationFrame(() => Platform.gameReady()));
  }

  dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }

  // ===================================================================== level loading
  private buildLights(): void {
    this.hemi = new THREE.HemisphereLight('#fff4e0', '#7a9a6a', 1.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff0d0', 2.6);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -26;
    sc.right = 26;
    sc.top = 26;
    sc.bottom = -26;
    sc.near = 1;
    sc.far = 120;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.sky = buildSky();
    this.scene.add(this.sky);
  }

  private applyMood(def: LevelDef): void {
    const m = def.mood;
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    u.top.value.set(m.sky[0]);
    u.mid.value.set(m.sky[1]);
    u.bot.value.set(m.sky[2]);
    this.scene.background = new THREE.Color(m.sky[1]);
    this.scene.fog = new THREE.Fog(m.fog, m.fogNear, m.fogFar);
    this.hemi.color.set(m.hemi[0]);
    this.hemi.groundColor.set(m.hemi[1]);
    this.hemi.intensity = m.hemi[2];
    this.sun.color.set(m.sun[0]);
    this.sun.intensity = m.sun[1];
    for (const l of this.lampLights) l.removeFromParent();
    this.lampLights = [];
    const maxLights = this.lowCost ? 2 : 6;
    for (const l of (m.lights ?? []).slice(0, maxLights)) {
      const p = new THREE.PointLight(l.color, l.intensity, l.distance, 1.6);
      p.position.set(l.x, l.y, l.z);
      this.levelRoot.add(p);
      this.lampLights.push(p);
    }
  }

  private buildGround(def: LevelDef): THREE.Mesh {
    const step = 2;
    const [x0, x1, z0, z1] = def.bounds;
    const pad = 46;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (let x = Math.floor((x0 - pad) / 2) * 2; x < x1 + pad; x += step) {
      for (let z = Math.floor((z0 - pad) / 2) * 2; z < z1 + pad; z += step) {
        c.set(def.ground(x + 1, z + 1));
        for (const [qx, qz] of [
          [x, z],
          [x, z + step],
          [x + step, z],
          [x + step, z],
          [x, z + step],
          [x + step, z + step],
        ]) {
          pos.push(qx, 0, qz);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, this.mats.world);
    m.receiveShadow = true;
    m.name = 'ground';
    return m;
  }

  unloadLevel(): void {
    this.cancelFlights();
    this.action = null;
    this.carrying = null;
    this.ejecting = false;
    this.launching = false;
    for (const k of Object.keys(ABILITY_STATE) as (keyof typeof ABILITY_STATE)[]) this.ab[k] = ABILITY_STATE[k];
    this.audio.stopLoop('sing');
    this.audio.stopLoop('phaseLoop');
    this.audio.stopLoop('laserHum');
    this.audio.stopLoop('carryStrain');
    this.hud.clearBubbles();
    this.hud.clearTransient();
    this.scene.remove(this.levelRoot);
    const seen = new Set<THREE.BufferGeometry>();
    this.levelRoot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !seen.has(m.geometry)) {
        seen.add(m.geometry);
        m.geometry.dispose();
      }
    });
    if (this.signs) {
      this.signs.texture.dispose();
      this.signs.material.dispose();
      this.signs = null;
    }
    if (this.bits) {
      this.scene.remove(this.bits.mesh);
      this.bits.mesh.geometry.dispose();
    }
    this.characters.length = 0;
    this.npcs.length = 0;
    this.npcById.clear();
    this.hostChars.clear();
    this.objects.length = 0;
    this.objById.clear();
    this.crates.length = 0;
    this.postcards.length = 0;
    this.noDropZones.length = 0;
    this.levelRoot = new THREE.Group();
    this.level = null;
  }

  loadLevel(def: LevelDef, mode: 'story' | 'chaos' = 'story'): void {
    this.unloadLevel();
    this.chaos?.stop();
    this.chaos = null;
    this.level = def;
    this.mode = mode;
    this.currentArea = def.id;
    this.rngFn = createSeededRandom(def.num * 131 + 7);
    this.col = new CollisionWorld();
    const [bx0, bx1, bz0, bz1] = def.bounds;
    this.col.bounds = { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 };
    this.progress = new Progress();
    this.scene.add(this.levelRoot);
    this.applyMood(def);
    this.levelRoot.add(this.buildGround(def));

    const signs = new SignAtlas();
    this.signs = signs;
    const spawns: NpcSpawn[] = [];
    const bitDefs: BitDef[] = [];
    let bitN = 0;
    const k = new KitBuilder();
    const ctx: AreaCtx = {
      g: this,
      area: def.id,
      k,
      props: new Props(k, this.col),
      col: this.col,
      signs,
      mats: this.mats,
      spawns,
      bits: bitDefs,
      add: <T extends WorldObject>(o: T) => this.addObject(o),
      bit: (x, y, z) => {
        bitDefs.push({ id: `bit-${def.id}-${bitN++}`, area: def.id, x, y, z });
      },
      rng: () => this.rngFn(),
    };
    def.build(ctx);
    const g = new THREE.Group();
    g.name = `level-${def.id}`;
    k.buildInto(g, this.mats, def.id);
    this.levelRoot.add(g);
    // Backdrop rings around the level centre so the world never ends in a void.
    const back = new KitBuilder();
    buildBackdrop(back, () => this.rngFn());
    buildClouds(back, () => this.rngFn());
    const bg = new THREE.Group();
    back.buildInto(bg, this.mats, 'backdrop', false);
    for (const c of bg.children) (c as THREE.Mesh).receiveShadow = false;
    bg.position.set((bx0 + bx1) / 2, 0, (bz0 + bz1) / 2);
    bg.scale.setScalar(0.85);
    this.levelRoot.add(bg);
    const signMesh = signs.build();
    if (signMesh) this.levelRoot.add(signMesh);

    this.bits = new StarBits(bitDefs, this.mats);
    this.bitsTotal = bitDefs.length;
    this.scene.add(this.bits.mesh);

    // Glim in the chosen costume.
    this.glim = new Character('glim', 'Glim', 'alien', glimSpec(this.save.costume), this.mats, HOSTS.alien, 0, def.id);
    this.addCharacter(this.glim);
    this.controlled = this.glim;
    let seed = 1;
    for (const s of spawns) {
      let ch: Character;
      if (s.type === 'host' && s.host) {
        const h = HOSTS[s.host];
        ch = new Character(s.id, h.name, s.host, h.spec, this.mats, h, seed++, s.area);
        if (!this.hostChars.has(s.host)) this.hostChars.set(s.host, ch);
      } else if (s.type === 'named' && s.named) {
        const n = NAMED[s.named];
        ch = new Character(s.id, n.name, 'civilian', n.spec, this.mats, null, seed++, s.area);
      } else {
        const r = createSeededRandom(seed * 97 + 13 + def.num * 7);
        const spec = civilianSpec(s.civ ?? 'shopper', r);
        ch = new Character(s.id, 'Passer-by', 'civilian', spec, this.mats, null, seed++, s.area);
      }
      ch.place(s.x, s.y ?? 0, s.z, s.yaw ?? 0);
      this.addCharacter(ch);
      const npc = new Npc(ch, s, this);
      this.npcs.push(npc);
      this.npcById.set(s.id, npc);
    }
    for (const o of this.objects) o.init(this);
    for (const n of this.npcs) n.syncFlags(this);
    const sp = def.spawn;
    this.glim.place(sp[0], 0, sp[1], sp[2]);
    this.cam.yaw = sp[2] + Math.PI;
    this.cam.pitch = 0.42;
    this.cam.heightOffset = 1;
    this.cam.snap(this.glim.pos);
    this.levelT = 0;
    this.completeT = -1;
    this.checkpointIdx = 0;
    this.lastStep = -1;
    this.stepT = 0;
    this.hintLevel = 0;
    this.suspicionMax = 0;
    this.tipId = null;
    def.ready?.(this);
    this.renderer.shadowMap.needsUpdate = true;
  }

  addObject<T extends WorldObject>(o: T): T {
    this.objects.push(o);
    this.objById.set(o.id, o);
    this.levelRoot.add(o.group);
    if (o instanceof Crate) this.crates.push(o);
    if (o instanceof Postcard) this.postcards.push({ id: o.id, area: o.area, title: o.title, text: o.text });
    return o;
  }

  registerPostcard(id: string, area: AreaId, title: string, text: string): void {
    this.postcards.push({ id, area, title, text });
  }

  /** Extra meshes a level wants in its root (dynamic props). */
  addToLevel(o: THREE.Object3D): void {
    this.levelRoot.add(o);
  }

  private removeCharacter(c: Character): void {
    const i = this.characters.indexOf(c);
    if (i >= 0) this.characters.splice(i, 1);
    this.levelRoot.remove(c.model.root);
    c.model.dispose();
  }

  private addCharacter(c: Character): void {
    this.characters.push(c);
    this.levelRoot.add(c.model.root);
    c.onStep = (ch) => {
      if (this.near(ch.pos, 16)) this.audio.footstep(ch.kind, ch.pos);
      if (ch === this.controlled && (ch.host?.id === 'strongman' || ch.host?.id === 'robot' || ch.host?.id === 'lion')) this.cam.addTrauma(0.05);
    };
    c.onLand = (ch, impact) => {
      if (ch === this.controlled) {
        this.audio.play('land', { pos: ch.pos, volume: 0.4 + impact });
        if (impact > 0.3) this.vfx.burst('puff', ch.pos.x, ch.pos.y + 0.05, ch.pos.z, { count: 8, color: '#f4ecd8', speed: 2.5, up: 0.4 });
        if ((ch.host?.id === 'strongman' || ch.host?.id === 'robot') && impact > 0.2) this.shake(0.3);
      }
    };
  }

  // ===================================================================== flow
  /** Title → Play: first-timers go straight into level 1, returning players see the map. */
  play(): void {
    this.audio.unlock();
    if (!this.save.hasProgress) this.startLevel(LEVELS[0].id);
    else this.openMap();
  }

  openMap(focus?: string): void {
    this.state = 'map';
    this.hud.show(false);
    this.hud.clearBubbles();
    document.querySelector('#touch')!.classList.add('hidden');
    this.audio.setPaused(false);
    this.audio.setMusic('menu');
    this.input.releasePointerLock();
    if (!this.mapView) this.mapView = new MapDiorama(this.mats);
    this.mapView.setProgress(LEVELS.map((l) => this.save.level(l.id).done), LEVELS.map((l) => this.isUnlocked(l.id)), this.chaosUnlocked);
    this.renderer.shadowMap.needsUpdate = true;
    this.menus.map(focus);
  }

  /** Map camera glides toward the selected landmark. */
  setMapFocus(id: string): void {
    this.mapFocusId = id;
  }

  private mapAnchor(id: string): THREE.Vector3 | null {
    if (!this.mapView) return null;
    if (id === 'chaos') return this.mapView.chaosAnchor;
    const i = LEVELS.findIndex((l) => l.id === id);
    return i >= 0 ? (this.mapView.anchors[i] ?? null) : null;
  }

  private updateMap(dt: number): void {
    const mv = this.mapView!;
    this.mapT += dt;
    mv.update(this.mapT, dt);
    const a = this.mapAnchor(this.mapFocusId);
    const tx = a ? a.x * 0.55 : 0;
    const tz = a ? a.z * 0.55 + 2 : 4;
    const k = 1 - Math.exp(-2.5 * dt);
    this.mapLook.x += (tx - this.mapLook.x) * k;
    this.mapLook.z += (tz - this.mapLook.z) * k;
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const portrait = H > W * 1.05;
    const dist = portrait ? 74 : 52;
    const sway = Math.sin(this.mapT * 0.15) * 0.06;
    this.camera.position.set(this.mapLook.x + Math.sin(sway) * dist * 0.75, dist * 0.78, this.mapLook.z + Math.cos(sway) * dist * 0.75);
    this.camera.lookAt(this.mapLook.x, 0, this.mapLook.z);
    // Keep the island centred in the space the info card leaves free.
    const card = document.querySelector('.map-card');
    const r = card?.getBoundingClientRect();
    if (r && r.width > 0) {
      if (r.left > W * 0.45) this.camera.setViewOffset(W, H, (W - r.left) / 2, -24, W, H);
      else this.camera.setViewOffset(W, H, 0, (H - r.top) / 2 - 20, W, H);
    } else this.camera.clearViewOffset();
    this.camera.updateMatrixWorld();
    this.menus.positionMapNodes((id) => {
      const p = this.mapAnchor(id);
      if (!p) return null;
      tmpV.copy(p).project(this.camera);
      return [((tmpV.x + 1) / 2) * W, ((1 - tmpV.y) / 2) * H];
    });
  }

  /** Level ids unlocked in story order. */
  isUnlocked(id: string): boolean {
    const i = LEVELS.findIndex((l) => l.id === id);
    if (i <= 0) return true;
    return this.save.level(LEVELS[i - 1].id).done;
  }

  get chaosUnlocked(): boolean {
    return this.save.level('L3').done;
  }

  startLevel(id: string, mode: 'story' | 'chaos' = 'story'): void {
    const def = levelById(id);
    if (!def) return;
    this.menus.close();
    this.loadLevel(def, mode);
    this.state = 'play';
    if (mode === 'story') {
      const rec = this.save.level(def.id);
      rec.plays += 1;
      this.save.touch();
    }
    this.hud.show(true);
    document.querySelector('#touch')!.classList.toggle('hidden', !IS_MOBILE);
    this.audio.setMusic(def.music);
    this.audio.setAmbience(def.amb);
    if (mode === 'story') this.hud.showBanner(`${def.num}. ${tr(def.name)}`, def.tagline, def.color);
    Platform.levelStarted(def.id);
    Platform.levelResumed(def.id);
    if (mode === 'story') window.setTimeout(() => this.say(this.glim, this.glimIntro(def), true), 900);
  }

  private glimIntro(def: LevelDef): string {
    return def.num === 1 ? 'Blorp?! My saucer! Where did my parts go?' : ['Blorp! Another part is close, I can feel it.', 'Bleep bloop. Part detected!', 'Ooh. This place looks fun.'][def.num % 3];
  }

  restartLevel(): void {
    if (!this.level) return;
    const id = this.level.id;
    const mode = this.mode;
    if (mode === 'chaos') this.chaos?.restart();
    else this.startLevel(id, mode);
  }

  pause(): void {
    if (this.state !== 'play') return;
    this.hadLock = false;
    this.state = 'paused';
    if (this.level) Platform.levelPaused(this.level.id);
    this.input.releasePointerLock();
    this.audio.setPaused(true);
    this.audio.play('uiOpen');
    this.menus.pause();
  }

  resume(): void {
    this.menus.close();
    this.state = 'play';
    if (this.level) Platform.levelResumed(this.level.id);
    this.audio.setPaused(false);
  }

  quitToMap(): void {
    this.menus.close();
    if (this.level) Platform.levelPaused(this.level.id);
    this.save.write();
    this.audio.stopLoop('sing');
    this.audio.stopLoop('phaseLoop');
    this.audio.stopLoop('laserHum');
    this.chaos?.stop();
    this.openMap(this.level?.id);
  }

  quitToTitle(): void {
    this.menus.close();
    this.state = 'title';
    if (this.level) Platform.levelPaused(this.level.id);
    this.save.write();
    this.hud.show(false);
    this.hud.clearBubbles();
    document.querySelector('#touch')!.classList.add('hidden');
    this.audio.setPaused(false);
    this.audio.stopLoop('sing');
    this.audio.stopLoop('phaseLoop');
    this.audio.stopLoop('laserHum');
    this.audio.setMusic('menu');
    this.menus.title();
  }

  /** Abort the possession hop / cannon arc and undo their transforms. */
  private cancelFlights(): void {
    if (this.possessS && this.glim) {
      this.possessS = null;
      this.glim.locked = 0;
    }
    if (this.launchS) {
      this.launchS = null;
      this.controlled.vel.set(0, 0, 0);
    }
    this.launching = false;
    if (this.glim) {
      this.glim.model.root.rotation.x = 0;
      this.glim.model.root.scale.setScalar(1);
    }
    for (const ch of this.characters) ch.model.root.rotation.x = 0;
  }

  unstuck(): void {
    this.cancelFlights();
    if (this.controlled !== this.glim) this.exitHost(true);
    for (const c of this.crates) {
      if (c.style.kind !== 'crate') continue;
      const onPlate = this.objects.some((o) => o instanceof Plate && c.isInside(o.pos.x - o.w / 2, o.pos.x + o.w / 2, o.pos.z - o.d / 2, o.pos.z + o.d / 2));
      if (!onPlate && c.state === 'rest') c.resetHome(this);
    }
    const sp = this.checkpointPos();
    this.glim.place(sp[0], 0, sp[1], sp[2]);
    this.cam.snap(this.glim.pos);
  }

  /** Platform audio state (ads, tab switches, platform mute) and our own mute button. */
  private platformAudio = true;
  private platformPaused = false;

  private bindPlatform(): void {
    this.platformAudio = Platform.audioEnabled;
    this.applyVolumes();
    Platform.onAudioState((on) => {
      this.platformAudio = on;
      this.applyVolumes();
    });
    const pause = (p: boolean) => {
      this.platformPaused = p;
      this.input.releasePointerLock();
      this.audio.setPaused(p || this.state === 'paused');
      this.applyVolumes();
    };
    Platform.onPauseState(pause);
    Platform.onInterstitialState(pause);
  }

  private applyVolumes(): void {
    const s = this.settings;
    const on = this.platformAudio && !this.platformPaused && !s.muted;
    this.audio.setVolumes(on ? s.music : 0, on ? s.sfx : 0);
    document.querySelector('#btn-mute')?.classList.toggle('muted', s.muted);
  }

  toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    saveSettings(this.settings);
    this.applyVolumes();
    if (!this.settings.muted) this.audio.play('uiClick');
  }

  applySettings(): void {
    const s = this.settings;
    this.applyVolumes();
    this.input.sensitivity = s.sensitivity;
    this.input.invertY = s.invertY;
    this.cam.reducedShake = s.reducedMotion;
    this.applyQuality();
  }

  /** The tier currently in force: fixed for High/Low, adaptive for Auto. */
  get qualityTier(): QualityTier {
    const q = this.settings.quality;
    if (q === 'low') return MANUAL_LOW;
    return TIERS[q === 'high' ? MANUAL_HIGH : this.autoQ.tier];
  }

  readonly autoQ = new AutoQuality(() => this.applyQuality());

  private applyQuality(): void {
    const t = this.qualityTier;
    if (this.sun.shadow.mapSize.x !== t.shadow) {
      this.sun.shadow.mapSize.set(t.shadow, t.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.shadowMap.enabled = true;
    this.maxDpr = t.dpr;
    this.vfx.density = t.vfx;
    resizeRenderer(this.renderer, this.camera, this.maxDpr);
  }
  private maxDpr = 2;

  /** Phones held upright get a skippable "turn sideways" card; play pauses under it. */
  private rotateDismissed = false;
  private setupRotatePrompt(): void {
    const el = document.querySelector<HTMLElement>('#rotate')!;
    const check = () => {
      const portrait = window.innerHeight > window.innerWidth * 1.05;
      const show = IS_MOBILE && portrait && !this.rotateDismissed;
      if (show && el.classList.contains('hidden') && this.state === 'play') this.pause();
      el.classList.toggle('hidden', !show);
    };
    el.querySelector('#rotate-dismiss')!.addEventListener('click', () => {
      this.rotateDismissed = true;
      this.audio.play('uiClick');
      check();
    });
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    check();
  }
  get lowCost(): boolean {
    return IS_MOBILE || this.qualityTier.lowCost;
  }

  private bindUi(): void {
    document.querySelector('#btn-pause')!.addEventListener('click', () => {
      this.audio.play('uiClick');
      this.pause();
    });
    document.querySelector('#btn-mute')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleMute();
    });
    const hintBtn = document.querySelector<HTMLElement>('#tracker-hint-btn')!;
    hintBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.requestHint();
    });
    document.querySelector('#tracker')!.addEventListener('click', () => this.requestHint());
    this.input.bindButton(document.querySelector('#t-ability')!, 'ability');
    this.input.bindButton(document.querySelector('#t-interact')!, 'interact');
    this.input.bindButton(document.querySelector('#t-jump')!, 'jump');
    this.input.bindButton(document.querySelector('#t-exit')!, 'exit');
    this.input.bindButton(document.querySelector('#t-run')!, 'run');
  }

  // ===================================================================== helpers for systems
  near(p: THREE.Vector3, r: number): boolean {
    const c = this.controlled.pos;
    return (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < r * r;
  }

  setFlag(name: string, on = true): void {
    if (this.progress.set(name, on) && on) this.onFlag(name);
  }

  flag(name: string): boolean {
    return this.progress.flag(name);
  }

  hasItem(id: ItemId): boolean {
    return this.progress.items.has(id);
  }

  giveItem(id: ItemId): void {
    if (this.progress.items.has(id)) return;
    this.progress.items.add(id);
    this.audio.play('collect', { pitch: 0.8 });
    const info = ITEM_INFO[id];
    this.hud.toast(`${ITEM_ICONS[id] ?? ICON.star} Got <b>${info?.name ?? id}</b>${info ? ` — ${info.desc}` : ''}`, 'mint', 3.6);
  }

  takeItem(id: ItemId): void {
    this.progress.items.delete(id);
  }

  hint(text: string, seconds = 4.2): void {
    this.hud.toast(text, 'hint', seconds);
  }

  say(ch: Character, text: string, me = false): void {
    if (!this.near(ch.pos, 26)) return;
    this.hud.say(text, () => (ch.model.root.visible ? ch.model.topWorld(tmpV2).clone() : null), me || ch === this.controlled);
    ch.barkCooldown = Math.max(ch.barkCooldown, 3);
    const pitch = ch.host ? ch.host.voice : (NAMED[ch.id]?.voice ?? 1) * (ch.model.height < 1.3 ? 1.5 : 1);
    this.audio.voice(ch.kind, Math.min(8, 2 + Math.floor(text.length / 6)), pitch, ch.pos);
  }

  shake(a: number): void {
    if (!this.settings.reducedMotion) this.cam.addTrauma(a);
  }

  hitstop(seconds: number): void {
    this.hitstopT = Math.max(this.hitstopT, seconds);
  }

  beginAction(dur: number, label: string, pose: Pose, cb: () => void, shady = false): void {
    if (this.action) return;
    this.action = { t: 0, dur, label, pose, cb, shady };
    this.controlled.vel.x = this.controlled.vel.z = 0;
    if (pose === 'pick') this.audio.play('pickLock', { pos: this.controlled.pos });
  }

  awardBits(n: number, pos: THREE.Vector3, msg: string): void {
    this.progress.bump('bonusBits', n);
    this.audio.play('collect', { pos, pitch: 1.2 });
    this.vfx.burst('star', pos.x, pos.y + 1.5, pos.z, { count: 14, color: '#ffd64a', speed: 3, up: 3 });
    this.hud.toast(`${msg} <b>+${n} coins</b>`, 'gold');
  }

  bitsCount(): [number, number] {
    const [got, total] = this.bits.countIn(null);
    return [got + this.progress.stat('bonusBits'), total];
  }

  achieve(id: string): void {
    if (this.save.achievements.has(id) || this.testMode) return;
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return;
    this.save.achievements.add(id);
    this.save.touch();
    this.audio.play('achievement');
    this.hud.toast(`${ICON.medal} Trophy: <b>${a.name}</b><br><small>${a.desc}</small>`, 'gold', 4.5);
  }

  // ===================================================================== flag reactions
  private onFlag(name: string): void {
    this.level?.onFlag?.(this, name);
    for (const n of this.npcs) if (n.spawn.relocate?.flag === name || n.spawn.guard?.movedFlag === name) n.syncFlags(this);
    for (const s of this.level?.solutions ?? []) {
      if (s.flag === name && this.mode === 'story') {
        const rec = this.save.level(this.level!.id);
        if (!rec.solutions.includes(s.id)) this.hud.toast(`${ICON.star} New solution found: <b>${s.name}</b>`, 'gold', 4);
      }
    }
  }

  collectPostcard(pc: Postcard | PostcardInfo): void {
    this.progress.collected.add(pc.id);
    this.audio.play('discover');
    this.hud.toast(`${ICON.envelope} Postcard: <b>${pc.title}</b><br><small>${pc.text}</small>`, 'pink', 6);
  }

  collectPickup(p: Pickup): void {
    this.progress.collected.add(p.id);
    const pos = p.pos;
    if (p.kind === 'star') {
      this.setFlag('secret');
      this.audio.play('core');
      this.hitstop(0.1);
      this.shake(0.4);
      this.flash();
      this.vfx.burst('star', pos.x, pos.y, pos.z, { count: 40, color: ['#ffe27a', '#ffffff', '#ff8fc0'], speed: 6, up: 4, size: 0.5 });
      this.hud.showBanner('Secret Star!', 'You found this level\'s hidden star', '#ffe27a');
      this.say(this.controlled, 'Shiny! Blorp!', true);
      this.save.bump('secretStars');
      return;
    }
    if (p.kind === 'costume') {
      this.setFlag('costumeBox');
      this.audio.play('discover');
      this.vfx.burst('confetti', pos.x, pos.y + 0.5, pos.z, { count: 40, color: ['#ff6fb5', '#ffe27a', '#5fe0b8'], speed: 5, up: 4, gravity: 5 });
      const c = costumeById(p.opts.costume ?? 'classic');
      this.hud.toast(`${ICON.star} Costume found: <b>${c.name}</b>! Wear it from the Wardrobe.`, 'pink', 5);
      return;
    }
    // Saucer part: the level is complete.
    this.setFlag('part');
    this.audio.play('core');
    this.audio.play('missionComplete');
    this.hitstop(0.14);
    this.shake(0.6);
    this.flash();
    this.vfx.burst('star', pos.x, pos.y, pos.z, { count: 60, color: ['#9ff0cf', '#ffe27a', '#ffffff', '#ff8fc0'], speed: 7, up: 5, size: 0.55 });
    this.vfx.ring(pos.x, pos.y, pos.z, '#9ff0cf', 6, 0.7);
    this.hud.showBanner('Saucer part recovered!', this.level?.name ?? '', '#5fe0b8');
    this.say(this.controlled, 'Blorp blorp! Got it!', true);
    if (!this.level?.finale) this.completeT = 0;
  }

  /** Finale levels end on their own trigger (the saucer launch). */
  endFinale(): void {
    if (this.completeT < 0) this.completeT = 0;
  }

  /** Screams spread: nearby civilians panic too. */
  panicNear(pos: THREE.Vector3, src: Npc): void {
    let fleeing = 0;
    for (const n of this.npcs) {
      if (n === src || n.ch.possessed || n.isGuard) continue;
      const d = Math.hypot(n.ch.pos.x - pos.x, n.ch.pos.z - pos.z);
      if (d < 6 && n.state !== 'flee' && n.state !== 'sleep' && !n.spawn.busy) {
        n.flee(this, this.controlled.pos, 3.5);
        if (this.rng() < 0.4) this.say(n.ch, 'AAAAH!');
      }
      if (n.state === 'flee') fleeing += 1;
    }
    if (fleeing >= 5) this.achieve('panic');
    this.chaos?.onPanic(fleeing);
  }

  // ===================================================================== possession
  /** A wary key character facing Glim notices the approach. */
  private wareOf(target: Character): Npc | null {
    const npc = this.npcById.get(target.id);
    if (!npc || !npc.spawn.wary) return null;
    if (npc.state === 'watch' || npc.state === 'follow' || npc.state === 'sleep' || npc.state === 'nap' || npc.state === 'dazed' || npc.state === 'dance' || npc.state === 'flee' || npc.state === 'shocked' || npc.state === 'eat') return null;
    const p = this.controlled.pos;
    const dx = p.x - target.pos.x;
    const dz = p.z - target.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const facing = (dx * Math.sin(target.yaw) + dz * Math.cos(target.yaw)) / d;
    return facing > -0.1 ? npc : null;
  }

  private startPossess(target: Character, hop = false): void {
    if (this.possessS) return;
    const ware = this.wareOf(target);
    if (ware) {
      // Bounced off: they saw it coming.
      const c = this.controlled;
      this.audio.play('denied', { pos: target.pos });
      this.say(target, ['Whoa! Shoo, bug!', 'Not today, jellybean!', 'I see you!', 'Hands off, little guy!'][Math.floor(this.rng() * 4)]);
      ware.suspicion = Math.min(1.2, ware.suspicion + 0.35);
      target.faceToward(c.pos.x, c.pos.z);
      tmpV.set(c.pos.x - target.pos.x, 0, c.pos.z - target.pos.z).normalize();
      c.vel.set(tmpV.x * 6, 5, tmpV.z * 6);
      c.grounded = false;
      this.hint(`<b>${shortName(target.host?.name ?? '')}</b> sees you coming! Sneak up from <b>behind</b>, or distract them first.`, 5);
      this.progress.bump('bounced');
      return;
    }
    if (hop) {
      // Body-to-body: leave the current host silently and fly straight across.
      const from = this.controlled.model.topWorld(new THREE.Vector3());
      this.exitHost(true, true);
      this.glim.pos.copy(from);
      this.possessS = { from, target, t: 0, hop: true };
    } else {
      if (this.controlled !== this.glim) return;
      this.possessS = { from: this.glim.pos.clone(), target, t: 0, hop: false };
    }
    this.glim.locked = 1;
    this.audio.play('possess', { pos: target.pos });
    const npc = this.npcById.get(target.id);
    if (npc) {
      if (npc.state === 'sing') this.audio.stopLoop('sing');
      npc.autoSingT = 0;
      npc.autoPerformT = 0;
      npc.state = 'idle';
      target.wish.set(0, 0);
      target.faceToward(this.glim.pos.x, this.glim.pos.z);
      target.model.emotion = 'alarmed';
    }
  }

  private finishPossess(target: Character): void {
    const h = target.host!;
    const firstTime = !this.save.discovered.has(h.id);
    const npcB = this.npcById.get(target.id);
    if (npcB?.blocker) npcB.blocker.enabled = false;
    this.possessS = null;
    this.glim.model.root.visible = false;
    this.glim.active = false;
    target.possessed = true;
    target.model.setPossessed(true);
    target.model.kick(-5);
    target.model.wobble(1);
    this.controlled = target;
    this.cam.heightOffset = Math.max(0.8, target.model.height * 0.75);
    this.vfx.burst('star', target.pos.x, target.pos.y + target.model.height, target.pos.z, { count: 18, color: ['#5fe0b8', '#ff6fb5', '#ffffff'], speed: 4, up: 3 });
    this.vfx.ring(target.pos.x, target.pos.y + target.model.height * 0.5, target.pos.z, '#5fe0b8', 3, 0.4);
    this.progress.bump('possessions');
    this.save.bump('possessions');
    this.achieve('first_ride');
    let said = false;
    for (const n of this.npcs) {
      if (n.ch === target) continue;
      if (n.canSee(this, target.pos, 10)) {
        n.suspicion = Math.min(1.2, n.suspicion + 0.6);
        if (!said) {
          this.say(n.ch, POSSESS_SEEN[Math.floor(this.rng() * POSSESS_SEEN.length)]);
          said = true;
        }
      }
    }
    if (firstTime && this.mode === 'story') {
      this.save.discovered.add(h.id);
      this.save.touch();
      this.audio.play('discover');
      if (HOST_ORDER.every((k) => this.save.discovered.has(k))) this.achieve('wardrobe');
      this.state = 'card';
      this.input.releasePointerLock();
      this.menus.discover(h.id as HostKind, () => {
        this.state = 'play';
      });
    } else {
      this.hud.toast(`You are now <b>${h.name}</b> · F: ${h.ability}`, '', 2.2);
    }
    this.chaos?.onPossess(target);
  }

  /** Hop out of the current host. */
  exitHost(silent = false, toHop = false): void {
    const host = this.controlled;
    if (host === this.glim) return;
    if (this.carrying) this.carrying.drop(this);
    const npc = this.npcById.get(host.id);
    if (npc) {
      npc.autoPerformT = this.ab.performT > 0 ? this.ab.performT + 6 : 0;
      npc.autoSingT = this.ab.singT > 0 ? this.ab.singT + 5 : 0;
    }
    this.ab.performT = 0;
    this.ab.congaT = 0;
    if (this.ab.singT > 0) {
      this.ab.singT = 0;
      if (!npc || npc.autoSingT <= 0) this.audio.stopLoop('sing');
    }
    if (this.ab.phaseT > 0) this.endPhase(true);
    this.action = null;
    host.possessed = false;
    host.model.setPossessed(false);
    host.model.kick(3);
    host.model.pose = 'none';
    host.stats = host.host!.stats;
    if (!toHop) {
      const yaw = host.yaw;
      const tries = [Math.PI, Math.PI / 2, -Math.PI / 2, 0, Math.PI * 0.75, -Math.PI * 0.75];
      let placed = false;
      for (const a of tries) {
        const d = host.model.radius + 0.55;
        const x = host.pos.x + Math.sin(yaw + a) * d;
        const z = host.pos.z + Math.cos(yaw + a) * d;
        if (!this.col.overlapsSolid(x, host.pos.y + 0.05, z, this.glim.mover)) {
          this.glim.place(x, host.pos.y, z, yaw + a);
          placed = true;
          break;
        }
      }
      if (!placed) this.glim.place(host.pos.x, host.pos.y + host.model.height, host.pos.z, yaw);
      this.glim.vel.set(Math.sin(this.glim.yaw) * 3, 7, Math.cos(this.glim.yaw) * 3);
      this.glim.grounded = false;
    }
    this.glim.model.root.visible = true;
    this.glim.active = true;
    this.glim.locked = 0;
    this.controlled = this.glim;
    this.cam.heightOffset = 1.0;
    if (npc) npc.onExit(this);
    if (!silent) {
      this.audio.play('unpossess', { pos: host.pos });
      this.vfx.burst('puff', host.pos.x, host.pos.y + host.model.height, host.pos.z, { count: 12, color: ['#5fe0b8', '#ffffff'], speed: 3, up: 2 });
      for (const n of this.npcs) if (n.ch !== host && n.canSee(this, host.pos, 9)) n.suspicion = Math.min(1.2, n.suspicion + 0.4);
    }
  }

  // ===================================================================== consequences
  caught(npc: Npc): void {
    if (this.ejecting || this.possessS || this.launchS || this.completeT >= 0) return;
    const first = this.progress.stat('caught') === 0;
    this.progress.bump('caught');
    this.save.bump('caught');
    this.achieve('busted');
    this.say(npc.ch, 'GOTCHA! Out you go!');
    this.audio.play('caught');
    this.eject(
      `${ICON.bolt} <b>Alarm!</b> ${npc.ch.name} caught Glim. Back to the last checkpoint.${first && this.mode === 'story' ? '<br><small>The "no alarm" star is lost for this run.</small>' : ''}`,
      'caught',
    );
  }

  eject(msg: string, _reason: string): void {
    if (this.ejecting) return;
    this.cancelFlights();
    this.ejecting = true;
    this.ejectT = 1.1;
    this.flash();
    this.shake(0.6);
    this.hitstop(0.1);
    if (this.controlled !== this.glim) this.exitHost(true);
    this.hud.toast(msg, 'pink', 4.5);
  }

  private checkpointPos(): [number, number, number] {
    const def = this.level;
    if (!def) return [0, 0, 0];
    const cp = def.checkpoints[this.checkpointIdx];
    return cp ? cp.pos : def.spawn;
  }

  private finishEject(): void {
    this.ejecting = false;
    const sp = this.checkpointPos();
    this.glim.place(sp[0], 0, sp[1], sp[2]);
    this.glim.model.kick(-4);
    this.glim.model.emotion = 'dazed';
    this.cam.yaw = sp[2] + Math.PI;
    this.cam.snap(this.glim.pos);
    for (const n of this.npcs) {
      n.suspicion = 0;
      if (n.state === 'chase') n.goHome();
    }
  }

  launch(from: THREE.Vector3, to: THREE.Vector3, dur: number, kind: 'perfect' | 'miss'): void {
    if (this.carrying) this.carrying.drop(this);
    this.launchS = { from: from.clone(), to: to.clone(), t: 0, dur, kind };
    this.launching = true;
    this.cam.punchFov(1);
    if (this.hostKind === 'strongman') this.achieve('cannon_brick');
    if (kind === 'miss') this.achieve('miss');
  }

  proclaim(): void {
    const c = this.controlled;
    this.audio.play('proclaim', { pos: c.pos });
    this.audio.play('cheer', { pos: c.pos });
    this.say(c, 'By decree of the Mayor: HOLIDAY!', true);
    c.model.pose = 'proclaim';
    this.vfx.burst('confetti', c.pos.x, c.pos.y + 2.5, c.pos.z, { count: 60, color: ['#ff8fc0', '#ffe27a', '#5fe0b8', '#4a8fe0', '#e2473f'], speed: 6, up: 5, gravity: 5, life: 2 });
    for (const n of this.npcs) if (!n.ch.possessed && Math.hypot(n.ch.pos.x - c.pos.x, n.ch.pos.z - c.pos.z) < 13) n.onDecree(this);
  }

  flash(): void {
    const f = document.querySelector('#flash')!;
    f.classList.add('on');
    window.setTimeout(() => f.classList.remove('on'), 60);
  }

  // ===================================================================== npc-driven abilities
  npcPerform(npc: Npc): void {
    const n = npc as unknown as { _pt?: number };
    if (this.time - (n._pt ?? -1) < 0.3) return;
    n._pt = this.time;
    this.showAt(npc.ch.pos, npc.autoPerformT + 2, npc.ch);
  }

  npcSing(npc: Npc): void {
    this.songAt(npc.ch, true);
    this.audio.setLoopPosition('sing', npc.ch.pos);
    if (npc.autoSingT <= 0.1) this.audio.stopLoop('sing');
  }

  showAt(pos: THREE.Vector3, duration: number, performer: Character, radius = 9): number {
    let watchers = 0;
    for (const n of this.npcs) {
      if (n.ch === performer || n.ch.possessed) continue;
      const d = Math.hypot(n.ch.pos.x - pos.x, n.ch.pos.z - pos.z);
      if (d < radius) n.onShow(this, pos, duration);
      if (n.state === 'watch' && Math.hypot(n.focus.x - pos.x, n.focus.z - pos.z) < 2) watchers += 1;
    }
    if (watchers >= 6) this.achieve('encore');
    this.chaos?.onWatchers(watchers);
    if (this.rng() < 0.5) {
      this.vfx.spawn('star', pos.x + (this.rng() - 0.5), pos.y + 2.2, pos.z + (this.rng() - 0.5), (this.rng() - 0.5) * 2, 2.5, (this.rng() - 0.5) * 2, ['#ffe27a', '#ff8fc0', '#5fe0b8'][Math.floor(this.rng() * 3)], 0.3, 1, 3);
    }
    return watchers;
  }

  songAt(singer: Character, strong: boolean): void {
    for (const n of this.npcs) {
      if (n.ch === singer || n.ch.possessed) continue;
      const d = Math.hypot(n.ch.pos.x - singer.pos.x, n.ch.pos.z - singer.pos.z);
      const r = strong ? (n.spawn.fan ? 15 : 9) : 3;
      if (d < r) n.onSong(this, singer, strong);
    }
    if (this.rng() < 0.25) {
      this.vfx.spawn('note', singer.pos.x + (this.rng() - 0.5) * 0.6, singer.pos.y + singer.model.height + 0.2, singer.pos.z, (this.rng() - 0.5) * 1.5, 1.2, (this.rng() - 0.5) * 1.5, strong ? ['#ff6fb5', '#b79cf0', '#ffe27a'][Math.floor(this.rng() * 3)] : '#9a90b0', strong ? 0.45 : 0.3, 1.6);
    }
  }

  endPhase(silent: boolean): void {
    this.ab.phaseT = 0;
    this.controlled.mover.phasing = false;
    this.controlled.model.setGhostOpacity(0.72);
    this.audio.stopLoop('phaseLoop');
    if (!silent) this.audio.play('phase', { pitch: 0.8 });
  }

  /** NPCs around the controlled host, optionally only those in front. */
  around(r: number, front = false, from?: THREE.Vector3): Npc[] {
    const c = this.controlled;
    const o = from ?? c.pos;
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    return this.npcs.filter((n) => {
      if (n.ch === c || n.ch.possessed || !n.ch.active) return false;
      const dx = n.ch.pos.x - o.x;
      const dz = n.ch.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > r) return false;
      return !front || d < 1.5 || (dx * fx + dz * fz) / d > 0.25;
    });
  }

  // ===================================================================== interaction resolution
  private resolve(): { e: Act | null; f: Act | null; fDefault: string; info: Act | null } {
    const c = this.controlled;
    const p = c.pos;
    const hk = this.hostKind;
    let e: Act | null = null;
    let f: Act | null = null;
    const consider = (slot: 'e' | 'f', a: Act) => {
      const cur = slot === 'e' ? e : f;
      if (!cur || a.dist < cur.dist) {
        if (slot === 'e') e = a;
        else f = a;
      }
    };
    for (const o of this.objects) {
      if (o.range <= 0) continue;
      const d = o.distanceTo(p);
      if (d > o.range) continue;
      if (Math.abs(o.pos.y - p.y) > 2.4 && Math.abs(o.pos.y + 1 - p.y) > 2.4) continue;
      const le = o.promptE(this);
      if (le) consider('e', { label: le, pos: new THREE.Vector3(o.pos.x, o.pos.y + o.markerY, o.pos.z), dist: d - o.ePrio, run: () => o.useE(this) });
      const lf = o.promptF(this);
      if (lf) consider('f', { label: lf, pos: new THREE.Vector3(o.pos.x, o.pos.y + o.markerY, o.pos.z), dist: d - 0.3, run: () => o.useF(this) });
    }
    for (const n of this.npcs) {
      const ch = n.ch;
      if (ch === c || !ch.active || !ch.model.root.visible) continue;
      const d = Math.hypot(ch.pos.x - p.x, ch.pos.z - p.z) - ch.model.radius;
      const reach = hk === 'alien' ? 1.6 : 2.2;
      if (d > reach || Math.abs(ch.pos.y - p.y) > 1.6) continue;
      const top = ch.model.topWorld(new THREE.Vector3());
      const def = ch.host;
      if (def) {
        const sees = !!this.wareOf(ch);
        consider('e', {
          label: hk === 'alien' ? `Possess ${shortName(def.name)}${sees ? ' (they see you!)' : ''}` : `Hop into ${shortName(def.name)}${sees ? ' (they see you!)' : ''}`,
          pos: top,
          dist: d - 1,
          run: () => this.startPossess(ch, hk !== 'alien'),
        });
        continue;
      }
      const gd = n.spawn.guard;
      if (gd?.dish && !n.moved && this.hasItem(gd.dish as ItemId)) {
        const dish = gd.dish as ItemId;
        consider('e', {
          label: `Give ${ITEM_INFO[dish]?.name ?? dish}`,
          pos: top,
          dist: d - 0.8,
          run: () => {
            this.takeItem(dish);
            this.audio.play('eat', { pos: ch.pos });
            this.vfx.burst('heart', ch.pos.x, ch.pos.y + ch.model.height, ch.pos.z, { count: 10, color: '#ff6fb5', speed: 2, up: 2 });
            n.onFed(this);
          },
        });
      } else if (n.spawn.talk && this.level?.talk?.[n.spawn.talk]) {
        consider('e', { label: `Talk to ${shortName(ch.name)}`, pos: top, dist: d, run: () => this.talk(n) });
      } else if (hk !== 'alien') {
        consider('e', { label: `Chat`, pos: top, dist: d + 3, run: () => this.chat(n) });
      }
      if (hk === 'thief' && n.spawn.pocket && !n.pocketTaken) {
        consider('f', { label: `Pickpocket ${shortName(ch.name)}`, pos: top, dist: d - 0.5, run: () => this.pickpocket(n) });
      }
      if (hk === 'scientist') {
        consider('f', { label: `Zap ${shortName(ch.name)}?!`, pos: top, dist: d + 1.2, run: () => this.zapNpc(n) });
      }
      if (hk === 'chef' && gd?.weak.includes('feed') && !n.moved && !gd.dish) {
        consider('f', {
          label: `Feed ${shortName(ch.name)}`,
          pos: top,
          dist: d - 0.6,
          run: () =>
            this.beginAction(0.8, 'Here, try this!', 'cook', () => {
              this.audio.play('eat', { pos: ch.pos });
              this.vfx.burst('heart', ch.pos.x, ch.pos.y + ch.model.height, ch.pos.z, { count: 10, color: '#ff6fb5', speed: 2, up: 2 });
              n.onFed(this);
            }),
        });
      }
    }
    let info: Act | null = null;
    if (!e && !f) {
      for (const o of this.objects) {
        const d = o.distanceTo(p);
        if (d > o.infoRange || Math.abs(o.pos.y - p.y) > 2.6) continue;
        const li = o.promptInfo(this);
        if (li && (!info || d < info.dist)) info = { label: li, info: true, pos: new THREE.Vector3(o.pos.x, o.pos.y + Math.min(o.markerY, 2.2), o.pos.z), dist: d, run: () => undefined };
      }
      for (const n of this.npcs) {
        const gi = n.spawn.guard?.info;
        if (!gi || n.moved || n.ch.possessed) continue;
        const d = Math.hypot(n.ch.pos.x - p.x, n.ch.pos.z - p.z);
        if (d < 3.2 && (!info || d < info.dist)) info = { label: gi, info: true, pos: n.ch.model.topWorld(new THREE.Vector3()), dist: d, run: () => undefined };
      }
    }
    let fDefault = abilityLabel(this);
    if (this.carrying) {
      f = null;
      fDefault = c.running ? 'Throw it!' : 'Put it down';
    }
    if (hk === 'singer' && this.ab.singT > 0) {
      f = null;
      fDefault = 'Stop singing';
    }
    return { e, f, fDefault, info };
  }

  pickpocket(n: Npc): void {
    if (!n.canPickpocket(this)) {
      this.say(n.ch, 'Hey! Hands off my pockets!');
      n.suspicion = Math.min(1.2, n.suspicion + 0.8);
      n.ch.faceToward(this.controlled.pos.x, this.controlled.pos.z);
      this.audio.play('denied');
      this.hint('They saw you coming. Distract them first, or sneak up from behind.');
      return;
    }
    this.beginAction(
      0.7,
      'Swiping…',
      'pick',
      () => {
        const pk = n.spawn.pocket!;
        n.pocketTaken = true;
        this.setFlag(`pocket:${n.spawn.id}`);
        this.audio.play('pickpocket', { pos: n.ch.pos });
        this.save.bump('pickpockets');
        if (this.save.stat('pickpockets') >= 5) this.achieve('sticky');
        if (pk.item) this.giveItem(pk.item as ItemId);
        else if (pk.postcard) {
          const pc = this.postcards.find((x) => x.id === pk.postcard);
          if (pc && !this.progress.collected.has(pc.id)) this.collectPostcard(pc);
        } else this.hud.toast(`Swiped <b>${pk.label}</b>!`, '', 2.5);
        if (pk.bits) this.awardBits(pk.bits, n.ch.pos, `Swiped ${pk.label}!`);
        if (n.spawn.guard?.movedFlag && pk.item) this.setFlag(n.spawn.guard.movedFlag);
        window.setTimeout(() => this.say(n.ch, PICKED[Math.floor(this.rng() * PICKED.length)]), 900);
      },
      true,
    );
  }

  private zapNpc(n: Npc): void {
    this.beginAction(0.5, 'Bzzzt!', 'zap', () => {
      this.audio.play('zap', { pos: n.ch.pos });
      this.vfx.arc(this.controlled.model.handWorld(new THREE.Vector3()), n.ch.model.topWorld(new THREE.Vector3()));
      n.onZap(this);
      this.achieve('shock');
    });
  }

  private chat(n: Npc): void {
    const lines = CHAT[n.personality];
    this.say(n.ch, lines[Math.floor(this.rng() * lines.length)]);
    n.ch.faceToward(this.controlled.pos.x, this.controlled.pos.z);
  }

  private talk(n: Npc): void {
    n.ch.faceToward(this.controlled.pos.x, this.controlled.pos.z);
    const fn = this.level?.talk?.[n.spawn.talk!];
    if (fn) fn(this, n);
    else this.chat(n);
  }

  // ===================================================================== steps, hints, checkpoints
  currentStepIndex(): number {
    const steps = this.level?.steps ?? [];
    for (let i = 0; i < steps.length; i += 1) if (!steps[i].done(this)) return i;
    return steps.length;
  }

  requestHint(): void {
    if (this.state !== 'play' || !this.level) return;
    const i = this.currentStepIndex();
    const st = this.level.steps[i];
    if (!st) return;
    if (this.hintLevel < st.hints.length) {
      this.hintLevel = Math.max(this.hintLevel, this.autoHintLevel()) + 1;
      this.audio.play('uiOpen', { volume: 0.6 });
      this.save.seen.add('tip:hint');
    }
  }

  private autoHintLevel(): number {
    return this.stepT > 150 ? 3 : this.stepT > 90 ? 2 : this.stepT > 40 ? 1 : 0;
  }

  private neededHost(hosts: HostKind[]): Character | null {
    let best: Character | null = null;
    let bd = Infinity;
    for (const ch of this.characters) {
      const k = ch.host?.id as HostKind | undefined;
      if (!k || k === 'alien' || !hosts.includes(k) || ch === this.controlled) continue;
      const d = Math.hypot(ch.pos.x - this.controlled.pos.x, ch.pos.z - this.controlled.pos.z);
      if (d < bd) {
        bd = d;
        best = ch;
      }
    }
    return best;
  }

  private updateTracker(dt: number): void {
    const def = this.level;
    const c = this.controlled;
    if (!def || this.mode !== 'story') {
      this.hud.setTrackerExtras(null, null, 0);
      this.hud.setObjective(null, '', c.pos);
      return;
    }
    const idx = this.currentStepIndex();
    if (idx !== this.lastStep) {
      if (this.lastStep >= 0 && idx > this.lastStep && idx < def.steps.length) {
        this.audio.play('missionStart', { volume: 0.55 });
        this.hud.toast(`${ICON.check ?? '✓'} ${tr(def.steps[this.lastStep].text)}`, 'mint', 2.6);
      }
      this.lastStep = idx;
      this.stepT = 0;
      this.hintLevel = 0;
      // Checkpoints.
      let cp = 0;
      def.checkpoints.forEach((k, i) => {
        if (idx >= k.step) cp = i;
      });
      if (cp > this.checkpointIdx) {
        this.checkpointIdx = cp;
        if (this.levelT > 2) this.hud.toast(`${ICON.flag} Checkpoint reached`, '', 2);
      }
    }
    this.stepT += dt;
    const st: LevelStep | undefined = def.steps[Math.min(idx, def.steps.length - 1)];
    if (!st) return;
    let text = st.text;
    if (st.progress) {
      const p = st.progress(this);
      if (p) text += ` (${p})`;
    }
    const steps = def.steps.map((s, i) => ({ text: i === idx ? text : s.text, state: (i < idx ? 'done' : i === idx ? 'now' : 'todo') as 'done' | 'now' | 'todo' })).filter((_, i) => i <= idx);
    this.hud.setTracker(`Level ${def.num} · step ${Math.min(idx + 1, def.steps.length)}/${def.steps.length}`, def.color, def.name, steps.slice(-2));

    let need: { text: string; faces: string[] } | null = null;
    let markTarget: THREE.Vector3 | null = null;
    let markLabel = 'Goal';
    const hk = this.hostKind;
    if (st.hosts && st.hosts.length && !st.hosts.includes(hk as HostKind)) {
      const wantsGlim = st.hosts.includes('alien');
      const others = st.hosts.filter((k) => k !== 'alien');
      const faces = st.hosts.map((k) => this.portraits[k]).filter(Boolean);
      if (wantsGlim && c !== this.glim) {
        need = { text: IS_MOBILE ? 'This is a job for Glim: tap the Q button to hop out.' : 'This is a job for Glim: press Q to hop out.', faces: [this.portraits.alien] };
      } else if (others.length) {
        const names = others.map((k) => shortName(HOSTS[k].name)).join(' or ');
        const who = this.neededHost(others);
        need = { text: `Needs ${names}.${who ? (c === this.glim ? ' Go possess them!' : ' Hop over to them (E) or hop out (Q).') : ''}`, faces };
        if (who && this.settings.showHints && this.stepT > 6) {
          markTarget = who.model.topWorld(new THREE.Vector3()).add(tmpV.set(0, 0.5, 0));
          markLabel = shortName(who.host?.name ?? '') ?? 'Host';
        }
      }
    }
    const shown = Math.min(st.hints.length, Math.max(this.hintLevel, this.autoHintLevel()));
    const hint = shown > 0 ? st.hints[shown - 1] : null;
    this.hud.setTrackerExtras(need, hint, st.hints.length - shown);
    let tp: THREE.Vector3 | null = null;
    if (this.settings.showHints) tp = markTarget ?? (shown >= 1 || def.num <= 2 ? this.targetPos(st.target) : null);
    this.hud.setObjective(tp, markLabel, c.pos);
  }

  private targetPos(t: Target | undefined): THREE.Vector3 | null {
    if (!t) return null;
    if ('npc' in t) {
      const n = this.npcById.get(t.npc);
      if (!n) return null;
      return n.ch.model.topWorld(new THREE.Vector3()).add(tmpV.set(0, 0.5, 0));
    }
    if ('obj' in t) {
      const o = this.objById.get(t.obj);
      if (!o || (o.done && !(o instanceof Pickup))) return null;
      return new THREE.Vector3(o.pos.x, o.pos.y + o.markerY + 0.4, o.pos.z);
    }
    return new THREE.Vector3(t.pos[0], t.pos[1], t.pos[2]);
  }

  // ------------------------------------------------------------- tutorial tips
  private tipT = 0;
  private tipId: string | null = null;
  readonly tipStart = new THREE.Vector3();

  private readonly baseTips: { id: string; when: (g: Game) => boolean; done: (g: Game, t: number) => boolean; text: (g: Game) => string }[] = [
    {
      id: 'ability',
      when: (g) => g.controlled !== g.glim && g.mode === 'story',
      done: (g, t) => t > 8 || g.actionPose !== null || !!g.carrying,
      text: (g) => `You are <b>${g.controlled.host?.name}</b>! Every host has a special ability on <b>${IS_MOBILE ? 'the F button' : 'F'}</b>. The bar at the bottom shows what <b>E</b> and <b>F</b> do right now.`,
    },
    {
      id: 'hop',
      when: (g) => g.controlled !== g.glim && g.mode === 'story' && g.save.seen.has('tip:ability') && !!g.currentPrompts.e && /Hop into/.test(g.currentPrompts.e.label),
      done: (g, t) => t > 7 || g.controlled.host?.id !== g.controlled.host?.id,
      text: () => `Body-hop! Press <b>E</b> next to another character to jump straight into them, no need to hop out first.`,
    },
    {
      id: 'suspicion',
      when: (g) => g.controlled === g.glim && g.suspicionMax > 0.35,
      done: (_g, t) => t > 8,
      text: () => 'Someone is staring! People get suspicious of a tiny alien (watch the <b>eye meter</b>). If a guard catches you, you go back to the last checkpoint.',
    },
    {
      id: 'hint',
      when: (g) => g.stepT > 35 && !g.save.seen.has('tip:hint') && g.mode === 'story',
      done: (g, t) => g.save.seen.has('tip:hint') || t > 9,
      text: () => (IS_MOBILE ? 'Stuck? Tap the <b>goal panel</b> for a hint.' : 'Stuck? Press <b>H</b> (or click the goal panel) for a hint.'),
    },
  ];

  private updateTips(dt: number): void {
    if (this.testMode) {
      this.hud.showTip(null);
      return;
    }
    const tips = [...(this.level?.tips ?? []), ...this.baseTips];
    if (this.tipId) {
      const tip = tips.find((t) => t.id === this.tipId);
      this.tipT += dt;
      if (!tip || tip.done(this, this.tipT)) {
        if (tip) this.save.seen.add(`tip:${tip.id}`);
        this.save.touch();
        this.tipId = null;
        this.hud.showTip(null);
      } else this.hud.showTip(tip.text(this));
      return;
    }
    for (const tip of tips) {
      if (this.save.seen.has(`tip:${tip.id}`) || !tip.when(this)) continue;
      this.tipId = tip.id;
      this.tipT = 0;
      this.tipStart.copy(this.glim.pos);
      this.audio.play('uiOpen', { volume: 0.5 });
      this.hud.showTip(tip.text(this));
      return;
    }
    this.hud.showTip(null);
  }

  // ===================================================================== level completion
  private finishLevel(): void {
    const def = this.level!;
    this.state = 'results';
    this.input.releasePointerLock();
    this.hud.show(false);
    document.querySelector('#touch')!.classList.add('hidden');
    this.audio.stopLoop('sing');
    this.audio.stopLoop('phaseLoop');
    const rec = this.save.level(def.id);
    const stars: [boolean, boolean, boolean] = [true, this.progress.stat('caught') === 0, this.progress.flag('secret')];
    const newStars = stars.map((s, i) => s && !rec.stars[i]) as [boolean, boolean, boolean];
    rec.stars = rec.stars.map((s, i) => s || stars[i]) as [boolean, boolean, boolean];
    const first = !rec.done;
    rec.done = true;
    const t = Math.round(this.levelT);
    const best = !rec.best || t < rec.best;
    if (best) rec.best = t;
    const [bg, bt] = this.bitsCount();
    rec.bits = Math.max(rec.bits, bg);
    const solutions = def.solutions.map((s) => {
      const now = this.progress.flag(s.flag);
      const had = rec.solutions.includes(s.id);
      if (now && !had) rec.solutions.push(s.id);
      return { name: s.name, found: had || now, now: now && !had, teaser: s.teaser };
    });
    let pcGot = 0;
    rec.pcTotal = this.postcards.length;
    for (const pc of this.postcards) {
      if (this.progress.collected.has(pc.id) && !rec.postcards.includes(pc.id)) rec.postcards.push(pc.id);
      if (rec.postcards.includes(pc.id)) pcGot += 1;
    }
    let costume = false;
    if (this.progress.flag('costumeBox')) {
      const box = this.objects.find((o) => o instanceof Pickup && o.kind === 'costume') as Pickup | undefined;
      const cid = box?.opts.costume;
      if (cid && !this.save.costumes.has(cid)) {
        this.save.costumes.add(cid);
        costume = true;
      }
      rec.costume = true;
    }
    const coins = bg + (first ? 60 : 15) + newStars.filter(Boolean).length * 40 + solutions.filter((s) => s.now).length * 30;
    this.save.coins += coins;
    this.save.bump('levelsCompleted');
    this.save.playTime += this.levelT;
    if (stars.every(Boolean)) this.achieve('three_stars');
    if (LEVELS.every((l) => this.save.level(l.id).done)) this.achieve('homeward');
    if (this.save.starCount() >= LEVELS.length * 3) this.achieve('all_stars');
    this.save.write();
    Platform.levelCompleted(def.id, def.id);
    Platform.happytime?.();
    const result: LevelResult = {
      level: def,
      time: t,
      stars,
      newStars,
      coins,
      bits: [bg, bt],
      postcards: [pcGot, this.postcards.length],
      costume,
      solutions,
      caught: this.progress.stat('caught'),
      best,
    };
    this.audio.setMusic('finale');
    if (def.num === LEVELS.length && first) {
      this.state = 'cutscene';
      this.menus.ending(() => this.menus.results(result));
    } else this.menus.results(result);
  }

  /** From the results screen: on to the next level (with a midgame ad break from level 2 on). */
  nextLevel(): void {
    const def = this.level;
    if (!def) return this.openMap();
    const next = LEVELS[def.num];
    if (!next) return this.openMap(def.id);
    this.pendingNext = next.id;
    this.menus.close();
    const go = () => {
      const id = this.pendingNext;
      this.pendingNext = null;
      if (id) this.startLevel(id);
    };
    if (def.num >= 1) Platform.interstitial('level_complete', go);
    else go();
  }

  /** Chaos mode: `id` is a challenge id, or `daily:<id>` for the daily run. */
  startChaos(id: string): void {
    const daily = id.startsWith('daily:');
    const cid = daily ? id.slice(6) : id;
    this.chaos?.stop();
    this.startLevel(CHAOS_LEVEL.id, 'chaos');
    this.chaos = new ChaosRun(this, cid, daily);
    const c = (this.chaos as ChaosRun).def;
    this.hud.showBanner(c.name, `${c.time} seconds · ${c.desc}`, '#ff6fb5');
  }

  finishChaos(r: ChaosResult): void {
    this.state = 'results';
    this.input.releasePointerLock();
    this.hud.show(false);
    document.querySelector('#touch')!.classList.add('hidden');
    Platform.levelPaused('chaos');
    if (r.medal === 'gold') Platform.happytime();
    this.audio.setMusic('finale');
    this.menus.chaosResults(r);
  }

  /** Costume changed in the wardrobe: re-skin Glim if a level is loaded. */
  applyCostume(): void {
    if (!this.level || !this.glim) return;
    const ch = this.glim;
    const pos = ch.pos.clone();
    const yaw = ch.yaw;
    const wasControlled = this.controlled === ch;
    this.removeCharacter(ch);
    this.glim = new Character('glim', 'Glim', 'alien', glimSpec(this.save.costume), this.mats, HOSTS.alien, 0, this.level.id);
    this.addCharacter(this.glim);
    this.glim.place(pos.x, pos.y, pos.z, yaw);
    if (wasControlled) this.controlled = this.glim;
    else this.glim.model.root.visible = false;
  }

  wipeSave(): void {
    Save.wipe();
    this.save = new Save();
    this.save.write();
  }

  // ===================================================================== update
  private update(rawDt: number): void {
    if (this.pausedForScreenshot) return;
    if (this.platformPaused) {
      this.input.poll();
      this.input.endFrame();
      return;
    }
    resizeRenderer(this.renderer, this.camera, this.maxDpr);
    this.hud.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    this.vfx.setScale(this.canvas.clientHeight);
    if (this.state === 'play' && this.settings.quality === 'auto') this.autoQ.sample();
    else this.autoQ.reset();
    const dt = this.hitstopT > 0 ? rawDt * 0.08 : rawDt;
    this.hitstopT = Math.max(0, this.hitstopT - rawDt);
    this.input.poll();
    const i = this.input.intent;
    this.save.tick(rawDt);

    if (this.state === 'map' && this.mapView) {
      this.time += rawDt;
      this.updateMap(rawDt);
      this.input.endFrame();
      this.publish();
      return;
    }
    if (this.camera.view?.enabled) this.camera.clearViewOffset();
    if (this.state === 'title' || this.state === 'map' || this.state === 'results' || this.state === 'cutscene') {
      if (this.glim) this.glim.model.root.visible = this.state !== 'title' && this.state !== 'map';
      this.titleT += rawDt;
      this.time += rawDt;
      this.updateWorld(dt, false);
      const sc = this.level?.showcase;
      const a = this.titleT * 0.05;
      if (sc) {
        this.camera.position.set(sc.pos[0] + Math.sin(a) * 4, sc.pos[1] + Math.sin(this.titleT * 0.2) * 0.8, sc.pos[2] + Math.cos(a) * 4);
        this.camera.lookAt(sc.look[0], sc.look[1], sc.look[2]);
      } else {
        this.camera.position.set(Math.sin(a) * 22, 16, Math.cos(a) * 22);
        this.camera.lookAt(0, 2, 0);
      }
      this.sun.position.set(this.camera.position.x - 18, 34, this.camera.position.z + 14);
      this.sun.target.position.set(sc?.look[0] ?? 0, 0, sc?.look[2] ?? 0);
      this.audio.update(rawDt, this.camera.position, a + Math.PI);
      this.input.endFrame();
      this.publish();
      return;
    }
    if (this.state !== 'play') {
      if (i.pause && this.state === 'paused') this.resume();
      this.input.endFrame();
      this.hud.update(rawDt);
      this.publish();
      return;
    }
    if (i.pause) {
      this.pause();
      this.input.endFrame();
      return;
    }
    if (i.hint) this.requestHint();

    this.time += dt;
    this.levelT += rawDt;
    this.cam.look(i.lookX, i.lookY);
    if (i.zoom) this.cam.zoom(i.zoom);
    this.updatePlayer(dt);
    this.updateWorld(dt, true);
    this.level?.rules?.(this, dt);
    this.chaos?.update(dt);
    this.updateHud(rawDt);
    if (this.completeT >= 0) {
      this.completeT += rawDt;
      if (this.completeT > 2.4) {
        this.completeT = -1;
        this.finishLevel();
      }
    }
    this.cam.update(rawDt, this.controlled.pos, this.col);
    this.audio.update(rawDt, this.camera.position, this.cam.yaw + Math.PI);
    const cp = this.controlled.pos;
    const sd = this.level?.mood.sunDir ?? [-18, 30, 14];
    this.sun.position.set(cp.x + sd[0], cp.y + sd[1], cp.z + sd[2]);
    this.sun.target.position.set(cp.x, cp.y, cp.z);
    this.input.endFrame();
    this.publish();
  }

  private updatePlayer(dt: number): void {
    const c = this.controlled;
    const i = this.input.intent;
    if (this.ejecting) {
      this.ejectT -= dt;
      if (this.ejectT <= 0) this.finishEject();
    }
    const busy = !!this.action || this.ejecting || this.launching || !!this.possessS || this.completeT >= 0;
    this.cam.forward(tmp2);
    const fx = tmp2.x;
    const fz = tmp2.y;
    const mx = fx * -i.moveY + -fz * i.moveX;
    const mz = fz * -i.moveY + fx * i.moveX;
    c.wish.set(mx, mz);
    if (c.wish.lengthSq() > 1) c.wish.normalize();
    c.wishRun = i.run;
    if (this.ab.performT > 0) c.wish.multiplyScalar(0.15);
    if (this.ab.singT > 0 || this.ab.congaT > 0) c.wish.multiplyScalar(0.7);
    if (busy) c.wish.set(0, 0);
    if (i.jump && !busy) {
      c.wantJump = true;
      if (c.grounded && c.stats.jump > 0) this.audio.play('jump', { pos: c.pos, pitch: c.host?.id === 'clown' ? 1.5 : c.host?.id === 'strongman' ? 0.6 : 1 });
    }
    this.ab.dashT = Math.max(0, this.ab.dashT - dt);
    if (c.grounded) this.ab.flaps = 0;

    if (this.possessS) {
      const s = this.possessS;
      s.t += dt / (s.hop ? 0.38 : 0.45);
      const t = Math.min(1, s.t);
      const to = s.target.model.topWorld(tmpV);
      this.glim.pos.lerpVectors(s.from, to, t);
      this.glim.pos.y += Math.sin(t * Math.PI) * (s.hop ? 2.2 : 1.6);
      this.glim.model.root.rotation.x = t * Math.PI * 2;
      this.glim.model.root.scale.setScalar(1 - t * 0.7);
      this.glim.vel.set(0, 0, 0);
      if (s.hop && this.rng() < 0.6) this.vfx.spawn('star', this.glim.pos.x, this.glim.pos.y, this.glim.pos.z, 0, 0, 0, costumeById(this.save.costume).trail, 0.3, 0.5);
      if (t >= 1) {
        this.glim.model.root.rotation.x = 0;
        this.glim.model.root.scale.setScalar(1);
        this.finishPossess(s.target);
      }
      return;
    }
    if (this.launchS) {
      const s = this.launchS;
      s.t += dt / s.dur;
      const t = Math.min(1, s.t);
      c.pos.lerpVectors(s.from, s.to, t);
      c.pos.y += Math.sin(t * Math.PI) * 5;
      c.vel.set(0, 0, 0);
      c.model.root.rotation.x = t * Math.PI * 4;
      if (this.rng() < 0.5) this.vfx.spawn('star', c.pos.x, c.pos.y + 0.5, c.pos.z, 0, 0, 0, '#ffe27a', 0.3, 0.6);
      if (t >= 1) {
        c.model.root.rotation.x = 0;
        this.launchS = null;
        this.launching = false;
        c.grounded = false;
        c.vel.y = -1;
        this.shake(0.4);
        this.audio.play(s.kind === 'perfect' ? 'cheer' : 'thud', { pos: c.pos });
        this.vfx.burst('puff', c.pos.x, c.pos.y, c.pos.z, { count: 16, color: s.kind === 'perfect' ? '#ffe27a' : '#e8d080', speed: 3, up: 1 });
        if (s.kind === 'miss') this.say(c, c.host ? 'Ow. Hay. Everywhere.' : 'Blorp... wrong target.', true);
      }
      return;
    }
    if (i.exit && c !== this.glim && !this.ejecting && this.completeT < 0) {
      this.action = null;
      this.exitHost();
      return;
    }
    if (this.action) {
      const a = this.action;
      a.t += dt;
      c.model.pose = a.pose;
      if (a.shady) {
        const k = c.host?.id === 'thief' ? 0.55 : 1;
        for (const n of this.npcs) if (n.ch !== c) n.witness(this, c.pos, dt * 1.1 * k, true);
      }
      if (a.t >= a.dur) {
        this.action = null;
        a.cb();
      }
    } else if (!this.ejecting && this.completeT < 0) {
      const res = this.resolve();
      if (i.interact && res.e) {
        this.audio.play('uiClick', { volume: 0.3 });
        res.e.run();
      }
      if (i.ability) {
        if (res.f) res.f.run();
        else useAbility(this);
      }
      this.currentPrompts = res;
    }
    continuousAbilities(this, dt);
    if (this.carrying) this.carrying.updateCarry(this);
  }

  currentPrompts: { e: Act | null; f: Act | null; fDefault: string; info: Act | null } = { e: null, f: null, fDefault: '', info: null };

  private updateWorld(dt: number, playing: boolean): void {
    if (!this.glim) return;
    const cp = this.state === 'play' ? this.controlled.pos : this.camera.position;
    for (const n of this.npcs) {
      const ch = n.ch;
      const d = Math.hypot(ch.pos.x - cp.x, ch.pos.z - cp.z);
      const visible = d < (this.lowCost ? 48 : 80);
      ch.model.root.visible = visible;
      ch.active = visible;
      if (!visible) continue;
      if (!ch.possessed && playing && d < 60) n.update(dt, this);
      else if (n.state === 'sing' && d >= 60) {
        n.autoSingT = 0;
        n.state = 'idle';
        this.audio.stopLoop('sing');
      } else if (!playing) {
        ch.wish.set(0, 0);
        if (n.state === 'wander' || n.state === 'idle' || n.state === 'post' || n.state === 'sit' || n.state === 'sleep') n.update(dt, this);
      }
    }
    const list = this.characters;
    for (let a = 0; a < list.length; a += 1) {
      const A = list[a];
      if (!A.active || !A.model.root.visible) continue;
      for (let b = a + 1; b < list.length; b += 1) {
        const B = list[b];
        if (!B.active || !B.model.root.visible) continue;
        const dx = B.pos.x - A.pos.x;
        const dz = B.pos.z - A.pos.z;
        const r = A.model.radius + B.model.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r || d2 < 1e-6 || Math.abs(A.pos.y - B.pos.y) > 1.2) continue;
        const d = Math.sqrt(d2);
        const push = (r - d) / d;
        const aIsPlayer = A === this.controlled;
        const bIsPlayer = B === this.controlled;
        const wa = aIsPlayer ? 0.85 : bIsPlayer ? 0.15 : 0.5;
        A.pos.x -= dx * push * wa;
        A.pos.z -= dz * push * wa;
        B.pos.x += dx * push * (1 - wa);
        B.pos.z += dz * push * (1 - wa);
        A.pushed = true;
        B.pushed = true;
      }
    }
    for (const ch of list) {
      if (!ch.pushed) continue;
      ch.pushed = false;
      this.col.resolveHorizontal(ch.pos, ch.mover, 0.42);
    }
    for (const ch of this.characters) {
      if (!ch.active) continue;
      const sim = playing && (ch === this.controlled ? !this.possessS && !this.launchS : !ch.possessed) && !(ch === this.glim && !this.glim.model.root.visible);
      if (ch === this.glim && this.possessS) {
        ch.model.update(dt, 0, false, false, 1, this.time);
        continue;
      }
      ch.update(dt, this.col, this.time, sim || (!playing && ch !== this.glim));
    }
    for (const o of this.objects) {
      const d = Math.hypot(o.pos.x - cp.x, o.pos.z - cp.z);
      if (d < 70 || o instanceof Crate || o instanceof Plate) o.update(dt, this);
    }
    if (playing) {
      const idx = this.bits.check(cp.x, cp.y, cp.z, 0.85);
      if (idx >= 0) {
        const d = this.bits.defs[idx];
        this.progress.collected.add(d.id);
        this.audio.play('collect', { pos: cp, pitch: 1 + (this.progress.collected.size % 8) * 0.06 });
        this.vfx.burst('spark', d.x, d.y, d.z, { count: 8, color: '#ffe27a', speed: 3, up: 1.5, size: 0.3 });
      }
    }
    this.bits.update(dt, this.time);
    this.vfx.update(this.reducedMotion && this.pausedForScreenshot ? 0 : dt);
    this.shadowT -= dt;
    if (this.shadowT <= 0) {
      this.shadowT = 0.5;
      const castRange = this.lowCost ? 0 : 24;
      for (const ch of this.characters) {
        const near = Math.hypot(ch.pos.x - cp.x, ch.pos.z - cp.z) < castRange;
        for (const m of ch.model.meshes) m.castShadow = near;
      }
    }
  }

  private updateHud(dt: number): void {
    const c = this.controlled;
    const h = c.host ?? HOSTS.alien;
    this.hud.setHost(h.name, `F · ${h.ability}`, this.portraitOf(c), h.color === '#2a2238' || h.color === '#1a1426' ? '#7d6fb0' : h.color);
    const pr = this.currentPrompts;
    const busy = !!this.action || this.ejecting || this.launching || !!this.possessS;
    const eLabel = busy ? null : (pr.e?.label ?? null);
    const fLabel = busy ? null : (pr.f?.label ?? (pr.fDefault || h.ability));
    this.hud.setPrompts(eLabel, fLabel, c !== this.glim);
    const wp = !busy ? (pr.e ?? pr.f ?? pr.info) : null;
    this.hud.setWorldPrompt(wp ? wp.pos : null, wp === pr.e ? 'E' : wp === pr.f ? 'F' : '?', wp?.label ?? '', !!wp?.info);
    this.hud.setAction(this.action ? this.action.t / this.action.dur : null, this.action?.label ?? '');
    const [bits, total] = this.bitsCount();
    this.hud.setStats(bits, total, -1);
    this.hud.setStars(this.mode === 'chaos' ? null : [this.flag('part'), this.progress.stat('caught') === 0, this.flag('secret')]);
    this.hud.setInventory([...this.progress.items]);
    if (this.mode === 'chaos') {
      this.chaos?.hud();
      this.hud.setObjective(null, '', c.pos);
    } else this.updateTracker(dt);
    this.updateTips(dt);
    let sMax = 0;
    this.hud.beginIcons();
    for (const n of this.npcs) {
      if (!n.ch.model.root.visible) continue;
      const d = Math.hypot(n.ch.pos.x - c.pos.x, n.ch.pos.z - c.pos.z);
      if (d < 16) sMax = Math.max(sMax, n.suspicion);
      if (n.icon && d < 24) this.hud.icon(n.ch.model.topWorld(tmpV).add(tmpV2.set(0, 0.2, 0)), n.icon);
    }
    this.hud.endIcons();
    this.suspicionMax = sMax;
    this.hud.setSuspicion(sMax);
    this.hud.update(dt);
  }

  // ===================================================================== render + diagnostics
  private render(): void {
    this.renderer.render(this.state === 'map' && this.mapView ? this.mapView.scene : this.scene, this.camera);
    this.frameInfo.calls = this.renderer.info.render.calls;
    this.frameInfo.triangles = this.renderer.info.render.triangles;
  }

  private publish(): void {
    const info = this.renderer.info;
    const c = this.controlled;
    if (!c) return;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: info.render.frame,
      elapsed: this.time,
      score: this.save.starCount(),
      targetScore: LEVELS.length * 3,
      complete: this.completeT >= 0 || this.state === 'results',
      player: { position: { x: c.pos.x, y: c.pos.y, z: c.pos.z }, speed: Math.hypot(c.vel.x, c.vel.z) },
      renderer: { calls: this.frameInfo.calls, triangles: this.frameInfo.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
      canvas: { clientWidth: this.canvas.clientWidth, clientHeight: this.canvas.clientHeight, width: this.canvas.width, height: this.canvas.height, dpr: Math.min(window.devicePixelRatio || 1, this.maxDpr) },
      game: {
        state: this.state,
        level: this.level?.id ?? null,
        mode: this.mode,
        step: this.level ? this.currentStepIndex() : -1,
        host: this.hostKind,
        flags: [...this.progress.flags],
        items: [...this.progress.items],
        suspicion: this.suspicionMax,
        caught: this.progress.stat('caught'),
        prompts: { e: this.currentPrompts.e?.label ?? null, f: this.currentPrompts.f?.label ?? this.currentPrompts.fDefault, info: this.currentPrompts.info?.label ?? null },
        npcs: this.npcs.filter((n) => n.ch.model.root.visible).length,
        particles: this.vfx.count,
        bitsTotal: this.bitsTotal,
        menu: this.menus.screen,
      },
    };
  }

  private installHooks(): void {
    const states = ['title', 'map', 'active-play', 'possessed', 'results', 'wardrobe', 'collection', ...LEVELS.map((l) => l.id)];
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (v: number) => {
        this.rngFn = createSeededRandom(v);
      },
      setState: (name: string) => {
        if (!states.includes(name)) throw new Error(`Unknown state ${name}`);
        this.applyTestState(name);
        this.render();
        this.publish();
        return { state: name };
      },
      setPausedForScreenshot: (p: boolean) => {
        this.pausedForScreenshot = p;
      },
      setReducedMotion: (on: boolean) => {
        this.reducedMotion = on;
      },
      hideDebugUi: () => undefined,
    };
    window.__SHELL__ = {
      game: this,
      key: (code: string, down: boolean) => this.input.setKey(code, down),
      press: (what: 'interact' | 'ability' | 'exit' | 'jump' | 'pause') => {
        this.input.intent[what] = true;
      },
      teleport: (x: number, z: number, yaw = 0, y = 0) => {
        this.controlled.place(x, y, z, yaw);
        this.cam.yaw = yaw + Math.PI;
        this.cam.snap(this.controlled.pos);
      },
      lookAt: (x: number, z: number) => {
        const c = this.controlled.pos;
        const yaw = Math.atan2(x - c.x, z - c.z);
        this.controlled.yaw = this.controlled.targetYaw = yaw;
        this.cam.yaw = yaw + Math.PI;
      },
      possess: (id: string) => {
        const n = this.npcById.get(id);
        if (!n) return false;
        if (this.controlled !== this.glim) this.exitHost(true);
        this.glim.place(n.ch.pos.x - Math.sin(n.ch.yaw) * 1.2, n.ch.pos.y, n.ch.pos.z - Math.cos(n.ch.yaw) * 1.2, n.ch.yaw);
        this.finishPossess(n.ch);
        this.menus.close();
        this.state = 'play';
        return true;
      },
      start: (id: string) => this.startLevel(id),
    };
  }

  private applyTestState(name: string): void {
    this.testMode = true;
    if (name === 'title') {
      if (this.state !== 'title') this.quitToTitle();
      this.titleT = 8;
      return;
    }
    if (name === 'map') {
      this.openMap();
      return;
    }
    if (name === 'wardrobe') {
      this.openMap();
      this.menus.wardrobe('map');
      return;
    }
    if (name === 'collection') {
      this.openMap();
      this.menus.collection('map');
      return;
    }
    const lvl = levelById(name);
    if (lvl || name === 'active-play' || name === 'possessed') {
      this.startLevel(lvl?.id ?? LEVELS[0].id);
      this.hud.clearTransient();
      for (let k = 0; k < 30; k += 1) this.updateWorld(1 / 60, true);
      if (name === 'possessed') {
        const first = this.npcs.find((n) => n.ch.host);
        if (first) window.__SHELL__!.possess(first.spawn.id);
      }
      this.updateHud(1 / 60);
      this.cam.update(1, this.controlled.pos, this.col);
      return;
    }
    if (name === 'results') {
      this.startLevel(LEVELS[0].id);
      this.progress.collected.add('dummy');
      this.finishLevel();
    }
  }
}

declare global {
  interface Window {
    __SHELL__?: {
      game: Game;
      key: (code: string, down: boolean) => void;
      press: (what: 'interact' | 'ability' | 'exit' | 'jump' | 'pause') => void;
      teleport: (x: number, z: number, yaw?: number, y?: number) => void;
      lookAt: (x: number, z: number) => void;
      possess: (id: string) => boolean;
      start: (id: string) => void;
    };
  }
}

export { HOST_ORDER };
