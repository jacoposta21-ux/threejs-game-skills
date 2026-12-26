import * as THREE from 'three';
import { MOUNTAINS, MOUNTAIN_LENGTH, PROPS, ZONES } from '../sim/config';
import type { RiderId } from '../sim/config';
import type { RunEvent, RunSim } from '../sim/run';
import { groundHeight, halfWidthAt, SEA_LEVEL } from '../sim/terrain';
import { clamp, lerp, smooth } from '../sim/rng';
import { AvalancheView } from './avalanche';
import { FxView } from './fx';
import { createPropMaterial } from './geo';
import { PropInstances } from './instances';
import { PALETTES } from './palette';
import type { Palette } from './palette';
import { RiderView } from './riders';
import { Sign } from './signs';
import { SkyView } from './sky';
import { TerrainView } from './terrain';

export type Quality = 0 | 1 | 2;
const WALL_H = [3.6, 6, 6.8, 9.6, 12, 14.4];

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.6, 1400);
  readonly propMat = createPropMaterial();
  private palette: Palette = PALETTES.frost;
  private readonly hemi = new THREE.HemisphereLight();
  private readonly sun = new THREE.DirectionalLight();
  private readonly fog = new THREE.Fog('#fff', 100, 400);
  private readonly sky: SkyView;
  private readonly terrain: TerrainView;
  private readonly props: PropInstances;
  readonly avalanche: AvalancheView;
  readonly fx: FxView;
  private rider: RiderView;
  private readonly wallSign = new Sign();
  private readonly bestSigns = [new Sign(), new Sign()];
  private best = 0;
  private quality: Quality = 2;
  private reduced = false;
  private camX = 0;
  private camR = 2;
  private trauma = 0;
  private punch = 0;
  private dead = 0;
  private surge = 0;
  private lookX = 0;
  private orbit = 0;
  private signSide = 0;
  private readonly look = new THREE.Vector3();
  private readonly frameTimes: number[] = [];
  autoQuality = true;
  shakeOn = true;
  /** Seconds the sim should hold still after a big hit. */
  hitstop = 0;
  private w = 1;
  private h = 1;

  constructor(canvas: HTMLCanvasElement, mobile: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.35;
    this.scene.fog = this.fog;
    this.sky = new SkyView(this.palette);
    this.terrain = new TerrainView(this.palette);
    this.props = new PropInstances(this.propMat, this.palette);
    this.avalanche = new AvalancheView(this.palette);
    this.fx = new FxView(this.palette);
    this.rider = new RiderView('yeti', this.propMat);
    this.scene.add(this.sky.root, this.terrain.root, this.props.root, this.avalanche.root, this.fx.root, this.rider.root, this.hemi, this.sun, this.sun.target, this.wallSign.mesh, ...this.bestSigns.map((s) => s.mesh));
    this.setQuality(mobile ? 1 : 2);
    this.applyPalette();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const size = q === 2 ? 2048 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.castShadow = q > 0;
    this.fx.density = q === 2 ? 1 : q === 1 ? 0.7 : 0.4;
    this.resize(this.w, this.h);
  }
  get qualityLevel(): Quality { return this.quality; }

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    const cap = [1, 1.5, 2][this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
  }

  setMountain(i: number): void {
    this.palette = PALETTES[MOUNTAINS[i].key];
    this.applyPalette();
  }

  private applyPalette(): void {
    const p = this.palette;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemi;
    this.sun.color.set(p.sun);
    this.sun.intensity = p.sunI;
    this.fog.color.set(p.fog);
    this.sky.setPalette(p);
    this.terrain.setPalette(p);
    this.props.setPalette(p);
    this.avalanche.setPalette(p);
    this.fx.setPalette(p);
    this.props.prewarm();
  }

  setRider(id: RiderId): void {
    this.scene.remove(this.rider.root);
    this.rider.dispose();
    this.rider = new RiderView(id, this.propMat);
    this.scene.add(this.rider.root);
  }

  startRun(sim: RunSim, best: number): void {
    this.terrain.reset(sim.cfg.seed);
    this.props.reset();
    this.avalanche.reset();
    this.fx.reset();
    this.camX = 0;
    this.camR = sim.radius;
    this.trauma = 0;
    this.punch = 0;
    this.dead = 0;
    this.surge = 0;
    this.hitstop = 0;
    this.best = best > 60 && best < MOUNTAIN_LENGTH - 20 ? best : 0;
    for (const s of this.bestSigns) s.draw('YOUR BEST', `${Math.floor(best).toLocaleString('en-US')} m`, '#e8a100', 'flag');
  }

  setReducedMotion(v: boolean): void { this.reduced = v; }

  /** World x under the pointer, at the avalanche's depth. */
  pointerToX(ndc: number, sim: RunSim): number {
    const depth = Math.abs(this.camera.position.z + sim.d);
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect * Math.max(6, depth);
    return this.camera.position.x + ndc * half * 1.06;
  }

  /** Screen position (CSS px) above something in the world, for pop-up text. */
  project(x: number, d: number, up: number): { x: number; y: number; ok: boolean } {
    this.look.set(x, groundHeight(x, d) + up, -d).project(this.camera);
    return { x: (this.look.x * 0.5 + 0.5) * this.w, y: (-this.look.y * 0.5 + 0.5) * this.h, ok: this.look.z < 1 && this.look.z > -1 };
  }

  event(ev: RunEvent, sim: RunSim): void {
    const fx = this.fx;
    const p = this.palette;
    const r = sim.radius;
    switch (ev.t) {
      case 'eat': {
        const e = ev.e;
        const def = PROPS[e.type];
        this.props.swallow(e, sim.x, sim.d);
        const y = groundHeight(e.x, e.d);
        const size = Math.max(0.8, e.rad);
        const cols = def.kind === 'nature' ? [...p.leaf, p.cap] : def.kind === 'rock' ? [p.rock, p.rockDark, p.cap] : def.kind === 'building' ? [p.walls[e.id % 5], p.roofs[e.id % 3], p.wood, p.concrete] : def.kind === 'vehicle' ? [p.metal, p.accent, p.metalDark] : def.kind === 'person' ? [p.cap, p.puff[1]] : [p.wood, p.cap, p.trim];
        fx.burst(e.x, y + def.h * 0.25, -e.d, size * 0.8, ev.big ? 16 : 5 + Math.min(5, size), cols, sim.speed);
        if (ev.big) {
          fx.coinBurst(e.x, y + def.h * 0.3, -e.d, size * 0.6, 7, sim.speed);
          this.shake(0.22 + Math.min(0.3, e.req * 0.012));
          this.punch = Math.max(this.punch, 0.5);
          this.rider.celebrate(0.7);
          if (e.req >= 8) this.hitstop = Math.max(this.hitstop, 0.045);
        } else if (e.coins > 0 && ev.combo % 3 === 0) fx.coinBurst(e.x, y + 1, -e.d, size * 0.4, 2, sim.speed);
        if (e.type === 'golden') { fx.coinBurst(e.x, y + 1.5, -e.d, 2, 12, sim.speed); this.rider.celebrate(1); }
        break;
      }
      case 'drift':
        fx.burst(ev.e.x, groundHeight(ev.e.x, ev.e.d) + 0.3, -ev.e.d, ev.e.type === 'cornice' ? 3 : 1.2 * ev.e.scale, ev.e.type === 'cornice' ? 14 : 3, p.puff, sim.speed);
        this.avalanche.squash = Math.max(this.avalanche.squash, ev.e.type === 'cornice' ? 1 : 0.35);
        break;
      case 'bonk':
        this.props.bonk(ev.e);
        fx.burst(sim.x, groundHeight(sim.x, sim.d) + r * 0.6, -sim.d - r, r * 0.9, 22, p.puff, 0);
        this.shake(0.5);
        this.hitstop = 0.06;
        this.avalanche.squash = 1;
        this.rider.stumble();
        break;
      case 'wall': {
        if (ev.smashed) {
          this.props.smashWall(ev.e, sim.x, sim.speed);
          for (let i = -3; i <= 3; i += 1) {
            const x = sim.x + i * Math.max(5, r * 0.9);
            if (Math.abs(x) < halfWidthAt(ev.e.d) + 4) fx.burst(x, groundHeight(x, ev.e.d) + 2 + ev.e.zone, -ev.e.d, 2.4 + ev.e.zone * 0.55, 15, [p.rock, p.concrete, p.wood, p.cap], sim.speed * 1.15);
          }
          fx.coinBurst(sim.x, groundHeight(sim.x, ev.e.d) + 4, -ev.e.d, 3 + ev.e.zone * 0.5, 12, sim.speed);
          this.shake(0.95);
          this.punch = 1;
          this.hitstop = 0.1;
          this.rider.celebrate(1);
        } else {
          this.props.bonk(ev.e);
          fx.burst(sim.x, groundHeight(sim.x, sim.d) + r * 0.7, -sim.d - r, r * 1.1, 34, p.puff, 0);
          this.shake(0.9);
          this.hitstop = 0.09;
          this.avalanche.squash = 1;
          this.rider.stumble();
        }
        break;
      }
      case 'surge': this.shake(0.3); this.punch = 1; this.rider.celebrate(0.9); break;
      case 'tnt': this.shake(1); this.hitstop = 0.08; fx.burst(ev.e.x, groundHeight(ev.e.x, ev.e.d) + 1, -ev.e.d, 6, 40, [p.gold, p.accent, '#ffffff', p.rockDark], sim.speed * 0.6); break;
      case 'freeze': fx.burst(sim.x, groundHeight(sim.x, sim.d) + r, -sim.d, r, 20, [p.ice, '#ffffff'], sim.speed); this.rider.celebrate(0.6); break;
      case 'splash':
        this.shake(0.9);
        for (let i = 0; i < 6; i += 1) fx.burst(sim.x + (i - 2.5) * r * 0.6, SEA_LEVEL, -sim.d - r * 0.6, r * 0.8, 22, [p.sea, p.seaFoam, p.seaFoam], sim.speed * 0.5);
        this.rider.celebrate(1);
        break;
      default: break;
    }
  }

  private shake(v: number): void { if (this.shakeOn && !this.reduced) this.trauma = Math.min(1, this.trauma + v); }

  /** Draw one frame. `alpha` interpolates between the last two sim steps. */
  render(dt: number, alpha: number, sim: RunSim, t: number, idle: boolean): void {
    const x = lerp(sim.prevX, sim.x, alpha);
    const d = lerp(sim.prevD, sim.d, alpha);
    const p = this.palette;
    this.dead += ((sim.over && sim.reason !== 'clear' ? 1 : 0) - this.dead) * (1 - Math.exp(-dt * 3.2));
    this.surge += ((sim.surging ? 1 : 0) - this.surge) * (1 - Math.exp(-dt * 8));
    this.camR += (sim.radius - this.camR) * (1 - Math.exp(-dt * 2.6));
    const R = this.camR;
    const r = sim.radius;
    const gy = groundHeight(x, d);

    // --- camera
    const narrow = clamp(1.25 / this.camera.aspect, 1, 1.9);
    const dist = (7.6 + 2.45 * R) * (1 + (narrow - 1) * 0.55) * (1 + this.surge * 0.08);
    const height = (5.2 + 2.3 * R) * (1 + (narrow - 1) * 0.5);
    // Inside the dead zone the avalanche sits exactly under the pointer; past it the camera pans along.
    const half = Math.tan(THREE.MathUtils.degToRad(28)) * this.camera.aspect * dist;
    const dead = Math.min(half * 0.4, 5 + R * 1.6);
    const goal = clamp(this.camX, x - dead, x + dead);
    this.camX += (goal - this.camX) * (1 - Math.exp(-dt * 14));
    if (idle) this.camX += (x - this.camX) * (1 - Math.exp(-dt * 2));
    this.lookX += (sim.vx - this.lookX) * (1 - Math.exp(-dt * 4));
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this.punch = Math.max(0, this.punch - dt * 2.2);
    const sh = this.trauma * this.trauma * (0.35 + R * 0.09);
    const s1 = Math.sin(t * 61) * sh;
    const s2 = Math.sin(t * 73 + 2) * sh;
    if (idle) this.orbit += dt * 0.12; else this.orbit *= Math.exp(-dt * 5);
    const ox = Math.sin(this.orbit) * (idle || Math.abs(this.orbit) > 0.01 ? 0.34 : 0);
    const cx = this.camX + s1 + ox * dist;
    const cz = -d + dist * Math.cos(ox);
    const camGround = groundHeight(cx, -cz);
    const cy = Math.max(gy + height + s2, camGround + 2.2);
    this.camera.position.set(cx, cy, cz);
    const ahead = 9 + 2.6 * R;
    this.look.set(this.camX + (x - this.camX) * 0.25 + this.lookX * 0.05, groundHeight(this.camX, d + ahead) + 0.35 * R, -(d + ahead));
    this.camera.lookAt(this.look);
    this.camera.rotateZ(-this.lookX * 0.0011 + s1 * 0.012);
    const fov = 56 + this.punch * 5 + this.surge * 9;
    if (Math.abs(fov - this.camera.fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }

    // --- atmosphere
    const far = 215 + sim.vs * 8.5;
    this.fog.near = far * 0.42;
    this.fog.far = far;
    this.terrain.update(d, dist + 30, far, t, this.fog.near, this.fog.far);
    this.sky.update(this.camera.position, t);

    // --- light follows the action
    const span = 34 + R * 4.6;
    const cam = this.sun.shadow.camera;
    cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span; cam.near = 1; cam.far = span * 4.6;
    cam.updateProjectionMatrix();
    const texel = (span * 2) / this.sun.shadow.mapSize.x;
    const tx = Math.round(x / texel) * texel;
    const tz = Math.round((d + span * 0.52) / texel) * texel;
    this.sun.target.position.set(tx, gy, -tz);
    this.sun.position.set(tx - span * 0.95, gy + span * 1.75, -tz + span * 1.05);

    // --- actors
    if (!sim.over || sim.reason === 'clear') this.fx.spray(x, -d, r, sim.speed, sim.vx, (26 + r * 3) * (1 + this.surge * 1.6), dt);
    if (!sim.over || sim.reason === 'clear') this.fx.cloud(x, -d, r, sim.speed, 26 * (1 + this.surge * 1.2), dt);
    this.avalanche.update(dt, { x, d, r, speed: sim.over ? 0 : sim.speed, vx: sim.vx, surge: this.surge, cold: sim.freezeLeft > 0, dead: this.dead }, t);
    const rs = 0.52 * Math.pow(r, 0.7);
    const top = r * lerp(0.98, 0.05, this.dead);
    this.rider.root.position.set(x, gy + top + Math.sin(t * 7) * 0.05 * r, -d - r * 0.12);
    this.rider.root.scale.setScalar(rs);
    this.rider.update(dt, t, clamp(sim.vx / 20, -1, 1), sim.surging);

    this.props.update(dt, sim.ents, (cb) => this.terrain.forScenery(cb), { x, d, r, roll: Math.min(9, (sim.speed / r) * 0.9), ahead: far, behind: dist + 12, alpha, t, camH: height });

    // --- danger rings under what is still too big
    this.fx.beginRings();
    const bite = sim.biteSize;
    const pulse = Math.sin(t * 7);
    if (!sim.over) for (const e of sim.ents) {
      if (e.state !== 0 || e.req <= bite || e.type === 'wall') continue;
      const gap = e.d - d;
      if (gap < -4 || gap > 95 + r * 7) continue;
      this.fx.ring(e.x, e.d, e.rad, pulse);
    }
    this.fx.endRings();

    // --- signs
    let wall = null;
    for (const e of sim.ents) if (e.type === 'wall' && e.state === 0 && e.d > d - 2 && e.d - d < far) { wall = e; break; }
    this.wallSign.mesh.visible = wall !== null;
    if (wall) {
      const ok = bite >= wall.req;
      this.wallSign.draw('SIZE', fmtSize(wall.req * sim.scale), ok ? '#1fa463' : '#e0312b', ok ? 'ok' : 'no');
      const wh = WALL_H[wall.zone];
      const size = 8.5 + wall.zone * 2.3 + clamp((wall.d - d) * 0.045, 0, 9);
      // Beside the rider, on whichever side has more room, so it is never hidden.
      const side = this.signSide || (x > 0 ? -1 : 1);
      this.signSide = wall.d - d > far * 0.9 ? (x > 0 ? -1 : 1) : side;
      const sx = x + this.signSide * (R * 1.1 + size * 0.36);
      this.wallSign.mesh.position.set(sx, groundHeight(clamp(sx, -halfWidthAt(wall.d), halfWidthAt(wall.d)), wall.d) + wh + size * 0.3, -wall.d + 2.6);
      this.wallSign.mesh.scale.setScalar(size * (1 + pulse * 0.02));
      this.wallSign.mesh.quaternion.copy(this.camera.quaternion);
    }
    this.bestSigns.forEach((s, i) => {
      const gap = this.best - d;
      s.mesh.visible = this.best > 0 && gap > -4 && gap < far;
      if (!s.mesh.visible) return;
      const bx = (i ? 1 : -1) * halfWidthAt(this.best) * 0.72;
      const size = 5.5 + R * 0.5;
      s.mesh.position.set(bx, groundHeight(bx, this.best) + size * 0.55, -this.best);
      s.mesh.scale.setScalar(size);
      s.mesh.quaternion.copy(this.camera.quaternion);
    });

    const cold = p.key === 'magma' ? 0.7 : smooth(clamp(1 - (d - 1500) / 1300, 0, 1)) * 0.85;
    this.fx.update(dt, t, this.camera.position, cold, (this.h * this.renderer.getPixelRatio()) / 720 * 5);

    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
    if (this.autoQuality) this.watch(dt);
  }

  /** Step quality down when frames run long; never flap back up. */
  private watch(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 110) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes.length = 0;
    if (sorted[55] > 0.0225 && this.quality > 0) this.setQuality((this.quality - 1) as Quality);
  }
}

export function fmtSize(v: number): string { return v < 10 ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v)); }
export const ZONE_COUNT = ZONES.length;
