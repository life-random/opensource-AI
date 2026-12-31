import { createCachedFeed, HOUR } from './earthquakes.js';

const KMA_URL = 'https://apihub.kma.go.kr/api/typ01/url/eqk_list.php';
const KMA_PUBLIC_LIST = 'https://www.weather.go.kr/w/earthquake-volcano/search';
const WEEK = 168 * HOUR;
const KST = 9 * HOUR;
const DOMESTIC_TYPES = new Set([3, 5, 10, 11, 14]);
const RESULT_TYPES = new Set([2, 3, 5, 10, 11, 12, 14]);

export class KmaError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function toKstDigits(milliseconds) {
  return new Date(milliseconds + KST).toISOString().slice(0, 19).replace(/\D/g, '');
}

function parseKst(value) {
  const match = value?.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\.(\d+))?$/);
  if (!match) return NaN;
  const [, year, month, day, hour, minute, second, fraction = ''] = match;
  const time = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}+09:00`);
  if (!Number.isFinite(time) || toKstDigits(time) !== value.slice(0, 14)) return NaN;
  return time + Number(fraction.padEnd(3, '0').slice(0, 3));
}

function csvFields(line) {
  return [...line.matchAll(/(?:^|,)\s*(?:"((?:[^"]|"")*)"|([^,]*))/g)]
    .map(([, quoted, unquoted]) => quoted === undefined ? unquoted.trim() : quoted.replaceAll('""', '"'));
}

function fieldNumber(field) {
  return field ? Number(field) : NaN;
}

function publicListUrl(time, type) {
  const date = new Date(time + KST).toISOString().slice(0, 10);
  const region = DOMESTIC_TYPES.has(type) ? 'korea' : 'worldwide';
  const url = new URL(`${KMA_PUBLIC_LIST}/${region}.do`);
  url.searchParams.set('startTm', date);
  url.searchParams.set('endTm', date);
  return url.href;
}

export function normalizeKmaList(text, generatedAt) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const records = new Map();
  let recognized = lines.some(line => /^#\s*(?:START7777|7777END|TP\b)/i.test(line) || /^TP\s*,/i.test(line));
  for (const line of lines) {
    if (line.startsWith('#')) continue;
    const fields = csvFields(line);
    const [typeText, published, sequence, occurred] = fields;
    // The live CSV combines TM_EQK and MSC, while the field reference lists them separately.
    const magnitudeIndex = occurred?.includes('.') ? 4 : 5;
    const [size, lat, lon, location] = fields.slice(magnitudeIndex, magnitudeIndex + 4);
    const type = fieldNumber(typeText);
    if (!RESULT_TYPES.has(type) || !/^\d{12}$/.test(published ?? '') || !/^\d+$/.test(sequence ?? '')) continue;
    recognized = true;
    const time = parseKst(occurred);
    const magnitude = fieldNumber(size);
    const latitude = fieldNumber(lat);
    const longitude = fieldNumber(lon);
    if (!Number.isFinite(time) || time < generatedAt - WEEK || time > generatedAt
        || !Number.isFinite(magnitude) || magnitude < 0 || magnitude > 10
        || !Number.isFinite(latitude) || Math.abs(latitude) > 90
        || !Number.isFinite(longitude) || Math.abs(longitude) > 180) continue;

    const id = `kma-${published}-${sequence}`;
    const eventKey = `${time}:${latitude}:${longitude}`;
    const existing = records.get(eventKey);
    if (existing && (existing.published > published
        || (existing.published === published && Number(existing.sequence) >= Number(sequence)))) continue;
    records.set(eventKey, { published, sequence, event: {
      id, time, magnitude, latitude, longitude, depthKm: null,
      place: location?.slice(0, 180) || '위치 미상',
      url: publicListUrl(time, type),
    } });
  }

  if (!recognized) throw new Error('Unrecognized KMA earthquake list');
  const events = [...records.values()].map(({ event }) => event);
  events.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id));
  return { provider: 'kma', generatedAt, events };
}

async function readKmaText(response) {
  const bytes = await response.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

export function createKmaFeedService({ apiKey, fetcher = fetch, now = Date.now } = {}) {
  if (!apiKey) return { enabled: false, async get() {
    throw new KmaError(503, '기상청 데이터를 보려면 서버의 .env에 KMA_API_KEY를 설정하세요.');
  } };

  const feed = createCachedFeed(async () => {
    const generatedAt = now();
    const url = new URL(KMA_URL);
    url.search = new URLSearchParams({
      tm1: toKstDigits(generatedAt - WEEK).slice(0, 12),
      tm2: toKstDigits(generatedAt + 60_000).slice(0, 12),
      disp: '1', help: '0', authKey: apiKey,
    }).toString();
    const response = await fetcher(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (response.status === 401 || response.status === 403) {
      throw new KmaError(502, '기상청 인증키와 지진목록 API 활용신청 상태를 확인해 주세요.');
    }
    if (!response.ok) throw new Error('KMA unavailable');
    return normalizeKmaList(await readKmaText(response), generatedAt);
  }, { now, fallback: error => {
    if (error instanceof KmaError) throw error;
    throw new KmaError(502, '기상청에서 지진 관측을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.');
  } });
  return { enabled: true, ...feed };
}
