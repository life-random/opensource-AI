import { sampleFeed } from './sample.js';

export const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson';
export const HOUR = 3_600_000;
const MAX_AGE = 7 * 24 * HOUR;
const REQUEST_ERROR_RETRY_MS = 30_000;
const ID_PATTERN = /^[a-z0-9-]{1,80}$/i;

export function normalizeFeed(raw) {
  const generatedAt = raw?.metadata?.generated;
  if (raw?.type !== 'FeatureCollection' || !Number.isSafeInteger(generatedAt)
      || generatedAt <= 0 || generatedAt > 8.64e15 || !Array.isArray(raw.features)) {
    throw new Error('Invalid USGS feed');
  }

  const byId = new Map();
  for (const feature of raw.features) {
    const id = feature?.id;
    const { type, mag, time, place, updated } = feature?.properties ?? {};
    const coordinates = feature?.geometry?.coordinates;
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || type !== 'earthquake'
        || feature.geometry?.type !== 'Point' || !Array.isArray(coordinates)) continue;

    const [longitude, latitude, depthKm] = coordinates;
    if (!Number.isFinite(mag) || mag < 2.5 || !Number.isSafeInteger(time)
        || time < generatedAt - MAX_AGE || time > generatedAt
        || !Number.isFinite(longitude) || Math.abs(longitude) > 180
        || !Number.isFinite(latitude) || Math.abs(latitude) > 90) continue;

    const revision = Number.isFinite(updated) ? updated : time;
    if (byId.has(id) && byId.get(id).revision >= revision) continue;
    const event = { id, time, magnitude: mag, longitude, latitude,
      depthKm: Number.isFinite(depthKm) ? depthKm : null,
      place: typeof place === 'string' && place.trim() ? place.trim().slice(0, 180) : '위치 미상' };
    byId.set(id, { event, revision });
  }

  const events = [...byId.values()].map(({ event }) => event);
  events.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id));
  if (raw.features.length > 0 && events.length === 0
      && !raw.features.every(feature => feature?.properties?.type
        && feature.properties.type !== 'earthquake')) throw new Error('No usable observations');
  return { generatedAt, events };
}

export function createFeedService({ mode = 'auto', fetcher = fetch, now = Date.now } = {}) {
  const sample = { ...normalizeFeed(sampleFeed), source: 'demo' };
  if (mode === 'demo') return { get: async () => sample };

  return createCachedFeed(async previous => {
    const response = await fetcher(FEED, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('USGS unavailable');
    const data = normalizeFeed(await response.json());
    if (now() - data.generatedAt > 15 * 60_000 || data.generatedAt > now() + 5 * 60_000
        || (previous && data.generatedAt < previous.generatedAt)) throw new Error('USGS feed out of date');
    return data;
  }, { now, fallback: () => ({ ...sample, fallback: true }) });
}

export function createCachedFeed(load, { now, fallback }) {
  let cached;
  let current;
  let error;
  let retryAt = -Infinity;
  let loading;

  async function refresh() {
    try {
      cached = await load(cached);
      current = { ...cached, source: 'live' };
      error = undefined;
      retryAt = now() + 60_000;
    } catch (failure) {
      current = cached ? { ...cached, source: 'stale' } : undefined;
      error = failure;
      retryAt = now() + REQUEST_ERROR_RETRY_MS;
    }
  }

  return {
    async get() {
      if (!loading && now() >= retryAt) loading = refresh().finally(() => { loading = undefined; });
      await loading;
      return current ?? fallback(error);
    },
  };
}

export function filterObservations(snapshot, { hours, minMagnitude }) {
  const provider = snapshot.provider ?? 'usgs';
  const startAt = snapshot.generatedAt - hours * HOUR;
  const events = snapshot.events.filter(event => event.time >= startAt && event.magnitude >= minMagnitude)
    .map(event => ({
      ...event,
      url: snapshot.source === 'demo' ? null : provider === 'kma' ? event.url
        : `https://earthquake.usgs.gov/earthquakes/eventpage/${event.id}/executive`,
    }));
  const strongest = events.reduce((max, event) => !max || event.magnitude > max.magnitude ? event : max, null);
  const depths = events.map(event => event.depthKm).filter(Number.isFinite);
  const meanDepth = depths.length ? depths.reduce((sum, value) => sum + value, 0) / depths.length : null;
  return {
    provider,
    source: snapshot.source,
    fallback: Boolean(snapshot.fallback),
    generatedAt: snapshot.generatedAt,
    startAt,
    filters: { hours, minMagnitude },
    stats: { count: events.length, strongest, meanDepth, strongCount: events.filter(event => event.magnitude >= 5).length },
    events,
  };
}
