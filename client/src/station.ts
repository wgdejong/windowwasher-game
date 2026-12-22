// The police station, with a real garage and a barred cell facing the street. Plus text signs for whoever needs them.
import * as THREE from 'three';
import { FACADE_Z, STATION, turn, turnYaw } from '../../shared/street.ts';
import type { Builder } from './world.ts';

export function textPlane(text: string, w: number, h: number, color: string, background: string | null) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round(512 * h / w);
  const g = canvas.getContext('2d')!;
  if (background) { g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height); }
  g.fillStyle = color;
  g.font = `bold ${canvas.height * 0.72}px "Trebuchet MS", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, canvas.height * 0.53, 480);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, transparent: !background, roughness: 0.6 }));
}

/** The opening of the garage and that of the cell, measured along the street. */
const GARAGE_W = 3.6, GARAGE_H = 2.7, CELL_W = 5.2, CELL_H = 3.4;
const front = -FACADE_Z, back = front - STATION.depth, T = 0.25;

/** Everything in the street's own coordinates; the builders are already set to that street. */
export function buildStation(solid: Builder, flat: Builder) {
  const { from, to, h, garage, cell, office } = STATION, WALL = '#e9e6dc', BLUE = '#1c4fb0', depth = STATION.depth;
  const wall = (a0: number, a1: number, y0: number, y1: number, b = front - T / 2, d = T) => solid.box('paint', WALL, a1 - a0, y1 - y0, d, (a0 + a1) / 2, (y0 + y1) / 2, b);
  const midB = (front + back) / 2;

  // Front wall with two holes in it, and the rest of the box.
  const g0 = garage - GARAGE_W / 2, g1 = garage + GARAGE_W / 2, c0 = cell - CELL_W / 2, c1 = cell + CELL_W / 2;
  wall(from, g0, 0, h);
  wall(g0, g1, GARAGE_H, h);
  wall(g1, c0, 0, h);
  wall(c0, c1, CELL_H, h);
  wall(c1, to, 0, h);
  wall(from, to, 0, h, back + T / 2);
  for (const a of [from + T / 2, to - T / 2]) solid.box('paint', WALL, T, h, depth, a, h / 2, midB);
  // Inner walls, so the garage and the cell are separate rooms.
  for (const a of [g1 + 1, c0 - 0.15, c1 + 0.15]) solid.box('paint', '#c9cbc6', 0.2, h, depth - 0.4, a, h / 2, midB);
  solid.box('paint', '#c9cbc6', CELL_W + 0.4, h, 0.2, cell, h / 2, front - CELL_W - 0.25);
  flat.box('paving', '#8f9498', to - from - 0.2, 0.1, depth, (from + to) / 2, -0.035, midB);

  // Roof with a rim, a blue band and a beacon.
  solid.box('matte', '#6d747a', to - from + 0.5, 0.18, depth + 0.5, (from + to) / 2, h + 0.09, midB);
  solid.box('paint', '#f3f1ea', to - from + 0.6, 0.34, 0.16, (from + to) / 2, h + 0.1, front + 0.28);
  solid.box('gloss', BLUE, to - from, 0.42, 0.06, (from + to) / 2, h - 0.42, front + 0.03);
  solid.add('metal', new THREE.CylinderGeometry(0.22, 0.26, 0.16, 20), '#2c3136', office, h + 0.26, front + 0.1);
  solid.add('gloss', new THREE.SphereGeometry(0.22, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.3, 1), '#2f7bff', office, h + 0.33, front + 0.1);
  solid.add('metal', new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8), '#9aa5ad', from + 1.2, h + 1.4, midB);

  // Frame around the garage, and a rim around the cell.
  for (const a of [g0 - 0.06, g1 + 0.06]) solid.box('paint', BLUE, 0.14, GARAGE_H + 0.1, 0.34, a, GARAGE_H / 2, front - 0.06);
  solid.box('paint', BLUE, GARAGE_W + 0.26, 0.14, 0.34, garage, GARAGE_H + 0.05, front - 0.06);
  for (const a of [c0 - 0.06, c1 + 0.06]) solid.box('paint', '#5b646b', 0.14, CELL_H, 0.3, a, CELL_H / 2, front - 0.05);

  // Door and windows of the office.
  const on = (mat: Parameters<Builder['box']>[0], c: string, w: number, hh: number, d: number, a: number, y: number, lift: number) => solid.box(mat, c, w, hh, d, a, y, front + lift);
  on('paint', '#f3f1ea', 2.1, 2.6, 0.1, office, 1.3, 0.04);
  for (const s of [-1, 1]) {
    on('glass', '#4d6c7e', 0.86, 2.2, 0.06, office + s * 0.47, 1.2, 0.08);
    on('metal', '#d3d9dd', 0.05, 0.5, 0.08, office + s * 0.1, 1.15, 0.14);
    on('paint', '#f3f1ea', 2, 1.5, 0.1, office + s * 2.9, 1.95, 0.04);
    on('glass', '#4d6c7e', 1.8, 1.3, 0.06, office + s * 2.9, 1.95, 0.08);
    on('paint', '#f3f1ea', 0.07, 1.3, 0.05, office + s * 2.9, 1.95, 0.12);
    solid.box('paving', '#b9b2a6', 0.9, 0.5, 0.5, office + s * 1.7, 0.25, front + 0.5);
    solid.add('leaf', new THREE.IcosahedronGeometry(0.42, 2), '#4e9a3c', office + s * 1.7, 0.8, front + 0.5);
  }
  flat.box('paving', '#d6cfc2', to - from, 0.2, 2.9, (from + to) / 2, -0.045, front + 1.45);
  flat.box('asphalt', '#8a9097', GARAGE_W, 0.2, 5, garage, -0.035, front + 2.5);
}

/** The signs and the roller door; `open` goes from 0 (closed) to 1. */
export function buildStationSigns(scene: THREE.Scene) {
  const place = (o: THREE.Object3D, a: number, y: number, b: number) => {
    const p = turn(STATION.k, a, b);
    o.position.set(p.x, y, p.z);
    o.rotation.y = turnYaw(STATION.k);
    scene.add(o);
  };
  place(textPlane('POLICE', 3.4, 0.62, '#ffffff', '#1c4fb0'), STATION.office, STATION.h - 0.9, front + 0.09);
  place(textPlane('CELL: do not feed', 2.3, 0.3, '#2b2320', '#f6c945'), STATION.cell, STATION.h - 0.42, front + 0.075);
  const door = new THREE.Group(), slat = new THREE.MeshStandardMaterial({ color: '#c3ccd2', roughness: 0.4, metalness: 0.4 });
  const COUNT = 9, H = GARAGE_H / COUNT;
  const slats = Array.from({ length: COUNT }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(GARAGE_W, H - 0.025, 0.07), slat);
    m.castShadow = true;
    door.add(m);
    return { m, y: (i + 0.5) * H };
  });
  place(door, STATION.garage, 0, front - 0.14);
  return (open: number) => {
    for (const { m, y } of slats) {
      const up = y + open * GARAGE_H;
      m.visible = up < GARAGE_H + H;
      m.position.y = Math.min(up, GARAGE_H - H / 2);
    }
  };
}
