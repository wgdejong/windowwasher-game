// De indeling van de straat. Server (botsingen) en client (tekenen) gebruiken dezelfde gegevens.
// De straat loopt langs de x-as; huizen staan aan beide kanten met de gevel naar z = 0.

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number }
export interface WindowSpec { id: string; u: number; y: number; w: number; h: number }
export interface House { id: number; side: 1 | -1; x: number; variant: number; windows: WindowSpec[] }
export type PropKind = 'car' | 'van' | 'tree' | 'lamp' | 'bin' | 'hedge';
export interface Prop { kind: PropKind; x: number; z: number; variant: number }

export const HOUSE_W = 6;
export const HOUSE_D = 8;
export const HOUSE_H = 6;
export const HOUSES_PER_BLOCK = 5;
export const FACADE_Z = 8.5;
export const ROAD_Z = 3.5;
export const SIDEWALK_Z = 5.6;
export const BLOCK_STARTS = [-34, 4];
export const BOUNDS = { x: 39, z: 16.3 };

export const houses: House[] = [];
for (const side of [1, -1] as const) {
  for (const start of BLOCK_STARTS) {
    for (let i = 0; i < HOUSES_PER_BLOCK; i++) {
      const id = houses.length;
      houses.push({
        id, side, x: start + HOUSE_W / 2 + i * HOUSE_W, variant: (id * 7 + 3) % 5,
        windows: [
          { id: `${id}-woonkamer`, u: -1.2, y: 1.55, w: 2.4, h: 1.5 },
          { id: `${id}-slaapkamer`, u: -1.5, y: 4.3, w: 1.6, h: 1.3 },
          { id: `${id}-logeerkamer`, u: 1.5, y: 4.3, w: 1.6, h: 1.3 },
        ],
      });
    }
  }
}

export const HEDGE = { w: 0.4, d: FACADE_Z - SIDEWALK_Z, h: 0.8 };

export const props: Prop[] = [
  { kind: 'van', x: 0, z: -2.3, variant: 0 },
  ...[-29, -17, 11, 24].map((x, i): Prop => ({ kind: 'car', x, z: 2.4, variant: i })),
  ...[-23, -10, 17, 31].map((x, i): Prop => ({ kind: 'car', x, z: -2.4, variant: i + 2 })),
  ...[-31, -19, -7, 7, 19, 31].flatMap((x, i): Prop[] => [
    { kind: 'tree', x, z: 4.5, variant: i },
    { kind: 'lamp', x: x + 6, z: -4.5, variant: 0 },
  ]),
];
for (const h of houses) {
  // Heg tussen de voortuinen; de laatste van een blok krijgt er ook een aan de andere kant.
  const z = h.side * (SIDEWALK_Z + HEDGE.d / 2);
  props.push({ kind: 'hedge', x: h.x - HOUSE_W / 2, z, variant: 0 });
  if (h.id % HOUSES_PER_BLOCK === HOUSES_PER_BLOCK - 1) props.push({ kind: 'hedge', x: h.x + HOUSE_W / 2, z, variant: 0 });
  if (h.id % 3 === 0) props.push({ kind: 'bin', x: h.x + 2.4, z: h.side * 6.2, variant: h.id % 2 });
}

/** Volledige breedte (x), diepte (z) en hoogte waar je tegenaan loopt. */
const SIZE: Record<PropKind, [number, number, number]> = {
  car: [4, 1.8, 1.35], van: [5, 2, 2.3], tree: [0.5, 0.5, 6], lamp: [0.25, 0.25, 6],
  bin: [0.6, 0.6, 1], hedge: [HEDGE.w, HEDGE.d, HEDGE.h],
};

export const colliders: Box[] = [
  ...[1, -1].flatMap((side) => BLOCK_STARTS.map((minX): Box => ({
    minX, maxX: minX + HOUSE_W * HOUSES_PER_BLOCK,
    // Achter ruim voorbij de rand van de wereld, anders duwt een botsing je daarheen en zet de rand je terug in de muur.
    minZ: side > 0 ? FACADE_Z : -FACADE_Z - HOUSE_D - 10,
    maxZ: side > 0 ? FACADE_Z + HOUSE_D + 10 : -FACADE_Z,
    h: 20,
  }))),
  ...props.map((p): Box => {
    const [w, d, h] = SIZE[p.kind];
    return { minX: p.x - w / 2, maxX: p.x + w / 2, minZ: p.z - d / 2, maxZ: p.z + d / 2, h };
  }),
];

export function spawnPoint(slot: number) {
  // Tussen de bus en een geparkeerde auto, zodat de camera achter je vrij zicht heeft.
  return { x: -7.3 + slot * 0.85, z: 1.2 };
}

// ---------- Ramen om te zemen en plekken met water ----------

/** Eén vakje vuil is 10 bij 10 cm. */
export const CELL = 0.1;
export interface Pane { index: number; x: number; y: number; w: number; h: number; side: 1 | -1; ground: boolean; cols: number; rows: number }

export const panes: Pane[] = houses.flatMap((h) => h.windows.map((w) => ({ h, w }))).map(({ h, w }, index) => ({
  index, x: h.x + w.u, y: w.y, w: w.w, h: w.h, side: h.side, ground: w.y < 2.5,
  cols: Math.round(w.w / CELL), rows: Math.round(w.h / CELL),
}));

/** Buitenkranen aan de gevel van elk tweede huis, tussen raam en voordeur. */
export const taps = houses.filter((h) => h.id % 2 === 1).map((h) => ({ x: h.x + 0.6, z: h.side * FACADE_Z, side: h.side }));

/**
 * Het raam waar je voor staat, als je er met je spons bij kunt.
 * De server geeft `slack` mee, omdat hij je laatste stappen soms nog niet heeft verwerkt.
 */
export function paneAt(x: number, y: number, z: number, slack = 0): Pane | undefined {
  if (y > 0.5) return undefined;
  return panes.find((p) => p.ground && p.side * z > FACADE_Z - 1.8 - slack && p.side * z < FACADE_Z && Math.abs(x - p.x) < p.w / 2 + 0.3 + slack);
}

export function waterAt(x: number, z: number, slack = 0): 'van' | 'tap' | null {
  const dx = Math.max(0, Math.abs(x - props[0]!.x) - 2.5), dz = Math.max(0, Math.abs(z - props[0]!.z) - 1);
  if (Math.hypot(dx, dz) < 1.5 + slack) return 'van';
  return taps.some((t) => Math.hypot(x - t.x, z - t.z) < 1.5 + slack) ? 'tap' : null;
}
