import { createHash } from 'node:crypto';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { decode, npubEncode } from 'nostr-tools/nip19';
import { Relay } from 'nostr-tools/relay';
import { setTimeout as sleep } from 'node:timers/promises';

export const RELAYS = Object.freeze(['wss://relay.trustroots.org', 'wss://relay.nomadwiki.org']);

export function signer(nsec, expected) {
  const decoded = decode(nsec);
  if (decoded.type !== 'nsec') throw new Error('Expected a Squatbridge nsec');
  const pubkey = getPublicKey(decoded.data);
  if (expected !== pubkey && expected !== npubEncode(pubkey))
    throw new Error('Squatbridge public key mismatch');
  return { pubkey, sign: (event) => finalizeEvent(event, decoded.data) };
}

const profile = {
  kind: 0,
  tags: [],
  content: JSON.stringify({
    name: 'Squatbridge',
    about: 'Automated calendar bridge from radar.squat.net, maintained by Nostroots.',
    website: 'https://nos.trustroots.org/examples/squatbridge/',
  }),
};

// A recurring Radar row can have only its start time for identification.
// Keep the original Nostr address across an unambiguous future reschedule.
function occurrenceAddresses(entries, state, now, pilot) {
  const identities = new Map();
  const bySource = new Map();
  for (const [key, record] of Object.entries(state.events)) {
    if (!record.occurrence || record.withdrawn) continue;
    const d = key.slice(key.indexOf(':') + 1);
    identities.set(record.occurrence, d);
    if (record.until <= now) continue;
    if (!bySource.has(record.source)) bySource.set(record.source, new Set());
    bySource.get(record.source).add(d);
  }
  const added = new Map();
  for (const entry of entries) {
    if (identities.has(entry.d)) {
      bySource.get(entry.source)?.delete(identities.get(entry.d));
    } else {
      if (!added.has(entry.source)) added.set(entry.source, []);
      added.get(entry.source).push(entry);
    }
  }
  if (!pilot) {
    for (const [source, fresh] of added) {
      const missing = bySource.get(source);
      if (fresh.length === 1 && missing?.size === 1) {
        identities.set(fresh[0].d, [...missing][0]);
      } else if (missing?.size) {
        console.warn('Recurring dates need reconciliation for Radar source %s', source);
      }
    }
  }
  return identities;
}

export function prepare({ scan, state, pubkey, sign, pilot, now = Math.floor(Date.now() / 1000) }) {
  if (state.pubkey !== pubkey) throw new Error('Ledger belongs to another identity');
  const pending = [];
  function stage(key, source, draft) {
    const hash = createHash('sha256').update(JSON.stringify(draft)).digest('hex');
    let record = state.events[key];
    if (record?.hash !== hash) {
      record = { hash, source, created_at: Math.max(now, (record?.created_at || 0) + 1), accepted: [] };
      state.events[key] = record;
    }
    if (RELAYS.every((url) => record.accepted.includes(url))) return;
    const event = sign({ ...draft, created_at: record.created_at });
    pending.push({ record, event });
  }
  let entries = [...scan.entries.values()];
  if (pilot) {
    const entry = scan.entries.get(pilot);
    if (
      !entry ||
      entry.start <= now ||
      !entry.draft.tags.some(([name]) => name === 'g') ||
      scan.withdrawals.has(entry.source)
    ) {
      throw new Error('Pilot must identify one upcoming geolocated occurrence in the dry run');
    }
    entries = [entry];
  }
  stage('profile', '', profile);
  const live = new Set();
  const addresses = occurrenceAddresses(entries, state, now, pilot);
  for (const entry of entries) {
    const { source } = entry;
    const d = addresses.get(entry.d) || entry.d;
    const draft = { ...entry.draft, tags: entry.draft.tags.map((tag) => (tag[0] === 'd' ? ['d', d] : tag)) };
    if (scan.withdrawals.has(source)) continue;
    const key = draft.kind + ':' + d;
    live.add(key);
    stage(key, source, draft);
    Object.assign(state.events[key], { occurrence: entry.d, until: entry.until });
  }
  if (!pilot) {
    for (const [key, record] of Object.entries(state.events)) {
      if (key === 'profile' || live.has(key)) continue;
      const [kind, ...id] = key.split(':');
      const d = id.join(':');
      const otherKind = kind === '31922' ? '31923' : '31922';
      if (scan.withdrawals.has(record.source) || record.withdrawn || live.has(otherKind + ':' + d)) {
        const coordinate = kind + ':' + pubkey + ':' + d;
        stage(key, record.source, {
          kind: 5,
          content: '',
          tags: [
            ['a', coordinate],
            ['k', kind],
          ],
        });
        state.events[key].withdrawn = true;
      }
    }
  }
  return pending;
}

export async function deliver(pending, checkpoint, send, pace = 200) {
  // Persist revision timestamps before network I/O; after a crash a retry has the same event id.
  await checkpoint();
  let errors = 0;
  const failures = new Map();
  for (const [index, { record, event }] of pending.entries()) {
    for (const url of RELAYS) {
      if (record.accepted.includes(url) || failures.get(url) >= 3) continue;
      try {
        await send(url, event);
        record.accepted.push(url);
        failures.set(url, 0);
      } catch (error) {
        console.error('Relay rejected %s on %s: %s', event.id, url, error.message);
        failures.set(url, (failures.get(url) || 0) + 1);
        errors++;
      }
    }
    if ((index + 1) % 25 === 0) await checkpoint();
    if (RELAYS.every((url) => failures.get(url) >= 3)) break;
    if (pace) await sleep(pace);
  }
  await checkpoint();
  if (errors) throw new Error('Incomplete relay delivery; retry with the saved ledger');
}

export function relayWriter() {
  const connections = new Map();
  return {
    async send(url, event) {
      if (!RELAYS.includes(url)) throw new Error('Unexpected relay');
      let relay = connections.get(url);
      if (!relay?.connected) {
        relay = await Relay.connect(url, { timeout: 10000, enableReconnect: false });
        relay.publishTimeout = 10000;
        connections.set(url, relay);
      }
      await relay.publish(event);
    },
    close() {
      for (const relay of connections.values()) relay.close();
    },
  };
}
