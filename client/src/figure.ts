// The character: a round window washer with a cap, a moustache and rolling eyes. Faces +z by default.
// Per joint, all shapes with the same material are merged; the colours are stored in the vertices.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLORS } from '../../shared/protocol.ts';

const SKIN = ['#f2c9a0', '#c98d5f', '#8d5a3a', '#f7d9bd', '#a9714b'];
const HAIR = ['#3a2a20', '#7a4a26', '#c9803a', '#1d1a1a', '#b9b4aa', '#d9b261'];
const IRIS = ['#5b8fc4', '#6d8f4a', '#7a4f2c', '#4f7f86'];
const EMOTE_TIME = 2.6;

type V3 = [number, number, number];
type Paint = string | ((x: number, y: number, z: number, c: THREE.Color) => THREE.Color);
type Mat = 'cloth' | 'skin' | 'hair' | 'soft' | 'gloss' | 'metal';

/** Finely woven cloth, as a bump map. */
function weave() {
  const S = 64, canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!, img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const v = 128 + 70 * Math.sin((x + y) / S * Math.PI * 16) + 40 * Math.sin((x - y) / S * Math.PI * 32) + (Math.random() - 0.5) * 30;
    img.data.set([v, v, v, 255], (y * S + x) * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
let shared: Record<Mat, THREE.MeshStandardMaterial> | null = null;
const materials = () => shared ??= {
  cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, bumpMap: weave(), bumpScale: 0.3 }),
  skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }),
  hair: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }),
  soft: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
  gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.8 }),
};

/** Eyeball with iris and pupil; the iris is at the front (+z). */
const eyes = new Map<string, THREE.MeshStandardMaterial>();
function eyeMaterial(iris: string) {
  let m = eyes.get(iris);
  if (m) return m;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d')!, disc = (c: string | CanvasGradient, r: number) => { g.fillStyle = c; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.fill(); };
  g.fillStyle = '#fbfaf6';
  g.fillRect(0, 0, 512, 256);
  const shade = g.createRadialGradient(128, 128, 12, 128, 128, 46);
  shade.addColorStop(0, '#ffffff');
  shade.addColorStop(0.35, iris);
  shade.addColorStop(0.85, iris);
  shade.addColorStop(1, '#1e1a18');
  disc(shade, 45);
  disc('#0d0b0a', 25);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  eyes.set(iris, m = new THREE.MeshStandardMaterial({ map, roughness: 0.08 }));
  return m;
}

/** Collects the shapes of one joint. */
class Part {
  private lists = new Map<Mat, THREE.BufferGeometry[]>();
  add(mat: Mat, geo: THREE.BufferGeometry, paint: Paint, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], weaveSize = 9) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1)));
    const pos = g.attributes.position!, uv = g.attributes.uv!, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      if (typeof paint === 'string') c.set(paint); else paint(pos.getX(i), pos.getY(i), pos.getZ(i), c);
      c.toArray(col, i * 3);
      uv.setXY(i, uv.getX(i) * weaveSize, uv.getY(i) * weaveSize);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    this.lists.set(mat, [...(this.lists.get(mat) ?? []), g]);
    return this;
  }
  build(parent: THREE.Object3D) {
    for (const [mat, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials()[mat]);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}

const ball = (r: number, sx = 1, sy = 1, sz = 1, seg = 24) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)).scale(sx, sy, sz);
const tube = (points: V3[], r: number | ((t: number) => number), closed = false, seg = 24, sides = 10) => {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), size = typeof r === 'number' ? () => r : r;
  const g = new THREE.TubeGeometry(curve, seg, 1, sides, closed), pos = g.attributes.position!, mid = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.floor(i / (sides + 1)) / seg;
    curve.getPointAt(t, mid);
    v.fromBufferAttribute(pos, i).sub(mid).multiplyScalar(size(t)).add(mid);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
};

/** The torso: radius per height, with a little belly at the front. */
const TORSO: [number, number][] = [[0.5, 0.17], [0.54, 0.27], [0.62, 0.335], [0.72, 0.362], [0.84, 0.368], [0.96, 0.35], [1.08, 0.316], [1.18, 0.27], [1.26, 0.2], [1.32, 0.12], [1.35, 0.02]];
function torsoAt(phi: number, y: number, off = 0): V3 {
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1]![0] < y) i++;
  const [y0, r0] = TORSO[i]!, [y1, r1] = TORSO[i + 1]!, k = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
  const r = r0 + (r1 - r0) * k + off, belly = 0.075 * Math.exp(-(((y - 0.8) / 0.2) ** 2)) * Math.max(0, Math.cos(phi));
  return [r * Math.sin(phi), y, r * Math.cos(phi) * 0.94 + belly];
}
/** A piece of cloth that fits tightly around the torso. */
function patch(phi0: number, phi1: number, y0: number, y1: number, off: number, nx = 20, ny = 14) {
  const g = new THREE.PlaneGeometry(1, 1, nx, ny), pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...torsoAt(phi0 + (phi1 - phi0) * (pos.getX(i) + 0.5), y0 + (y1 - y0) * (pos.getY(i) + 0.5), off));
  g.computeVertexNormals();
  return g;
}
/** The curved peak of a cap. */
function visor(r: number, reach: number, y: number, drop: number) {
  const g = new THREE.BoxGeometry(1, 1, 1, 18, 1, 6), pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const phi = pos.getX(i) * 2.1, t = pos.getZ(i) + 0.5, d = r + reach * t * Math.cos(phi * 0.75) ** 0.6;
    pos.setXYZ(i, Math.sin(phi) * d, y - drop * t - 0.045 * phi * phi + pos.getY(i) * 0.02, Math.cos(phi) * d);
  }
  g.computeVertexNormals();
  return g;
}
/** A fixed number per name, so someone looks the same every time. */
export const lookOf = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0, 2166136261);

export class Figure {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private legs: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private elbows: THREE.Group[] = [];
  private eyeballs: THREE.Mesh[] = [];
  private lids: THREE.Group[] = [];
  private brows = new THREE.Group();
  private bucket?: THREE.Group;
  private blinkAt = 1;
  private stride = 0;
  private walk = 0;
  private fall = 0;
  private pushing = 0;
  private time = Math.random() * 10;
  /** The officer has no bucket. */
  private water?: THREE.Mesh;
  private rock!: THREE.Mesh;
  private scrub = 0;
  private emoteKind = 0;
  private emoteLeft = 0;

  constructor(color: number, look: number, bot = false, cop = false) {
    const pick = <T>(list: T[], shift: number) => list[(look >>> shift) % list.length]!;
    const cloth = cop ? '#1d3c7d' : COLORS[color]!, shade = (c: string, k: number) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
    const seam = shade(cloth, 0.62), shirt = cop ? '#8fb4e8' : '#f4f0e6', dark = '#2b2320', yellow = '#f6c945';
    const skin = bot ? '#aebcc6' : pick(SKIN, 0), hair = bot ? '#4d5a63' : pick(HAIR, 4), flesh: Mat = bot ? 'metal' : 'skin';
    const at = (g: THREE.Group, x: number, y: number, z: number, parent: THREE.Object3D) => { g.position.set(x, y, z); parent.add(g); return g; };

    this.root.add(this.body);
    // Small differences in build.
    const wide = cop ? 1.04 : 0.95 + (look >>> 8) % 5 * 0.03;
    this.body.scale.set(wide, 1, wide);
    const torso = new Part(), P = Math.PI;

    // ---------- Torso ----------
    torso.add('cloth', patch(-P, P, 0.95, 1.35, 0, 40, 12), shirt);
    torso.add('cloth', patch(-P, P, 0.5, 1.0, 0.012, 40, 14), cloth);
    const rim = (y: number, off: number, r: number, mat: Mat, c: string) => torso.add(mat, tube(Array.from({ length: 16 }, (_, i) => torsoAt(i / 16 * P * 2, y, off)), r, true, 48, 8), c);
    torso.add(flesh, new THREE.CylinderGeometry(0.1, 0.12, 0.16, 20), skin, [0, 1.37, 0]);
    if (cop) {
      // Uniform: shirt with tie, badge, buttons and a duty belt.
      torso.add('cloth', patch(-0.13, 0.13, 0.98, 1.26, 0.014, 4, 8), '#16264d');
      torso.add('gloss', new THREE.CylinderGeometry(0.052, 0.04, 0.02, 6).rotateX(P / 2), yellow, torsoAt(0.55, 1.12, 0.015), [-0.35, 0.55, 0]);
      for (const s of [1, -1]) torso.add('soft', new RoundedBoxGeometry(0.17, 0.03, 0.13, 2, 0.012), '#16264d', [s * 0.25, 1.25, 0], [0, 0, -s * 0.55]);
      rim(0.72, 0.022, 0.034, 'soft', '#17191c');
      torso.add('metal', new RoundedBoxGeometry(0.1, 0.08, 0.03, 2, 0.01), '#d3d9dd', torsoAt(0, 0.72, 0.05));
      torso.add('soft', new RoundedBoxGeometry(0.1, 0.14, 0.07, 2, 0.02), '#17191c', torsoAt(1.2, 0.7, 0.05), [0, 1.2, 0]);
      torso.add('soft', new THREE.CapsuleGeometry(0.024, 0.26, 4, 10), '#17191c', torsoAt(-1.4, 0.6, 0.06), [0.15, 0, 0]);
    } else {
      // Dungarees with bib, stitching, pocket, braces with buckles and a tool belt.
      const bib = 0.5, stitch = shade(cloth, 1.7);
      torso.add('cloth', patch(-bib, bib, 0.96, 1.2, 0.02, 12, 6), cloth);
      torso.add('cloth', tube([torsoAt(-bib, 0.98, 0.02), torsoAt(-bib, 1.18, 0.02), torsoAt(-0.3, 1.205, 0.02), torsoAt(0.3, 1.205, 0.02), torsoAt(bib, 1.18, 0.02), torsoAt(bib, 0.98, 0.02)], 0.013, false, 40, 6), seam);
      rim(1.0, 0.012, 0.014, 'cloth', seam);
      torso.add('cloth', patch(-0.27, 0.27, 0.99, 1.12, 0.034, 8, 5), shade(cloth, 0.86));
      torso.add('cloth', tube([torsoAt(-0.27, 1.12, 0.034), torsoAt(-0.27, 1.0, 0.034), torsoAt(0, 0.985, 0.034), torsoAt(0.27, 1.0, 0.034), torsoAt(0.27, 1.12, 0.034)], 0.0055, false, 32, 5), stitch);
      torso.add('soft', new THREE.CapsuleGeometry(0.011, 0.12, 4, 8), '#e8483f', torsoAt(-0.14, 1.13, 0.045), [0, 0, 0.12]);
      for (const s of [1, -1]) {
        torso.add('cloth', tube([torsoAt(s * 0.42, 1.15, 0.028), torsoAt(s * 0.55, 1.24, 0.03), [s * 0.17, 1.325, 0.02], torsoAt(P - s * 0.6, 1.2, 0.022), torsoAt(P - s * 0.15, 1.08, 0.024), torsoAt(P + s * 0.3, 0.98, 0.02)], 0.029, false, 36, 8), cloth);
        torso.add('metal', new RoundedBoxGeometry(0.075, 0.06, 0.02, 2, 0.008), '#e2b04a', torsoAt(s * 0.42, 1.15, 0.055), [-0.3, s * 0.42, 0]);
        torso.add('cloth', tube([torsoAt(s * 1.0, 0.93, 0.016), torsoAt(s * 1.2, 0.84, 0.018), torsoAt(s * 1.55, 0.8, 0.018)], 0.007, false, 16, 5), stitch);
      }
      rim(0.72, 0.022, 0.03, 'soft', '#5a3b26');
      torso.add('metal', new RoundedBoxGeometry(0.11, 0.085, 0.03, 2, 0.01), '#e2b04a', torsoAt(0, 0.72, 0.05));
      // Hip pouch with a sponge on one side, a spray bottle on the other.
      torso.add('soft', new RoundedBoxGeometry(0.17, 0.17, 0.09, 3, 0.03), '#7a5234', torsoAt(-1.25, 0.66, 0.06), [0, -1.25, 0]);
      torso.add('cloth', new RoundedBoxGeometry(0.13, 0.12, 0.06, 3, 0.02), yellow, torsoAt(-1.25, 0.76, 0.065), [0.1, -1.25, 0.15], 2);
      torso.add('gloss', new THREE.CylinderGeometry(0.045, 0.05, 0.15, 16), '#4fb4e8', torsoAt(1.95, 0.67, 0.065));
      torso.add('soft', new RoundedBoxGeometry(0.05, 0.05, 0.11, 2, 0.015), '#f4f0e6', torsoAt(1.95, 0.79, 0.07), [0, 1.95, 0]);
      // Squeegee on the back.
      torso.add('soft', new THREE.CapsuleGeometry(0.022, 0.72, 4, 12), '#8a5a34', [0, 1.05, -0.42], [0, 0, 0.5]);
      torso.add('metal', new RoundedBoxGeometry(0.5, 0.05, 0.05, 3, 0.02), '#d3d9dd', [-0.19, 1.4, -0.42], [0, 0, 0.5]);
      torso.add('soft', new RoundedBoxGeometry(0.54, 0.035, 0.022, 2, 0.01), dark, [-0.205, 1.435, -0.42], [0, 0, 0.5]);
    }
    // Collar.
    for (const s of [1, -1]) torso.add('cloth', new RoundedBoxGeometry(0.13, 0.025, 0.085, 2, 0.011), shade(shirt, 0.97), [s * 0.075, 1.325, 0.1], [0.75, s * 0.35, -s * 0.3]);
    torso.add('cloth', new THREE.TorusGeometry(0.115, 0.024, 8, 28).rotateX(P / 2), shade(shirt, 0.97), [0, 1.335, 0]);
    torso.build(this.body);

    // ---------- Head ----------
    at(this.head, 0, 1.42, 0, this.body);
    const face = new Part(), blush = new THREE.Color(bot ? skin : '#e2604c'), beard = new THREE.Color(hair), base = new THREE.Color(skin);
    const near = (x: number, y: number, z: number, a: number, b: number, c: number, r: number) => Math.exp(-((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) / (r * r));
    const skull = ball(0.29, 1, 1.02, 0.98, 44), sp = skull.attributes.position!;
    // Chubby cheeks and a slightly narrower forehead.
    for (let i = 0; i < sp.count; i++) { const y = sp.getY(i), k = 1 + 0.07 * Math.exp(-(((y + 0.09) / 0.12) ** 2)) - 0.04 * Math.max(0, y / 0.29); sp.setXYZ(i, sp.getX(i) * k, y, sp.getZ(i) * k); }
    skull.computeVertexNormals();
    face.add(flesh, skull, (x, y, z, c) => c.copy(base).lerp(blush, 0.42 * near(Math.abs(x), y, z, 0.19, 0, 0.22, 0.085)).lerp(beard, bot ? 0 : 0.16 * Math.max(0, Math.min(1, (-0.03 - y) * 9)) * Math.max(0, Math.min(1, z * 5 + 0.4))), [0, 0.06, 0]);
    for (const s of [1, -1]) {
      face.add(flesh, ball(0.075, 0.5, 1, 0.78, 20), skin, [s * 0.292, 0.05, 0], [0, s * -0.25, 0]);
      face.add(flesh, ball(0.045, 0.5, 1, 0.75, 14), shade(skin, 0.74), [s * 0.318, 0.05, 0.014], [0, s * -0.25, 0]);
    }
    const nose = 0.92 + (look >>> 12) % 4 * 0.09;
    face.add(bot ? 'gloss' : 'skin', ball(0.078 * nose, 1.05, 0.95, 1, 24), (_x, y, _z, c) => c.copy(base).lerp(blush, bot ? 0 : 0.5 + y), [0, 0.02, 0.32]);
    if (!bot) for (const s of [1, -1]) face.add('skin', ball(0.035 * nose, 1, 0.85, 1, 14), (_x, _y, _z, c) => c.copy(base).lerp(blush, 0.4), [s * 0.06 * nose, 0.002, 0.3]);
    // A smile below the moustache.
    face.add('soft', tube([[-0.075, -0.115, 0.272], [0, -0.142, 0.283], [0.075, -0.115, 0.272]], (t) => 0.014 * Math.sin(Math.PI * (0.1 + t * 0.8)) + 0.002), '#6b2620');
    // Moustaches: curly, bushy, drooping, or with a goatee.
    const style = cop ? 1 : (look >>> 16) % 4;
    for (const s of [1, -1]) {
      if (style === 0) face.add('hair', tube([[0, -0.062, 0.318], [s * 0.08, -0.085, 0.31], [s * 0.17, -0.085, 0.272], [s * 0.235, -0.03, 0.235], [s * 0.215, 0.02, 0.25]], (t) => 0.046 * (1 - t) ** 0.7 + 0.006), hair);
      else if (style === 1) face.add('hair', tube([[0, -0.055, 0.318], [s * 0.07, -0.078, 0.318], [s * 0.145, -0.108, 0.28]], (t) => 0.05 * Math.sqrt(1 - t * 0.8) * (t > 0.92 ? 0.7 : 1)), hair);
      else if (style === 2) face.add('hair', tube([[0, -0.06, 0.318], [s * 0.09, -0.085, 0.304], [s * 0.16, -0.14, 0.258], [s * 0.165, -0.215, 0.21]], (t) => 0.043 * (1 - t) ** 0.45 + 0.004), hair);
      else face.add('hair', tube([[0, -0.066, 0.316], [s * 0.07, -0.078, 0.31], [s * 0.15, -0.062, 0.275]], (t) => 0.026 * (1 - t) ** 0.5 + 0.004), hair);
    }
    if (style === 3) face.add('hair', ball(0.052, 1, 1.25, 0.75, 16), hair, [0, -0.215, 0.205]);
    // Hair sticking out from under the cap, with sideburns.
    if (!bot) {
      face.add('hair', new THREE.SphereGeometry(0.306, 32, 14, P - 0.12, P + 0.24, 0.9, 0.92), hair, [0, 0.07, -0.006]);
      for (const s of [1, -1]) face.add('hair', new THREE.CapsuleGeometry(0.026, 0.07, 4, 10), hair, [s * 0.278, 0.13, 0.085], [0.1, 0, -s * 0.1]);
      const cut = cop ? 0 : (look >>> 20) % 3;
      if (cut === 1) for (let i = 0; i < 17; i++) { const a = P + 0.1 + i / 16 * (P - 0.2), low = i % 2; face.add('hair', new THREE.IcosahedronGeometry(0.07 - low * 0.012, 2), hair, [Math.cos(a) * 0.285, 0.06 - low * 0.1, Math.sin(a) * 0.27]); }
      if (cut === 2) {
        face.add('hair', tube([[0, 0.05, -0.28], [0, 0.02, -0.38], [0, -0.1, -0.41], [0.01, -0.21, -0.37]], (t) => 0.05 * Math.sin(Math.PI * (0.25 + t * 0.72)) + 0.004), hair);
        face.add('soft', new THREE.TorusGeometry(0.038, 0.014, 8, 18), cloth, [0, 0.045, -0.305]);
      }
    }
    if (cop) {
      // Flat police cap.
      const cap = new THREE.LatheGeometry([[0.3, 0.2], [0.306, 0.3], [0.33, 0.33], [0.4, 0.42], [0.395, 0.45], [0.3, 0.47], [0, 0.49]].map(([r, y]) => new THREE.Vector2(r, y)), 44);
      cap.computeVertexNormals();
      face.add('cloth', cap, (_x, y, _z, c) => c.set(y < 0.31 ? '#16264d' : cloth), [0, 0, 0], [0.06, 0, 0]);
      face.add('gloss', visor(0.285, 0.17, 0.235, 0.07), '#14171b');
      face.add('metal', tube([[-0.24, 0.255, 0.2], [0, 0.245, 0.325], [0.24, 0.255, 0.2]], 0.011), '#e2b04a');
      face.add('metal', new THREE.CylinderGeometry(0.06, 0.05, 0.02, 8).rotateX(P / 2), '#f3c033', [0, 0.345, 0.335], [-0.5, 0, 0]);
    } else {
      // Cap with six panels, a button, a curved peak and a water drop on it.
      const dome = new THREE.SphereGeometry(0.312, 60, 22, 0, P * 2, 0, P / 2), dp = dome.attributes.position!;
      for (let i = 0; i < dp.count; i++) { const a = Math.atan2(dp.getX(i), dp.getZ(i)), k = 1 - 0.022 * Math.abs(Math.cos(a * 3)) ** 24; dp.setXYZ(i, dp.getX(i) * k, dp.getY(i) * k, dp.getZ(i) * k); }
      dome.computeVertexNormals();
      face.add('cloth', dome, (x, _y, z, c) => c.set(cloth).multiplyScalar(1 - 0.3 * Math.abs(Math.cos(Math.atan2(x, z) * 3)) ** 40), [0, 0.22, 0], [0, 0, 0], 8);
      face.add('cloth', new THREE.TorusGeometry(0.306, 0.017, 10, 44).rotateX(P / 2), seam, [0, 0.225, 0]);
      face.add('cloth', ball(0.036, 1, 0.7, 1, 14), seam, [0, 0.535, 0]);
      face.add('cloth', visor(0.29, 0.17, 0.235, 0.05), shade(cloth, 0.88));
      face.add('gloss', new THREE.CylinderGeometry(0.078, 0.078, 0.02, 28).rotateX(P / 2), '#ffffff', [0, 0.375, 0.273], [-0.55, 0, 0]);
      face.add('gloss', ball(0.03, 1, 1, 0.4, 16), '#2f7fe0', [0, 0.362, 0.293], [-0.55, 0, 0]);
      face.add('gloss', new THREE.ConeGeometry(0.0265, 0.05, 16).scale(1, 1, 0.4), '#2f7fe0', [0, 0.394, 0.274], [-0.55, 0, 0]);
    }
    if (bot) {
      face.add('metal', new THREE.CylinderGeometry(0.014, 0.018, 0.3, 10), '#c5ced4', [0, 0.67, 0]);
      for (const s of [1, -1]) face.add('metal', new THREE.CylinderGeometry(0.05, 0.05, 0.05, 6).rotateZ(P / 2), '#6d7a83', [s * 0.33, 0.05, 0]);
      for (let i = -2; i <= 2; i++) face.add('soft', new RoundedBoxGeometry(0.014, 0.05, 0.02, 1, 0.005), '#4d5a63', [i * 0.028, -0.165, 0.262], [0.5, 0, 0]);
      const lamp = new THREE.Mesh(ball(0.055, 1, 1, 1, 18), new THREE.MeshStandardMaterial({ color: '#7dffb0', emissive: '#2fe07a', emissiveIntensity: 1.2, roughness: 0.3 }));
      lamp.position.y = 0.84;
      this.head.add(lamp);
    } else if (!cop && (look >>> 24) % 4 === 0) {
      // Round glasses.
      for (const s of [1, -1]) {
        face.add('metal', new THREE.TorusGeometry(0.098, 0.009, 8, 32), '#e2b04a', [s * 0.112, 0.14, 0.335]);
        face.add('metal', tube([[s * 0.208, 0.15, 0.33], [s * 0.285, 0.14, 0.2], [s * 0.31, 0.11, 0]], 0.007, false, 14, 6), '#e2b04a');
      }
    }
    face.build(this.head);
    const lidPaint = shade(skin, 0.93);
    for (const s of [1, -1]) {
      const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 24), eyeMaterial(bot ? '#2fd07a' : pick(IRIS, 14)));
      ballMesh.position.set(s * 0.112, 0.145, 0.215);
      this.head.add(ballMesh);
      this.eyeballs.push(ballMesh);
      // A fixed glint of light brings the eye to life.
      const glint = new THREE.Mesh(ball(0.014, 1, 1, 0.5, 10), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      glint.position.set(s * 0.112 + 0.032, 0.187, 0.31);
      this.head.add(glint);
      const lid = at(new THREE.Group(), s * 0.112, 0.145, 0.215, this.head);
      new Part().add(flesh, new THREE.SphereGeometry(0.1115, 28, 12, 0, P * 2, 0, P / 2), lidPaint).build(lid);
      this.lids.push(lid);
    }
    // The officer's eyebrows are hidden under the cap.
    const brow = new Part();
    if (!cop) for (const s of [1, -1]) brow.add('hair', tube([[s * 0.045, 0.262, 0.322], [s * 0.12, 0.284, 0.318], [s * 0.2, 0.256, 0.275]], (t) => 0.021 * Math.sin(P * (0.22 + t * 0.7))), hair);
    brow.build(this.brows);
    this.head.add(this.brows);

    // ---------- Legs and arms ----------
    for (const s of [1, -1]) {
      const leg = at(new THREE.Group(), s * 0.165, 0.56, 0, this.body), knee = at(new THREE.Group(), 0, -0.2, 0, leg);
      new Part().add('cloth', new THREE.CapsuleGeometry(0.135, 0.14, 8, 24), cloth, [0, -0.08, 0]).build(leg);
      const shin = new Part().add('cloth', new THREE.CapsuleGeometry(0.122, 0.08, 8, 24), cloth, [0, -0.04, 0]);
      shin.add('cloth', new THREE.TorusGeometry(0.112, 0.03, 10, 28).rotateX(P / 2), seam, [0, -0.135, 0]);
      if (!cop) shin.add('cloth', new RoundedBoxGeometry(0.15, 0.13, 0.03, 3, 0.012), shade(cloth, 0.8), [0, 0.02, 0.115], [-0.05, 0, 0], 2); // knee patch
      const boot = cop ? '#17191c' : '#3b3431', sole = cop ? '#2b2e31' : yellow;
      shin.add('gloss', new THREE.CylinderGeometry(0.098, 0.105, 0.14, 24), boot, [0, -0.21, 0]);
      shin.add('gloss', ball(0.115, 1, 0.8, 1.05, 24), boot, [0, -0.275, 0.0]);
      shin.add('gloss', ball(0.125, 1, 0.72, 1.12, 26), boot, [s * 0.012, -0.28, 0.125]);
      shin.add('soft', new RoundedBoxGeometry(0.235, 0.05, 0.38, 4, 0.024), sole, [s * 0.006, -0.336, 0.068]);
      shin.build(knee);
      this.legs.push(leg);
      this.knees.push(knee);

      const arm = at(new THREE.Group(), s * 0.325, 1.17, 0, this.body), elbow = at(new THREE.Group(), 0, -0.23, 0, arm);
      const upper = new Part().add('cloth', ball(0.115, 1, 1, 1, 24), shirt).add('cloth', new THREE.CapsuleGeometry(0.095, 0.15, 8, 22), shirt, [0, -0.1, 0]);
      if (!cop) upper.add('cloth', new THREE.TorusGeometry(0.09, 0.022, 8, 24).rotateX(P / 2), shade(shirt, 0.9), [0, -0.185, 0]);
      upper.build(arm);
      const fore = new Part(), glove = cop || bot ? skin : yellow, hand: Mat = cop || bot ? flesh : 'gloss';
      fore.add(cop ? 'cloth' : flesh, new THREE.CapsuleGeometry(cop ? 0.09 : 0.076, 0.12, 8, 20), cop ? shirt : skin, [0, -0.07, 0]);
      // Yellow rubber glove with a turned-over cuff, fingers and a thumb.
      fore.add(cop ? 'cloth' : hand, new THREE.CylinderGeometry(0.09, 0.08, 0.075, 22), cop ? shade(shirt, 0.85) : shade(glove, 0.93), [0, -0.145, 0]);
      fore.add(hand, ball(0.088, 0.82, 1, 1, 22), glove, [0, -0.225, 0]);
      for (const f of [-1, 0, 1]) fore.add(hand, new THREE.CapsuleGeometry(0.028, 0.055, 6, 12), glove, [-s * 0.018, -0.295 + Math.abs(f) * 0.008, f * 0.048], [f * -0.12, 0, -s * 0.35]);
      fore.add(hand, new THREE.CapsuleGeometry(0.029, 0.05, 6, 12), glove, [-s * 0.045, -0.225, 0.088], [0.75, 0, -s * 0.3]);
      fore.build(elbow);
      this.arms.push(arm);
      this.elbows.push(elbow);
      if (s === -1) {
        this.rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12), new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.95, flatShading: true }));
        this.rock.position.set(0.02, -0.36, 0.03);
        this.rock.castShadow = true;
        this.rock.visible = false;
        elbow.add(this.rock);
      }
      if (s === 1 && !cop) {
        // The bucket hangs from its handle and so stays upright.
        const b = this.bucket = at(new THREE.Group(), 0.0, -0.285, 0, elbow), pail = new Part(), wall = [[0.115, -0.37], [0.125, -0.38], [0.165, -0.13], [0.176, -0.125], [0.176, -0.108], [0.162, -0.11], [0.12, -0.36], [0, -0.362]].map(([r, y]) => new THREE.Vector2(r, y));
        pail.add('gloss', new THREE.LatheGeometry(wall, 36), '#2f7fc4');
        pail.add('gloss', new THREE.CylinderGeometry(0.1535, 0.1475, 0.045, 36, 1, true), '#ffffff', [0, -0.235, 0]);
        pail.add('metal', tube([[0, -0.12, -0.172], [0, -0.04, -0.13], [0, 0, 0], [0, -0.04, 0.13], [0, -0.12, 0.172]], 0.008, false, 28, 6), '#c5ced4');
        pail.add('soft', new THREE.CapsuleGeometry(0.018, 0.07, 4, 10).rotateX(P / 2), '#f4f0e6', [0, 0, 0]);
        pail.build(b);
        this.water = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.02, 32), new THREE.MeshStandardMaterial({ color: '#bfe9fb', roughness: 0.08 }));
        b.add(this.water);
      }
    }
  }

  dispose() {
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }

  private hat = 0;
  private hatParts: THREE.Group | null = null;
  /** Keep the name label above the hat. */
  get top() { return this.hat ? 2.7 : 2.15; }
  private spinner: THREE.Object3D | null = null;
  /** Hat from the shop, on top of the cap; see HATS. */
  setHat(n: number) {
    if (n === this.hat) return;
    this.hat = n;
    if (this.hatParts) this.head.remove(this.hatParts);
    this.hatParts = this.spinner = null;
    if (!n) return;
    const g = new THREE.Group(), mat = (color: string, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    if (n === 1) {
      const straw = mat('#e8c76a', 0.95);
      put(new THREE.CylinderGeometry(0.56, 0.6, 0.035, 36), straw, 0, 0, 0);
      put(new THREE.SphereGeometry(0.34, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2), straw, 0, 0, 0);
      put(new THREE.CylinderGeometry(0.345, 0.35, 0.08, 36, 1, true), mat('#c23b32'), 0, 0.05, 0);
    } else if (n === 2) {
      const black = mat('#1f2226', 0.35);
      put(new THREE.CylinderGeometry(0.46, 0.46, 0.035, 36), black, 0, 0.02, 0);
      put(new THREE.CylinderGeometry(0.34, 0.31, 0.56, 36), black, 0, 0.3, 0);
      put(new THREE.CylinderGeometry(0.325, 0.32, 0.09, 36), mat('#a3302a'), 0, 0.09, 0);
    } else if (n === 3) {
      const duck = mat('#ffd83a', 0.4), beak = mat('#f08a24', 0.5), eye = mat('#16110f', 0.1);
      put(new THREE.SphereGeometry(0.25, 28, 20).scale(1, 0.75, 1.3), duck, 0, 0.42, -0.02);
      put(new THREE.SphereGeometry(0.17, 24, 18), duck, 0, 0.66, 0.16);
      put(new THREE.ConeGeometry(0.1, 0.22, 14).rotateX(-1.1), duck, 0, 0.52, -0.34);
      put(new THREE.SphereGeometry(0.08, 16, 10).scale(1.2, 0.4, 1.2), beak, 0, 0.63, 0.35);
      for (const s of [1, -1]) put(new THREE.SphereGeometry(0.025, 10, 8), eye, s * 0.09, 0.71, 0.29);
    } else if (n === 4) {
      put(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 8), mat('#5b646b'), 0, 0.38, 0);
      this.spinner = put(new THREE.BoxGeometry(0.72, 0.02, 0.09), mat('#e8483f', 0.4), 0, 0.46, 0);
      put(new THREE.SphereGeometry(0.035, 12, 10), mat('#f6c945'), 0, 0.48, 0);
    } else if (n === 5) {
      const orange = mat('#f0642c', 0.5);
      put(new THREE.BoxGeometry(0.62, 0.05, 0.62), orange, 0, 0.12, 0);
      put(new THREE.CylinderGeometry(0.05, 0.27, 0.72, 28), orange, 0, 0.48, 0);
      put(new THREE.CylinderGeometry(0.135, 0.185, 0.16, 28), mat('#f7f5ef'), 0, 0.5, 0);
    } else {
      const gold = mat('#f3c033', 0.22, 0.85);
      put(new THREE.CylinderGeometry(0.33, 0.31, 0.15, 36, 1, true), Object.assign(gold.clone(), { side: THREE.DoubleSide }), 0, 0.14, 0);
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2;
        put(new THREE.ConeGeometry(0.075, 0.2, 12), gold, Math.sin(a) * 0.32, 0.3, Math.cos(a) * 0.32);
        put(new THREE.SphereGeometry(0.035, 12, 10), mat(i % 2 ? '#e8483f' : '#2f7fe0', 0.15), Math.sin(a) * 0.33, 0.42, Math.cos(a) * 0.33);
      }
    }
    g.position.y = 0.24;
    this.head.add(this.hatParts = g);
  }

  push() { this.pushing = 0.35; }
  holdRock(on: boolean) { this.rock.visible = on; }
  emote(e: number) { this.emoteKind = e; this.emoteLeft = EMOTE_TIME; }

  /** Layered over the normal pose; blends in and out smoothly. */
  private poseEmote(dt: number, busy: boolean) {
    this.emoteLeft = busy ? 0 : Math.max(0, this.emoteLeft - dt);
    this.body.rotation.y = 0;
    const k = Math.min(1, this.emoteLeft * 5, (EMOTE_TIME - this.emoteLeft) * 6);
    if (k <= 0) return;
    const t = this.time, [left, right] = this.arms as [THREE.Group, THREE.Group];
    const pose = (arm: THREE.Group, x: number, z: number) => {
      arm.rotation.x += (x - arm.rotation.x) * k;
      arm.rotation.z += (z - arm.rotation.z) * k;
    };
    if (this.emoteKind === 0) {
      pose(right, 0, -2.3 + Math.sin(t * 13) * 0.12);
      this.elbows[1]!.rotation.z = Math.sin(t * 13) * 0.5 * k;
      this.body.rotation.z += Math.sin(t * 6) * 0.06 * k;
    } else if (this.emoteKind === 1) {
      const hop = Math.abs(Math.sin(t * 8));
      this.body.position.y += hop * 0.32 * k;
      pose(left, 0, 2.5 + hop * 0.4);
      pose(right, 0, -2.5 - hop * 0.4);
    } else if (this.emoteKind === 2) {
      const beat = Math.sin(t * 8);
      this.body.rotation.y = Math.sin(t * 4) * 0.9 * k;
      this.body.rotation.z += beat * 0.2 * k;
      this.body.position.y += Math.abs(beat) * 0.1 * k;
      pose(left, -1.2 - beat * 0.9, 0.5);
      pose(right, -1.2 + beat * 0.9, -0.5);
      this.legs[0]!.rotation.x += beat * 0.5 * k;
      this.legs[1]!.rotation.x -= beat * 0.5 * k;
    } else {
      // Pointing and shaking with laughter.
      pose(right, -1.55, -0.05);
      pose(left, -0.9, -0.35);
      this.body.rotation.x += (-0.18 + Math.sin(t * 22) * 0.06) * k;
      this.head.rotation.z += Math.sin(t * 11) * 0.12 * k;
    }
  }

  update(dt: number, x: number, y: number, z: number, yaw: number, stunned: boolean, washing: boolean, water: number, climbing: boolean, carrying: boolean) {
    this.time += dt;
    if (this.spinner) this.spinner.rotation.y += dt * (4 + this.walk * 30);
    const speed = dt > 0 ? Math.hypot(x - this.root.position.x, z - this.root.position.z) / dt : 0;
    const airborne = !climbing && y > 0.05 && Math.abs(y - this.root.position.y) > 0.004;
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;

    const ease = (r: number) => 1 - Math.exp(-r * dt);
    this.walk += ((stunned ? 0 : Math.min(speed / 6.2, 1.1)) - this.walk) * ease(12);
    this.fall += ((stunned ? 1 : 0) - this.fall) * ease(stunned ? 14 : 8);
    this.pushing = Math.max(0, this.pushing - dt);
    this.stride += dt * (5 + this.walk * 11) * (this.walk > 0.03 ? 1 : 0);

    const pace = Math.min(1, this.walk * 1.6), swing = Math.sin(this.stride) * pace;
    const flail = this.fall * Math.sin(this.time * 24), breath = Math.sin(this.time * 2.2);
    // Falling over: backwards, with arms and legs kicking.
    this.body.rotation.x = -this.fall * 1.5 + this.walk * 0.14;
    this.body.rotation.z = swing * 0.08;
    this.body.position.y = this.fall * 0.3 + Math.abs(Math.cos(this.stride)) * this.walk * 0.09;
    this.head.position.y = 1.42 + breath * 0.007;
    this.head.rotation.x = -this.walk * 0.08 + breath * 0.012;
    this.head.rotation.z = -swing * 0.12 + flail * 0.2;

    this.scrub += ((washing ? 1 : 0) - this.scrub) * ease(10);
    if (this.water) {
      this.water.visible = water > 0.02;
      this.water.position.y = -0.35 + water * 0.215;
      this.water.scale.setScalar(0.82 + water * 0.18);
    }

    const reach = Math.sin(Math.min(1, this.pushing / 0.35) * Math.PI);
    [1, -1].forEach((s, i) => {
      const leg = this.legs[i]!, knee = this.knees[i]!, arm = this.arms[i]!, elbow = this.elbows[i]!;
      leg.rotation.x = airborne && !stunned ? s * 0.6 - 0.3 : s * swing * 0.8 - pace * 0.12 + s * flail * 0.8 - this.fall * 0.5;
      // The leg that moves forward bends.
      knee.rotation.x = airborne && !stunned ? 0.75 : Math.max(0, -Math.cos(this.stride) * s) * pace * 0.95 + pace * 0.12 + this.fall * (0.6 + s * Math.sin(this.time * 24) * 0.4);
      arm.rotation.x = -s * swing * 0.8 - reach * 1.6 - s * flail - (airborne ? 1.1 : 0);
      arm.rotation.z = s * (0.2 + this.fall * 1.2 + (airborne ? 0.9 : 0) + breath * 0.012);
      let bend = 0.22 + this.walk * 0.7 - reach * 0.2 + this.fall * 0.3;
      elbow.rotation.z = 0;
      if (s === 1 && !this.fall) bend *= 0.5; // the arm holding the bucket hangs down
      if (s === -1) {
        // Washing: right arm up, moving back and forth.
        arm.rotation.x -= this.scrub * 1.75;
        arm.rotation.z += this.scrub * Math.sin(this.time * 9) * 0.35;
        elbow.rotation.z = this.scrub * Math.sin(this.time * 9 + 0.6) * 0.35;
        bend += this.scrub * 0.45;
      }
      if (climbing) {
        // Hand over hand, depending on how high you are.
        const grip = Math.sin(y * 7) * s;
        leg.rotation.x = -0.75 - grip * 0.4;
        knee.rotation.x = 0.95 + grip * 0.45;
        if (!washing || s === 1) { arm.rotation.x = -2.2 + grip * 0.35; bend = 0.45 - grip * 0.25; }
      } else if (carrying && s === -1) {
        arm.rotation.x = -2.35;
        arm.rotation.z = 0.05;
        bend = 0.5;
      }
      elbow.rotation.x = -bend;
      const roll = this.fall > 0.2 ? this.time * 16 * s : 0, wild = this.fall > 0.2;
      // Eyes roll during a fall and otherwise wander around calmly.
      this.eyeballs[i]!.rotation.set(wild ? Math.sin(roll) * 0.5 : Math.sin(this.time * 0.63) * 0.07 - this.scrub * 0.15, wild ? Math.cos(roll) * 0.5 : Math.sin(this.time * 0.41) * 0.22 - s * 0.05, 0);
    });
    // Blinking, and eyebrows raised in shock.
    if (this.time > this.blinkAt + 0.16) this.blinkAt = this.time + 1.8 + Math.random() * 3.5;
    const shut = Math.max(0, 1 - Math.abs(this.time - this.blinkAt - 0.08) / 0.08) * (1 - Math.min(1, this.fall * 2));
    const happy = this.emoteLeft > 0 ? 0.25 : 0;
    for (const lid of this.lids) lid.rotation.x = -0.72 + happy - this.fall * 0.35 + shut * 1.7;
    this.brows.position.y = this.fall * 0.035 + (this.emoteLeft > 0 ? 0.018 : 0) + reach * -0.012;
    this.poseEmote(dt, stunned || washing || climbing || this.walk > 0.4);
    if (this.bucket) {
      const arm = this.arms[0]!, upright = 1 - Math.min(1, this.fall * 1.5);
      this.bucket.rotation.x = -(arm.rotation.x + this.elbows[0]!.rotation.x + this.body.rotation.x) * upright + swing * 0.12;
      this.bucket.rotation.z = -arm.rotation.z * 0.8 * upright;
    }
  }
}
