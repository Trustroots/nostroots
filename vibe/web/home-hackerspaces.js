import { decodeGeohash } from './food/food-event.js';

// Match the SpaceAPI listings on the Trustroots Hackers circle.
export function hackerLocation({ tags }) {
  const value = (name) => tags.find(([key]) => key === name)?.[1];
  function metadata(name) {
    const field = tags.find(([key, subkey]) =>
      (key === 'meta' && subkey === name) || key === 'meta:' + name
    );
    if (field) return field[field[0] === 'meta' ? 2 : 1];
  }
  if (!tags.some(([key, label]) => key === 'L' && label === 'physical-location')) return;
  if (value('status') === 'inactive' || metadata('status') === 'inactive' || metadata('open') === 'closed') return;
  let source;
  try {
    source = new URL(metadata('source'));
  } catch {
    return;
  }
  if (source.protocol !== 'https:' || source.username || source.password ||
      !['spaceapi.io', 'api.spaceapi.io'].includes(source.hostname)) return;
  const name = value('name');
  const hash = tags.filter(([key, value]) => key === 'g' && value)
    .map(([, value]) => value)
    .sort((a, b) => b.length - a.length)[0];
  const point = decodeGeohash(hash);
  if (name && point) return { name, coordinates: [point.latitude, point.longitude] };
}
