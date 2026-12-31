import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createFeedService, filterObservations } from './earthquakes.js';
import { createBriefingService, supportedFocus } from './briefing.js';
import { createKmaFeedService, KmaError } from './kma.js';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/land.geojson', ['land.geojson', 'application/geo+json']],
]);
const allowedHours = [24, 168];
const allowedMagnitudes = [2.5, 4, 5];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function validateProvider(provider) {
  if (provider === 'usgs' || provider === 'kma') return provider;
  throw new HttpError(400, '관측 출처는 USGS 또는 기상청을 선택해 주세요.');
}

function validateFilters(hours, minMagnitude, provider) {
  const supportedMagnitude = allowedMagnitudes.includes(minMagnitude) || (provider === 'kma' && minMagnitude === 2);
  if (!allowedHours.includes(hours) || !supportedMagnitude) {
    throw new HttpError(400, '선택한 관측 출처에서 지원하는 기간과 규모 조건을 확인해 주세요.');
  }
  return { hours, minMagnitude };
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'JSON 요청만 지원합니다.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 4096) {
      req.resume();
      throw new HttpError(413, '요청 본문은 4KB 이하여야 합니다.');
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Return the same public error for all malformed JSON.
  }
  throw new HttpError(400, '올바른 JSON 객체가 필요합니다.');
}

function checkOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '다른 사이트의 요청은 허용되지 않습니다.');
  if (!req.headers.origin) return;
  try {
    const origin = new URL(req.headers.origin);
    if (['http:', 'https:'].includes(origin.protocol) && origin.host === req.headers.host) return;
  } catch {
    // Invalid origins receive the same response.
  }
  throw new HttpError(403, '다른 사이트의 요청은 허용되지 않습니다.');
}

export function createApp({
  feed = createFeedService(),
  kma = createKmaFeedService(),
  briefing = createBriefingService(),
  now = Date.now,
} = {}) {
  let requestCount = 0;
  let resetAt = 0;

  return createServer({ requestTimeout: 25_000, headersTimeout: 10_000 }, async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && files.has(pathname)) {
        const [file, contentType] = files.get(pathname);
        const contents = await readFile(new URL(`../public/${file}`, import.meta.url));
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
        return res.end(contents);
      }
      if (req.method === 'GET' && pathname === '/api/health') {
        return json(res, 200, { status: 'ok', aiEnabled: briefing.enabled, kmaEnabled: kma.enabled });
      }
      if (req.method === 'GET' && pathname === '/api/observations') {
        const provider = validateProvider(searchParams.get('provider') ?? 'usgs');
        const filters = validateFilters(Number(searchParams.get('hours') ?? 168),
          Number(searchParams.get('minMagnitude') ?? (provider === 'kma' ? 2 : 2.5)), provider);
        const snapshot = await (provider === 'kma' ? kma : feed).get();
        return json(res, 200, filterObservations(snapshot, filters));
      }
      if (req.method === 'POST' && pathname === '/api/briefings') {
        checkOrigin(req);
        const body = await readBody(req);
        const provider = validateProvider(body.provider === undefined ? 'usgs' : body.provider);
        const filters = validateFilters(body.hours, body.minMagnitude, provider);
        if (!supportedFocus.includes(body.focus) || !Number.isSafeInteger(body.generatedAt)
            || !['live', 'demo', 'stale'].includes(body.source)) {
          throw new HttpError(400, '선택한 관측과 브리핑 주제를 확인해 주세요.');
        }
        const snapshot = await (provider === 'kma' ? kma : feed).get();
        const data = filterObservations(snapshot, filters);
        if (data.generatedAt !== body.generatedAt || data.source !== body.source) {
          throw new HttpError(409, '관측 데이터가 변경되었습니다. 새로고침한 뒤 다시 생성해 주세요.');
        }
        if (briefing.enabled && data.stats.count) {
          const currentTime = now();
          if (currentTime >= resetAt) {
            resetAt = currentTime + 60_000;
            requestCount = 0;
          }
          if (requestCount >= 12) {
            res.setHeader('Retry-After', Math.ceil((resetAt - currentTime) / 1000));
            throw new HttpError(429, '잠시 후 브리핑 생성을 다시 시도해 주세요.');
          }
          requestCount += 1;
        }
        const result = await briefing.create(data, body.focus);
        return json(res, 200, { ...result, generatedAt: data.generatedAt, provider: data.provider, source: data.source, focus: body.focus });
      }
      throw new HttpError(404, '요청한 페이지를 찾을 수 없습니다.');
    } catch (error) {
      if (error instanceof HttpError || error instanceof KmaError) return json(res, error.status, { error: error.message });
      return json(res, 500, { error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  const mode = process.env.DATA_MODE ?? 'auto';
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !['auto', 'demo'].includes(mode)) {
    throw new Error('PORT 또는 DATA_MODE 환경변수의 값이 올바르지 않습니다.');
  }
  const feed = createFeedService({ mode });
  const kma = createKmaFeedService({ apiKey: process.env.KMA_API_KEY?.trim() });
  const briefing = createBriefingService({ apiKey: process.env.GEMINI_API_KEY?.trim(), model: process.env.GEMINI_MODEL?.trim() || undefined });
  createApp({ feed, kma, briefing }).listen(port, host, () => console.log(`SEISMOS · http://${host}:${port}`));
}
