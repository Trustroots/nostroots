import { decodePlusCodeArea, encodePlusCode, normalizePlusCode } from './food/plus-code.js';
import { containsNsec, decodeGeohash, getPlusCodePrefixTags } from './food/food-event.js';
import { connection, disconnectMembers, MEMBERS, PUBLIC, signer } from './home-relay.js';

const $ = (id) => document.getElementById(id);
const now = () => Math.floor(Date.now() / 1000);
const rooms = {
  hackers: 'trustroots-circle-hackers',
  hitchhikers: 'trustroots-circle-hitchhikers',
  radio: 'radiostr',
  volunteering: 'trustroots-volunteering',
};
const namespace = 'trustroots-circle';
const tag = (event, name) => event.tags.find((item) => item[0] === name)?.[1];
const labels = (event, name) =>
  event.tags.filter((item) => item[0] === 'l' && item[2] === name).map((item) => item[1]);
const expired = (event) =>
  event.tags.some(([name, time]) => name === 'expiration' && Number(time) <= now());
const noteForm = $('note-form');
const chatForm = $('chat-form');
const seen = new Map();
let pendingNote, pendingChat;
const cursors = new Map();
let member,
  memberMap = false,
  chatGeneration = 0,
  activeRoom = '',
  map,
  pins,
  pickedPin;

function clearMemberState() {
  member = undefined;
  pendingNote = undefined;
  memberMap = false;
  $('member-map').hidden = false;
  disconnectMembers();
  seen.delete(MEMBERS);
  cursors.delete(MEMBERS);
  resetChat();
  renderPins();
}
window.addEventListener('nostr:accountChanged', clearMemberState);
window.addEventListener('pagehide', clearMemberState);
window.addEventListener('focus', async () => {
  const identity = member;
  if (!identity) return;
  try {
    const key = await window.nostr?.getPublicKey();
    if (member === identity && key !== identity.key) clearMemberState();
  } catch {
    if (member === identity) clearMemberState();
  }
});

async function getIdentity() {
  const identity = await signer();
  if (member && member.key !== identity.key) clearMemberState();
  if (!member)
    window.dispatchEvent(new CustomEvent('nostroots:connected', { detail: identity.key }));
  member = identity;
  return identity;
}

function position(event) {
  if (
    [4, 1059, 22242].includes(event.kind) ||
    (event.kind === 1 && event.tags.some(([k, v]) => k === 't' && Object.values(rooms).includes(v)))
  )
    return null;
  const code = labels(event, 'open-location-code')[0];
  const area = decodePlusCodeArea(code);
  if (area && area.south < area.north && area.west < area.east)
    return [area.centerLat, area.centerLng];
  const geo = decodeGeohash(tag(event, 'g'));
  return geo && [geo.latitude, geo.longitude];
}

function addCircle(value) {
  if (!value || value.length > 80 || [...$('map-filter').options].some((o) => o.value === value))
    return;
  for (const id of ['map-filter', 'note-circle']) $(id).add(new Option(value, value));
}
for (const slug of [...(window.SQUATBRIDGE_CIRCLES?.slugs || [])].sort()) addCircle(slug);

function renderPins() {
  pins?.clearLayers();
  const latest = new Map();
  const all = new Map();
  for (const events of seen.values()) for (const event of events.values()) all.set(event.id, event);
  for (const event of all.values()) {
    const d = tag(event, 'd');
    const address =
      event.kind >= 30000 && event.kind < 40000 && d !== undefined
        ? JSON.stringify([event.kind, event.pubkey, d])
        : event.id;
    const previous = latest.get(address);
    if (
      !previous ||
      event.created_at > previous.created_at ||
      (event.created_at === previous.created_at && event.id < previous.id)
    )
      latest.set(address, event);
  }
  let count = 0;
  for (const event of latest.values()) {
    if (expired(event)) continue;
    if (event.kind === 30398 && all.has(tag(event, 'e'))) continue;
    const circles = labels(event, namespace);
    circles.forEach(addCircle);
    if ($('map-filter').value && !circles.includes($('map-filter').value)) continue;
    const coordinates = position(event);
    if (!coordinates) continue;
    count++;
    if (!pins) continue;
    const popup = document.createElement('div');
    if ((tag(event, 'd') || '').startsWith('squatbridge:radar:')) {
      const source = document.createElement('strong');
      source.textContent = 'Squatbridge';
      popup.append(source, document.createElement('br'));
    }
    popup.append(event.content || tag(event, 'title') || 'Map event');
    if (circles.length) popup.append(document.createElement('br'), circles.join(' · '));
    window.L.circleMarker(coordinates, {
      radius: 6,
      color: '#005541',
      fillColor: '#12b591',
      fillOpacity: 0.85,
    })
      .bindPopup(popup)
      .addTo(pins);
  }
  $('map-status').textContent = map
    ? count + (count === 1 ? ' mapped event.' : ' mapped events.')
    : 'Could not load the map. You can enter a Plus Code to post.';
}

function remember(url, events) {
  if (!seen.has(url)) seen.set(url, new Map());
  for (const event of events) if (position(event)) seen.get(url).set(event.id, event);
}

async function connectMembers(identity) {
  const relay = await connection(MEMBERS, identity);
  if (member?.key !== identity.key) throw new Error('Reconnect your signer to continue.');
  if (!memberMap) {
    memberMap = true;
    $('member-map').hidden = true;
    void readMap(MEMBERS, false).catch((error) => {
      $('map-status').textContent = 'Could not load members’ notes. ' + error.message;
    });
  }
  return relay;
}

async function readMap(url, older) {
  const identity = url === MEMBERS ? member : undefined;
  const relay = await connection(url, identity);
  // A general stream also finds geohash-only events of other kinds. Paginate
  // independently so busy chat relays cannot crowd out labelled map events.
  const streams = [{ '#L': ['open-location-code'] }, { kinds: [30397, 30398] }, {}];
  const offsets = cursors.get(url) || [];
  const pages = await Promise.all(
    streams.map(async (filter, i) => {
      if (older && offsets[i] === null) return [];
      const query = { ...filter, limit: 150 };
      if (older && offsets[i] !== undefined) query.until = offsets[i];
      const events = await relay.query([query]);
      if (older || offsets[i] === undefined) {
        offsets[i] = !events.length ? null : Math.min(...events.map((e) => e.created_at)) - 1;
      }
      return events;
    }),
  );
  if (identity && identity !== member && identity.key !== member?.key) return;
  cursors.set(url, offsets);
  remember(url, pages.flat());
  renderPins();
}

let reading = false;
async function loadMap(older = false) {
  if (reading) return;
  reading = true;
  $('older-events').disabled = true;
  try {
    const urls = memberMap ? [...PUBLIC, MEMBERS] : PUBLIC;
    const results = await Promise.allSettled(urls.map((url) => readMap(url, older)));
    renderPins();
    const failures = results.flatMap((result, i) =>
      result.status === 'rejected' ? [new URL(urls[i]).hostname] : [],
    );
    if (failures.length)
      $('map-status').append(' Could not load events from ' + failures.join(', ') + '.');
  } finally {
    reading = false;
    $('older-events').disabled = false;
  }
}

if (window.L) {
  map = window.L.map('event-map', { scrollWheelZoom: false }).setView([20, 0], 2);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  }).addTo(map);
  pins = window.L.layerGroup().addTo(map);
  map.on('click', ({ latlng }) => {
    if (!$('add-note').open || noteForm.elements.location.disabled) return;
    noteForm.elements.location.value = encodePlusCode(latlng.lat, latlng.wrap().lng, 8);
    pickedPin?.remove();
    pickedPin = window.L.circleMarker(latlng, { color: '#ae531b', radius: 8 }).addTo(map);
  });
}
$('map-filter').onchange = renderPins;
$('older-events').onclick = () => loadMap(true);
$('member-map').onclick = async () => {
  try {
    const identity = await getIdentity();
    await connectMembers(identity);
  } catch (error) {
    $('map-status').textContent = error.message;
  }
};
void loadMap();
setInterval(() => {
  if (!document.hidden) void loadMap();
}, 60000);

function contentOf(form) {
  const content = form.elements.content.value.trim();
  if (!content || containsNsec(content)) throw new Error('Enter text without a Nostr private key.');
  return content;
}

noteForm.onsubmit = async (event) => {
  event.preventDefault();
  const button = noteForm.querySelector('button');
  if (button.disabled) return;
  for (const field of noteForm.elements) field.disabled = true;
  try {
    const content = contentOf(noteForm);
    if (content.length < 3) throw new Error('Write at least three characters.');
    const code = normalizePlusCode(noteForm.elements.location.value);
    const area = decodePlusCodeArea(code);
    if (!area || area.south >= area.north || area.west >= area.east)
      throw new Error('Pick a point on the map or enter a valid Plus Code.');
    const tags = [
      ['d', crypto.randomUUID()],
      ['L', 'open-location-code'],
      ['l', code, 'open-location-code'],
      ...getPlusCodePrefixTags(code),
    ];
    const circle = $('note-circle').value;
    if (circle) tags.push(['L', namespace], ['l', circle, namespace]);
    const urls = noteForm.elements.audience.value === 'public' ? PUBLIC : [MEMBERS];
    const identity = await getIdentity();
    const draftKey = JSON.stringify([identity.key, code, circle, content, urls]);
    if (pendingNote?.draftKey !== draftKey) {
      pendingNote = {
        draftKey,
        event: await identity.sign({ kind: 30397, created_at: now(), tags, content }),
      };
    }
    const signed = pendingNote.event;
    const results = await Promise.allSettled(
      urls.map(async (url) => {
        const relay = await (url === MEMBERS ? connectMembers(identity) : connection(url));
        await relay.publish(signed);
        if (url !== MEMBERS || member?.key === identity.key) remember(url, [signed]);
      }),
    );
    $('note-status').textContent = results
      .map(
        (result, i) =>
          new URL(urls[i]).hostname +
          (result.status === 'fulfilled' ? ' accepted.' : ' — ' + result.reason.message),
      )
      .join(' ');
    if (results.some((result) => result.status === 'fulfilled')) {
      pendingNote = undefined;
      noteForm.reset();
      pickedPin?.remove();
      renderPins();
    }
  } catch (error) {
    $('note-status').textContent = error.message;
  } finally {
    for (const field of noteForm.elements) field.disabled = false;
  }
};

function resetChat() {
  chatGeneration++;
  activeRoom = '';
  pendingChat = undefined;
  $('chat-log').replaceChildren();
  chatForm.hidden = true;
  chatForm.reset();
  $('chat-status').textContent =
    'Sign in on Trustroots and connect your signer to open a conversation.';
}
$('chat-room').onchange = () => {
  resetChat();
  const room = $('chat-room').value;
  $('room-page').href =
    'https://www.trustroots.org/' + (room === 'volunteering' ? 'volunteers' : 'circles/' + room);
};

async function requireRoom(room) {
  let response;
  try {
    response = await fetch('https://www.trustroots.org/api/tribes/chat/' + room + '/access', {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    throw new Error(
      'Could not confirm room access. Use “View on Trustroots” to open the conversation.',
    );
  }
  if (response.status === 401)
    throw new Error('Sign in on Trustroots, then open the conversation again.');
  if (response.status === 403)
    throw new Error('Trustroots has not granted access to this conversation.');
  if (response.status !== 204)
    throw new Error('Could not confirm access. Open this conversation on Trustroots.');
}

async function readChat() {
  const room = $('chat-room').value;
  const generation = ++chatGeneration;
  try {
    await requireRoom(room);
    if (generation !== chatGeneration) return;
    const identity = activeRoom ? member : await getIdentity();
    const relay = await connectMembers(identity);
    const events = await relay.query([{ kinds: [1], '#t': [rooms[room]], limit: 200 }]);
    if (generation !== chatGeneration) return;
    const messages = events.filter(
      (e) =>
        !expired(e) &&
        e.created_at <= now() + 60 &&
        !(
          room === 'radio' &&
          e.tags.some(([k, v]) => k === 't' && ['nowplaying', 'favorite'].includes(v))
        ),
    );
    messages.sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id));
    const nodes = messages.map((e) => {
      const li = document.createElement('li');
      const by = document.createElement('small');
      by.textContent =
        e.pubkey.slice(0, 12) + ' · ' + new Date(e.created_at * 1000).toLocaleString();
      li.append(by, e.content);
      return li;
    });
    $('chat-log').replaceChildren(...nodes);
    chatForm.hidden = false;
    activeRoom = room;
    $('chat-status').textContent = messages.length ? '' : 'No messages yet.';
  } catch (error) {
    if (generation !== chatGeneration) return;
    activeRoom = '';
    $('chat-log').replaceChildren();
    chatForm.hidden = true;
    $('chat-status').textContent = error.message;
  }
}
$('load-chat').onclick = readChat;
setInterval(() => {
  if (activeRoom && !document.hidden && !chatForm.querySelector('button').disabled) void readChat();
}, 20000);

chatForm.onsubmit = async (event) => {
  event.preventDefault();
  const room = activeRoom;
  const button = chatForm.querySelector('button');
  if (!room || button.disabled) return;
  chatForm.elements.content.disabled = true;
  button.disabled = true;
  $('chat-room').disabled = true;
  try {
    const content = contentOf(chatForm);
    await requireRoom(room);
    const identity = await getIdentity();
    if (room !== activeRoom) throw new Error('Open the conversation again with this account.');
    const relay = await connectMembers(identity);
    const tags = [['t', rooms[room]]];
    if (room === 'radio') tags.push(['expiration', String(now() + 30 * 86400)]);
    const draftKey = JSON.stringify([identity.key, room, content]);
    if (pendingChat?.draftKey !== draftKey) {
      pendingChat = {
        draftKey,
        event: await identity.sign({ kind: 1, created_at: now(), tags, content }),
      };
    }
    await relay.publish(pendingChat.event);
    pendingChat = undefined;
    chatForm.reset();
    await readChat();
  } catch (error) {
    $('chat-status').textContent = error.message;
  } finally {
    chatForm.elements.content.disabled = false;
    button.disabled = false;
    $('chat-room').disabled = false;
  }
};
