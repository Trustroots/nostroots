import { execFileSync } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pilotPages, venueResolver } from './radar.mjs';
import { scan } from './scan.mjs';
import { deliver, prepare, relayWriter, signer } from './publish.mjs';

const mode = process.argv[2] || 'dry-run';
if (!['dry-run', 'pilot-preview', 'pilot', 'sync'].includes(mode)) throw new Error('Unknown Squatbridge mode');
const regional = mode === 'pilot' || mode === 'pilot-preview';
const pages = regional ? pilotPages() : undefined;

if (mode === 'dry-run' || mode === 'pilot-preview') {
  await scan({ pages });
} else {
  const { pubkey, sign } = signer(process.env.SQUATBRIDGE_NSEC, process.env.SQUATBRIDGE_NPUB);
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
  const cacheFile = process.env.SQUATBRIDGE_VENUE_CACHE;
  const venues = new Map();
  if (cacheFile) {
    try {
      const now = Date.now();
      for (const [id, entry] of Object.entries(JSON.parse(await readFile(cacheFile, 'utf8')))) {
        if (entry?.expiresAt > now) venues.set(id, entry);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Ignoring unreadable Radar venue cache:', error.message);
    }
  }
  let feed;
  try {
    feed = await scan({ pages, venue: venueResolver(undefined, venues) });
  } finally {
    if (cacheFile) {
      try {
        await writeFile(cacheFile + '.tmp', JSON.stringify(Object.fromEntries(venues)));
        await rename(cacheFile + '.tmp', cacheFile);
      } catch (error) {
        console.warn('Could not write Radar venue cache:', error.message);
      }
    }
  }
  const pending = prepare({
    scan: feed,
    state,
    pubkey,
    sign,
    pilot: regional,
  });
  console.log('Pending signed events:', pending.length);
  const writer = relayWriter();
  try {
    await deliver(pending, checkpoint, writer.send);
  } finally {
    writer.close();
  }
}
