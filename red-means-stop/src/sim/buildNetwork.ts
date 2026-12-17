import type { LevelDef } from '../game/levels';
import { Network } from './Network';
import { installSignals, type SignalController } from './Signals';

export function buildNetwork(level: Pick<LevelDef, 'junctions' | 'roads' | 'scramble'>): { net: Network; signals: SignalController[] } {
  const net = new Network(level.junctions, level.roads);
  const signals: SignalController[] = [];
  for (const j of net.junctions.values()) {
    const c = installSignals(j, level.scramble?.includes(j.id) ?? false);
    if (c) signals.push(c);
  }
  return { net, signals };
}
