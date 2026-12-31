import assert from 'node:assert/strict';
import test from 'node:test';
import { createKmaFeedService, normalizeKmaList } from '../src/kma.js';
import { filterObservations } from '../src/earthquakes.js';

const now = Date.parse('2026-12-31T08:00:05Z');
const header = '#START7777\n# TP, TM_FC, SEQ, TM_EQK, MSC, MT, LAT, LON, LOC, INT, REM, COR';
const footer = '#7777END';
const initial = '3,202612280116,55,20261228011415,,2.3,33.42,125.12,제주 해역,,,';
const correction = '5,202612280117,56,20261228011415,,2.4,33.42,125.12, "제주 제주시 서쪽, 해역",,,';
const overseas = '2,202612302212,57,20261230220841,0,6.0,-23.98,-66.74,아르헨티나 지역,,,';
const future = '3,202612311745,58,20261231174032,0,2.2,36.09,126.79,충남 지역,,,';
const invalid = '3,202612311745,59,20261231076501,0,3.2,36.09,126.79,충남 지역,,,';
const csv = [header, initial, correction, overseas, future, invalid, footer].join('\r\n');

test('KMA CSV converts KST to Unix time, deduplicates the newest bulletin, and leaves depth unknown', () => {
  const snapshot = { ...normalizeKmaList(csv, now), source: 'live' };
  const observations = filterObservations(snapshot, { hours: 168, minMagnitude: 2 });
  const [first, second] = observations.events;
  assert.equal(observations.provider, 'kma');
  assert.equal(observations.stats.count, 2);
  assert.equal(observations.stats.meanDepth, null);
  assert.equal(first.time, Date.parse('2026-12-30T13:08:41Z'));
  assert.equal(first.url, 'https://www.weather.go.kr/w/earthquake-volcano/search/worldwide.do?startTm=2026-12-30&endTm=2026-12-30');
  assert.equal(second.id, 'kma-202612280117-56');
  assert.equal(second.place, '제주 제주시 서쪽, 해역');
  assert.equal(second.magnitude, 2.4);
  assert.match(second.url, /\/korea\.do/);
  assert.equal(filterObservations(snapshot, { hours: 24, minMagnitude: 2 }).stats.count, 1);
  assert.deepEqual(normalizeKmaList(`${header}\n${footer}`, now).events, []);
  assert.throws(() => normalizeKmaList('{"code":403}', now), /Unrecognized/);
});

test('parses live KMA rows that combine origin time and its fraction in one field', () => {
  const activeCsv = [
    '#START7777',
    '#TP        TM_FC SEQ         TM_EQK.MSC  MT       LAT       LON LOC,INT,REM,COR,=',
    '  3,202612280118,56,20261228011415.124,2.4,33.4200,125.1200,제주 해역,최대진도 Ⅰ,참고사항,,=',
    '  2,202612302232,57,20261230220841.000,6.0,-23.9800,-66.7400,아르헨티나 지역,,참고사항,,=',
    '#7777END',
  ].join('\n');
  const { events } = normalizeKmaList(activeCsv, now);
  assert.equal(events.length, 2);
  assert.equal(events[0].magnitude, 6);
  assert.equal(events[0].longitude, -66.74);
  assert.equal(events[1].time, Date.parse('2026-12-27T16:14:15.124Z'));
  assert.equal(events[1].place, '제주 해역');
});

test('KMA retrieves a KST date range with a server-side key, caches responses, and keeps prior KMA data', async () => {
  let time = now;
  let calls = 0;
  const service = createKmaFeedService({ apiKey: 'test+&only', now: () => time, fetcher: async (url, options) => {
    calls += 1;
    assert.equal(url.origin + url.pathname, 'https://apihub.kma.go.kr/api/typ01/url/eqk_list.php');
    assert.equal(url.searchParams.get('authKey'), 'test+&only');
    assert.equal(url.searchParams.get('disp'), '1');
    assert.equal(url.searchParams.get('tm1'), time === now ? '202612241700' : '202612241701');
    assert.equal(options.redirect, 'error');
    if (calls === 2) return new Response(null, { status: 503 });
    assert.equal(url.searchParams.get('tm2'), '202612311701');
    return new Response(csv);
  } });
  const first = await Promise.all([service.get(), service.get()]);
  assert.equal(calls, 1);
  assert.ok(first.every(snapshot => snapshot.provider === 'kma' && snapshot.source === 'live'));
  time += 61_000;
  const stale = await service.get();
  assert.equal(stale.source, 'stale');
  assert.equal(stale.generatedAt, now);
});

test('KMA unavailable statuses never substitute USGS or sample observations', async () => {
  const missing = createKmaFeedService();
  assert.equal(missing.enabled, false);
  await assert.rejects(missing.get(), { status: 503 });
  const denied = createKmaFeedService({ apiKey: 'test-only', fetcher: async () => new Response(null, { status: 403 }) });
  await assert.rejects(denied.get(), { status: 502, message: /활용신청/ });
});
