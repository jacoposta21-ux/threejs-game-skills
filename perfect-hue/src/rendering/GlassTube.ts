import * as THREE from 'three';
import { getTubeShape, fillPlane, type ShapeId, type TubeShape } from './TubeShape';
import { glassVertex, glassFragment, haloFragment } from './shaders/glass';
import { liquidVertex, liquidFragment } from './shaders/liquid';
import type { RGB } from '../colors/ColorMath';

export interface GlassStyle {
  tint: THREE.Color;
  frost: number;
  smoke: number;
  wall: THREE.Color;
  wallLow: THREE.Color;
  dark: number;
  ink: THREE.Color; // marks, rim and selection outline
  shadow: THREE.Color;
  mixStyle: number;
  mixSpeed: number;
}

const BUBBLES = 18;
const _up = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _hint = new THREE.Color(0.18, 0.55, 0.45);
const _match = new THREE.Color();

function linearColor(rgb: RGB): THREE.Color {
  return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
}

/**
 * One glass tube with its liquid, halo and bubbles. Visual state only: it is told
 * what to show (units, colours, glow) and animates toward it.
 */
export class TubeView {
  readonly group = new THREE.Group();
  readonly shape: TubeShape;
  readonly home = new THREE.Vector3();
  private glassFront: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private glassBack: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private liquid: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private rim: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private collar?: THREE.Mesh;
  readonly shadow: THREE.Mesh;
  private bubbles: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private bubbleData = new Float32Array(BUBBLES * 4); // x, y, z, speed
  private bubbleLife = new Float32Array(BUBBLES);

  /** Displayed (animated) liquid units. */
  units = 0;
  private colorA = new THREE.Color();
  private colorB = new THREE.Color();
  private mixT = 1;
  private mixSpeed = 1.1;
  inflow = 0;
  private inflowColor = new THREE.Color();
  private bubbleTimer = 0;
  private ripple = 0;
  private spin = 0;
  // Surface wobble spring.
  private wob = new THREE.Vector2();
  private wobV = new THREE.Vector2();
  private lastPos = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private lastRot = 0;
  selected = 0;
  matched = 0;
  hover = 0;
  private selectedT = 0;
  private matchedT = 0;
  hintT = 0;
  /** Set while another tube is selected and this one can receive a pour. */
  valid = false;
  private validT = 0;
  private ink = new THREE.Color();
  private shadowBase = 0.34;
  private mixRate = 1;
  reducedMotion = false;
  detail = 1;
  /** Height a racked tube rises straight up before it may tip (clears the rack's crossbar). */
  liftClear = 0;
  /** Contact shadow offset along x (the beaker's shadow falls away from the window). */
  shadowShift = 0;
  /** Render order at rest (rear tier, front tier, beaker): restored after a pour. */
  homeOrder = 0;

  constructor(public readonly index: number, shapeId: ShapeId, capacity: number, public readonly isTarget: boolean, style: GlassStyle, shadowTex: THREE.Texture) {
    this.shape = getTubeShape(shapeId, capacity);
    const s = this.shape;
    const marks = new Array(16).fill(-10);
    s.markHeights.slice(0, 16).forEach((h, i) => (marks[i] = h));
    const glassUniforms = (back: number) => ({
      uTint: { value: style.tint.clone() },
      uOpacity: { value: back ? 0.08 : 0.12 },
      uBack: { value: back },
      uMarks: { value: marks },
      // Pigment jars are plain glass; only the mixing vessel carries measuring marks.
      uMarkCount: { value: s.spec.id === 'jar' || s.spec.id === 'testtube' || s.spec.id === 'mixbeaker' ? 0 : Math.min(16, s.markHeights.length) },
      uBase: { value: s.spec.base ?? s.spec.thickness },
      uMarkAlpha: { value: 0.6 },
      uMarkColor: { value: style.ink.clone() },
      uFrost: { value: style.frost },
      uSmoke: { value: style.smoke },
      uGlow: { value: style.ink.clone() },
      uGlowAmt: { value: 0 },
      uTopY: { value: s.height },
      uWall: { value: style.wall.clone() },
      uWallLow: { value: style.wallLow.clone() },
      uDark: { value: style.dark },
    });
    this.glassBack = new THREE.Mesh(
      s.inner,
      new THREE.ShaderMaterial({ vertexShader: glassVertex, fragmentShader: glassFragment, uniforms: glassUniforms(1), transparent: true, depthWrite: false, side: THREE.BackSide }),
    );
    this.glassFront = new THREE.Mesh(
      s.outer,
      new THREE.ShaderMaterial({ vertexShader: glassVertex, fragmentShader: glassFragment, uniforms: glassUniforms(0), transparent: true, depthWrite: false, side: THREE.FrontSide }),
    );
    this.liquid = new THREE.Mesh(
      s.liquid,
      new THREE.ShaderMaterial({
        vertexShader: liquidVertex,
        fragmentShader: liquidFragment,
        side: THREE.DoubleSide,
        uniforms: {
          uColorA: { value: new THREE.Color() },
          uColorB: { value: new THREE.Color() },
          uInflowColor: { value: new THREE.Color() },
          uMix: { value: 1 },
          uInflow: { value: 0 },
          uSwirl: { value: 1 },
          uTime: { value: 0 },
          uPlane: { value: new THREE.Vector4(0, 1, 0, 0) },
          uRadius: { value: s.innerRadius },
          uCamLocal: { value: new THREE.Vector3() },
          uRipple: { value: 0 },
          uDetail: { value: 1 },
          uEmpty: { value: 1 },
          uStyle: { value: style.mixStyle },
          uSpin: { value: 0 },
        },
      }),
    );
    this.rim = new THREE.Mesh(s.rim, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    const haloGeo = s.outer;
    this.halo = new THREE.Mesh(
      haloGeo,
      new THREE.ShaderMaterial({
        vertexShader: glassVertex,
        fragmentShader: haloFragment,
        uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uAmount: { value: 0 }, uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
      }),
    );
    this.halo.scale.set(1.12, 1.02, 1.12);
    this.halo.position.y = -0.04;

    // Bubbles.
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BUBBLES * 3), 3));
    bg.setAttribute('aLife', new THREE.BufferAttribute(this.bubbleLife, 1));
    this.bubbles = new THREE.Points(
      bg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uScale: { value: 1 } },
        vertexShader: /* glsl */ `
          attribute float aLife; varying float vLife; uniform float uScale;
          void main() { vLife = aLife; vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = uScale * (0.6 + 0.4 * fract(position.x * 37.0)) * 26.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `
          varying float vLife;
          void main() { vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5 || vLife <= 0.0) discard;
            float ring = smoothstep(0.5, 0.38, d) * smoothstep(0.18, 0.42, d);
            float glint = smoothstep(0.16, 0.0, length(c - vec2(-0.15, -0.15)));
            float a = (ring * 0.7 + glint) * min(1.0, vLife * 3.0);
            gl_FragColor = vec4(vec3(1.0), a * 0.8); }`,
      }),
    );
    this.bubbles.frustumCulled = false;

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, color: style.shadow.clone(), opacity: 0.4 }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(s.spec.radius * 4.2, s.spec.radius * 2.4, 1);

    this.group.add(this.glassBack, this.liquid, this.bubbles, this.glassFront, this.rim, this.halo);

    if (isTarget) {
      // Target flasks wear a painted band in the colour they ask for, like a swatch label.
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(s.spec.radius + 0.006, s.spec.radius + 0.006, 0.075, 40, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      );
      collar.position.y = s.height - 0.13;
      this.collar = collar;
      this.group.add(collar);
    }
    this.setStyle(style);
    this.setRenderOrder(0);
  }

  setRenderOrder(base: number): void {
    const b = base * 10 + 10;
    this.glassBack.renderOrder = b;
    this.liquid.renderOrder = b + 1;
    this.bubbles.renderOrder = b + 2;
    this.glassFront.renderOrder = b + 3;
    this.rim.renderOrder = b + 4;
    if (this.collar) this.collar.renderOrder = b + 4;
    this.halo.renderOrder = b + 5;
  }

  setStyle(style: GlassStyle): void {
    for (const m of [this.glassFront.material, this.glassBack.material]) {
      const u = m.uniforms;
      u.uTint.value.copy(style.tint);
      u.uFrost.value = style.frost;
      u.uSmoke.value = style.smoke;
      u.uWall.value.copy(style.wall);
      u.uWallLow.value.copy(style.wallLow);
      u.uDark.value = style.dark;
      u.uMarkColor.value.copy(style.ink);
    }
    this.ink.copy(style.ink);
    // Thick glass lip: bright, slightly green like real soda-lime glass seen edge-on.
    this.rim.material.color.set(style.dark ? 0xd8e6dc : 0xf4fbf4);
    this.rim.material.opacity = style.dark ? 0.45 : 0.5;
    (this.shadow.material as THREE.MeshBasicMaterial).color.copy(style.shadow);
    this.shadowBase = style.dark ? 0.66 : 0.5;
    this.liquid.material.uniforms.uStyle.value = style.mixStyle;
    this.mixRate = style.mixSpeed;
  }

  /** Target flasks show the colour they ask for on their band. */
  setTargetColor(rgb: RGB): void {
    if (this.collar) (this.collar.material as THREE.MeshBasicMaterial).color.copy(linearColor(rgb)).convertLinearToSRGB();
  }

  setHome(x: number, y: number, z = 0): void {
    this.home.set(x, y, z);
    this.group.position.copy(this.home);
    this.lastPos.copy(this.home);
    this.shadow.position.set(x, y + 0.002, z + 0.05);
  }

  /** Snap to a colour/volume without animation (level start, undo). */
  setContents(units: number, rgb: RGB | null): void {
    this.units = units;
    if (rgb) {
      const c = linearColor(rgb);
      this.colorA.copy(c);
      this.colorB.copy(c);
    }
    this.mixT = 1;
    this.inflow = 0;
  }

  /** Begin an animated colour change toward `rgb` (called when a pour starts). */
  blendTo(rgb: RGB, incoming: RGB | null, durationScale = 1): void {
    // Start from whatever is currently shown so consecutive pours never pop.
    const current = new THREE.Color().copy(this.colorA).lerp(this.colorB, this.easedMix());
    if (this.units <= 0.01) current.copy(linearColor(incoming ?? rgb));
    this.colorA.copy(current);
    this.colorB.copy(linearColor(rgb));
    this.mixT = 0;
    this.mixSpeed = this.reducedMotion ? 3 : (0.62 * this.mixRate) / durationScale;
    if (incoming) this.inflowColor.copy(linearColor(incoming));
    this.spin = this.reducedMotion ? 0.2 : 1;
  }

  private easedMix(): number {
    const t = Math.min(1, this.mixT);
    return t * t * (3 - 2 * t);
  }

  displayedColor(): THREE.Color {
    return new THREE.Color().copy(this.colorA).lerp(this.colorB, this.easedMix());
  }

  startBubbles(seconds: number): void {
    if (this.reducedMotion) return;
    this.bubbleTimer = Math.max(this.bubbleTimer, seconds);
  }

  splash(strength: number): void {
    if (this.reducedMotion) return;
    this.ripple = Math.min(1.5, this.ripple + strength);
    this.wobV.x += (Math.sin(this.index * 12.9) > 0 ? 1 : -1) * strength * 1.2;
    this.wobV.y += strength * 0.8;
  }

  /** World position of the tube mouth centre. */
  mouthWorld(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(0, this.shape.height, 0).applyMatrix4(this.group.matrixWorld);
  }

  /** World Y of the liquid surface on the tube axis (for streams landing). */
  surfaceWorldY(): number {
    const d = fillPlane(this.shape, Math.max(0, this.units), 0);
    return this.group.position.y + d * this.group.scale.y;
  }

  update(dt: number, time: number, camera: THREE.Camera): void {
    const L = this.liquid.material.uniforms;
    this.mixT = Math.min(1.5, this.mixT + dt * this.mixSpeed);
    this.inflow = Math.max(0, this.inflow - dt * 1.6);
    this.ripple = Math.max(0, this.ripple - dt * 1.2);
    this.spin = Math.max(0, this.spin - dt * 0.22);

    // Wobble spring driven by acceleration and rotation of the tube.
    if (dt > 0) {
      const vel = _vel.copy(this.group.position).sub(this.lastPos).divideScalar(dt);
      const acc = _acc.copy(vel).sub(this.lastVel);
      const rotV = (this.group.rotation.z - this.lastRot) / dt;
      if (!this.reducedMotion) {
        this.wobV.x += -acc.x * 0.012 + rotV * 0.02;
        this.wobV.y += -acc.z * 0.012;
      }
      this.lastVel.copy(vel);
      this.lastPos.copy(this.group.position);
      this.lastRot = this.group.rotation.z;
    }
    const k = 70, damp = 5.5;
    this.wobV.x += (-k * this.wob.x - damp * this.wobV.x) * dt;
    this.wobV.y += (-k * this.wob.y - damp * this.wobV.y) * dt;
    this.wob.x += this.wobV.x * dt;
    this.wob.y += this.wobV.y * dt;
    this.wob.clampScalar(-0.35, 0.35);

    const phi = this.group.rotation.z;
    const d = fillPlane(this.shape, Math.max(0, this.units), phi);
    _up.set(Math.sin(phi) + this.wob.x * 0.5, Math.cos(phi), this.wob.y * 0.5).normalize();
    L.uPlane.value.set(_up.x, _up.y, _up.z, d);
    L.uColorA.value.copy(this.colorA);
    L.uColorB.value.copy(this.colorB);
    L.uMix.value = this.easedMix();
    L.uInflow.value = this.inflow;
    L.uInflowColor.value.copy(this.inflowColor);
    L.uTime.value = time;
    L.uSwirl.value = this.reducedMotion ? 0.2 : 1;
    L.uRipple.value = this.ripple + Math.abs(this.wob.x) * 2;
    L.uSpin.value = this.spin;
    L.uDetail.value = this.detail;
    L.uEmpty.value = this.units <= 0.004 ? 1 : 0;
    this.group.updateMatrixWorld();
    L.uCamLocal.value.copy(this.group.worldToLocal(_cam.copy(camera.position)));

    // Selection / completion glow.
    this.selectedT += (this.selected - this.selectedT) * Math.min(1, dt * 12);
    this.matchedT += (this.matched - this.matchedT) * Math.min(1, dt * 6);
    this.hintT = Math.max(0, this.hintT - dt * 0.35);
    const hintPulse = this.hintT > 0 ? (0.5 + 0.5 * Math.sin(time * 9)) * Math.min(1, this.hintT * 2) : 0;
    const glowAmt = Math.max(this.selectedT * 0.9, this.matchedT * 0.5, hintPulse * 0.9, this.hover * 0.3, this.validT * 0.35);
    const glowCol = this.matchedT > this.selectedT && this.matchedT > hintPulse ? _match.copy(this.ink).lerp(_hint, 0.6) : hintPulse > this.selectedT ? _hint : this.ink;
    this.validT += ((this.valid ? 1 : 0) - this.validT) * Math.min(1, dt * 10);
    const H = this.halo.material.uniforms;
    H.uAmount.value = glowAmt;
    H.uColor.value.copy(glowCol);
    H.uTime.value = time;
    this.glassFront.material.uniforms.uGlowAmt.value = glowAmt * 0.35;
    this.glassFront.material.uniforms.uGlow.value.copy(glowCol);
    this.halo.visible = glowAmt > 0.01;

    // Shadow follows the tube when lifted.
    const lift = this.group.position.y - this.home.y;
    const sm = this.shadow.material as THREE.MeshBasicMaterial;
    sm.opacity = this.shadowBase * Math.max(0.15, 1 - lift * 0.55);
    this.shadow.scale.x = this.shape.spec.radius * 4.2 * (1 + Math.min(0.6, Math.max(0, lift) * 0.4));
    this.shadow.position.x = this.group.position.x + this.shadowShift;

    this.updateBubbles(dt, d);
  }

  private updateBubbles(dt: number, plane: number): void {
    this.bubbleTimer = Math.max(0, this.bubbleTimer - dt);
    const pos = this.bubbles.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = this.bubbles.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    const r = this.shape.innerRadius * 0.7;
    let any = false;
    for (let i = 0; i < BUBBLES; i++) {
      const o = i * 4;
      if (this.bubbleLife[i] <= 0) {
        if (this.bubbleTimer > 0 && this.units > 0.3 && Math.random() < dt * 14 * this.detail) {
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * r;
          this.bubbleData[o] = Math.cos(a) * rr;
          this.bubbleData[o + 1] = this.shape.spec.thickness + 0.06 + Math.random() * Math.max(0.05, plane * 0.4);
          this.bubbleData[o + 2] = Math.sin(a) * rr;
          this.bubbleData[o + 3] = 0.35 + Math.random() * 0.5;
          this.bubbleLife[i] = 1;
        } else continue;
      }
      any = true;
      this.bubbleData[o + 1] += this.bubbleData[o + 3] * dt;
      this.bubbleData[o] += Math.sin(this.bubbleData[o + 1] * 20 + i) * dt * 0.05;
      if (this.bubbleData[o + 1] > plane - 0.03) this.bubbleLife[i] = 0;
      pos.setXYZ(i, this.bubbleData[o], this.bubbleData[o + 1], this.bubbleData[o + 2]);
    }
    if (any || this.bubbles.visible) {
      pos.needsUpdate = true;
      life.needsUpdate = true;
    }
    this.bubbles.visible = any;
  }

  dispose(): void {
    // Shape geometries are cached and shared; only materials belong to the view.
    for (const m of [this.glassFront.material, this.glassBack.material, this.liquid.material, this.rim.material, this.halo.material, this.bubbles.material, this.shadow.material as THREE.Material]) m.dispose();
    this.bubbles.geometry.dispose();
    this.shadow.geometry.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.geometry as THREE.BufferGeometry).type === 'TorusGeometry' && o.geometry !== this.shape.rim) o.geometry.dispose();
    });
  }
}
