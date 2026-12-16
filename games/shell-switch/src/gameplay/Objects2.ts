import * as THREE from 'three';
import { GeoBuilder } from '../world/GeoBuilder';
import type { Game } from '../game/Game';
import type { AreaId } from './types';
import { HOSTS, type HostKind, shortName } from '../characters/Archetypes';
import type { Pose } from '../characters/CharacterModel';
import { WorldObject } from './Objects';

function mesh(b: GeoBuilder, mat: THREE.Material, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(b.buildGeometry()!, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export interface SpotOpts {
  /** Who can use it ('any' = every host including Glim). */
  hosts: HostKind[] | 'any';
  /** Prompt text when usable. */
  verb: string | ((g: Game) => string);
  /** Key: E for plain interactions, F for host abilities (default F for host-specific spots). */
  key?: 'e' | 'f';
  /** Explanation shown to the wrong host. Default: "only X can ...". */
  info?: string | ((g: Game) => string | null);
  dur?: number;
  pose?: Pose;
  /** Flag set when used. */
  flag?: string;
  /** Can be used again after the first time. */
  repeat?: boolean;
  /** Extra condition (e.g. a door must be open first). */
  enabled?: (g: Game) => boolean;
  /** Shown instead when the condition fails. */
  disabledInfo?: string;
  use?: (g: Game, s: Spot) => void;
  /** Static geometry in local space (rotated by ry). */
  look?: (b: GeoBuilder) => void;
  glow?: (b: GeoBuilder) => void;
  ry?: number;
  range?: number;
  markerY?: number;
  shady?: boolean;
  /** Hide prompt markers once done. */
  hideWhenDone?: boolean;
}

/** A configurable interaction point: the backbone of level-specific puzzles. */
export class Spot extends WorldObject {
  readonly visual = new THREE.Group();
  constructor(
    id: string,
    area: AreaId,
    pos: THREE.Vector3,
    readonly o: SpotOpts,
    g: Game,
  ) {
    super(id, area, pos);
    if (o.look) {
      const b = new GeoBuilder();
      o.look(b);
      const m = b.buildGeometry();
      if (m) {
        const me = new THREE.Mesh(m, g.mats.world);
        me.castShadow = true;
        me.receiveShadow = true;
        this.visual.add(me);
      }
    }
    if (o.glow) {
      const b = new GeoBuilder();
      o.glow(b);
      const m = b.buildGeometry();
      if (m) this.visual.add(new THREE.Mesh(m, g.mats.glow));
    }
    this.visual.rotation.y = o.ry ?? 0;
    this.group.add(this.visual);
    this.range = o.range ?? 2;
    this.markerY = o.markerY ?? 1.8;
    this.infoRange = this.range + 0.8;
  }

  private can(g: Game): boolean {
    const h = this.o.hosts;
    return h === 'any' || h.includes(g.hostKind as HostKind);
  }

  private get key(): 'e' | 'f' {
    return this.o.key ?? (this.o.hosts === 'any' ? 'e' : 'f');
  }

  private label(g: Game): string | null {
    if (this.done && !this.o.repeat) return null;
    if (!this.can(g)) return null;
    if (this.o.enabled && !this.o.enabled(g)) return null;
    return typeof this.o.verb === 'string' ? this.o.verb : this.o.verb(g);
  }

  promptE(g: Game): string | null {
    return this.key === 'e' ? this.label(g) : null;
  }

  promptF(g: Game): string | null {
    return this.key === 'f' ? this.label(g) : null;
  }

  promptInfo(g: Game): string | null {
    if (this.done && !this.o.repeat) return null;
    if (this.can(g)) {
      if (this.o.enabled && !this.o.enabled(g)) return this.o.disabledInfo ?? null;
      return null;
    }
    if (typeof this.o.info === 'function') return this.o.info(g);
    if (this.o.info) return this.o.info;
    const h = this.o.hosts;
    if (h === 'any') return null;
    return `Only ${h.map((k) => shortName(HOSTS[k].name)).join(' or ')} can do this`;
  }

  private run(g: Game): void {
    if (!this.label(g)) return;
    const finish = () => {
      if (this.o.flag) g.setFlag(this.o.flag);
      if (!this.o.repeat) this.done = true;
      this.o.use?.(g, this);
    };
    if (this.o.dur && this.o.dur > 0) {
      const v = typeof this.o.verb === 'string' ? this.o.verb : this.o.verb(g);
      g.beginAction(this.o.dur, `${v}…`, this.o.pose ?? 'point', finish, this.o.shady);
    } else finish();
  }

  useE(g: Game): void {
    if (this.key === 'e') this.run(g);
  }

  useF(g: Game): void {
    if (this.key === 'f') this.run(g);
  }

  init(g: Game): void {
    if (this.o.flag && g.progress.flag(this.o.flag) && !this.o.repeat) this.done = true;
  }
}

// ---------------------------------------------------------------------------
export type PickupKind = 'part' | 'star' | 'costume';

function starShape(r0: number, r1: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? r1 : r0;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return shape;
}

/** Saucer part (finishes the level), secret star, or a hidden costume box. Collected by touch. */
export class Pickup extends WorldObject {
  private readonly item: THREE.Object3D;
  private readonly beam: THREE.Mesh | null = null;
  constructor(
    id: string,
    area: AreaId,
    pos: THREE.Vector3,
    readonly kind: PickupKind,
    g: Game,
    readonly opts: { requires?: HostKind[]; label?: string; costume?: string; until?: string } = {},
  ) {
    super(id, area, pos);
    if (kind === 'part') {
      const b = new GeoBuilder();
      b.add(new THREE.TorusGeometry(0.42, 0.12, 6, 12), '#c0c8e0', {});
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        b.block(Math.cos(a) * 0.56, Math.sin(a) * 0.56 - 0.08, 0, 0.16, 0.16, 0.18, '#a8b0c8');
      }
      b.add(new THREE.OctahedronGeometry(0.26, 0), '#5fe0b8', { sy: 1.3 });
      const m = new THREE.Mesh(b.buildGeometry()!, g.mats.glow);
      this.item = m;
      this.beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.7, 16, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: '#9ff0cf', transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
      );
      this.beam.position.y = 8;
      this.group.add(this.beam);
    } else if (kind === 'star') {
      const geo = new THREE.ExtrudeGeometry(starShape(0.5, 0.22), { depth: 0.14, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 1 });
      geo.center();
      this.item = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#ffd64a', emissive: '#ff9a20', emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.3 }));
    } else {
      const b = new GeoBuilder();
      b.block(0, -0.3, 0, 0.6, 0.5, 0.6, '#ff6fb5');
      b.block(0, 0.2, 0, 0.66, 0.12, 0.66, '#ff8fc0');
      b.block(0, -0.31, 0, 0.14, 0.64, 0.62, '#ffe27a');
      b.block(0, -0.31, 0, 0.62, 0.64, 0.14, '#ffe27a');
      b.sphere(-0.1, 0.36, 0, 0.11, '#ffe27a', 6, 5, { sx: 1.4 });
      b.sphere(0.1, 0.36, 0, 0.11, '#ffe27a', 6, 5, { sx: 1.4 });
      this.item = mesh(b, g.mats.world);
    }
    this.group.add(this.item);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.68, 24),
      new THREE.MeshBasicMaterial({ color: kind === 'part' ? '#9ff0cf' : kind === 'star' ? '#fff4b0' : '#ffc0e0', transparent: true, opacity: 0.75, toneMapped: false, side: THREE.DoubleSide }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.55;
    this.group.add(halo);
    this.range = 0;
    this.markerY = 1.1;
  }

  init(g: Game): void {
    if (g.progress.collected.has(this.id)) {
      this.done = true;
      this.group.visible = false;
    }
  }

  update(dt: number, g: Game): void {
    if (this.done) return;
    if (this.opts.until) {
      const shown = g.flag(this.opts.until);
      if (this.group.visible !== shown) {
        this.group.visible = shown;
        if (shown) g.vfx.burst('spark', this.pos.x, this.pos.y, this.pos.z, { count: 24, color: ['#fff4b0', '#ffffff'], speed: 4, up: 2 });
      }
      if (!shown) return;
    }
    this.item.rotation.y += dt * (this.kind === 'star' ? 2.2 : 1.5);
    this.item.position.y = Math.sin(g.time * 2.2) * 0.14;
    if (this.beam) (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.15 + Math.sin(g.time * 3) * 0.05;
    if (g.rng() < dt * 6 && g.near(this.pos, 26)) {
      const c = this.kind === 'part' ? '#9ff0cf' : this.kind === 'star' ? '#fff4b0' : '#ffc0e0';
      g.vfx.spawn('spark', this.pos.x + (g.rng() - 0.5), this.pos.y + (g.rng() - 0.5), this.pos.z + (g.rng() - 0.5), 0, 0.6, 0, c, 0.25, 0.8);
    }
    const p = g.controlled.pos;
    const reach = this.kind === 'part' ? 1.3 : 1.0;
    if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < reach && p.y + g.controlled.model.height > this.pos.y - 0.6 && p.y < this.pos.y + 1.0) {
      if (this.opts.requires && !this.opts.requires.includes(g.hostKind as HostKind)) return;
      if (g.ejecting || g.launching) return;
      this.done = true;
      this.group.visible = false;
      g.collectPickup(this);
    }
  }
}
