// Residents behind the window: how they look and what they say. The server decides when they appear.
import * as THREE from 'three';
import type { ResidentAct } from '../../shared/protocol.ts';
import { panes, type Pane } from '../../shared/street.ts';
import { Label } from './hud.ts';
import { paneToWorld } from './washing.ts';

const LINES: Record<ResidentAct, string[]> = {
  wave: ['Good morning!', 'Lovely weather, isn\'t it?', 'Keep up the good work!', 'What a service!', 'Mind my geraniums, will you?', 'Coffee? Oh no, we\'ve run out.', 'Say hello to your mother!', 'That\'s a fine moustache you have.'],
  grump: ['Will this take much longer?', 'That window won\'t clean itself.', 'My last window washer was faster.', 'I can still see a spot. Everywhere.', 'Is this what I\'m paying for?', 'You missed a bit. The whole window.'],
  tip: ['What a shine! Here, a € 5 tip.', 'I can see across the street again! € 5 for you.', 'Nice work. Get yourself a treat: € 5.'],
  angry: ['Hey! My window!', 'I\'m calling the police!', 'Who did that?!', 'That was double glazing!'],
  air: ['Just letting some air in!', 'Phew, it\'s hot in here.', 'There, window open!'],
  bonk: ['Oops. Sorry!', 'Oh, were you standing there?', 'Did I hear something fall?', 'Pardon me!'],
};
const SHOW: Record<ResidentAct, number> = { wave: 4, grump: 4.5, tip: 4.5, angry: 4.5, air: 3.2, bonk: 3 };
const W = 0.98, H = 1.12;

interface Look { skin: string; hair: string; shirt: string; style: 'knot' | 'bald' | 'curls' | 'cap'; glasses: boolean; beard: boolean }
const LOOKS: Look[] = [
  { skin: '#f0c7a0', hair: '#d9dde0', shirt: '#b77cc0', style: 'knot', glasses: true, beard: false },
  { skin: '#e2ab7c', hair: '#6b4a35', shirt: '#4f8f6a', style: 'bald', glasses: false, beard: true },
  { skin: '#8d5a3a', hair: '#2b211c', shirt: '#e5a53a', style: 'curls', glasses: false, beard: false },
  { skin: '#f4d6b8', hair: '#c9703a', shirt: '#4d78c0', style: 'cap', glasses: true, beard: false },
];

/** A drawn head with shoulders; `mood` 1 is happy, -1 is angry. */
function portrait(look: Look, mood: 1 | -1, waving: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = Math.round(256 * H / W);
  const g = canvas.getContext('2d')!, base = canvas.height;
  const dot = (c: string, x: number, y: number, rx: number, ry = rx, turn = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2); g.fill(); };
  const line = (c: string, w: number, draw: () => void) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); draw(); g.stroke(); };
  if (waving) { line(look.shirt, 34, () => { g.moveTo(195, base - 10); g.lineTo(222, base - 95); }); dot(look.skin, 224, base - 118, 22, 25); }
  dot(look.shirt, 128, base + 28, 92, 88);
  g.fillStyle = look.skin;
  g.fillRect(106, base - 82, 44, 40);
  if (look.style === 'curls') for (let i = 0; i < 11; i++) dot(look.hair, 128 + Math.cos(i / 10 * Math.PI) * 66, 118 - Math.sin(i / 10 * Math.PI) * 62, 26);
  if (look.style === 'knot') { dot(look.hair, 128, 44, 26); dot(look.hair, 128, 112, 68, 66); }
  dot(look.skin, 128, 130, 60, 68);
  for (const s of [-1, 1]) dot(look.skin, 128 + s * 60, 134, 11, 16);
  if (look.style === 'knot') { g.fillStyle = look.hair; g.beginPath(); g.ellipse(128, 100, 62, 38, 0, Math.PI, 0); g.fill(); }
  if (look.style === 'curls') for (let i = 0; i < 6; i++) dot(look.hair, 84 + i * 18, 78, 17);
  if (look.style === 'bald') for (const s of [-1, 1]) dot(look.hair, 128 + s * 58, 112, 12, 24);
  if (look.style === 'cap') { dot(look.hair, 128, 102, 62, 44); dot(look.skin, 128, 140, 56, 54); dot('#c23b32', 128, 86, 64, 40); g.fillStyle = '#c23b32'; g.fillRect(58, 84, 150, 14); }
  if (look.beard) { dot(look.hair, 128, 172, 46, 34); dot(look.skin, 128, 148, 42, 28); }
  for (const s of [-1, 1]) {
    dot('#ffffff', 128 + s * 23, 126, 14, 16);
    dot('#1b1512', 128 + s * 21, 129, 6.5);
    line(look.style === 'bald' ? look.hair : '#4a372c', 6, () => { g.moveTo(128 + s * 10, mood > 0 ? 102 : 110); g.lineTo(128 + s * 36, mood > 0 ? 100 : 96); });
  }
  dot('#dd8a66', 128, 146, 10, 12);
  if (look.glasses) { for (const s of [-1, 1]) line('#33373b', 4.5, () => g.ellipse(128 + s * 24, 127, 20, 19, 0, 0, Math.PI * 2)); line('#33373b', 4.5, () => { g.moveTo(122, 125); g.lineTo(134, 125); }); }
  line('#7a2f2a', 6, () => { if (mood > 0) g.arc(128, 160, 20, 0.15 * Math.PI, 0.85 * Math.PI); else g.arc(128, 188, 18, 1.2 * Math.PI, 1.8 * Math.PI); });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

interface Visit { pane: Pane; mesh: THREE.Mesh; map: THREE.Texture; label: Label; since: number; until: number }

export class ResidentViews {
  private visits: Visit[] = [];
  private swings: { root: THREE.Group; since: number }[] = [];
  private scene: THREE.Scene;
  constructor(scene: THREE.Scene) { this.scene = scene; }

  act(w: number, e: ResidentAct, n: number, t: number) {
    const pane = panes[w]!;
    this.remove((v) => v.pane === pane);
    const map = portrait(LOOKS[pane.house % LOOKS.length]!, e === 'grump' || e === 'angry' ? -1 : 1, e === 'wave' || e === 'tip');
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.8 }));
    // In between the room and the dirt on the pane.
    paneToWorld(pane, pane.w * 0.5 + (n % 2 ? 0.2 : -0.2), H / 2 + 0.02, mesh.position, -0.02);
    mesh.rotation.y = pane.yaw + Math.PI;
    mesh.renderOrder = -1; // dirt and suds go on top
    this.scene.add(mesh);
    const label = new Label(''), lines = LINES[e];
    label.say(lines[n % lines.length]!);
    this.visits.push({ pane, mesh, map, label, since: t, until: t + SHOW[e] });
    if (e === 'bonk') this.swing(pane, t);
  }

  /** The window swings outwards, hinged on one side. */
  private swing(p: Pane, t: number) {
    const root = new THREE.Group(), frame = new THREE.MeshStandardMaterial({ color: '#f2eee4', roughness: 0.5 });
    const bar = (w: number, h: number, x: number, y: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), frame); m.position.set(x, y, 0); m.castShadow = true; root.add(m); };
    for (const x of [0.05, p.w - 0.05]) bar(0.1, p.h, x, 0);
    for (const y of [-1, 1]) bar(p.w, 0.1, p.w / 2, y * (p.h / 2 - 0.05));
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), new THREE.MeshStandardMaterial({ color: '#bfe4f5', transparent: true, opacity: 0.35, side: THREE.DoubleSide, roughness: 0.05, metalness: 0.3 }));
    glass.position.x = p.w / 2;
    root.add(glass);
    paneToWorld(p, 0, p.h / 2, root.position, 0.06);
    root.rotation.y = p.yaw + Math.PI;
    root.userData.yaw = root.rotation.y;
    this.scene.add(root);
    this.swings.push({ root, since: t });
  }

  private remove(which: (v: Visit) => boolean) {
    this.visits = this.visits.filter((v) => {
      if (!which(v)) return true;
      this.scene.remove(v.mesh);
      v.mesh.geometry.dispose();
      (v.mesh.material as THREE.Material).dispose();
      v.map.dispose();
      v.label.remove();
      return false;
    });
  }
  reset() { this.remove(() => true); }

  update(t: number, camera: THREE.Camera) {
    this.remove((v) => t > v.until);
    const at = new THREE.Vector3();
    for (const v of this.visits) {
      // Rising up and sinking back behind the windowsill.
      const up = Math.min(1, (t - v.since) * 4, (v.until - t) * 4), ease = up * up * (3 - 2 * up);
      v.map.offset.y = 1 - ease;
      v.mesh.rotation.z = Math.sin((t - v.since) * 5) * 0.04;
      paneToWorld(v.pane, v.pane.w / 2, v.pane.h, at, 0.25);
      const far = at.distanceTo(camera.position) > 30;
      at.project(camera);
      v.label.place((at.x + 1) / 2 * innerWidth, (1 - at.y) / 2 * innerHeight, at.z < 1 && !far);
    }
    this.swings = this.swings.filter(({ root, since }) => {
      const age = t - since, open = age < 0.16 ? age / 0.16 : age < 1.6 ? 1 + Math.sin((age - 0.16) * 14) * 0.06 * Math.exp(-(age - 0.16) * 4) : Math.max(0, 1 - (age - 1.6) / 0.5);
      root.rotation.y = root.userData.yaw as number - open * 1.9;
      if (age < 2.1) return true;
      this.scene.remove(root);
      root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      return false;
    });
  }
}
