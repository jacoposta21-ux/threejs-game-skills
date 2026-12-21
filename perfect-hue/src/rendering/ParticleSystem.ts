import * as THREE from 'three';

/**
 * Pooled effects, all preallocated (no allocations per frame or per burst):
 * - flakes: soft pigment petals drifting down when a level is finished
 * - motes: tiny pigment specks that lift off a matched target
 * - drops: the last drips that fall from a lip after a pour
 */

const FLAKE_MAX = 120;
const MOTE_MAX = 120;
const DROP_MAX = 16;

interface DropLanding {
  (index: number): void;
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private flakes: THREE.InstancedMesh;
  // x y z vx vy vz rx ry rz wx wy wz life scale
  private fd = new Float32Array(FLAKE_MAX * 14);
  private fCount = 0;
  private motes: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private md = new Float32Array(MOTE_MAX * 7); // x y z vx vy vz life
  private mCursor = 0;
  private drops: THREE.InstancedMesh;
  private dd = new Float32Array(DROP_MAX * 6); // x y z vy floorY life
  private dropLand: (DropLanding | null)[] = new Array(DROP_MAX).fill(null);
  private dropTube = new Int16Array(DROP_MAX);
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  density = 1;
  reducedMotion = false;

  constructor() {
    const petal = new THREE.CircleGeometry(0.055, 12);
    petal.scale(1, 1.6, 1);
    this.flakes = new THREE.InstancedMesh(petal, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false }), FLAKE_MAX);
    this.flakes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FLAKE_MAX * 3), 3);
    this.flakes.count = 0;
    this.flakes.renderOrder = 900;
    this.flakes.frustumCulled = false;
    this.group.add(this.flakes);

    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTE_MAX * 3), 3));
    mg.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(MOTE_MAX), 1));
    mg.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(MOTE_MAX * 3), 3));
    this.motes = new THREE.Points(
      mg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uPx: { value: 1 } },
        vertexShader: /* glsl */ `attribute float aLife; attribute vec3 aColor; varying float vLife; varying vec3 vColor; uniform float uPx;
          void main(){ vLife = aLife; vColor = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = (3.0 + 6.0 * aLife) * uPx * 8.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `varying float vLife; varying vec3 vColor;
          void main(){ if (vLife <= 0.0) discard; float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.2, d) * min(1.0, vLife * 1.5);
          gl_FragColor = vec4(vColor, a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 901;
    this.group.add(this.motes);

    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial(), DROP_MAX);
    this.drops.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DROP_MAX * 3), 3);
    this.drops.count = 0;
    this.drops.renderOrder = 13;
    this.drops.frustumCulled = false;
    this.group.add(this.drops);
  }

  /** Kept for API symmetry with themes; effects take their colours from the pigments. */
  setTheme(_ink: string, _light: boolean): void {}

  setPixelRatio(px: number): void {
    this.motes.material.uniforms.uPx.value = px;
  }

  /** Gentle fall of pigment petals in the colours just made. */
  burst(origin: THREE.Vector3, colors: THREE.Color[], count = 60): void {
    if (this.reducedMotion) count = Math.floor(count * 0.25);
    count = Math.floor(count * this.density);
    for (let i = 0; i < count && this.fCount < FLAKE_MAX; i++) {
      const k = this.fCount++;
      const o = k * 14;
      const a = Math.random() * Math.PI * 2;
      this.fd[o] = origin.x + (Math.random() - 0.5) * 3.2;
      this.fd[o + 1] = origin.y + 0.6 + Math.random() * 1.6;
      this.fd[o + 2] = origin.z + (Math.random() - 0.2) * 0.8;
      this.fd[o + 3] = Math.cos(a) * 0.25;
      this.fd[o + 4] = -0.25 - Math.random() * 0.35;
      this.fd[o + 5] = 0;
      this.fd[o + 6] = Math.random() * 6;
      this.fd[o + 7] = Math.random() * 6;
      this.fd[o + 8] = Math.random() * 6;
      this.fd[o + 9] = Math.random() * 3 - 1.5;
      this.fd[o + 10] = Math.random() * 3 - 1.5;
      this.fd[o + 11] = Math.random() * 3 - 1.5;
      this.fd[o + 12] = 2.4 + Math.random() * 1.4;
      this.fd[o + 13] = 0.7 + Math.random() * 0.6;
      this.flakes.setColorAt(k, colors[i % colors.length]);
    }
    if (this.flakes.instanceColor) this.flakes.instanceColor.needsUpdate = true;
  }

  /** A few specks of pigment lifting from a target that just matched. */
  sparkle(origin: THREE.Vector3, color: THREE.Color, count = 18): void {
    if (this.reducedMotion) count = 6;
    const col = this.motes.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const k = this.mCursor;
      this.mCursor = (this.mCursor + 1) % MOTE_MAX;
      const o = k * 7;
      const a = Math.random() * Math.PI * 2, s = 0.15 + Math.random() * 0.35;
      this.md[o] = origin.x + (Math.random() - 0.5) * 0.25;
      this.md[o + 1] = origin.y + (Math.random() - 0.5) * 0.1;
      this.md[o + 2] = origin.z + 0.15;
      this.md[o + 3] = Math.cos(a) * s;
      this.md[o + 4] = 0.35 + Math.random() * 0.5;
      this.md[o + 5] = 0;
      this.md[o + 6] = 1;
      col.setXYZ(k, color.r, color.g, color.b);
    }
    col.needsUpdate = true;
  }

  /** A single drip falling from `from` to the surface at `floorY`. */
  drop(from: THREE.Vector3, floorY: number, color: THREE.Color, delay: number, onLand: DropLanding | null, tube = -1): void {
    for (let k = 0; k < DROP_MAX; k++) {
      const o = k * 6;
      if (this.dd[o + 5] > 0) continue;
      this.dd[o] = from.x;
      this.dd[o + 1] = from.y;
      this.dd[o + 2] = from.z;
      this.dd[o + 3] = 0;
      this.dd[o + 4] = floorY;
      this.dd[o + 5] = 1 + delay; // life > 1 = waiting on the lip
      this.dropLand[k] = onLand;
      this.dropTube[k] = tube;
      this.drops.setColorAt(k, color);
      if (this.drops.instanceColor) this.drops.instanceColor.needsUpdate = true;
      return;
    }
  }

  clear(): void {
    this.fCount = 0;
    this.md.fill(0);
    this.dd.fill(0);
    this.dropLand.fill(null);
  }

  update(dt: number, time: number): void {
    // Flakes: swap-remove dead ones to keep the live range packed.
    for (let k = this.fCount - 1; k >= 0; k--) {
      const o = k * 14;
      this.fd[o + 12] -= dt;
      if (this.fd[o + 12] <= 0) {
        const last = --this.fCount;
        if (k !== last) {
          this.fd.copyWithin(o, last * 14, last * 14 + 14);
          this.flakes.getColorAt(last, this.tmpColor);
          this.flakes.setColorAt(k, this.tmpColor);
        }
        continue;
      }
      this.fd[o + 3] += Math.sin(time * 1.7 + k) * dt * 0.35;
      this.fd[o] += this.fd[o + 3] * dt;
      this.fd[o + 1] += this.fd[o + 4] * dt;
      this.fd[o + 6] += this.fd[o + 9] * dt;
      this.fd[o + 7] += this.fd[o + 10] * dt;
      this.fd[o + 8] += this.fd[o + 11] * dt;
    }
    for (let k = 0; k < this.fCount; k++) {
      const o = k * 14;
      this.dummy.position.set(this.fd[o], this.fd[o + 1], this.fd[o + 2]);
      this.dummy.rotation.set(this.fd[o + 6], this.fd[o + 7], this.fd[o + 8]);
      this.dummy.scale.setScalar(this.fd[o + 13] * Math.min(1, this.fd[o + 12] * 1.2));
      this.dummy.updateMatrix();
      this.flakes.setMatrixAt(k, this.dummy.matrix);
    }
    this.flakes.count = this.fCount;
    this.flakes.visible = this.fCount > 0;
    if (this.fCount) {
      this.flakes.instanceMatrix.needsUpdate = true;
      if (this.flakes.instanceColor) this.flakes.instanceColor.needsUpdate = true;
    }

    const mp = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const ml = this.motes.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    let anyMote = false;
    for (let i = 0; i < MOTE_MAX; i++) {
      const o = i * 7;
      if (this.md[o + 6] <= 0) {
        if (ml.getX(i) !== 0) ml.setX(i, 0);
        continue;
      }
      anyMote = true;
      this.md[o + 6] -= dt * 0.9;
      this.md[o + 3] *= 1 - dt * 1.5;
      this.md[o] += this.md[o + 3] * dt;
      this.md[o + 1] += this.md[o + 4] * dt;
      mp.setXYZ(i, this.md[o], this.md[o + 1], this.md[o + 2]);
      ml.setX(i, Math.max(0, this.md[o + 6]));
    }
    if (anyMote || this.motes.visible) {
      mp.needsUpdate = true;
      ml.needsUpdate = true;
    }
    this.motes.visible = anyMote;

    // Drops keep their own instance slot; dead slots collapse to zero scale.
    let alive = 0;
    for (let k = 0; k < DROP_MAX; k++) {
      const o = k * 6;
      let scale = 0;
      let stretch = 1;
      if (this.dd[o + 5] > 0) {
        if (this.dd[o + 5] > 1) {
          // Swelling on the lip before it lets go.
          this.dd[o + 5] = Math.max(1, this.dd[o + 5] - dt);
          scale = 0.4 + 0.6 * (1 - (this.dd[o + 5] - 1));
        } else {
          this.dd[o + 3] -= 9.8 * dt;
          this.dd[o + 1] += this.dd[o + 3] * dt;
          scale = 1;
          stretch = Math.min(1.8, 1 + Math.abs(this.dd[o + 3]) * 0.12);
          if (this.dd[o + 1] <= this.dd[o + 4]) {
            this.dd[o + 5] = 0;
            scale = 0;
            const cb = this.dropLand[k];
            this.dropLand[k] = null;
            cb?.(this.dropTube[k]);
          }
        }
      }
      if (scale > 0) alive++;
      this.dummy.position.set(this.dd[o], this.dd[o + 1], this.dd[o + 2]);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(scale, scale * stretch, scale);
      this.dummy.updateMatrix();
      this.drops.setMatrixAt(k, this.dummy.matrix);
    }
    this.drops.count = alive ? DROP_MAX : 0;
    this.drops.visible = alive > 0;
    if (alive) this.drops.instanceMatrix.needsUpdate = true;
  }

  get activeCount(): number {
    return this.fCount;
  }
}
