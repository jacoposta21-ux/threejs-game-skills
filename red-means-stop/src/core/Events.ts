type Handler<T> = (payload: T) => void;

/** Minimal typed event bus. Simulation emits; audio, VFX, UI and scoring listen. */
export class Emitter<M extends Record<string, unknown>> {
  private handlers: { [K in keyof M]?: Handler<M[K]>[] } = {};
  on<K extends keyof M>(type: K, fn: Handler<M[K]>): () => void {
    (this.handlers[type] ??= []).push(fn);
    return () => this.off(type, fn);
  }
  off<K extends keyof M>(type: K, fn: Handler<M[K]>): void {
    const list = this.handlers[type];
    if (list) this.handlers[type] = list.filter((h) => h !== fn);
  }
  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const list = this.handlers[type];
    if (list) for (const h of list) h(payload);
  }
  clear(): void { this.handlers = {}; }
}
