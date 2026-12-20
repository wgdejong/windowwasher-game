// Beeldkwaliteit: de renderer, de extra effecten en het automatisch terugschakelen op tragere computers.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export const QUALITIES = ['laag', 'normaal', 'hoog'] as const;
export type Quality = typeof QUALITIES[number];
export interface Level { ratio: number; shadow: number; grass: number; effects: boolean }

const LEVELS: Record<Quality, Level> = {
  laag: { ratio: 1, shadow: 1024, grass: 0.15, effects: false },
  normaal: { ratio: 1.5, shadow: 2048, grass: 0.5, effects: false },
  hoog: { ratio: 2, shadow: 4096, grass: 1, effects: true },
};
/** Onder dit aantal beelden per seconde schakelt 'automatisch' een stap terug. */
const MIN_FPS = 42;

export class View {
  readonly renderer: THREE.WebGLRenderer;
  onLevel: (level: Level) => void = () => {};
  quality: Quality;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private auto: boolean;
  private frames = 0;
  /** Snelheid vóór de laatste stap terug. */
  private before = 0;
  private seconds = -3; // eerst laden en opwarmen, dan pas meten

  constructor(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera, choice: string | null) {
    this.scene = scene;
    this.camera = camera;
    this.auto = !QUALITIES.includes(choice as Quality);
    this.quality = this.auto ? 'hoog' : choice as Quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    addEventListener('resize', () => this.resize());
  }

  apply(quality: Quality) {
    this.quality = quality;
    const level = LEVELS[quality];
    this.composer?.passes.forEach((p) => p.dispose());
    this.composer?.dispose();
    this.composer = null;
    if (level.effects) {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      const shade = new GTAOPass(this.scene, this.camera, 1, 1);
      shade.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1, scale: 1.1, samples: 12 });
      shade.blendIntensity = 0.85;
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(shade);
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.5, 1));
      this.composer.addPass(new OutputPass());
    }
    this.resize();
    this.onLevel(level);
  }

  private resize() {
    const ratio = Math.min(devicePixelRatio, LEVELS[this.quality].ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (this.auto) this.measure(dt);
  }

  private measure(dt: number) {
    // Een tabblad op de achtergrond of één lange hapering zegt niets over de snelheid.
    if (document.hidden || dt >= 0.1 && this.seconds < 0) { this.frames = 0; this.seconds = Math.min(this.seconds, 0); return; }
    this.seconds += dt;
    if (this.seconds < 0) return;
    this.frames++;
    if (this.seconds < 3) return;
    const fps = this.frames / this.seconds, step = QUALITIES.indexOf(this.quality);
    this.frames = 0;
    this.seconds = 0;
    if (this.before && fps < this.before * 1.15) {
      // Terugschakelen hielp niet: dan ligt het niet aan de graphics (bijvoorbeeld een scherm op 30 Hz).
      this.auto = false;
      this.apply(QUALITIES[step + 1]!);
      return;
    }
    this.before = 0;
    if (fps >= MIN_FPS || step === 0) return;
    this.before = fps;
    this.seconds = -2;
    this.apply(QUALITIES[step - 1]!);
  }
}
