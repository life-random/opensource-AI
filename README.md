# SEISMOS · 전 세계 지진 관측

미국 지질조사국(USGS)의 지진 관측을 지도와 목록에서 탐색하고, 선택한 기간과 규모에 해당하는 기록을 한국어 AI 브리핑으로 읽는 풀스택 웹 서비스입니다.

![SEISMOS 대시보드의 지도, 관측 통계와 예시 브리핑](docs/dashboard.png)

## 주요 기능

- **관측 탐색** — 최근 24시간과 7일을 전환하고 최소 규모를 M 2.5, 4.0, 5.0으로 설정합니다. 같은 결과로 총 관측 수, 최대 규모, 평균 깊이, M 5.0 이상 관측 수를 계산합니다.
- **지도와 목록** — 규모별 관측 지점을 지도에 표시합니다. 지도나 목록에서 지점을 선택해 상세값을 읽고, 실제 관측은 USGS 원본 기록을 열 수 있습니다. 화면의 발생 시각은 한국 표준시(KST)입니다.
- **관측 기반 AI 브리핑** — 전체 관측, 규모, 깊이 중 주제를 선택합니다. 서버가 해당 조건의 집계 및 대표 관측을 OpenAI에 보내고, 브리핑과 인용한 관측을 표시합니다.
- **장애 대응 및 예시 모드** — USGS 연결 장애 시 이전 수집분 또는 가상 예시를 표시합니다. OpenAI 키 누락이나 응답 오류 시에는 규칙 기반 요약을 제공합니다. 화면에 데이터 출처 상태와 요약 방식을 표시합니다.

## 기술 스택과 공공데이터

| 구성 | 사용 기술 |
| --- | --- |
| 프론트엔드 | HTML, CSS, JavaScript ES Modules, Canvas 2D |
| 백엔드 | Node.js 22+, HTTP 서버, Fetch API, 인메모리 캐시 |
| 생성형 AI | OpenAI Responses API, JSON Schema Structured Outputs, 기본 모델 `gpt-4.1-mini` |
| 테스트 | Node.js Test Runner, GitHub Actions |

핵심 공공데이터는 미국 지질조사국의 최근 7일 M 2.5+ GeoJSON 피드입니다. 인증키 없이 조회할 수 있습니다. 서비스는 발생·갱신 시각, 관측 ID, 위치, 좌표, 규모, 깊이를 사용합니다. 미국 지질조사국이 작성·생산한 자료의 사용 조건은 아래 출처에서 확인할 수 있습니다. 지도 해안선은 Natural Earth 공개 도메인 데이터입니다.

- [USGS GeoJSON 필드 및 피드 안내](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) · [서비스에서 사용하는 원본 피드](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson) · [USGS 출처 표기 및 저작권 정책](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)
- [Natural Earth 1:110m 육지 경계 5.1.2](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson) · [Natural Earth 사용 조건](https://www.naturalearthdata.com/about/terms-of-use/)
- [OpenAI 구조화 출력 문서](https://developers.openai.com/api/docs/guides/structured-outputs)

## 로컬 실행

Node.js **22 이상**이 필요합니다. 저장소를 클론하거나 내려받은 뒤 프로젝트 폴더에서 아래 명령을 실행합니다. 외부 npm 패키지는 없습니다.

```sh
npm ci
npm start
```

[http://127.0.0.1:3000](http://127.0.0.1:3000)에서 접속합니다. `.env` 없이 실행하면 USGS 피드를 조회하고 규칙 기반 요약을 제공합니다.

### AI 브리핑과 오프라인 시연

PowerShell에서는 `Copy-Item .env.example .env`, Bash에서는 `cp .env.example .env`로 설정 파일을 복사합니다. `.env`에 본인의 OpenAI API 키를 넣고 서버를 다시 실행한 뒤 **AI 브리핑 → 브리핑 생성**을 선택합니다. OpenAI API 사용에 비용이 발생할 수 있습니다.

| 환경변수 | 기본값 | 용도 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | HTTP 바인딩 주소 |
| `PORT` | `3000` | HTTP 포트 |
| `DATA_MODE` | `auto` | `auto`는 USGS 조회, `demo`는 고정 가상 관측 사용 |
| `OPENAI_API_KEY` | 비어 있음 | 서버에서만 읽는 OpenAI API 키 |
| `OPENAI_MODEL` | `gpt-4.1-mini` | Structured Outputs를 지원하는 모델 |

인터넷 없이 화면과 요약 흐름을 시연하려면 `DATA_MODE=demo`로 설정하고 키를 비워 둡니다. 대시보드에서 **최근 24시간 → M 5.0+**를 선택하면 예시 관측 3건이 표시됩니다. 운영 키는 커밋에서 제외되는 `.env`에 보관합니다.

## 테스트와 설계

```sh
npm test
```

자동 테스트에서 GeoJSON 전처리, 조건별 집계, USGS 장애·복구, HTTP 입력 검증, 브리핑 근거 ID 검증과 요청 제한을 검사합니다. 테스트는 로컬 HTTP와 모의 외부 응답을 사용하므로 API 키가 필요 없습니다.

데이터 흐름, 화면 구조, API 응답 및 예외 처리는 [프로젝트 설계서](docs/architecture.md)에 정리했습니다.
