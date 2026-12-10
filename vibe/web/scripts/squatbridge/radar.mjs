import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { circleEvidence } from '../../examples/squatbridge/circle-rules.js';
import { encodeGeohash } from '../../food/food-event.js';

const API = 'https://radar.squat.net/api/1.2/';
const FIELDS =
  'uuid,title,url,body,image:file:url,date_time,category,topic,tag,event_status,status,offline,offline:address,offline:map,offline:squat,offline:timezone';
const DAY = 86400;

async function readJson(url, { optional = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(90000),
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Nostroots Squatbridge (+https://nos.trustroots.org/examples/squatbridge/)',
        },
      });
      if (optional && [404, 410].includes(response.status)) return null;
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.json();
    } catch (error) {
      if (attempt === 2) throw new Error('Radar request failed for ' + url, { cause: error });
      await sleep(2000 * (attempt + 1));
    }
  }
}

export async function* radarPages(read = readJson, limit = 100, facets = {}) {
  let total;
  async function page(offset, size) {
    const url = new URL('search/events.json', API);
    url.search = new URLSearchParams({ fields: FIELDS, limit: size, offset });
    for (const [field, value] of Object.entries(facets)) url.searchParams.set('facets[' + field + '][]', value);
    const data = await read(url);
    const count = Number(data.count);
    if (!Number.isSafeInteger(count) || count < 0 || !('result' in data))
      throw new Error('Invalid Radar page');
    total ??= count;
    const rows = Object.entries(data.result || {});
    // Search counts occurrences, but the JSON object is keyed by node. Recover
    // occurrences that can overwrite each other inside a page of a series.
    if (size > 1 && rows.length < Math.min(size, total - offset, count - offset)) {
      const half = Math.floor(size / 2);
      return [...(await page(offset, half)), ...(await page(offset + half, size - half))];
    }
    if (!rows.length && offset < Math.min(total, count))
      throw new Error('Unexpected empty Radar page at ' + offset);
    return rows;
  }
  for (let offset = 0; total === undefined || offset < total; offset += limit) {
    const rows = await page(offset, limit);
    console.error('Radar offset %d of %d', offset, total);
    yield rows;
  }
}

export async function* pilotPages(read = readJson, limit = 100) {
  yield* radarPages(read, limit, { city: 'Berlin', country: 'DE' });
  yield* radarPages(read, limit, { country: 'NL' });
}

function coordinates(venue) {
  const { lat, lon } = venue?.map || {};
  if (lat == null || lon == null || !String(lat).trim() || !String(lon).trim()) return null;
  const g = encodeGeohash(lat, lon, 9);
  return g ? { g, latlng: Number(lat) + ',' + Number(lon) } : null;
}

export function venueResolver(read = readJson, saved = new Map(), now = Date.now) {
  const requests = new Map();
  async function lookup(id) {
    const cached = saved.get(id);
    if (cached?.expiresAt > now()) return cached.venue;
    const detail = await read(new URL('location/' + id + '.json', API), { optional: true });
    const fields = ['title', 'map', 'squat', 'timezone'];
    const venue = detail && Object.fromEntries(
      fields.filter((field) => Object.hasOwn(detail, field)).map((field) => [field, detail[field]]),
    );
    const hours = venue ? 24 : 6;
    saved.set(id, { expiresAt: now() + hours * 3600000, venue });
    return venue;
  }
  return async (venue) => {
    if (coordinates(venue) && Object.hasOwn(venue, 'squat')) return venue;
    if (!/^[\da-f-]{36}$/i.test(venue.id || '')) return venue;
    if (!requests.has(venue.id)) requests.set(venue.id, lookup(venue.id));
    return { ...venue, ...(await requests.get(venue.id)) };
  };
}

function plainText(html) {
  if (!html) return '';
  const fragment = JSDOM.fragment(String(html).replace(/<br\s*\/?>|<\/p>/gi, '\n'));
  fragment.querySelectorAll('script,style').forEach((node) => node.remove());
  return fragment.textContent.trim();
}

function dateOnly(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  );
}

function instant(value, iso) {
  if (value != null && /^\d+$/.test(String(value))) return Number(value);
  if (!/(Z|[+-]\d\d:\d\d)$/.test(iso || '')) return NaN;
  return Date.parse(iso) / 1000;
}

function calendarTime(date, tzid) {
  const start = date.time_start;
  if (dateOnly(start)) {
    const tags = [['start', start]];
    // Radar date-only endpoints describe the last day of the event.
    const last = dateOnly(date.time_end) ? date.time_end : start;
    if (last < start) return null;
    const until = Date.parse(last) / 1000 + DAY;
    if (last > start) tags.push(['end', new Date(until * 1000).toISOString().slice(0, 10)]);
    return { kind: 31922, tags, until, start: Date.parse(start) / 1000 };
  }
  const from = instant(date.value, start);
  const end = instant(date.value2, date.time_end);
  if (!Number.isSafeInteger(from) || (Number.isFinite(end) && end < from)) return null;
  const tags = [['start', String(from)]];
  if (end > from) tags.push(['end', String(end)]);
  if (tzid) tags.push(['start_tzid', tzid]);
  const until = end > from ? end : from + 1;
  for (let day = Math.floor(from / DAY); day <= Math.floor((until - 1) / DAY); day++)
    tags.push(['D', String(day)]);
  return { kind: 31923, tags, until, start: from };
}

function names(values) {
  return (values || [])
    .map((value) => (typeof value === 'string' ? value : value.name || value.formatted))
    .filter(Boolean);
}

export function mapListing(nid, row, venues, now) {
  const source = row.uuid || nid;
  const cancelled = row.event_status === 'cancelled' || String(row.status) === '0';
  if (cancelled) return { source, cancelled, entries: [], invalid: 0 };
  const categories = names(row.category);
  const evidence = circleEvidence([row.title, ...categories, ...names(row.tag), ...names(row.topic)], venues);
  const tags = [
    ['title', row.title],
    ['r', row.url || 'https://radar.squat.net/en/node/' + nid],
  ];
  const image = row.image?.file?.url;
  if (typeof image === 'string' && URL.parse(image)?.protocol === 'https:') tags.push(['image', image]);
  for (const venue of venues) {
    if (venue.title) tags.push(['location', venue.title]);
    const point = coordinates(venue);
    if (point) tags.push(['g', point.g], ['location', point.latlng]);
  }
  if (evidence.length) tags.push(['L', 'trustroots-circle']);
  for (const { circle } of evidence) tags.push(['l', circle, 'trustroots-circle']);
  for (const topic of new Set([...categories.map((s) => s.toLowerCase()), ...evidence.map((m) => m.circle)]))
    tags.push(['t', topic]);
  const content = plainText(row.body?.value || row.body?.summary);
  const entries = [];
  const dates = row.date_time || [];
  let invalid = dates.length ? 0 : 1;
  for (const date of dates) {
    const time = calendarTime(date, venues[0]?.timezone);
    if (!time || !row.title) {
      invalid++;
      continue;
    }
    if (time.until <= now) continue;
    // Radar assigns distinct UUIDs to materialized repeats, even when they retain an RRULE.
    const suffix = dates.length > 1 || date.id ? ':' + (date.id || time.tags[0][1]) : '';
    const d = 'radar:' + source + suffix;
    entries.push({
      source,
      d,
      start: time.start,
      until: time.until,
      evidence,
      draft: {
        kind: time.kind,
        content,
        tags: [['d', d], ...tags, ...time.tags],
      },
    });
  }
  return { source, cancelled, entries, invalid };
}
