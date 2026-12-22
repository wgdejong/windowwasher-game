// Web server, access control, game connections and the admin API.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, relative } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { TICK_RATE } from '../shared/movement.ts';
import { CLOSE, LADDER_ACTIONS, MAX_BOTS, MAX_CHAT, MAX_PLAYERS, type ClientMsg, type Dirt, type ServerMsg } from '../shared/protocol.ts';
import { Limiter } from './limiter.ts';
import { Room, type Player } from './room.ts';
import { Store } from './store.ts';

export interface AppOptions {
  port: number; host: string; dataDir: string; distDir: string;
  /** Only enable this behind your own reverse proxy: the IP address is then taken from X-Forwarded-For. */
  trustProxy?: boolean;
  /** Simulated round-trip delay in ms, for testing. */
  lagMs?: number;
  quiet?: boolean;
}

const SESSION_MS = 2 * 60 * 60 * 1000;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Read all files in advance: nothing outside this folder can ever be requested. */
function loadFiles(dir: string) {
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    const full = join(dir, name);
    if (!statSync(full).isFile()) continue;
    files.set('/' + relative(dir, full).replaceAll('\\', '/'), {
      body: readFileSync(full), type: MIME[extname(full)] ?? 'application/octet-stream',
    });
  }
  return files;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Expected JSON');
  let size = 0;
  const parts: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > 4096) throw new HttpError(413, 'Message too large');
    parts.push(c);
  }
  try {
    const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* handled below */ }
  throw new HttpError(400, 'Invalid message');
}

const cleanText = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, max) : '';

/** Turns "84.1.2.3" or "windows.example:3000" into a full address; null if it is not valid. */
export function parseAddress(text: string, port: number) {
  if (!text) return '';
  const full = /^https?:\/\//i.test(text);
  try {
    const u = new URL(full ? text : `http://${text}`);
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
    // Without http(s) in front and without a port, you mean the port of the game.
    if (!full && !/:\d+\/?$/.test(text)) u.port = String(port);
    return u.origin;
  } catch { return null; }
}

/**
 * Without https the admin password travels in plain text. Admin access is therefore only possible on the PC itself.
 * The Host check also stops forwarded traffic (a tunnel) and unknown domain names.
 */
export const isThisPc = (ip = '', host = '') =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);

export async function startApp(o: AppOptions) {
  const store = new Store(o.dataDir);
  const files = loadFiles(o.distDir);
  const room = new Room();
  room.settings = store.settings;
  room.shop.load(store.shop);
  room.shop.onChange = () => store.setShop(room.shop.data);
  const online = new Map<string, { ws: WebSocket; player: Player }>();
  const sessions = new Map<string, { expires: number; pw: string }>();
  const badKeys = new Limiter(20, 60_000);
  const badLogins = new Limiter(5, 15 * 60_000);
  const startedAt = Date.now();
  const log: { time: number; text: string }[] = [];

  const note = (text: string) => {
    log.push({ time: Date.now(), text });
    if (log.length > 50) log.shift();
    if (!o.quiet) console.log(`${new Date().toLocaleTimeString('en-GB')}  ${text}`);
  };
  room.onEvent = note;
  /** One unexpected error must not stop the whole game for everyone. Each error appears in the log once. */
  const seen = new Set<string>();
  const guard = (f: () => void) => {
    try { f(); } catch (e) {
      const text = String((e as Error).stack ?? e);
      if (seen.has(text) || seen.size > 100) return;
      seen.add(text);
      console.error(e);
      note(`Error in the game: ${(e as Error).message}`);
    }
  };
  const ipOf = (req: IncomingMessage) => {
    const fwd = o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : '';
    return fwd || req.socket.remoteAddress || '?';
  };
  const mayManage = (req: IncomingMessage) => o.trustProxy === true || isThisPc(req.socket.remoteAddress, req.headers.host);
  const sameOrigin = (req: IncomingMessage) => {
    try { return new URL(req.headers.origin ?? '').host === req.headers.host; } catch { return false; }
  };
  function drop(friendId: string, ws: WebSocket) {
    const c = online.get(friendId);
    if (c?.ws !== ws) return;
    online.delete(friendId);
    room.leave(c.player);
    note(`${c.player.name} left`);
  }
  function kick(friendId: string, code: number, reason: string) {
    const c = online.get(friendId);
    if (!c) return false;
    drop(friendId, c.ws);
    c.ws.close(code, reason);
    return true;
  }

  // ---------- HTTP ----------

  function session(req: IncomingMessage) {
    const token = /(?:^|;\s*)ww_admin=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    const s = token ? sessions.get(token) : undefined;
    if (!token || !s) return null;
    if (s.expires < Date.now() || s.pw !== store.adminRecord()?.hash) { sessions.delete(token); return null; }
    return { token, s };
  }
  function cookie(req: IncomingMessage, value: string, maxAge: number) {
    const secure = o.trustProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return `ww_admin=${value}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}${secure}`;
  }

  const roundStatus = () => (room.round.playing
    ? { left: Math.ceil(room.round.endsAt - room.time), percent: Math.floor((1 - room.round.left / room.round.work) * 100) } : null);

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<unknown> {
    const ip = ipOf(req);
    const post = req.method === 'POST';
    if (path.startsWith('/api/admin/') && !mayManage(req)) throw new HttpError(404, 'Not found');
    if (post && !sameOrigin(req)) throw new HttpError(403, 'Not allowed');

    // For the tray icon; can only be read on this PC.
    if (!post && path === '/api/status' && isThisPc(req.socket.remoteAddress, req.headers.host)) {
      return { pid: process.pid, max: MAX_PLAYERS, players: [...online.values()].map((c) => c.player.name), round: roundStatus() };
    }

    if (post && path === '/api/check') {
      if (badKeys.blocked(ip)) throw new HttpError(429, 'Too many attempts');
      const friend = store.findByKey(String((await readJson(req)).key ?? ''));
      if (!friend) { badKeys.hit(ip); throw new HttpError(403, 'Invalid link'); }
      return { name: friend.name };
    }

    if (post && path === '/api/admin/login') {
      const { password } = await readJson(req);
      if (!store.adminRecord()) throw new HttpError(409, 'No password has been set yet. Click the tray icon next to the clock and choose "Change password", or run "npm run password" on the server.');
      if (badLogins.blocked(ip)) throw new HttpError(429, 'Too many attempts. Try again in fifteen minutes.');
      badLogins.hit(ip); // count in advance, so simultaneous attempts are included too
      if (typeof password !== 'string' || password.length > 200 || !(await store.checkPassword(password))) {
        note(`Failed admin login from ${ip}`);
        throw new HttpError(403, 'Incorrect password');
      }
      badLogins.clear(ip);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, { expires: Date.now() + SESSION_MS, pw: store.adminRecord()!.hash });
      // Session cookie; the server itself decides when it expires.
      res.setHeader('Set-Cookie', cookie(req, token, 7 * 86400));
      note('Admin logged in');
      return {};
    }

    if (!path.startsWith('/api/admin/')) throw new HttpError(404, 'Not found');
    const auth = session(req);
    if (!auth) throw new HttpError(401, 'Log in first');

    // The admin page refreshes itself; only real actions extend the session.
    if (!post && path === '/api/admin/status') {
      return {
        uptime: Math.round((Date.now() - startedAt) / 1000),
        memoryMb: Math.round(process.memoryUsage().rss / 1048576),
        max: MAX_PLAYERS,
        settings: store.settings,
        address: store.address,
        round: roundStatus(),
        friends: store.friends.map((f) => ({ id: f.id, name: f.name, lastSeen: f.lastSeen, online: online.has(f.id), key: f.key ?? null })),
        log: log.slice().reverse(),
      };
    }
    if (!post) throw new HttpError(404, 'Not found');
    auth.s.expires = Date.now() + SESSION_MS;
    const body = await readJson(req);

    if (path === '/api/admin/logout') {
      sessions.delete(auth.token);
      res.setHeader('Set-Cookie', cookie(req, '', 0));
      return {};
    }
    if (path === '/api/admin/round') {
      if (body.action === 'start') {
        if (!room.beginRound()) throw new HttpError(409, 'Nobody is online yet');
      } else if (body.action !== 'stop') throw new HttpError(400, 'Unknown command');
      else if (!room.endRound()) throw new HttpError(409, 'No round in progress');
      return {};
    }
    if (path === '/api/admin/settings') {
      const minutes = Number(body.minutes), dirt = String(body.dirt);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) throw new HttpError(400, 'Choose a round time from 1 to 30 minutes');
      if (!['low', 'normal', 'high'].includes(dirt)) throw new HttpError(400, 'Choose how much dirt there should be');
      const mishaps = typeof body.mishaps === 'boolean' ? body.mishaps : store.settings.mishaps;
      const bots = Number(body.bots ?? store.settings.bots);
      if (!Number.isInteger(bots) || bots < 0 || bots > MAX_BOTS) throw new HttpError(400, `Choose 0 to ${MAX_BOTS} computer players`);
      store.setSettings({ minutes, dirt: dirt as Dirt, mishaps, bots });
      note(`Settings: ${minutes} min, dirt ${dirt}, mishaps ${mishaps ? 'on' : 'off'}, computer players ${bots}`);
      return {};
    }
    if (path === '/api/admin/address') {
      const address = parseAddress(cleanText(body.address, 200), (server.address() as AddressInfo).port);
      if (address === null) throw new HttpError(400, 'This address is not valid. Example: 84.1.2.3:3000');
      store.setAddress(address);
      note(address ? `Address for friends: ${address}` : 'Address for friends cleared');
      return { address };
    }
    if (path === '/api/admin/friends') {
      const name = cleanText(body.name, 20);
      if (!name) throw new HttpError(400, 'Enter a name');
      if (store.friends.length >= 50) throw new HttpError(400, '50 players at most');
      if (store.friends.some((f) => f.name.toLowerCase() === name.toLowerCase())) throw new HttpError(400, 'This name already exists');
      const { friend, key } = store.add(name);
      note(`Link created for ${name}`);
      return { id: friend.id, name, key };
    }
    const m = /^\/api\/admin\/friends\/([\w-]+)\/(link|revoke|kick)$/.exec(path);
    const friend = m && store.friends.find((f) => f.id === m[1]);
    if (!m || !friend) throw new HttpError(404, 'Player not found');
    if (m[2] === 'link') {
      const key = store.renewKey(friend);
      kick(friend.id, CLOSE.kicked, 'Your link has been replaced. Ask the admin for the new one.');
      note(`New link for ${friend.name}`);
      return { id: friend.id, name: friend.name, key };
    }
    if (m[2] === 'revoke') {
      store.remove(friend.id);
      kick(friend.id, CLOSE.kicked, 'Your link has been revoked.');
      note(`Link for ${friend.name} revoked`);
      return {};
    }
    if (!kick(friend.id, CLOSE.kicked, 'The admin removed you from the game.')) throw new HttpError(409, 'Player is not online');
    note(`${friend.name} removed from the game`);
    return {};
  }

  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    const path = (req.url ?? '/').split('?')[0]!;
    if (path.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      try {
        res.end(JSON.stringify(await api(req, res, path)));
      } catch (e) {
        res.statusCode = e instanceof HttpError ? e.status : 500;
        if (!(e instanceof HttpError)) console.error(e);
        res.end(JSON.stringify({ error: e instanceof HttpError ? e.message : 'Something went wrong on the server' }));
      }
      return;
    }
    if (path === '/beheer' && mayManage(req)) { res.writeHead(302, { Location: '/admin' }).end(); return; } // address used up to version 1.1
    const file = files.get(path === '/' ? '/index.html' : path === '/admin' ? '/admin.html' : path);
    const hidden = (path === '/admin' || path === '/admin.html') && !mayManage(req);
    if (!file || hidden || (req.method !== 'GET' && req.method !== 'HEAD')) { res.statusCode = 404; res.end('Not found'); return; }
    res.setHeader('Content-Type', file.type);
    res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : file.body);
  });

  // ---------- Game connections ----------

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  const pending = new Map<string, number>(); // connections per IP that have not sent a key yet
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    const ip = ipOf(req);
    socket.on('error', () => socket.destroy());
    if (req.url !== '/ws' || !sameOrigin(req) || badKeys.blocked(ip) || (pending.get(ip) ?? 0) >= 10 || wss.clients.size >= 100) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, ip));
  });

  function connect(ws: WebSocket, ip: string) {
    const lag = (o.lagMs ?? 0) / 2;
    const later = (f: () => void) => { if (lag) setTimeout(f, lag); else f(); };
    const send = (m: ServerMsg) => {
      const data = JSON.stringify(m); // convert right away: the game state changes after this
      later(() => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 1_000_000) ws.send(data); });
    };
    let me: { friendId: string; player: Player } | null = null;
    let waiting = true;
    let tokens = 180, refilled = Date.now();
    const chat = new Limiter(5, 8000);

    pending.set(ip, (pending.get(ip) ?? 0) + 1);
    const settled = () => {
      if (!waiting) return;
      waiting = false;
      clearTimeout(timer);
      const n = (pending.get(ip) ?? 1) - 1;
      if (n > 0) pending.set(ip, n); else pending.delete(ip);
    };
    const timer = setTimeout(() => ws.terminate(), 5000);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { settled(); if (me) drop(me.friendId, ws); });

    ws.on('message', (raw) => {
      const now = Date.now();
      tokens = Math.min(180, tokens + (now - refilled) * 0.09);
      refilled = now;
      if (--tokens < 0) { ws.close(CLOSE.abuse, 'Too many messages.'); return; }
      let msg: ClientMsg | null = null;
      try { msg = JSON.parse(String(raw)); } catch { /* handled below */ }
      if (!msg || typeof msg !== 'object') { ws.close(CLOSE.abuse, 'Invalid message.'); return; }
      const ok = msg;
      later(() => { if (ws.readyState === ws.OPEN) guard(() => handle(ok)); });
    });

    function handle(msg: ClientMsg) {
      if (!me) {
        if (msg.t !== 'hello' || !waiting) return;
        settled();
        const friend = typeof msg.key === 'string' && !badKeys.blocked(ip) ? store.findByKey(msg.key) : undefined;
        if (!friend) { badKeys.hit(ip); ws.close(CLOSE.badKey, 'This link is not valid (any more).'); return; }
        kick(friend.id, CLOSE.replaced, 'Your link was opened in another window.');
        if (room.full) { ws.close(CLOSE.full, 'The game is full.'); return; }
        const player = room.join(friend.name, Number.isInteger(msg.color) ? msg.color : 0, send);
        me = { friendId: friend.id, player };
        online.set(friend.id, { ws, player });
        store.touch(friend);
        note(`${friend.name} joined`);
        return;
      }
      const p = me.player;
      if (msg.t === 'in') {
        if (![msg.s, msg.x, msg.z].every(Number.isFinite)) return;
        room.input(p, msg.s, { mx: msg.x, mz: msg.z, run: msg.r === 1, jump: msg.j === 1 });
      } else if (msg.t === 'push') {
        room.push(p);
      } else if (msg.t === 'use') {
        room.use(p);
      } else if (msg.t === 'ladder') {
        if (LADDER_ACTIONS.includes(msg.a)) room.ladder(p, msg.a);
      } else if (msg.t === 'stone') {
        if (Number.isFinite(msg.yaw) && Number.isFinite(msg.pitch)) room.police.stone(p, msg.yaw, msg.pitch);
      } else if (msg.t === 'sponge') {
        if (Number.isFinite(msg.yaw) && Number.isFinite(msg.pitch)) room.sponges.throw(p, msg.yaw, msg.pitch);
      } else if (msg.t === 'buy') {
        room.shop.buy(p, msg.item);
      } else if (msg.t === 'hat') {
        room.shop.wear(p, msg.hat);
      } else if (msg.t === 'emote') {
        room.emote(p, msg.e);
      } else if (msg.t === 'wash') {
        room.wash(p, msg.w);
      } else if (msg.t === 'wipe') {
        const { n, w, tool, seg } = msg;
        if (!Number.isInteger(n) || !Number.isInteger(w) || (tool !== 0 && tool !== 1)) return;
        if (!Array.isArray(seg) || seg.length !== 4 || !seg.every(Number.isFinite)) return;
        room.wipe(p, n, w, tool, seg);
      } else if (msg.t === 'chat') {
        const m = cleanText(msg.m, MAX_CHAT);
        if (!m || chat.blocked('')) return;
        chat.hit('');
        room.broadcast({ t: 'chat', id: p.id, m });
      }
    }
  }

  // ---------- Clock ----------

  let next = performance.now();
  const loop = setInterval(() => {
    const now = performance.now();
    if (now - next > 500) next = now; // the PC was asleep: do not catch up
    while (next <= now) { guard(() => room.tick()); next += 1000 / TICK_RATE; }
  }, 8);
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
    }
    for (const [k, s] of sessions) if (s.expires < Date.now()) sessions.delete(k);
  }, 10_000);

  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(o.port, o.host, ok); });
  return {
    port: (server.address() as AddressInfo).port, store, room,
    async close() {
      clearInterval(loop);
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      const closed = new Promise((ok) => server.close(ok));
      server.closeAllConnections();
      await closed;
      store.flush();
    },
  };
}
