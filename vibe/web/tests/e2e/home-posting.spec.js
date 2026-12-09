import { test, expect } from './fixtures.js';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';

const require = createRequire(import.meta.url);
const bundle = resolve(dirname(require.resolve('nostr-tools')), '../nostr.bundle.js');
const members = 'wss://nip42.trustroots.org';
const open = ['wss://relay.trustroots.org', 'wss://relay.nomadwiki.org'];

test('signs map notes for the selected audience and authenticates chat directly to the members relay', async ({
  page,
}) => {
  const secret = generateSecretKey();
  const pubkey = getPublicKey(secret);
  const published = [];
  let authCount = 0;
  let allowMemberWrite = false;
  let acceptAuth = false;
  const chatReads = [];
  const messages = new Map();
  const serviceSecret = generateSecretKey();
  let serviceKeyAvailable = false;
  await page.route('https://www.trustroots.org/.well-known/nostr.json?name=_', route =>
    serviceKeyAvailable ? route.fulfill({ json: { names: { _: getPublicKey(serviceSecret) } } }) : route.abort());

  await page.addInitScript({ content: readFileSync(bundle, 'utf8') + '\nwindow.NostrTools = NostrTools;' });
  await page.route('**/lib/nostr.bundle.js', route => route.abort());
  await page.route('https://unpkg.com/**', (route) => route.abort());
  await page.exposeFunction('testSign', (template) => finalizeEvent(template, secret));
  await page.addInitScript((key) => {
    window.nostr = {
      getPublicKey: async () => key,
      signEvent: (template) => window.testSign(template),
    };
  }, pubkey);
  await page.routeWebSocket(/^wss:/, (ws) => {
    const url = ws.url().replace(/\/$/, '');
    if (url === members) ws.send(JSON.stringify(['AUTH', 'test-challenge']));
    ws.onMessage((raw) => {
      const [verb, data, ...filters] = JSON.parse(raw);
      const send = (frame) => ws.send(JSON.stringify(frame));
      if (verb === 'AUTH') {
        authCount++;
        expect(data.kind).toBe(22242);
        expect(data.tags).toContainEqual(['relay', members]);
        expect(data.tags).toContainEqual(['challenge', 'test-challenge']);
        send(['OK', data.id, acceptAuth, acceptAuth ? '' : 'restricted: login denied']);
      } else if (verb === 'REQ') {
        if (url === members && filters[0]?.kinds?.some(kind => [0, 10390, 30390].includes(kind))) {
          send(['EVENT', data, finalizeEvent({
            kind: 10390, tags: [['l', 'member', 'org.trustroots:username']], created_at: 1, content: '{}',
          }, secret)]);
        }
        if (filters[0]?.kinds?.includes(1)) {
          chatReads.push(url);
          for (const event of messages.values()) send(['EVENT', data, event]);
        }
        send(['EOSE', data]);
      } else if (verb === 'EVENT') {
        published.push({ url, event: data });
        const ok = url === members ? allowMemberWrite : url === open[0];
        if (ok) messages.set(data.id, data);
        send(['OK', data.id, ok, ok ? '' : 'restricted: posting denied']);
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Volunteers', exact: true }).click();
  await expect(page.locator('#chat-status')).toContainText('login denied');
  await expect(page.locator('#chat-form')).toBeHidden();
  expect(chatReads).toEqual([]);
  expect(published).toEqual([]);
  acceptAuth = true;
  const radioMessage = finalizeEvent({
    kind: 1, created_at: Math.floor(Date.now() / 1000) - 60, tags: [['t', 'radiostr']], content: 'Earlier radio chat',
  }, secret);
  messages.set(radioMessage.id, radioMessage);
  const nowPlaying = finalizeEvent({
    kind: 1, created_at: Math.floor(Date.now() / 1000) + 10,
    tags: [['t', 'radiostr'], ['t', 'nowplaying']], content: 'A new track',
  }, secret);
  messages.set(nowPlaying.id, nowPlaying);
  await page.getByRole('button', { name: 'Load members’ notes' }).click();
  await page.locator('#circle-order').selectOption('alphabetical');
  await page.locator('#circle-order').selectOption('recent');
  await expect(page.locator('#circle-list button').first()).toHaveText('Radio');
  await page.getByText('Add map note', { exact: true }).click();
  const note = page.locator('#note-form');
  await note.getByLabel('Location').fill('u33dc1');
  await note.getByLabel('Note', { exact: true }).fill('Community meal');
  await page.getByRole('button', { name: 'punks', exact: true }).click();
  await expect(note.locator('#note-circle')).toHaveText('punks');
  await note.getByRole('button').click();
  await expect(page.locator('#note-status')).toContainText('posting denied');
  expect(published.map((item) => item.url)).toEqual([members]);
  await expect(note.getByLabel('Note', { exact: true })).toHaveValue('Community meal');
  expect(published[0].event.tags).toContainEqual(['g', 'u33dc1']);
  expect(JSON.stringify(published[0].event.tags)).not.toContain('open-location-code');
  expect(published[0].event.tags).toContainEqual(['l', 'punks', 'trustroots-circle']);
  await note.getByLabel('Audience').selectOption('public');
  await note.getByRole('button').click();
  await expect(page.locator('#note-status')).toContainText('relay.trustroots.org accepted');
  await expect(page.locator('#note-status')).toContainText('relay.nomadwiki.org — restricted');
  expect(
    published
      .slice(1)
      .map((item) => item.url)
      .sort(),
  ).toEqual([...open].sort());
  expect(published[1].event.id).toBe(published[2].event.id);
  await expect(note.getByLabel('Audience')).toHaveValue('members');

  allowMemberWrite = true;
  await page.getByRole('button', { name: 'Hackers', exact: true }).click();
  await page.getByLabel('Message', { exact: true }).fill('Hello circle');
  await page.getByRole('button', { name: 'Post message' }).click();
  await expect(page.locator('#chat-log')).toContainText('Hello circle');
  await expect(page.locator('#circle-order')).toHaveValue('recent');
  await expect(page.locator('#circle-list button').first()).toHaveText('Hackers');
  await expect(page.locator('#circle-list button').nth(1)).toHaveText('Radio');
  await page.locator('#circle-order').selectOption('alphabetical');
  await expect(page.locator('#circle-list button').first()).toHaveText('acroyoga');
  await page.locator('#circle-order').selectOption('recent');
  await expect(page.locator('#circle-list button').first()).toHaveText('Hackers');
  await expect(page.locator('#chat-log').getByRole('img', { name: 'Signer unknown' })).toHaveAttribute('title', 'Signer unknown');
  serviceKeyAvailable = true;
  await page.getByRole('button', { name: 'Inspect Nostr event' }).click();
  const inspector = page.getByRole('dialog', { name: 'Nostr event' });
  expect(JSON.parse(await inspector.locator('pre').innerText())).toEqual(published.at(-1).event);
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
  await expect(page.locator('#chat-log .chat-author')).toHaveAttribute(
    'href', 'https://trustroots.org/profile/member',
  );
  await expect(page.locator('#chat-log .chat-time')).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  expect(chatReads).toContain(members);
  expect(chatReads.every(url => url === members)).toBe(true);
  expect(published.at(-1)).toMatchObject({
    url: members,
    event: { kind: 1, tags: [['t', 'trustroots-circle-hackers'], ['expiration', String(published.at(-1).event.created_at + 28 * 86400)]] },
  });
  const composerTop = () => page.locator('#chat-form').evaluate(form => form.getBoundingClientRect().top + scrollY);
  const populatedTop = await composerTop();
  await page.getByRole('button', { name: 'Volunteers', exact: true }).click();
  await expect(page.locator('#chat-status')).toHaveText('No messages yet.');
  expect(Math.abs(await composerTop() - populatedTop)).toBeLessThan(2);
  await expect(page.locator('#chat-log')).toBeEmpty();
  await expect(page.locator('#room-page')).toHaveAttribute(
    'href',
    'https://www.trustroots.org/volunteers',
  );
  const timestamp = Math.floor(Date.now() / 1000);
  const oldMessage = finalizeEvent({
    kind: 1, created_at: timestamp - 28 * 86400, content: 'Old untagged message', tags: [['t', 'radiostr']],
  }, serviceSecret);
  messages.set(oldMessage.id, oldMessage);
  for (const [key, username] of [[serviceSecret, 'alice'], [serviceSecret, 'bob'], [generateSecretKey(), 'impersonator']]) {
    const event = finalizeEvent({
      kind: 1, created_at: timestamp, content: 'From ' + username,
      tags: [['t', 'radiostr'], ['trustroots_username', username]],
    }, key);
    messages.set(event.id, event);
  }
  await page.getByRole('button', { name: 'Radio', exact: true }).click();
  const roomLink = page.getByRole('link', { name: 'View on Trustroots' });
  await expect(roomLink).toHaveAttribute('href', 'https://www.trustroots.org/circles/radio');
  await expect(roomLink.getByRole('img')).toBeVisible();
  for (const username of ['alice', 'bob']) {
    const message = page.locator('#chat-log li').filter({ hasText: 'From ' + username });
    await expect(message.getByRole('img', { name: 'Signed by Trustroots' })).toHaveAttribute('title', 'Signed by Trustroots');
    await expect(message.getByRole('link', { name: username })).toHaveAttribute('href', 'https://trustroots.org/profile/' + username);
  }
  await expect(page.locator('#chat-log li').filter({ hasText: 'From impersonator' }).getByRole('img', { name: 'Signed with personal key' })).toHaveAttribute('title', 'Signed with personal key');
  await expect(page.locator('#chat-log')).not.toContainText(oldMessage.content);
  await expect(page.locator('#chat-log li').filter({ hasText: 'From impersonator' }).locator('.chat-author-key')).toHaveText(/^npub1/);
});
