import assert from 'node:assert/strict';
import test from 'node:test';
import { createFeedService, filterObservations, normalizeFeed } from '../src/earthquakes.js';
import { sampleFeed } from '../src/sample.js';

const successfulFeed = value => Response.json(value);

test('normalizes and sorts observations, preserves unknown depth, keeps latest revision', () => {
  const raw = structuredClone(sampleFeed);
  const original = raw.features[0];
  const updated = structuredClone(original);
  updated.properties.updated = original.properties.time + 10;
  updated.properties.mag = 6;
  updated.geometry.coordinates[2] = null;
  const invalid = structuredClone(original);
  invalid.id = 'invalid';
  invalid.geometry.coordinates[0] = 181;
  const other = structuredClone(original);
  other.id = 'quarry';
  other.properties.type = 'quarry blast';
  raw.features = [invalid, other, ...raw.features.reverse(), updated];

  const { events } = normalizeFeed(raw);
  assert.equal(events.length, 29);
  assert.equal(events[0].id, original.id);
  assert.equal(events[0].magnitude, 6);
  assert.equal(events[0].depthKm, null);
  assert.throws(() => normalizeFeed({ metadata: {}, features: [] }));
});

test('filters by snapshot time and minimum magnitude, and summarizes only matching observations', () => {
  const snapshot = { ...normalizeFeed(sampleFeed), source: 'demo' };
  const result = filterObservations(snapshot, { hours: 24, minMagnitude: 5 });
  assert.equal(result.stats.count, 3);
  assert.equal(result.stats.strongCount, 3);
  assert.equal(result.stats.strongest.magnitude, 5.8);
  assert.equal(result.stats.meanDepth.toFixed(1), '61.3');
  assert.ok(result.events.every(event => event.url === null));
});

test('coalesces upstream fetches and serves previous observations until recovery', async () => {
  let time = sampleFeed.metadata.generated;
  let attempts = 0;
  const service = createFeedService({ now: () => time, fetcher: async () => {
    attempts += 1;
    if (attempts === 2) return new Response(null, { status: 503 });
    const raw = { ...sampleFeed, metadata: { generated: time } };
    return successfulFeed(raw);
  } });
  const snapshots = await Promise.all([service.get(), service.get(), service.get()]);
  assert.equal(attempts, 1);
  assert.ok(snapshots.every(snapshot => snapshot.source === 'live'));
  time += 61_000;
  const stale = await service.get();
  assert.equal(stale.generatedAt, sampleFeed.metadata.generated);
  assert.equal(stale.source, 'stale');
  assert.equal((await service.get()).source, 'stale');
  assert.equal(attempts, 2);
  time += 30_000;
  assert.equal((await service.get()).source, 'live');
});

test('uses labeled sample on cold outage, and demo mode skips the upstream', async () => {
  const offline = createFeedService({ fetcher: async () => { throw new Error('timeout'); } });
  const result = await offline.get();
  assert.equal(result.source, 'demo');
  assert.equal(result.fallback, true);
  const demo = createFeedService({ mode: 'demo', fetcher: async () => assert.fail('Unexpected network request') });
  assert.equal((await demo.get()).source, 'demo');
  assert.equal((await demo.get()).fallback, undefined);
});
