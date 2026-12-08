import { execFileSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { scan } from './scan.mjs';
import { deliver, prepare, relayWriter, signer } from './publish.mjs';

const mode = process.argv[2] || 'dry-run';
if (!['dry-run', 'pilot', 'sync'].includes(mode)) throw new Error('Unknown Squatbridge mode');
const pilot = process.env.SQUATBRIDGE_PILOT;
if (mode === 'pilot' && !pilot) throw new Error('Specify the pilot occurrence d from a dry run');

if (mode === 'dry-run') {
  await scan();
} else {
  const pubkey = process.env.SQUATBRIDGE_PUBKEY;
  const sign = signer(process.env.SQUATBRIDGE_NSEC, pubkey);
  const directory = process.env.SQUATBRIDGE_STATE_DIR;
  const file = join(directory, 'ledger.json');
  const git = (...args) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim();
  if (git('branch', '--show-current') !== 'squatbridge-state')
    throw new Error('Expected the dedicated ledger branch');
  let state;
  try {
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (git('ls-files', 'ledger.json')) throw new Error('Tracked ledger missing');
    state = { pubkey, events: {} };
  }
  async function checkpoint() {
    await writeFile(file + '.tmp', JSON.stringify(state) + '\n');
    await rename(file + '.tmp', file);
    git('add', '--', 'ledger.json');
    if (git('diff', '--cached', '--name-only').length) {
      git('commit', '-qm', 'Checkpoint Squatbridge relay delivery');
      git('push', '-q', 'origin', 'HEAD:refs/heads/squatbridge-state');
    }
  }
  const pending = prepare({
    scan: await scan(),
    state,
    pubkey,
    sign,
    pilot: mode === 'pilot' ? pilot : undefined,
  });
  console.log('Pending signed events:', pending.length);
  const writer = relayWriter();
  try {
    await deliver(pending, checkpoint, writer.send);
  } finally {
    writer.close();
  }
}
