import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/server.js';
import { createBriefingService } from '../src/briefing.js';
import { createFeedService, normalizeFeed } from '../src/earthquakes.js';
import { sampleFeed } from '../src/sample.js';
import { normalizeKmaList } from '../src/kma.js';

async function launch(t, options = {}) {
  const server = createApp({ feed: createFeedService({ mode: 'demo' }), ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const read = path => fetch(base + path);
  const post = (body, headers = {}) => fetch(base + '/api/briefings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const dataset = await read('/api/observations?hours=24&minMagnitude=5').then(response => response.json());
  const input = { ...dataset.filters, generatedAt: dataset.generatedAt, source: dataset.source, focus: 'overview' };
  return { read, post, dataset, input };
}

function completedOutput(referenceIds, finishReason = 'STOP') {
  return Response.json({
    candidates: [{ finishReason, content: { parts: [
      { thought: true, text: 'Internal model thought' },
      { text: JSON.stringify({ headline: '관측 요약', summary: '선택한 조건에서 관측 3건이 집계되었습니다.', referenceIds }) },
    ] } }],
  });
}

test('serves the dashboard, only public assets, and keyless rules', async t => {
  const app = await launch(t);
  const home = await app.read('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /전 세계 지진 관측/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await app.read('/.env')).status, 404);
  assert.equal((await app.read('/src/server.js')).status, 404);
  assert.equal((await app.read('/api/health').then(response => response.json())).aiEnabled, false);
  const briefing = await app.post(app.input).then(response => response.json());
  assert.equal(briefing.engine, 'rules');
  assert.equal(briefing.reason, 'missing_key');
  assert.equal(briefing.references[0].id, app.dataset.stats.strongest.id);
});

test('validates filters, payload size, content type, origin, and snapshot generation', async t => {
  const { read, post, input } = await launch(t);
  assert.equal((await read('/api/observations?hours=25')).status, 400);
  assert.equal((await read('/api/observations?minMagnitude=NaN')).status, 400);
  assert.equal((await read('/api/observations?minMagnitude=2')).status, 400);
  assert.equal((await read('/api/observations?provider=other')).status, 400);
  assert.equal((await read('/api/observations?provider=kma')).status, 503);
  assert.equal((await post('{malformed')).status, 400);
  assert.equal((await post('[]')).status, 400);
  assert.equal((await post(' '.repeat(5000))).status, 413);
  assert.equal((await post(input, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(input, { Origin: 'https://external.example' })).status, 403);
  assert.equal((await post({ ...input, focus: 'unrecognized' })).status, 400);
  assert.equal((await post({ ...input, generatedAt: 0 })).status, 409);
});

test('sends selected data and validates the model references against the supplied observations', async t => {
  let providerCalls = 0;
  const briefing = createBriefingService({ apiKey: 'test-only-token', fetcher: async (url, options) => {
    providerCalls += 1;
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    assert.equal(options.headers['x-goog-api-key'], 'test-only-token');
    const request = JSON.parse(options.body);
    const evidence = JSON.parse(request.contents[0].parts[0].text);
    assert.equal(request.generationConfig.responseMimeType, 'application/json');
    assert.equal(request.generationConfig.responseJsonSchema.properties.referenceIds.minItems, 1);
    assert.equal(evidence.stats.count, 3);
    assert.equal(evidence.dataSource, 'live');
    const [strongest] = evidence.observations;
    return completedOutput(providerCalls === 1 ? [strongest.id] : ['invented-id']);
  } });
  const snapshot = { ...normalizeFeed(sampleFeed), source: 'live' };
  const { post, input, dataset } = await launch(t, { briefing, feed: { get: async () => snapshot } });
  const first = await post(input).then(response => response.json());
  assert.equal(first.engine, 'gemini');
  assert.equal(first.model, 'gemini-3.5-flash-lite');
  assert.equal(first.references[0].id, dataset.stats.strongest.id);
  assert.equal(first.references[0].url, 'https://earthquake.usgs.gov/earthquakes/eventpage/demo-1/executive');
  assert.equal((await post(input).then(response => response.json())).engine, 'gemini');
  assert.equal(providerCalls, 1);
  const second = await post({ ...input, focus: 'depth' }).then(response => response.json());
  assert.equal(second.engine, 'rules');
  assert.equal(second.reason, 'provider_error');
  assert.deepEqual(second.references, []);
});

test('Gemini responses with incomplete output or no evidence fall back to a linked summary', async t => {
  let calls = 0;
  const briefing = createBriefingService({ apiKey: 'test-only-token', fetcher: async () => {
    calls += 1;
    return calls === 1 ? completedOutput(['demo-1'], 'MAX_TOKENS') : completedOutput([]);
  } });
  const snapshot = { ...normalizeFeed(sampleFeed), source: 'live' };
  const { post, input } = await launch(t, { briefing, feed: { get: async () => snapshot } });
  for (const focus of ['overview', 'magnitude']) {
    const result = await post({ ...input, focus }).then(response => response.json());
    assert.equal(result.reason, 'provider_error');
    assert.equal(result.references[0].url, 'https://earthquake.usgs.gov/earthquakes/eventpage/demo-1/executive');
  }
});

test('provider outage falls back and excessive requests carry Retry-After', async t => {
  const briefing = createBriefingService({ apiKey: 'test-only-token', fetcher: async () => new Response(null, { status: 429 }) });
  const { post, input } = await launch(t, { briefing });
  assert.equal((await post(input).then(response => response.json())).reason, 'provider_error');
  for (let i = 0; i < 11; i += 1) assert.equal((await post(input)).status, 200);
  const limited = await post(input);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('KMA selection routes only KMA data and references through Gemini', async t => {
  const generatedAt = Date.parse('2026-12-31T08:00:05Z');
  const csv = '#START7777\n3,202612280117,56,20261228011415,0,2.4,33.42,125.12,제주 해역,,,\n#7777END';
  const snapshot = { ...normalizeKmaList(csv, generatedAt), source: 'live' };
  let sent;
  const briefing = createBriefingService({ apiKey: 'test-only-token', fetcher: async (_url, options) => {
    sent = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    return completedOutput([sent.observations[0].id]);
  } });
  const { read, post } = await launch(t, { briefing, kma: { enabled: true, get: async () => snapshot } });
  const data = await read('/api/observations?provider=kma').then(response => response.json());
  assert.equal(data.provider, 'kma');
  assert.equal(data.filters.minMagnitude, 2);
  assert.equal(data.stats.count, 1);
  const response = await post({ ...data.filters, provider: 'kma', generatedAt, source: data.source, focus: 'overview' });
  const brief = await response.json();
  assert.equal(brief.engine, 'gemini');
  assert.equal(brief.provider, 'kma');
  assert.equal(sent.providerName, '기상청(KMA)');
  assert.equal(sent.observations[0].place, '제주 해역');
  assert.equal(brief.references[0].url, data.events[0].url);
  assert.match(brief.references[0].url, /^https:\/\/www\.weather\.go\.kr\//);
});
