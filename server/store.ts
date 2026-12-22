// Spelers en beheerderswachtwoord op schijf. Het wachtwoord wordt alleen gehasht bewaard.
// De sleutels van spelers staan er leesbaar in, zodat de beheerder een link opnieuw kan delen.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Settings } from '../shared/protocol.ts';
import type { ShopData } from './shop.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/** `key` ontbreekt bij links van vóór deze versie, tot de speler er weer mee binnenkomt. */
export interface Friend { id: string; name: string; hash: string; key?: string; createdAt: number; lastSeen: number | null }
interface AdminRecord { salt: string; hash: string }

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export class Store {
  friends: Friend[] = [];
  settings: Settings = { minutes: 10, dirt: 'normaal', mishaps: true, bots: 0 };
  /** Waar vrienden de server vinden, bijv. http://84.1.2.3:3000. Leeg: het adres van de beheerpagina zelf. */
  address = '';
  /** Kas, spullen en hoeden. */
  shop: Partial<ShopData> = {};
  private dir: string;
  private shopTimer?: ReturnType<typeof setTimeout>;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'spelers.json');
    if (existsSync(file)) this.friends = JSON.parse(readFileSync(file, 'utf8'));
    const settings = join(dir, 'instellingen.json');
    if (existsSync(settings)) Object.assign(this.settings, JSON.parse(readFileSync(settings, 'utf8')));
    const address = join(dir, 'adres.json');
    if (existsSync(address)) this.address = JSON.parse(readFileSync(address, 'utf8')).address;
    const shop = join(dir, 'winkel.json');
    // Een beschadigde kas mag het starten niet tegenhouden; het oude bestand blijft bewaard.
    try { if (existsSync(shop)) this.shop = JSON.parse(readFileSync(shop, 'utf8')); } catch { renameSync(shop, shop + '.kapot'); console.error('winkel.json is beschadigd en opzijgezet als winkel.json.kapot'); }
  }

  /** De kas verandert bij elk schoon raam; daarom hoogstens eens per seconde naar schijf. */
  setShop(shop: ShopData) { this.shop = shop; this.shopTimer ??= setTimeout(() => this.flush(), 1000); }
  /** Lukt het niet (bijvoorbeeld door een virusscanner), dan speelt het spel door en volgt later een nieuwe poging. */
  flush() {
    if (!this.shopTimer) return;
    clearTimeout(this.shopTimer);
    this.shopTimer = undefined;
    try { this.write('winkel.json', this.shop); } catch (e) {
      console.error('Kas opslaan lukt niet:', (e as Error).message);
      this.shopTimer = setTimeout(() => this.flush(), 5000);
      this.shopTimer.unref();
    }
  }

  private write(name: string, data: unknown) {
    const file = join(this.dir, name);
    writeFileSync(file + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }
  private save() { this.write('spelers.json', this.friends); }

  setSettings(s: Settings) { Object.assign(this.settings, s); this.write('instellingen.json', this.settings); }

  setAddress(address: string) { this.address = address; this.write('adres.json', { address }); }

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

  /** Elke keer opnieuw gelezen, zodat een nieuw wachtwoord direct geldt. */
  adminRecord(): AdminRecord | null {
    const file = join(this.dir, 'beheer.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  }
  async setPassword(password: string) {
    const salt = randomBytes(16);
    const hash = await scryptAsync(password, salt, 32);
    this.write('beheer.json', { salt: salt.toString('hex'), hash: hash.toString('hex') });
  }
  async checkPassword(password: string) {
    const rec = this.adminRecord();
    if (!rec) return false;
    const hash = await scryptAsync(password, Buffer.from(rec.salt, 'hex'), 32);
    return timingSafeEqual(hash, Buffer.from(rec.hash, 'hex'));
  }
}
