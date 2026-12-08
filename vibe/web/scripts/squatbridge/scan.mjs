import { radarPages, mapListing, venueResolver } from './radar.mjs';

export async function scan({
  pages = radarPages(),
  venue = venueResolver(),
  now = Math.floor(Date.now() / 1000),
  report = console.log,
} = {}) {
  const entries = new Map();
  const withdrawals = new Set();
  const counts = { rows: 0, invalid: 0, withoutCoordinates: 0 };
  for await (const rows of pages) {
    for (const [nid, row] of rows) {
      counts.rows++;
      const venues = await Promise.all((row.offline || []).map(venue));
      const listing = mapListing(nid, row, venues, now);
      if (listing.cancelled) withdrawals.add(listing.source);
      if (listing.invalid) {
        counts.invalid += listing.invalid;
        report(JSON.stringify({ problem: 'missing title or invalid date', nid }));
      }
      for (const entry of listing.entries) {
        if (entries.has(entry.d)) continue;
        entries.set(entry.d, entry);
        if (!entry.draft.tags.some(([tag]) => tag === 'g')) counts.withoutCoordinates++;
        report(
          JSON.stringify({
            d: entry.d,
            title: row.title,
            url: row.url,
            start: entry.start,
            hasCoordinates: entry.draft.tags.some(([name]) => name === 'g'),
            circles: entry.evidence,
          }),
        );
      }
    }
  }
  console.error(JSON.stringify({ ...counts, occurrences: entries.size, withdrawals: withdrawals.size }));
  return { entries, withdrawals };
}
