// Het poppetje: een bolle glazenwasser met pet, snor en rollende ogen. Kijkt standaard naar +z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLORS } from '../../shared/protocol.ts';

const SKIN = ['#f2c9a0', '#c98d5f', '#8d5a3a', '#f7d9bd', '#a9714b'];

const EMOTE_TIME = 2.6;

export class Figure {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private pupils: THREE.Mesh[] = [];
  private stride = 0;
  private walk = 0;
  private fall = 0;
  private pushing = 0;
  private time = Math.random() * 10;
  /** De agent heeft geen emmer. */
  private water?: THREE.Mesh;
  private rock!: THREE.Mesh;
  private scrub = 0;
  private emoteKind = 0;
  private emoteLeft = 0;

  constructor(color: number, id: number, bot = false, cop = false) {
    const mat = (c: string, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({ color: c, roughness, metalness });
    const overall = mat(cop ? '#1d3c7d' : COLORS[color]!, 0.8), skin = bot ? mat('#aebcc6', 0.3, 0.6) : mat(SKIN[id % SKIN.length]!, 0.55), white = mat(cop ? '#8fb4e8' : '#f7f5ef', 0.85), eye = mat('#ffffff', 0.15), dark = mat('#2b2320', 0.4), metal = mat('#c5ced4', 0.3, 0.8), yellow = mat('#f6c945', 0.45);
    const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    this.root.add(this.body);
    put(this.body, new THREE.CapsuleGeometry(0.33, 0.35, 12, 32), overall, 0, 0.88);
    put(this.body, new THREE.SphereGeometry(0.24, 28, 20), overall, 0, 0.84, 0.19).scale.set(0.95, 1.05, 0.85);
    // Shirt, bretels met knopen, borstzak en riem
    put(this.body, new THREE.SphereGeometry(0.338, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2.1), white, 0, 1.06);
    put(this.body, new RoundedBoxGeometry(0.3, 0.2, 0.06, 3, 0.025), overall, 0, 1.08, 0.315).rotation.x = -0.12;
    for (const s of [1, -1]) {
      const strap = put(this.body, new THREE.TorusGeometry(0.335, 0.032, 8, 28, Math.PI), overall, s * 0.15, 1.08);
      strap.rotation.y = Math.PI / 2;
      strap.scale.x = 1.02;
      put(this.body, new THREE.SphereGeometry(0.03, 12, 10), yellow, s * 0.125, 1.13, 0.35);
    }
    put(this.body, new THREE.TorusGeometry(0.332, 0.03, 10, 36).rotateX(Math.PI / 2), dark, 0, 0.7);
    // Trekker op de rug; de agent heeft die niet.
    if (!cop) {
      put(this.body, new THREE.CapsuleGeometry(0.026, 0.75, 4, 12), dark, 0, 1.05, -0.38).rotation.z = 0.5;
      put(this.body, new RoundedBoxGeometry(0.5, 0.07, 0.07, 3, 0.025), yellow, -0.2, 1.41, -0.38).rotation.z = 0.5;
    }

    this.head.position.y = 1.42;
    this.body.add(this.head);
    put(this.head, new THREE.SphereGeometry(0.29, 36, 26), skin, 0, 0.06);
    for (const s of [1, -1]) put(this.head, new THREE.SphereGeometry(0.07, 16, 12), skin, s * 0.285, 0.04).scale.set(0.6, 1, 0.8);
    put(this.head, new THREE.SphereGeometry(0.075, 20, 16), mat('#e07a62', 0.45), 0, 0.02, 0.31);
    for (const s of [1, -1]) {
      put(this.head, new THREE.SphereGeometry(0.105, 24, 18), eye, s * 0.11, 0.15, 0.22);
      this.pupils.push(put(this.head, new THREE.SphereGeometry(0.048, 16, 12), mat('#16110f', 0.08), s * 0.11, 0.15, 0.305));
      put(this.head, new THREE.CapsuleGeometry(0.042, 0.11, 8, 16), dark, s * 0.085, -0.075, 0.27).rotation.z = s * 1.15;
      put(this.head, new THREE.SphereGeometry(0.04, 14, 10), dark, s * 0.165, -0.085, 0.255);
      put(this.head, new THREE.CapsuleGeometry(0.017, 0.08, 6, 10), dark, s * 0.12, 0.275, 0.285).rotation.z = Math.PI / 2 + s * 0.2;
    }
    put(this.head, new THREE.SphereGeometry(0.31, 36, 16, 0, Math.PI * 2, 0, Math.PI / 2), overall, 0, 0.22);
    put(this.head, new THREE.TorusGeometry(0.303, 0.02, 10, 40).rotateX(Math.PI / 2), overall, 0, 0.225);
    put(this.head, new THREE.SphereGeometry(0.035, 14, 10), overall, 0, 0.53);
    const badge = put(this.head, new THREE.CylinderGeometry(0.075, 0.075, 0.02, 24).rotateX(Math.PI / 2), yellow, 0, 0.38, 0.27);
    badge.rotation.x = -0.55;
    put(this.head, new THREE.CylinderGeometry(0.2, 0.2, 0.035, 32), overall, 0, 0.245, 0.25).rotation.x = 0.12;

    if (bot) {
      // Antenne op de pet, zodat je een computerspeler meteen herkent.
      put(this.head, new THREE.CylinderGeometry(0.014, 0.018, 0.3, 10), metal, 0, 0.67);
      put(this.head, new THREE.SphereGeometry(0.055, 18, 14), new THREE.MeshStandardMaterial({ color: '#7dffb0', emissive: '#2fe07a', emissiveIntensity: 1.2, roughness: 0.3 }), 0, 0.84);
    }

    for (const s of [1, -1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.16, 0.55, 0);
      put(leg, new THREE.CapsuleGeometry(0.11, 0.25, 8, 20), overall, 0, -0.22);
      put(leg, new THREE.TorusGeometry(0.105, 0.028, 8, 24).rotateX(Math.PI / 2), overall, 0, -0.38);
      put(leg, new RoundedBoxGeometry(0.21, 0.15, 0.36, 4, 0.065), dark, 0, -0.475, 0.06);
      put(leg, new RoundedBoxGeometry(0.22, 0.04, 0.38, 2, 0.018), yellow, 0, -0.53, 0.06);
      this.legs.push(leg);
      const arm = new THREE.Group();
      arm.position.set(s * 0.36, 1.15, 0);
      put(arm, new THREE.CapsuleGeometry(0.085, 0.34, 8, 20), white, 0, -0.2);
      put(arm, new THREE.TorusGeometry(0.082, 0.022, 8, 20).rotateX(Math.PI / 2), white, 0, -0.36);
      put(arm, new THREE.SphereGeometry(0.105, 20, 16), skin, 0, -0.45);
      put(arm, new THREE.CapsuleGeometry(0.033, 0.06, 6, 12), skin, -s * 0.06, -0.43, 0.085).rotation.x = 0.7;
      this.arms.push(arm);
      if (s === -1) {
        this.rock = put(arm, new THREE.DodecahedronGeometry(0.12), new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.95, flatShading: true }), 0, -0.58, 0.04);
        this.rock.visible = false;
      }
      if (s === 1 && !cop) {
        // Emmer aan de linkerhand
        put(arm, new THREE.CylinderGeometry(0.17, 0.13, 0.26, 32, 1, true), new THREE.MeshStandardMaterial({ color: '#2f7fc4', side: THREE.DoubleSide, roughness: 0.35 }), 0.06, -0.64);
        put(arm, new THREE.TorusGeometry(0.17, 0.013, 8, 32).rotateX(Math.PI / 2), metal, 0.06, -0.51);
        put(arm, new THREE.TorusGeometry(0.165, 0.009, 8, 24, Math.PI), metal, 0.06, -0.51).scale.y = 0.5;
        put(arm, new THREE.CylinderGeometry(0.13, 0.13, 0.02, 32), mat('#2c6796'), 0.06, -0.76);
        this.water = put(arm, new THREE.CylinderGeometry(0.15, 0.15, 0.02, 32), mat('#bfe9fb', 0.08), 0.06, -0.64);
      }
      this.body.add(leg, arm);
    }
  }

  private hat = 0;
  private hatParts: THREE.Group | null = null;
  /** Naamlabel boven de hoed houden. */
  get top() { return this.hat ? 2.7 : 2.15; }
  private spinner: THREE.Object3D | null = null;
  /** Hoed uit de winkel, bovenop de pet; zie HATS. */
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

  /** Over de gewone houding heen; loopt vloeiend in en uit. */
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
      pose(right, 0, -2.6 + Math.sin(t * 13) * 0.4);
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
      // Wijzen en schudden van het lachen.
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

    const swing = Math.sin(this.stride) * Math.min(1, this.walk * 1.6);
    const flail = this.fall * Math.sin(this.time * 24);
    // Omvallen: achterover, met trappelende armen en benen.
    this.body.rotation.x = -this.fall * 1.5 + this.walk * 0.12;
    this.body.rotation.z = swing * 0.1;
    this.body.position.y = this.fall * 0.3 + Math.abs(Math.cos(this.stride)) * this.walk * 0.09 + Math.sin(this.time * 2.2) * 0.008;
    this.head.rotation.z = -swing * 0.14 + flail * 0.2;

    this.scrub += ((washing ? 1 : 0) - this.scrub) * ease(10);
    if (this.water) {
      this.water.visible = water > 0.02;
      this.water.position.y = -0.75 + water * 0.21;
    }

    const reach = Math.sin(Math.min(1, this.pushing / 0.35) * Math.PI);
    [1, -1].forEach((s, i) => {
      this.legs[i]!.rotation.x = airborne && !stunned ? s * 0.6 : s * swing * 0.95 + s * flail * 0.8 - this.fall * 0.5;
      this.arms[i]!.rotation.x = -s * swing * 0.9 - reach * 1.6 - s * flail - (airborne ? 1.1 : 0);
      this.arms[i]!.rotation.z = s * (0.18 + this.fall * 1.2 + (airborne ? 0.9 : 0));
      if (s === -1) {
        // Zemen: rechterarm omhoog en heen en weer.
        this.arms[i]!.rotation.x -= this.scrub * 2.3;
        this.arms[i]!.rotation.z += this.scrub * Math.sin(this.time * 9) * 0.5;
      }
      if (climbing) {
        // Hand over hand, afhankelijk van hoe hoog je staat.
        const grip = Math.sin(y * 7) * s;
        this.legs[i]!.rotation.x = -0.5 - grip * 0.45;
        if (!washing || s === 1) this.arms[i]!.rotation.x = -2.5 + grip * 0.35;
      } else if (carrying && s === -1) {
        this.arms[i]!.rotation.x = -2.7;
        this.arms[i]!.rotation.z = -0.1;
      }
      const roll = this.fall > 0.2 ? this.time * 16 * s : 0;
      const r = this.fall > 0.2 ? 0.04 : 0.018 * this.walk;
      this.pupils[i]!.position.x = s * 0.11 + Math.cos(roll + this.stride) * r;
      this.pupils[i]!.position.y = 0.15 + Math.sin(roll + this.stride * 2) * r;
    });
    this.poseEmote(dt, stunned || washing || climbing || this.walk > 0.4);
  }
}
