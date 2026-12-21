import * as THREE from 'three';
import { GameState, type TargetStatus } from './GameState';
import { UndoManager } from './UndoManager';
import { compTotal, compFromUnits, emptyComp, UNIT, type Composition } from './Liquid';
import type { LevelDef, Move } from '../levels/LevelTypes';
import type { SceneManager } from '../rendering/SceneManager';
import type { AudioManager } from '../services/AudioManager';
import type { InputTarget } from './InputManager';
import { mixCached } from '../colors/PigmentMixer';
import type { RGB } from '../colors/ColorMath';
import type { PourBeat } from '../rendering/PouringAnimation';
import { solutionStateKeys, solutionPrefix, beamSolve } from '../levels/LevelSolver';
import { PIGMENT_COUNT, PIGMENTS } from '../colors/Pigments';
import { nameColor } from '../colors/ColorNaming';

export type Mode = 'campaign' | 'endless' | 'daily' | 'lab';

export interface LevelResult {
  stars: number;
  accuracy: number;
  moves: number;
}

export interface ControllerHooks {
  onStateChanged(): void;
  onTargetMatched(index: number, stars: number): void;
  onLevelComplete(result: LevelResult): void;
  onPoured(destComp: Composition, dest: number): void;
  onHint(text: string, kind: 'move' | 'undo' | 'restart' | 'none'): void;
  onInvalid(reason: string): void;
  onSelection(i: number | null): void;
  onBack(): void;
  onExtraRequested(): void;
  onFirstPour(): void;
}

const LAB_PIGMENTS = 5;

/** Orchestrates one play session: rules (GameState), undo, input intents, visuals and audio. */
export class GameController implements InputTarget {
  mode: Mode = 'campaign';
  level!: LevelDef;
  state!: GameState;
  undo = new UndoManager();
  private labUndo: number[][][] = [];
  selected: number | null = null;
  private holding = false;
  holdEnabled = true;
  moves = 0;
  extraTubes = 0;
  complete = false;
  private matched = new Set<number>();
  private solutionKeys = new Map<string, number>();
  active = false;
  private hoverIdx = -1;
  private hinted: Move | null = null;
  private firstPourDone = false;

  constructor(private scene: SceneManager, private audio: AudioManager, private hooks: ControllerHooks) {
    scene.onFrame = (dt) => this.update(dt);
  }

  // ------------------------------------------------------------ level lifecycle
  start(level: LevelDef, mode: Mode): void {
    this.mode = mode;
    this.level = level;
    this.state = new GameState(level);
    this.undo.clear();
    this.labUndo = [];
    this.selected = null;
    this.holding = false;
    this.moves = 0;
    this.extraTubes = 0;
    this.complete = false;
    this.matched.clear();
    this.hinted = null;
    this.firstPourDone = false;
    this.solutionKeys = mode === 'lab' ? new Map() : solutionStateKeys(new GameState(level), level.solution);
    this.scene.buildTubes(this.state.tubes.map((t) => ({ capacity: t.capacity, isTarget: t.role === 'target' })));
    this.syncVisuals();
    this.active = true;
    this.hooks.onStateChanged();
  }

  static labLevel(): LevelDef {
    const tubes = [];
    for (let p = 0; p < LAB_PIGMENTS; p++) {
      const u = new Array(PIGMENT_COUNT).fill(0);
      u[p] = 12;
      tubes.push({ role: 'source' as const, capacity: 12, contents: compFromUnits(u) });
    }
    for (let i = 0; i < 4; i++) tubes.push({ role: 'mix' as const, capacity: 12, contents: emptyComp() });
    return { id: 'lab', seed: 0, index: 0, tier: 0, title: 'Creative Lab', tubes, targets: [], minAccuracy: 0, solution: [], difficulty: 0, pigments: [0, 1, 2, 3, 4] };
  }

  restart(): void {
    if (!this.level) return;
    this.scene.pour.cancel();
    this.start(this.level, this.mode);
  }

  stop(): void {
    this.scene.pour.cancel();
    this.audio.pourStop();
    this.active = false;
    this.selected = null;
  }

  /** Snap every tube's visuals to the authoritative state. */
  syncVisuals(): void {
    this.state.tubes.forEach((t, i) => {
      const v = this.scene.tubes[i];
      if (!v) return;
      const total = compTotal(t.comp);
      v.setContents(total / UNIT, total > 0 ? mixCached(t.comp).rgb : null);
      v.group.position.copy(v.home);
      v.group.rotation.z = 0;
      v.selected = 0;
    });
    this.refreshMatched(false);
  }

  // ------------------------------------------------------------ queries for UI
  tubeColor(i: number): RGB | null {
    const t = this.state.tubes[i];
    return compTotal(t.comp) > 0 ? mixCached(t.comp).rgb : null;
  }

  targets(): TargetStatus[] {
    return this.state.targetStatus();
  }

  get busy(): boolean {
    return this.scene.pour.busy;
  }

  // ------------------------------------------------------------ input
  hover(i: number): void {
    if (this.hoverIdx >= 0 && this.scene.tubes[this.hoverIdx]) this.scene.tubes[this.hoverIdx].hover = 0;
    this.hoverIdx = i;
    if (i >= 0 && this.scene.tubes[i]) this.scene.tubes[i].hover = 1;
  }

  tubeDown(i: number): void {
    if (!this.active || this.complete) return;
    this.audio.unlock();
    if (this.scene.pour.busy) {
      // While pouring, pressing the current destination again resumes the hold.
      const pair = this.scene.pour.pouringPair;
      if (pair && pair[1] === i) this.holding = true;
      return;
    }
    if (i < 0) {
      if (this.selected !== null) this.select(null);
      return;
    }
    if (this.selected === null) {
      if (compTotal(this.state.tubes[i].comp) < UNIT) {
        this.audio.invalid();
        this.hooks.onInvalid('This tube is empty.');
        this.shake(i);
        return;
      }
      this.select(i);
      return;
    }
    if (this.selected === i) {
      this.select(null);
      this.audio.deselect();
      return;
    }
    const from = this.selected;
    const err = this.state.canPour(from, i);
    if (err === 'full') {
      this.audio.invalid();
      this.hooks.onInvalid('That tube is full.');
      this.shake(i);
      return;
    }
    if (err) return;
    this.holding = this.holdEnabled;
    this.beginPour(from, i);
  }

  release(): void {
    this.holding = false;
  }

  key(action: 'undo' | 'restart' | 'hint' | 'back' | 'extra'): void {
    if (action === 'undo') this.undoMove();
    else if (action === 'restart') this.restart();
    else if (action === 'hint') this.hint();
    else if (action === 'extra') this.hooks.onExtraRequested();
    else if (action === 'back') {
      if (this.selected !== null) this.select(null);
      else this.hooks.onBack();
    }
  }

  private select(i: number | null): void {
    if (this.selected !== null && this.scene.tubes[this.selected]) this.scene.tubes[this.selected].selected = 0;
    this.selected = i;
    if (i !== null) {
      this.scene.tubes[i].selected = 1;
      this.audio.select();
    }
    this.hooks.onSelection(i);
  }

  private shakeT = new Map<number, number>();
  private shake(i: number): void {
    if (this.scene.reducedMotion) return;
    this.shakeT.set(i, 0.35);
  }

  // ------------------------------------------------------------ pouring
  private applyOne(from: number, to: number): PourBeat {
    const color = mixCached(this.state.tubes[from].comp).rgb;
    if (this.mode === 'lab') this.labUndo.push(this.state.serialize());
    const rec = this.state.pour(from, to);
    if (this.mode === 'lab') {
      // Lab dispensers never run dry.
      if (from < LAB_PIGMENTS) this.state.tubes[from].comp = compFromUnits(this.labUnits(from));
    } else this.undo.push(rec);
    this.moves++;
    const dst = this.state.tubes[to];
    const after = mixCached(dst.comp).rgb;
    this.hooks.onPoured(dst.comp, to);
    return {
      sourceUnitsAfter: compTotal(this.state.tubes[from].comp) / UNIT,
      destUnitsAfter: compTotal(dst.comp) / UNIT,
      sourceColor: color,
      destColorAfter: after,
    };
  }

  private labUnits(p: number): number[] {
    const u = new Array(PIGMENT_COUNT).fill(0);
    u[p] = 12;
    return u;
  }

  private beginPour(from: number, to: number): void {
    const src = this.scene.tubes[from], dst = this.scene.tubes[to];
    src.selected = 0;
    this.selected = null;
    this.hooks.onSelection(null);
    const destHadLiquid = compTotal(this.state.tubes[to].comp) > 0;
    const first = this.applyOne(from, to);
    this.clearHint();
    if (!this.firstPourDone) {
      this.firstPourDone = true;
      this.hooks.onFirstPour();
    }
    this.scene.pour.start(src, dst, first, {
      onStreamStart: () => this.audio.pourStart(compTotal(this.state.tubes[to].comp) / (UNIT * this.state.tubes[to].capacity)),
      onImpact: () => {
        this.audio.bubbles(2 + Math.floor(Math.random() * 3));
        if (destHadLiquid) this.audio.mixShimmer();
        this.audio.pourFill(dst.units / this.state.tubes[to].capacity);
      },
      onBeatEnd: () => {
        this.refreshMatched(true);
        this.hooks.onStateChanged();
      },
      nextBeat: () => {
        if (!this.holding || this.complete) return null;
        if (this.state.canPour(from, to)) return null;
        // Stop automatically once a target is exactly filled.
        return this.applyOne(from, to);
      },
      onFinished: () => {
        this.audio.pourStop();
        this.audio.glassTap(0.5, 0.9);
        this.refreshMatched(true);
        this.hooks.onStateChanged();
        this.checkComplete();
      },
    });
    this.hooks.onStateChanged();
  }

  private refreshMatched(announce: boolean): void {
    if (this.mode === 'lab') return;
    for (const s of this.state.targetStatus()) {
      const v = this.scene.tubes[s.tube];
      if (!v) continue;
      v.matched = s.matched ? 1 : 0;
      if (s.matched && !this.matched.has(s.index)) {
        this.matched.add(s.index);
        if (announce) {
          this.audio.targetComplete(s.stars);
          const top = this.scene.worldTop(s.tube);
          this.scene.particles.sparkle(top, new THREE.Color(1, 0.85, 0.45), 30);
          this.hooks.onTargetMatched(s.index, s.stars);
        }
      } else if (!s.matched) this.matched.delete(s.index);
    }
  }

  private checkComplete(): void {
    if (this.mode === 'lab' || this.complete) return;
    if (!this.state.isComplete()) return;
    this.complete = true;
    const r = this.state.result();
    this.hooks.onLevelComplete({ stars: r.stars, accuracy: r.accuracy, moves: this.moves });
  }

  // ------------------------------------------------------------ undo / hint / extra
  undoMove(): boolean {
    if (!this.active || this.complete) return false;
    const wasBusy = this.scene.pour.busy;
    if (wasBusy) {
      this.scene.pour.cancel();
      this.audio.pourStop();
    }
    let ok = false;
    if (this.mode === 'lab') {
      const snap = this.labUndo.pop();
      if (snap) {
        snap.forEach((c, i) => (this.state.tubes[i].comp = c.slice()));
        ok = true;
      }
    } else ok = !!this.undo.undo(this.state);
    if (ok) this.moves = Math.max(0, this.moves - 1);
    this.select(null);
    this.syncVisuals();
    this.matched = new Set(this.state.targetStatus().filter((s) => s.matched).map((s) => s.index));
    if (ok) this.audio.glassTap(0.45, 0.8);
    this.hooks.onStateChanged();
    return ok;
  }

  canUndo(): boolean {
    return this.mode === 'lab' ? this.labUndo.length > 0 : this.undo.canUndo();
  }

  /** Suggests a useful next move. Returns false when no hint could be given. */
  hint(): boolean {
    if (!this.active || this.complete || this.mode === 'lab' || this.scene.pour.busy) return false;
    const extra = this.extraTubes;
    // 1) On the recorded solution path: the exact next move is guaranteed correct.
    const k = solutionPrefix(this.state, this.solutionKeys, extra);
    if (k !== null && k < this.level.solution.length) return this.showHint(this.level.solution[k]);
    // 2) Off-path: bounded search from the current state.
    const res = beamSolve(this.state, { timeMs: 350 });
    if (res && res.moves.length) return this.showHint(res.moves[0]);
    // 3) Can undoing get us back onto the solution path?
    const probe = this.state.clone();
    const recs = [...this.undo.records()];
    for (let n = 1; n <= recs.length; n++) {
      probe.undoPour(recs[recs.length - n]);
      if (solutionPrefix(probe, this.solutionKeys, extra) !== null) {
        this.hooks.onHint(n === 1 ? 'Undo your last pour to get back on track.' : `Undo ${n} pours to get back on track.`, 'undo');
        return true;
      }
    }
    this.hooks.onHint('This mixture can\'t reach the target any more. Try restarting.', 'restart');
    return true;
  }

  private showHint(m: Move): boolean {
    this.hinted = m;
    this.scene.tubes[m.from].hintT = 2.2;
    this.scene.tubes[m.to].hintT = 2.2;
    const fromX = this.scene.tubes[m.from].home.x, toX = this.scene.tubes[m.to].home.x;
    const arrow = toX >= fromX ? '→' : '←';
    this.hooks.onHint(`Pour ${this.describeTube(m.from)} ${arrow} into ${this.describeTube(m.to, true)}. (glowing)`, 'move');
    return true;
  }

  /** Friendly tube description for hints (no reliance on numbers or colour alone). */
  private describeTube(i: number, dest = false): string {
    const t = this.state.tubes[i];
    if (t.role === 'target') {
      const tg = this.level.targets[t.target ?? 0];
      return this.level.targets.length > 1 ? `the ${tg.name} flask` : 'the target flask';
    }
    if (compTotal(t.comp) === 0) return dest ? 'an empty mixing tube' : 'the empty tube';
    const pure = t.comp.filter((v) => v > 0).length === 1;
    const name = nameColor(mixCached(t.comp).lab);
    if (pure) {
      const p = t.comp.findIndex((v) => v > 0);
      return `${PIGMENTS[p].symbol} ${PIGMENTS[p].name}`;
    }
    return `the ${name} mix`;
  }

  private clearHint(): void {
    if (!this.hinted) return;
    for (const i of [this.hinted.from, this.hinted.to]) if (this.scene.tubes[i]) this.scene.tubes[i].hintT = 0;
    this.hinted = null;
  }

  get hintMove(): Move | null {
    return this.hinted;
  }

  addExtraTube(): boolean {
    if (!this.active || this.complete || this.extraTubes >= 1 || this.scene.pour.busy) return false;
    this.select(null);
    this.state.addExtraTube(12);
    this.extraTubes++;
    this.scene.addTube({ capacity: 12, isTarget: false });
    this.syncVisuals();
    this.audio.glassTap(1, 1.1);
    this.hooks.onStateChanged();
    return true;
  }

  /** Lab: empty a beaker (no failure state, just a reset of that vessel). */
  labEmpty(i: number): void {
    if (this.mode !== 'lab' || i < LAB_PIGMENTS || this.scene.pour.busy) return;
    this.labUndo.push(this.state.serialize());
    this.state.tubes[i].comp = emptyComp();
    this.syncVisuals();
    this.audio.bubbles(3);
    this.hooks.onStateChanged();
  }

  // ------------------------------------------------------------ per frame
  private update(dt: number): void {
    if (!this.active) return;
    const pair = this.scene.pour.pouringPair;
    this.scene.tubes.forEach((t, i) => {
      if (pair && pair[0] === i) return;
      const lift = this.selected === i ? 0.32 : 0;
      const targetY = t.home.y + lift;
      t.group.position.y += (targetY - t.group.position.y) * Math.min(1, dt * 14);
      const sh = this.shakeT.get(i);
      if (sh !== undefined) {
        const left = sh - dt;
        t.group.position.x = t.home.x + Math.sin(left * 60) * 0.04 * (left / 0.35);
        if (left <= 0) {
          this.shakeT.delete(i);
          t.group.position.x = t.home.x;
        } else this.shakeT.set(i, left);
      }
    });
  }
}
