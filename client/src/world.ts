// Tekent de straat, de lucht, de zon en de vogels. Alles wordt in code gemaakt.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CENTER, EDGE, FACADE_Z, HALF, HEDGE, HOUSE_D, HOUSE_H, HOUSE_W, houses, props, ROAD_Z, rows, SIDEWALK_Z, STATION, STREETS, taps, turn, van, type Prop,
} from '../../shared/street.ts';
import type { EventKind } from '../../shared/protocol.ts';
import { createMaterials, type Materials } from './materials.ts';
import { stonePiles } from '../../shared/stone.ts';
import { buildStation } from './station.ts';
import type { Level } from './view.ts';

type Mat = keyof Materials;

/** Draait iets uit straat `k` naar zijn plek in de wereld. */
const turned = (k: number) => new THREE.Matrix4().makeTranslation(CENTER.x, 0, CENTER.z)
  .multiply(new THREE.Matrix4().makeRotationY(k * Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-CENTER.x, 0, -CENTER.z));

/** Verzamelt losse vormen per materiaal en voegt ze samen, zodat tekenen snel blijft. Met een straat erbij draait hij alles mee. */
export class Builder {
  private parts = new Map<Mat, THREE.BufferGeometry[]>();
  private at: THREE.Matrix4 | null;
  constructor(street = 0) { this.at = street ? turned(street) : null; }

  add(mat: Mat, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rotY = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    if (this.at) g.applyMatrix4(this.at);
    const pos = g.attributes.position!, nor = g.attributes.normal!, n = pos.count;
    const c = new THREE.Color(color), colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (mat !== 'room') {
      // Textuur in meters op de wereld geplakt, per driehoek vanuit de richting waar die naartoe kijkt.
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const t = i - i % 3, nx = Math.abs(nor.getX(t)), ny = Math.abs(nor.getY(t)), nz = Math.abs(nor.getZ(t));
        uv[i * 2] = nx > ny && nx > nz ? pos.getZ(i) : pos.getX(i);
        uv[i * 2 + 1] = ny >= nx && ny >= nz ? pos.getZ(i) : pos.getY(i);
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const list = this.parts.get(mat);
    if (list) list.push(g); else this.parts.set(mat, [g]);
  }
  box(mat: Mat, color: THREE.ColorRepresentation, w: number, h: number, d: number, x: number, y: number, z: number) {
    this.add(mat, new THREE.BoxGeometry(w, h, d), color, x, y, z);
  }
  round(mat: Mat, color: THREE.ColorRepresentation, w: number, h: number, d: number, r: number, x: number, y: number, z: number) {
    this.add(mat, new RoundedBoxGeometry(w, h, d, 3, r), color, x, y, z);
  }
  meshes(materials: Materials, cast: boolean) {
    return [...this.parts].map(([mat, list]) => {
      const m = new THREE.Mesh(mergeGeometries(list), materials[mat]);
      m.castShadow = cast;
      m.receiveShadow = true;
      return m;
    });
  }
}

/** Vaste "willekeur", zodat de straat er bij iedereen hetzelfde uitziet. */
const noise = (i: number) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
let seed = 1;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Losse blaadjes op een oppervlak. De belichting volgt de vorm eronder, dat oogt zacht en vol. */
class Leaves {
  private at: THREE.Matrix4 | null;
  constructor(street = 0) { this.at = street ? turned(street) : null; }
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private static a = new THREE.Vector3();
  private static b = new THREE.Vector3();
  private static f = new THREE.Vector3();

  leaf(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, color: THREE.Color, shade: number) {
    const { a, b, f } = Leaves;
    f.set(nx + (rnd() - 0.5) * 1.3, ny + (rnd() - 0.5) * 1.3, nz + (rnd() - 0.5) * 1.3).normalize();
    a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(f).normalize().multiplyScalar(size);
    b.crossVectors(f, a).multiplyScalar(0.55);
    const k = shade * (0.82 + rnd() * 0.36), warm = rnd() * 0.12;
    for (const [s, t] of [[1, 0], [0, 1], [-1, 0], [1, 0], [-1, 0], [0, -1]] as const) {
      this.pos.push(x + a.x * s + b.x * t, y + a.y * s + b.y * t, z + a.z * s + b.z * t);
      this.nor.push(nx, ny, nz);
      this.col.push(color.r * k + warm * 0.4, color.g * k + warm * 0.25, color.b * k);
    }
  }
  ball(x: number, y: number, z: number, r: number, count: number, size: number, color: THREE.Color) {
    for (let i = 0; i < count; i++) {
      const ny = rnd() * 1.75 - 0.75, a = rnd() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - ny * ny)), nx = Math.cos(a) * s, nz = Math.sin(a) * s, q = r * (0.93 + rnd() * 0.16);
      this.leaf(x + nx * q, y + ny * q, z + nz * q, nx, ny, nz, size * (0.7 + rnd() * 0.6), color, 0.78 + ny * 0.25);
    }
  }
  /** Bovenkant en zijkanten van een heg. */
  hedge(x: number, z: number, w: number, h: number, d: number, perM2: number, size: number, color: THREE.Color) {
    for (const [area, nx, ny, nz] of [[w * d, 0, 1, 0], [h * d, 1, 0, 0], [h * d, -1, 0, 0], [w * h, 0, 0, 1], [w * h, 0, 0, -1]] as const) {
      for (let i = 0; i < area * perM2; i++) {
        const px = nx ? nx * w / 2 : (rnd() - 0.5) * w, py = ny ? h : rnd() * h, pz = nz ? nz * d / 2 : (rnd() - 0.5) * d;
        this.leaf(x + px, py, z + pz, nx, ny + 0.25, nz, size * (0.7 + rnd() * 0.6), color, 0.62 + py / h * 0.4);
      }
    }
  }
  mesh(material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.at) g.applyMatrix4(this.at);
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}

const bright = (c: string, k: number) => new THREE.Color(c).multiplyScalar(k);
const BRICK = ['#b4563c', '#c27848', '#95463a', '#cf9d6c', '#a65c44'].map((c) => bright(c, 2));
const DOOR = ['#1f5f8b', '#2e7d4f', '#c23b32', '#e0a526', '#5b3f8c'];
const PAINT = ['#d8402f', '#2f7fc4', '#f2b93a', '#cfd5da', '#3f9a5f', '#8560bd', '#f6f7f8'];
/** Wit, alleen voor de politieauto. */
const POLICE_PAINT = 6;
const LEAF = ['#4e9a3c', '#6bb043', '#3d8a45'].map((c) => new THREE.Color(c));
const PETAL = ['#ffffff', '#f9c62e', '#ee63a8', '#ea4335'];
const WHITE = '#e6e2d8', ZINC = '#9aa5ad';

function buildHouses(k: number, solid: Builder, flat: Builder) {
  for (const row of rows) {
    if (row.k !== k) continue;
    const { side, a: start } = row, len = HOUSE_W * row.count, mid = start + len / 2, z = side * (FACADE_Z + HOUSE_D / 2);
    const prism = (half: number, top: number, depth: number) => new THREE.ExtrudeGeometry(
      new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, top)]), { depth, bevelEnabled: false });
    solid.add('roof', prism(HOUSE_D / 2 + 0.35, 2.7, len + 0.4), bright('#b04a36', 1.5), start - 0.2, HOUSE_H, z, Math.PI / 2);
    // Gemetselde topgevels, net iets buiten het dak.
    solid.add('brick', prism(HOUSE_D / 2 - 0.1, 2.32, len + 0.44), BRICK[0]!, start - 0.22, HOUSE_H, z, Math.PI / 2);
    solid.add('matte', new THREE.CylinderGeometry(0.13, 0.13, len + 0.5, 12).rotateZ(Math.PI / 2), '#8f3c2e', mid, HOUSE_H + 2.68, z);
    solid.box('paint', WHITE, len + 0.4, 0.24, 0.3, mid, HOUSE_H - 0.04, side * (FACADE_Z - 0.15));
    solid.add('metal', new THREE.CylinderGeometry(0.1, 0.1, len + 0.5, 12).rotateZ(Math.PI / 2), ZINC, mid, HOUSE_H + 0.04, side * (FACADE_Z - 0.4));
    for (const x of [start + 0.14, start + len - 0.14]) solid.add('metal', new THREE.CylinderGeometry(0.05, 0.05, HOUSE_H, 10), ZINC, x, HOUSE_H / 2, side * (FACADE_Z - 0.08));
  }

  for (const house of houses) {
    if (house.k !== k) continue;
    const h = { ...house, x: house.a }; // hier telt alleen de plek in de eigen straat
    const s = h.side, front = s * FACADE_Z, out = -s, dx = h.x + 1.8;
    const on = (mat: Mat, c: THREE.ColorRepresentation, w: number, hh: number, d: number, x: number, y: number, lift: number) => solid.box(mat, c, w, hh, d, x, y, front + out * lift);
    solid.box('brick', BRICK[h.variant]!, HOUSE_W, HOUSE_H, HOUSE_D, h.x, HOUSE_H / 2, s * (FACADE_Z + HOUSE_D / 2));
    on('paving', bright('#9b938a', 1.3), HOUSE_W, 0.4, 0.06, h.x, 0.2, 0.03);
    on('matte', '#ddd6c8', HOUSE_W, 0.12, 0.05, h.x, 2.95, 0.025);
    // De achterkant kijkt uit op de binnentuin.
    if (s > 0) {
      const back = FACADE_Z + HOUSE_D;
      for (const [u, y, w, hh] of [[-1.4, 4.3, 1.4, 1.2], [1.4, 4.3, 1.4, 1.2], [-1, 1.2, 2.6, 2.1]] as const) {
        solid.box('paint', WHITE, w + 0.22, hh + 0.22, 0.1, h.x + u, y, back + 0.03);
        solid.box('glass', '#4d6c7e', w, hh, 0.06, h.x + u, y, back + 0.07);
        solid.box('paint', WHITE, 0.07, hh, 0.05, h.x + u, y, back + 0.1);
      }
    }
    // Schoorsteen met potten
    const cz = s * (FACADE_Z + HOUSE_D / 2);
    solid.box('brick', BRICK[(h.variant + 2) % 5]!, 0.7, 1.4, 0.7, h.x + 2.2, HOUSE_H + 2.6, cz);
    solid.box('matte', '#cfc8ba', 0.82, 0.1, 0.82, h.x + 2.2, HOUSE_H + 3.32, cz);
    for (const o of [-0.16, 0.16]) solid.add('matte', new THREE.CylinderGeometry(0.09, 0.12, 0.3, 12), '#b5603f', h.x + 2.2 + o, HOUSE_H + 3.5, cz);

    // Voordeur: kozijn, panelen, ruitje, brievenbus, klink en stoep
    on('paint', WHITE, 1.28, 2.42, 0.12, dx, 1.21, 0.06);
    const door = DOOR[(h.id * 3) % DOOR.length]!;
    on('gloss', door, 1, 2.2, 0.06, dx, 1.12, 0.12);
    for (const o of [-0.23, 0.23]) on('gloss', bright(door, 0.8), 0.34, 0.8, 0.03, dx + o, 0.6, 0.155);
    on('paint', WHITE, 0.74, 0.62, 0.03, dx, 1.78, 0.15);
    on('glass', '#7fa9bd', 0.64, 0.52, 0.03, dx, 1.78, 0.162);
    on('metal', '#e2bd55', 0.3, 0.07, 0.03, dx, 1.2, 0.165);
    solid.add('metal', new THREE.SphereGeometry(0.05, 14, 10), '#e2bd55', dx - 0.4, 1.1, front + out * 0.2);
    solid.box('paving', bright('#b9b2a6', 1.2), 1.4, 0.12, 0.5, dx, 0.03, front + out * 0.25);
    // Buitenlampje
    on('metal', '#2c3136', 0.12, 0.24, 0.14, dx - 0.85, 2.05, 0.07);
    on('gloss', '#fff1c0', 0.09, 0.14, 0.1, dx - 0.85, 2.03, 0.12);

    h.windows.forEach((w, i) => {
      const x = h.x + w.u, room = new THREE.PlaneGeometry(w.w, w.h), uv = room.attributes.uv!, v = (h.id * 5 + i * 3) % 4;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + v % 2) / 2, (uv.getY(k) + (v > 1 ? 0 : 1)) / 2);
      solid.add('room', room, '#ffffff', x, w.y, front + out * 0.1, s > 0 ? Math.PI : 0);
      for (const o of [-1, 1]) {
        on('paint', WHITE, 0.12, w.h + 0.24, 0.17, x + o * (w.w / 2 + 0.06), w.y, 0.085);
        on('paint', WHITE, w.w + 0.24, 0.12, 0.17, x, w.y + o * (w.h / 2 + 0.06), 0.085);
      }
      on('paint', WHITE, 0.07, w.h, 0.04, x, w.y, 0.115);
      on('paving', bright('#d8d2c5', 1.2), w.w + 0.4, 0.09, 0.28, x, w.y - w.h / 2 - 0.15, 0.13);
      // Rollaag boven het raam
      on('matte', '#d9d1c2', w.w + 0.36, 0.2, 0.05, x, w.y + w.h / 2 + 0.22, 0.025);
    });

    flat.box('paving', bright('#c4ad95', 1.25), 1.2, 0.2, FACADE_Z - SIDEWALK_Z, dx, -0.04, s * (SIDEWALK_Z + FACADE_Z) / 2);
    for (let i = 0; i < 9; i++) {
      const n = h.id * 10 + i * 1.37, x = h.x - 2.5 + noise(n) * 3.2, z = s * (6.1 + noise(n + 0.5) * 1.9), y = 0.28 + noise(n + 3) * 0.14, c = PETAL[Math.floor(noise(n + 7) * 4)]!;
      solid.add('leaf', new THREE.CylinderGeometry(0.012, 0.018, y, 6), '#4c8f3d', x, y / 2, z);
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2;
        solid.add('matte', new THREE.SphereGeometry(0.048, 8, 6).scale(1, 0.45, 1), c, x + Math.cos(a) * 0.065, y + 0.015, z + Math.sin(a) * 0.065);
      }
      solid.add('matte', new THREE.SphereGeometry(0.042, 8, 6), c === PETAL[1] ? '#8a4b1f' : '#f5b921', x, y + 0.025, z);
    }
  }
}

function buildVehicle(b: Builder, p: Prop) {
  const wheels = (r: number, dx: number, dz: number) => {
    for (const a of [-1, 1]) for (const s of [-1, 1]) {
      const x = p.x + a * dx, z = p.z + s * dz;
      b.add('matte', new THREE.TorusGeometry(r * 0.72, r * 0.28, 12, 24), '#24262a', x, r, z);
      b.add('metal', new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.14, 20).rotateX(Math.PI / 2), '#c4ccd2', x, r, z);
      b.add('metal', new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.18, 12).rotateX(Math.PI / 2), '#7d868d', x, r, z);
    }
  };
  /** Zijaanzicht met ronde randen, uitgetrokken over de breedte. */
  const side = (mat: Mat, color: THREE.ColorRepresentation, width: number, bevel: number, points: [number, number][]) => {
    const shape = new THREE.Shape();
    shape.moveTo(...points[0]!);
    shape.splineThru(points.slice(1).concat([points[0]!]).map(([x, y]) => new THREE.Vector2(x, y)));
    b.add(mat, new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 4, steps: 1 }), color, p.x, 0, p.z - width / 2 + bevel);
  };
  const paint = PAINT[p.variant % PAINT.length]!;
  const light = (color: string, x: number, y: number, dz: number, w: number) => {
    for (const s of [-1, 1]) b.round('gloss', color, 0.08, 0.15, w, 0.03, p.x + x, y, p.z + s * dz);
  };

  if (p.kind === 'car') {
    side('gloss', paint, 1.72, 0.09, [[-1.9, 0.3], [-1.92, 0.7], [-1.75, 0.86], [-0.6, 0.9], [0.8, 0.88], [1.6, 0.76], [1.88, 0.6], [1.88, 0.3], [0, 0.26]]);
    side('glass', '#33444f', 1.5, 0.12, [[-1.35, 0.84], [-1.08, 1.2], [-0.6, 1.27], [0.15, 1.25], [0.5, 1.12], [0.85, 0.84]]);
    b.round('gloss', paint, 1.35, 0.09, 1.36, 0.04, p.x - 0.42, 1.36, p.z);
    for (const s of [-1, 1]) {
      b.box('gloss', paint, 0.09, 0.46, 0.05, p.x - 0.3, 1.1, p.z + s * 0.75);
      b.box('metal', '#d3d9dd', 0.18, 0.035, 0.03, p.x - 0.5, 0.78, p.z + s * 0.87);
      b.round('gloss', paint, 0.16, 0.12, 0.16, 0.04, p.x + 0.62, 0.95, p.z + s * 0.86);
    }
    light('#fff6d8', 1.95, 0.64, 0.58, 0.32);
    light('#d62f2a', -1.97, 0.7, 0.62, 0.26);
    b.box('matte', '#f4c22b', 0.03, 0.11, 0.5, p.x + 1.98, 0.42, p.z);
    b.box('matte', '#f4c22b', 0.03, 0.11, 0.5, p.x - 1.99, 0.46, p.z);
    for (const a of [-1.25, 1.25]) for (const s of [-1, 1]) b.add('matte', new THREE.CylinderGeometry(0.4, 0.4, 0.04, 24).rotateX(Math.PI / 2), '#17191c', p.x + a, 0.36, p.z + s * 0.86);
    wheels(0.33, 1.25, 0.84);
    return;
  }

  // De bus van het glazenwassersbedrijf, met een spons op het dak.
  b.round('gloss', '#e4e8ea', 3.75, 1.85, 2, 0.14, p.x - 0.62, 1.3, p.z);
  side('gloss', '#e4e8ea', 1.96, 0.1, [[0.9, 0.42], [0.9, 1.95], [1.35, 1.98], [2.0, 1.25], [2.4, 1.05], [2.42, 0.5], [1.6, 0.4]]);
  side('glass', '#33444f', 2.02, 0.06, [[1.3, 1.3], [1.3, 1.8], [1.48, 1.78], [1.88, 1.3], [1.6, 1.26]]);
  b.add('glass', new THREE.PlaneGeometry(1.6, 0.86).rotateY(Math.PI / 2).rotateZ(0.72), '#33444f', p.x + 1.83, 1.64, p.z);
  for (const s of [-1, 1]) {
    b.box('gloss', '#2f9fe0', 3.6, 0.22, 0.02, p.x - 0.62, 0.72, p.z + s * 1.0);
    b.round('matte', '#22282e', 0.14, 0.26, 0.2, 0.05, p.x + 1.75, 1.35, p.z + s * 1.12);
  }
  b.round('matte', '#3a4047', 0.14, 0.2, 1.9, 0.05, p.x + 2.46, 0.5, p.z);
  b.box('matte', '#f4c22b', 0.03, 0.11, 0.5, p.x + 2.54, 0.52, p.z);
  light('#fff6d8', 2.44, 0.84, 0.72, 0.34);
  light('#d62f2a', -2.5, 0.95, 0.85, 0.16);
  for (const x of [-1.4, 0]) b.box('metal', '#8b959c', 0.06, 0.1, 1.8, p.x + x, 2.26, p.z);
  b.round('matte', '#f8cf45', 1.5, 0.46, 0.9, 0.1, p.x - 0.7, 2.53, p.z);
  b.round('matte', '#3f9a5f', 1.5, 0.16, 0.9, 0.06, p.x - 0.7, 2.8, p.z);
  wheels(0.4, 1.6, 0.93);
}

/** Opschrift op beide zijkanten van de bus. */
function buildSigns() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center';
  c.fillStyle = '#1f6fae';
  c.font = '800 118px "Trebuchet MS", sans-serif';
  c.fillText('Windowwasher', 512, 120, 980);
  c.fillStyle = '#3f9a5f';
  c.font = 'italic 600 58px "Trebuchet MS", sans-serif';
  c.fillText('streeploos of gratis nat', 512, 205, 980);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.3, depthWrite: false });
  return [1, -1].map((s) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.78), material);
    m.position.set(van.x - 0.7, 1.5, van.z + s * 1.012);
    if (s < 0) m.rotation.y = Math.PI;
    return m;
  });
}

function buildTree(p: Prop, solid: Builder, materials: Materials) {
  seed = p.variant * 991 + 7;
  const bark = bright('#8a6346', 1.4);
  solid.add('wood', new THREE.CylinderGeometry(0.11, 0.2, 3, 12), bark, p.a, 1.5, p.b);
  solid.add('wood', new THREE.CylinderGeometry(0.19, 0.34, 0.25, 12), bark, p.a, 0.12, p.b);
  solid.box('matte', '#6b4f3a', 1.1, 0.04, 1.1, p.a, 0.045, p.b);
  // De kruin is een los object, zodat hij verborgen kan worden als hij het zicht op een klimmer blokkeert.
  const crown = new THREE.Group(), core = new Builder(), leaves = new Leaves();
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + p.variant, far = i === 0 ? 0 : 0.62, r = i === 0 ? 1.05 : 0.62 + rnd() * 0.25, c = LEAF[(p.variant + i) % 3]!;
    const x = Math.cos(a) * far, y = i === 0 ? 0.35 : -0.55 + i * 0.3, z = Math.sin(a) * far;
    core.add('leaf', new THREE.IcosahedronGeometry(r * 0.94, 3), c.clone().multiplyScalar(0.5), x, y, z);
    leaves.ball(x, y, z, r, Math.round(430 * r * r), 0.14, c);
  }
  crown.add(...core.meshes(materials, true), leaves.mesh(materials.leaf));
  crown.position.set(p.x, 3.7, p.z);
  return crown;
}

/** Alles van één straat, in de eigen richting van die straat; de bouwers draaien het op zijn plek. */
function buildOneStreet(k: number, materials: Materials) {
  const solid = new Builder(k), flat = new Builder(k), green = new Leaves(k), crowns: THREE.Group[] = [];

  // De stukken grijpen als een molentje in elkaar, zodat ze samen het rondje vullen zonder te overlappen.
  const strip = (mat: Mat, c: THREE.ColorRepresentation, a0: number, a1: number, h: number, w: number, y: number, b: number) => flat.box(mat, c, a1 - a0, h, w, (a0 + a1) / 2, y, b);
  const R = HALF + ROAD_Z, r = HALF - ROAD_Z, W = SIDEWALK_Z - ROAD_Z, mid = (ROAD_Z + SIDEWALK_Z) / 2, stone = bright('#c9c2b6', 1.35);
  strip('asphalt', bright('#666c74', 1.25), -R, r, 0.2, ROAD_Z * 2, -0.08, 0);
  strip('paving', stone, -R - W, R, 0.2, W, -0.05, -mid);
  strip('paving', stone, -r, r - W, 0.2, W, -0.05, mid);
  for (const [half, b] of [[R, -ROAD_Z], [r, ROAD_Z]] as const) {
    flat.round('matte', '#d9d5cb', half * 2, 0.2, 0.2, 0.03, 0, -0.035, b);
    strip('matte', '#8b8f93', -half + (b > 0 ? 0 : 0.24), half - (b > 0 ? 0 : 0.24), 0.2, 0.28, -0.076, b - Math.sign(b) * 0.24);
  }
  for (let a = -20; a <= 20; a += 4) flat.box('matte', '#d9d9d2', 1.8, 0.2, 0.14, a, -0.074, 0);
  for (const [a, b] of [[-12, 1.2], [8, -1.3]] as const) flat.add('metal', new THREE.CylinderGeometry(0.36, 0.36, 0.02, 28), '#5a6167', a, 0.025, b);

  buildHouses(k, solid, flat);
  if (k === STATION.k) buildStation(solid, flat);

  for (const t of taps) {
    if (t.k !== k) continue;
    const out = -t.side, x = t.a, z = t.side * FACADE_Z;
    solid.add('metal', new THREE.CylinderGeometry(0.035, 0.035, 0.9, 12), '#c9744a', x, 0.45, z + out * 0.07);
    solid.add('metal', new THREE.CylinderGeometry(0.045, 0.045, 0.28, 12).rotateX(Math.PI / 2), '#e0ad4b', x, 0.88, z + out * 0.17);
    solid.add('metal', new THREE.CylinderGeometry(0.03, 0.04, 0.12, 12), '#e0ad4b', x, 0.82, z + out * 0.29);
    solid.add('gloss', new THREE.TorusGeometry(0.09, 0.025, 10, 20).rotateX(Math.PI / 2), '#2f9fe0', x, 0.98, z + out * 0.17);
    // Blauw bordje met een witte druppel, zodat je de kraan vanaf de straat ziet.
    solid.round('paint', '#ffffff', 0.5, 0.5, 0.04, 0.02, x, 1.5, z + out * 0.03);
    solid.round('paint', '#1f78d1', 0.44, 0.44, 0.04, 0.02, x, 1.5, z + out * 0.045);
    solid.add('paint', new THREE.SphereGeometry(0.1, 20, 12).scale(1, 1, 0.2), '#ffffff', x, 1.45, z + out * 0.07);
    solid.add('paint', new THREE.ConeGeometry(0.088, 0.19, 20).scale(1, 1, 0.2), '#ffffff', x, 1.59, z + out * 0.07);
    solid.round('paving', bright('#8d979e', 1.3), 0.46, 0.1, 0.46, 0.03, x, 0.06, z + out * 0.32);
  }

  seed = 42 + k;
  for (const p of props) {
    if (p.k !== k) continue;
    const { a, b } = p, out = Math.sign(b);
    if (p.kind === 'car' || p.kind === 'van') buildVehicle(solid, { ...p, x: a, z: b });
    else if (p.kind === 'tree') crowns.push(buildTree(p, solid, materials));
    else if (p.kind === 'lamp') {
      solid.add('metal', new THREE.CylinderGeometry(0.05, 0.08, 4.5, 14), '#4c5963', a, 2.25, b);
      solid.add('metal', new THREE.CylinderGeometry(0.11, 0.13, 0.5, 14), '#3d4850', a, 0.25, b);
      solid.add('metal', new THREE.TorusGeometry(0.45, 0.035, 8, 20, Math.PI / 2).rotateY(-out * Math.PI / 2), '#4c5963', a, 4.48, b - out * 0.45);
      solid.round('metal', '#3d4850', 0.28, 0.12, 0.62, 0.05, a, 4.94, b - out * 0.7);
      solid.round('gloss', '#fff3c4', 0.2, 0.06, 0.48, 0.03, a, 4.87, b - out * 0.7);
    } else if (p.kind === 'bin') {
      const c = p.variant ? '#4d5560' : '#2f7d4a';
      solid.round('paint', c, 0.54, 0.86, 0.54, 0.06, a, 0.52, b);
      solid.round('paint', bright(c, 0.7), 0.6, 0.1, 0.64, 0.04, a, 0.99, b);
      solid.box('matte', '#23272b', 0.46, 0.05, 0.06, a, 0.93, b + out * 0.32);
      for (const o of [-0.22, 0.22]) solid.add('matte', new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16).rotateZ(Math.PI / 2), '#1f2226', a + o, 0.1, b + out * 0.24);
    } else if (p.kind === 'bench') {
      for (const o of [-0.15, 0.02, 0.19]) solid.box('wood', bright('#b9834d', 1.3), 1.8, 0.05, 0.14, a, 0.46, b + o);
      for (const y of [0.68, 0.86]) solid.box('wood', bright('#b9834d', 1.3), 1.8, 0.13, 0.05, a, y, b - 0.27);
      for (const o of [-0.75, 0.75]) { solid.box('metal', '#3d4850', 0.06, 0.46, 0.44, a + o, 0.23, b); solid.box('metal', '#3d4850', 0.06, 0.55, 0.05, a + o, 0.68, b - 0.24); }
    } else if (p.kind === 'fountain') buildFountain(solid, flat, a, b);
    else {
      solid.box('leaf', bright('#3f8038', 0.5), HEDGE.w - 0.06, HEDGE.h - 0.04, HEDGE.d - 0.06, a, HEDGE.h / 2 - 0.02, b);
      green.hedge(a, b, HEDGE.w, HEDGE.h, HEDGE.d, 110, 0.07, LEAF[0]!);
    }
  }

  // Rand van de speelwereld: een schutting achter de steeg en hagen om de plantsoentjes in de hoeken.
  const edge = HALF - EDGE - 0.45, corner = EDGE + 0.8;
  solid.box('wood', bright('#c08d58', 1.3), 6, 1.8, 0.08, 0, 0.95, edge);
  solid.box('wood', bright('#a9773f', 1.3), 6, 0.08, 0.18, 0, 1.88, edge);
  for (const s of [1, -1]) {
    const w = corner - HALF, m = s * (corner + HALF) / 2;
    solid.box('leaf', bright('#3f8040', 0.5), w - 0.06, 1.66, 0.74, m, 0.83, edge);
    green.hedge(m, edge, w, 1.7, 0.8, 45, 0.11, LEAF[2]!);
    // Struiken waar de hond uit komt.
    for (const [a, b, q] of [[s * (HALF + 13.2), -15.6, 0.8], [s * (HALF + 11.8), -15.9, 0.6]] as const) {
      solid.add('leaf', new THREE.IcosahedronGeometry(q * 0.94, 3), bright('#3f8038', 0.5), a, q * 0.5, b);
      green.ball(a, q * 0.5, b, q, 260, 0.13, LEAF[1]!);
    }
  }
  return { objects: [...solid.meshes(materials, true), ...flat.meshes(materials, false), green.mesh(materials.leaf)], crowns };
}

/** Bakje met een beeld in het midden: een reuzenspons waar water uit komt. */
function buildFountain(solid: Builder, flat: Builder, x: number, z: number) {
  const ring = (r0: number, r1: number, h: number) => new THREE.LatheGeometry([new THREE.Vector2(r0, 0), new THREE.Vector2(r0, h), new THREE.Vector2(r1, h), new THREE.Vector2(r1, 0)].reverse(), 40);
  flat.add('paving', new THREE.CylinderGeometry(3.3, 3.3, 0.1, 48), bright('#d2c6b4', 1.3), x, -0.02, z);
  solid.add('paving', ring(1.32, 1.65, 0.55), bright('#c4beb2', 1.4), x, 0, z);
  solid.add('glass', new THREE.CylinderGeometry(1.33, 1.33, 0.06, 40), '#6fc3e6', x, 0.38, z);
  solid.add('paving', new THREE.CylinderGeometry(0.28, 0.42, 1.1, 20), bright('#c4beb2', 1.4), x, 0.55, z);
  solid.round('matte', '#f8cf45', 0.95, 0.42, 0.6, 0.1, x, 1.32, z);
  solid.round('matte', '#3f9a5f', 0.95, 0.14, 0.6, 0.05, x, 1.58, z);
}

/** Huisnummers op één gezamenlijk plaatje. */
function buildNumbers() {
  const COLS = 8, ROWS = Math.ceil(houses.length / COLS), S = 64, canvas = document.createElement('canvas');
  canvas.width = COLS * S;
  canvas.height = ROWS * S;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#1b4e8c';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#ffffff';
  c.font = 'bold 38px "Trebuchet MS", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const parts = houses.map((h) => {
    const i = h.id % COLS, j = Math.floor(h.id / COLS);
    c.fillText(String(h.id + 1), (i + 0.5) * S, (j + 0.54) * S);
    const g = new THREE.PlaneGeometry(0.34, 0.34), uv = g.attributes.uv!;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i + uv.getX(k)) / COLS, 1 - (j + 1 - uv.getY(k)) / ROWS);
    const p = turn(h.k, h.a + 1.8 + 0.92, h.side * (FACADE_Z - 0.05));
    return g.rotateY(h.yaw + Math.PI).translate(p.x, 1.62, p.z);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map, roughness: 0.4 }));
}

function buildStreet(materials: Materials) {
  const solid = new Builder(), flat = new Builder(), green = new Leaves(), streets = STREETS.map((k) => buildOneStreet(k, materials));
  flat.box('grass', bright('#79bd48', 1.15), 320, 0.2, 320, CENTER.x, -0.1, CENTER.z);

  seed = 7;
  for (const s of stonePiles) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, d = i < 6 ? 0.34 : 0.12, r = 0.13 + rnd() * 0.09;
      solid.add('matte', new THREE.DodecahedronGeometry(r).scale(1.15, 0.85, 1), bright('#98938a', 0.8 + rnd() * 0.5), s.x + Math.cos(a) * d, i < 6 ? r * 0.7 : 0.3 + r * 0.5, s.z + Math.sin(a) * d);
    }
  }
  for (let i = 0; i < 52; i++) {
    const a = (i / 52) * Math.PI * 2, r = 70 + noise(i) * 28, size = 2.8 + noise(i + 50) * 2.8, c = LEAF[i % 3]!;
    for (let k = 0; k < 3; k++) {
      const q = size * (1 - k * 0.2), x = CENTER.x + Math.cos(a) * r + (noise(i + k * 9) - 0.5) * size * 1.3, z = CENTER.z + Math.sin(a) * r + (noise(i + k * 5 + 3) - 0.5) * size * 1.3, y = size * (0.6 + k * 0.45);
      solid.add('leaf', new THREE.IcosahedronGeometry(q * 0.95, 2), c.clone().multiplyScalar(0.55), x, y, z);
      green.ball(x, y, z, q, 130, 0.48, c);
    }
  }
  return {
    objects: [...solid.meshes(materials, true), ...flat.meshes(materials, false), green.mesh(materials.leaf), ...streets.flatMap((s) => [...s.objects, ...s.crowns]), ...buildSigns(), buildNumbers()],
    crowns: streets.flatMap((s) => s.crowns),
  };
}

/** Grassprieten in de tuinen en steegjes, die meewaaien in de wind. */
function buildGrass(time: { value: number }) {
  const MAX = 21000, up: number[] = [], pos: number[] = [];
  // Elk vlak twee keer, met beide kijkrichtingen: zo blijft de belichting aan de achterkant gelijk aan die van de grond.
  const w = 0.014, quad: [number, number, number][] = [[-w, 0, 0], [w, 0, 0], [w * 0.7, 0.55, 0.12], [-w * 0.7, 0.55, 0.12], [0, 1, 0.4]];
  for (const tri of [[0, 1, 2], [0, 2, 3], [3, 2, 4]]) for (const order of [tri, [...tri].reverse()]) for (const i of order) { pos.push(...quad[i]!); up.push(0, 1, 0); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = `uniform float time;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.z += position.y * position.y * 0.35 * (0.4 + sin(time * 1.7 + instanceMatrix[3].x * 0.55 + instanceMatrix[3].z * 0.8));`);
  };
  const o = new THREE.Object3D(), c = new THREE.Color();
  /** Waar gras groeit, in straatmaten: van a tot a, van b tot b, en hoe vaak. */
  const lawns: [number, number, number, number][] = [
    [-3, 3, -16.2, -5.7], [27.2, 43, -16, -5.7], [5.6, 10.4, 5.7, 16.6], [10.6, 18.4, 5.7, 8.4], [-10.4, 10.4, 16.7, HALF],
  ];
  const meshes = STREETS.map((k) => {
    const mesh = new THREE.InstancedMesh(g, material, MAX), here = houses.filter((h) => h.k === k);
    seed = 99 + k;
    for (let i = 0; i < MAX;) {
      let a: number, b: number;
      if (rnd() < 0.55) {
        const h = here[Math.floor(rnd() * here.length)]!, u = (rnd() - 0.5) * 5.6;
        if (u > 1.14 && u < 2.46) continue; // tuinpad
        a = h.a + u;
        b = h.side * (SIDEWALK_Z + 0.03 + rnd() * (FACADE_Z - SIDEWALK_Z - 0.1));
      } else {
        const [a0, a1, b0, b1] = lawns[[0, 1, 1, 2, 3, 4, 4][Math.floor(rnd() * 7)]!]!;
        a = a0 + rnd() * (a1 - a0);
        b = b0 + rnd() * (b1 - b0);
        // De binnentuin is een kwart per straat, met een pleintje om de fontein.
        if (b > 16.6 && (Math.abs(a) > HALF - b || Math.hypot(a, HALF - b) < 3.3)) continue;
      }
      const h = 0.07 + rnd() * 0.11, p = turn(k, a, b);
      o.position.set(p.x, 0, p.z);
      o.rotation.y = rnd() * Math.PI * 2;
      o.scale.set(1, h, h);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i++, c.setHSL(0.25 + rnd() * 0.05, 0.5 + rnd() * 0.12, 0.36 + rnd() * 0.16));
    }
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  });
  return { meshes, max: MAX };
}

const HORIZON = '#cfeaf7', WHITE_LIGHT = new THREE.Color('#fff6e6');

/** Koepel die van lichtblauw bij de horizon naar dieper blauw verloopt. */
function buildSky(white = 0) {
  const g = new THREE.SphereGeometry(300, 48, 40), pos = g.attributes.position!, colors: number[] = [];
  const low = new THREE.Color(HORIZON), mid = new THREE.Color('#7cc4ee'), high = new THREE.Color('#2f86d1'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = Math.max(0, pos.getY(i) / 300);
    if (h < 0.3) c.lerpColors(low, mid, Math.pow(h / 0.3, 0.7)); else c.lerpColors(mid, high, (h - 0.3) / 0.7);
    c.lerp(WHITE_LIGHT, white);
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -1;
  return m;
}

/** Lachende zon met zonnebril. */
function buildSun() {
  const g = new THREE.Group();
  const mat = (c: string, glow = 1) => new THREE.MeshBasicMaterial({ color: bright(c, glow), fog: false });
  const add = (geo: THREE.BufferGeometry, c: string, x = 0, y = 0, z = 0, glow = 1) => {
    const m = new THREE.Mesh(geo, mat(c, glow));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  add(new THREE.CircleGeometry(10, 64), '#ffd93b', 0, 0, 0, 1.25);
  const rays = new THREE.Group(), drop = new THREE.Shape();
  drop.moveTo(-1.5, 0);
  drop.quadraticCurveTo(-1, 2.6, 0, 4.6);
  drop.quadraticCurveTo(1, 2.6, 1.5, 0);
  drop.quadraticCurveTo(0, -0.8, -1.5, 0);
  for (let i = 0; i < 14; i++) {
    const ray = new THREE.Mesh(new THREE.ShapeGeometry(drop), mat('#ffc21f', 1.2)), a = (i / 14) * Math.PI * 2;
    ray.position.set(Math.cos(a) * 11.6, Math.sin(a) * 11.6, -0.5);
    ray.rotation.z = a - Math.PI / 2;
    rays.add(ray);
  }
  g.add(rays);
  for (const s of [-1, 1]) {
    add(new THREE.CircleGeometry(2.9, 32), '#26303a', s * 3.5, 2, 0.3);
    add(new THREE.CircleGeometry(0.7, 20), '#8fa3b0', s * 3.5 - 1, 3, 0.4);
    add(new THREE.CircleGeometry(1.3, 24), '#ff9d5c', s * 6.2, -2, 0.3);
  }
  add(new THREE.PlaneGeometry(15, 0.9), '#26303a', 0, 3.4, 0.3);
  add(new THREE.TorusGeometry(4.2, 0.5, 8, 40, Math.PI), '#b5651d', 0, -2, 0.3).rotation.z = Math.PI;
  return { group: g, rays };
}

export function buildBird(color: string) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 });
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(0, y, z);
    g.add(mesh);
  };
  put(new THREE.SphereGeometry(0.15, 14, 10).scale(0.85, 0.85, 2.1), mat, 0, 0);
  put(new THREE.SphereGeometry(0.11, 12, 10), mat, 0.07, 0.32);
  put(new THREE.ConeGeometry(0.1, 0.3, 6).rotateX(Math.PI / 2).scale(1.4, 0.3, 1), mat, 0, -0.38);
  put(new THREE.ConeGeometry(0.04, 0.16, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f5a623' }), 0.06, 0.48);
  const wings = [1, -1].map((s) => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.2);
    shape.quadraticCurveTo(s * 0.6, 0.28, s * 1, -0.2);
    shape.quadraticCurveTo(s * 0.5, -0.14, 0, -0.2);
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2), mat);
    g.add(w);
    return w;
  });
  return { g, wings };
}

function buildClouds() {
  const clouds = new THREE.Group(), material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, fog: false, emissive: '#b9d3e4', emissiveIntensity: 0.35 });
  for (let i = 0; i < 12; i++) {
    const parts: THREE.BufferGeometry[] = [];
    for (let j = 0; j < 8; j++) {
      const r = (2.2 + noise(i * 8 + j) * 2.4) * (1 - Math.abs(j - 3.5) * 0.12);
      parts.push(new THREE.SphereGeometry(r, 24, 16).translate(j * 2.4 - 8.4, r * 0.45, noise(j + i * 7) * 5 - 2.5));
    }
    const m = new THREE.Mesh(mergeGeometries(parts), material);
    m.position.set(noise(i) * 240 - 120, 42 + noise(i + 20) * 14, noise(i + 40) * 200 - 100);
    m.scale.y = 0.65;
    clouds.add(m);
  }
  return clouds;
}

const RAIN_H = 14;
/** Twee lagen regenstrepen die boven elkaar aansluiten, rond de camera. */
function buildRain() {
  const pos: number[] = [];
  for (let i = 0; i < 2400; i++) {
    const a = Math.random() * Math.PI * 2, r = 1 + Math.sqrt(Math.random()) * 17, x = Math.cos(a) * r, z = Math.sin(a) * r, y = (Math.random() - 0.5) * RAIN_H;
    pos.push(x, y, z, x + 0.07, y + 0.55, z + 0.03);
  }
  const g = new THREE.BufferGeometry(), group = new THREE.Group(), m = new THREE.LineBasicMaterial({ color: '#d8ecf7', transparent: true, depthWrite: false });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  for (let i = 0; i < 2; i++) { const l = new THREE.LineSegments(g, m); l.frustumCulled = false; group.add(l); }
  return group;
}

export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const materials = createMaterials(), wind = { value: 0 };
  scene.fog = new THREE.Fog(HORIZON, 55, 190);

  // De lucht belicht alles zacht en spiegelt in lak en glas.
  const sky = buildSky(), surroundings = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(290, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#c9c0a4' }));
  ground.position.y = -2;
  // Minder blauw dan de zichtbare lucht, anders kleurt alles in de schaduw blauw.
  surroundings.add(buildSky(0.72), ground);
  scene.environment = pmrem.fromScene(surroundings, 0.02, 0.1, 400).texture;
  scene.environmentIntensity = 1.15;
  pmrem.dispose();
  scene.add(sky);

  const street = buildStreet(materials), grass = buildGrass(wind), clouds = buildClouds(), sun = buildSun();
  scene.add(...street.objects, ...grass.meshes, clouds, sun.group);

  const toSun = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();
  const light = new THREE.DirectionalLight('#ffe6bd', 2.5);
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 130 });
  light.shadow.normalBias = 0.03;
  light.shadow.bias = -0.0002;
  scene.add(light, light.target);

  const birds = Array.from({ length: 15 }, (_, i) => {
    const flock = Math.floor(i / 5), n = i % 5;
    const b = buildBird(['#ffffff', '#3b4650', '#e9e2d0'][flock]!);
    scene.add(b.g);
    // V-formatie per groepje.
    return { ...b, flock, back: Math.ceil(n / 2) * 1.5, aside: Math.ceil(n / 2) * (n % 2 ? 1.3 : -1.3), phase: i * 1.7 };
  });
  const sight = new THREE.Line3(), nearest = new THREE.Vector3();

  const setLevel = (level: Level) => {
    for (const m of grass.meshes) m.count = Math.round(grass.max * level.grass);
    light.shadow.mapSize.setScalar(level.shadow);
    light.shadow.map?.dispose();
    light.shadow.map = null;
  };

  // ---------- Weer ----------
  const rain = buildRain();
  scene.add(rain);
  let weather: EventKind | null = null, wet = 0, hot = 0;
  const calm = { fog: new THREE.Color(HORIZON), light: light.color.clone(), cloud: new THREE.Color('#ffffff') };
  const mix = new THREE.Color(), fog = scene.fog as THREE.Fog, skyColor = (sky.material as THREE.MeshBasicMaterial).color, cloudMat = (clouds.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const updateWeather = (time: number, dt: number, camera: THREE.Camera) => {
    const ease = 1 - Math.exp(-0.9 * dt);
    wet += ((weather === 'storm' ? 1 : 0) - wet) * ease;
    hot += ((weather === 'hitte' ? 1 : 0) - hot) * ease;
    fog.color.copy(calm.fog).lerp(mix.set('#8d9ca7'), wet).lerp(mix.set('#f3dfb4'), hot * 0.8);
    fog.near = 55 - wet * 35 - hot * 20;
    fog.far = 190 - wet * 90;
    skyColor.set('#ffffff').lerp(mix.setRGB(0.6, 0.5, 0.46), wet).lerp(mix.set('#ffe3b0'), hot * 0.7);
    cloudMat.color.copy(calm.cloud).lerp(mix.set('#6b757e'), wet);
    cloudMat.emissiveIntensity = 0.35 * (1 - wet);
    light.color.copy(calm.light).lerp(mix.set('#ffb765'), hot * 0.6);
    light.intensity = 2.5 - wet * 1.7 + hot * 0.6;
    scene.environmentIntensity = 1.15 - wet * 0.35;
    sun.group.scale.setScalar(1 + hot * 0.5 - wet * 0.4);
    rain.visible = wet > 0.05;
    rain.children.forEach((c, i) => { c.position.set(camera.position.x, camera.position.y + RAIN_H * (i - 0.5) - (time * 17 % RAIN_H), camera.position.z); });
    ((rain.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial).opacity = wet * 0.5;
  };

  const update = (time: number, dt: number, focus: THREE.Vector3, camera: THREE.Camera, climbing: boolean) => {
    updateWeather(time, dt, camera);
    sight.set(focus, camera.position);
    for (const c of street.crowns) c.visible = !climbing || sight.closestPointToPoint(c.position, true, nearest).distanceTo(c.position) > 2.4;
    wind.value = time % 3600;
    sky.position.copy(camera.position);

    // Schaduw volgt de speler in hele stappen, anders trilt de rand.
    const sx = Math.round(focus.x), sz = Math.round(focus.z);
    light.target.position.set(sx, 0, sz);
    light.position.set(sx, 0, sz).addScaledVector(toSun, 60);

    sun.group.position.copy(camera.position).addScaledVector(toSun, 190);
    sun.group.lookAt(camera.position);
    sun.rays.rotation.z = time * 0.15;
    for (const c of clouds.children) { c.position.x += dt * 0.7; if (c.position.x > 125) c.position.x = -125; }

    for (const b of birds) {
      const dir = b.flock % 2 ? -1 : 1;
      const along = ((time * 6.5 + b.flock * 47) % 140) - 70 - b.back;
      b.g.position.set(dir * along, 11 + b.flock * 2.5 + Math.sin(time * 0.8 + b.phase) * 0.5, CENTER.z + b.flock * 14 - 14 + b.aside + Math.sin(along * 0.06) * 5);
      b.g.rotation.y = dir * Math.PI / 2;
      const flap = Math.sin(time * 11 + b.phase) * 0.7;
      b.wings[0]!.rotation.z = flap;
      b.wings[1]!.rotation.z = -flap;
    }
  };
  const car = new Builder(), policeCar = new THREE.Group();
  buildVehicle(car, { kind: 'car', k: 0, a: 0, b: 0, x: 0, z: 0, variant: POLICE_PAINT });
  policeCar.add(...car.meshes(materials, true));
  return { update, setLevel, policeCar, setWeather: (kind: EventKind | null) => { weather = kind; } };
}
