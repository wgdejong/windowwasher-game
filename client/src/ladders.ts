// Draws the ladders: lying down, on someone's shoulder, or against a wall.
import * as THREE from 'three';
import { LADDER_FOOT, LADDER_LEAN, LADDER_LENGTH, type Ladder } from '../../shared/ladder.ts';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { relative, type Pane } from '../../shared/street.ts';

function buildLadder() {
  const g = new THREE.Group();
  const rail = new THREE.MeshStandardMaterial({ color: '#c9d2d8', roughness: 0.3, metalness: 0.75 }), rung = new THREE.MeshStandardMaterial({ color: '#ef8f2c', roughness: 0.5 });
  const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number) => {
    const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.02), m);
    b.position.set(x, y, 0);
    b.castShadow = true;
    g.add(b);
  };
  // The ladder runs along y, with its middle at the origin.
  for (const s of [1, -1]) box(rail, 0.06, LADDER_LENGTH, 0.09, s * 0.24, 0);
  for (let y = -LADDER_LENGTH / 2 + 0.25; y < LADDER_LENGTH / 2; y += 0.34) box(rung, 0.46, 0.05, 0.06, 0, y);
  return g;
}

export class LadderViews {
  private scene: THREE.Scene;
  private views: { data: Ladder; mesh: THREE.Group }[] = [];
  constructor(scene: THREE.Scene) { this.scene = scene; }

  load(list: Ladder[]) {
    while (this.views.length > list.length) this.scene.remove(this.views.pop()!.mesh);
    list.forEach((data, i) => {
      if (this.views[i]) { this.views[i].data = data; return; }
      const mesh = buildLadder();
      mesh.rotation.order = 'YXZ';
      this.scene.add(mesh);
      this.views.push({ data, mesh });
    });
  }

  update(carrier: (id: number) => THREE.Object3D | undefined, hideAt: Pane | null) {
    for (const { data: l, mesh } of this.views) {
      mesh.visible = !(hideAt && l.pane >= 0 && Math.abs(relative(hideAt, l.x, l.z).right) < hideAt.w && Math.abs(relative(hideAt, l.x, l.z).out) < 3);
      const root = l.by ? carrier(l.by) : undefined;
      if (root) {
        // On the right shoulder, in the walking direction.
        const y = root.rotation.y;
        mesh.position.set(root.position.x - Math.cos(y) * 0.38, root.position.y + 1.42, root.position.z + Math.sin(y) * 0.38);
        mesh.rotation.set(Math.PI / 2, y, 0);
      } else if (l.pane >= 0) {
        const lean = Math.atan2(LADDER_FOOT - 0.15, LADDER_LEAN), half = Math.sin(lean) * LADDER_LENGTH / 2;
        mesh.position.set(l.x + Math.sin(l.yaw) * half, Math.cos(lean) * LADDER_LENGTH / 2, l.z + Math.cos(l.yaw) * half);
        mesh.rotation.set(lean, l.yaw, 0);
      } else {
        mesh.position.set(l.x, 0.1, l.z);
        mesh.rotation.set(Math.PI / 2, l.yaw, 0);
      }
    }
  }
}
