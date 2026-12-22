import type { Levels } from './gear.ts';
import type { Ladder } from './ladder.ts';
import type { MoveState } from './movement.ts';
import type { Segment, Tool } from './wash.ts';

export const MAX_PLAYERS = 6;
export const MAX_CHAT = 200;
export const COLORS = ['#e8483f', '#2f7fe0', '#34a853', '#f5a623', '#9b59d0', '#ec6fae', '#20b2aa', '#6b4a35'];

export interface PlayerInfo { id: number; name: string; color: number; bot?: boolean; hat?: number }
export const MAX_BOTS = 3;
/** id, x, y, z, yaw, knocked over (0/1), window you are working on (-1 = none), water in the bucket (0..1), ladder you are on (-1 = none), held (see HELD), has a stone (0/1) */
export type SnapPlayer = [number, number, number, number, number, number, number, number, number, number, number];

export interface ScoreRow { name: string; color: number; soap: number; wipe: number; pushes: number }
export interface Award { title: string; name: string; why: string }
/** `money` is what this round earned. */
export interface Result { won: boolean; percent: number; seconds: number; rows: ScoreRow[]; awards: Award[]; money: number }

export type Dirt = 'low' | 'normal' | 'high';
/** `mishaps`: do the bird, the dog, surprises and troublesome residents come by? `bots`: number of computer players. */
export interface Settings { minutes: number; dirt: Dirt; mishaps: boolean; bots: number }

export const LADDER_ACTIONS = ['take', 'drop', 'place', 'climb'] as const;
export type LadderAction = typeof LADDER_ACTIONS[number];

/** Surprises during a round. */
export type EventKind = 'storm' | 'heat' | 'birds' | 'rush';
/** What a resident does: wave, grumble, tip, be angry about a pane, announce that the window will open, and swing it open. */
export type ResidentAct = 'wave' | 'grump' | 'tip' | 'angry' | 'air' | 'bonk';

export type ClientMsg =
  | { t: 'hello'; key: string; color: number }
  | { t: 'in'; s: number; x: number; z: number; r: 0 | 1; j: 0 | 1 }
  | { t: 'push' }
  | { t: 'use' } // fill the bucket, or start a round at the van
  | { t: 'wash'; w: number } // take a window, or -1 to stop
  | { t: 'wipe'; n: number; w: number; tool: Tool; seg: Segment }
  | { t: 'ladder'; a: LadderAction }
  | { t: 'emote'; e: number }
  | { t: 'stone'; yaw: number; pitch: number } // pick up or throw a stone
  | { t: 'sponge'; yaw: number; pitch: number }
  | { t: 'buy'; item: string } // only at the van
  | { t: 'hat'; hat: number } // put on, and buy first if you do not own it yet
  | { t: 'chat'; m: string };

/** Position and rotation. */
export type Spot = [x: number, y: number, z: number, yaw: number];

export type ServerMsg =
  | { t: 'welcome'; you: number; players: PlayerInfo[] }
  | { t: 'snap'; time: number; ack: number; me: MoveState; water: number; wash: number; stone: boolean; p: SnapPlayer[]; dog: Spot | null; car: [x: number, z: number, yaw: number] | null; cop: Spot | null }
  | { t: 'join'; p: PlayerInfo }
  | { t: 'leave'; id: number; name: string }
  | { t: 'chat'; id: number; m: string }
  | { t: 'push'; by: number; hit: number[] }
  /** Full state of the round; `cells` is a string of digits per window, empty if the window does not take part. */
  | { t: 'round'; event: 'sync' | 'begin' | 'end'; playing: boolean; endsAt: number; work: number; cells: string[]; result: Result | null }
  | { t: 'wipe'; by: number; n: number; w: number; tool: Tool; seg: Segment; max: number; wide: number }
  | { t: 'ladders'; l: Ladder[] }
  | { t: 'nowipe'; n: number }
  | { t: 'emote'; id: number; e: number }
  | { t: 'throw'; by: number; from: [number, number, number]; yaw: number; pitch: number; sponge: boolean }
  /** A sponge hits something alive: player `id`, or 0 for the dog or the officer. */
  | { t: 'splat'; by: number; id: number; at: [number, number, number] }
  /** A sponge wets a spot on a window. */
  | { t: 'soak'; by: number; w: number; u: number; v: number }
  /** The suds on this window have dried up. */
  | { t: 'dry'; w: number }
  /** The company's cash and gear; `owned` are your own hats. */
  | { t: 'shop'; money: number; levels: Levels }
  | { t: 'hats'; owned: number[] }
  | { t: 'hat'; id: number; hat: number }
  | { t: 'event'; e: 'sync' | 'begin' | 'end' | 'won' | 'lost'; kind: EventKind | null; until: number; house: number }
  /** `n` picks what they say. */
  | { t: 'resident'; w: number; e: ResidentAct; n: number }
  /** All broken panes, with the position of the hole. */
  | { t: 'broken'; l: [w: number, u: number, v: number][] }
  | { t: 'police'; e: 'come' | 'arrest' | 'drive' | 'free'; id: number }
  /** `left` is the number of seconds of the sentence. */
  | { t: 'police'; e: 'jail'; id: number; left: number }
  /** A bird lands above a clean window; it strikes at time `at`, unless someone chases it away. */
  | { t: 'bird'; w: number; u: number; at: number }
  | { t: 'poop'; w: number; u: number }
  | { t: 'shoo'; by: number }
  /** The dog is coming, knocks over `id`, or is chased away by `id`. */
  | { t: 'dog'; e: 'come' | 'hit' | 'away'; id: number }
  | { t: 'clean'; w: number; by: number };

/** Close codes after which the client does not reconnect by itself. */
export const CLOSE = { badKey: 4001, full: 4002, kicked: 4003, replaced: 4004, abuse: 4005 } as const;
