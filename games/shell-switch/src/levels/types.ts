import type { Game } from '../game/Game';
import type { AreaCtx } from '../world/World';
import type { HostKind } from '../characters/Archetypes';
import type { Npc } from '../characters/Npc';
import type { MusicTrack, AreaId as AmbId } from '../audio/AudioSystem';

export type Target = { npc: string } | { obj: string } | { pos: [number, number, number] };

export interface LevelStep {
  text: string;
  done: (g: Game) => boolean;
  target?: Target;
  /** Hosts that can do this step (drives the "needs X" helper). */
  hosts?: HostKind[];
  /** Escalating hints: auto-revealed at 40 / 90 / 150 seconds, or on request. */
  hints: string[];
  progress?: (g: Game) => string | null;
}

export interface Mood {
  sky: [string, string, string];
  fog: string;
  fogNear: number;
  fogFar: number;
  hemi: [string, string, number];
  sun: [string, number];
  /** Sun direction offset from the player. */
  sunDir?: [number, number, number];
  night?: boolean;
  /** Extra point lights (lamps, spotlights). */
  lights?: { x: number; y: number; z: number; color: string; intensity: number; distance: number }[];
}

export interface LevelTip {
  id: string;
  when: (g: Game) => boolean;
  done: (g: Game, t: number) => boolean;
  text: (g: Game) => string;
}

export interface Solution {
  id: string;
  /** Short name shown on the results screen once found ("The Ticket Inspector"). */
  name: string;
  /** Flag set when this route was used. */
  flag: string;
  /** Cryptic teaser shown while undiscovered. */
  teaser: string;
}

export interface LevelDef {
  id: string;
  num: number;
  name: string;
  tagline: string;
  /** One-line story setup shown on the level card and at the start. */
  story: string;
  color: string;
  /** Map node position in percent of the map image [x, y]. */
  map: [number, number];
  music: MusicTrack;
  amb: AmbId;
  mood: Mood;
  /** Walkable bounds [minX, maxX, minZ, maxZ]. */
  bounds: [number, number, number, number];
  /** Ground paint for the level (tile colour by position). */
  ground: (x: number, z: number) => string;
  spawn: [number, number, number];
  build(ctx: AreaCtx): void;
  steps: LevelStep[];
  /** Respawn points: the last one whose step index has been reached is used. */
  checkpoints: { step: number; pos: [number, number, number] }[];
  solutions: Solution[];
  secretHint: string;
  /** Hosts you can meet here (level card faces). */
  hosts: HostKind[];
  /** Hosts that must stay out of reach of Chaos-mode style "possess anyone" — unused for now. */
  rules?(g: Game, dt: number): void;
  onFlag?(g: Game, name: string): void;
  talk?: Record<string, (g: Game, npc: Npc) => void>;
  tips?: LevelTip[];
  /** Camera framing for the title/map backdrop. */
  showcase?: { pos: [number, number, number]; look: [number, number, number] };
  /** Finale: picking up the part does not end the level (the saucer launch does). */
  finale?: boolean;
  /** Called once after everything is built (post-build wiring). */
  ready?(g: Game): void;
}
