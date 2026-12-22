// All sounds are generated on the spot by the browser; there are no sound files.
import * as THREE from 'three';

const HEARING = 40, VOLUME = 0.9;

export class Sound {
  muted = (localStorage.getItem('sound') ?? (localStorage.getItem('geluid') === 'uit' ? 'off' : 'on')) === 'off';
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private ear = new THREE.Vector3();
  private right = new THREE.Vector3(1, 0, 0);
  private nextChirp = 3;
  private readyAt = new Map<string, number>();

  constructor() {
    try { this.ctx = new AudioContext(); } catch { return; } // without a sound card you simply play in silence
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : VOLUME;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Browsers only allow sound after a click or key press.
    const wake = () => { if (ctx.state === 'suspended') void ctx.resume(); };
    wake();
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('sound', this.muted ? 'off' : 'on');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : VOLUME, this.ctx.currentTime, 0.03);
    return this.muted;
  }

  /** Every frame: where your ears are, and now and then a bird. */
  update(t: number, camera: THREE.Camera) {
    this.ear.copy(camera.position);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    if (t < this.nextChirp) return;
    this.nextChirp = t + 2.5 + Math.random() * 6;
    const f = 2600 + Math.random() * 1500, n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.tone(f, f * (1.15 + Math.random() * 0.25), 0.07, 0.035, { delay: i * 0.11, pan: Math.sin(t * 7) * 0.8 });
  }

  /** Once per `gap` seconds, otherwise it turns to mush. */
  private once(key: string, gap: number) {
    const t = performance.now() / 1000;
    if (t < (this.readyAt.get(key) ?? 0)) return false;
    this.readyAt.set(key, t + gap);
    return true;
  }

  private play(source: AudioScheduledSourceNode, end: AudioNode, dur: number, volume: number, o: Options) {
    const ctx = this.ctx!, start = ctx.currentTime + (o.delay ?? 0);
    let pan = o.pan ?? 0;
    if (o.at) {
      const to = o.at.clone().sub(this.ear), d = to.length();
      volume *= d > HEARING ? 0 : 1 / (1 + (d / 7) ** 1.6);
      pan = d > 0.5 ? Math.max(-0.8, Math.min(0.8, to.dot(this.right) / d)) : 0;
    }
    if (volume < 0.0015) return;
    const gain = ctx.createGain(), panner = ctx.createStereoPanner();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.012, dur / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    panner.pan.value = pan;
    end.connect(gain).connect(panner).connect(this.master);
    if (source instanceof AudioBufferSourceNode) source.start(start, Math.random() * 0.5); else source.start(start);
    source.stop(start + dur + 0.02);
    source.onended = () => panner.disconnect();
  }
  private get on() { return this.ctx?.state === 'running' && !this.muted; }

  private tone(from: number, to: number, dur: number, volume: number, o: Options & { type?: OscillatorType } = {}) {
    if (!this.on) return;
    const ctx = this.ctx!, osc = ctx.createOscillator(), start = ctx.currentTime + (o.delay ?? 0);
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + dur);
    this.play(osc, osc, dur, volume, o);
  }
  private hiss(from: number, to: number, dur: number, volume: number, o: Options & { q?: number } = {}) {
    if (!this.on) return;
    const ctx = this.ctx!, src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), start = ctx.currentTime + (o.delay ?? 0);
    src.buffer = this.noise;
    src.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = o.q ?? 1;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + dur);
    src.connect(filter);
    this.play(src, filter, dur, volume, o);
  }

  soap(who: number, at?: THREE.Vector3) {
    if (this.once(`soap${who}`, 0.13)) this.hiss(900 + Math.random() * 500, 1500, 0.16, 0.16, { at, q: 0.8 });
  }
  squeak(who: number, at?: THREE.Vector3) {
    if (!this.once(`squeak${who}`, 0.17)) return;
    const f = 950 + Math.random() * 500;
    this.tone(f, f * (1.2 + Math.random() * 0.5), 0.17, 0.045, { at, type: 'triangle' });
    this.hiss(2600, 3400, 0.15, 0.05, { at, q: 3 });
  }
  splash(at?: THREE.Vector3) {
    this.hiss(1800, 350, 0.45, 0.55, { at, q: 0.6 });
    for (let i = 0; i < 4; i++) this.tone(500 + Math.random() * 500, 1100, 0.07, 0.08, { at, delay: 0.12 + i * 0.07 });
  }
  fill() {
    this.hiss(700, 1500, 0.7, 0.3, { q: 1.2 });
    for (let i = 0; i < 7; i++) this.tone(260 + i * 55, 420 + i * 80, 0.08, 0.1, { delay: i * 0.085 });
  }
  shove(at?: THREE.Vector3) { this.hiss(500, 1300, 0.16, 0.22, { at, q: 0.9 }); }
  thud(at?: THREE.Vector3) {
    this.tone(170, 45, 0.28, 0.7, { at });
    this.tone(380, 900, 0.16, 0.14, { at, type: 'square', delay: 0.04 });
  }
  clean(at?: THREE.Vector3) { [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, f, 0.35, 0.13, { at, delay: i * 0.07 })); }
  bark(at?: THREE.Vector3, times = 2) {
    for (let i = 0; i < times; i++) {
      this.tone(520, 210, 0.13, 0.28, { at, type: 'sawtooth', delay: i * 0.24 });
      this.hiss(1100, 500, 0.12, 0.35, { at, delay: i * 0.24 });
    }
  }
  whine(at?: THREE.Vector3) { for (let i = 0; i < 3; i++) this.tone(1300, 750, 0.15, 0.1, { at, delay: i * 0.17 }); }
  coo(at?: THREE.Vector3) { for (let i = 0; i < 3; i++) this.tone(430, i === 1 ? 620 : 380, 0.2, 0.4, { at, type: 'triangle', delay: i * 0.23 }); }
  flutter(at?: THREE.Vector3) { for (let i = 0; i < 6; i++) this.hiss(900, 500, 0.06, 0.3, { at, delay: i * 0.07 }); }
  splat(at?: THREE.Vector3) {
    this.tone(700, 110, 0.16, 0.3, { at, type: 'triangle' });
    this.hiss(700, 250, 0.2, 0.5, { at });
  }
  glass(at?: THREE.Vector3) {
    this.hiss(5200, 2600, 0.5, 0.75, { at, q: 0.7 });
    for (let i = 0; i < 12; i++) this.tone(2200 + Math.random() * 3200, 1800 + Math.random() * 2600, 0.12, 0.1, { at, delay: 0.03 + Math.random() * 0.55, type: 'triangle' });
  }
  clonk(at: THREE.Vector3, metal: boolean) {
    this.tone(metal ? 620 : 210, metal ? 480 : 90, metal ? 0.3 : 0.1, 0.35, { at, type: metal ? 'triangle' : 'sine' });
  }
  swish(at?: THREE.Vector3) { this.hiss(600, 1900, 0.2, 0.2, { at, q: 1.4 }); }
  private high = false;
  siren(at: THREE.Vector3) {
    if (!this.once('siren', 0.62)) return;
    const f = (this.high = !this.high) ? 470 : 352;
    this.tone(f, f * 1.001, 0.6, 0.3, { at: at.clone(), type: 'triangle' });
    this.tone(f * 2, f * 2.002, 0.6, 0.06, { at: at.clone(), type: 'square' });
  }
  /** Rain and gusts of wind, for as long as the storm lasts. */
  storm() {
    if (this.once('rain', 0.45)) this.hiss(3200, 2900, 0.8, 0.07, { q: 0.4 });
    if (this.once('wind', 1.9)) { const f = 260 + Math.random() * 160; this.hiss(f, f * 2.2, 1.3, 0.3, { q: 2.5, pan: Math.random() - 0.5 }); this.hiss(f * 2.2, f, 1.4, 0.24, { q: 2.5, delay: 1.1 }); }
  }
  coins(gain: boolean) {
    if (gain) [1568, 2093, 2637].forEach((f, i) => this.tone(f, f, 0.16, 0.09, { type: 'triangle', delay: i * 0.06 }));
    else this.tone(330, 180, 0.3, 0.16, { type: 'triangle' });
  }
  alarm() { for (let i = 0; i < 2; i++) [659, 880].forEach((f, j) => this.tone(f, f, 0.17, 0.17, { type: 'triangle', delay: i * 0.42 + j * 0.19 })); }
  creak(at?: THREE.Vector3) { this.tone(240, 520, 0.4, 0.13, { at, type: 'sawtooth' }); }
  hello(at: THREE.Vector3, cross: boolean) { (cross ? [240, 200, 215, 170] : [330, 420, 370, 470]).forEach((f, i) => this.tone(f, f * (cross ? 0.85 : 1.15), 0.12, 0.13, { at, type: 'sawtooth', delay: i * 0.13 })); }
  door() { this.tone(130, 50, 0.22, 0.6); this.hiss(700, 250, 0.14, 0.4); }
  cell() { this.tone(95, 42, 0.6, 0.6, { type: 'triangle' }); for (const f of [410, 633, 978]) this.tone(f, f * 0.985, 0.9, 0.12); }
  emote(e: number, at?: THREE.Vector3) {
    const say = (notes: number[], step: number, type: OscillatorType = 'triangle') => notes.forEach((f, i) => this.tone(f, f * 1.12, step * 0.9, 0.15, { at, type, delay: i * step }));
    if (e === 0) say([520, 700], 0.14);
    else if (e === 1) say([520, 660, 780, 1040], 0.1);
    else if (e === 2) say([392, 523, 392, 587, 392, 659], 0.16);
    else say([760, 700, 640, 600, 560], 0.11, 'sawtooth');
  }
  begin() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.22, 0.2, { type: 'triangle', delay: i * 0.14 })); }
  end(won: boolean) {
    if (won) [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, f, i === 5 ? 0.7 : 0.2, 0.22, { type: 'triangle', delay: i * 0.14 }));
    else [392, 370, 349, 294].forEach((f, i) => this.tone(f, i === 3 ? f * 0.8 : f * 0.97, i === 3 ? 0.8 : 0.28, 0.16, { type: 'sawtooth', delay: i * 0.28 }));
  }
}

interface Options { at?: THREE.Vector3 | undefined; delay?: number; pan?: number }
