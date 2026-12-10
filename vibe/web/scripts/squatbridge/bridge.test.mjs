import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import { npubEncode, nsecEncode } from 'nostr-tools/nip19';
import { mapListing, pilotPages, radarPages, venueResolver } from './radar.mjs';
import { scan } from './scan.mjs';
import { deliver, prepare, RELAYS, signer } from './publish.mjs';

const date = { time_start: '2027-01-15T23:30:00Z', time_end: '2027-01-16T00:00:00Z' };
const listing = {
  uuid: 'fixture',
  title: 'Bike repair',
  date_time: [date],
  category: [{ name: 'Cyclists' }],
};
const venue = { title: 'Hackerspace', map: { lat: '42.6', lon: '-5.6' } };
const values = (draft, tag) => draft.tags.filter(([key]) => key === tag).map(([, value]) => value);
const map = (row, venues = []) => mapListing('123', row, venues, 0).entries;
const key = generateSecretKey();
const pubkey = getPublicKey(key);
const { sign } = signer(nsecEncode(key), pubkey);

test('accepts a matching npub and keeps the ledger identity in hex', () => {
  const account = signer(nsecEncode(key), npubEncode(pubkey));
  assert.equal(account.pubkey, pubkey);
  assert.throws(() => signer(nsecEncode(key), npubEncode(getPublicKey(generateSecretKey()))), /mismatch/);
});

test('assigns circles only from topics and current venue status', () => {
  for (const squat of ['squat', 'former', 'unknown', '', 'occupied', undefined]) {
    const [{ draft, evidence }] = map(listing, [{ ...venue, squat }]);
    assert.deepEqual(values(draft, 'l'), squat === 'squat' ? ['cyclists', 'squatters'] : ['cyclists']);
    assert.deepEqual(values(draft, 'L'), ['trustroots-circle']);
    assert.deepEqual(values(draft, 't'), values(draft, 'l'));
    assert.equal(evidence[0].term, 'bike');
  }
  const [{ draft }] = map({ ...listing, title: 'Assembly', category: [] }, [venue]);
  assert.deepEqual(values(draft, 'L'), []);
  assert.deepEqual(values(draft, 'l'), []);
  assert.deepEqual(values(map({ ...listing, title: 'Film screening', category: [] })[0].draft, 'l'), [
    'filmmakers',
  ]);
});

test('maps geohash, latitude/longitude, time and exclusive UTC day coverage', () => {
  const [{ draft }] = map(listing, [venue]);
  assert.equal(draft.kind, 31923);
  assert.deepEqual(values(draft, 'location'), ['Hackerspace', '42.6,-5.6']);
  assert.ok(values(draft, 'g')[0].startsWith('ezs42'));
  assert.equal(values(draft, 'D').length, 1);
  assert.deepEqual(values(map(listing, [{ map: { lat: null, lon: 0 } }])[0].draft, 'g'), []);
  const [wholeDay] = map({ ...listing, date_time: [{ time_start: '2027-01-15', time_end: '2027-01-16' }] });
  assert.equal(wholeDay.draft.kind, 31922);
  assert.deepEqual(values(wholeDay.draft, 'end'), ['2027-01-17']);
  assert.equal(mapListing('123', listing, [], Date.parse(date.time_end) / 1000).entries.length, 0);
});

test('imports Radar cover images from the same feed for timed and all-day events', async () => {
  const url = 'https://radar.squat.net/sites/default/files/flyer.jpg';
  const image = { file: { url } };
  const rows = [
    { ...listing, uuid: 'timed', image },
    { ...listing, uuid: 'all-day', image, date_time: [{ time_start: '2027-01-15' }] },
    { ...listing, uuid: 'no-image', image: [] },
    { ...listing, uuid: 'invalid-image', image: { file: { url: 'javascript:alert(1)' } } },
  ];
  const pages = radarPages(async (request) => {
    assert.ok(request.searchParams.get('fields').split(',').includes('image:file:url'));
    return { count: rows.length, result: Object.fromEntries(rows.map((row) => [row.uuid, row])) };
  });
  const result = await scan({ pages, now: 0, report: () => {} });
  assert.deepEqual(
    [...result.entries.values()].map(({ draft }) => [draft.kind, values(draft, 'image')]),
    [[31923, [url]], [31922, [url]], [31923, []], [31923, []]],
  );
});

test('gets missing public coordinates and status from the linked venue once', async () => {
  let calls = 0;
  const resolve = venueResolver(async (url) => {
    calls++;
    assert.equal(url.host, 'radar.squat.net');
    return { ...venue, squat: 'squat' };
  });
  const ref = { id: '73732b56-1723-4456-9274-7924bfb152e7', title: 'Venue' };
  for (let i = 0; i < 2; i++)
    assert.deepEqual(values(map(listing, [await resolve(ref)])[0].draft, 'g').length, 1);
  assert.equal(calls, 1);
});

test('reuses saved venue details and checks missing venues sooner', async () => {
  const hour = 3600000;
  let now = 0;
  const found = { id: '73732b56-1723-4456-9274-7924bfb152e7', title: 'Search title' };
  const missing = { id: '73732b56-1723-4456-9274-7924bfb152e8', title: 'Missing venue' };
  const calls = [];
  const read = async (url) => {
    const id = url.pathname.split('/').at(-1).slice(0, -5);
    calls.push(id);
    return id === found.id ? { map: venue.map, timezone: 'Europe/Madrid', unused: 'ignored' } : null;
  };
  let saved = new Map();
  let resolve = venueResolver(read, saved, () => now);
  const resolved = { ...found, map: venue.map, timezone: 'Europe/Madrid' };
  assert.deepEqual(await resolve(found), resolved);
  assert.deepEqual(await resolve(missing), missing);
  assert.deepEqual(calls, [found.id, missing.id]);

  saved = new Map(Object.entries(JSON.parse(JSON.stringify(Object.fromEntries(saved)))));
  now = 2 * hour;
  resolve = venueResolver(read, saved, () => now);
  assert.deepEqual(await resolve(found), resolved);
  assert.deepEqual(await resolve(missing), missing);
  assert.equal(calls.length, 2);

  now = 6 * hour;
  resolve = venueResolver(read, saved, () => now);
  assert.deepEqual(await resolve(missing), missing);
  assert.deepEqual(await resolve(found), resolved);
  assert.deepEqual(calls.slice(2), [missing.id]);

  now = 24 * hour;
  resolve = venueResolver(read, saved, () => now);
  assert.deepEqual(await resolve(found), resolved);
  assert.deepEqual(calls.slice(2), [missing.id, found.id]);
});

test('keeps stable addresses across metadata edits and distinct addresses for repeats', () => {
  const repeat = {
    ...listing,
    date_time: [date, { ...date, time_start: '2027-01-16T23:30:00Z', time_end: '2027-01-17T00:00:00Z' }],
  };
  const ids = map(repeat).map((entry) => entry.d);
  assert.equal(new Set(ids).size, 2);
  assert.deepEqual(
    map({ ...repeat, title: 'Updated' }).map((entry) => entry.d),
    ids,
  );
  assert.equal(map(listing)[0].d, map({ ...listing, date_time: [repeat.date_time[1]] })[0].d);
});

test('recovers multiple occurrences of a node collapsed by a JSON page', async () => {
  const rows = [
    ['1', { n: 1 }],
    ['1', { n: 2 }],
    ['2', { n: 3 }],
  ];
  const read = async (url) => {
    const offset = Number(url.searchParams.get('offset'));
    const limit = Number(url.searchParams.get('limit'));
    return { count: rows.length, result: Object.fromEntries(rows.slice(offset, offset + limit)) };
  };
  const actual = [];
  for await (const page of radarPages(read, 2)) actual.push(...page);
  assert.deepEqual(actual, rows);
});

test('resumes interrupted delivery, updates edits and withdraws only on explicit cancellation', async () => {
  assert.deepEqual(RELAYS, ['wss://relay.trustroots.org', 'wss://relay.nomadwiki.org']);
  const state = { pubkey, events: {} };
  const scan = {
    entries: new Map(map(listing, [venue]).map((entry) => [entry.d, entry])),
    withdrawals: new Set(),
  };
  const stage = () => prepare({ scan, state, pubkey, sign, now: 1000 });
  let pending = stage();
  assert.ok(pending.every(({ event }) => verifyEvent(event)));
  const ids = pending.map((p) => p.event.id);
  const noop = async () => {};
  await assert.rejects(
    deliver(
      pending,
      noop,
      async (url) => {
        if (url === RELAYS[1]) throw new Error('test outage');
      },
      0,
    ),
  );
  pending = stage();
  assert.deepEqual(
    pending.map((p) => p.event.id),
    ids,
  );
  await deliver(pending, noop, async (url) => assert.equal(url, RELAYS[1]), 0);
  assert.equal(stage().length, 0);
  const [entry] = scan.entries.values();
  entry.draft.content = 'edited';
  assert.equal(stage()[0].event.created_at, 1001);
  scan.entries.clear();
  assert.equal(stage().length, 0);
  scan.withdrawals.add(entry.source);
  pending = stage();
  assert.equal(pending[0].event.kind, 5);
  assert.deepEqual(values(pending[0].event, 'a'), ['31923:' + pubkey + ':' + entry.d]);
  await deliver(pending, noop, noop, 0);
  assert.equal(stage().length, 0);
  assert.throws(() => signer(nsecEncode(key), 'bad key'));
});

test('keeps the Radar occurrence UUID when a materialized weekly meeting moves', () => {
  const weekly = { ...date, rrule: 'RRULE:FREQ=WEEKLY;COUNT=4' };
  const id = map({ ...listing, date_time: [weekly] })[0].d;
  assert.equal(id, 'radar:fixture');
  assert.equal(map({ ...listing, date_time: [{ ...weekly, time_start: '2027-01-15T23:40:00Z' }] })[0].d, id);
});

test('regional pilot pages through Berlin and NL, deduplicates overlaps and includes ongoing unmapped events', async () => {
  const regions = [];
  const now = 100;
  const read = async url => {
    const params = url.searchParams;
    const country = params.get('facets[country][]');
    const city = params.get('facets[city][]');
    const offset = Number(params.get('offset'));
    regions.push([country, city, offset]);
    const uuid = offset ? country : 'shared';
    return { count: 2, result: { [uuid]: { ...listing, uuid, date_time: [{value: '50', value2: '120'}] } } };
  };
  const result = await scan({pages: pilotPages(read, 1), now, report: () => {}});
  assert.deepEqual(regions, [['DE','Berlin',0], ['DE','Berlin',1], ['NL',null,0], ['NL',null,1]]);
  const pending = prepare({scan: result, state: {pubkey, events:{}}, pubkey, sign, now, pilot: true});
  assert.deepEqual(pending.map(({event}) => values(event, 'd')), [[], ['radar:shared'], ['radar:DE'], ['radar:NL']]);
});

test('retries a future occurrence on its original address after an unambiguous date edit', async () => {
  const dates = [date, { time_start: '2027-01-18T18:00:00Z' }];
  const state = { pubkey, events: {} };
  const scanFor = (dates) => ({
    entries: new Map(map({ ...listing, date_time: dates }).map((e) => [e.d, e])),
    withdrawals: new Set(),
  });
  const args = { state, pubkey, sign, now: 100 };
  const initial = prepare({ ...args, scan: scanFor(dates) });
  await deliver(
    initial,
    async () => {},
    async () => {},
    0,
  );
  const old = values(initial[2].event, 'd');
  dates[1] = { time_start: '2027-01-19T18:00:00Z' };
  const edit = prepare({ ...args, scan: scanFor(dates) });
  assert.equal(edit.length, 1);
  assert.deepEqual(values(edit[0].event, 'd'), old);
  assert.deepEqual(values(prepare({ ...args, scan: scanFor(dates) })[0].event, 'd'), old);
});
