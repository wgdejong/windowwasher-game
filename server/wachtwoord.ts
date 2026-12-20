// Stelt het beheerderswachtwoord in. Werkt ook terwijl de server draait.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';

// Wat je typt gaat naar deze lege uitvoer, zodat het wachtwoord niet in beeld komt.
const output = new Writable({ write(_chunk, _enc, done) { done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
rl.on('SIGINT', () => { process.stdout.write('\nAfgebroken, er is niets gewijzigd.\n'); process.exit(1); });
const lines = rl[Symbol.asyncIterator]();

async function ask(q: string) {
  process.stdout.write(q);
  const { value } = await lines.next();
  process.stdout.write('\n');
  return value ?? '';
}

const pw = await ask('Nieuw beheerderswachtwoord (minstens 12 tekens, je ziet niets tijdens het typen): ');
let error = pw.length < 12 ? 'Te kort: gebruik minstens 12 tekens.' : pw.length > 200 ? 'Te lang: gebruik hoogstens 200 tekens.' : '';
if (!error && (await ask('Nog een keer: ')) !== pw) error = 'De wachtwoorden zijn niet gelijk.';
rl.close();
if (error) {
  console.error(error + ' Er is niets gewijzigd.');
  process.exitCode = 1;
} else {
  await new Store(process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url))).setPassword(pw);
  console.log('Wachtwoord ingesteld.');
}
