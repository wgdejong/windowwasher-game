/** Counts events per key (an IP address, for example) within a time window. */
export class Limiter {
  private hits = new Map<string, { n: number; until: number }>();
  private max: number;
  private windowMs: number;
  constructor(max: number, windowMs: number) { this.max = max; this.windowMs = windowMs; }

  private get(key: string) {
    const e = this.hits.get(key);
    if (e && e.until <= Date.now()) { this.hits.delete(key); return undefined; }
    return e;
  }
  blocked(key: string) { return (this.get(key)?.n ?? 0) >= this.max; }
  hit(key: string) {
    const e = this.get(key);
    if (e) { e.n++; return; }
    if (this.hits.size > 5000) for (const k of [...this.hits.keys()]) this.get(k);
    this.hits.set(key, { n: 1, until: Date.now() + this.windowMs });
  }
  clear(key: string) { this.hits.delete(key); }
}
