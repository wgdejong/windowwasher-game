import { fileURLToPath } from 'node:url';
import { startApp } from './app.ts';

const path = (s: string) => fileURLToPath(new URL(s, import.meta.url));
const online = process.argv.includes('--online');
const port = Number(process.env.PORT ?? 3000);

try {
  const app = await startApp({
    port,
    host: process.env.HOST ?? (online ? '0.0.0.0' : '127.0.0.1'),
    dataDir: process.env.DATA_DIR ?? path('../data'),
    distDir: path('../dist'),
    trustProxy: process.env.TRUST_PROXY === '1',
    lagMs: Number(process.env.FAKE_LAG_MS ?? 0),
  });
  console.log(`\nWindowwasher is running.\n  Admin: http://localhost:${app.port}/admin`);
  if (online) {
    console.log(`  Friends: ${app.store.address || 'enter your internet address on the admin page first'}`);
    console.log(`  Port ${app.port} is open to your network. Admin access only works on this PC.`);
  }
  if (!app.store.adminRecord()) console.log('\n  Note: set an admin password first, via the tray icon next to the clock or with: npm run password');
  const stop = () => void app.close().then(() => process.exit(0));
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, stop);
  // Started by the tray icon: stop when it closes the input or disappears itself.
  if (process.argv.includes('--tray')) process.stdin.on('end', stop).on('error', stop).resume();
  else console.log('\nStop: Ctrl+C\n');
} catch (e) {
  const inUse = (e as NodeJS.ErrnoException).code === 'EADDRINUSE';
  console.error(inUse ? `Port ${port} is already in use. Is Windowwasher already running?` : e);
  process.exit(1);
}
