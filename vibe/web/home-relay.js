// One authenticated connection serves both map and chat. Keep member events in memory.
export const MEMBERS = 'wss://nip42.trustroots.org';
export const PUBLIC = ['wss://relay.trustroots.org', 'wss://relay.nomadwiki.org'];
const connections = new Map();

export function currentProvider() {
  return window.nostrootsRemoteSigner || window.nostr;
}

export async function signer() {
  if (!window.NostrTools) throw new Error('Could not load Nostr support. Reload and try again.');
  const provider = currentProvider();
  if (!provider?.signEvent) throw new Error('Open the Nostr connection in the header to connect your signer.');
  const key = await provider.getPublicKey();
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Connect your Nostr key first.');
  return {
    key,
    async sign(template) {
      const event = await provider.signEvent(template);
      if (
        currentProvider() !== provider ||
        event.pubkey !== key ||
        !window.NostrTools.verifyEvent(event)
      ) {
        throw new Error('The signer changed. Reconnect and try again.');
      }
      return event;
    },
  };
}

export function disconnectMembers() {
  connections.get(MEMBERS)?.socket.close();
  connections.delete(MEMBERS);
}

export async function connection(url, identity) {
  if (!window.NostrTools) throw new Error('Could not load Nostr support. Reload and try again.');
  if (url === MEMBERS && !identity) throw new Error('Connect to read members’ events.');
  const current = connections.get(url);
  if (current && current.key === identity?.key && current.socket.readyState < 2)
    return current.ready;
  current?.socket.close();
  const socket = new WebSocket(url);
  const pending = new Map();
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const session = { socket, key: identity?.key, ready };
  connections.set(url, session);
  const timeout = setTimeout(() => {
    rejectReady(new Error('Relay connection timed out.'));
    socket.close();
  }, 20000);

  function request(id, frame, receive) {
    return new Promise((resolve, reject) => {
      function finish(error, value) {
        clearTimeout(timer);
        pending.delete(id);
        if (frame[0] === 'REQ' && socket.readyState === 1)
          socket.send(JSON.stringify(['CLOSE', id]));
        if (error) reject(error);
        else resolve(value);
      }
      const timer = setTimeout(() => finish(new Error('Relay response timed out.')), 12000);
      pending.set(id, { receive: (message) => receive(message, finish), finish });
      try {
        socket.send(JSON.stringify(frame));
      } catch (error) {
        finish(error);
      }
    });
  }

  function acknowledge(verb, event) {
    return request(event.id, [verb, event], (message, finish) => {
      if (message[0] === 'OK')
        finish(message[2] === true ? null : new Error(message[3] || 'Relay declined the event.'));
    });
  }

  const client = {
    publish: (event) => acknowledge('EVENT', event),
    query(filters) {
      const id = crypto.randomUUID();
      const events = new Map();
      return request(id, ['REQ', id, ...filters], (message, finish) => {
        if (message[0] === 'EVENT') {
          const event = message[2];
          if (
            window.NostrTools.verifyEvent(event) &&
            window.NostrTools.matchFilters(filters, event)
          )
            events.set(event.id, event);
        } else if (message[0] === 'EOSE') finish(null, [...events.values()]);
        else if (message[0] === 'CLOSED')
          finish(new Error(message[2] || 'Relay declined the subscription.'));
      });
    },
  };
  function connected() {
    clearTimeout(timeout);
    resolveReady(client);
  }
  socket.onopen = () => {
    if (!identity) connected();
  };
  socket.onmessage = async ({ data }) => {
    let frame;
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    if (!Array.isArray(frame)) return;
    if (frame[0] === 'AUTH' && identity && typeof frame[1] === 'string') {
      try {
        const event = await identity.sign({
          kind: 22242,
          created_at: Math.floor(Date.now() / 1000),
          content: '',
          tags: [
            ['relay', url],
            ['challenge', frame[1]],
          ],
        });
        await acknowledge('AUTH', event);
        connected();
      } catch (error) {
        rejectReady(error);
        socket.close();
      }
    } else {
      try {
        pending.get(frame[1])?.receive(frame);
      } catch {
        /* Ignore malformed relay events. */
      }
    }
  };
  socket.onclose = () => {
    clearTimeout(timeout);
    if (connections.get(url) === session) connections.delete(url);
    const error = new Error('Relay disconnected.');
    rejectReady(error);
    for (const operation of pending.values()) operation.finish(error);
  };
  return ready;
}
