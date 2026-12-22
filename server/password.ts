// Sets the admin password. Also works while the server is running.
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';

// What you type goes to this empty output, so the password does not appear on screen.
const output = new Writable({ write(_chunk, _enc, done) { done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
rl.on('SIGINT', () => { process.stdout.write('\nCancelled, nothing was changed.\n'); process.exit(1); });
const lines = rl[Symbol.asyncIterator]();

async function ask(q: string) {
  process.stdout.write(q);
  const { value } = await lines.next();
  process.stdout.write('\n');
  return value ?? '';
}

const pw = await ask('New admin password (at least 12 characters, nothing is shown while typing): ');
let error = pw.length < 12 ? 'Too short: use at least 12 characters.' : pw.length > 200 ? 'Too long: use at most 200 characters.' : '';
if (!error && (await ask('Once more: ')) !== pw) error = 'The passwords do not match.';
rl.close();
if (error) {
  console.error(error + ' Nothing was changed.');
  process.exitCode = 1;
} else {
  await new Store(process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url))).setPassword(pw);
  console.log('Password set.');
}
