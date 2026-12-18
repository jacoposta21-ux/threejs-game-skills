import * as THREE from 'three';
import type { LevelDef } from './levels';
import { buildNetwork } from '../sim/buildNetwork';
import type { Network } from '../sim/Network';
import type { SignalController, SignalHead } from '../sim/Signals';
import { TrafficSim, type SimConfig } from '../sim/TrafficSim';
import { buildCity, type CityBuild } from '../render/CityBuilder';
import type { CityMaterials } from '../render/Materials';
import { VehicleRenderer } from '../render/VehicleRenderer';
import { SignalRenderer } from '../render/SignalRenderer';
import { Effects } from '../render/Effects';
import { LaneOverlay } from '../render/LaneOverlay';
import { PedSim } from '../sim/PedSim';
import { PedRenderer } from '../render/PedRenderer';
import type { Vehicle } from '../sim/Vehicle';

export interface WorldOptions {
  sim?: Partial<SimConfig>;
  seed?: number;
  peds?: number;
  pedsEnabled?: boolean;
}

/**
 * One loaded level: lane network, signals, traffic and pedestrian sims, and all of their
 * renderers. Created per level and disposed on exit so restarts never leak state.
 */
export class World {
  readonly root = new THREE.Group();
  readonly net: Network;
  readonly signals: SignalController[];
  readonly sim: TrafficSim;
  readonly peds: PedSim;
  readonly city: CityBuild;
  readonly vehicleR: VehicleRenderer;
  readonly signalR: SignalRenderer;
  readonly pedR: PedRenderer;
  readonly effects: Effects;
  readonly overlay: LaneOverlay;
  time = 0;
  private simDt = 1 / 30;

  constructor(private scene: THREE.Scene, mats: CityMaterials, readonly level: LevelDef, opts: WorldOptions = {}) {
    this.root.name = `world-${level.id}`;
    const { net, signals } = buildNetwork(level);
    this.net = net;
    this.signals = signals;
    this.sim = new TrafficSim(net, { ...level.sim, ...opts.sim });
    if (opts.seed !== undefined) this.sim.setSeed(opts.seed);
    this.peds = new PedSim(net, this.sim, opts.pedsEnabled === false ? 0 : opts.peds ?? level.peds, (opts.seed ?? level.id) + 101);
    this.city = buildCity(net, level, mats);
    this.vehicleR = new VehicleRenderer(mats);
    this.signalR = new SignalRenderer(signals, mats);
    this.pedR = new PedRenderer();
    this.effects = new Effects();
    this.overlay = new LaneOverlay();
    this.root.add(this.city.group, this.signalR.group, this.vehicleR.group, this.pedR.group, this.effects.group, this.overlay.mesh);
    scene.add(this.root);
  }

  get heads(): SignalHead[] {
    const out: SignalHead[] = [];
    for (const c of this.signals) out.push(...c.heads);
    return out;
  }

  fixedStep(dt: number) {
    this.simDt = dt;
    this.time += dt;
    for (const c of this.signals) c.update(dt, this.time);
    this.peds.step(dt);
    this.sim.step(dt);
  }

  render(alpha: number, realTime: number, camera: THREE.Camera, night: number) {
    this.vehicleR.night = night;
    this.vehicleR.update(this.sim.vehicles, alpha, realTime, this.simDt);
    this.signalR.update(realTime, camera);
    this.pedR.update(this.peds, alpha, realTime);
    const glow = this.city.group.getObjectByName('lampGlow');
    if (glow) {
      glow.visible = night > 0.3;
      const m = (glow as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.opacity = Math.min(1, Math.max(0, (night - 0.3) / 0.5)) * 0.9;
    }
  }

  vehicleById(id: number): Vehicle | undefined {
    return this.sim.vehicles.find((v) => v.id === id);
  }

  dispose() {
    this.scene.remove(this.root);
    this.city.dispose();
    this.vehicleR.dispose();
    this.signalR.dispose();
    this.pedR.dispose();
    this.effects.dispose();
    this.overlay.dispose();
    this.sim.events.clear();
  }
}
