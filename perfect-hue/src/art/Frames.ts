/** Picture frames for the museum: collected by painting, never lost, never needed. */
export interface FrameGoal {
  days: number;
  paintings: number;
  moods: number;
}
export interface FrameDef {
  id: string;
  name: string;
  need: Partial<FrameGoal>;
}

export const FRAMES: readonly FrameDef[] = [
  { id: 'oak', name: 'Oak', need: {} },
  { id: 'gilded', name: 'Gilded', need: { days: 2 } },
  { id: 'sage', name: 'Sage', need: { paintings: 3 } },
  { id: 'ivory', name: 'Ivory', need: { moods: 3 } },
  { id: 'walnut', name: 'Walnut', need: { days: 4 } },
  { id: 'cobalt', name: 'Cobalt', need: { paintings: 8 } },
  { id: 'rose', name: 'Rose', need: { days: 7 } },
  { id: 'ebony', name: 'Ebony', need: { moods: 6 } },
  { id: 'crimson', name: 'Crimson', need: { paintings: 20 } },
];

export const frameById = (id: string): FrameDef | undefined => FRAMES.find((f) => f.id === id);
const KEYS = ['days', 'paintings', 'moods'] as const;
const WORDS: Record<(typeof KEYS)[number], [string, string]> = {
  days: ['more day of painting', 'more days of painting'],
  paintings: ['more painting', 'more paintings'],
  moods: ['more mood', 'more moods'],
};

export function frameOpen(f: FrameDef, have: FrameGoal): boolean {
  return KEYS.every((k) => have[k] >= (f.need[k] ?? 0));
}
export function openFrames(have: FrameGoal): FrameDef[] {
  return FRAMES.filter((f) => frameOpen(f, have));
}
/** "2 more paintings", or '' when the frame is already open. */
export function frameLeft(f: FrameDef, have: FrameGoal): string {
  return KEYS.flatMap((k) => {
    const n = (f.need[k] ?? 0) - have[k];
    return n > 0 ? [`${n} ${WORDS[k][n === 1 ? 0 : 1]}`] : [];
  }).join(' and ');
}
/** The closed frame the player is nearest to. */
export function nextFrame(have: FrameGoal): FrameDef | null {
  const left = (f: FrameDef) => KEYS.reduce((s, k) => s + Math.max(0, (f.need[k] ?? 0) - have[k]) / Math.max(1, f.need[k] ?? 1), 0);
  return FRAMES.filter((f) => !frameOpen(f, have)).sort((a, b) => left(a) - left(b))[0] ?? null;
}
