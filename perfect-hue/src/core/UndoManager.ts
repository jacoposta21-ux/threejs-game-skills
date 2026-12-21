import type { GameState, PourRecord } from './GameState';

/** Stack of exact pour records. Undo restores integer compositions bit-for-bit. */
export class UndoManager {
  private stack: PourRecord[] = [];

  push(r: PourRecord): void {
    this.stack.push(r);
  }
  get size(): number {
    return this.stack.length;
  }
  canUndo(): boolean {
    return this.stack.length > 0;
  }
  undo(state: GameState): PourRecord | null {
    const r = this.stack.pop();
    if (!r) return null;
    state.undoPour(r);
    return r;
  }
  clear(): void {
    this.stack.length = 0;
  }
  records(): readonly PourRecord[] {
    return this.stack;
  }
}
