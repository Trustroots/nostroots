import { test, expect } from './fixtures.js';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';

const require = createRequire(import.meta.url);
const nostrBundle = resolve(dirname(require.resolve('nostr-tools')), '../nostr.bundle.js');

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
  const events = [
    finalizeEvent({ kind: 0, content: '{"name":"River","trustrootsUsername":"river-travels","nip05":"_@trustroots.org"}', created_at: timestamp, tags: [['g', 'u33dc1']] }, secret),
    mapEvent(secret, 'Hackers meetup', timestamp, 'hackers'),
    mapEvent(secret, 'Punks gathering', timestamp + 1, 'punks'),
    mapEvent(
      secret,
      'Squatbridge kitchen',
      timestamp + 2,
      'squatters',
      'squatbridge:radar:test-event',
    ),
    mapEvent(secret, 'Open map note', timestamp + 3, ''),
  ];

  await page.addInitScript(() => {
    window.__mapMarkers = [];
    window.L = {
      map: () => ({
        setView() {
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
  const connectedRelays = new Set();
  await page.routeWebSocket(/^wss:/, (ws) => {
    connectedRelays.add(ws.url().replace(/\/$/, ''));
    ws.onMessage((raw) => {
      const [verb, data] = JSON.parse(raw);
      if (verb !== 'REQ') return;
      for (const event of events) ws.send(JSON.stringify(['EVENT', data, event]));
      ws.send(JSON.stringify(['EOSE', data]));
    });
  });

  await page.goto('/');
  await expect(page.locator('#map-status')).toHaveText('4 mapped events.');
  expect([...connectedRelays].sort()).toEqual([...relays].sort());
  const markerTexts = () =>
    page.evaluate(() => window.__mapMarkers.map((marker) => marker.popup?.textContent || ''));
  expect(await markerTexts()).toEqual(
    expect.arrayContaining([
      'Hackers meetuphackers',
      'Punks gatheringpunks',
      'SquatbridgeSquatbridge kitchensquatters',
      'Open map note',
    ]),
  );
  expect(await markerTexts()).toHaveLength(4); // The shared signed event arrived from both relays.

  await page.getByRole('radio', { name: 'Profiles' }).check();
  await expect(page.locator('#map-status')).toHaveText('1 mapped profile.');
  expect(await markerTexts()).toEqual(['river-travels']);
  expect(await page.evaluate(() => window.__mapMarkers[0].popup.querySelector('a').href))
    .toBe('https://trustroots.org/profile/river-travels');
  await page.getByRole('radio', { name: 'Events' }).check();
  await page.locator('#map-filter').selectOption('squatters');
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');
  expect(await markerTexts()).toEqual(['SquatbridgeSquatbridge kitchensquatters']);

  await page.locator('#map-filter').selectOption('hackers');
  await expect(page.locator('#map-status')).toHaveText('1 mapped event.');
  expect(await markerTexts()).toEqual(['Hackers meetuphackers']);
  await page.locator('#map-filter').selectOption('');
  await expect(page.locator('#map-status')).toHaveText('4 mapped events.');
  expect(await markerTexts()).toHaveLength(4);
});
