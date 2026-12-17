import * as THREE from 'three';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _m3 = new THREE.Matrix3();

/**
 * Accumulates non-indexed triangles (position, normal, color, uv, optional per-vertex flag) so a
 * whole city layer bakes into one draw call. Colors are linear floats; pass sRGB hex and it converts.
 */
export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  flag: number[] = [];
  private cr = 1;
  private cg = 1;
  private cb = 1;
  private f = 0;

  color(c: THREE.ColorRepresentation | THREE.Color, mul = 1): this {
    _c.set(c as THREE.ColorRepresentation);
    this.cr = _c.r * mul;
    this.cg = _c.g * mul;
    this.cb = _c.b * mul;
    return this;
  }

  setFlag(f: number): this {
    this.f = f;
    return this;
  }

  get vertexCount() { return this.pos.length / 3; }

  private push(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, shade = 1) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(this.cr * shade, this.cg * shade, this.cb * shade);
    this.uv.push(u, v);
    this.flag.push(this.f);
  }

  /** Triangle with flat normal. */
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, uvs?: number[], shades?: number[]) {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const u = uvs ?? [0, 0, 0, 0, 0, 0];
    const s = shades ?? [1, 1, 1];
    this.push(ax, ay, az, nx, ny, nz, u[0], u[1], s[0]);
    this.push(bx, by, bz, nx, ny, nz, u[2], u[3], s[1]);
    this.push(cx, cy, cz, nx, ny, nz, u[4], u[5], s[2]);
  }

  /** Quad a-b-c-d (counter-clockwise seen from the front). */
  quad(a: number[], b: number[], c: number[], d: number[], uvs?: number[], shades?: number[]) {
    const u = uvs ?? [0, 0, 1, 0, 1, 1, 0, 1];
    const s = shades ?? [1, 1, 1, 1];
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], [u[0], u[1], u[2], u[3], u[4], u[5]], [s[0], s[1], s[2]]);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], [u[0], u[1], u[4], u[5], u[6], u[7]], [s[0], s[2], s[3]]);
  }

  /** Horizontal rectangle (rotated by ry around its center) facing up at height y. */
  flatRect(cx: number, cz: number, w: number, d: number, y: number, ry = 0, uvScale = 0) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const hw = w / 2, hd = d / 2;
    const pt = (lx: number, lz: number) => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    const a = pt(-hw, hd), b = pt(hw, hd), cc = pt(hw, -hd), dd = pt(-hw, -hd);
    const uv = uvScale ? [a[0] * uvScale, a[2] * uvScale, b[0] * uvScale, b[2] * uvScale, cc[0] * uvScale, cc[2] * uvScale, dd[0] * uvScale, dd[2] * uvScale] : undefined;
    this.quad(a, b, cc, dd, uv);
  }

  /**
   * Taper box: bottom rectangle [x0,x1]x[z0,z1] at y0 and top rectangle [tx0,tx1]x[tz0,tz1] at y1,
   * in local space, then rotated by ry and translated by (ox, oy, oz). Faces get flat normals.
   * Bottom face is skipped (never visible on a ground-standing object) unless withBottom.
   */
  taper(
    x0: number, x1: number, z0: number, z1: number, y0: number,
    tx0: number, tx1: number, tz0: number, tz1: number, y1: number,
    ox = 0, oy = 0, oz = 0, ry = 0, withBottom = false, shadeBottom = 1,
  ) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (x: number, y: number, z: number) => [ox + x * c + z * s, oy + y, oz - x * s + z * c];
    const b0 = P(x0, y0, z1), b1 = P(x1, y0, z1), b2 = P(x1, y0, z0), b3 = P(x0, y0, z0);
    const t0 = P(tx0, y1, tz1), t1 = P(tx1, y1, tz1), t2 = P(tx1, y1, tz0), t3 = P(tx0, y1, tz0);
    const sb = shadeBottom;
    this.quad(t0, t1, t2, t3); // top
    this.quad(b0, b1, t1, t0, undefined, [sb, sb, 1, 1]); // +z (front)
    this.quad(b1, b2, t2, t1, undefined, [sb, sb, 1, 1]); // +x
    this.quad(b2, b3, t3, t2, undefined, [sb, sb, 1, 1]); // -z
    this.quad(b3, b0, t0, t3, undefined, [sb, sb, 1, 1]); // -x
    if (withBottom) this.quad(b3, b2, b1, b0);
  }

  /** Axis-aligned (then rotated) box centered at (cx, cy, cz) with size (w, h, d). */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, ry = 0, withBottom = false, shadeBottom = 1) {
    const hw = w / 2, hd = d / 2, hh = h / 2;
    this.taper(-hw, hw, -hd, hd, -hh, -hw, hw, -hd, hd, hh, cx, cy, cz, ry, withBottom, shadeBottom);
  }

  /**
   * Ribbon along a polyline (flat x,z pairs) between lateral offsets offL..offR (right-positive),
   * at height y. uv: u across, v along (metres * vScale).
   */
  ribbon(pts: ArrayLike<number>, offL: number, offR: number, y: number, vScale = 0, uAcross = 1) {
    const n = pts.length / 2;
    let acc = 0;
    let prevL: number[] | null = null, prevR: number[] | null = null, prevV = 0;
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], z = pts[i * 2 + 1];
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      let dx = pts[i1 * 2] - pts[i0 * 2], dz = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      const rx = -dz, rz = dx;
      if (i > 0) acc += Math.hypot(x - pts[i * 2 - 2], z - pts[i * 2 - 1]);
      const L = [x + rx * offL, y, z + rz * offL];
      const R = [x + rx * offR, y, z + rz * offR];
      const v = acc * vScale;
      if (prevL && prevR) {
        // winding so the normal faces +y
        this.quad(prevR, R, L, prevL, [uAcross, prevV, uAcross, v, 0, v, 0, prevV]);
      }
      prevL = L; prevR = R; prevV = v;
    }
  }

  /** Vertical wall strip along a polyline at lateral offset off, from y0 to y1, facing outward (sign). */
  wall(pts: ArrayLike<number>, off: number, y0: number, y1: number, facing: 1 | -1) {
    const n = pts.length / 2;
    let prev: number[] | null = null;
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], z = pts[i * 2 + 1];
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      let dx = pts[i1 * 2] - pts[i0 * 2], dz = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      const p = [x - dz * off, z + dx * off];
      if (prev) {
        const a = [prev[0], y0, prev[1]], b = [p[0], y0, p[1]], c = [p[0], y1, p[1]], d = [prev[0], y1, prev[1]];
        if (facing > 0) this.quad(a, b, c, d, undefined, [0.8, 0.8, 1, 1]);
        else this.quad(b, a, d, c, undefined, [0.8, 0.8, 1, 1]);
      }
      prev = p;
    }
  }

  /** Flat polygon (convex or simple, via ShapeUtils triangulation) at height y facing up, plus optional side walls down to y0. */
  polygon(xz: number[], y: number, sidesTo?: number, uvScale = 0) {
    const contour: THREE.Vector2[] = [];
    for (let i = 0; i < xz.length; i += 2) contour.push(new THREE.Vector2(xz[i], xz[i + 1]));
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, b, c] of tris) {
      const A = contour[a], B = contour[b], C = contour[c];
      // contour is CCW in (x, z) which faces -y; flip for +y normal
      const uv = uvScale ? [A.x * uvScale, A.y * uvScale, C.x * uvScale, C.y * uvScale, B.x * uvScale, B.y * uvScale] : undefined;
      this.tri(A.x, y, A.y, C.x, y, C.y, B.x, y, B.y, uv);
    }
    if (sidesTo !== undefined) {
      for (let i = 0; i < contour.length; i++) {
        const A = contour[i], B = contour[(i + 1) % contour.length];
        this.quad([B.x, sidesTo, B.y], [A.x, sidesTo, A.y], [A.x, y, A.y], [B.x, y, B.y], undefined, [0.75, 0.75, 1, 1]);
      }
    }
  }

  /** Cylinder (n segments) standing on (cx, y0, cz). */
  cylinder(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, seg = 8, cap = true) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const P = (c: number, s: number, r: number, y: number) => this.push(cx + c * r, y, cz + s * r, c, 0, s, 0, 0, y > y0 ? 1 : 0.8);
      P(c1, s1, r0, y0); P(c0, s0, r0, y0); P(c0, s0, r1, y0 + h);
      P(c1, s1, r0, y0); P(c0, s0, r1, y0 + h); P(c1, s1, r1, y0 + h);
      if (cap && r1 > 0.001) this.tri(cx, y0 + h, cz, cx + c1 * r1, y0 + h, cz + s1 * r1, cx + c0 * r1, y0 + h, cz + s0 * r1);
    }
  }

  /** Sphere-ish low poly dome/ball centered at (cx, cy, cz). */
  ball(cx: number, cy: number, cz: number, r: number, seg = 8, rings = 5, sy = 1) {
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const V = (t: number, a: number) => {
          const nx = Math.sin(t) * Math.cos(a), ny = Math.cos(t), nz = Math.sin(t) * Math.sin(a);
          this.push(cx + nx * r, cy + ny * r * sy, cz + nz * r, nx, ny, nz, 0, 0, 0.85 + 0.15 * ny);
        };
        V(t0, a0); V(t0, a1); V(t1, a1);
        V(t0, a0); V(t1, a1); V(t1, a0);
      }
    }
  }

  /** Horizontal cylinder along local x (wheel), centered at (cx, cy, cz), rotated by ry. */
  wheel(cx: number, cy: number, cz: number, r: number, w: number, ry = 0, seg = 10) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const hw = w / 2;
    const V = (x: number, y: number, z: number, nx: number, ny: number, nz: number) =>
      this.push(cx + x * c + z * s, cy + y, cz - x * s + z * c, nx * c + nz * s, ny, -nx * s + nz * c, 0, 0);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const y0 = Math.cos(a0), z0 = Math.sin(a0), y1 = Math.cos(a1), z1 = Math.sin(a1);
      V(-hw, y0 * r, z0 * r, 0, y0, z0); V(-hw, y1 * r, z1 * r, 0, y1, z1); V(hw, y1 * r, z1 * r, 0, y1, z1);
      V(-hw, y0 * r, z0 * r, 0, y0, z0); V(hw, y1 * r, z1 * r, 0, y1, z1); V(hw, y0 * r, z0 * r, 0, y0, z0);
      V(hw, 0, 0, 1, 0, 0); V(hw, y0 * r, z0 * r, 1, 0, 0); V(hw, y1 * r, z1 * r, 1, 0, 0);
      V(-hw, 0, 0, -1, 0, 0); V(-hw, y1 * r, z1 * r, -1, 0, 0); V(-hw, y0 * r, z0 * r, -1, 0, 0);
    }
  }

  /** Appends an existing BufferGeometry transformed by m, using the current color. */
  addGeometry(g: THREE.BufferGeometry, m: THREE.Matrix4, shadeByHeight?: [number, number, number]) {
    const geo = g.index ? g.toNonIndexed() : g;
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    _m3.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      const ly = _v.y;
      _v.applyMatrix4(m);
      if (n) _n.fromBufferAttribute(n, i).applyMatrix3(_m3).normalize(); else _n.set(0, 1, 0);
      let shade = 1;
      if (shadeByHeight) {
        const [y0, y1, min] = shadeByHeight;
        shade = min + (1 - min) * Math.min(1, Math.max(0, (ly - y0) / (y1 - y0)));
      }
      this.push(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, shade);
    }
    if (geo !== g) geo.dispose();
  }

  /** Appends another builder's triangles transformed by m (colors kept). */
  append(o: MeshBuilder, m?: THREE.Matrix4) {
    if (!m) {
      this.pos.push(...o.pos); this.nor.push(...o.nor); this.col.push(...o.col); this.uv.push(...o.uv); this.flag.push(...o.flag);
      return;
    }
    _m3.getNormalMatrix(m);
    for (let i = 0; i < o.pos.length; i += 3) {
      _v.set(o.pos[i], o.pos[i + 1], o.pos[i + 2]).applyMatrix4(m);
      _n.set(o.nor[i], o.nor[i + 1], o.nor[i + 2]).applyMatrix3(_m3).normalize();
      this.pos.push(_v.x, _v.y, _v.z);
      this.nor.push(_n.x, _n.y, _n.z);
    }
    for (let i = 0; i < o.col.length; i++) this.col.push(o.col[i]);
    for (let i = 0; i < o.uv.length; i++) this.uv.push(o.uv[i]);
    for (let i = 0; i < o.flag.length; i++) this.flag.push(o.flag[i]);
  }

  build(withFlag = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (withFlag) g.setAttribute('aFlag', new THREE.Float32BufferAttribute(this.flag, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
