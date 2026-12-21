// De hond en de vogel die een raam uitkiest: hoe ze eruitzien en bewegen. Wat ze doen, bepaalt de server.
import * as THREE from 'three';
import { angleDelta } from '../../shared/movement.ts';
import { inFront, panes, type Pane } from '../../shared/street.ts';
import { paneToWorld } from './washing.ts';
import { buildBird } from './world.ts';

function buildDog() {
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  const mat = (color: string, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
  const fur = mat('#c98a4b'), white = mat('#f6efe2'), dark = mat('#3a2a20', 0.5), red = mat('#e8483f', 0.5), pink = mat('#f08a93', 0.5);
  const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  root.add(body);
  put(body, new THREE.CapsuleGeometry(0.19, 0.42, 10, 24).rotateX(Math.PI / 2), fur, 0, 0.5, 0);
  put(body, new THREE.SphereGeometry(0.18, 20, 16).scale(0.85, 0.95, 1), white, 0, 0.45, 0.24);
  put(body, new THREE.TorusGeometry(0.14, 0.03, 10, 24), red, 0, 0.66, 0.34).rotation.x = -0.7;
  head.position.set(0, 0.82, 0.42);
  body.add(head);
  put(head, new THREE.SphereGeometry(0.2, 24, 18), fur, 0, 0, 0);
  put(head, new THREE.CapsuleGeometry(0.095, 0.12, 8, 18).rotateX(Math.PI / 2), white, 0, -0.05, 0.2);
  put(head, new THREE.SphereGeometry(0.05, 14, 10), dark, 0, 0, 0.34);
  put(head, new THREE.BoxGeometry(0.08, 0.02, 0.17), pink, 0.03, -0.15, 0.24).rotation.x = 0.5;
  for (const s of [1, -1]) {
    put(head, new THREE.SphereGeometry(0.05, 14, 10), mat('#ffffff', 0.2), s * 0.085, 0.07, 0.15);
    put(head, new THREE.SphereGeometry(0.028, 12, 8), dark, s * 0.085, 0.07, 0.19);
  }
  const ears = [1, -1].map((s) => {
    const ear = new THREE.Group();
    ear.position.set(s * 0.16, 0.12, 0);
    put(ear, new THREE.SphereGeometry(0.1, 16, 12).scale(0.4, 1.3, 0.8), dark, s * 0.03, -0.1, 0);
    head.add(ear);
    return ear;
  });
  const legs = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => {
    const leg = new THREE.Group();
    leg.position.set(sx! * 0.11, 0.42, sz! * 0.24);
    put(leg, new THREE.CapsuleGeometry(0.055, 0.24, 6, 14), fur, 0, -0.17, 0);
    put(leg, new THREE.SphereGeometry(0.07, 14, 10).scale(1, 0.7, 1.3), white, 0, -0.36, 0.02);
    body.add(leg);
    return leg;
  });
  const tail = new THREE.Group();
  tail.position.set(0, 0.6, -0.36);
  put(tail, new THREE.CapsuleGeometry(0.045, 0.26, 6, 14), fur, 0, 0.16, 0);
  put(tail, new THREE.SphereGeometry(0.055, 14, 10), white, 0, 0.33, 0);
  body.add(tail);
  return { root, body, head, ears, legs, tail };
}

type Sample = { time: number; at: [number, number, number, number] | null };

export class Critters {
  readonly dog = new THREE.Vector3();
  readonly bird = new THREE.Vector3();
  /** Raam waar de vogel nu boven zit of naartoe vliegt. */
  target: Pane | null = null;
  private dogView = buildDog();
  private birdView = buildBird('#f4f4f0');
  private samples: Sample[] = [];
  private stride = 0;
  private seat = new THREE.Vector3();
  private from = new THREE.Vector3();
  /** Kijkrichting naar de gevel waar hij zit. */
  private yaw = 0;
  private lands = 0;
  private leaves = 0;

  constructor(scene: THREE.Scene) {
    this.dogView.root.visible = this.birdView.g.visible = false;
    this.dogView.body.rotation.order = 'YXZ';
    this.birdView.g.scale.setScalar(1.15);
    this.birdView.g.traverse((o) => { o.castShadow = true; });
    scene.add(this.dogView.root, this.birdView.g);
  }

  get dogHere() { return this.dogView.root.visible; }

  snap(time: number, at: Sample['at']) {
    this.samples.push({ time, at });
    if (this.samples.length > 30) this.samples.shift();
  }
  reset() { this.samples = []; this.target = null; this.birdView.g.visible = false; }

  /** `t` is lokale tijd. Hij komt van boven de straat aanvliegen en gaat op de bovenkant van het kozijn zitten. */
  birdComes(w: number, u: number, t: number) {
    const p = panes[w]!;
    this.target = p;
    paneToWorld(p, u, p.h, this.seat, 0.075);
    this.seat.y += 0.42;
    this.yaw = p.yaw;
    const start = inFront(p, Math.random() < 0.5 ? 14 : -14, 8.5);
    this.from.set(start.x, 11, start.z);
    this.bird.copy(this.from);
    this.lands = t + 1.8;
    this.leaves = 0;
  }
  birdGoes(t: number) { if (this.target) { this.target = null; this.leaves = t; } }

  update(t: number, serverTime: number, dt: number) {
    this.updateDog(serverTime, dt);
    this.updateBird(t);
  }

  private updateBird(t: number) {
    const { g, wings } = this.birdView, sitting = this.target !== null && t >= this.lands;
    g.visible = this.target !== null || (this.leaves > 0 && t < this.leaves + 2.5);
    if (!g.visible) return;
    const out = this.target ? 0 : t - this.leaves;
    if (sitting) {
      // Billen naar het raam, en ongeduldig wiebelen.
      this.bird.copy(this.seat);
      this.bird.y += Math.abs(Math.sin(t * 5)) * 0.04;
      g.rotation.set(Math.sin(t * 3) * 0.1 - 0.15, this.yaw + Math.PI, 0);
    } else if (this.target) {
      const k = 1 - Math.max(0, (this.lands - t) / 1.8), e = k * k * (3 - 2 * k);
      this.bird.lerpVectors(this.from, this.seat, e);
      g.rotation.set(0.25, Math.atan2(this.seat.x - this.from.x, this.seat.z - this.from.z), 0);
    } else {
      const to = inFront({ x: 0, z: 0, yaw: this.yaw }, 4, 7);
      this.bird.set(this.seat.x + to.x * out, this.seat.y + out * 4.5, this.seat.z + to.z * out);
      g.rotation.set(-0.5, Math.atan2(to.x, to.z), 0);
    }
    g.position.copy(this.bird);
    // Zittend liggen de vleugels opgevouwen tegen het lijf.
    const flap = sitting ? -0.75 : Math.sin(t * 26) * 0.9;
    wings.forEach((w, i) => {
      w.rotation.z = i ? -flap : flap;
      w.scale.set(sitting ? 0.24 : 1, 1, sitting ? 1.5 : 1);
      w.position.y = sitting ? 0.1 : 0;
    });
  }

  private updateDog(time: number, dt: number) {
    const s = this.samples, v = this.dogView;
    while (s.length > 2 && s[1]!.time <= time) s.shift();
    const a = s[0]?.at, b = s[1]?.at ?? a;
    v.root.visible = !!a && !!b;
    if (!a || !b) return;
    const k = s[1] ? Math.max(0, Math.min(1, (time - s[0]!.time) / (s[1].time - s[0]!.time))) : 0, mix = (i: 0 | 1 | 2) => a[i] + (b[i] - a[i]) * k;
    const moved = Math.hypot(mix(0) - this.dog.x, mix(2) - this.dog.z);
    this.dog.set(mix(0), mix(1), mix(2));
    v.root.position.copy(this.dog);
    v.root.rotation.y = a[3] + angleDelta(a[3], b[3]) * k;
    const speed = Math.min(1, dt > 0 ? moved / dt / 6 : 0);
    this.stride += dt * 19 * speed;
    const gallop = Math.sin(this.stride);
    v.body.position.y = Math.abs(gallop) * 0.1 * speed;
    v.body.rotation.x = Math.cos(this.stride) * 0.14 * speed;
    v.head.rotation.x = -v.body.rotation.x * 0.8;
    v.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(this.stride + (i > 1 ? 2.4 : 0) + (i % 2) * 0.35) * 0.95 * speed; });
    v.ears.forEach((ear, i) => { ear.rotation.z = (i ? -1 : 1) * (0.2 + Math.abs(gallop) * 0.8 * speed); });
    v.tail.rotation.set(-0.5, 0, Math.sin(time * 22) * 0.6);
  }
}
