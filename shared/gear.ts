// The shop at the van: gear for the whole company, and hats for yourself. Prices are whole euros from the shared cash.

export interface Upgrade { id: 'squeegee' | 'bucket' | 'shoes' | 'ladder'; name: string; text: string[]; prices: number[] }
export const UPGRADES: Upgrade[] = [
  { id: 'squeegee', name: 'Wider sponge and squeegee', text: ['30% wider strokes', '60% wider strokes'], prices: [200, 500] },
  { id: 'bucket', name: 'Bigger bucket', text: ['One and a half times as much water', 'Twice as much water'], prices: [150, 400] },
  { id: 'shoes', name: 'Fast shoes', text: ['Walk 10% faster', 'Walk 20% faster'], prices: [250, 600] },
  { id: 'ladder', name: 'Extra ladder', text: ['One more ladder', 'Two more ladders'], prices: [300, 700] },
];
export type Levels = Record<Upgrade['id'], number>;
export const NO_GEAR: Levels = { squeegee: 0, bucket: 0, shoes: 0, ladder: 0 };

/** Do not change the order: the number is stored on disk. Number 0 is the ordinary cap. */
export const HATS = [
  { name: 'Ordinary cap', price: 0 },
  { name: 'Straw hat', price: 60 },
  { name: 'Top hat', price: 100 },
  { name: 'Rubber duck', price: 150 },
  { name: 'Propeller cap', price: 200 },
  { name: 'Traffic cone', price: 120 },
  { name: 'Crown', price: 500 },
] as const;

export const TOOL_WIDER = [1, 1.3, 1.6], BUCKET_BIGGER = [1, 1.5, 2], SHOES_FASTER = [1, 1.1, 1.2];

/** What a job pays. */
export const PAY = { ground: 10, upper: 15, double: 1.5, won: 50, rush: 75, tip: 5, glass: -25 } as const;
