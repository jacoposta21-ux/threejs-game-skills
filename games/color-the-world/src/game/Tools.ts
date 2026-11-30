// Eight mechanically distinct tools: firing logic, paint consumption and first-person models.
import * as THREE from 'three';
import { TOOL_BY_ID, type ToolDef, type ToolId } from '../config/economy';
import type { World, PaintHit } from '../world/World';
import type { PaintSystem } from './PaintSystem';
import type { Particles } from '../fx/Particles';
import type { Projectiles } from '../fx/Projectiles';
import { upgradeValue, type GameState } from './State';
import { mulberry32 } from '../util/math';

export interface ToolHooks {
  sfx: (name: string, intensity?: number) => void;
  shake: (amount: number) => void;
  noPaint: () => void;
  wave: (center: THREE.Vector3, radius: number) => void;
  droneFocus: (p: THREE.Vector3 | null) => void;
  recallDrones: () => void;
}

const SKINS = [
  { name: 'Classic', tint: null as string | null },
  { name: 'Crystal', tint: '#9be7ff' },
  { name: 'Golden', tint: '#ffd166' },
  { name: 'Rainbow', tint: 'rainbow' },
];
export const TOOL_SKINS = SKINS;

function mat(color: string, emissive = 0, rough = 0.6, metal = 0.1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emissive ? color : '#000000', emissiveIntensity: emissive, flatShading: true });
}

function buildModel(id: ToolId): { group: THREE.Group; tip: THREE.Object3D; paintParts: THREE.Mesh[] } {
  const g = new THREE.Group();
  const tip = new THREE.Object3D();
  const paintParts: THREE.Mesh[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    g.add(mesh);
    return mesh;
  };
  const wood = mat('#b07a48'), metal = mat('#c0c8d0', 0, 0.35, 0.7), dark = mat('#2f3e46'), paint = mat('#ff7a59', 0.15, 0.3);
  switch (id) {
    case 'brush': {
      add(new THREE.CylinderGeometry(0.018, 0.024, 0.42, 8), wood, 0, 0, 0.1, Math.PI / 2);
      add(new THREE.SphereGeometry(0.026, 8, 6), wood, 0, 0, 0.32);
      add(new THREE.BoxGeometry(0.075, 0.03, 0.07), metal, 0, 0, -0.14);
      const tuft = new THREE.CylinderGeometry(0.036, 0.04, 0.1, 4, 1);
      tuft.rotateY(Math.PI / 4);
      tuft.scale(1.05, 1, 0.42);
      paintParts.push(add(tuft, mat('#e8dcc0'), 0, 0, -0.22, Math.PI / 2));
      paintParts.push(add(new THREE.BoxGeometry(0.07, 0.03, 0.035), paint, 0, 0, -0.27));
      paintParts.shift();
      tip.position.set(0, 0, -0.3);
      break;
    }
    case 'roller':
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), mat('#5aa9e6'), 0, -0.12, 0.12, Math.PI / 2.6);
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 6), metal, 0, 0.05, -0.05, 0.4);
      paintParts.push(add(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 12), paint, 0, 0.16, -0.2, 0, 0, Math.PI / 2));
      tip.position.set(0, 0.16, -0.26);
      break;
    case 'spray':
      add(new THREE.BoxGeometry(0.07, 0.16, 0.07), dark, 0, -0.1, 0.05, -0.3);
      add(new THREE.BoxGeometry(0.08, 0.08, 0.26), mat('#7fc97a'), 0, 0.0, -0.05);
      paintParts.push(add(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 10), paint, 0, 0.09, 0.0));
      add(new THREE.CylinderGeometry(0.012, 0.02, 0.12, 8), metal, 0, 0.0, -0.22, Math.PI / 2);
      tip.position.set(0, 0, -0.3);
      break;
    case 'paintball':
      add(new THREE.CylinderGeometry(0.035, 0.04, 0.5, 10), mat('#b07de8'), 0, 0, -0.15, Math.PI / 2);
      add(new THREE.BoxGeometry(0.06, 0.16, 0.08), dark, 0, -0.1, 0.06, -0.3);
      paintParts.push(add(new THREE.SphereGeometry(0.08, 10, 8), paint, 0, 0.1, 0.02));
      tip.position.set(0, 0, -0.42);
      break;
    case 'cannon':
      add(new THREE.CylinderGeometry(0.08, 0.1, 0.6, 12), mat('#e46d4f', 0, 0.4, 0.4), 0, 0, -0.18, Math.PI / 2);
      add(new THREE.TorusGeometry(0.09, 0.025, 6, 14), metal, 0, 0, -0.46);
      paintParts.push(add(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12), paint, 0, 0.0, 0.1, Math.PI / 2));
      add(new THREE.BoxGeometry(0.06, 0.14, 0.08), dark, 0, -0.14, 0.12, -0.2);
      tip.position.set(0, 0, -0.5);
      break;
    case 'beam':
      add(new THREE.CylinderGeometry(0.05, 0.06, 0.4, 6), mat('#ffd166', 0, 0.3, 0.6), 0, 0, -0.1, Math.PI / 2);
      paintParts.push(add(new THREE.OctahedronGeometry(0.07), mat('#ffffff', 0.8, 0.1), 0, 0, -0.34));
      add(new THREE.TorusGeometry(0.075, 0.012, 6, 16), metal, 0, 0, -0.26);
      add(new THREE.TorusGeometry(0.075, 0.012, 6, 16), metal, 0, 0, -0.18);
      tip.position.set(0, 0, -0.38);
      break;
    case 'drones':
      add(new THREE.BoxGeometry(0.26, 0.16, 0.02), dark, 0, 0, -0.05, -0.6);
      paintParts.push(add(new THREE.BoxGeometry(0.22, 0.12, 0.01), mat('#59cd90', 0.6), 0, 0.006, -0.04, -0.6));
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 4), metal, 0.1, 0.1, -0.05);
      tip.position.set(0, 0.05, -0.2);
      break;
    case 'wave':
      add(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 10), mat('#3fb7c9', 0, 0.4, 0.5), 0, -0.05, 0.05, Math.PI / 2);
      paintParts.push(add(new THREE.IcosahedronGeometry(0.08, 1), mat('#ffffff', 0.9, 0.1), 0, 0.02, -0.1));
      add(new THREE.TorusGeometry(0.1, 0.012, 6, 18), mat('#ffd166', 0.4), 0, 0.02, -0.1, Math.PI / 2);
      tip.position.set(0, 0.02, -0.12);
      break;
  }
  g.add(tip);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).frustumCulled = false;
  });
  return { group: g, tip, paintParts };
}

const PAINT_CYCLE = ['#ff7a59', '#f2b134', '#7fc97a', '#5aa9e6', '#b07de8', '#ff5d8f'];

export class ToolController {
  readonly viewScene = new THREE.Scene();
  readonly viewCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private models = new Map<ToolId, ReturnType<typeof buildModel>>();
  private holder = new THREE.Group();
  private equipT = 1;
  private recoil = 0;
  private cooldown = 0;
  private sprayAcc = 0;
  private rand = mulberry32(7);
  private beam: THREE.Mesh;
  private beamMat: THREE.ShaderMaterial;
  private colorIdx = 0;
  firing = false;
  lastHit: PaintHit | null = null;
  waveCooldown = 0;
  private soundT = 0;
  private skinIndex = -1;

  constructor(private readonly world: World, private readonly paint: PaintSystem, private readonly particles: Particles, private readonly projectiles: Projectiles, private readonly hooks: ToolHooks) {
    this.viewScene.add(new THREE.HemisphereLight('#ffffff', '#8899aa', 1.6));
    const d = new THREE.DirectionalLight('#ffffff', 1.4);
    d.position.set(1, 2, 1);
    this.viewScene.add(d);
    this.viewScene.add(this.holder);
    this.holder.position.set(0.3, -0.26, -0.62);
    this.holder.scale.setScalar(0.8);
    for (const t of Object.keys(TOOL_BY_ID) as ToolId[]) {
      const m = buildModel(t);
      m.group.visible = false;
      this.holder.add(m.group);
      this.models.set(t, m);
    }
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv;
        vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0,0.0,1.0); }
        void main(){ float a = sin(vUv.x * 3.14159); vec3 c = hue(fract(vUv.y * 2.0 - uTime * 1.5)); gl_FragColor = vec4(mix(vec3(1.0), c, 0.7) * a, a * 0.85); }`,
    });
    const bg = new THREE.CylinderGeometry(0.06, 0.12, 1, 8, 1, true);
    bg.translate(0, 0.5, 0);
    bg.rotateX(Math.PI / 2);
    this.beam = new THREE.Mesh(bg, this.beamMat);
    this.beam.visible = false;
    this.beam.frustumCulled = false;
  }

  get beamMesh(): THREE.Mesh {
    return this.beam;
  }

  equip(id: ToolId): void {
    const scale: Record<ToolId, number> = { brush: 1, roller: 0.85, spray: 0.62, paintball: 0.6, cannon: 0.52, beam: 0.7, drones: 0.8, wave: 0.62 };
    for (const [k, m] of this.models) {
      m.group.visible = k === id;
      m.group.scale.setScalar(scale[k]);
    }
    this.equipT = 0;
    this.hooks.sfx('equip');
  }

  applySkin(skin: number): void {
    if (skin === this.skinIndex) return;
    this.skinIndex = skin;
    const s = SKINS[skin] ?? SKINS[0];
    for (const m of this.models.values()) {
      m.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || m.paintParts.includes(mesh)) return;
        const mm = mesh.material as THREE.MeshStandardMaterial;
        mm.userData.base ??= mm.color.getHex();
        if (!s.tint) mm.color.setHex(mm.userData.base);
        else if (s.tint !== 'rainbow') mm.color.set(s.tint);
        mm.metalness = s.tint ? 0.6 : 0.1;
      });
    }
  }

  /** Effective stats for a tool after upgrades. */
  stats(state: GameState, def: ToolDef): { range: number; radius: number; rate: number; eff: number; splash: number } {
    return {
      range: def.range * upgradeValue(state, 'range'),
      radius: def.radius * upgradeValue(state, 'radius'),
      rate: def.rate * upgradeValue(state, 'speed'),
      eff: upgradeValue(state, 'efficiency'),
      splash: upgradeValue(state, 'splash'),
    };
  }

  update(dt: number, t: number, state: GameState, eye: THREE.Vector3, dir: THREE.Vector3, camera: THREE.Camera, held: boolean, aim: boolean, moving: number, reducedMotion: boolean, creative: boolean): void {
    const def = TOOL_BY_ID[state.tool];
    const st = this.stats(state, def);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.waveCooldown = Math.max(0, this.waveCooldown - dt);
    this.equipT = Math.min(1, this.equipT + dt * 3.5);
    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.beamMat.uniforms.uTime.value = t;
    this.beam.visible = false;
    this.firing = false;
    this.lastHit = null;
    this.soundT -= dt;
    const hasPaint = creative || state.paint > 0.01;

    // paint colour cycles slowly so the brush tip feels alive
    const m = this.models.get(state.tool)!;
    this.colorIdx = (this.colorIdx + dt * 0.25) % PAINT_CYCLE.length;
    const pc = new THREE.Color(PAINT_CYCLE[Math.floor(this.colorIdx)]);
    for (const p of m.paintParts) (p.material as THREE.MeshStandardMaterial).color.copy(pc);
    if (this.skinIndex === 3) {
      for (const mm of this.models.values()) mm.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && !mm.paintParts.includes(mesh)) (mesh.material as THREE.MeshStandardMaterial).color.setHSL((t * 0.1) % 1, 0.6, 0.6);
      });
    }

    // viewmodel pose: equip, bob, recoil
    const equip = 1 - Math.pow(1 - this.equipT, 3);
    const bobAmt = reducedMotion ? 0 : 1;
    const bob = Math.sin(t * 9) * 0.012 * moving * bobAmt;
    this.holder.position.set(0.3 + Math.cos(t * 4.5) * 0.008 * moving * bobAmt, -0.26 + bob - (1 - equip) * 0.35, -0.62 + this.recoil * 0.08);
    this.holder.rotation.set(0.28 - (1 - equip) * 0.8 + this.recoil * 0.25, 0.18, 0.08);
    this.viewCamera.aspect = (camera as THREE.PerspectiveCamera).aspect;
    this.viewCamera.updateProjectionMatrix();

    if (!held || this.equipT < 0.6) return;
    if (!hasPaint && def.id !== 'drones') {
      if (this.soundT <= 0) {
        this.hooks.noPaint();
        this.soundT = 1.2;
      }
      return;
    }
    switch (def.id) {
      case 'brush':
      case 'roller':
      case 'spray':
      case 'beam':
        this.continuous(dt, t, def, st, state, eye, dir, creative);
        break;
      case 'paintball':
      case 'cannon':
        if (this.cooldown <= 0) this.launch(def, st, state, eye, dir, creative);
        break;
      case 'drones':
        if (this.cooldown <= 0) {
          this.cooldown = def.interval;
          const hit = this.world.raycastPaint(eye, dir, def.range);
          this.hooks.droneFocus(hit ? hit.point : null);
          this.hooks.sfx('ping');
          this.recoil = 0.5;
        }
        break;
      case 'wave':
        if (this.waveCooldown <= 0 && (creative || state.paint >= def.shotCost)) {
          if (!creative) state.paint -= def.shotCost;
          this.waveCooldown = def.interval;
          this.hooks.wave(eye.clone().setY(eye.y - 1.2), st.radius * upgradeValue(state, 'radius') ** 0.5);
          this.recoil = 1;
        }
        break;
    }
    void aim;
  }

  private consume(state: GameState, def: ToolDef, area: number, dt: number, eff: number, creative: boolean): void {
    if (creative) return;
    state.paint = Math.max(0, state.paint - (area * def.paintPerM2 + def.drainPerSec * dt) * eff);
  }

  private continuous(dt: number, t: number, def: ToolDef, st: ReturnType<ToolController['stats']>, state: GameState, eye: THREE.Vector3, dir: THREE.Vector3, creative: boolean): void {
    this.firing = true;
    const tipWorld = new THREE.Vector3();
    let area = 0;
    const amountBase = st.rate * dt;
    if (def.id === 'spray') {
      this.sprayAcc += dt * 46;
      const rays = Math.floor(this.sprayAcc);
      this.sprayAcc -= rays;
      const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, dir).normalize();
      for (let i = 0; i < rays; i++) {
        const a = this.rand() * Math.PI * 2, r = Math.sqrt(this.rand()) * 0.075;
        const d = dir.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
        const hit = this.world.raycastPaint(eye, d, st.range);
        if (!hit) continue;
        this.lastHit = hit;
        this.paint.setSource('player', hit.point);
        area += this.paint.stamp(hit.point, st.radius * (0.7 + this.rand() * 0.6), (amountBase * 46) / Math.max(1, rays) / 2.2 + 30, d, hit.surface, hit.restorable);
        if (this.rand() < 0.5) this.particles.emit(hit.point.clone().addScaledVector(hit.normal, 0.05), hit.normal.clone().multiplyScalar(0.6), PAINT_CYCLE[Math.floor(this.colorIdx)], 0.04, 0.35, 2);
      }
      // visible mist
      for (let i = 0; i < 3; i++) {
        const v = dir.clone().multiplyScalar(9 + this.rand() * 4).add(new THREE.Vector3(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5).multiplyScalar(1.6));
        this.particles.emit(eye.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.15, 0)), v, PAINT_CYCLE[Math.floor(this.colorIdx)], 0.035, 0.5, 1);
      }
      if (this.soundT <= 0) {
        this.hooks.sfx('spray');
        this.soundT = 0.12;
      }
    } else {
      const hit = this.world.raycastPaint(eye, dir, st.range);
      if (def.id === 'beam') {
        const end = hit ? hit.point : eye.clone().addScaledVector(dir, st.range);
        const start = eye.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.18, 0));
        this.beam.position.copy(start);
        this.beam.lookAt(end);
        this.beam.scale.set(1 + Math.sin(t * 30) * 0.15, 1 + Math.sin(t * 30) * 0.15, start.distanceTo(end));
        this.beam.visible = true;
        if (this.soundT <= 0) {
          this.hooks.sfx('beam');
          this.soundT = 0.18;
        }
      }
      if (hit) {
        this.lastHit = hit;
        this.paint.setSource('player', hit.point);
        if (def.id === 'roller') {
          const right = new THREE.Vector3().crossVectors(dir, hit.normal).normalize();
          if (right.lengthSq() < 0.1) right.set(1, 0, 0);
          for (let k = -2; k <= 2; k++) {
            const p = hit.point.clone().addScaledVector(right, k * st.radius * 0.85);
            area += this.paint.stamp(p, st.radius, amountBase, dir, hit.surface, hit.restorable && k === 0 ? hit.restorable : null);
          }
        } else {
          area += this.paint.stamp(hit.point, st.radius, amountBase, dir, hit.surface, hit.restorable);
        }
        const col = hit.restorable ? PAINT_CYCLE[Math.floor(this.colorIdx)] : this.surfaceColor(hit) ?? PAINT_CYCLE[Math.floor(this.colorIdx)];
        if (this.rand() < dt * (def.id === 'beam' ? 60 : 22)) this.particles.burst(hit.point.clone().addScaledVector(hit.normal, 0.05), hit.normal, col, def.id === 'beam' ? 3 : 2, def.id === 'beam' ? 3 : 1.6, 0.045, this.rand);
        if (this.soundT <= 0 && def.id !== 'beam') {
          this.hooks.sfx(def.id === 'roller' ? 'roller' : 'brush', Math.min(1, area * 8 + 0.2));
          this.soundT = def.id === 'roller' ? 0.22 : 0.16;
        }
      }
    }
    void tipWorld;
    this.consume(state, def, area, dt, st.eff, creative);
  }

  private launch(def: ToolDef, st: ReturnType<ToolController['stats']>, state: GameState, eye: THREE.Vector3, dir: THREE.Vector3, creative: boolean): void {
    if (!creative && state.paint < def.shotCost) return;
    this.cooldown = def.interval;
    if (!creative) state.paint -= def.shotCost * st.eff;
    state.stats.shots++;
    const speed = def.id === 'cannon' ? 34 : 46;
    const origin = eye.clone().addScaledVector(dir, 0.7).add(new THREE.Vector3(0, -0.15, 0));
    const vel = dir.clone().multiplyScalar(speed * Math.sqrt(st.range / def.range));
    const color = PAINT_CYCLE[Math.floor(this.rand() * PAINT_CYCLE.length)];
    this.projectiles.fire(origin, vel, st.radius * st.splash, def.rate * upgradeValue(state, 'speed'), color, def.id === 'cannon' ? 'shell' : 'ball');
    this.recoil = def.id === 'cannon' ? 1 : 0.45;
    this.hooks.sfx(def.id === 'cannon' ? 'cannon' : 'pop');
    if (def.id === 'cannon') this.hooks.shake(0.25);
  }

  /** Restored colour of the surface triangle that was hit (for splash particles). */
  surfaceColor(hit: PaintHit): string | null {
    return hit.color ?? null;
  }

  /** Consume paint for projectile impacts (called from the impact handler). */
  consumeImpact(state: GameState, id: ToolId, area: number, creative: boolean): void {
    if (creative) return;
    const def = TOOL_BY_ID[id];
    state.paint = Math.max(0, state.paint - area * def.paintPerM2 * upgradeValue(state, 'efficiency'));
  }
}
