// Players and admin password on disk. The password is only stored as a hash.
// The players' keys are stored in readable form, so the admin can share a link again.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Settings } from '../shared/protocol.ts';
import type { ShopData } from './shop.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/** `key` is missing for links from before this version, until the player joins with it again. */
export interface Friend { id: string; name: string; hash: string; key?: string; createdAt: number; lastSeen: number | null }
interface AdminRecord { salt: string; hash: string }

/** Versions up to 1.1 used Dutch file names and values; they are converted once at startup. */
const OLD_FILES = { spelers: 'players', instellingen: 'settings', adres: 'address', winkel: 'shop', beheer: 'admin' };
const OLD_DIRT: Record<string, Settings['dirt']> = { weinig: 'low', normaal: 'normal', veel: 'high' };
const OLD_GEAR = { trekker: 'squeegee', emmer: 'bucket', schoenen: 'shoes' } as const;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export class Store {
  friends: Friend[] = [];
  settings: Settings = { minutes: 10, dirt: 'normal', mishaps: true, bots: 0 };
  /** Where friends find the server, e.g. http://84.1.2.3:3000. Empty: the address of the admin page itself. */
  address = '';
  /** Cash, gear and hats. */
  shop: Partial<ShopData> = {};
  private dir: string;
  private shopTimer?: ReturnType<typeof setTimeout>;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    for (const [from, to] of Object.entries(OLD_FILES)) if (existsSync(join(dir, `${from}.json`)) && !existsSync(join(dir, `${to}.json`))) renameSync(join(dir, `${from}.json`), join(dir, `${to}.json`));
    const file = join(dir, 'players.json');
    if (existsSync(file)) this.friends = JSON.parse(readFileSync(file, 'utf8'));
    const settings = join(dir, 'settings.json');
    if (existsSync(settings)) Object.assign(this.settings, JSON.parse(readFileSync(settings, 'utf8')));
    this.settings.dirt = OLD_DIRT[this.settings.dirt] ?? this.settings.dirt;
    const address = join(dir, 'address.json');
    if (existsSync(address)) this.address = JSON.parse(readFileSync(address, 'utf8')).address;
    const shop = join(dir, 'shop.json');
    // Damaged cash data must not prevent the server from starting; the old file is kept.
    try { if (existsSync(shop)) this.shop = JSON.parse(readFileSync(shop, 'utf8')); } catch { renameSync(shop, shop + '.broken'); console.error('shop.json is damaged and has been set aside as shop.json.broken'); }
    const levels = this.shop.levels as Record<string, number> | undefined;
    if (levels) for (const [from, to] of Object.entries(OLD_GEAR)) if (from in levels) { levels[to] ??= levels[from]!; delete levels[from]; }
  }

  /** The cash changes with every clean window; therefore write to disk once per second at most. */
  setShop(shop: ShopData) { this.shop = shop; this.shopTimer ??= setTimeout(() => this.flush(), 1000); }
  /** If it fails (because of a virus scanner, for example), the game goes on and another attempt follows later. */
  flush() {
    if (!this.shopTimer) return;
    clearTimeout(this.shopTimer);
    this.shopTimer = undefined;
    try { this.write('shop.json', this.shop); } catch (e) {
      console.error('Could not save the cash:', (e as Error).message);
      this.shopTimer = setTimeout(() => this.flush(), 5000);
      this.shopTimer.unref();
    }
  }

  private write(name: string, data: unknown) {
    const file = join(this.dir, name);
    writeFileSync(file + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }
  private save() { this.write('players.json', this.friends); }

  setSettings(s: Settings) { Object.assign(this.settings, s); this.write('settings.json', this.settings); }

  setAddress(address: string) { this.address = address; this.write('address.json', { address }); }

  findByKey(key: string) {
    const hash = hashKey(key);
    const friend = this.friends.find((f) => f.hash === hash);
    if (friend && !friend.key) { friend.key = key; this.save(); }
    return friend;
  }
  add(name: string) {
    const key = randomBytes(24).toString('base64url');
    const friend: Friend = { id: randomUUID(), name, hash: hashKey(key), key, createdAt: Date.now(), lastSeen: null };
    this.friends.push(friend);
    this.save();
    return { friend, key };
  }
  renewKey(friend: Friend) {
    const key = randomBytes(24).toString('base64url');
    friend.hash = hashKey(key);
    friend.key = key;
    this.save();
    return key;
  }
  remove(id: string) {
    this.friends = this.friends.filter((f) => f.id !== id);
    this.save();
  }
  touch(friend: Friend) { friend.lastSeen = Date.now(); this.save(); }

  /** Read again every time, so a new password applies immediately. */
  adminRecord(): AdminRecord | null {
    const file = join(this.dir, 'admin.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  }
  async setPassword(password: string) {
    const salt = randomBytes(16);
    const hash = await scryptAsync(password, salt, 32);
    this.write('admin.json', { salt: salt.toString('hex'), hash: hash.toString('hex') });
  }
  async checkPassword(password: string) {
    const rec = this.adminRecord();
    if (!rec) return false;
    const hash = await scryptAsync(password, Buffer.from(rec.salt, 'hex'), 32);
    return timingSafeEqual(hash, Buffer.from(rec.hash, 'hex'));
  }
}
