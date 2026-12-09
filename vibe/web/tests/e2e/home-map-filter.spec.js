import { test, expect } from './fixtures.js';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';

const require = createRequire(import.meta.url);
const nostrBundle = resolve(dirname(require.resolve('nostr-tools')), '../nostr.bundle.js');

test.use({ timezoneId: 'America/Los_Angeles' });

const relays = ['wss://relay.trustroots.org', 'wss://relay.nomadwiki.org'];

function mapEvent(secret, content, createdAt, circle, d = crypto.randomUUID()) {
  const tags = [
    ['d', d],
    ['L', 'open-location-code'],
    ['l', '9F4MFXX6+XX', 'open-location-code'],
  ];
  if (circle) tags.push(['L', 'trustroots-circle'], ['l', circle, 'trustroots-circle']);
  return finalizeEvent({ kind: 30397, created_at: createdAt, tags, content }, secret);
}

test('home map filters circles, shows Squatbridge and untagged notes, and deduplicates relays', async ({
  page,
}) => {
  const secret = generateSecretKey();
  const timestamp = Math.floor(Date.now() / 1000);
  function place(id, name, extraTags = [], createdAt = timestamp, source = 'https://api.spaceapi.io/') {
    return finalizeEvent({
      kind: 33000, content: '', created_at: createdAt,
      tags: [['d', id], ['L', 'physical-location'], ['meta', 'source', source], ['name', name], ...extraTags],
    }, secret);
  }
  const places = [
    place('workshop', 'Example Workshop', [['g', 'u'], ['g', 'u33dc1'], ['address', 'Example Street']]),
    place('retired', 'Old Workshop', [['g', 'u33d']]),
    place('retired', 'Old Workshop', [['status', 'inactive']], timestamp + 1),
    place('closed', 'Closed Workshop', [['g', 'u33d'], ['meta:open', 'closed']]),
    place('unrelated', 'Unrelated Workshop', [['g', 'u33d']], timestamp, 'https://spaceapi.io.example.org'),
  ];
  const hosting = finalizeEvent({
    kind: 30397, content: 'Room available', created_at: timestamp + 1,
    tags: [['d', 'my-offer'], ['g', 'u33dc1'], ['t', 'hosting']],
  }, secret);
  const importer = generateSecretKey();
  const events = [
    hosting,
    finalizeEvent({
      kind: 30391, content: 'Legacy offer', created_at: timestamp,
      tags: [['d', 'trustroots:offer:example'], ['original_created_at', '1503059113'], ['g', 'u33dc1'], ['linkPath', '/profile/legacy-host']],
    }, importer),
    mapEvent(generateSecretKey(), '#wanttomeet Coffee together?', timestamp, ''),
    mapEvent(secret, 'If you visit my town, I am available to host you.', timestamp, ''),
    mapEvent(secret, '#hosting Spare bed for the weekend.', timestamp, ''),
    mapEvent(secret, 'We can host a bike repair event this weekend.', timestamp, ''),
    finalizeEvent({
      kind: 30398, content: hosting.content, created_at: timestamp + 2,
      tags: [...hosting.tags, ['p', hosting.pubkey], ['e', hosting.id]],
    }, importer),
    finalizeEvent({
      kind: 30398, content: 'Older host offer', created_at: timestamp,
      tags: [['d', 'trustroots:offer:legacy'], ['g', 'u33dc1'], ['linkPath', '/profile/older-host']],
    }, importer),
    finalizeEvent({ kind: 0, content: '{"name":"River","trustrootsUsername":"river-travels","nip05":"_@trustroots.org"}', created_at: timestamp, tags: [['g', 'u33dc1']] }, secret),
    mapEvent(secret, 'Hackers meetup', timestamp, 'hackers'),
    mapEvent(secret, 'Punks gathering', timestamp + 1, 'punks'),
    mapEvent(secret, 'Scuba meetup', timestamp, 'scubadivers'),
    mapEvent(secret, 'Scuba trip', timestamp, 'scuba-divers'),
    finalizeEvent({
      kind: 30397, content: 'Squatbridge kitchen', created_at: timestamp + 2,
      tags: [['d', 'squatbridge:radar:test-event'], ['g', 'u173zmbpp'], ['l', 'squatters', 'trustroots-circle']],
    }, secret),
    finalizeEvent({
      kind: 30398, content: 'Open map note', created_at: timestamp + 3,
      tags: [['d', 'unclassified-mirror'], ['g', 'u33dc1']],
    }, importer),
  ];

  await page.addInitScript(() => {
    window.__mapMarkers = [];
    window.L = {
      map: (_id, options) => ({
        setView() {
          window.__wheelZoom = options.scrollWheelZoom;
          return this;
        },
        on() {},
      }),
      tileLayer: () => ({
        addTo() {
          return this;
        },
      }),
      layerGroup: () => ({
        clearLayers() {
          window.__mapMarkers = [];
        },
        addTo() {
          return this;
        },
      }),
      circleMarker: (coords, options) => {
        const marker = {
          coords,
          options,
          popup: null,
          bindPopup(value) {
            this.popup = value;
            return this;
          },
          addTo() {
            window.__mapMarkers.push(this);
            return this;
          },
        };
        return marker;
      },
    };
  });
  await page.route('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', (route) => route.abort());
  await page.addInitScript({ content: readFileSync(nostrBundle, 'utf8') + '\nwindow.NostrTools = NostrTools;' });
  await page.route('**/lib/nostr.bundle.js', route => route.abort());
  const calendar = JSON.parse(readFileSync(new URL('../fixtures/squatbridge-calendar.json', import.meta.url), 'utf8'));
  await page.clock.setFixedTime(new Date('2026-12-15T01:00:00Z'));
  const calendarRequests = new Set();
  const connectedRelays = new Set();
  await page.routeWebSocket(/^wss:/, (ws) => {
    connectedRelays.add(ws.url().replace(/\/$/, ''));
    ws.onMessage((raw) => {
      const [verb, data, filter] = JSON.parse(raw);
      if (verb !== 'REQ') return;
      if (filter.authors?.includes(calendar.pubkey) && [31922, 31923].every(kind => filter.kinds?.includes(kind))) {
        calendarRequests.add(ws.url().replace(/\/$/, ''));
      }
      if (filter.authors?.includes(calendar.pubkey) && filter['#D']?.includes(calendar.tags.find(([name]) => name === 'D')[1]) && new URL(ws.url()).origin === 'wss://relay.nomadwiki.org') {
        ws.send(JSON.stringify(['EVENT', data, calendar]));
      }
      const response = filter.kinds?.includes(33000) && filter['#L']?.includes('physical-location') ? places : events;
      for (const event of response) ws.send(JSON.stringify(['EVENT', data, event]));
      ws.send(JSON.stringify(['EOSE', data]));
    });
  });

  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'All', exact: true })).toBeChecked();
  await expect(page.locator('#map-status')).toHaveText('13 mapped items.');
  expect([...connectedRelays].sort()).toEqual([...relays].sort());
  const markerTexts = () =>
    page.evaluate(() => window.__mapMarkers.map((marker) => marker.popup?.textContent || ''));
  expect(await markerTexts()).toEqual(
    expect.arrayContaining([
      'Hackers meetuphackers',
      'Punks gatheringpunks',
      expect.stringContaining('SquatbridgeSquatbridge kitchensquatters'),
      'Open map note',
      'river-travels',
      'Example WorkshopExample StreetSpaceAPI-reported hackerspacehackers',
    ]),
  );
  expect(await markerTexts()).toHaveLength(12);
  expect(await page.evaluate(() => Object.fromEntries([
    ['river-travels', 'hosting'],
    ['Coffee together?', 'meeting'],
    ['Squatbridge kitchen', 'events'],
    ['Example Workshop', 'locations'],
  ].map(([text, category]) => [
    category,
    window.__mapMarkers.find(marker => marker.popup?.textContent.includes(text))?.options.fillColor,
  ])))).toEqual({ hosting: '#58ba58', meeting: '#11b4da', events: '#1565c0', locations: '#12b591' });
  const venue = (await markerTexts()).find(text => text.includes('Squatbridge kitchen'));
  expect(venue).toContain('ABC Community  Bike Repair');
  expect(await page.evaluate(() => window.__wheelZoom)).toBe(true);

  const scuba = page.getByRole('button', { name: 'scubadivers', exact: true });
  await expect(page.getByRole('button', { name: 'scuba-divers', exact: true })).toHaveCount(0);
  await scuba.click();
  await expect(page.locator('#map-status')).toHaveText('2 mapped items.');
  expect((await markerTexts()).sort()).toEqual(['Scuba meetupscubadivers', 'Scuba tripscubadivers']);
  await page.getByRole('button', { name: 'All circles', exact: true }).click();

  expect([...calendarRequests].sort()).toEqual([...relays].sort());
  await page.getByRole('radio', { name: 'Events' }).check();
  await page.getByRole('button', { name: 'cyclists', exact: true }).click();
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');
  expect((await markerTexts())[0]).toContain('SquatbridgeABC Community  Bike Repair');
  const [pilotLat, pilotLng] = await page.evaluate(() => window.__mapMarkers[0].coords);
  expect(pilotLat).toBeCloseTo(52.37169, 4);
  expect(pilotLng).toBeCloseTo(4.88922, 4);
  await page.getByRole('button', { name: 'All circles', exact: true }).click();

  await page.getByRole('radio', { name: 'Hosting' }).check();
  await expect(page.locator('#map-status')).toHaveText('3 mapped hosting offers.');
  expect(await markerTexts()).toEqual(expect.arrayContaining(['river-travels', 'older-host', 'legacy-host']));
  expect(await page.evaluate(() => window.__mapMarkers[0].popup.querySelector('a').href))
    .toBe('https://trustroots.org/profile/river-travels');
  await page.getByRole('radio', { name: 'Meeting' }).check();
  await expect(page.locator('#map-status')).toHaveText('1 mapped meeting.');
  expect((await markerTexts())[0]).toContain('Coffee together?');
  await page.getByRole('radio', { name: 'Locations' }).check();
  await expect(page.locator('#map-status')).toHaveText('1 mapped location.');
  expect(await markerTexts()).toEqual(['Example WorkshopExample StreetSpaceAPI-reported hackerspacehackers']);
  const [lat, lng] = await page.evaluate(() => window.__mapMarkers[0].coords);
  expect(lat).toBeCloseTo(52.52, 1);
  expect(lng).toBeCloseTo(13.40, 1);
  await page.getByRole('button', { name: 'squatters', exact: true }).click();
  await expect(page.locator('#map-status')).toHaveText('0 mapped locations.');
  await page.getByRole('button', { name: 'Hackers', exact: true }).click();
  await page.getByRole('radio', { name: 'All', exact: true }).check();
  await expect(page.locator('#map-status')).toHaveText('2 mapped items.');
  await page.goto('/#/events');
  await expect(page.getByRole('radio', { name: 'Events' })).toBeChecked();
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');
  expect(await markerTexts()).toHaveLength(1);
  expect((await markerTexts())[0]).toContain('ABC Community  Bike Repair');
  await expect(page.locator('#map-dates')).toBeVisible();

  const from = page.getByLabel('From', { exact: true });
  const to = page.getByLabel('To', { exact: true });
  await expect(from).toHaveValue('14 12 2026');
  await expect(to).toHaveValue('11 01 2027');
  await expect(page.getByRole('button', { name: 'Clear dates' })).toHaveCount(0);

  await to.fill('14 12 2026');
  await to.blur();
  await expect(page.locator('#map-status')).toHaveText('0 mapped events.');
  await to.fill('15 12 2026');
  await to.blur();
  await from.fill('15 12 2026');
  await from.blur();
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');
  await from.fill('31 02 2027');
  await from.blur();
  await expect(from).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');

  await page.getByRole('button', { name: 'squatters', exact: true }).click();
  await expect(page.locator('#map-status')).toHaveText('0 mapped events.');
  await expect(page.locator('#map-dates')).toBeHidden();
});
