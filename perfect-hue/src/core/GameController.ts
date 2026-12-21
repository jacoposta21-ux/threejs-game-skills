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

export type Mode = 'campaign' | 'endless' | 'daily' | 'lab' | 'world';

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

const _spark = new THREE.Color();

/** Modes whose source tubes are bottomless dispensers (no scarcity, snapshot undo). */
export const isDispenserMode = (m: Mode): boolean => m === 'lab' || m === 'world';


/** Orchestrates one play session: rules (GameState), undo, input intents, visuals and audio. */
export class GameController implements InputTarget {
  mode: Mode = 'campaign';
  level!: LevelDef;
  state!: GameState;
  undo = new UndoManager();
  private snapUndo: number[][][] = [];
  private dispensers = new Map<number, number[]>();
  private dragging = false;
  private dragIdx = -1;
  private dragOver = -1;
  private dragDwell = 0;
  private pendingDeselect = false;
  private dragPoint = new THREE.Vector3();
  private dragOffset = new THREE.Vector3();
  private hasDragPoint = false;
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
    this.snapUndo = [];
    this.dispensers.clear();
    if (isDispenserMode(mode)) level.tubes.forEach((t, i) => t.role === 'source' && this.dispensers.set(i, t.contents.slice()));
    this.dragging = false;
    this.pendingDeselect = false;
    this.selected = null;
    this.holding = false;
    this.moves = 0;
    this.extraTubes = 0;
    this.complete = false;
    this.matched.clear();
    this.hinted = null;
    this.firstPourDone = false;
    this.solutionKeys = isDispenserMode(mode) ? new Map() : solutionStateKeys(new GameState(level), level.solution);
    this.scene.buildTubes(this.state.tubes.map((t) => ({ capacity: t.capacity, isTarget: t.role === 'target' })));
    this.state.tubes.forEach((t, i) => {
      if (t.role === 'target' && t.target !== undefined) this.scene.tubes[i].setTargetColor(mixCached(level.targets[t.target].composition).rgb);
    });
    this.syncVisuals();
    this.active = true;
    this.hooks.onStateChanged();
  }

  static labLevel(): LevelDef {
    const tubes = [];
    for (let p = 0; p < PIGMENT_COUNT; p++) {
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
      // Deselect on release unless the press turns into a drag.
      this.pendingDeselect = true;
      return;
    }
    this.tryPour(this.selected, i, this.holdEnabled);
  }

  private tryPour(from: number, to: number, hold: boolean): boolean {
    const err = this.state.canPour(from, to);
    if (err === 'full') {
      this.audio.invalid();
      this.hooks.onInvalid('That container is full.');
      this.shake(to);
      return false;
    }
    if (err) return false;
    this.holding = hold;
    this.beginPour(from, to);
    return true;
  }

  release(): void {
    this.holding = false;
    if (this.pendingDeselect) {
      this.pendingDeselect = false;
      if (this.selected !== null && !this.scene.pour.busy) {
        this.select(null);
        this.audio.deselect();
      }
    }
  }

  // ------------------------------------------------------------ drag to pour
  /** A press that moved: pick the tube up and carry it. Returns false if not draggable. */
  dragStart(i: number): boolean {
    if (!this.active || this.complete || this.scene.pour.busy || i < 0) return false;
    if (this.selected !== i) {
      if (compTotal(this.state.tubes[i].comp) < UNIT) return false;
      this.select(i);
    }
    this.pendingDeselect = false;
    this.dragging = true;
    this.dragIdx = i;
    this.dragOver = -1;
    this.dragDwell = 0;
    this.hasDragPoint = false;
    return true;
  }

  dragMove(clientX: number, clientY: number, over: number): void {
    if (!this.dragging) return;
    const t = this.scene.tubes[this.dragIdx];
    if (!t) return;
    if (this.scene.screenToWorld(clientX, clientY, this.dragPoint)) {
      if (!this.hasDragPoint) {
        // Keep the grab point under the finger instead of snapping the tube's base to it.
        this.dragOffset.copy(t.group.position).sub(this.dragPoint);
        this.dragOffset.y = Math.max(this.dragOffset.y, -t.shape.height * 0.9);
        this.hasDragPoint = true;
      }
    }
    const valid = over >= 0 && over !== this.dragIdx && this.state.canPour(this.dragIdx, over) === null;
    const next = valid ? over : -1;
    if (next !== this.dragOver) {
      this.hover(next);
      this.dragOver = next;
      this.dragDwell = 0;
    }
  }

  /** Released while carrying: pour into the tube underneath, or put it back. */
  dragEnd(over: number): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.hover(-1);
    const from = this.dragIdx;
    this.dragIdx = -1;
    if (this.scene.pour.busy) {
      this.holding = false;
      return;
    }
    if (over >= 0 && over !== from && this.selected === from) {
      if (this.tryPour(from, over, false)) return;
    }
    if (this.selected === from) {
      this.select(null);
      this.audio.setDown();
    }
  }

  /** Bottomless source (Lab / Color the World). */
  isDispenser(i: number): boolean {
    return this.dispensers.has(i);
  }

  /** Refill a lab beaker from a saved recipe (fractions), apportioned exactly in micro-units. */
  fillFromRecipe(i: number, recipe: number[], units: number): boolean {
    if (!isDispenserMode(this.mode) || this.dispensers.has(i) || this.scene.pour.busy) return false;
    const t = this.state.tubes[i];
    if (!t) return false;
    units = Math.min(units, t.capacity);
    const total = units * UNIT;
    const sum = recipe.reduce((a, b) => a + Math.max(0, b), 0);
    if (sum <= 0) return false;
    const raw = recipe.map((f) => (Math.max(0, f) / sum) * total);
    const comp = raw.map(Math.floor);
    let rest = total - comp.reduce((a, b) => a + b, 0);
    const order = raw.map((v, k) => [v - Math.floor(v), k]).sort((a, b) => b[0] - a[0]);
    for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) comp[order[k][1]]++;
    this.snapUndo.push(this.state.serialize());
    t.comp = comp;
    this.syncVisuals();
    this.scene.tubes[i].splash(0.6);
    this.audio.bubbles(4);
    this.hooks.onStateChanged();
    return true;
  }

  get isDragging(): boolean {
    return this.dragging;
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
    this.markValid();
    this.hooks.onSelection(i);
  }

  /** Quietly mark every container the selected tube can pour into. */
  private markValid(): void {
    const sel = this.selected;
    this.scene.tubes.forEach((t, j) => (t.valid = sel !== null && j !== sel && this.state.canPour(sel, j) === null));
  }

  /** Whether tube j can currently receive from the selection (for UI cues). */
  canReceive(j: number): boolean {
    return this.selected !== null && j !== this.selected && !this.scene.pour.busy && this.state.canPour(this.selected, j) === null;
  }

  private shakeT = new Map<number, number>();
  private shake(i: number): void {
    if (this.scene.reducedMotion) return;
    this.shakeT.set(i, 0.35);
  }

  // ------------------------------------------------------------ pouring
  private applyOne(from: number, to: number): PourBeat {
    const color = mixCached(this.state.tubes[from].comp).rgb;
    const snapshot = isDispenserMode(this.mode);
    if (snapshot) this.snapUndo.push(this.state.serialize());
    const rec = this.state.pour(from, to);
    if (snapshot) {
      // Dispensers never run dry.
      const full = this.dispensers.get(from);
      if (full) this.state.tubes[from].comp = full.slice();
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

  private beginPour(from: number, to: number): void {
    const src = this.scene.tubes[from], dst = this.scene.tubes[to];
    src.selected = 0;
    this.selected = null;
    this.pendingDeselect = false;
    this.markValid();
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
        this.audio.setDown();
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
          this.scene.particles.sparkle(top, _spark.set(this.level.targets[s.index].hex), 22);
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
    if (isDispenserMode(this.mode)) {
      const snap = this.snapUndo.pop();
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
    return isDispenserMode(this.mode) ? this.snapUndo.length > 0 : this.undo.canUndo();
  }

  /** Suggests a useful next move. Returns false when no hint could be given. */
  hint(): boolean {
    if (!this.active || this.complete || isDispenserMode(this.mode) || this.scene.pour.busy) return false;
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
    if (!isDispenserMode(this.mode) || this.dispensers.has(i) || this.scene.pour.busy) return;
    if (compTotal(this.state.tubes[i].comp) <= 0) return;
    this.snapUndo.push(this.state.serialize());
    this.state.tubes[i].comp = emptyComp();
    this.syncVisuals();
    this.audio.bubbles(3);
    this.hooks.onStateChanged();
  }

  // ------------------------------------------------------------ per frame
  private update(dt: number): void {
    if (!this.active) return;
    const pair = this.scene.pour.pouringPair;
    if (this.dragging && this.dragOver >= 0 && this.holdEnabled) {
      // Hovering a carried tube over a valid container starts a continuous pour.
      this.dragDwell += dt;
      if (this.dragDwell > 0.28 && this.selected === this.dragIdx) {
        const over = this.dragOver;
        const from = this.dragIdx;
        this.dragging = false;
        this.hover(-1);
        this.tryPour(from, over, true);
        return;
      }
    }
    this.scene.tubes.forEach((t, i) => {
      if (pair && pair[0] === i) return;
      if (this.dragging && i === this.dragIdx && this.hasDragPoint) {
        const k = Math.min(1, dt * 18);
        t.group.position.x += (this.dragPoint.x + this.dragOffset.x - t.group.position.x) * k;
        t.group.position.y += (Math.max(t.home.y, this.dragPoint.y + this.dragOffset.y) - t.group.position.y) * k;
        // Lean slightly in the direction of travel for a sense of weight.
        t.group.rotation.z += (THREE.MathUtils.clamp((t.home.x - t.group.position.x) * 0.08, -0.25, 0.25) - t.group.rotation.z) * k;
        return;
      }
      if (t.group.rotation.z !== 0 && !(pair && pair[0] === i)) t.group.rotation.z *= Math.max(0, 1 - dt * 12);
      const lift = this.selected === i ? 0.32 : 0;
      const targetY = t.home.y + lift;
      t.group.position.x += (t.home.x - t.group.position.x) * Math.min(1, dt * 14);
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
