import type { Ladder } from './ladder.ts';
import type { MoveState } from './movement.ts';
import type { Segment, Tool } from './wash.ts';

export const MAX_PLAYERS = 6;
export const MAX_CHAT = 200;
export const COLORS = ['#e8483f', '#2f7fe0', '#34a853', '#f5a623', '#9b59d0', '#ec6fae', '#20b2aa', '#6b4a35'];

export interface PlayerInfo { id: number; name: string; color: number; bot?: boolean }
export const MAX_BOTS = 3;
/** id, x, y, z, yaw, ligt omver (0/1), raam waaraan je werkt (-1 = geen), water in de emmer (0..1), ladder waar je op staat (-1 = geen), vastgehouden (zie HELD), heeft een steen (0/1) */
export type SnapPlayer = [number, number, number, number, number, number, number, number, number, number, number];

export interface ScoreRow { name: string; color: number; soap: number; wipe: number; pushes: number }
export interface Result { won: boolean; percent: number; seconds: number; rows: ScoreRow[] }

export type Dirt = 'weinig' | 'normaal' | 'veel';
/** `mishaps`: komen de vogel en de hond langs? `bots`: aantal computerspelers. */
export interface Settings { minutes: number; dirt: Dirt; mishaps: boolean; bots: number }

export const LADDER_ACTIONS = ['take', 'drop', 'place', 'climb'] as const;
export type LadderAction = typeof LADDER_ACTIONS[number];

export type ClientMsg =
  | { t: 'hello'; key: string; color: number }
  | { t: 'in'; s: number; x: number; z: number; r: 0 | 1; j: 0 | 1 }
  | { t: 'push' }
  | { t: 'use' } // emmer vullen, of bij de bus een ronde starten
  | { t: 'wash'; w: number } // raam pakken, of -1 om te stoppen
  | { t: 'wipe'; n: number; w: number; tool: Tool; seg: Segment }
  | { t: 'ladder'; a: LadderAction }
  | { t: 'emote'; e: number }
  | { t: 'stone'; yaw: number; pitch: number } // steen pakken of gooien
  | { t: 'chat'; m: string };

/** Plek en draaiing. */
export type Spot = [x: number, y: number, z: number, yaw: number];

export type ServerMsg =
  | { t: 'welcome'; you: number; players: PlayerInfo[] }
  | { t: 'snap'; time: number; ack: number; me: MoveState; water: number; wash: number; stone: boolean; p: SnapPlayer[]; dog: Spot | null; car: [x: number, dir: number] | null; cop: Spot | null }
  | { t: 'join'; p: PlayerInfo }
  | { t: 'leave'; id: number; name: string }
  | { t: 'chat'; id: number; m: string }
  | { t: 'push'; by: number; hit: number[] }
  /** Volledige stand van de ronde; `cells` is per raam een reeks cijfers, leeg als het raam niet meedoet. */
  | { t: 'round'; event: 'sync' | 'begin' | 'end'; playing: boolean; endsAt: number; work: number; cells: string[]; result: Result | null }
  | { t: 'wipe'; by: number; n: number; w: number; tool: Tool; seg: Segment; max: number }
  | { t: 'ladders'; l: Ladder[] }
  | { t: 'nowipe'; n: number }
  | { t: 'emote'; id: number; e: number }
  | { t: 'throw'; by: number; from: [number, number, number]; yaw: number; pitch: number }
  /** Alle kapotte ruiten, met de plek van het gat. */
  | { t: 'broken'; l: [w: number, u: number, v: number][] }
  | { t: 'police'; e: 'come' | 'arrest' | 'drive' | 'jail' | 'free'; id: number }
  /** Een vogel landt boven een schoon raam; op tijd `at` is het raak, tenzij iemand hem wegjaagt. */
  | { t: 'bird'; w: number; u: number; at: number }
  | { t: 'poop'; w: number; u: number }
  | { t: 'shoo'; by: number }
  /** De hond komt eraan, loopt `id` omver, of wordt door `id` weggejaagd. */
  | { t: 'dog'; e: 'come' | 'hit' | 'away'; id: number }
  | { t: 'clean'; w: number; by: number };

/** Sluitcodes waarna de client niet vanzelf opnieuw verbindt. */
export const CLOSE = { badKey: 4001, full: 4002, kicked: 4003, replaced: 4004, abuse: 4005 } as const;
