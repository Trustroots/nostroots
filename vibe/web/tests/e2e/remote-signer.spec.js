import { test, expect } from './fixtures.js';
import { readFileSync } from 'node:fs';
import { build } from 'vite';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { finalizeEvent, generateSecretKey, getPublicKey, nip44, verifyEvent } from 'nostr-tools';

const require = createRequire(import.meta.url);
const lib = join(dirname(require.resolve('nostr-tools')), '..');
let nip46;
test.beforeAll(async () => {
  const built = await build({
    configFile: false, logLevel: 'silent',
    build: { write: false, lib: { entry: join(lib, 'esm/nip46.js'), formats: ['es'], fileName: 'nip46' } },
  });
  nip46 = built[0].output[0].code;
});

for (const flow of ['QR and app link', 'bunker link']) {
  test('connects and signs with a separate account key via ' + flow, async ({ page }) => {
    const transport = generateSecretKey();
    const account = generateSecretKey();
    const publicKey = getPublicKey(account);
    let sendResponse;
    await page.route('**/lib/nostr.bundle.js', route => route.abort());
    await page.route('**/nip46/+esm', route => route.fulfill({
      body: nip46, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' },
    }));
    await page.route('https://unpkg.com/**', route => route.abort());
    await page.routeWebSocket(/^wss:/, ws => {
      if (new URL(ws.url()).origin !== 'wss://relay.primal.net') return;
      const subscriptions = new Map();
      ws.onMessage(raw => {
        const [verb, data, filter] = JSON.parse(raw);
        if (verb === 'CLOSE') subscriptions.delete(data);
        if (verb === 'REQ') {
          subscriptions.set(data, filter);
          ws.send(JSON.stringify(['EOSE', data]));
          sendResponse = (id, result, client) => {
            const conversation = nip44.v2.utils.getConversationKey(transport, client);
            const event = finalizeEvent({
              kind: 24133, created_at: Math.floor(Date.now() / 1000), tags: [['p', client]],
              content: nip44.v2.encrypt(JSON.stringify({ id, result }), conversation),
            }, transport);
            for (const [sub, f] of subscriptions) {
              if (f['#p']?.includes(client)) ws.send(JSON.stringify(['EVENT', sub, event]));
            }
          };
        }
        if (verb === 'EVENT') {
          expect(verifyEvent(data)).toBe(true);
          ws.send(JSON.stringify(['OK', data.id, true, '']));
          const conversation = nip44.v2.utils.getConversationKey(transport, data.pubkey);
          const { id, method, params } = JSON.parse(nip44.v2.decrypt(data.content, conversation));
          let result;
          if (method === 'connect') {
            expect(params.slice(0, 2)).toEqual([getPublicKey(transport), 'example']);
            result = 'ack';
          } else if (method === 'switch_relays') result = 'null';
          else if (method === 'get_public_key') result = publicKey;
          else if (method === 'sign_event') result = JSON.stringify(finalizeEvent(JSON.parse(params[0]), account));
          sendResponse(id, result, data.pubkey);
        }
      });
    });
    await page.goto('/');
    await page.addScriptTag({ content: readFileSync(join(lib, 'nostr.bundle.js'), 'utf8') });
    await page.locator('#nostr-key-status').click();
    const panel = page.locator('#remote-signer');
    if (flow === 'QR and app link') {
      await panel.getByText('Create connection link').click();
      await expect(panel.locator('canvas')).toBeVisible();
      const uri = new URL(await panel.getByLabel('Connection link', { exact: true }).inputValue());
      await expect(panel.getByText('Open in signer app')).toHaveAttribute('href', uri.href);
      await expect.poll(() => typeof sendResponse).toBe('function');
      sendResponse('pair', 'wrong-secret', uri.host);
      sendResponse('pair', uri.searchParams.get('secret'), uri.host);
    } else {
      await panel.getByRole('textbox').fill('bunker://' + getPublicKey(transport) + '?relay=wss://relay.primal.net&secret=example');
      await panel.getByRole('button', { name: 'Connect', exact: true }).click();
    }
    await expect(panel.getByRole('status')).toHaveText('Remote signer connected.');
    const event = await page.evaluate(async () => {
      const { signer } = await import('/home-relay.js');
      return (await signer()).sign({ kind: 30397, created_at: 1, tags: [], content: 'Test' });
    });
    expect(event.pubkey).toBe(publicKey);
    expect(verifyEvent(event)).toBe(true);
    await panel.getByText('Disconnect remote signer').click();
    await expect.poll(() => page.evaluate(() => !!window.nostrootsRemoteSigner)).toBe(false);
  });
}
