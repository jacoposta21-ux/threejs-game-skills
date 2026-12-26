import * as THREE from 'three';
import { CHUNK, MOUNTAIN_LENGTH, ZONES } from '../sim/config';
import type { PropId } from '../sim/config';
import { groundHeight, halfWidthAt, RAIL_AT, ROAD_HALF, roadNear, SEA_LEVEL, zoneIndexAt } from '../sim/terrain';
import { createRng, hashSeed, smooth } from '../sim/rng';
import type { Palette } from './palette';

/** Set dressing outside the play width. Drawn through the same instancing as real props. */
export interface Scenery { type: PropId; x: number; d: number; rot: number; scale: number }

const BANK: [PropId, number][][] = [
  [['boulder', 4], ['icespike', 3], ['pineS', 3], ['rock', 2]],
  [['pineL', 8], ['pineM', 4], ['boulder', 1]],
  [['pineL', 7], ['pineM', 3], ['chalet', 1.4], ['pylon', 1]],
  [['pineL', 6], ['houseA', 2], ['houseB', 1.4], ['barn', 0.6], ['church', 0.25]],
  [['flats', 2.4], ['houseB', 2.2], ['warehouse', 0.7], ['parktree', 4], ['watertower', 0.4]],
  [['towerS', 2.6], ['towerM', 2.2], ['towerL', 1.6], ['flats', 1], ['parktree', 2], ['crane', 0.3]],
];
const MARGIN = 74;

function xColumns(w: number): number[] {
  const xs: number[] = [];
  const n = 14;
  for (let i = -n; i <= n; i += 1) xs.push((i / n) * (w + 3));
  for (const o of [6, 13, 22, 34, 50, MARGIN]) { xs.push(w + 3 + o); xs.unshift(-(w + 3 + o)); }
  return xs;
}

const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Soft value noise, for patches of grass and wind-packed snow. */
function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export class TerrainView {
  readonly root = new THREE.Group();
  private readonly mat: THREE.MeshLambertMaterial;
  private readonly chunks = new Map<number, { mesh: THREE.Mesh; scenery: Scenery[] }>();
  private readonly sea: THREE.Mesh;
  private readonly seaMat: THREE.ShaderMaterial;
  private seed = 1;
  private p: Palette;
  private readonly cA = new THREE.Color();
  private readonly cB = new THREE.Color();

  constructor(p: Palette) {
    this.p = p;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.seaMat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uSea: { value: new THREE.Color() }, uFoam: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogR: { value: new THREE.Vector2(100, 400) }, uShore: { value: -(MOUNTAIN_LENGTH + 30) } },
      vertexShader: 'varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec3 vW; varying float vD; uniform float uT; uniform vec3 uSea,uFoam,uFog; uniform vec2 uFogR; uniform float uShore;
        void main(){
          vec2 p = vW.xz * 0.11; float w = sin(p.x*1.7+uT*0.9+sin(p.y*2.1+uT*0.6)*1.3) * sin(p.y*2.3-uT*0.8+sin(p.x*1.3)*1.1);
          float crest = step(0.72, w); float dist = uShore - vW.z;
          float lap = step(dist + sin(vW.x*0.3+uT)*1.2, 4.0 + sin(uT*1.1)*2.0);
          vec3 c = mix(uSea, uSea*1.22+0.03, step(0.1, w)); c = mix(c, uFoam, max(crest*0.75, lap));
          gl_FragColor = vec4(mix(c, uFog, smoothstep(uFogR.x, uFogR.y, vD)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1400), this.seaMat);
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.position.set(0, SEA_LEVEL - 0.35, -(MOUNTAIN_LENGTH + 720));
    this.root.add(this.sea);
    this.setPalette(p);
  }

  setPalette(p: Palette): void {
    this.p = p;
    (this.seaMat.uniforms.uSea.value as THREE.Color).set(p.sea);
    (this.seaMat.uniforms.uFoam.value as THREE.Color).set(p.seaFoam);
    (this.seaMat.uniforms.uFog.value as THREE.Color).set(p.fog);
    this.clear();
  }

  reset(seed: number): void { this.seed = seed; this.clear(); }

  private clear(): void {
    for (const c of this.chunks.values()) { this.root.remove(c.mesh); c.mesh.geometry.dispose(); }
    this.chunks.clear();
  }

  update(d: number, behind: number, ahead: number, t: number, fogNear: number, fogFar: number): void {
    this.seaMat.uniforms.uT.value = t;
    (this.seaMat.uniforms.uFogR.value as THREE.Vector2).set(fogNear, fogFar);
    this.sea.visible = MOUNTAIN_LENGTH - d < fogFar + 60;
    const a = Math.floor((d - behind) / CHUNK);
    const b = Math.ceil((d + ahead) / CHUNK);
    for (const [k, c] of this.chunks) if (k < a - 1 || k > b + 1) { this.root.remove(c.mesh); c.mesh.geometry.dispose(); this.chunks.delete(k); }
    let built = 0;
    for (let k = a; k <= b; k += 1) {
      if (this.chunks.has(k) || k * CHUNK > MOUNTAIN_LENGTH + 60) continue;
      this.chunks.set(k, this.buildChunk(k));
      this.root.add(this.chunks.get(k)!.mesh);
      // One new chunk per frame while running keeps frame times flat.
      built += 1;
      if (built >= 2 && this.chunks.size > 6) break;
    }
  }

  forScenery(cb: (s: Scenery) => void): void {
    for (const c of this.chunks.values()) for (const s of c.scenery) cb(s);
  }

  private buildChunk(k: number): { mesh: THREE.Mesh; scenery: Scenery[] } {
    const p = this.p;
    const d0 = k * CHUNK;
    const mid = d0 + CHUNK / 2;
    const rng = createRng(hashSeed(this.seed, k + 500, 13));
    const zi = zoneIndexAt(Math.max(0, mid));
    const nextBlend = zoneIndexAt(Math.max(0, mid + CHUNK));

    // Rows follow road and rail edges so crossings stay crisp.
    const rows = new Set<number>();
    for (let i = 0; i <= 10; i += 1) rows.add(d0 + i * 4);
    const roads = new Set<number>();
    for (const q of [d0 + 0.01, mid, d0 + CHUNK - 0.01]) { const r = roadNear(q); if (r !== null && r > d0 - 8 && r < d0 + CHUNK + 8) roads.add(r); }
    const rails = RAIL_AT.filter((r) => r > d0 - 6 && r < d0 + CHUNK + 6);
    const cuts: number[] = [];
    for (const r of roads) cuts.push(r - ROAD_HALF - 1.6, r - ROAD_HALF, r - 0.16, r + 0.16, r + ROAD_HALF, r + ROAD_HALF + 1.6);
    for (const r of rails) cuts.push(r - 2.6, r - 1.0, r - 0.7, r + 0.7, r + 1.0, r + 2.6);
    for (const c of cuts) {
      if (c <= d0 || c >= d0 + CHUNK) continue;
      for (const r of [...rows]) if (r !== d0 && r !== d0 + CHUNK && Math.abs(r - c) < 1.2 && !cuts.includes(r)) rows.delete(r);
      rows.add(c);
    }
    const ds = [...rows].sort((a, b) => a - b);

    const pos: number[] = [];
    const col: number[] = [];
    const push = (x: number, d: number): void => { pos.push(x, groundHeight(x, d), -d); };
    const [main, patch] = p.ground[zi];
    for (let r = 0; r < ds.length - 1; r += 1) {
      const da = ds[r], db = ds[r + 1];
      const xa = xColumns(halfWidthAt(da));
      const xb = xColumns(halfWidthAt(db));
      const dm = (da + db) / 2;
      let band: 'none' | 'road' | 'line' | 'pave' | 'gravel' | 'rail' = 'none';
      for (const q of roads) { const o = Math.abs(dm - q); if (o < 0.16) band = 'line'; else if (o < ROAD_HALF) band = band === 'line' ? band : 'road'; else if (o < ROAD_HALF + 1.6) band = 'pave'; }
      for (const q of rails) { const o = Math.abs(dm - q); if (o < 2.6) band = o > 0.7 && o < 1 ? 'rail' : 'gravel'; }
      for (let i = 0; i < xa.length - 1; i += 1) {
        const xm = (xa[i] + xa[i + 1]) / 2;
        const w = halfWidthAt(dm);
        const out = Math.abs(xm) > w + 5;
        for (let tri = 0; tri < 2; tri += 1) {
          if (tri === 0) { push(xa[i], da); push(xa[i + 1], da); push(xb[i + 1], db); }
          else { push(xa[i], da); push(xb[i + 1], db); push(xb[i], db); }
          const n = noise(xm * 0.07 + 40, dm * 0.07) * 0.7 + noise(xm * 0.21, dm * 0.19 + 9) * 0.3;
          this.cA.set(main);
          if (dm > MOUNTAIN_LENGTH + 2) this.cA.set(p.ground[6][n > 0.5 ? 0 : 1]);
          else {
            this.cA.lerp(this.cB.set(patch), smooth((n - 0.42) * 5));
            if (nextBlend !== zi) {
              // Dither into the next zone's colour across the last chunk.
              const f = (dm - d0) / CHUNK;
              if (hash(Math.round(xm), Math.round(dm)) < f * 0.85) this.cA.set(p.ground[nextBlend][n > 0.5 ? 1 : 0]);
            }
            if (out && zi < 4 && n > 0.62) this.cA.lerp(this.cB.set(p.rock), 0.55);
          }
          if (band === 'road') this.cA.set(p.road);
          else if (band === 'line') this.cA.set(i % 2 ? p.roadLine : p.road);
          else if (band === 'pave') this.cA.set(p.pavement);
          else if (band === 'gravel') this.cA.set(i % 2 ? p.rock : p.rockDark);
          else if (band === 'rail') this.cA.set(p.metal);
          const jit = 1 + (rng() - 0.5) * (band === 'none' ? 0.035 : 0.02);
          for (let v = 0; v < 3; v += 1) col.push(this.cA.r * jit, this.cA.g * jit, this.cA.b * jit);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mat);
    mesh.receiveShadow = true;

    const scenery: Scenery[] = [];
    if (d0 >= -80 && d0 < MOUNTAIN_LENGTH - 10) {
      for (const [type, avg] of BANK[zi]) {
        const n = Math.floor(avg + rng());
        for (let i = 0; i < n; i += 1) {
          const side = rng() < 0.5 ? -1 : 1;
          const d = d0 + rng() * CHUNK;
          const city = zi >= 4;
          const off = city ? 8 + rng() * 44 : 5 + rng() * rng() * 56;
          let nearRoad = false;
          for (const q of roads) if (Math.abs(q - d) < ROAD_HALF + 5) nearRoad = true;
          for (const q of rails) if (Math.abs(q - d) < 9) nearRoad = true;
          if (nearRoad) continue;
          const tree = type.startsWith('pine') || type === 'boulder' || type === 'icespike';
          scenery.push({ type, x: side * (ZONES[zi].halfWidth + off + (type.startsWith('tower') ? 4 : 0)), d, rot: tree ? rng() * 6.28 : (rng() - 0.5) * 0.7, scale: (tree ? 1.05 : 0.95) + rng() * (tree ? 0.7 : 0.25) });
        }
      }
    }
    return { mesh, scenery };
  }
}
