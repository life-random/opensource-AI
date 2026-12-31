# SEISMOS · 전 세계 지진 관측

미국 지질조사국(USGS)과 기상청(KMA)의 지진 자료를 지도와 목록에서 탐색하고, 선택한 출처·기간·규모에 해당하는 기록을 한국어 AI 브리핑으로 읽는 풀스택 웹 서비스입니다.

![SEISMOS 대시보드의 기상청 관측 지도와 통계, Gemini 브리핑 및 기상청 근거 링크](docs/dashboard.png)

## 주요 기능

- **관측 탐색** — USGS 또는 기상청을 선택한 뒤 최근 24시간과 7일, 최소 규모로 필터링합니다. 총 관측 수, 최대 규모, 평균 깊이, M 5.0 이상 관측 수를 표시합니다.
- **지도와 목록** — 규모별 지점을 지도에 표시합니다. USGS 관측은 개별 상세 페이지로, 기상청 관측은 해당 날짜의 날씨누리 지진 목록으로 연결합니다. 발생 시각은 한국 표준시(KST)입니다.
- **관측 기반 AI 브리핑** — 서버가 선택한 한 출처의 집계와 대표 관측을 Gemini에 보내고, 한국어 브리핑과 출처 링크를 표시합니다.
- **장애 대응 및 예시 모드** — USGS 연결 장애 시 이전 수집분 또는 가상 예시를 표시합니다. 기상청 장애 시 기상청 이전 수집분 또는 연결 오류를 표시합니다. Gemini 키 누락이나 응답 오류 시에는 규칙 기반 요약을 제공합니다.

## 기술 스택과 공공데이터

| 구성 | 사용 기술 |
| --- | --- |
| 프론트엔드 | HTML, CSS, JavaScript ES Modules, Canvas 2D |
| 백엔드 | Node.js 22+, HTTP 서버, Fetch API, 인메모리 캐시 |
| 생성형 AI | Gemini Developer API, JSON Schema 구조화 출력, 기본 모델 `gemini-3.5-flash-lite` |
| 테스트 | Node.js Test Runner, GitHub Actions |

USGS의 최근 7일 M 2.5+ GeoJSON 피드는 인증키 없이 조회합니다. 기상청 지진목록 API는 인증키를 사용하며, 기상청이 발표한 국내·외 지진의 발생 시각, 위치, 좌표와 규모를 조회합니다. 이 기상청 조회 서비스의 출력에는 깊이가 없으므로 지도 상세, 목록과 통계에서 깊이를 미제공으로 처리합니다. 지도 해안선은 Natural Earth 공개 도메인 데이터입니다.

- [USGS GeoJSON 필드 및 피드 안내](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) · [서비스에서 사용하는 원본 피드](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson) · [USGS 출처 표기 및 저작권 정책](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)
- [기상청 지진목록 API 명세](https://apihub.kma.go.kr/specs/06-earthquake-volcano/01-earthquake-info/02-earthquake-list/01-earthquake-list-by-period.yml) · [날씨누리 국내지진 목록](https://www.weather.go.kr/w/earthquake-volcano/search/korea.do) · [국외지진 목록](https://www.weather.go.kr/w/earthquake-volcano/search/worldwide.do)
- [Natural Earth 1:110m 육지 경계 5.1.2](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson) · [Natural Earth 사용 조건](https://www.naturalearthdata.com/about/terms-of-use/)
- [Gemini 3.5 Flash-Lite 무료 등급](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing) · [Gemini 구조화 출력](https://aistudio.google.com/docs/structured-output)

## 로컬 실행

Node.js **22 이상**이 필요합니다. 저장소를 클론하거나 내려받은 뒤 프로젝트 폴더에서 아래 명령을 실행합니다. 외부 npm 패키지는 없습니다.

```sh
npm ci
npm start
```

[http://127.0.0.1:3000](http://127.0.0.1:3000)에서 접속합니다. `.env` 없이 실행하면 USGS 피드를 조회하고 규칙 기반 요약을 제공합니다.

### 기상청 API 인증키 발급 및 설정

1. [기상청 API허브](https://apihub.kma.go.kr/join.do)에서 일반회원으로 가입합니다. 로그인 후 연락처 인증을 완료한 뒤 마이페이지에서 인증키를 확인합니다. [기상청 API허브 이용 안내](https://apihub.kma.go.kr/apiInfo.do)
2. [지진 API 목록](https://apihub.kma.go.kr/apiList.do?seqApi=7)에서 **2. 지진목록(임의기간의 지진정보) 조회 → API 활용신청**을 진행합니다.
3. `.env`가 없다면 `.env.example`을 복사합니다. PowerShell에서 `notepad .env`로 열고 `KMA_API_KEY=` 뒤에 발급받은 키를 붙여 넣습니다. 기존 `GEMINI_API_KEY`는 유지합니다.
4. 저장 후 서버를 다시 실행하고 **관측 출처 → 기상청**을 선택합니다. **최근 7일 → M 2.0+ → 브리핑 생성**으로 관측 목록과 기상청 근거 링크를 확인할 수 있습니다. 관측이 0건이면 기간과 최소 규모 조건을 확인하세요.

### AI 브리핑과 오프라인 시연

1. [Google AI Studio](https://aistudio.google.com/apikey)에서 무료 등급 프로젝트의 API 키를 발급합니다. 프로젝트의 무료 사용 한도가 적용됩니다. [Gemini API 사용 한도](https://aistudio.google.com/docs/rate-limits)
2. `.env`가 없다면 PowerShell에서 `Copy-Item .env.example .env`, Bash에서 `cp .env.example .env`를 실행합니다. `.env`의 `GEMINI_API_KEY=` 뒤에 키를 붙여 넣고 저장합니다.
3. 서버를 다시 실행한 뒤 **AI 브리핑 → 브리핑 생성**을 선택합니다. 성공하면 `Gemini · gemini-3.5-flash-lite`와 선택한 출처의 근거 관측을 표시합니다.

| 환경변수 | 기본값 | 용도 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | HTTP 바인딩 주소 |
| `PORT` | `3000` | HTTP 포트 |
| `DATA_MODE` | `auto` | `auto`는 USGS 조회, `demo`는 고정 가상 관측 사용 |
| `KMA_API_KEY` | 비어 있음 | 기상청 지진목록에 대한 API허브 인증키 |
| `GEMINI_API_KEY` | 비어 있음 | 서버에서만 읽는 Gemini API 키 |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | JSON Schema 구조화 출력을 지원하는 Gemini 모델 |

인터넷 없이 화면과 요약 흐름을 시연하려면 `DATA_MODE=demo`로 설정하고 키를 비워 둡니다. 대시보드에서 **최근 24시간 → M 5.0+**를 선택하면 예시 관측 3건이 표시됩니다. 운영 키는 커밋에서 제외되는 `.env`에 보관합니다.

## 테스트와 설계

```sh
npm test
```

자동 테스트에서 USGS GeoJSON과 기상청 CSV 전처리, 출처별 집계와 장애 처리, HTTP 입력 검증, Gemini의 근거 ID 검증과 요청 제한을 검사합니다. 테스트는 로컬 HTTP와 모의 외부 응답을 사용하므로 API 키가 필요 없습니다.

데이터 흐름, 화면 구조, API 응답 및 예외 처리는 [프로젝트 설계서](docs/architecture.md)에 정리했습니다.
