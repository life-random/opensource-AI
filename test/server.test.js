import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/server.js';
import { createBriefingService } from '../src/briefing.js';
import { createFeedService } from '../src/earthquakes.js';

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

function completedOutput(referenceIds) {
  return Response.json({
    status: 'completed',
    output: [{ type: 'reasoning' }, { type: 'message', content: [{
      type: 'output_text', text: JSON.stringify({ headline: '관측 요약', summary: '선택한 조건에서 예시 관측 3건이 집계되었습니다.', referenceIds }),
    }] }],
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
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const request = JSON.parse(options.body);
    const evidence = JSON.parse(request.input);
    assert.equal(request.store, false);
    assert.equal(request.text.format.strict, true);
    assert.equal(evidence.stats.count, 3);
    assert.equal(evidence.dataSource, 'demo');
    return completedOutput(providerCalls === 1 ? [evidence.observations[0].id] : ['invented-id']);
  } });
  const { post, input, dataset } = await launch(t, { briefing });
  const first = await post(input).then(response => response.json());
  assert.equal(first.engine, 'openai');
  assert.equal(first.references[0].id, dataset.stats.strongest.id);
  assert.equal((await post(input).then(response => response.json())).engine, 'openai');
  assert.equal(providerCalls, 1);
  const second = await post({ ...input, focus: 'depth' }).then(response => response.json());
  assert.equal(second.engine, 'rules');
  assert.equal(second.reason, 'provider_error');
  assert.deepEqual(second.references, []);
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
