/// <reference types="vite/client" />
interface ThreeGameDiagnostics {
  frame: number; elapsed: number; score: number; targetScore: number; complete: boolean; phase: string; time: number; level: number; eaten: number; airborne: boolean;
  player: { position: { x: number; y: number; z: number }; speed: number };
  renderer: { calls: number; triangles: number; geometries: number; textures: number };
  canvas: { clientWidth: number; clientHeight: number; width: number; height: number; dpr: number };
}
interface ThreeGameTestHooks {
  seed(value: number): void; setState(name: string): { state: string }; setPausedForScreenshot(paused: boolean): void; setReducedMotion(enabled: boolean): void; hideDebugUi(hidden: boolean): void;
  simulate(runs: number, skill: number): Array<Record<string, unknown>>; game: unknown;
}
interface Window { __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics; __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks }
declare module '@fontsource/lilita-one/files/*.woff2' { const u: string; export default u; }
