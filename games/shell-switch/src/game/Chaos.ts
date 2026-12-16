import type { Game } from './Game';
import type { Character } from '../characters/Character';
import { CHALLENGES, MEDAL_COINS, medalFor, todayKey, type ChallengeDef, type Medal } from './ChaosDefs';

/** Chaos mode: timed mischief challenges in the sandbox square. */
export interface Chaos {
  restart(): void;
  stop(): void;
  update(dt: number): void;
  hud(): void;
  onPanic(fleeing: number): void;
  onPossess(ch: Character): void;
  onWatchers(n: number): void;
  onThrow(): void;
  onScare(n: number): void;
  onConga(n: number): void;
}

export interface ChaosResult {
  def: ChallengeDef;
  daily: boolean;
  score: number;
  best: number;
  newBest: boolean;
  medal: Medal;
  coins: number;
  reward: string | null;
}

export class ChaosRun implements Chaos {
  readonly def: ChallengeDef;
  score = 0;
  t = 0;
  running = true;
  private readonly bodies = new Set<string>();
  private lastFlash = 0;

  constructor(
    private readonly g: Game,
    id: string,
    readonly daily: boolean,
  ) {
    this.def = CHALLENGES.find((c) => c.id === id) ?? CHALLENGES[0];
    this.t = this.def.time;
  }

  restart(): void {
    this.g.startChaos(this.daily ? `daily:${this.def.id}` : this.def.id);
  }

  stop(): void {
    this.running = false;
  }

  private add(n: number, kind: string): void {
    if (!this.running || n <= 0 || this.def.id !== kind) return;
    this.score += n;
    const now = this.g.time;
    if (now - this.lastFlash > 0.3) {
      this.lastFlash = now;
      this.g.hud.toast(`+${n} ${this.def.unit}`, 'mint', 1.1);
    }
    this.g.audio.play('collect', { volume: 0.5, pitch: 1 + Math.min(1, this.score / this.def.gold) * 0.5 });
  }

  onPanic(fleeing: number): void {
    this.add(fleeing, 'scare');
  }
  onScare(n: number): void {
    // Scares are also counted through panic; abilities report extra non-panicking scares here.
    void n;
  }
  onPossess(ch: Character): void {
    if (this.def.id !== 'surf' || this.bodies.has(ch.id)) return;
    this.bodies.add(ch.id);
    this.add(1, 'surf');
  }
  onWatchers(n: number): void {
    this.add(n, 'crowd');
  }
  onThrow(): void {
    this.add(1, 'throws');
  }
  onConga(n: number): void {
    // Conga scores the longest line reached, not a sum.
    if (!this.running || this.def.id !== 'conga' || n <= this.score) return;
    const d = n - this.score;
    this.add(d, 'conga');
  }

  update(dt: number): void {
    if (!this.running) return;
    this.t -= dt;
    if (this.t <= 10 && Math.ceil(this.t) !== Math.ceil(this.t + dt)) this.g.audio.play('uiHover', { volume: 0.8 });
    if (this.t <= 0) {
      this.t = 0;
      this.running = false;
      this.finish();
    }
  }

  hud(): void {
    const d = this.def;
    const m = medalFor(d, this.score);
    const nextGoal = this.score < d.bronze ? d.bronze : this.score < d.silver ? d.silver : d.gold;
    const sec = Math.ceil(this.t);
    this.g.hud.setTracker(this.daily ? 'DAILY CHAOS' : 'CHAOS', '#ff6fb5', d.name, [
      { text: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} left`, state: sec <= 10 ? 'now' : 'todo' },
      { text: `${this.score} ${d.unit}`, state: 'now' },
      { text: m === 'gold' ? 'GOLD!' : `next medal at ${nextGoal}`, state: m === 'none' ? 'todo' : 'done' },
    ]);
    this.g.hud.setTrackerExtras({ text: d.desc, faces: [] }, null, 0);
  }

  private finish(): void {
    const g = this.g;
    const s = g.save;
    const d = this.def;
    const best0 = s.chaosBest[d.id] ?? 0;
    const newBest = this.score > best0;
    if (newBest) s.chaosBest[d.id] = this.score;
    const medal = medalFor(d, this.score);
    let coins = MEDAL_COINS[medal];
    let reward: string | null = null;
    if (medal === 'gold') {
      g.achieve('chaos_gold');
      if (d.reward && !s.costumes.has(d.reward)) {
        s.costumes.add(d.reward);
        reward = d.reward;
      }
    }
    if (this.daily) {
      const today = todayKey();
      if (!(s.daily.date === today && s.daily.done)) {
        const yest = todayKey(new Date(Date.now() - 86400000));
        s.daily.streak = s.daily.date === yest && s.daily.done ? s.daily.streak + 1 : 1;
        s.daily.date = today;
        s.daily.done = true;
        coins *= 2;
        if (s.daily.streak >= 3) {
          g.achieve('daily3');
          if (!s.costumes.has('ghosty')) {
            s.costumes.add('ghosty');
            reward = reward ?? 'ghosty';
          }
        }
      }
    }
    s.coins += coins;
    s.touch();
    s.write();
    g.finishChaos({ def: d, daily: this.daily, score: this.score, best: Math.max(best0, this.score), newBest, medal, coins, reward });
  }
}
