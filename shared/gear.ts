// De winkel bij de bus: spullen voor het hele bedrijf, en hoeden voor jezelf. Prijzen zijn hele euro's uit de gezamenlijke kas.

export interface Upgrade { id: 'trekker' | 'emmer' | 'schoenen' | 'ladder'; name: string; text: string[]; prices: number[] }
export const UPGRADES: Upgrade[] = [
  { id: 'trekker', name: 'Bredere spons en trekker', text: ['30% breder vegen', '60% breder vegen'], prices: [200, 500] },
  { id: 'emmer', name: 'Grotere emmer', text: ['Anderhalf keer zoveel water', 'Twee keer zoveel water'], prices: [150, 400] },
  { id: 'schoenen', name: 'Snelle schoenen', text: ['10% sneller lopen', '20% sneller lopen'], prices: [250, 600] },
  { id: 'ladder', name: 'Extra ladder', text: ['Eén ladder erbij', 'Twee ladders erbij'], prices: [300, 700] },
];
export type Levels = Record<Upgrade['id'], number>;
export const NO_GEAR: Levels = { trekker: 0, emmer: 0, schoenen: 0, ladder: 0 };

/** Volgorde niet veranderen: op de schijf staat het nummer. Nummer 0 is de gewone pet. */
export const HATS = [
  { name: 'Gewone pet', price: 0 },
  { name: 'Strohoed', price: 60 },
  { name: 'Hoge hoed', price: 100 },
  { name: 'Badeend', price: 150 },
  { name: 'Propellerpet', price: 200 },
  { name: 'Verkeerskegel', price: 120 },
  { name: 'Kroon', price: 500 },
] as const;

export const TOOL_WIDER = [1, 1.3, 1.6], BUCKET_BIGGER = [1, 1.5, 2], SHOES_FASTER = [1, 1.1, 1.2];

/** Wat een klus oplevert. */
export const PAY = { ground: 10, upper: 15, double: 1.5, won: 50, rush: 75, tip: 5, glass: -25 } as const;
