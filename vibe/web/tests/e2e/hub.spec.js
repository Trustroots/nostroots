import { test, expect } from './fixtures.js';

const publicKeyHex = 'a'.repeat(64);

async function mockNip7Provider(page, { delayMs = 0 } = {}) {
  await page.addInitScript(({ pubkey, delay }) => {
    function installProvider() {
      window.nostr = {
        async getPublicKey() {
          return pubkey;
        },
        async signEvent(template) {
          return {
            ...template,
            id: '1'.repeat(64),
            pubkey,
            sig: '2'.repeat(128),
          };
        },
      };
    }

    if (delay > 0) {
      setTimeout(installProvider, delay);
    } else {
      installProvider();
    }
  }, { pubkey: publicKeyHex, delay: delayMs });
}

async function mockNip7ProviderWithoutKey(page) {
  await page.addInitScript(() => {
    window.nostr = {
      async getPublicKey() {
        return '';
      },
    };
  });
}

async function mockTrustrootsRelayEvents(page, events) {
  await page.addInitScript(({ relayEvents }) => {
    function matchesFilter(event, filter) {
      if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
      if (filter.authors && !filter.authors.includes(event.pubkey)) return false;
      if (filter['#p']) {
        const pTags = (event.tags || []).filter((tag) => tag[0] === 'p').map((tag) => tag[1]);
        if (!pTags.some((pubkey) => filter['#p'].includes(pubkey))) return false;
      }
      return true;
    }

    class MockWebSocket extends EventTarget {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      constructor(url) {
        super();
        this.url = url;
        this.readyState = MockWebSocket.CONNECTING;
        setTimeout(() => {
          this.readyState = MockWebSocket.OPEN;
          this.dispatchEvent(new Event('open'));
        }, 0);
      }

      send(raw) {
        const data = JSON.parse(raw);
        if (data[0] === 'AUTH') return;
        if (data[0] !== 'REQ') return;
        const subscriptionId = data[1];
        const filters = data.slice(2);
        const matches = relayEvents.filter((event) => filters.some((filter) => matchesFilter(event, filter)));
        setTimeout(() => {
          for (const event of matches) {
            this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(['EVENT', subscriptionId, event]) }));
          }
          this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(['EOSE', subscriptionId]) }));
        }, 0);
      }

      close() {
        if (this.readyState === MockWebSocket.CLOSED) return;
        this.readyState = MockWebSocket.CLOSED;
        this.dispatchEvent(new CloseEvent('close'));
      }
    }

    window.WebSocket = MockWebSocket;
  }, { relayEvents: events });
}

function trustrootsKind0Event(nip05) {
  return {
    id: '3'.repeat(64),
    pubkey: publicKeyHex,
    created_at: 100,
    kind: 0,
    tags: [],
    content: JSON.stringify({ nip05 }),
    sig: '4'.repeat(128),
  };
}

test.describe('Nostroots Web hub', () => {
  test('loads directory icons and map libraries from the homepage origin', async ({ page }) => {
    await page.route('https://tile.openstreetmap.org/**', route => route.abort());
    await page.goto('/');
    await expect(page.locator('#event-map.leaflet-container')).toBeVisible();
    expect(await page.evaluate(() => typeof window.NostrTools?.verifyEvent)).toBe('function');
    const assets = page.locator('script[src]:not([data-nr-vibe-umami]), link[rel="stylesheet"], #directory img');
    const external = await assets.evaluateAll(
      nodes => nodes.map(node => node.src || node.href).filter(url => new URL(url).origin !== location.origin),
    );
    expect(external).toEqual([]);
    const icons = page.locator('#directory img');
    await expect(icons).toHaveCount(8);
    for (const icon of await icons.all()) {
      await icon.scrollIntoViewIfNeeded();
      await icon.evaluate(img => img.decode());
    }
  });

  test('shows map, chat and all grouped directory links on first load', async ({ page, isMobile }) => {
    await page.goto('/');
    const chat = await page.locator('.chat-column').boundingBox();
    const circles = await page.locator('#chat-rooms').boundingBox();
    const conversation = await page.locator('.conversation').boundingBox();
    const map = await page.locator('.map-column').boundingBox();
    const apps = await page.locator('#directory').boundingBox();
    if (isMobile) {
      expect(circles.y + circles.height).toBeLessThanOrEqual(conversation.y);
      expect(map.y + map.height).toBeLessThanOrEqual(chat.y);
      expect(chat.y + chat.height).toBeLessThanOrEqual(apps.y);
    } else {
      expect(circles.x + circles.width).toBeLessThanOrEqual(conversation.x);
      expect(chat.x + chat.width).toBeLessThanOrEqual(map.x);
      expect(map.x + map.width).toBeLessThanOrEqual(apps.x);
    }
    await expect(page.locator('#directory h3').first()).toHaveText('Community apps');
    await expect(page.locator('#third-party-section + #wikis-section h3')).toBeVisible();
    await expect(page.locator('.hub-nav').getByRole('link', {name:'Mobile app'})).toHaveAttribute('href', 'https://team.trustroots.org/apps/');
    await expect(page.locator('#download-section, .card, .app-qr')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'All circles', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#circle-order')).toHaveValue('recent');
    await expect(page.locator('#circle-list button').first()).toHaveText('acroyoga');
    await expect(page.locator('#wikis-section a:visible')).toHaveCount(5);
    const thirdParty = page.locator('#third-party-section');
    await expect(thirdParty.getByRole('link', { name: 'Bookstr' })).toHaveAttribute('href', 'https://bookstr.xyz/');
    await expect(thirdParty.getByRole('link', { name: 'Birdstar' })).toHaveAttribute('href', 'https://birdstar.app/');
    await expect(thirdParty.locator('a:visible')).toHaveCount(4);
    await expect(page.locator('#web-experiences-section a:visible')).toHaveCount(4);
    const wordmark = page.getByRole('banner').getByRole('link', { name: 'Trustroots', exact: true });
    await expect(wordmark).toHaveAttribute('href', 'https://www.trustroots.org/');
    await expect(wordmark.getByRole('img')).toBeVisible();
    expect(await wordmark.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('#browser-extensions-section a')).toHaveCount(1);
  });

  test('shows separate store QR codes at /app/ on desktop', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mobile devices are redirected directly to their app store');

    await page.goto('/app/');

    await expect(page).toHaveURL(/\/app\/$/);
    await expect(page.getByRole('heading', { name: 'Get the Nostroots app' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Nostroots on Google Play' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=org.trustroots.nostroots');
    await expect(page.getByRole('img', { name: 'Google Play QR code' })).toHaveAttribute('src', '../app-qr-android.svg');
    await expect(page.getByRole('link', { name: 'Open Nostroots on the App Store' })).toHaveAttribute('href', 'https://apps.apple.com/app/nostroots/id6755037304');
    await expect(page.getByRole('img', { name: 'App Store QR code' })).toHaveAttribute('src', '../app-qr-ios.svg');
  });

  test('explains how to install a signer when no NIP-07 key is available', async ({ page }) => {
    await page.goto('/');

    const keyStatusButton = page.getByRole('button', { name: 'Connect Nostr signer' });
    await expect(keyStatusButton).toBeVisible();
    await expect(keyStatusButton).toHaveAttribute('aria-haspopup', 'dialog');

    await keyStatusButton.click();

    const modal = page.getByRole('dialog', { name: 'Nostr connection' });
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('heading', { name: 'Connect a Nostr key' })).toBeVisible();
    await expect(modal).toContainText('Firefox support is still under review.');
    await expect(modal.getByRole('link', { name: 'Nostroots Extension' })).toHaveAttribute('href', 'https://chromewebstore.google.com/detail/nostroots-extension/kmgfnmgidnajdpjnpfekmcbbdpgdimhf');
    await expect(modal.getByRole('link', { name: 'mobile app' })).toHaveAttribute('href', 'https://team.trustroots.org/apps/');

    await modal.getByRole('button', { name: 'Close Nostr connection information' }).click();

    await expect(modal).toBeHidden();
  });

  test('explains how to generate a key when the signer has none', async ({ page }) => {
    await mockNip7ProviderWithoutKey(page);
    await page.goto('/');

    const keyStatusButton = page.getByRole('button', { name: 'Connect Nostr signer' });
    await expect(keyStatusButton).toBeVisible();
    await keyStatusButton.click();

    const modal = page.getByRole('dialog', { name: 'Nostr connection' });
    await expect(modal.getByRole('heading', { name: 'Set up your Nostr key' })).toBeVisible();
    await expect(modal).toContainText('Generate or import a key');
  });

  test('hides app download prompts in Nostroots Browser', async ({ browser }) => {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1 NostrootsBrowser/1.0 iOS-native',
    });
    const page = await context.newPage();
    await page.goto('/');

    await expect(page.locator('#download-section')).toBeHidden();
    await expect(page.locator('html')).toHaveClass(/is-in-nostroots-browser/);
    await expect(page.locator('.hub-nav').getByRole('link', { name: 'Mobile app' })).toBeHidden();
    await expect(page.locator('#web-experiences-heading')).toBeHidden();
    await expect(page.locator('#web-experiences-section .section-lead')).toBeHidden();
    await expect(page.getByRole('link', { name: /Food Circle/ })).toBeVisible();
    await expect(page.locator('.directory a').filter({ hasText: /Nostroots Web sketch|Squatbridge|Radiostr/ })).toHaveCount(0);

    await context.close();
  });

  test('hides app links when the Nostroots Browser bridge arrives after page startup', async ({ page }) => {
    await page.addInitScript(() => {
      setTimeout(() => {
        window.nostr = { __nostrootsBrowser: true };
      }, 100);
    });
    await page.goto('/');

    await expect(page.locator('.hub-nav').getByRole('link', { name: 'Mobile app' })).toBeHidden();
  });

  test('links to a Trustroots profile when the NIP-07 key has a Trustroots NIP-05', async ({ page, isMobile }) => {
    await mockNip7Provider(page);
    await mockTrustrootsRelayEvents(page, [trustrootsKind0Event('Alice@www.trustroots.org')]);

    await page.goto('/');

    await page.getByRole('region', { name: 'Connection status' }).getByRole('button').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#nostr-key-status')).toBeHidden();
    await expect(page.locator('#trustroots-identity-status .identity-link-label')).toHaveText('alice@trustroots.org');
    expect(await page.locator('#trustroots-identity-status').getAttribute('href')).toBeNull();
    await expect(page.locator('#trustroots-identity-status')).toHaveAttribute('role', 'button');
    await expect(page.locator('#trustroots-identity-status')).toHaveAttribute('title', 'About your linked Trustroots identity');
    await expect(page.locator('#trustroots-identity-status')).toHaveAttribute('aria-label', 'About your linked Trustroots identity');
    await expect(page.locator('#trustroots-identity-status .identity-link-label')).toBeVisible({ visible: !isMobile });
    await expect(page.locator('#trustroots-identity-status .identity-link-icon')).toBeVisible({ visible: isMobile });
    await expect(page.locator('#browser-extensions-section')).toBeHidden();
    await expect(page.locator('#web-experiences-heading')).toBeVisible();
    await page.locator('#trustroots-identity-status').click();
    const modal = page.getByRole('dialog', { name: 'Nostr connection' });
    await expect(modal.getByRole('heading', { name: 'Trustroots identity linked' })).toBeVisible();
    await expect(modal).toContainText('alice@trustroots.org is linked to the public key held by your signer.');
    await expect(modal.locator('[data-nip7-linked-npub]')).toHaveText(/^npub1.{5}\.\.\..{8}$/);
    await expect(modal.locator('[data-nip7-linked-npub]')).toHaveAttribute('title', /^npub1/);
    await expect(modal.getByRole('link', { name: 'Change your Trustroots profile link' })).toHaveAttribute('href', 'https://www.trustroots.org/profile/edit/networks');
  });

  test('prompts users to link Trustroots when the NIP-07 key has no Trustroots NIP-05', async ({ page }) => {
    await mockNip7Provider(page);
    await mockTrustrootsRelayEvents(page, []);

    await page.goto('/');

    await page.getByRole('region', { name: 'Connection status' }).getByRole('button').first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#nostr-key-status')).toContainText(/^npub1/);
    await expect(page.locator('#trustroots-identity-status')).toBeHidden();
    await expect(page.locator('#browser-extensions-section')).toBeHidden();
    await page.locator('#nostr-key-status').click();
    const modal = page.getByRole('dialog', { name: 'Nostr connection' });
    await expect(modal.getByRole('heading', { name: 'Link your Trustroots identity' })).toBeVisible();
    await expect(modal.getByRole('link', { name: 'Open Trustroots profile settings' })).toHaveAttribute('href', 'https://www.trustroots.org/profile/edit/networks');
  });

  test('detects a NIP-07 key injected after the hub starts', async ({ page }) => {
    await mockNip7Provider(page, { delayMs: 500 });
    await mockTrustrootsRelayEvents(page, []);

    await page.goto('/');

    await page.getByRole('button', {name:'Connect Nostr signer'}).click();
    await expect(page.locator('#nostr-key-status')).toContainText(/^npub1/);
    await expect(page.locator('#trustroots-identity-status')).toBeHidden();
    await expect(page.locator('#browser-extensions-section')).toBeHidden();
  });


  test('serves the background page with canonical metadata, anchors, and footer links', async ({ page }) => {
    await page.goto('/background/');

    await expect(page).toHaveTitle('Nostroots — Background');
    await expect(page.getByRole('heading', { name: 'Background' })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://nos.trustroots.org/background/');
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://nos.trustroots.org/background/');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://nos.trustroots.org/og-image.png');
    await expect(page.getByRole('link', { name: 'Technology' })).toHaveAttribute('href', '#technology--protocol');
    await expect(page.locator('#nostr-key-status')).toContainText('no nostr key detected');
    await expect(page.locator('#trustroots-identity-status')).toBeHidden();

    await page.getByRole('link', { name: 'Technology' }).click();
    await expect(page).toHaveURL(/#technology--protocol$/);
    await expect(page.getByRole('heading', { name: 'Technology & Protocol' })).toBeVisible();

    const footer = page.locator('footer.site-footer');
    await expect(footer.getByRole('link', { name: 'Trustroots', exact: true })).toHaveAttribute('href', 'https://www.trustroots.org/');
    await expect(footer.getByRole('link', { name: 'Apps', exact: true })).toHaveAttribute('href', 'https://team.trustroots.org/apps/');
    await expect(footer.getByRole('link', { name: 'Support' })).toHaveAttribute('href', 'https://www.trustroots.org/support');
    await expect(footer.getByRole('link', { name: 'Edit this page' })).toHaveAttribute('href', 'https://github.com/Trustroots/nostroots/edit/main/vibe/web/background/index.html');
    await expect(footer.locator('.site-footer-build')).toBeVisible();
  });

  test('keeps old more URLs compatible with the background page', async ({ page }) => {
    for (const url of ['/more.html', '/more/']) {
      const response = await page.request.get(url);
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain('https://nos.trustroots.org/background/');
    }
  });

  test('restores chat and map circles from homepage fragments', async ({ page }) => {
    await page.goto('/#hackers');
    await expect(page.locator('#room-name')).toHaveText('Hackers');
    await expect(page.getByRole('button', { name: 'Hackers', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Hitchhikers', exact: true }).click();
    await expect(page).toHaveURL(/\/#hitchhikers$/);
    await expect(page.getByRole('button', { name: 'Hitchhikers', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.locator('#room-name')).toHaveText('Hitchhikers');
    await page.getByRole('button', { name: 'All circles', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'All circles', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Hitchhikers', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page.locator('#room-name')).toHaveText('Hackers');
  });

  test('shares map views alone and with a chat room', async ({ page }) => {
    await page.goto('/#hosting');
    await expect(page.getByRole('radio', { name: 'Hosting' })).toBeChecked();
    await page.getByRole('button', { name: 'Hitchhikers', exact: true }).click();
    await expect(page).toHaveURL(/#hitchhikers\/hosting$/);
    await page.getByRole('radio', { name: 'Events' }).check();
    await expect(page).toHaveURL(/#hitchhikers\/events$/);
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Events' })).toBeChecked();
    await expect(page.locator('#room-name')).toHaveText('Hitchhikers');
    await expect(page.getByRole('button', { name: 'Hitchhikers', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'All circles', exact: true }).click();
    await expect(page).toHaveURL(/#\/events$/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'All circles', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('radio', { name: 'Events' })).toBeChecked();
    await page.getByRole('radio', { name: 'Locations' }).check();
    await expect(page).toHaveURL(/#\/locations$/);
    await page.goBack();
    await expect(page.getByRole('radio', { name: 'Events' })).toBeChecked();
    await page.getByRole('radio', { name: 'All', exact: true }).check();
    await expect(page).toHaveURL(/\/$/);
  });

  test('shares the selected map circle through view changes and history', async ({ page }) => {
    await page.goto('/#meetings');
    await expect(page.getByRole('radio', { name: 'Meeting' })).toBeChecked();
    const punks = page.getByRole('button', { name: 'punks', exact: true });
    await punks.click();
    await expect(page).toHaveURL(/#circle\/punks\/meeting$/);
    await page.getByRole('radio', { name: 'Events' }).check();
    await expect(page).toHaveURL(/#circle\/punks\/events$/);
    await page.reload();
    await expect(punks).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Hitchhikers', exact: true }).click();
    await expect(page).toHaveURL(/#hitchhikers\/events$/);
    await expect(page.locator('#room-name')).toHaveText('Hitchhikers');
    await page.goBack();
    await expect(punks).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#room-name')).toHaveText('punks');
  });

  test('redirects legacy root hash routes to the web app', async ({ page }) => {
    await page.goto('/#stats');

    await expect(page).toHaveURL(/\/web\/#stats$/);
  });

  test('redirects legacy root query shortcuts to the web app', async ({ page }) => {
    await page.goto('/?welcome=1');

    await expect(page).toHaveURL(/\/web\/\?welcome=1/);
  });

  test('redirects old v0 app links to the web app', async ({ page }) => {
    await page.goto('/v0/#stats');

    await expect(page).toHaveURL(/\/web\/#stats$/);
  });

  test('does not serve the old Trustroots map path', async ({ page }) => {
    const response = await page.goto('/trustroots-map/');

    expect(response?.status()).toBe(404);
  });
});
