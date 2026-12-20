// Stenen, kapotte ruiten, de politieauto met agent en de cel: hoe het eruitziet. De server bepaalt wat er gebeurt.
import * as THREE from 'three';
import { angleDelta } from '../../shared/movement.ts';
import type { Spot } from '../../shared/protocol.ts';
import { JAIL, type Flight } from '../../shared/stone.ts';
import { FACADE_Z, panes } from '../../shared/street.ts';
import { Figure } from './figure.ts';
import type { Sound } from './sound.ts';
import { paneToWorld, type Sparks } from './washing.ts';

/** Barsten rond een gat met scherpe randen. */
function crackedGlass(w: number, u: number, v: number) {
  const p = panes[w]!, SCALE = 180, canvas = document.createElement('canvas');
  canvas.width = p.w * SCALE;
  canvas.height = p.h * SCALE;
  const g = canvas.getContext('2d')!, x = u * SCALE, y = canvas.height - v * SCALE;
  const rays = Array.from({ length: 13 }, (_, i) => (i + Math.random() * 0.7) / 13 * Math.PI * 2);
  g.strokeStyle = '#f4fbff';
  g.lineJoin = 'round';
  for (const a of rays) {
    g.lineWidth = 1.5 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, y);
    let cx = x, cy = y;
    for (let i = 0; i < 7; i++) {
      const b = a + (Math.random() - 0.5) * 0.5, d = 30 + Math.random() * 35;
      cx += Math.cos(b) * d;
      cy += Math.sin(b) * d;
      g.lineTo(cx, cy);
    }
    g.stroke();
  }
  for (const ring of [75, 125]) {
    g.lineWidth = 1.3;
    g.beginPath();
    rays.forEach((a, i) => { const d = ring * (0.8 + Math.random() * 0.4); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d); });
    g.closePath();
    g.stroke();
  }
  g.beginPath();
  for (let i = 0; i < 22; i++) {
    const a = i / 22 * Math.PI * 2, d = i % 2 ? 24 + Math.random() * 12 : 48 + Math.random() * 24;
    g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fillStyle = '#10161b';
  g.fill();
  g.lineWidth = 3;
  g.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.2 }));
  paneToWorld(p, p.w / 2, p.h / 2, mesh.position, 0.008);
  mesh.rotation.y = p.side > 0 ? Math.PI : 0;
  mesh.renderOrder = 2;
  return mesh;
}

function textPlane(text: string, w: number, h: number, color: string, background: string | null) {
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

/** Strepen, letters en zwaailicht op de gewone auto. */
function dressCar(car: THREE.Group) {
  for (const s of [1, -1]) {
    for (const [c, x] of [['#1c4fb0', -1.15], ['#f0642c', -0.9], ['#1c4fb0', 0.95], ['#f0642c', 1.2]] as const) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.42), new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, side: THREE.DoubleSide }));
      stripe.geometry.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0.5, 0, 0, 0));
      stripe.position.set(x, 0.62, s * 0.882);
      car.add(stripe);
    }
    const text = textPlane('POLITIE', 1.3, 0.3, '#1c3f94', null);
    text.position.set(0.02, 0.62, s * 0.885);
    if (s < 0) text.rotation.y = Math.PI;
    car.add(text);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 1.1), new THREE.MeshStandardMaterial({ color: '#22282e' }));
  bar.position.set(-0.4, 1.43, 0);
  const lamps = [1, -1].map((s) => {
    const lamp = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.26, 8, 18).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a6bff', emissive: '#2a7bff', emissiveIntensity: 0, roughness: 0.15 }));
    lamp.position.set(-0.4, 1.53, s * 0.3);
    car.add(lamp);
    return lamp.material;
  });
  car.add(bar);
  return lamps;
}

/** Muren zie je alleen van binnen, zodat de camera er altijd doorheen kan kijken. */
function buildJail() {
  const g = new THREE.Group(), R = JAIL.half + 0.6, H = 3.4;
  const mat = (color: string, roughness = 0.9, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  put(new THREE.CircleGeometry(90, 40).rotateX(-Math.PI / 2), mat('#86b35c'), 0, -0.03, 0).castShadow = false;
  put(new THREE.PlaneGeometry(R * 2, R * 2).rotateX(-Math.PI / 2), mat('#8f979c'), 0, 0, 0);
  const wall = mat('#b9c2bd'), low = mat('#6f8f86'), steel = mat('#7d878e', 0.35, 0.7), wood = mat('#a9773f');
  for (const [x, z, ry] of [[0, -R, 0], [-R, 0, Math.PI / 2], [R, 0, -Math.PI / 2]] as const) {
    put(new THREE.PlaneGeometry(R * 2, H), wall, x, H / 2, z, ry);
    const strip = put(new THREE.PlaneGeometry(R * 2, 1.1), low, x * 0.998, 0.55, z * 0.998, ry);
    strip.castShadow = false;
  }
  // Tralies aan de voorkant.
  for (let x = -R; x <= R + 0.01; x += R / 6) put(new THREE.CylinderGeometry(0.04, 0.04, H, 12), steel, x, H / 2, R);
  for (const y of [0.1, H / 2, H - 0.05]) put(new THREE.BoxGeometry(R * 2, 0.09, 0.09), steel, 0, y, R);
  // Raampje met tralies en buitenlucht.
  put(new THREE.PlaneGeometry(1.1, 0.7), new THREE.MeshBasicMaterial({ color: '#9fdcff' }), 1, 2.4, -R + 0.01);
  for (const x of [0.6, 0.8, 1, 1.2, 1.4]) put(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 8), steel, x, 2.4, -R + 0.05);
  // Bed, emmer en een bordje.
  put(new THREE.BoxGeometry(0.85, 0.1, 2), wood, -R + 0.45, 0.5, -R + 1.05);
  put(new THREE.BoxGeometry(0.8, 0.16, 1.94), mat('#e8e4d8'), -R + 0.45, 0.62, -R + 1.05);
  put(new THREE.BoxGeometry(0.6, 0.14, 0.36), mat('#ffffff'), -R + 0.45, 0.75, -R + 0.35);
  for (const z of [0.15, 1.95]) put(new THREE.BoxGeometry(0.8, 0.5, 0.08), wood, -R + 0.45, 0.25, -R + z);
  put(new THREE.CylinderGeometry(0.22, 0.17, 0.36, 24), steel, R - 0.4, 0.18, -R + 0.45);
  const sign = textPlane('Ramen zijn om te zemen', 2.3, 0.3, '#2b2320', '#f6c945');
  sign.position.set(-0.6, 2.75, -R + 0.02);
  g.add(sign);
  // Turfstreepjes van eerdere glazenwassers.
  for (let i = 0; i < 14; i++) {
    const slash = i % 5 === 4;
    const m = put(new THREE.PlaneGeometry(0.022, slash ? 0.42 : 0.26), mat('#f4f4ee'), -0.9 + Math.floor(i / 5) * 0.42 + (slash ? 0.11 : (i % 5) * 0.075), 1.75, -R + 0.015);
    if (slash) m.rotation.z = -1.1;
    m.castShadow = false;
  }
  g.position.set(JAIL.x, 0, JAIL.z);
  return g;
}

interface Sample { time: number; car: [number, number] | null; cop: Spot | null }

export class PoliceView {
  readonly car = new THREE.Vector3();
  private group: THREE.Group;
  private lamps: THREE.MeshStandardMaterial[];
  private glow = new THREE.PointLight('#3f82ff', 0, 16, 1.6);
  private cop = new Figure(0, 1, false, true);
  private samples: Sample[] = [];
  private glass = new Map<number, THREE.Mesh>();
  private flying: { f: Flight; since: number; mesh: THREE.Mesh }[] = [];
  private ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 28), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
  private scene: THREE.Scene;
  private sparks: Sparks;
  private sound: Sound;

  constructor(scene: THREE.Scene, car: THREE.Group, sparks: Sparks, sound: Sound) {
    this.scene = scene;
    this.sparks = sparks;
    this.sound = sound;
    this.group = car;
    this.lamps = dressCar(car);
    this.ring.renderOrder = 5;
    this.group.visible = this.cop.root.visible = this.ring.visible = false;
    // Het licht blijft altijd in de scène staan: erbij en eraf zetten geeft een hapering.
    scene.add(car, this.glow, this.cop.root, this.ring, buildJail());
  }

  get here() { return this.group.visible; }
  reset() { this.samples = []; }
  snap(time: number, car: Sample['car'], cop: Sample['cop']) {
    this.samples.push({ time, car, cop });
    if (this.samples.length > 30) this.samples.shift();
  }

  setBroken(list: [number, number, number][]) {
    const now = new Set(list.map((b) => b[0]));
    for (const [w, mesh] of this.glass) {
      if (now.has(w)) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      const m = mesh.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
      this.glass.delete(w);
    }
    for (const [w, u, v] of list) {
      if (this.glass.has(w)) continue;
      const mesh = crackedGlass(w, u, v);
      this.scene.add(mesh);
      this.glass.set(w, mesh);
    }
  }

  throw(f: Flight, t: number) {
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11), new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.95, flatShading: true }));
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.flying.push({ f, since: t, mesh });
  }

  /** Kringetje op de plek waar je steen terechtkomt; rood als daar een ruit zit. */
  aim(f: Flight | null, camera: THREE.Camera) {
    this.ring.visible = !!f;
    if (!f) return;
    this.ring.position.set(f.x, f.y, f.z);
    this.ring.quaternion.copy(camera.quaternion);
    this.ring.scale.setScalar(Math.max(1, this.ring.position.distanceTo(camera.position) / 9));
    (this.ring.material as THREE.MeshBasicMaterial).color.set(f.hit === 'glass' && !this.glass.has(f.w) ? '#ff3b2f' : '#ffffff');
  }

  update(t: number, serverTime: number, dt: number) {
    this.flying = this.flying.filter(({ f, since, mesh }) => {
      const age = t - since;
      if (age < f.t) { mesh.position.set(...f.at(age)); mesh.rotation.set(age * 9, age * 7, 0); return true; }
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      const at = new THREE.Vector3(f.x, f.y, f.z);
      if (f.hit === 'glass' && !this.glass.has(f.w)) {
        at.z = Math.sign(f.z) * (FACADE_Z - 0.3);
        this.sparks.emit(at, '#e6f7ff', 45, 0.7, 3.5, 11);
        this.sound.glass(at);
      } else if (f.hit !== 'glass') {
        this.sparks.emit(at, '#a39d92', 6, 0.1, 1.5, 9);
        this.sound.clonk(at, f.hit === 'thing');
      }
      return false;
    });

    const s = this.samples;
    while (s.length > 2 && s[1]!.time <= serverTime) s.shift();
    const a = s[0], b = s[1] ?? a;
    if (!a || !b) return;
    const k = s[1] ? Math.max(0, Math.min(1, (serverTime - a.time) / (b.time - a.time))) : 0;
    const was = this.car.x;
    this.group.visible = !!a.car && !!b.car;
    if (a.car && b.car) {
      this.car.set(a.car[0] + (b.car[0] - a.car[0]) * k, 0, 0);
      this.group.position.copy(this.car);
      this.group.rotation.y = b.car[1] > 0 ? 0 : Math.PI;
      const flash = Math.floor(t * 7) % 2;
      this.lamps.forEach((m, i) => { m.emissiveIntensity = i === flash ? 2.5 : 0.15; });
      this.glow.position.set(this.car.x - 0.4 * b.car[1], 2, flash ? 0.8 : -0.8);
      this.glow.intensity = 7;
      this.sound.siren(this.car);
      // Dwars door de heg aan het eind van de straat.
      if (Math.abs(was - this.car.x) < 5 && (Math.abs(was) - 39.8) * (Math.abs(this.car.x) - 39.8) < 0) {
        const at = new THREE.Vector3(Math.sign(this.car.x) * 39.5, 1, 0);
        this.sparks.emit(at, '#4e9a3c', 60, 2, 5, 8);
        this.sound.rustle(at);
      }
    } else this.glow.intensity = 0;

    const root = this.cop.root;
    root.visible = !!a.cop && !!b.cop;
    if (a.cop && b.cop) {
      const [x, y, z, yaw] = a.cop, c = b.cop;
      this.cop.update(dt, x + (c[0] - x) * k, y + (c[1] - y) * k, z + (c[2] - z) * k, yaw + angleDelta(yaw, c[3]) * k, false, false, 0, false, false);
    }
  }
}
