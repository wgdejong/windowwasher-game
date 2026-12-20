// Materialen met berekende texturen: baksteen, dakpannen, asfalt, tegels, gras en hout. Er worden geen plaatjes gedownload.
import * as THREE from 'three';

const hash = (x: number, y: number, s = 0) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Vloeiende ruis die naadloos herhaalt: `n` golven over de hele textuur. */
function wave(u: number, v: number, n: number, seed: number) {
  const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y), tx = ease(x - x0), ty = ease(y - y0);
  const at = (i: number, j: number) => hash((x0 + i) % n, (y0 + j) % n, seed);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
}

/** Hoogte en kleur (0..1) op een plek in de textuur. */
type Sample = [height: number, r: number, g: number, b: number];

/** Maakt een kleurtextuur met bijpassend reliëf. `metres` is de maat in de wereld. */
function surface(size: number, metres: number, relief: number, fn: (u: number, v: number) => Sample, roughness: number) {
  const color = new Uint8Array(size * size * 4), normal = new Uint8Array(size * size * 4), height = new Float32Array(size * size);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const [h, r, g, b] = fn((x + 0.5) / size, (y + 0.5) / size);
    height[i] = h;
    color.set([clamp(r) * 255, clamp(g) * 255, clamp(b) * 255, 255], i * 4);
  }
  const at = (x: number, y: number) => height[((y + size) % size) * size + (x + size) % size]!;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * relief, dy = (at(x, y - 1) - at(x, y + 1)) * relief, l = Math.hypot(dx, dy, 1);
    normal.set([(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], i * 4);
  }
  const texture = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(1 / metres);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return new THREE.MeshStandardMaterial({ map: texture(color, true), normalMap: texture(normal, false), vertexColors: true, roughness });
}

const grey = (h: number, c: number): Sample => [h, c, c, c];

/** Afstand tot de rand van een vakje, als 0 (in de voeg) tot 1 (op de steen). */
const joint = (fx: number, fy: number, wx: number, wy: number) =>
  ease(clamp(Math.min(fx, 1 - fx) / wx)) * ease(clamp(Math.min(fy, 1 - fy) / wy));

/** Achter het glas: vier verschillende kamers, met een vleugje weerspiegelde lucht. */
function rooms() {
  const S = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = S * 2;
  const c = canvas.getContext('2d')!;
  ['#e9e0cf', '#d98f6c', '#8fb0a4', '#e7c873'].forEach((curtain, i) => {
    c.save();
    c.translate((i % 2) * S, Math.floor(i / 2) * S);
    c.beginPath();
    c.rect(0, 0, S, S);
    c.clip();
    const wall = c.createLinearGradient(0, 0, 0, S);
    wall.addColorStop(0, '#3b4d5c');
    wall.addColorStop(1, '#5f6f76');
    c.fillStyle = wall;
    c.fillRect(0, 0, S, S);
    // Schilderij en lamp
    c.fillStyle = '#8b7458';
    c.fillRect(290, 120, 90, 110);
    c.fillStyle = '#b9c9c0';
    c.fillRect(300, 130, 70, 90);
    c.fillStyle = '#f5d58b';
    c.beginPath();
    c.moveTo(175, 0); c.lineTo(180, 90); c.lineTo(140, 150); c.lineTo(220, 150); c.lineTo(184, 90);
    c.fill();
    // Plant op de vensterbank
    c.fillStyle = '#4f8a56';
    for (let k = -3; k <= 3; k++) {
      c.beginPath();
      c.ellipse(330 + k * 17, 400 - (3 - Math.abs(k)) * 16, 13, 52, k * 0.3, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#c0714a';
    c.fillRect(296, 430, 68, 82);
    // Gordijnen met plooien
    for (const side of [0, 1]) for (let k = 0; k < 6; k++) {
      c.fillStyle = curtain;
      c.globalAlpha = 1;
      c.fillRect(side ? S - 18 * (k + 1) : 18 * k, 0, 18.5, S);
      c.fillStyle = '#20303a';
      c.globalAlpha = 0.12 + (k % 2) * 0.14;
      c.fillRect(side ? S - 18 * (k + 1) : 18 * k, 0, 18.5, S);
    }
    // Weerspiegeling van de lucht
    c.globalAlpha = 1;
    const sky = c.createLinearGradient(0, 0, S, S);
    sky.addColorStop(0, 'rgba(190,226,246,.72)');
    sky.addColorStop(0.36, 'rgba(160,206,232,.42)');
    sky.addColorStop(0.37, 'rgba(160,206,232,.2)');
    sky.addColorStop(0.52, 'rgba(160,206,232,.22)');
    sky.addColorStop(0.53, 'rgba(176,216,238,.46)');
    sky.addColorStop(1, 'rgba(150,196,220,.3)');
    c.fillStyle = sky;
    c.fillRect(0, 0, S, S);
    c.restore();
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createMaterials() {
  const plain = (roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
  return {
    brick: surface(512, 1, 5, (u, v) => {
      const row = Math.floor(v * 12), x = u * 4 + (row % 2) * 0.5, col = Math.floor(x) % 4;
      const m = joint(x % 1, v * 12 % 1, 0.045, 0.13), grain = wave(u, v, 128, 1) * 0.5 + wave(u, v, 32, 2) * 0.5;
      const c = 0.6 + hash(col, row, 3) * 0.17 + grain * 0.12;
      return [m + grain * 0.25, 0.7 + (c - 0.7) * m, 0.82 + (c - 0.82) * m, 0.88 + (c - 0.88) * m];
    }, 0.92),
    roof: surface(256, 1.2, 9, (u, v) => {
      const row = Math.floor(v * 4), x = u * 5, f = v * 4 % 1, arch = Math.sin(x % 1 * Math.PI);
      return grey(arch * 0.6 + f * 0.5, 0.5 + arch * 0.25 + hash(Math.floor(x), row, 5) * 0.18 - (f < 0.1 ? 0.22 : 0) + wave(u, v, 64, 6) * 0.08);
    }, 0.75),
    asphalt: surface(512, 2.5, 2.2, (u, v) => {
      const n = hash(Math.floor(u * 512), Math.floor(v * 512), 7), big = wave(u, v, 6, 8);
      return grey(n * 0.5 + wave(u, v, 128, 9) * 0.5, 0.62 + n * 0.16 + big * 0.16);
    }, 0.95),
    paving: surface(512, 1.2, 4, (u, v) => {
      const m = joint(u * 4 % 1, v * 4 % 1, 0.04, 0.04), n = wave(u, v, 128, 10);
      return grey(m + n * 0.15, 0.45 + m * (0.3 + hash(Math.floor(u * 4), Math.floor(v * 4), 11) * 0.12 + n * 0.1));
    }, 0.9),
    grass: surface(512, 6, 3, (u, v) => {
      const n = wave(u, v, 8, 12) * 0.5 + wave(u, v, 40, 13) * 0.3 + wave(u, v, 200, 14) * 0.2;
      return [wave(u, v, 200, 15), 0.6 + n * 0.4, 0.72 + n * 0.28, 0.5 + n * 0.4];
    }, 1),
    wood: surface(256, 1, 3, (u, v) => {
      const plank = Math.floor(u * 6), f = u * 6 % 1, g = wave(u, (v * 0.12 + hash(plank, 1)) % 1, 64, 16);
      const m = ease(clamp(Math.min(f, 1 - f) / 0.06));
      return grey(m + g * 0.2, (0.35 + m * 0.4) + g * 0.2 + hash(plank, 2) * 0.08);
    }, 0.85),
    paint: plain(0.55),
    matte: plain(0.9),
    gloss: plain(0.16, 0.1),
    glass: plain(0.04, 0.5),
    metal: plain(0.35, 0.75),
    room: new THREE.MeshStandardMaterial({ map: rooms(), vertexColors: true, roughness: 0.12, color: '#c4c8cc' }),
    leaf: plain(0.75),
  };
}
export type Materials = ReturnType<typeof createMaterials>;
