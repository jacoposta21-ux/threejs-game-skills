import * as THREE from 'three';
import type { Palette } from './palette';
import { createRng } from '../sim/rng';

/** Gradient dome, sun, layered peaks and drifting clouds. Follows the camera, ignores fog. */
export class SkyView {
  readonly root = new THREE.Group();
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly peaks: THREE.Mesh[] = [];
  private readonly clouds: THREE.InstancedMesh;
  private readonly cloudMat = new THREE.MeshBasicMaterial({ fog: false, transparent: true, opacity: 0.85, depthWrite: false });
  private readonly dummy = new THREE.Object3D();

  constructor(p: Palette) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, fogc: { value: new THREE.Color() }, sun: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; uniform vec3 top,mid,low,fogc,sun;
        void main(){ float h = normalize(vP).y; vec3 c = mix(low, mid, smoothstep(0.02,0.26,h)); c = mix(c, top, smoothstep(0.2,0.75,h)); c = mix(fogc, c, smoothstep(-0.06,0.05,h));
          float s = dot(normalize(vP), normalize(vec3(-0.46,0.2,-0.86))); c = mix(c, sun, smoothstep(0.80,1.0,s)*0.45); c = mix(c, vec3(1.0), smoothstep(0.9935,0.9945,s)*0.95);
          gl_FragColor = vec4(c,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.dome.renderOrder = -10;
    this.root.add(this.dome);
    for (let i = 0; i < 3; i += 1) {
      const m = new THREE.Mesh(this.ridge(i), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false, depthTest: false }));
      m.renderOrder = -9 + (2 - (2 - i));
      this.peaks.push(m);
      this.root.add(m);
    }
    this.clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), this.cloudMat, 42);
    this.clouds.renderOrder = -9.5;
    this.cloudMat.depthTest = false;
    this.clouds.frustumCulled = false;
    this.root.add(this.clouds);
    this.setPalette(p);
  }

  private ridge(layer: number): THREE.BufferGeometry {
    // Far layer first (highest), near layer last.
    const rng = createRng(31 + layer * 7);
    const pos: number[] = [];
    const r = 820 - layer * 60;
    const n = 26 + layer * 8;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + rng() * 0.1;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      // Keep the view straight downhill open so the horizon reads as sea.
      const centre = Math.exp(-((Math.sin(a / 2) * 3.1) ** 4));
      const h = (120 - layer * 26) * (0.55 + rng() * 0.8) * (1 - centre * 0.93);
      const w = 70 + rng() * 60;
      const tx = Math.cos(a) * w;
      const tz = Math.sin(a) * w;
      const peak = [x + tx * (rng() - 0.5) * 0.5, h, z + tz * (rng() - 0.5) * 0.5];
      const mx = [x + tx * 0.12, -90, z + tz * 0.12];
      pos.push(x - tx, -90, z - tz, ...mx, ...peak, ...mx, x + tx, -90, z + tz, ...peak);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    return g;
  }

  setPalette(p: Palette): void {
    const u = this.dome.material.uniforms;
    (u.top.value as THREE.Color).set(p.sky.top);
    (u.mid.value as THREE.Color).set(p.sky.mid);
    (u.low.value as THREE.Color).set(p.sky.low);
    (u.fogc.value as THREE.Color).set(p.fog);
    (u.sun.value as THREE.Color).set(p.sky.sun);
    const c = new THREE.Color();
    const fog = new THREE.Color(p.fog);
    this.peaks.forEach((m, i) => {
      const a = m.geometry.getAttribute('color') as THREE.BufferAttribute;
      const q = m.geometry.getAttribute('position');
      for (let v = 0; v < a.count; v += 1) {
        const lit = Math.floor(v / 3) % 2 === 0 ? 1.06 : 0.92;
        c.set(p.far[i]).multiplyScalar(lit).lerp(fog, q.getY(v) < 0 ? 0.92 : 0.06);
        a.setXYZ(v, c.r, c.g, c.b);
      }
      a.needsUpdate = true;
    });
    this.cloudMat.color.set(p.key === 'magma' ? '#8a4a72' : '#ffffff');
    this.cloudMat.opacity = p.key === 'magma' ? 0.5 : 0.85;
  }

  update(cam: THREE.Vector3, t: number): void {
    this.root.position.set(cam.x, cam.y - 8, cam.z);
    const rng = createRng(5);
    for (let c = 0; c < 7; c += 1) {
      const a = -1.2 + (((c / 7) * 2.6 + t * 0.004) % 2.6);
      const r = 700;
      const y = 120 + rng() * 150;
      const s = 12 + rng() * 16;
      for (let i = 0; i < 6; i += 1) {
        const o = (i - 2.5) * s * 0.9;
        this.dummy.position.set(Math.sin(a) * r + o, y + rng() * s * 0.3, -Math.cos(a) * r);
        const q = s * (1.05 - Math.abs(i - 2.5) * 0.22) * (0.85 + rng() * 0.3);
        this.dummy.scale.set(q * 1.2, q * 0.52, q * 0.4);
        this.dummy.updateMatrix();
        this.clouds.setMatrixAt(c * 6 + i, this.dummy.matrix);
      }
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
