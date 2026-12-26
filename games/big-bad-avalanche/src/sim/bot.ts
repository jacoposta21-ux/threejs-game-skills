import type { RunSim, RunInput } from './run.ts';
import { PROPS } from './config.ts';

/** Scripted player for balancing and automated play-tests. skill 0 = first-timer, 1 = focused adult. */
export class Bot {
  private targetX = 0;
  private wait = 0;
  readonly skill: number;
  private readonly rnd: () => number;
  constructor(skill: number, rnd: () => number) { this.skill = skill; this.rnd = rnd; }

  think(sim: RunSim, dt: number): RunInput {
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.42 - this.skill * 0.27 + this.rnd() * 0.12;
      const R = sim.radius;
      const look = 14 + sim.speed * (0.7 + this.skill * 0.7);
      let best = -1e9;
      const hungry = sim.vs < 3.2 || sim.mass < 9;
      for (let i = -7; i <= 7; i += 1) {
        const x = sim.x + i * (R * 0.75 + 1.2);
        let score = -Math.abs(i) * 0.12 - (Math.abs(x) > 60 ? 5 : 0);
        for (const e of sim.ents) {
          if (e.state !== 0) continue;
          const gap = e.d - sim.d;
          if (gap < 1 || gap > look) continue;
          const px = sim.x + (x - sim.x) * Math.min(1, gap / (look * 0.5));
          if (Math.abs(e.x - px) > R * 1.1 + e.rad) continue;
          const w = 1 - gap / (look * 1.4);
          if (e.type === 'drift' || e.type === 'cornice') score += w * (hungry ? 3.4 : 2) * Math.min(3, e.mass / (0.06 * sim.mass + 0.4));
          else if (e.req <= sim.biteSize) score += w * (0.8 + Math.min(4, Math.sqrt(e.coins) * 0.35));
          else if (e.type !== 'wall') score -= w * (3 + this.skill * 7);
          if (PROPS[e.type].kind === 'special') score += w * 4;
        }
        score += (this.rnd() - 0.5) * (1 - this.skill) * 5;
        if (score > best) { best = score; this.targetX = x; }
      }
      this.targetX += (this.rnd() - 0.5) * (1 - this.skill) * R * 1.5;
    }
    let surge = false;
    if (sim.surgeMeter >= 1) {
      const wall = sim.ents.find((e) => e.type === 'wall' && e.state === 0 && e.d > sim.d);
      const toWall = wall ? wall.d - sim.d : 999;
      if (this.skill < 0.35) surge = this.rnd() < dt * 0.6;
      else if (wall && toWall < sim.speed * 0.9 && wall.req > sim.biteSize) surge = true;
      else if (toWall > 260) surge = this.rnd() < dt * 0.8;
    }
    return { targetX: this.targetX, dir: 0, surge };
  }
}
