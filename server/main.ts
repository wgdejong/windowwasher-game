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
  console.log(`\nWindowwasher draait.\n  Beheer: http://localhost:${app.port}/beheer`);
  if (online) {
    console.log(`  Vrienden: ${app.store.address || 'vul op de beheerpagina eerst je internetadres in'}`);
    console.log(`  Poort ${app.port} staat open voor je netwerk. Beheer kan alleen op deze pc.`);
  }
  if (!app.store.adminRecord()) console.log('\n  Let op: stel eerst een beheerderswachtwoord in, via het icoontje bij de klok of met: npm run wachtwoord');
  const stop = () => void app.close().then(() => process.exit(0));
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, stop);
  // Gestart door het icoontje bij de klok: stoppen zodra dat de invoer sluit of zelf wegvalt.
  if (process.argv.includes('--tray')) process.stdin.on('end', stop).on('error', stop).resume();
  else console.log('\nStoppen: Ctrl+C\n');
} catch (e) {
  const inUse = (e as NodeJS.ErrnoException).code === 'EADDRINUSE';
  console.error(inUse ? `Poort ${port} is al in gebruik. Draait Windowwasher al?` : e);
  process.exit(1);
}
