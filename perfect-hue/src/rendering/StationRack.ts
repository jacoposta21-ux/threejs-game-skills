import * as THREE from 'three';

/**
 * The wooden test-tube rack of the mixing station, built from the live layout:
 * one rack whatever the number of pigments, one or two tiers of holes. A base
 * plank (with a raised step for the rear tier), a holed crossbar per tier and two
 * rounded end posts. One cheap procedural-wood shader: grain along each piece,
 * soft window light, bevelled edges, dark hole rims where the tubes pass through,
 * and a soft contact shadow on the table. No textures, no real-time shadow maps.
 */

export interface RackTier {
  /** Hole centres (world x) of this tier. */
  xs: number[];
  /** z of the tier's row, y of the plank the tubes stand on, y of the crossbar centre. */
  z: number;
  floorY: number;
  barY: number;
}

export interface RackSpec {
  x0: number;
  x1: number;
  zFront: number;
  zBack: number;
  tiers: RackTier[];
  holeR: number;
  postTop: number;
}

const MAX_HOLES = 16;

const woodVertex = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec3 vW;
void main(){
  vN = normalize(mat3(modelMatrix) * normal);
  vP = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const woodFragment = /* glsl */ `
uniform vec3 uTop; uniform vec3 uFront; uniform float uSeed; uniform vec3 uHalf; uniform float uAxis;
uniform vec2 uHoles[${MAX_HOLES}]; uniform int uHoleCount; uniform float uHoleR; uniform float uHoleY;
varying vec3 vN; varying vec3 vP; varying vec3 vW;
float h1(float x){ return fract(sin(x * 127.1 + uSeed) * 43758.5); }
float n1(float x){ float i = floor(x); float f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main(){
  vec3 n = normalize(vN);
  // Grain runs along the piece: x for planks and bars, y for the posts.
  float along = uAxis < 0.5 ? vP.x : vP.y;
  float across = uAxis < 0.5 ? (abs(n.y) > 0.5 ? vP.z : vP.y) : (abs(n.x) > 0.5 ? vP.z : vP.x);
  float g = n1(across * 23.0 + n1(along * 1.3) * 4.0) * 0.6 + n1(across * 71.0 + along * 0.4) * 0.4;
  float rings = 0.5 + 0.5 * sin(across * 55.0 + n1(along * 0.8) * 7.0 + n1(along * 2.7) * 2.0);
  vec3 c = mix(uFront, uTop, 0.55 + 0.45 * n.y);
  c *= 0.82 + g * 0.24 + rings * 0.07;
  // Warm window light from the upper left, soft fill from the front.
  vec3 L = normalize(vec3(-0.55, 0.75, 0.45));
  float diff = clamp(dot(n, L) * 0.55 + 0.5, 0.0, 1.0);
  c *= mix(0.62, 1.12, diff);
  // Rounded, sanded edges: a thin bright bevel along every edge of the box.
  vec3 q = abs(vP) / max(uHalf, vec3(1e-3));
  vec3 e = smoothstep(vec3(0.86), vec3(1.0), q);
  float edge = abs(n.x) > 0.5 ? max(e.y, e.z) : abs(n.y) > 0.5 ? max(e.x, e.z) : max(e.x, e.y);
  c = mix(c, c * 1.25 + 0.03, edge * 0.45);
  // Holes on the top face: dark bore, a lighter worn rim.
  if (n.y > 0.5 && uHoleCount > 0 && abs(vW.y - uHoleY) < 0.02) {
    for (int i = 0; i < ${MAX_HOLES}; i++) {
      if (i >= uHoleCount) break;
      float d = length(vW.xz - uHoles[i]);
      float bore = 1.0 - smoothstep(uHoleR - 0.012, uHoleR, d);
      float rim = smoothstep(uHoleR - 0.005, uHoleR + 0.01, d) * (1.0 - smoothstep(uHoleR + 0.01, uHoleR + 0.05, d));
      c = mix(c, c * 0.22, bore);
      c = mix(c, c * 1.18, rim * 0.6);
    }
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export class StationRack {
  readonly group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];

  constructor(private shadowTex: THREE.Texture) {}

  private clear(): void {
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      const m = c as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.mats = [];
  }

  dispose(): void {
    this.clear();
  }

  setColors(top: THREE.Color, front: THREE.Color): void {
    for (const m of this.mats) {
      m.uniforms.uTop.value.copy(top);
      m.uniforms.uFront.value.copy(front);
    }
  }

  build(spec: RackSpec, top: THREE.Color, front: THREE.Color, shadow: THREE.Color): void {
    this.clear();
    const piece = (w: number, h: number, d: number, x: number, y: number, z: number, axis: number, holes?: { xs: number[]; z: number; y: number }) => {
      const pts = new Array(MAX_HOLES).fill(0).map(() => new THREE.Vector2(0, 0));
      holes?.xs.slice(0, MAX_HOLES).forEach((hx, i) => pts[i].set(hx, holes.z));
      const mat = new THREE.ShaderMaterial({
        vertexShader: woodVertex,
        fragmentShader: woodFragment,
        uniforms: {
          uTop: { value: top.clone() },
          uFront: { value: front.clone() },
          uSeed: { value: x * 1.7 + y * 3.1 + z },
          uHalf: { value: new THREE.Vector3(w / 2, h / 2, d / 2) },
          uAxis: { value: axis },
          uHoles: { value: pts },
          uHoleCount: { value: holes ? Math.min(MAX_HOLES, holes.xs.length) : 0 },
          uHoleR: { value: spec.holeR },
          uHoleY: { value: holes ? holes.y : -99 },
        },
      });
      this.mats.push(mat);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.renderOrder = -2;
      this.group.add(m);
      return m;
    };
    const W = spec.x1 - spec.x0, cx = (spec.x0 + spec.x1) / 2;
    const depth = spec.zFront - spec.zBack, cz = (spec.zFront + spec.zBack) / 2;
    const post = 0.17;
    // Base plank on the table, with a holed recess for each tube of the front tier.
    const t0 = spec.tiers[0];
    const baseH = t0.floorY;
    piece(W, baseH, depth, cx, baseH / 2, cz, 0, { xs: t0.xs, z: t0.z, y: baseH });
    // Rear tier: a raised step under the back row.
    for (const t of spec.tiers.slice(1)) {
      const d = Math.max(0.3, (t.z - spec.zBack) * 2);
      piece(W - post * 2, t.floorY - baseH, d, cx, baseH + (t.floorY - baseH) / 2, spec.zBack + d / 2, 0, { xs: t.xs, z: t.z, y: t.floorY });
    }
    // Crossbars with the holes the tubes pass through.
    for (const t of spec.tiers) {
      const barH = 0.13, barD = Math.min(0.62, depth * 0.62);
      piece(W - post * 2 + 0.02, barH, barD, cx, t.barY, t.z, 0, { xs: t.xs, z: t.z, y: t.barY + barH / 2 });
    }
    // End posts, slightly taller than the top bar.
    for (const sx of [spec.x0 + post / 2, spec.x1 - post / 2]) piece(post, spec.postTop, depth, sx, spec.postTop / 2, cz, 1);

    // Contact shadow on the table: a soft pool under the rack, darker close to it.
    const sh = (w: number, d: number, x: number, z: number, op: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, color: shadow.clone(), opacity: op }));
      m.rotation.x = -Math.PI / 2;
      m.scale.set(w, d, 1);
      m.position.set(x, 0.003, z);
      m.renderOrder = -3;
      this.group.add(m);
    };
    sh(W + 0.9, depth + 0.9, cx - 0.12, cz + 0.08, 0.5);
    sh(W + 0.15, depth + 0.2, cx, cz, 0.45);
  }
}
