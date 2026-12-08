// The session belongs to this page. Only the disposable client key enters the browser.
const panel = document.querySelector('#remote-signer');
const control = selector => panel.querySelector(selector);
const modal = panel.closest('[role=dialog]');
const status = control('[data-status]');
const metadata = { name: 'Nostroots', url: location.origin };
let session;

function clearPairing() {
  control('[data-pair]').hidden = true;
  control('[data-uri]').value = '';
  control('[data-open]').removeAttribute('href');
  control('canvas').width = 0;
  control('canvas').hidden = true;
  control('[data-bunker]').reset();
  control('[data-cancel]').hidden = true;
}

function end(message = '') {
  if (session) {
    clearTimeout(session.timer);
    session.abort.abort();
    session.signer?.close();
    session.pool?.destroy();
    session = undefined;
  }
  clearPairing();
  control('[data-approve]').hidden = true;
  control('[data-approve]').removeAttribute('href');
  control('[data-setup]').hidden = false;
  control('[data-disconnect]').hidden = true;
  delete window.nostrootsRemoteSigner;
  status.textContent = message;
}

async function drawQR(uri, attempt) {
  try {
    const { toQR } = await import('./vendor/toqr/toqr.js');
    if (session !== attempt || attempt.connected) return;
    const pixels = toQR(uri);
    const size = Math.sqrt(pixels.length);
    const canvas = control('canvas');
    const scale = 4;
    canvas.width = canvas.height = (size + 8) * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    pixels.forEach((dark, index) => {
      if (dark) ctx.fillRect((4 + index % size) * scale, (4 + Math.floor(index / size)) * scale, scale, scale);
    });
    canvas.hidden = false;
  } catch {
    // The text link works independently of the QR renderer.
  }
}

async function connect(input) {
  end();
  const attempt = { abort: new AbortController() };
  session = attempt;
  attempt.timer = setTimeout(() => end('Connection timed out. Create a new link or try your signer again.'), 120000);
  control('[data-setup]').hidden = true;
  control('[data-cancel]').hidden = false;
  status.textContent = 'Connecting to your signer…';
  try {
    const tools = window.NostrTools;
    const { BunkerSigner, createNostrConnectURI, parseBunkerInput } =
      await import('https://cdn.jsdelivr.net/npm/nostr-tools@2.25.2/nip46/+esm');
    if (session !== attempt) return;
    const secretKey = tools.generateSecretKey();
    attempt.pool = new tools.SimplePool();
    const options = {
      pool: attempt.pool,
      onauth(url) {
        if (session !== attempt || !/^https:\/\//i.test(url)) return;
        const link = control('[data-approve]');
        link.href = url;
        link.hidden = false;
        if (modal.hidden) {
          const trigger = document.querySelector('.identity-status [aria-controls="nip7-info-modal"]:not([hidden])');
          trigger?.click();
        }
      },
    };
    if (input !== undefined) {
      const pointer = input.startsWith('bunker://') && await parseBunkerInput(input);
      if (session !== attempt) return;
      if (!pointer?.relays.length || !pointer.relays.every(url => /^wss:\/\//i.test(url))) {
        throw new Error('invalid bunker link');
      }
      attempt.signer = BunkerSigner.fromBunker(secretKey, pointer, options);
      await attempt.signer.connect(metadata);
      if (session !== attempt) return;
      void attempt.signer.switchRelays();
    } else {
      const uri = createNostrConnectURI({
        ...metadata,
        clientPubkey: tools.getPublicKey(secretKey),
        secret: crypto.randomUUID(),
        relays: ['wss://relay.primal.net'],
      });
      const pending = BunkerSigner.fromURI(secretKey, uri, options, attempt.abort.signal);
      control('[data-open]').href = uri;
      control('[data-uri]').value = uri;
      control('[data-pair]').hidden = false;
      status.textContent = 'Scan, open or copy the link, then approve the connection in your signer.';
      void drawQR(uri, attempt);
      const signer = await pending;
      if (session !== attempt) { await signer.close(); return; }
      attempt.signer = signer;
    }
    const key = await attempt.signer.getPublicKey();
    if (session !== attempt) return;
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('invalid account');
    attempt.connected = true;
    clearTimeout(attempt.timer);
    window.nostrootsRemoteSigner = {
      getPublicKey: async () => key,
      async signEvent(template) {
        let timer;
        const expected = tools.getEventHash({ ...template, pubkey: key });
        try {
          const event = await Promise.race([
            attempt.signer.signEvent(template),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error('Signer approval timed out. Try again.')), 120000);
            }),
          ]);
          if (session !== attempt || event.id !== expected || event.pubkey !== key) {
            throw new Error('Signer returned a different event.');
          }
          return event;
        } finally {
          clearTimeout(timer);
        }
      },
    };
    clearPairing();
    control('[data-approve]').hidden = true;
    control('[data-disconnect]').hidden = false;
    status.textContent = 'Remote signer connected.';
    window.dispatchEvent(new Event('nostr:accountChanged'));
    window.dispatchEvent(new CustomEvent('nostroots:connected', { detail: key }));
  } catch (error) {
    if (session !== attempt) return;
    end(error.message === 'invalid bunker link' ? 'Paste a bunker:// link that includes a secure relay.' :
      'Could not connect. Check your signer and relay, then try again.');
  }
}

control('[data-start]').onclick = () => connect();
control('[data-bunker]').onsubmit = event => {
  event.preventDefault();
  void connect(event.target.elements.bunker.value.trim());
};
control('[data-copy]').onclick = async () => {
  const field = control('[data-uri]');
  try {
    await navigator.clipboard.writeText(field.value);
    status.textContent = 'Link copied. Paste it into your signer.';
  } catch {
    field.select();
    status.textContent = 'Copy the selected link and paste it into your signer.';
  }
};
control('[data-cancel]').onclick = () => end();
control('[data-disconnect]').onclick = () => { end(); location.reload(); };
modal.addEventListener('connection-dialog-closed', () => { if (!session?.connected) end(); });
window.addEventListener('pagehide', event => {
  if (event.persisted && session?.connected) {
    window.addEventListener('pageshow', () => location.reload(), { once: true });
  }
  end();
});
