// Builds Chromatic Island and exposes raycast / collision queries.
import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { PaintAtlas, type Surface } from '../paint/PaintAtlas';
import { RestorableRegistry, type Restorable } from '../paint/Restorables';
import { createSurfaceMaterial, sharedPaintUniforms } from '../paint/PaintMaterial';
import { PaintBuilder, type BuiltMesh } from './Builder';
import { Terrain } from './terrain';
import { WorldCtx } from './kit';
import { buildRoads, buildTerrain, buildWater } from './ground';
import { DISTRICTS, type DistrictId } from './layout';
import { buildVillage } from './districts/village';
import { buildFarm } from './districts/farm';
import { buildForest } from './districts/forest';
import { buildHarbor } from './districts/harbor';
import { buildCity } from './districts/city';
import { buildIndustry } from './districts/industry';
import { buildMountain } from './districts/mountain';
import { buildStations, type StationInfo } from './stations';
import { buildTowers, type TowerModel } from './towers';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;

const _c = new THREE.Color();

export interface PaintHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dist: number;
  surface: Surface | null;
  restorable: Restorable | null;
  color?: string;
}

export class World {
  readonly terrain: Terrain;
  readonly atlas = new PaintAtlas();
  readonly restorables = new RestorableRegistry();
  readonly root = new THREE.Group();
  readonly meshes: BuiltMesh[] = [];
  readonly meshByObject = new Map<THREE.Object3D, BuiltMesh>();
  readonly colliders: THREE.Mesh[] = [];
  readonly districtGlow = {} as Record<DistrictId, { value: number }>;
  readonly ctx: WorldCtx;
  readonly stations: StationInfo[];
  readonly towers: TowerModel[];
  readonly fountainWater: THREE.Mesh;
  readonly waterMaterial: THREE.MeshStandardMaterial;
  readonly buildStats: { ms: number; triangles: number; surfaces: number; charts: number; restorables: number; atlasUse: number };
  private raycaster = new THREE.Raycaster();
  private paintTargets: THREE.Object3D[] = [];

  constructor() {
    const t0 = performance.now();
    this.terrain = new Terrain();
    const builder = new PaintBuilder(this.atlas);
    this.ctx = new WorldCtx(builder, this.terrain, this.restorables);
    const ctx = this.ctx;

    buildTerrain(ctx);
    buildRoads(ctx);
    buildWater(ctx);
    const village = buildVillage(ctx);
    this.fountainWater = village.fountainWater;
    buildFarm(ctx);
    buildForest(ctx);
    buildHarbor(ctx);
    buildCity(ctx);
    buildIndustry(ctx);
    buildMountain(ctx);
    this.stations = buildStations(ctx);
    this.towers = buildTowers(ctx);

    const materials = {} as Record<DistrictId, THREE.Material>;
    for (const d of DISTRICTS) {
      this.districtGlow[d.id] = { value: 0 };
      materials[d.id] = createSurfaceMaterial(this.districtGlow[d.id]);
    }
    this.waterMaterial = createSurfaceMaterial({ value: 0 });
    this.waterMaterial.roughness = 0.2;
    this.waterMaterial.metalness = 0.1;
    sharedPaintUniforms.uPaintAtlas.value = this.atlas.texture;

    const { meshes, colliders } = builder.finalize(materials, this.waterMaterial);
    let tris = 0;
    for (const m of meshes) {
      this.meshes.push(m);
      this.meshByObject.set(m.mesh, m);
      this.root.add(m.mesh);
      m.mesh.updateMatrix();
      m.mesh.updateMatrixWorld(true);
      this.paintTargets.push(m.mesh);
      tris += m.triSurface.length;
    }
    for (const c of colliders) {
      c.updateMatrixWorld(true);
      this.colliders.push(c);
    }
    ctx.flushPlacements(this.root);
    this.root.add(ctx.dynamicRoot);
    this.root.add(this.fountainWater);
    for (const tw of this.towers) this.root.add(tw.group);
    this.raycaster.firstHitOnly = true;
    let charts = 0;
    for (const s of this.atlas.surfaces) charts += s.charts.length;
    this.buildStats = {
      ms: Math.round(performance.now() - t0),
      triangles: tris,
      surfaces: this.atlas.surfaces.length,
      charts,
      restorables: this.restorables.items.length,
      atlasUse: this.atlas.usedTexels / (4096 * 4096),
    };
  }

  /** First paintable hit along a ray: atlas surfaces, terrain and restorable proxies. */
  raycastPaint(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): PaintHit | null {
    this.raycaster.set(origin, dir);
    this.raycaster.far = maxDist;
    this.raycaster.near = 0;
    const hits = this.raycaster.intersectObjects(this.paintTargets, false);
    let best: PaintHit | null = null;
    if (hits.length > 0) {
      const h = hits[0];
      const bm = this.meshByObject.get(h.object)!;
      const surface = this.atlas.surfaces[bm.triSurface[h.faceIndex ?? 0]];
      const normal = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      if (normal.dot(dir) > 0) normal.negate();
      const col = (h.object as THREE.Mesh).geometry.getAttribute('aCol') as THREE.BufferAttribute;
      const vi = (h.faceIndex ?? 0) * 3;
      _c.setRGB(col.getX(vi), col.getY(vi), col.getZ(vi));
      best = { point: h.point.clone(), normal, dist: h.distance, surface, restorable: null, color: '#' + _c.getHexString() };
    }
    const r = this.restorables.raycast(origin, dir, best ? best.dist : maxDist);
    if (r && (!best || r.dist < best.dist)) {
      const p = origin.clone().addScaledVector(dir, r.dist);
      best = { point: p, normal: p.clone().sub(r.item.center).normalize(), dist: r.dist, surface: null, restorable: r.item };
    }
    return best;
  }

  /** Line of sight test against solid paint geometry (used by drones/projectiles). */
  segmentBlocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dir = b.clone().sub(a);
    const len = dir.length();
    dir.divideScalar(len);
    this.raycaster.set(a, dir);
    this.raycaster.far = len - 0.3;
    return this.raycaster.intersectObjects(this.paintTargets, false).length > 0;
  }

  groundHeight(x: number, z: number): number {
    return this.terrain.height(x, z);
  }
}
