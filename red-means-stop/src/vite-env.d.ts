/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  renderer: { calls: number; triangles: number; geometries: number; textures: number };
  frame: number;
  fps: number;
  frameMs: number;
  simMs: number;
  dpr: number;
  vehicles: number;
  peds: number;
  state: string;
  physics: 'rapier' | 'simple';
}

interface ThreeGameTestHooks {
  states: string[];
  setState(name: string): Promise<{ state: string }>;
  setPausedForScreenshot(paused: boolean): void;
  setReducedMotion(reduced: boolean): void;
  hideDebugUi(): void;
  seed(n: number): void;
  heads(): { x: number; y: number; on: boolean; state: string; queue: number; junction: string }[];
  session(): { time: number; delivered: number; switched: number; tutorialStep: number; state: string; speed: number; paused: boolean; ui: string } | null;
  bench(n: number, seconds?: number, levelId?: number): Promise<Record<string, number>>;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
}
