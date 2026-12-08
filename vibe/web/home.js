import { decodePlusCodeArea } from './food/plus-code.js';
import { containsNsec, decodeGeohash, encodeGeohash } from './food/food-event.js';
import { connection, currentProvider, disconnectMembers, MEMBERS, PUBLIC, signer } from './home-relay.js';

const $ = (id) => document.getElementById(id);
const now = () => Math.floor(Date.now() / 1000);
const rooms = new Map([
  ['hackers', { topic: 'trustroots-circle-hackers', url: 'https://www.trustroots.org/circles/hackers' }],
  ['hitchhikers', { topic: 'trustroots-circle-hitchhikers', url: 'https://www.trustroots.org/circles/hitchhikers' }],
  ['radio', { topic: 'radiostr', url: 'https://www.trustroots.org/circles/radio' }],
  ['volunteering', { topic: 'trustroots-volunteering', url: 'https://www.trustroots.org/volunteers' }],
]);
const chatTopics = new Set(Array.from(rooms.values(), room => room.topic));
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
    const key = await currentProvider()?.getPublicKey();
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
    (event.kind === 1 && event.tags.some(([k, v]) => k === 't' && chatTopics.has(v)))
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

const profileKinds = [0, 10390, 30390];
function mapProfileKey(event) {
  if (event.kind === 30390) return tag(event, 'p') || tag(event, 'd');
  if (profileKinds.includes(event.kind)) return event.pubkey;
  if (event.kind === 30398 && event.tags.some(([k, v]) => k === 't' && v === 'hosting'))
    return tag(event, 'p');
}

function renderPins() {
  pins?.clearLayers();
  const latest = new Map();
  const all = new Map();
  for (const events of seen.values()) for (const event of events.values()) all.set(event.id, event);
  for (const event of all.values()) {
    const d = tag(event, 'd');
    let address = event.id;
    if (event.kind === 0 || event.kind === 10390)
      address = JSON.stringify([event.kind, event.pubkey]);
    else if (event.kind >= 30000 && event.kind < 40000 && d !== undefined)
      address = JSON.stringify([event.kind, event.pubkey, d]);
    const previous = latest.get(address);
    if (
      !previous ||
      event.created_at > previous.created_at ||
      (event.created_at === previous.created_at && event.id < previous.id)
    )
      latest.set(address, event);
  }
  const profilesView = document.querySelector('[name="map-view"]:checked').value === 'profiles';
  const plotted = new Set();
  let count = 0;
  const records = [...latest.values()].sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  for (const event of records) {
    const profileKey = mapProfileKey(event);
    if (Boolean(profileKey) !== profilesView) continue;
    if (expired(event)) continue;
    if (event.kind === 30398 && all.has(tag(event, 'e'))) continue;
    const circles = labels(event, namespace);
    circles.forEach(addCircle);
    if ($('map-filter').value && !circles.includes($('map-filter').value)) continue;
    const coordinates = position(event);
    if (!coordinates || (profileKey && plotted.has(profileKey))) continue;
    if (profileKey) plotted.add(profileKey);
    count++;
    if (!pins) continue;
    const popup = document.createElement('div');
    if ((tag(event, 'd') || '').startsWith('squatbridge:radar:')) {
      const source = document.createElement('strong');
      source.textContent = 'Squatbridge';
      popup.append(source, document.createElement('br'));
    }
    if (profileKey) {
      let name = tag(event, 'trustroots') || labels(event, 'org.trustroots:username')[0];
      if (!name && profileKinds.includes(event.kind)) {
        try {
          const metadata = JSON.parse(event.content);
          name = metadata.display_name || metadata.name;
        } catch { /* A profile can have tags only. */ }
      }
      const link = document.createElement('a');
      link.textContent = typeof name === 'string' && name || 'View profile';
      link.href = 'web/#profile/' + encodeURIComponent(name && !/^[0-9a-f]{64}$/.test(profileKey) ? name + '@trustroots.org' : profileKey);
      popup.append(link);
    } else popup.append(event.content || tag(event, 'title') || 'Map event');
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
  const noun = profilesView ? 'profile' : 'event';
  $('map-status').textContent = map
    ? count + ' mapped ' + noun + (count === 1 ? '.' : 's.')
    : 'Could not load the map. You can enter a geohash to post.';
}

function remember(url, events) {
  if (!seen.has(url)) seen.set(url, new Map());
  for (const event of events) {
    if (profileKinds.includes(event.kind) || position(event)) seen.get(url).set(event.id, event);
  }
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
  const streams = [{ '#L': ['open-location-code'] }, { kinds: [30397, 30398] }, { kinds: profileKinds }, {}];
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
    noteForm.elements.location.value = encodeGeohash(latlng.lat, latlng.wrap().lng, 6);
    pickedPin?.remove();
    pickedPin = window.L.circleMarker(latlng, { color: '#ae531b', radius: 8 }).addTo(map);
  });
}
document.querySelector('.map-views').onchange = renderPins;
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
    const geohash = noteForm.elements.location.value.trim().toLowerCase();
    if (geohash.length > 12 || !decodeGeohash(geohash))
      throw new Error('Pick a point on the map or enter a valid geohash.');
    const tags = [
      ['d', crypto.randomUUID()],
      ['g', geohash],
    ];
    const circle = $('note-circle').value;
    if (circle) tags.push(['L', namespace], ['l', circle, namespace]);
    const urls = noteForm.elements.audience.value === 'public' ? PUBLIC : [MEMBERS];
    const identity = await getIdentity();
    const draftKey = JSON.stringify([identity.key, geohash, circle, content, urls]);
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
  chatProfiles.clear();
  pendingChat = undefined;
  $('chat-log').replaceChildren();
  chatForm.hidden = true;
  chatForm.reset();
  $('chat-status').textContent =
    'Connect your Nostr signer to open a conversation on the Trustroots members relay.';
}
let selectedRoom = rooms.get('volunteering');
$('chat-rooms').onclick = event => {
  const button = event.target.closest('button');
  if (!button || $('chat-rooms').disabled) return;
  const room = rooms.get(button.value);
  if (selectedRoom === room && activeRoom) return;
  resetChat();
  selectedRoom = room;
  for (const item of $('chat-rooms').elements) item.setAttribute('aria-pressed', String(item === button));
  $('room-name').textContent = button.textContent;
  $('room-page').href = room.url;
  void readChat();
};

const chatProfiles = new Map();

async function displayChatAddresses(relay, authorLabels, generation) {
  const authors = [...authorLabels.keys()].filter(key => !chatProfiles.has(key));
  if (!authors.length) return;
  const profiles = await relay.query([{ kinds: [0], authors }]);
  if (generation !== chatGeneration) return;
  profiles.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  const latest = new Map();
  for (const profile of profiles) {
    if (!latest.has(profile.pubkey)) latest.set(profile.pubkey, profile);
  }
  await Promise.all(authors.map(async key => {
    let address = '';
    try {
      const claimed = JSON.parse(latest.get(key)?.content || '{}')?.nip05;
      if (typeof claimed === 'string' && await window.NostrTools.nip05.isValid(key, claimed))
        address = claimed;
    } catch { /* Missing or invalid profiles leave the npub visible. */ }
    if (generation !== chatGeneration) return;
    chatProfiles.set(key, address);
    if (address) for (const label of authorLabels.get(key)) label.textContent = address + ' · ';
  }));
}

async function readChat() {
  const room = selectedRoom;
  if (!window.nostr?.signEvent) return;
  if (!activeRoom) $('chat-status').textContent = 'Loading messages…';
  const generation = ++chatGeneration;
  try {
    const identity = activeRoom ? member : await getIdentity();
    if (generation !== chatGeneration) return;
    const relay = await connectMembers(identity);
    if (generation !== chatGeneration) return;
    const events = await relay.query([{ kinds: [1], '#t': [room.topic], limit: 200 }]);
    if (generation !== chatGeneration) return;
    const messages = events.filter(
      (e) =>
        !expired(e) &&
        e.created_at <= now() + 60 &&
        !(
          room.topic === 'radiostr' &&
          e.tags.some(([k, v]) => k === 't' && ['nowplaying', 'favorite'].includes(v))
        ),
    );
    messages.sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id));
    const authorLabels = new Map();
    const nodes = messages.map((e) => {
      const li = document.createElement('li');
      if (e.pubkey === identity.key) li.className = 'own';
      const by = document.createElement('small');
      const address = document.createElement('span');
      const cached = chatProfiles.get(e.pubkey);
      if (cached) address.textContent = cached + ' · ';
      if (!authorLabels.has(e.pubkey)) authorLabels.set(e.pubkey, []);
      authorLabels.get(e.pubkey).push(address);
      by.append(address, window.NostrTools.nip19.npubEncode(e.pubkey), ' · ',
        new Date(e.created_at * 1000).toLocaleString());
      li.append(by, e.content);
      return li;
    });
    const log = $('chat-log');
    const followLatest = !activeRoom || log.scrollHeight - log.clientHeight - log.scrollTop < 32;
    log.replaceChildren(...nodes);
    if (followLatest) log.scrollTop = log.scrollHeight;
    void displayChatAddresses(relay, authorLabels, generation).catch(() => {});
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
const chatObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) {
    chatObserver.disconnect();
    void readChat();
  }
});
chatObserver.observe($('chat-heading'));
window.addEventListener('nostr:accountChanged', () => void readChat());
window.addEventListener('nostr:ready', () => {
  if (!activeRoom && $('chat-heading').getBoundingClientRect().top < innerHeight) void readChat();
});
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
  $('chat-rooms').disabled = true;
  try {
    const content = contentOf(chatForm);
    const identity = await getIdentity();
    if (room !== activeRoom) throw new Error('Open the conversation again with this account.');
    const relay = await connectMembers(identity);
    const tags = [['t', room.topic]];
    if (room.topic === 'radiostr') tags.push(['expiration', String(now() + 30 * 86400)]);
    const draftKey = JSON.stringify([identity.key, room.topic, content]);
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
    $('chat-rooms').disabled = false;
  }
};
