// Map in the top left: the loop, who is where and which houses still have dirty windows. Up is the direction you face at the start.
import { COLORS } from '../../shared/protocol.ts';
import { buildings, CENTER, EDGE, fountain, houses, HALF, ROAD_Z, STATION, turn, van } from '../../shared/street.ts';

const canvas = document.getElementById('map') as HTMLCanvasElement, SIZE = 170, RATIO = 2, SCALE = SIZE / (EDGE * 2 + 4);
canvas.width = canvas.height = SIZE * RATIO;
const g = canvas.getContext('2d')!;
g.scale(RATIO, RATIO);
const px = (x: number) => SIZE / 2 - (x - CENTER.x) * SCALE, pz = (z: number) => SIZE / 2 - (z - CENTER.z) * SCALE;

function box(minX: number, maxX: number, minZ: number, maxZ: number, color: string) {
  g.fillStyle = color;
  g.fillRect(px(maxX), pz(maxZ), (maxX - minX) * SCALE, (maxZ - minZ) * SCALE);
}
function dot(x: number, z: number, r: number, color: string) {
  g.beginPath();
  g.arc(px(x), pz(z), r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = '#ffffff';
  g.stroke();
}

export interface MapPlayer { x: number; z: number; yaw: number; color: number; me: boolean }

/** `dirty` holds the house numbers (from 0) that still need work, `rush` the house of the rush job. */
export function drawMap(players: MapPlayer[], dirty: Set<number>, rush: number, police: { x: number; z: number } | null, blink: boolean) {
  g.clearRect(0, 0, SIZE, SIZE);
  box(CENTER.x - EDGE, CENTER.x + EDGE, CENTER.z - EDGE, CENTER.z + EDGE, '#6fae4a');
  const out = HALF + ROAD_Z, inn = HALF - ROAD_Z;
  box(-out, out, HALF - out, HALF + out, '#5a626b');
  box(-inn, inn, HALF - inn, HALF + inn, '#6fae4a');
  for (const h of houses) {
    const p = turn(h.k, h.a, h.side * 12.5), color = h.id === rush && blink ? '#ff3b2f' : dirty.has(h.id) ? '#ffb52e' : '#e8e2d6';
    const half = 2.7, deep = 3.6, along = h.k % 2 === 0;
    box(p.x - (along ? half : deep), p.x + (along ? half : deep), p.z - (along ? deep : half), p.z + (along ? deep : half), color);
  }
  const s = buildings.at(-1)!, mid = turn(STATION.k, (STATION.from + STATION.to) / 2, -12.5);
  box(s.minX, s.maxX, s.minZ, s.maxZ, '#1c4fb0');
  g.fillStyle = '#ffffff';
  g.font = 'bold 13px "Trebuchet MS", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('P', px(mid.x), pz(mid.z));
  g.fillStyle = '#7fd0f5';
  g.beginPath();
  g.arc(px(fountain.x), pz(fountain.z), 3.5, 0, Math.PI * 2);
  g.fill();
  box(van.x - 2.8, van.x + 2.8, van.z - 1.4, van.z + 1.4, '#ffffff');
  if (police) dot(police.x, police.z, 3.5, blink ? '#2a6bff' : '#ff3b2f');
  for (const p of players) if (!p.me) dot(p.x, p.z, 3.5, COLORS[p.color]!);
  for (const p of players) {
    if (!p.me) continue;
    // Arrow in the walking direction.
    g.save();
    g.translate(px(p.x), pz(p.z));
    g.rotate(-p.yaw);
    g.beginPath();
    g.moveTo(0, -7.5); g.lineTo(5.5, 5.5); g.lineTo(0, 2.5); g.lineTo(-5.5, 5.5);
    g.closePath();
    g.fillStyle = COLORS[p.color]!;
    g.fill();
    g.lineWidth = 1.8;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.restore();
  }
}
