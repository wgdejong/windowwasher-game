import type { Levels } from './gear.ts';
import type { Ladder } from './ladder.ts';
import type { MoveState } from './movement.ts';
import type { Segment, Tool } from './wash.ts';

export const MAX_PLAYERS = 6;
export const MAX_CHAT = 200;
export const COLORS = ['#e8483f', '#2f7fe0', '#34a853', '#f5a623', '#9b59d0', '#ec6fae', '#20b2aa', '#6b4a35'];

export interface PlayerInfo { id: number; name: string; color: number; bot?: boolean; hat?: number }
export const MAX_BOTS = 3;
/** id, x, y, z, yaw, ligt omver (0/1), raam waaraan je werkt (-1 = geen), water in de emmer (0..1), ladder waar je op staat (-1 = geen), vastgehouden (zie HELD), heeft een steen (0/1) */
export type SnapPlayer = [number, number, number, number, number, number, number, number, number, number, number];

export interface ScoreRow { name: string; color: number; soap: number; wipe: number; pushes: number }
export interface Award { title: string; name: string; why: string }
/** `money` is wat deze ronde heeft opgeleverd. */
export interface Result { won: boolean; percent: number; seconds: number; rows: ScoreRow[]; awards: Award[]; money: number }

export type Dirt = 'weinig' | 'normaal' | 'veel';
/** `mishaps`: komen de vogel, de hond, verrassingen en lastige bewoners langs? `bots`: aantal computerspelers. */
export interface Settings { minutes: number; dirt: Dirt; mishaps: boolean; bots: number }

export const LADDER_ACTIONS = ['take', 'drop', 'place', 'climb'] as const;
export type LadderAction = typeof LADDER_ACTIONS[number];

/** Verrassingen tijdens een ronde. */
export type EventKind = 'storm' | 'hitte' | 'vogels' | 'spoed';
/** Wat een bewoner doet: zwaaien, mopperen, fooi geven, boos zijn om een ruit, aankondigen dat het raam opengaat, en het openzwaaien zelf. */
export type ResidentAct = 'wave' | 'grump' | 'tip' | 'angry' | 'air' | 'bonk';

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
  | { t: 'sponge'; yaw: number; pitch: number }
  | { t: 'buy'; item: string } // alleen bij de bus
  | { t: 'hat'; hat: number } // opzetten, en eerst kopen als je hem nog niet hebt
  | { t: 'chat'; m: string };

/** Plek en draaiing. */
export type Spot = [x: number, y: number, z: number, yaw: number];

export type ServerMsg =
  | { t: 'welcome'; you: number; players: PlayerInfo[] }
  | { t: 'snap'; time: number; ack: number; me: MoveState; water: number; wash: number; stone: boolean; p: SnapPlayer[]; dog: Spot | null; car: [x: number, z: number, yaw: number] | null; cop: Spot | null }
  | { t: 'join'; p: PlayerInfo }
  | { t: 'leave'; id: number; name: string }
  | { t: 'chat'; id: number; m: string }
  | { t: 'push'; by: number; hit: number[] }
  /** Volledige stand van de ronde; `cells` is per raam een reeks cijfers, leeg als het raam niet meedoet. */
  | { t: 'round'; event: 'sync' | 'begin' | 'end'; playing: boolean; endsAt: number; work: number; cells: string[]; result: Result | null }
  | { t: 'wipe'; by: number; n: number; w: number; tool: Tool; seg: Segment; max: number; wide: number }
  | { t: 'ladders'; l: Ladder[] }
  | { t: 'nowipe'; n: number }
  | { t: 'emote'; id: number; e: number }
  | { t: 'throw'; by: number; from: [number, number, number]; yaw: number; pitch: number; sponge: boolean }
  /** Een spons raakt iets levends: speler `id`, of 0 voor de hond of de agent. */
  | { t: 'splat'; by: number; id: number; at: [number, number, number] }
  /** Een spons maakt een plek op een raam nat. */
  | { t: 'soak'; by: number; w: number; u: number; v: number }
  /** Het sop op dit raam is opgedroogd. */
  | { t: 'dry'; w: number }
  /** Kas en spullen van het bedrijf; `owned` zijn je eigen hoeden. */
  | { t: 'shop'; money: number; levels: Levels }
  | { t: 'hats'; owned: number[] }
  | { t: 'hat'; id: number; hat: number }
  | { t: 'event'; e: 'sync' | 'begin' | 'end' | 'won' | 'lost'; kind: EventKind | null; until: number; house: number }
  /** `n` kiest wat hij zegt. */
  | { t: 'resident'; w: number; e: ResidentAct; n: number }
  /** Alle kapotte ruiten, met de plek van het gat. */
  | { t: 'broken'; l: [w: number, u: number, v: number][] }
  | { t: 'police'; e: 'come' | 'arrest' | 'drive' | 'free'; id: number }
  /** `left` is het aantal seconden straf. */
  | { t: 'police'; e: 'jail'; id: number; left: number }
  /** Een vogel landt boven een schoon raam; op tijd `at` is het raak, tenzij iemand hem wegjaagt. */
  | { t: 'bird'; w: number; u: number; at: number }
  | { t: 'poop'; w: number; u: number }
  | { t: 'shoo'; by: number }
  /** De hond komt eraan, loopt `id` omver, of wordt door `id` weggejaagd. */
  | { t: 'dog'; e: 'come' | 'hit' | 'away'; id: number }
  | { t: 'clean'; w: number; by: number };

/** Sluitcodes waarna de client niet vanzelf opnieuw verbindt. */
export const CLOSE = { badKey: 4001, full: 4002, kicked: 4003, replaced: 4004, abuse: 4005 } as const;
