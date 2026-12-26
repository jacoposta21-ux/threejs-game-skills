/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  score: number;
  targetScore: number;
  complete: boolean;
  state: string;
  paused: boolean;
  quality: number;
  size: number;
  surge: number;
  audio: unknown;
  sdk: boolean;
  player: {
    position: { x: number; y: number; z: number };
    speed: number;
  };
  renderer: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
  };
  canvas: {
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dpr: number;
  };
}

interface ThreeGameTestHooks {
  /** Re-seed the game RNG; all gameplay randomness must flow through it. */
  seed(value: number): void | Promise<void>;
  /** Acknowledge after setup/assets are ready; throw for unknown states. */
  setState(name: string): { state: string } | Promise<{ state: string }>;
  /** Stop simulation/state transitions immediately; keep rendering. Await optional synchronization. */
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  /** Stabilize ambient/idle visuals without requiring an unpaused simulation tick. */
  setReducedMotion(enabled: boolean): void | Promise<void>;
  /** Hide debug UI before capturing. */
  hideDebugUi(hidden: boolean): void | Promise<void>;
  /** Play the real simulation forward with the test bot, without waiting for real time. */
  advance(seconds: number, skill?: number): { distance: number; size: number; over: boolean };
  /** Read-only peek at the save, for tests. */
  save(): unknown;
  /** Capture mode for the preview videos: place the run, then advance one frame per call. */
  filmStart(mountain: number, zone: number, offset: number, size: number): void;
  filmFrame(dt: number): void;
  /** Run the real loop at a simulated refresh rate and report where the avalanche got to. */
  runAt(fps: number, seconds: number): { distance: number; size: number; x: number; simTime: number };
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
}
