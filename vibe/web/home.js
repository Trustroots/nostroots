import { hackerLocation } from './home-hackerspaces.js';
import { decodePlusCodeArea } from './food/plus-code.js';
import { containsNsec, decodeGeohash, encodeGeohash } from './food/food-event.js';
import { connection, currentProvider, disconnectMembers, MEMBERS, PUBLIC, signer } from './home-relay.js';
import { canonicalTrustrootsCircleSlugKey, TRUSTROOTS_CIRCLE_SLUG_LIST } from './trustroots-circles.js';

const $ = (id) => document.getElementById(id);
const now = () => Math.floor(Date.now() / 1000);
const rooms = new Map([
  ['hackers', { name: 'Hackers', topic: 'trustroots-circle-hackers', url: 'https://www.trustroots.org/circles/hackers' }],
  ['hitch', { name: 'Hitchhikers', topic: 'trustroots-circle-hitchhikers', url: 'https://www.trustroots.org/circles/hitchhikers' }],
  ['radio', { name: 'Radio', topic: 'radiostr', url: 'https://www.trustroots.org/circles/radio' }],
  ['volunteers', { name: 'Volunteers', topic: 'trustroots-volunteering', url: 'https://www.trustroots.org/volunteers' }],
]);
const chatLifetimeSeconds = 28 * 24 * 60 * 60;
const chatTopics = new Set(Array.from(rooms.values(), room => room.topic));
const namespace = 'trustroots-circle';
const tag = (event, name) => event.tags.find((item) => item[0] === name)?.[1];
const labels = (event, name) =>
  event.tags.filter((item) => item[0] === 'l' && item[2] === name).map((item) => item[1]);
const expired = (event) =>
  event.tags.some(([name, time]) => name === 'expiration' && Number(time) <= now());
const noteForm = $('note-form');
const chatForm = $('chat-form');
const mapDates = $('map-dates');
const dateFrom = $('map-date-from');
const dateTo = $('map-date-to');
const dateError = $('map-date-error');
const today = new Date();
today.setHours(0, 0, 0, 0);
const lastDefaultDay = addLocalDays(today, 28);
dateFrom.value = formatMapDate(today);
dateTo.value = formatMapDate(lastDefaultDay);
let rangeStart = +today;
let rangeEnd = +addLocalDays(lastDefaultDay, 1);
const seen = new Map();
let pendingNote, pendingChat;
const inspector = $('event-inspector');
const eventJson = inspector.querySelector('pre');
function closeInspector() {
  inspector.close();
  eventJson.textContent = '';
}
inspector.querySelector('button').onclick = closeInspector;
inspector.addEventListener('close', () => {
  if (!inspector.open) eventJson.textContent = '';
});

function inspectButton(event) {
  const button = $('inspect-event-control').content.firstElementChild.cloneNode(true);
  button.onclick = () => {
    eventJson.textContent = JSON.stringify(event, null, 2);
    inspector.showModal();
  };
  return button;
}

let member,
  memberMap = false,
  chatGeneration = 0,
  activityGeneration = 0,
  activeRoom,
  selectedCircle = '',
  map,
  pins,
  pickedPin;

function clearMemberState() {
  closeInspector();
  member = undefined;
  pendingNote = undefined;
  memberMap = false;
  $('member-map').hidden = false;
  disconnectMembers();
  seen.delete(MEMBERS);
  activityGeneration++;
  latestChat.clear();
  sortCircleList();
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

const knownCircles = new Set([...TRUSTROOTS_CIRCLE_SLUG_LIST, ...rooms.keys()]);
const circleButtons = new Map();
const latestChat = new Map();
const circleList = $('circle-list');
const circleOrder = $('circle-order');

function mapCircleKey(label) {
  const key = canonicalTrustrootsCircleSlugKey(label);
  return knownCircles.has(key) ? key : label;
}

function addCircle(value) {
  if (!value || value.length > 80 || circleButtons.has(value)) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.value = value;
  button.textContent = rooms.get(value)?.name || value;
  button.setAttribute('aria-pressed', 'false');
  circleButtons.set(value, button);
}

function sortCircleList() {
  const recentFirst = circleOrder.value === 'recent';
  const buttons = [...circleButtons.values()].sort((a, b) => {
    const activityDifference = (latestChat.get(b.value) ?? -1) - (latestChat.get(a.value) ?? -1);
    return (recentFirst && activityDifference) || a.textContent.localeCompare(b.textContent);
  });
  const focused = document.activeElement;
  buttons.forEach((button, index) => {
    const current = circleList.children[index] ?? null;
    if (current !== button) circleList.insertBefore(button, current);
  });
  if (circleList.contains(focused) && document.activeElement !== focused)
    focused.focus({ preventScroll: true });
}
for (const slug of knownCircles) addCircle(slug);
sortCircleList();
circleOrder.onchange = () => {
  sortCircleList();
  void refreshCircleActivity();
};

const squatbridgePublisher = '2bc711adfff0117a1bc3c234c1681d5bdabcb9582b06a664b555c4912cfbcb36';
const calendarKinds = [31922, 31923];
// Trustroots search colors for offers, meetings, notes and unclassified pins,
// plus the Trustroots Hackers circle map color for hackerspaces.
const markerColors = {
  hosting: '#58ba58',
  meeting: '#11b4da',
  events: '#1565c0',
  locations: '#12b591',
  profiles: '#ccc',
};

function addLocalDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  result.setHours(0, 0, 0, 0);
  return result;
}

function formatMapDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).padStart(4, '0');
  return `${day} ${month} ${year}`;
}

function localDateMillis(year, month, day) {
  if (year < 1) return NaN;
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return NaN;
  return date.getTime();
}

function mapDateMillis(value) {
  const match = /^(\d{2}) (\d{2}) (\d{4})$/.exec(value);
  return match ? localDateMillis(Number(match[3]), Number(match[2]), Number(match[1])) : NaN;
}

function calendarMillis(event, name) {
  const value = tag(event, name);
  if (event.kind === 31923 && /^-?\d+$/.test(value)) {
    const time = Number(value) * 1000;
    return new Date(time).getTime();
  }
  if (event.kind === 31922 && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return localDateMillis(year, month, day);
  }
  return NaN;
}

function isSquatbridgeCalendar(event) {
  return event.pubkey === squatbridgePublisher && calendarKinds.includes(event.kind);
}

const profileKinds = [0, 10390, 30390];
function normalizedUsername(candidate) {
  const name = typeof candidate === 'string' && candidate.trim().toLowerCase();
  return name && /^[a-z0-9_.-]+$/.test(name) && !['_', '.', '..'].includes(name) ? name : '';
}

function trustrootsUsername(event) {
  const candidates = [...labels(event, 'org.trustroots:username'), tag(event, 'trustroots')];
  if (isImportedHostOffer(event)) {
    candidates.push(/^\/profile\/([^/]+)\/?$/.exec(tag(event, 'linkPath'))?.[1]);
  }
  if (profileKinds.includes(event.kind)) {
    try {
      const metadata = JSON.parse(event.content);
      candidates.push(metadata?.trustrootsUsername);
      if (event.kind === 30390) candidates.push(metadata?.username);
      candidates.push(/^([^@]+)@(?:www\.)?trustroots\.org$/i.exec(metadata?.nip05)?.[1]);
    } catch { /* Tag-only profiles have no metadata. */ }
  }
  for (const candidate of candidates) {
    const name = normalizedUsername(candidate);
    if (name) return name;
  }
  return '';
}

function profileLink(username) {
  const link = document.createElement('a');
  link.href = 'https://trustroots.org/profile/' + encodeURIComponent(username);
  link.textContent = username;
  return link;
}

function isImportedHostOffer(event) {
  return (event.kind === 30391 || event.kind === 30398) && (tag(event, 'd') || '').startsWith('trustroots:offer:');
}

function isPersonalHostingNote(event) {
  const topics = event.tags.filter(([key]) => key === 't').map(([, value]) => value);
  if (topics.some(topic => topic === 'hosting' || topic === 'hostingoffers')) return true;
  if (topics.length || (tag(event, 'd') || '').includes('squatbridge:radar:')) return false;
  // Older map notes can carry hosting intent only in the member's text.
  return /^\s*#hosting\b/i.test(event.content) ||
    /\b(?:i (?:can|am (?:available|happy|able) to)|i['’]m (?:available|happy|able) to|we (?:can|are (?:available|happy|able) to)) host (?:you|travel(?:l)?ers|guests|visitors|people)\b/i.test(event.content);
}

function personalMapCategory(event) {
  if (isImportedHostOffer(event)) return 'hosting';
  if (event.kind !== 30397 && event.kind !== 30398) return;
  if (isPersonalHostingNote(event)) return 'hosting';
  const topics = event.tags.filter(([key]) => key === 't').map(([, value]) => value);
  if (topics.includes('wanttomeet') || /^\s*#wanttomeet\b/i.test(event.content)) return 'meeting';
  if (topics.includes('signal') && topics.some(topic => ['coffee', 'drinks', 'explore'].includes(topic))) return 'meeting';
}

function mapProfileKey(event, category = personalMapCategory(event)) {
  if (event.kind === 30390) return tag(event, 'p') || tag(event, 'd') || event.pubkey;
  if (profileKinds.includes(event.kind)) return event.pubkey;
  if (!category) return;
  if (event.kind === 30397) return event.pubkey;
  const subject = tag(event, 'p');
  if (subject) return subject;
  const username = trustrootsUsername(event);
  if (username) return 'trustroots:' + username;
  return event.id;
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
  const view = document.querySelector('[name="map-view"]:checked').value;
  const placements = [];
  const plotted = new Set();
  const squatbridgeVenues = new Map();
  let count = 0;
  const records = [...latest.values()].sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  const usernames = new Map();
  if (['hosting', 'meeting', 'all'].includes(view)) {
    for (const event of records) {
      const key = mapProfileKey(event);
      if (!key || usernames.has(key) || expired(event)) continue;
      const username = trustrootsUsername(event);
      if (username) usernames.set(key, username);
    }
  }
  for (const event of records) {
    const personalCategory = personalMapCategory(event);
    const profileKey = mapProfileKey(event, personalCategory);
    const location = event.kind === 33000 ? hackerLocation(event) : undefined;
    if (event.kind === 33000 && !location) continue;
    const category = personalCategory || (location ? 'locations' : profileKey ? 'profiles' : 'events');
    if (view !== 'all' && view !== category) continue;
    if (expired(event)) continue;
    if (event.kind === 30398 && all.has(tag(event, 'e'))) continue;
    const circles = [...new Set(labels(event, namespace).map(mapCircleKey))];
    if (location && !circles.includes('hackers')) circles.push('hackers');
    circles.forEach(addCircle);
    if (selectedCircle && !circles.includes(selectedCircle)) continue;
    if (view === 'events' && (event.kind === 30397 || event.kind === 30398)) continue;
    const coordinates = location?.coordinates || position(event);
    if (!coordinates) continue;
    const start = view === 'events' ? calendarMillis(event, 'start') : NaN;
    placements.push({ event, category, personalCategory, profileKey, location, circles, coordinates, start });
  }
  if (circleButtons.size !== circleList.childElementCount) sortCircleList();
  const hasDates = placements.some(({ start }) => Number.isFinite(start));
  mapDates.hidden = !hasDates;
  for (const { event, category, personalCategory, profileKey, location, circles, coordinates, start } of placements) {
    if (hasDates) {
      const end = calendarMillis(event, 'end');
      const endsBeforeRange = end > start ? end <= rangeStart : start < rangeStart;
      if (!Number.isFinite(start) || endsBeforeRange || start >= rangeEnd) continue;
    }
    if (profileKey && plotted.has(profileKey)) continue;
    if (profileKey) plotted.add(profileKey);
    count++;
    if (!pins) continue;
    const popup = document.createElement('div');
    const calendar = isSquatbridgeCalendar(event);
    const squatbridge = calendar || (tag(event, 'd') || '').startsWith('squatbridge:radar:');
    if (squatbridge) {
      const source = document.createElement('strong');
      source.textContent = 'Squatbridge';
      popup.append(source, document.createElement('br'));
    }
    if (profileKey) {
      const username = trustrootsUsername(event) || usernames.get(profileKey);
      if (username) popup.append(profileLink(username));
      else {
        let name;
        if (profileKinds.includes(event.kind)) {
          try {
            const metadata = JSON.parse(event.content);
            name = metadata?.display_name || metadata?.name;
          } catch { /* A profile can have tags only. */ }
        }
        popup.append(typeof name === 'string' && name || 'Traveler');
      }
      if (personalCategory === 'meeting' && event.content) popup.append(document.createElement('br'), event.content);
    } else if (location) {
      const title = document.createElement('strong');
      title.textContent = location.name;
      popup.append(title);
      const address = tag(event, 'address');
      if (address) popup.append(document.createElement('br'), address);
      popup.append(document.createElement('br'), 'SpaceAPI-reported hackerspace');
    } else if (calendar) {
      popup.append(tag(event, 'title') || 'Calendar event');
      const start = tag(event, 'start');
      if (event.kind === 31922 && start) popup.append(document.createElement('br'), start);
      if (event.kind === 31923 && start) {
        const date = new Date(Number(start) * 1000);
        if (Number.isFinite(date.getTime())) popup.append(document.createElement('br'), date.toLocaleString());
      }
      const venue = tag(event, 'location');
      if (venue) popup.append(document.createElement('br'), venue);
    } else popup.append(event.content || tag(event, 'title') || 'Map event');
    if (circles.length) popup.append(document.createElement('br'), circles.join(' · '));
    popup.append(inspectButton(event));
    let markerContent = popup;
    if (squatbridge) {
      const key = coordinates.join(',');
      const existing = squatbridgeVenues.get(key);
      if (existing) {
        existing.append(document.createElement('hr'), popup);
        continue;
      }
      markerContent = document.createElement('div');
      markerContent.append(popup);
      squatbridgeVenues.set(key, markerContent);
    }
    window.L.circleMarker(coordinates, {
      radius: 6,
      color: '#fff',
      weight: 1.5,
      fillColor: markerColors[category],
      fillOpacity: 0.95,
    })
      .bindPopup(markerContent, { maxHeight: 240 })
      .addTo(pins);
  }
  const noun = { all: 'item', hosting: 'hosting offer', meeting: 'meeting', events: 'event', locations: 'location' }[view];
  $('map-status').textContent = map
    ? count + ' mapped ' + noun + (count === 1 ? '.' : 's.')
    : 'Could not load the map. You can enter a geohash to post.';
}

function remember(url, events) {
  if (!seen.has(url)) seen.set(url, new Map());
  for (const event of events) {
    // Keep replacement place records even when their coordinates have been withdrawn.
    if (event.kind === 33000 && !PUBLIC.includes(url)) continue;
    if (event.kind === 33000 || isSquatbridgeCalendar(event) || profileKinds.includes(event.kind) || position(event))
      seen.get(url).set(event.id, event);
  }
}

async function connectMembers(identity) {
  const relay = await connection(MEMBERS, identity);
  if (member?.key !== identity.key) throw new Error('Reconnect your signer to continue.');
  if (!memberMap) {
    memberMap = true;
    $('member-map').hidden = true;
    void readMap(MEMBERS).catch((error) => {
      $('map-status').textContent = 'Could not load members’ notes. ' + error.message;
    });
  }
  return relay;
}

async function readMap(url) {
  const identity = url === MEMBERS ? member : undefined;
  const relay = await connection(url, identity);
  // Query each stream separately so busy relays cannot crowd out labelled map events.
  const streams = [{ '#L': ['open-location-code'] }, { kinds: [30397, 30398] }, { kinds: profileKinds }, {}];
  if (PUBLIC.includes(url)) {
    streams.push({ kinds: [33000], '#L': ['physical-location'], limit: 1000 });
    const calendar = { kinds: calendarKinds, authors: [squatbridgePublisher], limit: 3000 };
    streams.push(calendar);
    // Bulk imports share created_at, and relays cap results even when a larger limit is requested.
    const today = Math.floor(now() / 86400);
    for (let offset = 0; offset < 35; offset += 7) {
      const days = Array.from({ length: 7 }, (_, day) => String(today + offset + day));
      streams.push({ ...calendar, kinds: [31923], '#D': days });
    }
  }
  const pages = await Promise.allSettled(streams.map(filter => relay.query([{ limit: 150, ...filter }])));
  if (identity && identity !== member && identity.key !== member?.key) return;
  for (const page of pages) if (page.status === 'fulfilled') remember(url, page.value);
  renderPins();
  const failure = pages.find(page => page.status === 'rejected');
  if (failure) throw failure.reason;
}

let reading = false;
async function loadMap() {
  if (reading) return;
  reading = true;
  try {
    const urls = memberMap ? [...PUBLIC, MEMBERS] : PUBLIC;
    const results = await Promise.allSettled(urls.map((url) => readMap(url)));
    renderPins();
    const failures = results.flatMap((result, i) =>
      result.status === 'rejected' ? [new URL(urls[i]).hostname] : [],
    );
    if (failures.length)
      $('map-status').append(' Could not load events from ' + failures.join(', ') + '.');
  } finally {
    reading = false;
  }
}

if (window.L) {
  map = window.L.map('event-map', { scrollWheelZoom: true }).setView([20, 0], 2);
  map.attributionControl?.setPrefix(false);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  pins = window.L.layerGroup().addTo(map);
  map.on('click', ({ latlng }) => {
    if (!$('add-note').open || noteForm.elements.location.disabled) return;
    noteForm.elements.location.value = encodeGeohash(latlng.lat, latlng.wrap().lng, 6);
    pickedPin?.remove();
    pickedPin = window.L.circleMarker(latlng, { color: '#ae531b', radius: 8 }).addTo(map);
  });
}
mapDates.onchange = () => {
  const from = mapDateMillis(dateFrom.value);
  const to = mapDateMillis(dateTo.value);
  const invalidFrom = !Number.isFinite(from);
  const invalidTo = !Number.isFinite(to);
  const reversed = from > to;
  dateFrom.setAttribute('aria-invalid', String(invalidFrom));
  dateTo.setAttribute('aria-invalid', String(invalidTo || reversed));
  if (invalidFrom || invalidTo) {
    dateError.textContent = 'Enter dates in dd mm yyyy format.';
    return;
  }
  if (reversed) {
    dateError.textContent = 'The To date must be on or after the From date.';
    return;
  }
  dateError.textContent = '';
  rangeStart = from;
  rangeEnd = +addLocalDays(to, 1);
  renderPins();
};
document.querySelector('.map-views').onchange = () => {
  updateHomepageHash();
  renderPins();
};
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
    const circle = selectedCircle;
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
  activeRoom = undefined;
  chatProfiles.clear();
  pendingChat = undefined;
  $('chat-log').replaceChildren();
  chatForm.hidden = true;
  chatForm.reset();
  $('chat-status').textContent = chatPrompt();
}

function chatPrompt() {
  if (!selectedCircle) return 'Choose a circle to open its chat.';
  if (!rooms.has(selectedCircle)) return 'This circle has no chat here.';
  return 'Connect your Nostr signer to read messages.';
}

function selectCircle(circle) {
  const button = circle ? circleButtons.get(circle) : $('all-circles');
  if (selectedCircle === circle && activeRoom) {
    renderPins();
    return;
  }
  selectedCircle = circle;
  const room = rooms.get(circle);
  resetChat();
  for (const item of $('chat-rooms').querySelectorAll('button[aria-pressed=true]'))
    item.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  $('room-name').textContent = button.textContent;
  $('room-page').hidden = !room;
  if (room) $('room-page').href = room.url;
  $('map-circle').hidden = !selectedCircle;
  $('map-circle').textContent = selectedCircle ? button.textContent : '';
  $('note-circle').textContent = selectedCircle ? button.textContent : 'None';
  renderPins();
  void readChat();
}

function updateHomepageHash() {
  const view = document.querySelector('[name="map-view"]:checked').value;
  const room = rooms.get(selectedCircle);
  let prefix = '';
  if (room && selectedCircle !== 'volunteers') prefix = selectedCircle === 'hitch' ? 'hitchhikers' : selectedCircle;
  else if (selectedCircle) prefix = 'circle/' + encodeURIComponent(selectedCircle);
  const route = view === 'all' ? prefix : prefix + '/' + view;
  const hash = route ? '#' + route : '';
  if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash);
}

$('chat-rooms').onclick = event => {
  const button = event.target.closest('button');
  if (!button || $('chat-rooms').disabled) return;
  selectCircle(button.value);
  updateHomepageHash();
};

function restoreHomepageRoute() {
  const route = window.homepageRoute(location.hash);
  if (!route) return;
  document.querySelector('[name="map-view"][value="' + route.view + '"]').checked = true;
  const circle = mapCircleKey(route.circle);
  if (circle) {
    addCircle(circle);
    if (circleButtons.size !== circleList.childElementCount) sortCircleList();
  }
  selectCircle(circle);
}
window.addEventListener('hashchange', restoreHomepageRoute);

const chatProfiles = new Map();
let serviceKeyRequest;
function chatServiceKey() {
  serviceKeyRequest ??= fetch('https://www.trustroots.org/.well-known/nostr.json?name=_', {
    credentials: 'omit', signal: AbortSignal.timeout(4000),
  }).then(async response => {
    if (!response.ok) throw new Error('Service key lookup failed.');
    const key = (await response.json()).names?._;
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid service key.');
    return key;
  }).catch(() => {
    serviceKeyRequest = undefined;
    return '';
  });
  return serviceKeyRequest;
}

function chatSignerIcon(pubkey, serviceKey) {
  if (!serviceKey) {
    const unknown = document.createElement('span');
    unknown.textContent = '?';
    unknown.title = 'Signer unknown';
    unknown.setAttribute('role', 'img');
    unknown.setAttribute('aria-label', unknown.title);
    return unknown;
  }
  const icon = document.createElement('img');
  const serviceSigned = pubkey === serviceKey;
  icon.src = serviceSigned ? 'background-assets/logo-trustroots-icon.svg' : 'chat-personal-key.svg';
  icon.alt = serviceSigned ? 'Signed by Trustroots' : 'Signed with personal key';
  icon.title = icon.alt;
  icon.width = 16;
  icon.height = 16;
  return icon;
}

function renderChatAuthor(label, username, pubkey) {
  label.replaceChildren();
  if (username) {
    const link = profileLink(username);
    link.className = 'chat-author';
    label.append(link);
  } else {
    label.className = 'chat-author-key';
    label.textContent = compactChatKey(pubkey);
    label.title = window.NostrTools.nip19.npubEncode(pubkey);
    return;
  }
  label.className = '';
  label.removeAttribute('title');
}

function compactChatKey(pubkey) {
  const npub = window.NostrTools.nip19.npubEncode(pubkey);
  return `${npub.slice(0, 12)}…${npub.slice(-6)}`;
}

function formatChatTime(timestamp) {
  const date = new Date(timestamp * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function displayChatUsernames(relay, authorLabels, generation) {
  const authors = [...authorLabels.keys()].filter(key => !chatProfiles.has(key));
  if (!authors.length) return;
  const profiles = await relay.query([
    { kinds: [0, 10390], authors },
    { kinds: [30390], '#p': authors },
  ]);
  if (generation !== chatGeneration) return;
  // The homepage may already have the author's profile from a public map relay.
  for (const events of seen.values()) {
    for (const event of events.values()) {
      if (profileKinds.includes(event.kind) && authorLabels.has(mapProfileKey(event))) profiles.push(event);
    }
  }
  profiles.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  for (const profile of profiles) {
    const key = mapProfileKey(profile);
    if (!authorLabels.has(key) || chatProfiles.has(key) || expired(profile)) continue;
    const username = trustrootsUsername(profile);
    if (!username) continue;
    chatProfiles.set(key, username);
    for (const label of authorLabels.get(key)) renderChatAuthor(label, username, key);
  }
}

function isChatMessage(event, topic) {
  return event.kind === 1 && event.created_at + chatLifetimeSeconds > now() && !expired(event) && event.created_at <= now() + 60 &&
    event.tags.some(([name, value]) => name === 't' && value === topic) &&
    !(topic === 'radiostr' &&
      event.tags.some(([name, value]) => name === 't' && ['nowplaying', 'favorite'].includes(value)));
}

async function refreshCircleActivity() {
  if (!currentProvider()?.signEvent || circleOrder.value !== 'recent') return;
  const generation = ++activityGeneration;
  try {
    const identity = member || await getIdentity();
    if (generation !== activityGeneration) return;
    const relay = await connectMembers(identity);
    const events = await relay.query([...rooms.values()].map(({ topic }) => ({
      kinds: [1], '#t': [topic], since: now() - chatLifetimeSeconds + 1, limit: 200,
    })));
    if (generation !== activityGeneration) return;
    for (const [circle, { topic }] of rooms) {
      const dates = events.filter(event => isChatMessage(event, topic)).map(event => event.created_at);
      latestChat.set(circle, Math.max(-1, ...dates));
    }
    sortCircleList();
  } catch {
    // Chat itself reports connection errors. Circles without activity sort alphabetically.
  }
}

async function readChat() {
  const circle = selectedCircle;
  const room = rooms.get(circle);
  if (!room || !currentProvider()?.signEvent) return;
  if (!activeRoom) $('chat-status').textContent = 'Loading messages…';
  const generation = ++chatGeneration;
  try {
    const identity = activeRoom ? member : await getIdentity();
    if (generation !== chatGeneration) return;
    const relay = await connectMembers(identity);
    if (generation !== chatGeneration) return;
    const events = await relay.query([{ kinds: [1], '#t': [room.topic], since: now() - chatLifetimeSeconds + 1, limit: 200 }]);
    if (generation !== chatGeneration) return;
    const messages = events.filter(event => isChatMessage(event, room.topic));
    messages.sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id));
    latestChat.set(circle, messages.at(-1)?.created_at ?? -1);
    sortCircleList();
    const serviceKey = messages.length ? await chatServiceKey() : '';
    if (generation !== chatGeneration) return;
    const authorLabels = new Map();
    const nodes = messages.map((e) => {
      const li = document.createElement('li');
      if (e.pubkey === identity.key) li.className = 'own';
      const by = document.createElement('small');
      by.className = 'chat-meta';
      const author = document.createElement('span');
      const serviceSigned = e.pubkey === serviceKey;
      const username = serviceSigned
        ? normalizedUsername(tag(e, 'trustroots_username'))
        : trustrootsUsername(e) || chatProfiles.get(e.pubkey);
      renderChatAuthor(author, username, e.pubkey);
      if (!username && !serviceSigned) {
        if (!authorLabels.has(e.pubkey)) authorLabels.set(e.pubkey, []);
        authorLabels.get(e.pubkey).push(author);
      }
      const time = document.createElement('time');
      time.className = 'chat-time';
      time.dateTime = new Date(e.created_at * 1000).toISOString();
      time.textContent = formatChatTime(e.created_at);
      by.append(author, chatSignerIcon(e.pubkey, serviceKey), time, inspectButton(e));
      li.append(by, e.content);
      return li;
    });
    const log = $('chat-log');
    const followLatest = !activeRoom || log.scrollHeight - log.clientHeight - log.scrollTop < 32;
    log.replaceChildren(...nodes);
    if (followLatest) log.scrollTop = log.scrollHeight;
    void displayChatUsernames(relay, authorLabels, generation).catch(() => {});
    chatForm.hidden = false;
    activeRoom = room;
    $('chat-status').textContent = messages.length ? '' : 'No messages yet.';
  } catch (error) {
    if (generation !== chatGeneration) return;
    activeRoom = undefined;
    $('chat-log').replaceChildren();
    chatForm.hidden = true;
    $('chat-status').textContent = error.message;
  }
}
const chatObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) {
    chatObserver.disconnect();
    void refreshCircleActivity();
  }
});
if (location.hash) restoreHomepageRoute();
chatObserver.observe($('chat-heading'));
window.addEventListener('nostr:accountChanged', () => {
  void readChat();
  void refreshCircleActivity();
});
window.addEventListener('nostr:ready', () => {
  if ($('chat-heading').getBoundingClientRect().top >= innerHeight) return;
  if (!activeRoom) void readChat();
  void refreshCircleActivity();
});
setInterval(() => {
  if (document.hidden || chatForm.querySelector('button').disabled) return;
  if (activeRoom) void readChat();
  if ($('chat-heading').getBoundingClientRect().top < innerHeight) void refreshCircleActivity();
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
    const draftKey = JSON.stringify([identity.key, room.topic, content]);
    if (pendingChat?.draftKey !== draftKey || expired(pendingChat.event)) {
      const createdAt = now();
      const tags = [['t', room.topic], ['expiration', String(createdAt + chatLifetimeSeconds)]];
      pendingChat = {
        draftKey,
        event: await identity.sign({ kind: 1, created_at: createdAt, tags, content }),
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
