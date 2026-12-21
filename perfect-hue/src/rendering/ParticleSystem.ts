import * as THREE from 'three';

/** Ambient bokeh, completion confetti/petals/stars and sparkle bursts. All pooled. */

const CONFETTI_MAX = 160;
const SPARK_MAX = 120;

function starShape(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.22;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private bokeh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private bokehVel: Float32Array;
  private confettiMeshes: Record<string, THREE.InstancedMesh> = {};
  private confetti: { mesh: string; p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; life: number; scale: number; color: THREE.Color }[] = [];
  private sparks: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sparkData = new Float32Array(SPARK_MAX * 7); // x y z vx vy vz life
  private sparkCursor = 0;
  private dummy = new THREE.Object3D();
  density = 1;
  reducedMotion = false;

  constructor() {
    // Ambient floating particles (soft bokeh) far behind the tubes.
    const n = 48;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    this.bokehVel = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 14;
      pos[i * 3 + 2] = -4 - Math.random() * 6;
      size[i] = 0.4 + Math.random() * 1.2;
      this.bokehVel[i * 2] = (Math.random() - 0.5) * 0.08;
      this.bokehVel[i * 2 + 1] = 0.03 + Math.random() * 0.08;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.bokeh = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uTime: { value: 0 }, uPx: { value: 1 } },
        vertexShader: /* glsl */ `attribute float aSize; uniform float uTime; uniform float uPx; varying float vTw;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vTw = 0.6 + 0.4 * sin(uTime * 0.8 + position.x * 3.0);
          gl_PointSize = aSize * 90.0 * uPx / -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vTw;
          void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a = a * a * 0.16 * vTw;
          gl_FragColor = vec4(uColor * a, a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.bokeh.renderOrder = -5;
    this.bokeh.frustumCulled = false;
    this.group.add(this.bokeh);

    const geos: Record<string, THREE.BufferGeometry> = {
      confetti: new THREE.PlaneGeometry(0.07, 0.12),
      petals: new THREE.CircleGeometry(0.06, 10).scale(1, 1.7, 1),
      stars: starShape().scale(0.13, 0.13, 0.13),
    };
    for (const [k, geo] of Object.entries(geos)) {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }), CONFETTI_MAX);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CONFETTI_MAX * 3), 3);
      mesh.count = 0;
      mesh.renderOrder = 900;
      mesh.frustumCulled = false;
      this.confettiMeshes[k] = mesh;
      this.group.add(mesh);
    }

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_MAX * 3), 3));
    sg.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(SPARK_MAX), 1));
    this.sparks = new THREE.Points(
      sg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(1, 0.85, 0.45) }, uPx: { value: 1 } },
        vertexShader: /* glsl */ `attribute float aLife; varying float vLife; uniform float uPx;
          void main(){ vLife = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = (4.0 + 10.0 * aLife) * uPx * 8.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vLife;
          void main(){ if (vLife <= 0.0) discard; vec2 c = gl_PointCoord - 0.5; float d = length(c);
          float a = smoothstep(0.5, 0.0, d) + smoothstep(0.06, 0.0, abs(c.x)) * smoothstep(0.5,0.0,abs(c.y)) * 0.6 + smoothstep(0.06, 0.0, abs(c.y)) * smoothstep(0.5,0.0,abs(c.x)) * 0.6;
          a *= vLife; gl_FragColor = vec4(uColor * a, a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 901;
    this.group.add(this.sparks);
  }

  setTheme(particle: string, light: boolean): void {
    this.bokeh.material.uniforms.uColor.value.set(particle);
    this.bokeh.material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.bokeh.material.needsUpdate = true;
  }

  setPixelRatio(px: number): void {
    this.bokeh.material.uniforms.uPx.value = px;
    this.sparks.material.uniforms.uPx.value = px;
  }

  burst(kind: string, origin: THREE.Vector3, colors: THREE.Color[], count = 120): void {
    if (this.reducedMotion) count = Math.floor(count * 0.25);
    count = Math.floor(count * this.density);
    const key = this.confettiMeshes[kind] ? kind : 'confetti';
    const palette = kind === 'petals' ? [new THREE.Color('#ffb7c5'), new THREE.Color('#ffd6e0'), new THREE.Color('#fff0f4')] : kind === 'stars' ? [new THREE.Color('#ffe7a0'), new THREE.Color('#ffffff'), new THREE.Color('#ffd36e')] : colors;
    for (let i = 0; i < count && this.confetti.length < CONFETTI_MAX; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.5 + Math.random() * 3.5;
      this.confetti.push({
        mesh: key,
        p: origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 0.4, (Math.random() - 0.5) * 0.6)),
        v: new THREE.Vector3(Math.cos(a) * sp * 0.5, 2.5 + Math.random() * 3.2, Math.sin(a) * 0.6),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4),
        life: 2.2 + Math.random() * 1.2,
        scale: 0.7 + Math.random() * 0.6,
        color: palette[i % palette.length].clone(),
      });
    }
  }

  sparkle(origin: THREE.Vector3, color: THREE.Color, count = 26): void {
    if (this.reducedMotion) count = 8;
    for (let i = 0; i < count; i++) {
      const o = this.sparkCursor * 7;
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_MAX;
      const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 1.4;
      this.sparkData[o] = origin.x + (Math.random() - 0.5) * 0.3;
      this.sparkData[o + 1] = origin.y + (Math.random() - 0.5) * 0.3;
      this.sparkData[o + 2] = origin.z + 0.2;
      this.sparkData[o + 3] = Math.cos(a) * s;
      this.sparkData[o + 4] = Math.sin(a) * s + 0.8;
      this.sparkData[o + 5] = 0;
      this.sparkData[o + 6] = 1;
    }
    this.sparks.material.uniforms.uColor.value.copy(color);
  }

  clear(): void {
    this.confetti.length = 0;
    for (const m of Object.values(this.confettiMeshes)) m.count = 0;
    this.sparkData.fill(0);
  }

  update(dt: number, time: number): void {
    this.bokeh.material.uniforms.uTime.value = time;
    const bp = this.bokeh.geometry.getAttribute('position') as THREE.BufferAttribute;
    if (!this.reducedMotion) {
      for (let i = 0; i < bp.count; i++) {
        let x = bp.getX(i) + this.bokehVel[i * 2] * dt;
        let y = bp.getY(i) + this.bokehVel[i * 2 + 1] * dt;
        if (y > 8) y = -8;
        if (x > 12) x = -12;
        if (x < -12) x = 12;
        bp.setXY(i, x, y);
      }
      bp.needsUpdate = true;
    }

    const counts: Record<string, number> = {};
    for (const k of Object.keys(this.confettiMeshes)) counts[k] = 0;
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.confetti.splice(i, 1);
        continue;
      }
      c.v.y -= 6.5 * dt;
      c.v.multiplyScalar(1 - dt * 1.4);
      c.v.x += Math.sin(time * 3 + i) * dt * 0.8;
      c.p.addScaledVector(c.v, dt);
      c.r.x += c.w.x * dt;
      c.r.y += c.w.y * dt;
      c.r.z += c.w.z * dt;
      const mesh = this.confettiMeshes[c.mesh];
      const idx = counts[c.mesh]++;
      this.dummy.position.copy(c.p);
      this.dummy.rotation.copy(c.r);
      this.dummy.scale.setScalar(c.scale * Math.min(1, c.life * 1.5));
      this.dummy.updateMatrix();
      mesh.setMatrixAt(idx, this.dummy.matrix);
      mesh.setColorAt(idx, c.color);
    }
    for (const [k, mesh] of Object.entries(this.confettiMeshes)) {
      mesh.count = counts[k];
      if (counts[k] > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      mesh.visible = counts[k] > 0;
    }

    const sp = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const sl = this.sparks.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    let any = false;
    for (let i = 0; i < SPARK_MAX; i++) {
      const o = i * 7;
      if (this.sparkData[o + 6] <= 0) {
        sl.setX(i, 0);
        continue;
      }
      any = true;
      this.sparkData[o + 6] -= dt * 1.4;
      this.sparkData[o + 4] -= dt * 1.2;
      this.sparkData[o] += this.sparkData[o + 3] * dt;
      this.sparkData[o + 1] += this.sparkData[o + 4] * dt;
      sp.setXYZ(i, this.sparkData[o], this.sparkData[o + 1], this.sparkData[o + 2]);
      sl.setX(i, Math.max(0, this.sparkData[o + 6]));
    }
    sp.needsUpdate = true;
    sl.needsUpdate = true;
    this.sparks.visible = any;
  }

  get activeCount(): number {
    return this.confetti.length;
  }
}
