// Vuil en sop op de ramen, plus de spons en trekker die eroverheen bewegen.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { inFront, panes, type Pane } from '../../shared/street.ts';
import { splat, splatCells } from '../../shared/mishap.ts';
import { applyStroke, decode, dryOut, soak, workLeft, type Segment, type Tool } from '../../shared/wash.ts';

const SCALE = 8; // beeldpunten per vakje
const GLASS_OFFSET = 0.145;
const noise = Float32Array.from({ length: 4096 }, () => Math.random());

/** Vloeiende vlekken van ongeveer `size` beeldpunten groot, tussen 0 en 1. */
function blotch(x: number, y: number, size: number, seed: number) {
  const fx = x / size, fy = y / size, x0 = Math.floor(fx), y0 = Math.floor(fy), ease = (t: number) => t * t * (3 - 2 * t);
  const at = (i: number, j: number) => noise[((y0 + j) * 61 + (x0 + i) * 7 + seed * 131) & 4095]!;
  const tx = ease(fx - x0), ty = ease(fy - y0);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
}

/** Schuimbelletjes: 0 in het midden van een belletje, naar 1 op de rand. */
function foam(x: number, y: number, size: number, seed: number) {
  const fx = x / size, fy = y / size, x0 = Math.floor(fx), y0 = Math.floor(fy);
  let best = 2;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const k = (y0 + j) * 89 + (x0 + i) * 23 + seed * 57, dx = x0 + i + noise[k & 4095]! - fx, dy = y0 + j + noise[(k + 1777) & 4095]! - fy;
    best = Math.min(best, dx * dx + dy * dy);
  }
  return Math.min(1, Math.sqrt(best));
}

/** Plek op een raam (meters vanaf linksonder, zoals je ervoor staat) naar de 3D-wereld. */
export function paneToWorld(p: Pane, u: number, v: number, out = new THREE.Vector3(), lift = 0) {
  const { x, z } = inFront(p, u - p.w / 2, GLASS_OFFSET + lift);
  return out.set(x, p.y - p.h / 2 + v, z);
}

interface Stroke { n: number; tool: Tool; seg: Segment; max: number; wide: number }

class PaneView {
  private texture: THREE.DataTexture;
  private mesh: THREE.Mesh;
  private shown: Uint8Array;
  /** 1 waar het vuil van een vogel komt; alleen voor de kleur. */
  private poop: Uint8Array;
  private cols: number;
  private rows: number;
  /** Vast vlekkenpatroon van dit raam. */
  private grain: Float32Array;
  private bubbles: Float32Array;
  pane: Pane;
  /** Stand volgens de server. */
  cells: Uint8Array;
  /** Eigen vegen waar de server nog niet op heeft geantwoord; alvast getoond. */
  pending: Stroke[] = [];
  dirty = true;

  constructor(scene: THREE.Scene, pane: Pane, cells: Uint8Array) {
    this.pane = pane;
    this.cells = cells;
    this.shown = cells.slice();
    this.poop = new Uint8Array(cells.length);
    this.cols = pane.cols * SCALE;
    this.rows = pane.rows * SCALE;
    this.grain = Float32Array.from({ length: this.cols * this.rows }, (_, i) => {
      const x = i % this.cols, y = Math.floor(i / this.cols);
      return blotch(x, y, 34, pane.index) * 0.5 + blotch(x, y, 12, pane.index + 7) * 0.32 + blotch(x, y, 2.5, pane.index + 3) * 0.18;
    });
    this.bubbles = Float32Array.from({ length: this.cols * this.rows }, (_, i) => {
      const x = i % this.cols, y = Math.floor(i / this.cols);
      return foam(x, y, 13, pane.index) * 0.65 + foam(x, y, 6, pane.index + 5) * 0.35;
    });
    this.texture = new THREE.DataTexture(new Uint8Array(this.cols * this.rows * 4), this.cols, this.rows);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(pane.w, pane.h), new THREE.MeshStandardMaterial({ map: this.texture, transparent: true, depthWrite: false, roughness: 0.85 }));
    paneToWorld(pane, pane.w / 2, pane.h / 2, this.mesh.position);
    this.mesh.receiveShadow = true;
    this.mesh.rotation.y = pane.yaw + Math.PI;
    scene.add(this.mesh);
  }

  splat(u: number) {
    const before = this.cells.slice(), added = splat(this.cells, this.pane, u);
    for (const i of splatCells(this.pane, u)) if (before[i] === 0) this.poop[i] = 1;
    this.dirty = true;
    return added;
  }

  /** Werkt het plaatje bij: de serverstand met je eigen vegen er alvast overheen. */
  redraw() {
    this.dirty = false;
    this.shown.set(this.cells);
    for (const s of this.pending) applyStroke(this.shown, this.pane, s.tool, s.seg, s.max, s.wide);
    this.cells.forEach((v, i) => { if (v === 0) this.poop[i] = 0; });
    const { cols: cw, rows: ch } = this.pane, data = this.texture.image.data as Uint8Array;
    const smooth = (x: number) => { const t = Math.max(0, Math.min(1, (x - 0.3) / 0.4)); return t * t * (3 - 2 * t); };
    let dirt = 0, thick = 0, soap = 0, bird = 0;
    const add = (i: number, k: number) => { const v = this.shown[i]!; if (v) dirt += k; if (v && this.poop[i]) bird += k; if (v > 2) thick += k; if (v % 2) soap += k; };
    let o = 0;
    for (let y = 0; y < this.rows; y++) {
      const fy = Math.max(0, Math.min(ch - 1, (y + 0.5) / SCALE - 0.5)), y0 = Math.floor(fy), y1 = Math.min(ch - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < this.cols; x++, o += 4) {
        const fx = Math.max(0, Math.min(cw - 1, (x + 0.5) / SCALE - 0.5)), x0 = Math.floor(fx), x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0;
        dirt = thick = soap = bird = 0;
        add(y0 * cw + x0, (1 - tx) * (1 - ty));
        add(y0 * cw + x1, tx * (1 - ty));
        add(y1 * cw + x0, (1 - tx) * ty);
        add(y1 * cw + x1, tx * ty);
        // Grove vlekken plus fijne korrel, zodat vuil en sop geen strakke blokjes worden.
        const n = this.grain[y * this.cols + x]!;
        const jitter = (n - 0.5) * 0.35;
        const a = dirt > 0 ? smooth(dirt + jitter) : 0, s = soap > 0 ? smooth(soap + jitter) : 0, t = smooth(thick);
        // Vogelpoep: dekkend wit met groenige kern.
        const w = dirt > 0 ? smooth(bird / dirt) : 0, core = w * Math.max(0, n - 0.5) * 1.6;
        const dirtA = (Math.min(1, 0.62 + n * 0.5 + t * 0.2) * (1 - w) + 0.97 * w) * a, shade = 1 - t * 0.35, ring = this.bubbles[y * this.cols + x]!, bubble = 255 - ring * ring * 120;
        data[o] = ((98 + n * 44) * shade * (1 - w) + (244 - core * 170) * w) * (1 - s) + bubble * s;
        data[o + 1] = ((74 + n * 38) * shade * (1 - w) + (243 - core * 130) * w) * (1 - s) + bubble * s;
        data[o + 2] = ((42 + n * 26) * shade * (1 - w) + (232 - core * 190) * w) * (1 - s) + Math.min(255, bubble + 6) * s;
        data[o + 3] = Math.min(1, dirtA * (1 - s) + (0.8 + ring * 0.2) * s) * 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}

export class Washing {
  private views: (PaneView | null)[] = [];
  private scene: THREE.Scene;
  private n = 0;
  work = 0;
  left = 0;

  constructor(scene: THREE.Scene) { this.scene = scene; }

  load(cells: string[], work: number) {
    this.views.forEach((v) => v?.dispose(this.scene));
    this.views = cells.map((s, i) => { const c = decode(s); return c && new PaneView(this.scene, panes[i]!, c); });
    this.work = work;
    this.left = this.views.reduce((a, v) => a + (v ? workLeft(v.cells) : 0), 0);
  }

  needsWork(w: number) { const v = this.views[w]; return !!v && workLeft(v.cells) > 0; }

  /** Eigen veeg: meteen tonen en het volgnummer teruggeven. */
  predict(w: number, tool: Tool, seg: Segment, max: number, wide: number) {
    const v = this.views[w];
    this.n++;
    if (v) { v.pending.push({ n: this.n, tool, seg, max, wide }); v.dirty = true; }
    return this.n;
  }
  /** Een veeg die de server heeft verwerkt; `mine` is het volgnummer als hij van jezelf was. */
  confirm(w: number, tool: Tool, seg: Segment, max: number, wide: number, mine: number | null) {
    const v = this.views[w];
    if (!v) return;
    if (mine !== null) this.drop(mine);
    this.left -= applyStroke(v.cells, v.pane, tool, seg, max, wide);
    v.dirty = true;
  }
  drop(n: number) {
    for (const v of this.views) {
      if (!v?.pending.length) continue;
      v.pending = v.pending.filter((s) => s.n !== n);
      v.dirty = true;
    }
  }
  clean(w: number) {
    const v = this.views[w];
    if (!v) return;
    this.left -= workLeft(v.cells);
    v.cells.fill(0);
    v.dirty = true;
  }
  /** Een vogel heeft dit raam geraakt: er komt werk bij. */
  poop(w: number, u: number) {
    const added = this.views[w]?.splat(u) ?? 0;
    this.left += added;
    this.work += added;
  }
  /** Een gegooide spons maakt een plek nat. */
  soak(w: number, u: number, v: number) {
    const view = this.views[w];
    if (!view) return;
    this.left -= soak(view.cells, view.pane, u, v);
    view.dirty = true;
  }
  /** Het sop is opgedroogd in de zon. */
  dry(w: number) {
    const view = this.views[w];
    if (!view) return;
    this.left += dryOut(view.cells);
    view.dirty = true;
  }
  draw() { for (const v of this.views) if (v?.dirty) v.redraw(); }
}

/** Spons en trekker van één speler, zichtbaar zolang die aan een raam werkt. */
export class Tools {
  private root = new THREE.Group();
  private sponge = new THREE.Group();
  private squeegee = new THREE.Group();
  private angle = 0;
  private u = 0;
  private v = 0;
  private until = 0;

  constructor(scene: THREE.Scene) {
    const box = (g: THREE.Group, c: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.35), new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
      m.castShadow = true;
      m.position.set(x, y, z);
      g.add(m);
    };
    box(this.sponge, '#f6c945', 0.28, 0.19, 0.08, 0, 0, 0.04);
    box(this.sponge, '#4f9d69', 0.28, 0.19, 0.03, 0, 0, 0.095);
    box(this.squeegee, '#22282e', 0.4, 0.03, 0.03, 0, 0, 0.015);
    box(this.squeegee, '#c9d2d8', 0.42, 0.04, 0.03, 0, -0.03, 0.04);
    box(this.squeegee, '#e8483f', 0.05, 0.3, 0.05, 0, -0.19, 0.06);
    this.root.add(this.sponge, this.squeegee);
    this.root.visible = false;
    scene.add(this.root);
  }

  show(p: Pane, tool: Tool, u: number, v: number, until: number, size: number) {
    this.root.scale.set(size, size, 1);
    const du = u - this.u, dv = v - this.v;
    // De trekker draait mee, zodat het rubber dwars op de beweging staat.
    if (Math.hypot(du, dv) > 0.02) {
      let a = Math.atan2(dv, du) - Math.PI / 2;
      while (a > Math.PI / 2) a -= Math.PI;
      while (a < -Math.PI / 2) a += Math.PI;
      this.angle += (a - this.angle) * 0.4;
      this.u = u;
      this.v = v;
    }
    this.until = until;
    this.root.visible = true;
    this.sponge.visible = tool === 0;
    this.squeegee.visible = tool === 1;
    this.squeegee.rotation.z = this.angle;
    this.root.rotation.y = p.yaw + Math.PI;
    paneToWorld(p, u, v, this.root.position, 0.005);
  }
  update(t: number) { if (t > this.until) this.root.visible = false; }
  dispose(scene: THREE.Scene) { scene.remove(this.root); }
}

const MAX_SPARKS = 200;

/** Druppels en glinsteringen. */
export class Sparks {
  private mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 2), new THREE.MeshBasicMaterial(), MAX_SPARKS);
  private parts = Array.from({ length: MAX_SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, gravity: 0 }));
  private next = 0;
  private m = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    this.mesh.frustumCulled = false;
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_SPARKS; i++) this.mesh.setColorAt(i, white);
    scene.add(this.mesh);
  }

  emit(at: THREE.Vector3, color: string, count: number, spread: number, speed: number, gravity: number) {
    const c = new THREE.Color(color), rnd = () => Math.random() - 0.5;
    for (let i = 0; i < count; i++) {
      const k = this.next++ % MAX_SPARKS, s = this.parts[k]!;
      s.p.copy(at).add(new THREE.Vector3(rnd() * spread, rnd() * spread * 0.6, rnd() * 0.3));
      s.v.set(rnd() * speed, (Math.random() * 0.8 + 0.2) * speed, rnd() * speed);
      s.life = 0.6 + Math.random() * 0.5;
      s.gravity = gravity;
      this.mesh.setColorAt(k, c);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number) {
    this.parts.forEach((s, i) => {
      s.life = Math.max(0, s.life - dt);
      s.v.y -= s.gravity * dt;
      s.p.addScaledVector(s.v, dt);
      const size = Math.min(1, s.life * 3);
      this.mesh.setMatrixAt(i, this.m.makeScale(size, size, size).setPosition(s.p));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
