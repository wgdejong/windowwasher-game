// Spellus: besturing, vooruit rekenen voor jezelf, vloeiend tonen van de anderen, en de camera.
import * as THREE from 'three';
import { CLIMB_TOP, ladderNear, upperPaneAt, type Ladder } from '../../shared/ladder.ts';
import { BUCKET_BIGGER, NO_GEAR, TOOL_WIDER, type Levels } from '../../shared/gear.ts';
import { HELD, JAIL, SENTENCE, stoneNear, throwStone } from '../../shared/stone.ts';
import { EMOTES, nearBird } from '../../shared/mishap.ts';
import { angleDelta, DT, newState, step, type MoveInput, type MoveState } from '../../shared/movement.ts';
import type { EventKind, PlayerInfo, ServerMsg } from '../../shared/protocol.ts';
import { buildings, colliders, fountain, houses, inFront, paneAt, panes, props, relative, STATION, taps, unturn, van, waterAt, type Pane } from '../../shared/street.ts';
import { BUCKET_CELLS, SPONGE_WATER, TOOL_SPEED, type Segment, type Tool } from '../../shared/wash.ts';
import { Critters } from './critters.ts';
import { Figure, lookOf } from './figure.ts';
import {
  addChat, blink, chatOpen, foam, showEarned, showEvent, showJail, Label, notice, resultOpen, setupChat, showPlayers, showPrompt, showResult, showRound, showWater, showMarker, toast,
} from './hud.ts';
import { LadderViews } from './ladders.ts';
import { drawMap } from './map.ts';
import { connect } from './net.ts';
import { PoliceView } from './police.ts';
import { ResidentViews } from './residents.ts';
import { ShopView } from './shop.ts';
import { Sound } from './sound.ts';
import { View } from './view.ts';
import { paneToWorld, Sparks, Tools, Washing } from './washing.ts';
import { buildWorld } from './world.ts';

/** Anderen worden iets in het verleden getoond, zodat er altijd twee standen zijn om tussen te bewegen. */
const VIEW_DELAY = 0.14;
const EMPTY = 'Je emmer is leeg. Volg het blauwe bordje naar water.';
/** Onder deze stand van de emmer wijst een bordje naar het dichtstbijzijnde water. */
const LOW_WATER = 0.35;
/** Is het dichtstbijzijnde vieze raam verder weg dan dit, dan wijst een bordje ernaartoe. */
const DIRT_FAR = 12;
const EVENTS: Record<EventKind, { name: string; begin: string; end: string }> = {
  storm: { name: 'Storm', begin: 'Storm! Losse ladders waaien om, maar de regen vult je emmer.', end: 'De storm is voorbij.' },
  hitte: { name: 'Hittegolf', begin: 'Hittegolf! Sop droogt snel op, dus trek meteen schoon.', end: 'Het koelt weer af.' },
  vogels: { name: 'Vogelplaag', begin: 'Vogelplaag! Jaag ze weg met F of een natte spons.', end: 'De vogels zijn weer weg.' },
  spoed: { name: 'Spoedklus', begin: '', end: '' },
};
const WATER = [{ x: van.x, y: 2.7, z: van.z }, { x: fountain.x, y: 2.2, z: fountain.z }, ...taps.map((t) => ({ x: t.x, y: 2, z: t.z }))];
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);

interface Sample { time: number; x: number; y: number; z: number; yaw: number; stun: boolean; wash: number; water: number; ladder: number; held: number; stone: boolean }
interface Other { info: PlayerInfo; figure: Figure; label: Label; tools: Tools; samples: Sample[] }

export function startGame(key: string, color: number) {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
  const view = new View(canvas, scene, camera, localStorage.getItem('quality'));
  const world = buildWorld(scene, view.renderer);
  view.onLevel = world.setLevel;
  view.apply(view.quality);
  const washing = new Washing(scene);
  const sparks = new Sparks(scene);
  const critters = new Critters(scene);
  const sound = new Sound();
  const police = new PoliceView(scene, world.policeCar, sparks, sound);
  const residents = new ResidentViews(scene);
  const ladderViews = new LadderViews(scene);
  let ladders: Ladder[] = [];

  // ---------- Spelers ----------

  const players = new Map<number, Other>();
  let me = 0;
  let state = newState(0, 0);
  let previous: MoveState = { ...state };
  let pending: { seq: number; input: MoveInput }[] = [];
  let seq = 0;
  let clock: number | null = null; // servertijd min lokale tijd
  /** Verschil door een correctie van de server; loopt snel terug naar nul zodat je geen sprong ziet. */
  const offset = new THREE.Vector3();
  const now = () => performance.now() / 1000;
  let round = { playing: false, endsAt: 0 };
  let water = 1;
  let stone = false; // in je hand
  let aiming = false; // spons in de aanslag, zolang je T vasthoudt
  let levels: Levels = NO_GEAR;
  let event: { kind: EventKind; until: number; house: number } | null = null;
  /** Ramen waar nog werk aan is; een paar keer per seconde bijgewerkt. */
  let todo: Pane[] = [];
  const bucket = () => BUCKET_CELLS * BUCKET_BIGGER[levels.emmer]!;
  let cellUntil = 0;
  /** Ruiten waar nu een gat in zit. */
  let broken = new Set<number>();
  /** Het raam waar je nu aan werkt. */
  let pane: Pane | null = null;
  let paneSince = 0;

  const addPlayer = (info: PlayerInfo) => {
    const p: Other = { info, figure: new Figure(info.color, lookOf(info.name), info.bot), label: new Label(info.name), tools: new Tools(scene), samples: [] };
    p.figure.root.visible = info.id === me;
    p.figure.setHat(info.hat ?? 0);
    scene.add(p.figure.root);
    players.set(info.id, p);
  };
  const removePlayer = (id: number) => {
    const p = players.get(id);
    if (!p) return;
    scene.remove(p.figure.root);
    p.figure.dispose();
    p.label.remove();
    p.tools.dispose(scene);
    players.delete(id);
  };
  const refreshList = () => showPlayers([...players.values()].map((p) => p.info), me);

  function onMessage(m: ServerMsg) {
    if (m.t === 'welcome') {
      for (const id of [...players.keys()]) removePlayer(id);
      critters.reset();
      police.reset();
      residents.reset();
      me = m.you;
      m.players.forEach(addPlayer);
      shop.setWearing(m.players.find((p) => p.id === me)?.hat ?? 0);
      fresh = true;
      pending = [];
      seq = 0;
      clock = null;
      offset.set(0, 0, 0);
      notice(null);
      refreshList();
    } else if (m.t === 'snap') {
      const sample = m.time - now();
      clock = clock === null || Math.abs(sample - clock) > 0.5 ? sample : clock + (sample - clock) * 0.1;
      const first = seq === 0;
      const old = { x: state.x, y: state.y, z: state.z };
      // Net op een ladder gestapt: kijk naar de gevel.
      if (state.ladder < 0 && m.me.ladder >= 0) { yaw = m.me.yaw; pitch = 0.1; }
      // In de politieauto: kijk vooruit, met de camera achter de auto.
      if (state.held !== HELD.car && m.me.held === HELD.car) { yaw = m.me.yaw; pitch = 0.25; }
      pending = pending.filter((p) => p.seq > m.ack);
      state = { ...m.me };
      if (m.me.held) aiming = false;
      if (m.water < water - 0.1 && m.me.stun > 0) splash(m.me.x, m.me.y, m.me.z);
      if (m.water < 0.001 && water >= 0.001) toast(EMPTY);
      water = m.water;
      // Omver geduwd, of de server vindt dat je niet bij dit raam kunt.
      stone = m.stone;
      if (pane && (m.me.stun > 0 || m.me.held || (m.wash !== pane.index && now() - paneSince > 1))) leavePane(false);
      if (first) previous = { ...state };
      for (const p of pending) { previous = { ...state }; step(state, p.input); }
      if (!first) {
        offset.add(new THREE.Vector3(old.x - state.x, old.y - state.y, old.z - state.z));
        if (offset.length() > 3) offset.set(0, 0, 0);
      }
      critters.snap(m.time, m.dog);
      police.snap(m.time, m.car, m.cop);
      // Onderweg met de politie rijd je mee op het tempo van de server.
      const self = players.get(me);
      if (self) {
        self.samples.push({ ...m.me, time: m.time, stun: false, wash: -1, water: m.water, stone: m.stone });
        if (self.samples.length > 30) self.samples.shift();
      }
      for (const [id, x, y, z, yaw, stun, wash, water, ladder, held, rock] of m.p) {
        const p = players.get(id);
        if (!p) continue;
        p.samples.push({ time: m.time, x, y, z, yaw, stun: stun === 1, wash, water, ladder, held, stone: rock === 1 });
        if (p.samples.length > 30) p.samples.shift();
      }
    } else if (m.t === 'join') {
      addPlayer(m.p);
      addChat(`${m.p.name} doet mee`);
      refreshList();
    } else if (m.t === 'leave') {
      removePlayer(m.id);
      addChat(`${m.name} is weg`);
      refreshList();
    } else if (m.t === 'chat') {
      const p = players.get(m.id);
      if (!p) return;
      p.label.say(m.m);
      addChat(m.m, p.info.name);
    } else if (m.t === 'round') {
      round = { playing: m.playing, endsAt: m.endsAt };
      washing.load(m.cells, m.work);
      leavePane(false);
      if (m.event === 'begin') { showResult(null); toast('Aan de slag! Zoek de vieze ramen.'); sound.begin(); }
      if (m.event === 'end') { showResult(m.result); sound.end(!!m.result?.won); }
      if (!m.playing) critters.birdGoes(now());
    } else if (m.t === 'wipe') {
      washing.confirm(m.w, m.tool, m.seg, m.max, m.wide, m.by === me ? m.n : null);
      if (m.by !== me) {
        players.get(m.by)?.tools.show(panes[m.w]!, m.tool, m.seg[2], m.seg[3], now() + 0.6, TOOL_WIDER[m.wide]!);
        rub(m.by, panes[m.w]!, m.tool);
      }
    } else if (m.t === 'ladders') {
      // Omgewaaid: hij stond tegen een gevel en ligt nu op straat, zonder dat iemand hem pakte.
      m.l.forEach((l, i) => { if (event?.kind === 'storm' && l.pane < 0 && !l.by && (ladders[i]?.pane ?? -1) >= 0) sound.clonk(new THREE.Vector3(l.x, 0.3, l.z), true); });
      ladders = m.l;
      ladderViews.load(ladders);
    } else if (m.t === 'nowipe') {
      washing.drop(m.n);
    } else if (m.t === 'clean') {
      washing.clean(m.w);
      const p = panes[m.w]!;
      sparks.emit(paneToWorld(p, p.w / 2, p.h / 2, new THREE.Vector3(), 0.1), '#fff3a8', 40, p.w, 1.2, 0.5);
      sound.clean(paneToWorld(p, p.w / 2, p.h / 2));
      if (pane === p) { toast('Streeploos!', 1500); leavePane(); }
    } else if (m.t === 'emote') {
      const p = players.get(m.id);
      p?.figure.emote(m.e);
      sound.emote(m.e, p?.figure.root.position);
    } else if (m.t === 'throw') {
      const f = players.get(m.by)?.figure;
      f?.push();
      police.throw(throwStone(...m.from, m.yaw, m.pitch), now(), m.by, m.sponge);
      sound.swish(f?.root.position);
    } else if (m.t === 'splat') {
      police.splat(m.by, new THREE.Vector3(...m.at));
      const by = players.get(m.by)?.info.name ?? 'Iemand';
      if (m.id === me && me) { foam(); toast(`${by} gooit je een spons in je gezicht!`); }
      else if (m.by === me && m.id) toast(`Raak! ${players.get(m.id)?.info.name ?? 'Iemand'} zit onder het schuim.`);
    } else if (m.t === 'soak') {
      washing.soak(m.w, m.u, m.v);
    } else if (m.t === 'dry') {
      washing.dry(m.w);
      if (pane?.index === m.w) toast('Het sop is opgedroogd! Opnieuw soppen.');
    } else if (m.t === 'shop') {
      const change = shop.set(m.money, m.levels);
      levels = m.levels;
      if (change && !fresh) { showEarned(change); sound.coins(change > 0); }
      fresh = false;
    } else if (m.t === 'hats') {
      shop.setHats(m.owned);
    } else if (m.t === 'hat') {
      players.get(m.id)?.figure.setHat(m.hat);
      if (m.id === me) shop.setWearing(m.hat);
    } else if (m.t === 'event') {
      event = m.kind && (m.e === 'begin' || m.e === 'sync') ? { kind: m.kind, until: m.until, house: m.house } : null;
      world.setWeather(event?.kind ?? null);
      if (!m.kind || m.e === 'sync') return;
      if (m.e === 'begin') sound.alarm();
      if (m.kind === 'spoed') {
        if (m.e === 'begin') toast(`Spoedklus! De burgemeester komt op bezoek bij nummer ${m.house + 1}. Maak dat huis op tijd schoon voor € 75.`, 6000);
        if (m.e === 'won') toast(`Nummer ${m.house + 1} blinkt! De burgemeester is onder de indruk.`, 4000);
        if (m.e === 'lost') toast(`Te laat: de burgemeester zag vieze ramen bij nummer ${m.house + 1}.`, 4000);
      } else toast(m.e === 'begin' ? EVENTS[m.kind].begin : EVENTS[m.kind].end, m.e === 'begin' ? 5000 : 2500);
    } else if (m.t === 'resident') {
      const p = panes[m.w]!, at = paneToWorld(p, p.w / 2, p.h / 2);
      residents.act(m.w, m.e, m.n, now());
      if (m.e === 'air') { sound.creak(at); if (state.ladder === m.w) toast('Pas op, dit raam gaat zo open! Spring van de ladder met spatie.', 3000); }
      else if (m.e === 'bonk') { sound.shove(at); sound.clonk(at, false); }
      else sound.hello(at, m.e === 'grump' || m.e === 'angry');
    } else if (m.t === 'broken') {
      broken = new Set(m.l.map((b) => b[0]));
      police.setBroken(m.l);
      if (pane && broken.has(pane.index)) leavePane(false);
    } else if (m.t === 'police') {
      const mine = m.id === me, name = players.get(m.id)?.info.name ?? 'iemand';
      if (m.e === 'come') toast(mine ? 'Rinkeldekinkel! De politie komt eraan…' : `${name} heeft een ruit ingegooid. De politie is onderweg!`, 4000);
      if (m.e === 'arrest') toast(mine ? 'Je bent erbij! Mee naar het bureau.' : `${name} is opgepakt!`);
      if (m.e === 'drive') { if (mine) sound.door(); else toast(`Daar gaat ${name}…`); }
      if (m.e === 'jail' && mine) { cellUntil = now() + (m.left ?? SENTENCE); yaw = angleDelta(0, JAIL.yaw + Math.PI); pitch = 0.16; blink(); sound.cell(); }
      if (m.e === 'free') {
        if (mine) { yaw = JAIL.yaw; pitch = 0.22; blink(); }
        toast(mine ? 'Je bent vrij. Voortaan alleen zemen!' : `${name} is weer vrij.`);
      }
    } else if (m.t === 'bird') {
      critters.birdComes(m.w, m.u, now());
      sound.coo(critters.bird);
      toast('Een vogel heeft het op een schoon raam gemunt! Jaag hem weg met F.', 4000);
    } else if (m.t === 'poop') {
      const p = panes[m.w]!;
      critters.birdGoes(now());
      washing.poop(m.w, m.u);
      sparks.emit(paneToWorld(p, m.u, p.h - 0.2, new THREE.Vector3(), 0.1), '#ffffff', 14, 0.2, 1.2, 6);
      sound.splat(paneToWorld(p, m.u, p.h - 0.2));
      toast('Flats! De vogel heeft een schoon raam geraakt.');
    } else if (m.t === 'shoo') {
      critters.birdGoes(now());
      sound.flutter(critters.bird);
      if (m.by) toast(m.by === me ? 'Weg met die vogel!' : `${players.get(m.by)?.info.name ?? 'Iemand'} heeft de vogel weggejaagd.`);
    } else if (m.t === 'dog') {
      const name = players.get(m.id)?.info.name ?? 'iemand', at = m.e === 'come' ? undefined : critters.dog;
      if (m.e === 'away') { sound.whine(at); toast(m.id === me ? 'Brave hond. Ga maar naar huis!' : `${name} heeft de hond weggestuurd.`); }
      else sound.bark(at, m.e === 'come' ? 3 : 2);
      if (m.e === 'come') toast(m.id === me ? 'De hond heeft jou gekozen! Spring eroverheen of duw met F.' : `Pas op, de hond rent op ${name} af!`, 4000);
      if (m.e === 'hit') {
        const o = players.get(m.id)?.figure.root.position;
        sound.thud(o);
        if (o && m.id !== me) splash(o.x, o.y, o.z);
        toast(m.id === me ? 'De hond was blij je te zien.' : `De hond heeft ${name} omver gelopen.`);
      }
    } else if (m.t === 'push') {
      const pusher = players.get(m.by)?.figure;
      pusher?.push();
      sound.shove(pusher?.root.position);
      for (const id of m.hit) sound.thud(players.get(id)?.figure.root.position);
      for (const id of m.hit) {
        const o = players.get(id)?.figure.root.position;
        if (o && id !== me) splash(o.x, o.y, o.z);
      }
    }
  }

  function splash(x: number, y: number, z: number) {
    const at = new THREE.Vector3(x, y + 0.7, z);
    sparks.emit(at, '#8fdcff', 25, 0.5, 4, 12);
    sound.splash(at);
  }
  function rub(who: number, p: Pane, tool: Tool) {
    const at = who === me ? undefined : paneToWorld(p, p.w / 2, p.h / 2);
    if (tool === 0) sound.soap(who, at); else sound.squeak(who, at);
  }

  /** Net binnen: dan is de eerste stand van de kas geen winst. */
  let fresh = true;
  const shop = new ShopView(NO_GEAR, (item) => send({ t: 'buy', item }), (hat) => send({ t: 'hat', hat }));
  const send = connect(key, color, {
    message: onMessage,
    lost: () => { me = 0; notice('Verbinding kwijt. We proberen het opnieuw…'); },
    ended: (reason) => { me = 0; notice(reason || 'De verbinding is gestopt.', true); },
  });
  setupChat((m) => send({ t: 'chat', m }));

  // ---------- Besturing ----------

  const keys = new Set<string>();
  let yaw = 0, pitch = 0.22;
  addEventListener('keydown', (e) => {
    if (chatOpen() || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'KeyF' && !e.repeat && !shop.open) send({ t: 'push' });
    if (e.code === 'KeyE' && !e.repeat) use();
    if (e.code === 'KeyR' && !e.repeat) grabLadder();
    if (e.code === 'KeyG' && !e.repeat) useStone();
    if (e.code === 'KeyT' && !e.repeat) aimSponge();
    if (e.code === 'KeyB' && !e.repeat) toggleShop();
    if (e.code === 'KeyM' && !e.repeat) toast(sound.toggle() ? 'Geluid uit' : 'Geluid aan', 1200);
    const emote = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (emote && !e.repeat && !pane && !shop.open && EMOTES[Number(emote[1]) - 1]) send({ t: 'emote', e: Number(emote[1]) - 1 });
    if (e.code === 'Escape') { leavePane(); shop.close(); aiming = false; }
    // Boven op de ladder meteen loslaten, ook als je aan het zemen bent.
    if (e.code === 'Space' && pane && state.ladder >= 0) leavePane();
    if (e.code === 'KeyQ' && pane) tool = tool === 0 ? 1 : 0;
    if (MOVE_KEYS.has(e.code)) { keys.add(e.code); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyT') throwSponge();
  });
  addEventListener('blur', () => { keys.clear(); aiming = false; });
  let dragging = false; // rondkijken met een ingedrukte muisknop
  canvas.addEventListener('mousedown', () => { dragging = !pane; });
  addEventListener('mouseup', (e) => { if (!e.buttons) dragging = false; });
  addEventListener('blur', () => { dragging = false; });
  addEventListener('mousemove', (e) => {
    if (pane) { aim(e); return; }
    if (!dragging || !e.buttons) return;
    yaw = angleDelta(0, yaw - e.movementX * 0.0028);
    pitch = Math.max(-0.5, Math.min(1.2, pitch + e.movementY * 0.0024));
  });

  function readInput(): MoveInput {
    if (chatOpen() || pane || shop.open) { keys.clear(); return { mx: 0, mz: 0, run: false, jump: false }; }
    const on = (...c: string[]) => (c.some((k) => keys.has(k)) ? 1 : 0);
    const f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), r = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft');
    // Op een ladder is W altijd omhoog en S omlaag, waar je ook kijkt.
    if (state.ladder >= 0) return { mx: f * Math.sin(panes[state.ladder]!.yaw), mz: f * Math.cos(panes[state.ladder]!.yaw), run: false, jump: on('Space') === 1 };
    const len = Math.hypot(f, r) || 1;
    return {
      mx: (Math.sin(yaw) * f - Math.cos(yaw) * r) / len,
      mz: (Math.cos(yaw) * f + Math.sin(yaw) * r) / len,
      run: on('ShiftLeft', 'ShiftRight') === 1, jump: on('Space') === 1,
    };
  }

  // ---------- Zemen ----------

  let tool: Tool = 0;
  let held = -1; // ingedrukte muisknop
  let lastButton = 0;
  let dab = false; // net ingedrukt: ook zonder beweging één tik geven
  const cursor = { u: 0, v: 0 }, hand = { u: 0, v: 0 };
  const ray = new THREE.Raycaster(), glass = new THREE.Plane(), hit = new THREE.Vector3();

  function nearPane() {
    if (!round.playing || state.stun > 0 || state.carry || state.held) return undefined;
    const p = state.ladder < 0 ? paneAt(state.x, state.y, state.z) : state.y > CLIMB_TOP - 0.15 ? panes[state.ladder] : undefined;
    return p && washing.needsWork(p.index) && !broken.has(p.index) ? p : undefined;
  }

  /** Een vrije ladder onder een bovenraam waar je op kunt klimmen. Een vies benedenraam gaat voor als boven al schoon is. */
  function climbable() {
    if (state.carry || state.ladder >= 0) return undefined;
    const l = ladderNear(ladders, state.x, state.y, state.z);
    if (!l || l.pane < 0 || occupied(l) || (!washing.needsWork(l.pane) && nearPane())) return undefined;
    return l;
  }
  function occupied(l: Ladder) {
    return l.pane >= 0 && [...players.values()].some((p) => p.info.id !== me && p.samples.at(-1)?.ladder === l.pane);
  }
  function placeable() {
    const p = state.carry ? upperPaneAt(state.x, state.y, state.z) : undefined;
    return p && !ladders.some((l) => l.pane === p.index) ? p : undefined;
  }
  function grabLadder() {
    if (!me || pane || state.ladder >= 0 || state.stun > 0) return;
    if (state.carry) { send({ t: 'ladder', a: 'drop' }); return; }
    const l = ladderNear(ladders, state.x, state.y, state.z);
    if (l && occupied(l)) toast('Er staat nog iemand op deze ladder.');
    else if (l) send({ t: 'ladder', a: 'take' });
  }

  const canThrow = () => !pane && !state.held && !state.carry && state.ladder < 0 && state.stun <= 0;
  function useStone() {
    if (me && canThrow()) send({ t: 'stone', yaw, pitch });
  }

  /** T indrukken is mikken, loslaten is gooien. */
  function aimSponge() {
    if (!me || !canThrow() || shop.open) return;
    if (water < SPONGE_WATER) { toast(EMPTY); return; }
    aiming = true;
  }
  function throwSponge() {
    if (aiming && canThrow()) send({ t: 'sponge', yaw, pitch });
    aiming = false;
  }
  const atVan = () => !state.held && waterAt(state.x, state.z) === 'van';
  function toggleShop() {
    if (shop.open) shop.close();
    else if (me && !pane && atVan()) { showResult(null); shop.show(); }
    else if (me && !pane) toast('De winkel is bij de witte bus.');
  }

  function use() {
    if (!me) return;
    if (shop.open) { shop.close(); return; }
    if (resultOpen()) { showResult(null); return; }
    if (state.held) return;
    if (pane) { leavePane(); return; }
    if (placeable()) { send({ t: 'ladder', a: 'place' }); return; }
    if (refillFirst()) { refill(); return; }
    if (climbable()) { send({ t: 'ladder', a: 'climb' }); return; }
    const p = nearPane();
    if (p) {
      pane = p;
      paneSince = now();
      held = -1;
      tool = 0;
      cursor.u = hand.u = p.w / 2;
      cursor.v = hand.v = p.h / 2;
      yaw = p.yaw;
      pitch = 0.22;
      send({ t: 'wash', w: p.index });
    } else if (waterAt(state.x, state.z)) refill();
  }

  /** Met een bijna lege emmer gaat vullen voor, ook als er een vies raam of ladder naast de kraan zit. */
  function refillFirst() { return round.playing && water < LOW_WATER && state.ladder < 0 && waterAt(state.x, state.z) !== null; }
  function refill() {
    send({ t: 'use' });
    if (!round.playing || water > 0.99) return;
    sparks.emit(new THREE.Vector3(state.x, state.y + 0.7, state.z), '#8fdcff', 25, 0.5, 4, 12);
    sound.fill();
  }

  function leavePane(tell = true) {
    if (!pane) return;
    pane = null;
    held = -1;
    if (tell) send({ t: 'wash', w: -1 });
  }

  function promptText() {
    if (!me) return null;
    if (state.held === HELD.led) return 'Je bent opgepakt.';
    if (state.held === HELD.car) return 'Onderweg naar de gevangenis…';
    if (state.held) return null;
    if (aiming) return 'Laat T los om de spons te gooien. Sleep om te mikken.';
    if (stone && canThrow()) return 'G: steen gooien. Sleep om te mikken.';
    if (pane) return 'Links slepen: soppen. Rechts slepen: trekken. Q: wisselen. E: stoppen.';
    if (state.ladder >= 0) return nearPane() ? 'E: raam zemen. S: omlaag.' : 'W: omhoog. S: omlaag. Spatie: loslaten.';
    if (critters.target && nearBird(critters.target, state.x, state.z)) return 'F: vogel wegjagen!';
    if (placeable()) return 'E: ladder neerzetten. R: neerleggen.';
    const l = state.carry ? undefined : ladderNear(ladders, state.x, state.y, state.z);
    const take = l && !occupied(l) ? (l.pane >= 0 ? ' R: ladder meenemen.' : ' R: ladder pakken.') : '';
    if (refillFirst()) return `E: emmer vullen.${take}`;
    if (climbable()) return `E: klimmen.${take}`;
    if (canThrow() && stoneNear(state.x, state.z) && !nearPane()) return 'G: steen pakken.';
    if (nearPane()) return `E: raam zemen.${take}`;
    const source = waterAt(state.x, state.z);
    if (source === 'van' && !round.playing) return 'E: ronde starten. B: winkel.';
    if (source && round.playing && water < 0.99) return `E: emmer vullen.${take}${source === 'van' ? ' B: winkel.' : ''}`;
    if (source === 'van' && !state.carry) return `B: winkel.${take}`;
    if (state.carry) return 'Zet de ladder onder een bovenraam. R: neerleggen.';
    return take.trim() || null;
  }

  /** De plek op het raam onder de aanwijzer. */
  function aim(e: MouseEvent) {
    const p = pane!;
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera);
    glass.setFromNormalAndCoplanarPoint(new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)), paneToWorld(p, 0, 0));
    if (!ray.ray.intersectPlane(glass, hit)) return;
    cursor.u = p.w / 2 + relative(p, hit.x, hit.z).right;
    cursor.v = hit.y - p.y + p.h / 2;
    cursor.u = Math.max(0, Math.min(p.w, cursor.u));
    cursor.v = Math.max(0, Math.min(p.h, cursor.v));
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (!pane || (e.button !== 0 && e.button !== 2)) return;
    aim(e);
    held = e.button;
    // Rechts is altijd de trekker; links wat je met Q hebt gekozen, en na rechts weer de spons.
    if (e.button === 2) tool = 1;
    else if (lastButton === 2) tool = 0;
    lastButton = e.button;
    dab = true;
  });
  addEventListener('mouseup', (e) => { if (e.button === held) held = -1; });
  addEventListener('blur', () => { held = -1; });

  const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

  /** Eén tik zemen: het gereedschap volgt de muis met een maximale snelheid. */
  function washStep(p: Pane) {
    const du = cursor.u - hand.u, dv = cursor.v - hand.v, d = Math.hypot(du, dv);
    if (held === -1 || dab) { hand.u = round4(cursor.u); hand.v = round4(cursor.v); }
    if (held === -1) return;
    const from = { ...hand };
    if (!dab) {
      if (d < 0.004) return;
      const k = Math.min(1, TOOL_SPEED * DT / d);
      hand.u = round4(hand.u + du * k);
      hand.v = round4(hand.v + dv * k);
    }
    dab = false;
    const max = tool === 0 ? Math.floor(water * bucket() + 1e-6) : 9999;
    if (max <= 0) { toast(EMPTY); return; }
    const seg: Segment = [from.u, from.v, hand.u, hand.v];
    rub(me, p, tool);
    send({ t: 'wipe', n: washing.predict(p.index, tool, seg, max, levels.trekker), w: p.index, tool, seg });
  }

  /** Afstand waarop het hele raam in beeld past. */
  function washDistance(p: Pane) {
    const tan = Math.tan(camera.fov * Math.PI / 360);
    return 1.3 * Math.max(p.h / 2 / tan, p.w / 2 / (tan * camera.aspect));
  }

  // ---------- Camera ----------

  // Waar de camera niet doorheen mag: alles wat groot is, plus boomkruinen.
  const solid = [
    ...colliders.filter((b) => Math.min(b.maxX - b.minX, b.maxZ - b.minZ) > 1 && b.h > 1).map((b) => ({ ...b, from: 0, crown: false })),
    ...props.filter((p) => p.kind === 'tree').map((p) => ({ minX: p.x - 1.5, maxX: p.x + 1.5, minZ: p.z - 1.5, maxZ: p.z + 1.5, from: 1.7, h: 5.8, crown: true })),
  ];
  /** In de cel kijkt de camera door de tralies mee, maar niet door de muren. */
  const inWall = (p: THREE.Vector3) => {
    const { a, b } = unturn(STATION.k, p.x, p.z);
    return b < -8.4 ? Math.abs(a - STATION.cell) > 2.4 || b < -13.5 || p.y > 3.2 : p.y > 6;
  };
  const focus = new THREE.Vector3(), dir = new THREE.Vector3(), point = new THREE.Vector3();
  let distance = 5.5;
  let zoom = 0, zoomPane: Pane | null = null;
  const washPos = new THREE.Vector3(), washRot = new THREE.Quaternion();

  function placeCamera(dt: number) {
    dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    let free = 5.5;
    for (let d = 0.4; d <= 5.5; d += 0.15) {
      point.copy(focus).addScaledVector(dir, d);
      if (point.y < 0.25 || (state.held === HELD.cell ? inWall(point) : solid.some((b) => !(b.crown && state.ladder >= 0) && point.y > b.from && point.y < b.h + 0.2 && point.x > b.minX - 0.25 && point.x < b.maxX + 0.25 && point.z > b.minZ - 0.25 && point.z < b.maxZ + 0.25))) {
        free = Math.max(0.6, d - 0.15);
        break;
      }
    }
    // Meteen dichterbij bij een muur, rustig terug als er weer ruimte is.
    distance = free < distance ? free : distance + (free - distance) * (1 - Math.exp(-5 * dt));
    camera.position.copy(focus).addScaledVector(dir, distance);
    camera.lookAt(focus);

    // Vloeiend naar het raam toe en weer terug.
    zoom += ((pane ? 1 : 0) - zoom) * (1 - Math.exp(-9 * dt));
    if (pane) zoomPane = pane;
    if (zoom < 0.01 || !zoomPane) return;
    const spot = inFront(zoomPane, 0, 0.14 + washDistance(zoomPane));
    washPos.set(spot.x, zoomPane.y, spot.z);
    washRot.setFromEuler(new THREE.Euler(0, zoomPane.yaw + Math.PI, 0));
    camera.position.lerp(washPos, zoom);
    camera.quaternion.slerp(washRot, zoom);
  }

  // ---------- Tekenen ----------

  const markerPos = new THREE.Vector3();
  /** Waar een bordje voor deze plek in beeld moet komen. */
  function pointAt(x: number, y: number, z: number) {
    const meters = Math.round(Math.hypot(x - state.x, z - state.z));
    markerPos.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    // Achter je: naar de kant wijzen waarheen je het snelst draait.
    if (markerPos.z > -0.1) return { x: markerPos.x < 0 ? -1 : innerWidth + 1, y: innerHeight / 2, meters };
    markerPos.applyMatrix4(camera.projectionMatrix);
    return { x: (markerPos.x + 1) / 2 * innerWidth, y: (1 - markerPos.y) / 2 * innerHeight, meters };
  }
  function placeMarkers() {
    const { bird, dog, target } = critters;
    showMarker('bird-marker', 'Vogel', round.playing && target ? pointAt(bird.x, bird.y + 0.5, bird.z) : null);
    showMarker('police-marker', 'Politie', police.here && !state.held ? pointAt(police.car.x, 2.2, police.car.z) : null);
    showMarker('dog-marker', 'Hond', critters.dogHere && Math.hypot(dog.x - state.x, dog.z - state.z) > 2.5 ? pointAt(dog.x, dog.y + 1.3, dog.z) : null);
    const rush = event?.kind === 'spoed' && !pane && !state.held ? houses[event.house] : undefined, rushAt = rush && inFront(rush, 0, 1);
    showMarker('rush-marker', `Spoed: nummer ${(rush?.id ?? 0) + 1}`, rushAt && Math.hypot(rushAt.x - state.x, rushAt.z - state.z) > 4 ? pointAt(rushAt.x, 3.2, rushAt.z) : null);
    const far = (p: Pane) => Math.hypot(p.x - state.x, p.z - state.z);
    const next = round.playing && !pane && !state.held && !rush && water >= LOW_WATER && todo.length ? todo.reduce((a, b) => (far(b) < far(a) ? b : a)) : undefined;
    showMarker('dirt-marker', 'Vies raam', next && far(next) > DIRT_FAR ? pointAt(next.x, next.y + 0.4, next.z) : null);
    if (!round.playing || pane || state.held || water >= LOW_WATER || waterAt(state.x, state.z)) { showMarker('water-marker', 'Water', null); return; }
    const away = (w: typeof WATER[number]) => Math.hypot(w.x - state.x, w.z - state.z);
    const w = WATER.reduce((a, b) => (away(b) < away(a) ? b : a));
    showMarker('water-marker', 'Water', pointAt(w.x, w.y, w.z));
  }

  function viewOther(p: Other, t: number): Sample | undefined {
    const s = p.samples;
    while (s.length > 2 && s[1]!.time <= t) s.shift();
    const a = s[0], b = s[1];
    if (!a || !b || t <= a.time) return a;
    if (Math.hypot(b.x - a.x, b.z - a.z) > 5) return b; // naar of uit de cel
    const k = Math.min(1, (t - a.time) / (b.time - a.time)), mix = (u: number, v: number) => u + (v - u) * k;
    return { time: t, x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), yaw: a.yaw + angleDelta(a.yaw, b.yaw) * k, stun: b.stun, wash: b.wash, water: b.water, ladder: b.ladder, held: b.held, stone: b.stone };
  }

  /** Staat iemand hier tussen jou en het raam? */
  const blocks = (p: Pane, x: number, z: number) => { const { right, out } = relative(p, x, z); return Math.abs(right) < p.w && out > -0.5 && out < 3.5; };

  /** Een paar keer per seconde: wat er nog te doen is en het kaartje. */
  function slow(t: number) {
    if (t < mapAt) return;
    mapAt = t + 0.12;
    todo = panes.filter((p) => washing.needsWork(p.index));
    const dots = [...players.values()].filter((p) => p.samples.at(-1)?.held !== HELD.car).map((p) => ({ x: p.figure.root.position.x, z: p.figure.root.position.z, yaw: p.figure.root.rotation.y, color: p.info.color, me: p.info.id === me }));
    drawMap(dots, new Set(round.playing ? todo.map((p) => p.house) : []), event?.kind === 'spoed' ? event.house : -1, police.here ? police.car : null, Math.floor(t * 3) % 2 === 0);
    if (shop.open && !atVan()) shop.close();
  }

  /** Staat er een huis tussen de camera en dit punt? */
  const hidden = (at: THREE.Vector3) => {
    const c = camera.position;
    for (let i = 1; i < 24; i++) {
      const k = i / 24, x = c.x + (at.x - c.x) * k, y = c.y + (at.y - c.y) * k, z = c.z + (at.z - c.z) * k;
      if (buildings.some((b) => y < b.h && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) return true;
    }
    return false;
  };

  const labelPos = new THREE.Vector3();
  let last = now(), acc = 0, mapAt = 0;

  function frame() {
    requestAnimationFrame(frame);
    const t = now(), dt = Math.min(t - last, 0.1);
    last = t;

    if (me && clock !== null) {
      acc += dt;
      while (acc >= DT) {
        acc -= DT;
        const input = readInput();
        previous = { ...state };
        step(state, input);
        pending.push({ seq: ++seq, input });
        if (pending.length > 90) pending.shift();
        send({ t: 'in', s: seq, x: input.mx, z: input.mz, r: input.run ? 1 : 0, j: input.jump ? 1 : 0 });
        if (pane) washStep(pane);
      }
    }
    offset.multiplyScalar(Math.exp(-12 * dt));

    const k = acc / DT, mix = (a: number, b: number) => a + (b - a) * k;
    const mine = players.get(me);
    if (mine) {
      let x = mix(previous.x, state.x) + offset.x, y = mix(previous.y, state.y) + offset.y, z = mix(previous.z, state.z) + offset.z, turn = previous.yaw + angleDelta(previous.yaw, state.yaw) * k;
      const led = state.held === HELD.led || state.held === HELD.car ? viewOther(mine, t + (clock ?? 0) - VIEW_DELAY) : undefined;
      if (led) { ({ x, y, z } = led); turn = led.yaw; }
      mine.figure.holdRock(stone);
      mine.figure.update(dt, x, y, z, turn, state.stun > 0, !!pane, water, state.ladder >= 0, state.carry);
      if (pane) mine.tools.show(pane, tool, hand.u, hand.v, t + 0.1, TOOL_WIDER[levels.trekker]!);
      focus.set(x, y + 1.6, z);
    }
    for (const p of players.values()) {
      if (p === mine) continue;
      const s = viewOther(p, t + (clock ?? 0) - VIEW_DELAY);
      if (!s) continue;
      p.figure.holdRock(s.stone);
      p.figure.update(dt, s.x, s.y, s.z, s.yaw, s.stun, s.wash >= 0, s.water, s.ladder >= 0, ladders.some((l) => l.by === p.info.id));
      // Wie voor jouw raam staat zou in de weg staan; diens spons of trekker blijf je wel zien.
      p.figure.root.visible = s.held !== HELD.car && !(pane && blocks(pane, s.x, s.z) && pane.ground === (s.ladder < 0 || s.y < 1));
    }

    critters.update(t, t + (clock ?? 0) - VIEW_DELAY, dt);
    police.update(t, t + (clock ?? 0) - VIEW_DELAY, dt);
    placeCamera(dt);
    residents.update(t, camera);
    police.aim((stone || aiming) && canThrow() ? throwStone(state.x, state.y, state.z, yaw, pitch) : null, camera, aiming);
    if (event?.kind === 'storm') sound.storm();
    showEvent(event && EVENTS[event.kind].name, event && clock !== null ? Math.max(0, Math.ceil(event.until - t - clock)) : 0);
    slow(t);
    showJail(state.held === HELD.cell ? Math.max(0, Math.ceil(cellUntil - t)) : null);
    canvas.classList.toggle('washing', !!pane);
    if (mine) mine.figure.root.visible = distance > 1 && zoom < 0.4 && state.held !== HELD.car;
    for (const p of players.values()) p.tools.update(t);
    // Een ladder vóór het benedenraam waar je aan werkt, zou in de weg staan.
    ladderViews.update((id) => players.get(id)?.figure.root, pane?.ground ? pane : null);
    washing.draw();
    sparks.update(dt);
    const left = round.playing && clock !== null ? Math.max(0, Math.ceil(round.endsAt - t - clock)) : null;
    showRound(left, washing.work ? Math.floor((1 - washing.left / washing.work) * 100) : 0);
    showWater(water);
    showPrompt(promptText());
    world.update(t, dt, focus, camera, state.ladder >= 0);
    view.render(dt);
    placeMarkers();
    sound.update(t, camera);

    for (const p of players.values()) {
      labelPos.copy(p.figure.root.position);
      labelPos.y += p.figure.top;
      const far = labelPos.distanceTo(camera.position) > 45 || (p !== mine && hidden(labelPos));
      labelPos.project(camera);
      p.label.place((labelPos.x + 1) / 2 * innerWidth, (1 - labelPos.y) / 2 * innerHeight, labelPos.z < 1 && !far && p.figure.root.visible);
    }
  }
  frame();
}
