const $ = selector => document.querySelector(selector);
const canvas = $('#map');
const mapDetail = $('#map-detail');
const badge = $('#source-badge');
const notice = $('#notice');
const result = $('#briefing-result');
const generate = $('#generate');
const rows = $('#event-rows');
const previous = $('#previous');
const next = $('#next');
const pageSize = 6;
const number = new Intl.NumberFormat('ko-KR');
const magnitudeNumber = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
const kst = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const kstYear = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric' });
const providers = {
  usgs: { label: 'USGS', name: '미국 지질조사국', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php' },
  kma: { label: '기상청', name: '기상청 API허브', url: 'https://apihub.kma.go.kr/apiList.do?seqApi=7' },
};
const reasons = {
  missing_key: 'Gemini 키가 설정되면 생성형 브리핑을 사용할 수 있습니다.',
  provider_error: 'Gemini 브리핑을 가져오지 못해 관측 수치를 요약했습니다.',
  no_observations: '이 조건으로 집계된 관측이 없습니다.',
};
const colors = { low: '#b399ff', medium: '#f09cd1', high: '#ff947d' };

let hours = 168;
let data;
let land;
let page = 0;
let selectedId;
let visiblePoints = [];
let observationRequest;
let briefingRequest;

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function link(label, url) {
  const node = element('a', label);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}

function level(magnitude) {
  if (magnitude >= 5) return 'high';
  return magnitude >= 4 ? 'medium' : 'low';
}

async function request(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? '데이터를 불러오지 못했습니다.');
  return payload;
}

function setStatus(label, status = '') {
  badge.className = `status ${status}`;
  badge.lastElementChild.textContent = label;
}

function setNotice(message, warning = false) {
  notice.textContent = message;
  notice.classList.toggle('warning', warning);
  notice.hidden = !message;
}

function setMetric(selector, value, unit) {
  const node = $(selector);
  node.textContent = value ?? '–';
  if (value !== null && value !== undefined && unit) node.append(element('span', unit));
}

function renderMetrics() {
  const { count, strongest, meanDepth, strongCount } = data?.stats ?? {};
  setMetric('#count', count === undefined ? null : number.format(count), '건');
  setMetric('#max', strongest ? `M ${magnitudeNumber.format(strongest.magnitude)}` : null);
  setMetric('#depth', meanDepth?.toFixed(1), 'km');
  setMetric('#strong', strongCount === undefined ? null : number.format(strongCount), '건');
  const location = $('#max-place');
  location.textContent = strongest?.place ?? '가장 큰 관측 지점';
  location.title = strongest?.place ?? '';
}

function renderTable() {
  const events = data?.events ?? [];
  const start = page * pageSize;
  rows.replaceChildren();
  for (const event of events.slice(start, start + pageSize)) {
    const row = element('tr');
    row.classList.toggle('selected', selectedId === event.id);
    const location = row.insertCell();
    const button = element('button', event.place, 'event-button');
    button.type = 'button';
    button.dataset.eventId = event.id;
    button.setAttribute('aria-pressed', String(selectedId === event.id));
    location.append(button);
    row.insertCell().append(element('span', `M ${magnitudeNumber.format(event.magnitude)}`, `magnitude ${level(event.magnitude)}`));
    row.insertCell().textContent = event.depthKm === null ? '–' : `${event.depthKm.toFixed(1)} km`;
    const time = element('time', kst.format(event.time));
    time.dateTime = new Date(event.time).toISOString();
    row.insertCell().append(time);
    const source = row.insertCell();
    if (event.url) source.append(link(`${providers[data.provider].label} ↗`, event.url));
    else source.textContent = '예시';
    rows.append(row);
  }
  if (!events.length) {
    const cell = rows.insertRow().insertCell();
    cell.colSpan = 5;
    cell.textContent = data ? '조건에 맞는 관측이 없습니다.' : '표시할 관측 데이터가 없습니다.';
  }
  $('#page-range').textContent = events.length ? `${number.format(start + 1)}–${number.format(Math.min(start + pageSize, events.length))} / ${number.format(events.length)}건` : '–';
  previous.disabled = page === 0;
  next.disabled = start + pageSize >= events.length;
}

function drawMap() {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#15182f');
  background.addColorStop(.58, '#202247');
  background.addColorStop(1, '#171a35');
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  const mapWidth = Math.min(width - 22, (height - 24) * 2.35);
  const mapHeight = Math.min(height - 18, mapWidth / 2.02);
  const originX = (width - mapWidth) / 2;
  const originY = (height - mapHeight) / 2;
  const project = (lon, lat) => [originX + (lon + 180) / 360 * mapWidth, originY + (90 - lat) / 180 * mapHeight];

  context.strokeStyle = '#9aa7f022';
  context.lineWidth = .65;
  for (let longitude = -180; longitude <= 180; longitude += 30) {
    context.beginPath();
    context.moveTo(...project(longitude, -86));
    context.lineTo(...project(longitude, 86));
    context.stroke();
  }
  for (let latitude = -60; latitude <= 60; latitude += 30) {
    context.beginPath();
    context.moveTo(...project(-180, latitude));
    context.lineTo(...project(180, latitude));
    context.stroke();
  }

  context.fillStyle = '#575f93';
  context.strokeStyle = '#9ba6dd75';
  for (const feature of land?.features ?? []) {
    const { type, coordinates } = feature.geometry;
    const polygons = type === 'Polygon' ? [coordinates] : coordinates;
    for (const polygon of polygons) {
      context.beginPath();
      for (const ring of polygon) {
        ring.forEach(([lon, lat], index) => {
          const [x, y] = project(lon, lat);
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
      }
      context.fill('evenodd');
      context.stroke();
    }
  }

  const events = [...(data?.events ?? [])].sort((a, b) => a.magnitude - b.magnitude);
  visiblePoints = events.map(event => {
    const [x, y] = project(event.longitude, event.latitude);
    const color = colors[level(event.magnitude)];
    const radius = event.magnitude >= 5 ? 5 : 2.8 + (event.magnitude - 2) * .55;
    context.beginPath();
    context.arc(x, y, radius + 3.3, 0, 2 * Math.PI);
    context.fillStyle = `${color}47`;
    context.fill();
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fillStyle = color;
    context.fill();
    return { x, y, event };
  });

  const selected = visiblePoints.find(point => point.event.id === selectedId);
  mapDetail.hidden = !selected;
  $('#map-reset').hidden = !selected;
  if (selected) {
    context.beginPath();
    context.arc(selected.x, selected.y, 10, 0, 2 * Math.PI);
    context.strokeStyle = '#fff';
    context.lineWidth = 1.5;
    context.stroke();
    const { place, magnitude, depthKm } = selected.event;
    mapDetail.textContent = `M ${magnitudeNumber.format(magnitude)} · ${place}${depthKm === null ? '' : ` · ${depthKm.toFixed(1)} km`}`;
  }
}

function selectEvent(id) {
  selectedId = id;
  const index = data?.events.findIndex(event => event.id === id) ?? -1;
  if (index >= 0) page = Math.floor(index / pageSize);
  renderTable();
  drawMap();
}

function resetBriefing() {
  briefingRequest?.abort();
  briefingRequest = undefined;
  result.replaceChildren();
  generate.disabled = !data;
}

async function loadObservations() {
  observationRequest?.abort();
  const controller = new AbortController();
  observationRequest = controller;
  const provider = $('#provider').value;
  const { label } = providers[provider];
  const minMagnitude = $('#magnitude').value;
  generate.disabled = true;
  briefingRequest?.abort();
  result.replaceChildren();
  $('#refresh').disabled = true;
  $('#stats').setAttribute('aria-busy', 'true');
  setStatus(`${label} 데이터 확인 중`);
  setNotice('');
  if (data?.provider !== provider) {
    data = undefined;
    page = 0;
    selectedId = undefined;
    $('#window').textContent = '관측 시각 확인 중';
    renderMetrics();
    renderTable();
    drawMap();
  }
  try {
    const query = new URLSearchParams({ provider, hours, minMagnitude });
    const observations = await request(`/api/observations?${query}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    data = observations;
    const statusLabel = data.source === 'demo' ? '예시 데이터'
      : data.source === 'stale' ? `${label} 이전 관측` : `${label} 관측`;
    setStatus(statusLabel, data.source);
    const startYear = kstYear.format(data.startAt);
    const endYear = kstYear.format(data.generatedAt);
    $('#window').textContent = `${startYear} ${kst.format(data.startAt)} – ${startYear === endYear ? '' : `${endYear} `}${kst.format(data.generatedAt)} KST`;
    const message = data.fallback ? 'USGS에 연결할 수 없어 가상 관측을 표시합니다.'
      : data.source === 'stale' ? `${label}에 연결할 수 없어 이전에 수집한 관측을 표시합니다.`
      : data.source === 'demo' ? '시연용으로 만든 가상 관측입니다.'
      : provider === 'kma' ? '기상청이 발표한 국내·외 지진 목록입니다. 이 조회 API에는 깊이 값이 없습니다.' : '';
    setNotice(message, data.source === 'stale');
  } catch (error) {
    if (controller.signal.aborted) return;
    data = undefined;
    setStatus(`${label} 연결 오류`, 'error');
    $('#window').textContent = '–';
    setNotice(error instanceof TypeError ? '관측 데이터를 불러오지 못했습니다. 새로고침으로 다시 시도해 주세요.' : error.message, true);
  } finally {
    if (!controller.signal.aborted) {
      page = 0;
      selectedId = undefined;
      renderMetrics();
      renderTable();
      drawMap();
      resetBriefing();
      $('#refresh').disabled = false;
      $('#stats').removeAttribute('aria-busy');
    }
  }
}

function renderBriefing(briefing) {
  const article = element('article');
  const engineLabel = briefing.engine === 'gemini' ? `Gemini · ${briefing.model}` : '규칙 기반 요약';
  article.append(element('span', engineLabel, 'engine'), element('h3', briefing.headline), element('p', briefing.summary));
  const briefSource = briefing.source === 'demo' ? '예시 데이터' : providers[briefing.provider].label;
  article.append(element('p', `근거 출처 · ${briefSource}`, 'result-note'));
  if (briefing.reason) article.append(element('p', reasons[briefing.reason], 'result-note'));
  if (briefing.references.length) {
    const list = element('ul');
    list.setAttribute('aria-label', '근거 관측');
    for (const event of briefing.references) {
      const label = `M ${magnitudeNumber.format(event.magnitude)} · ${event.place}`;
      const item = element('li');
      item.append(event.url ? link(label, event.url) : document.createTextNode(label));
      list.append(item);
    }
    article.append(list);
  }
  result.replaceChildren(article);
}

async function makeBriefing() {
  if (!data) return;
  const controller = new AbortController();
  briefingRequest = controller;
  generate.disabled = true;
  result.textContent = '관측 데이터를 바탕으로 브리핑을 작성하고 있습니다.';
  try {
    const briefing = await request('/api/briefings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ ...data.filters, provider: data.provider, focus: $('#focus').value, generatedAt: data.generatedAt, source: data.source }),
    });
    if (!controller.signal.aborted) renderBriefing(briefing);
  } catch (error) {
    if (!controller.signal.aborted) result.textContent = error.message;
  } finally {
    if (!controller.signal.aborted) generate.disabled = false;
  }
}

document.querySelectorAll('[data-hours]').forEach(button => {
  button.addEventListener('click', () => {
    hours = Number(button.dataset.hours);
    document.querySelectorAll('[data-hours]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    loadObservations();
  });
});
document.querySelectorAll('.nav-link').forEach(anchor => {
  anchor.addEventListener('click', () => document.querySelectorAll('.nav-link').forEach(item => {
    item.classList.toggle('active', item === anchor);
    if (item === anchor) item.setAttribute('aria-current', 'location');
    else item.removeAttribute('aria-current');
  }));
});
$('#magnitude').addEventListener('change', loadObservations);
$('#provider').addEventListener('change', event => {
  const provider = event.target.value;
  const { label, name, url } = providers[provider];
  const magnitude = $('#magnitude');
  const kmaMinimum = magnitude.querySelector('[value="2"]');
  kmaMinimum.hidden = kmaMinimum.disabled = provider !== 'kma';
  if (Number(magnitude.value) <= 2.5 || !magnitude.value) magnitude.value = provider === 'kma' ? '2' : '2.5';
  $('#low-legend').textContent = provider === 'kma' ? 'M 2.0–<4.0' : 'M 2.5–<4.0';
  $('#source-link').href = url;
  $('#source-title').textContent = `${label} 공개 데이터`;
  $('#source-org').textContent = name;
  $('#map-credit').textContent = `Natural Earth · ${label}`;
  loadObservations();
});
$('#refresh').addEventListener('click', loadObservations);
$('#focus').addEventListener('change', () => {
  if (!$('#refresh').disabled) resetBriefing();
});
generate.addEventListener('click', makeBriefing);
previous.addEventListener('click', () => { page -= 1; renderTable(); if (previous.disabled) next.focus(); });
next.addEventListener('click', () => { page += 1; renderTable(); if (next.disabled) previous.focus(); });
rows.addEventListener('click', event => {
  const button = event.target.closest('[data-event-id]');
  if (button) {
    selectEvent(selectedId === button.dataset.eventId ? undefined : button.dataset.eventId);
    [...rows.querySelectorAll('button')].find(item => item.dataset.eventId === button.dataset.eventId)?.focus();
  }
});
$('#map-reset').addEventListener('click', () => selectEvent(undefined));
canvas.addEventListener('click', click => {
  const { left, top } = canvas.getBoundingClientRect();
  const points = [...visiblePoints].reverse();
  let closest;
  let distance = 11;
  for (const point of points) {
    const offset = Math.hypot(point.x - (click.clientX - left), point.y - (click.clientY - top));
    if (offset >= distance) continue;
    closest = point;
    distance = offset;
  }
  selectEvent(closest?.event.id);
});
new ResizeObserver(drawMap).observe(canvas);
request('/land.geojson').then(value => { land = value; drawMap(); }).catch(() => {
  $('#map-view').setAttribute('title', '해안선을 불러오지 못했습니다.');
});
loadObservations();
