# Changelog

All notable changes to this project will be documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versioning by [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- **원/달러 환율 오답 (199.35원)** — `731Y001`에는 43개 통화가 들어 있는데 항목코드 없이 조회해 다른 통화 값이 나갔다.
  대표 지표 4종에 대표 항목코드를 등록하고 `get_indicator`·`get_timeseries`·`compare_indicators`·`get_dashboard`·
  상관계수 도구 모두에 적용. 주기를 생략하면 지표의 제공 주기(환율은 일별)를 사용.
- **KRX 도구 전부 HTTP 400** — 공공데이터포털의 이전 주소가 폐기되어 현재 버전(`_V3`)으로 이전.
  오류에 업스트림 사유코드를 표시하고, 연결 실패·5xx는 재시도, 여러 페이지는 끝까지 수집, 형식이 바뀌면 0건 대신 오류로 알림.
  주식·지수 도구의 출처 링크가 다른 데이터셋을 가리키던 것도 수정.
- **부동산원(R-ONE) 지수 도구가 항상 "데이터 없음"** — 응답 구조와 지역 번호를 잘못 알고 있었다 (`get_housing_index`,
  `get_jeonse_ratio`, `correlate_macro_realestate`, `correlate_stock_realestate`). 실제 응답 구조로 해석하고, 지역은 통계표의
  지역 *이름*으로 찾아 응답에서 다시 확인. 전세가율 통계표를 `A_2024_00033`(평균월세보증금)에서 `A_2024_00072`(전세가율)로 교체.
  결측을 0으로 채우던 것도 제외로 변경.
- **M2가 항상 누락** — 폐기된 `101Y004`를 `161Y006`(항목 `BBHA00`)으로 교체.
- 상관계수 도구가 5개월을 넘는 기간에서 주가를 100거래일까지만 쓰던 문제, 종료일 당일이 빠지던 문제.
- 입력 스키마 — `.refine()`을 쓰는 공시·지분 도구의 인자가 클라이언트에 보이지 않고, 배열 인자가 문자열로 표시되던 문제.
  필수 여부·허용값·형식·기본값까지 전달 (`zod-to-json-schema`).
- `compare_indicators` — 항목이 섞인 지표는 값을 고르지 않고 비워 두며, 1000건을 넘어 잘리면 일부만 비교하지 않고 중단.
- `get_stock_price`·`get_market_index` — 종료일만 주면 시작일이 종료일보다 늦어지던 문제, 응답 기준일이 실제 거래일이 아닌 조회 시각이던 문제.
  KOSPI200은 정식 지수명(`코스피 200`)으로 조회.
- `get_disclosure` — `limit`을 바꿔도 이전 결과가 나오던 문제. 더 많은 공시가 있을 수 있으면 응답에 안내.
- 깨진 JSON 요청의 본문과 세션 원본 ID가 서버 로그에 남던 문제, User-Agent 원문이 저장되던 문제(제품명만 저장).
- npm으로 설치한 `korea-finance-mcp` 명령이 실행되지 않던 문제.
- 조회 결과가 없을 때 오류 대신 "데이터 없음"과 올바른 주기·코드를 안내.
- 응답 머리말의 기준일과 본문 JSON이 한 줄로 붙던 문제.
- 운영 기록 — 데이터 없음이 1건으로, 비교·공시 도구의 조회 조건이 빈 값으로 기록되던 문제.

### Added
- 일일 자동 점검 (`scripts/healthcheck.mjs`, `.github/workflows/healthcheck.yml`) — 전 도구를 실제 호출해 오류와 이상값을 감지.
- 값이 통상 범위를 벗어나거나 여러 항목이 섞이면 응답에 경고 표시. 응답에 `item_name`(예: 원/미국달러) 추가.
- `search_indicator` 검색 대상 23종으로 확대 (금리·환율·주가지수·물가·GDP·경상수지 등) + `item_code1` 제공.
- 요청 한도 초과를 `RATE_LIMITED`로 기록 (IP당 분당 1건).
- `migrations/002_metrics_columns_and_retention.sql` — 90일 지난 운영 기록 자동 삭제.

### Changed
- 요청 한도 기본값 30 → 120회/분/IP.
- `get_disclosure`의 `start`·`end`가 선택 인자로 변경 (미지정 시 최근 90일, 응답에 조회 기간 명시).
- `PRIVACY.md` — 실제 저장 항목(조회 조건 포함)과 보관 기간(90일)에 맞게 정정.
- 상관계수·부동산 지수 도구의 `region`·`macro_code` 허용값을 입력 스키마에 표시.
- `/healthz`와 MCP 서버 버전을 `package.json`에서 읽음.
- 자기 자신을 참조하던 의존성(`korea-finance-mcp`) 제거, 취약점이 있던 간접 의존성 갱신.

### Planned
- ⏳ DS005 주요사항보고서 도구 2종 — CB/BW 발행결정 + 유상·무상증자 결정 (발행가·전환가액·증자비율 정형 조회)
- ⏳ Cloudflare proxy + ALLOWED_HOSTS 활성화 (uptime 7일 후)
- ⏳ 시너지 도구 정밀화 (lag 자동 탐지, 3 도구)
- ⏳ Anthropic MCP Directory 제출 (후순위)

## [1.5.0] — 2026-07-04 🚢 v1.5 — 관세청 수출입실적 2 도구 (20·21)

### Added
- **`get_trade_by_hs` (20번째 도구)** — 관세청 품목별·국가별 수출입실적 (data.go.kr 1220000, getNitemtradeList).
  HS(2/4/6/10자리) × 기간을 **월별로 순회 질의**해 `ym`을 질의값('YYYY-MM-01')으로 확정(응답 year 모호성 회피).
  총계행→`country='ALL'` / 상세행→`statCd`. `imports=true`면 수입. 단위: amount_usd=USD, weight_kg=kg (검증).
- **`get_trade_unit_price` (21번째 도구)** — 수출단가(USD/kg) = 총계행 expDlr÷expWgt 시계열. (반도체 수출단가 신호용)
- `src/lib/customs.ts` — 관세청 API 클라이언트. 검증된 python(collectors/customs_trade.py) 로직 포팅.
  ★ **serviceKey는 Decoding(일반) 키를 단일 인코딩**(URLSearchParams) — Encoding 키 이중 인코딩 WAF 차단 회피.
  네트워크/타임아웃/5xx 최대 4회 재시도 · 일일 한도(resultCode 22/LIMITED_NUMBER_OF_SERVICE_REQUESTS)→`CustomsLimitError` · 1h 캐시.
- `tests/regression/17-customs-trade.test.ts` — 회귀 13건(cu-01~11): ym 확정·ALL/statCd·USD/kg·imports·한도 부분반환·÷0 회피·★단일 인코딩.

### Notes
- ⚠️ 개발계정 일일 트래픽 한도 존재 — 본 도구는 **탐색·소량·월간 갱신용**. 5년 대량 백필은 로컬 배치(collectors/customs_trade.py) 유지.
## [1.4.0] — 2026-06-11 🔎 v1.4 — search_company = 19 도구 (corp_code 자동 해결)

### Added
- **`search_company` (19번째 도구)** — 회사명 부분일치 → DART corp_code 검색.
  corpCode.xml 전체(~10만 기업) 서버 1회 다운로드 + **24h 캐시**, 상장 우선·정확명 우선 정렬.
  KNOWN_COMPANIES 30개 한계 해소 — 어떤 상장사든 에이전트 체인이 끊기지 않음.
- `unzipSingleEntry` — **zero-dep zip 해제** (zlib.inflateRawSync, deflate/stored). 외부 의존성 0 유지.
- `tests/regression/16-search_company.test.ts` (re-21a~g) — Python zipfile로 생성한 실물 zip을 base64 내장 (파서·생성기 독립).

### Changed
- `get_disclosure`: KNOWN_COMPANIES 미등재 시 search_company 안내 warning 추가 — 도구 간 체인 연결 (WO-124).

## [1.3.0] — 2026-06-11 🏘️ v1.3 — track_apartment_trend = 18 도구 + RTMS 파서 근본 수정

### Added
- **`track_apartment_trend` (18번째 도구)** — 단지 실거래 추세 시계열.
  월별 순회(호출 사이 250ms) → 단지명 부분일치(공백 정규화) → 면적대(㎡ 절사)별
  {거래건수·평균가·최저/최고가} + 직전월 대비 변동률(%). `property_type` apt|villa|house.
  RTMS 신고기한 30일 → 최근 1~2개월 불완전 warning 의무. 기간 상한 24개월.
- `tests/regression/14-track_apartment_trend.test.ts` (re-19a~p) + `15-rtms-xml-parsing.test.ts` (re-20a~d, **fly ssh 실측 XML 픽스처**).

### Fixed
- **WO-122 — "100건 전부 빈 값" 근본 수정**: `<item>` 래퍼가 필드 정규식에 자기-매치되어
  내부 전체를 삼키던 파서 버그. 래퍼 제거 후 내부만 파싱 + 신 영문 필드(`aptNm`/`mhouseNm`) 매핑.
  (WO-120의 "한글 태그" 진단은 오진 — 실측 응답은 전부 영문 태그.)
- **WO-121 — 세션 자동 복구**: 서버 재시작으로 소실된 세션에 400 대신 **404** 반환 (MCP 스펙) →
  클라이언트 자동 re-initialize. 배포 때마다 전 클라이언트가 수동 재연결하던 결함 영구 해소.
  활성 세션 타이머 sliding 갱신.

### Changed
- **WO-123 — 견고화**: RTMS 단건 8s 타임아웃 + 5xx/네트워크 1회 재시도(400ms backoff) /
  `numOfRows` 100→**1000** (월 100건 초과 시군구 누락 해소) /
  track 40s deadline — 초과 시 수집 prefix만 집계 + 미수집 구간 warning (0건 위장 금지).

## [1.2.0] — 2026-05-31 🌏 v1.2 — 전국 250개 시군구 + 정부 RTMS 수준 정렬

### Added
- **KNOWN_REGIONS 전국 250개 시군구 등록** (10 → 250) — 서울 25 + 광역시 51 + 세종 1 + 경기 42 + 강원 18 + 충북 14 + 충남 16 + 전북 15 + 전남 22 + 경북 23 + 경남 22 + 제주 2
- 부동산 거래 응답에 **`jibun`(지번) + `floor`(층) 공개** — 정부 RTMS rt.molit.go.kr 공개 수준과 동일
- `src/lib/operational-metrics.ts` — 운영 인프라 모듈 (기본 비활성, ENABLED=false)
- `migrations/001_operational_metrics.sql` — Supabase kfin_tool_calls 테이블

### Changed
- **validateRegionCode**: KNOWN_REGIONS 강제 검증 제거 → 5자리 형식만 검증. 미등록 코드는 RTMS API 위임 → 빈 응답 시 INFO-200 fallback.
- 부동산 sanitize 정책: "정부보다 1단계 보수적" → **"정부 RTMS 공개 정책 준수"** (지번·층 공개, 동·호 마스킹)
- PRIVACY v1.1 → v1.2: 네이버 컨셉 (수집 가능 카테고리 명시)
- README "무엇을 할 수 있나요" 사용자 친화 도입부 추가, 17 도구 표

### Security
- **Express trust proxy 핫픽스**: `app.set('trust proxy', 1)` — Fly.io 프록시 신뢰 → express-rate-limit이 실제 사용자 IP 식별 → 분산 공격 방어

### Internal
- WO-110: README v1.1 + trust proxy + PRIVACY 통합 핫픽스
- WO-111: KNOWN_TICKERS 30건 데이터 추가
- WO-112: DART DS004 2 도구 추가 (지분공시)
- WO-113: DNS rebinding 코드 검증 (활성화 deferred)
- WO-116: 부동산 sanitize 정부 수준 정렬 (jibun·floor 공개)
- WO-117: 운영 메트릭 인프라 모듈 (Supabase 통합 코드, 기본 비활성)
- WO-118: KNOWN_REGIONS 전국 250개 확장 (제주 50110 포함 모든 시군구)
- WO-119: v1.2.0 정식 출시 (버전 통일)

## [1.1.0] — 2026-05-31 🆕 v1.1 — DART DS004 지분공시 2 도구 추가 = 17 도구

### Added
- **2 new DART DS004 tools** (자본시장법 §147~149 *조회만*, 해석·예측 X):
  - `get_major_holdings` — 대량보유 상황 보고 (5% 룰, §147)
  - `get_executive_holdings` — 임원·주요주주 소유 보고 (§148·149)
- `KNOWN_TICKERS` 30건 등록 — KOSPI 20 + KOSDAQ 10 (KRX 공시 검증)
- `KNOWN_COMPANIES` 2건 등록 — 삼성전자·SK하이닉스 (DART corp_code 검증)
- `findCorpCodeByTicker` 헬퍼 — ticker → corp_code 매핑
- `src/lib/dart.ts`: `fetchDartMajorStock` + `fetchDartExecutiveStock` (캐시 1시간, INFO-200 패턴)

### Changed
- README: 15 도구 → **17 도구** 표 갱신. "무엇을 할 수 있나요" 사용자 친화 도입부 추가.
- README: 1일 마라톤 + 로드맵 12주 표 제거 (대중성 ↑).
- PRIVACY: 네이버 컨셉 — "수집 안 함" 약속 제거, "수집 가능 카테고리" 명시.
- src/http.ts: `app.set('trust proxy', 1)` 추가 — Fly.io 프록시 신뢰 → 실제 사용자 IP 식별.

### Security
- **Express trust proxy 핫픽스**: express-rate-limit이 X-Forwarded-For 정확 인식 → 분산 공격 방어.

### Internal
- WO-110: README + trust proxy + PRIVACY 통합 핫픽스
- WO-111: KNOWN_TICKERS 30건 데이터 추가
- WO-112: DART DS004 2 도구 추가
- WO-113: DNS rebinding 보호 코드 검증 (활성화 deferred)

## [0.3.0] — 2026-05-25 🎉 v3.0 Stock 6 Tools + 2 Synergy = 15 Tools Complete

### Added
- **Stock 6 tools** (v3.0 complete):
  - `get_disclosure` — DART 공시 목록 (DS001+DS002+DS005, KNOWN_COMPANIES 매핑)
  - `get_financials` — DART 재무제표 (DS003, 단일·연결, XBRL 원문)
  - `get_stock_price` — KRX 일별 주가 (공공데이터포털 경유, data_as_of_date 필수)
  - `get_market_index` — KRX KOSPI/KOSDAQ/KOSPI200 일별 지수
  - ⭐ `correlate_macro_stock` — ECOS × KRX synergy (Pearson + lag + 주가 월간 변환, MANDATORY_NOTES 4건)
  - ⭐⭐ `correlate_stock_realestate` — **Korea-unique** KRX × R-ONE synergy (narrative + MANDATORY_NOTES 5건)
- `src/lib/dart.ts` (DART OpenAPI client, 4 endpoints + sanitize + cache)
- `src/lib/krx.ts` (KRX OpenAPI client via data.go.kr, 2 endpoints + sanitize realtime keywords)
- `src/lib/stock-dictionaries.ts` (KnownCompanyMeta + KnownTickerMeta interface, 데이터는 API Key 발급 후 채움)
- Regression tests: 19 new scenarios (st-01~14) across 7 new test files
- `wiki/korea-finance-mcp/v3-roadmap-detailed.md` (5 Phase + 14 step decomposition)

### Changed
- TOOLS array: 9 → **15 tools** (src/index.ts + src/http.ts both)
- README: 9 → 15 tools breakdown + synergy tool emphasis
- Total regression scenarios: 71 → 90

### Permanent Exclusions Reconfirmed (Capital Markets Act)
- ❌ `place_order` / `recommend_stocks` / `predict_price` / `get_target_price`
- ❌ `optimize_portfolio` / `manage_portfolio` / `get_orderbook` (realtime)

## [0.2.0] — 2026-05-25 🏘️ v2.0 Real Estate + 🏆 Cowork Compatible

## [0.2.0] — 2026-05-25 🏘️ v2.0 Real Estate + 🏆 Cowork Compatible

### Added
- **Real Estate 4 tools** (v2.0 complete):
  - `get_realestate_price` — Korea Ministry of Land RTMS (apt/villa/house)
  - `get_housing_index` — Korea Real Estate Board R-ONE monthly index
  - `get_jeonse_ratio` — Korea-specific jeonse-to-sale ratio
  - ⭐ `correlate_macro_realestate` — Pearson correlation + lag (Korea-unique synergy)
- **WO-069**: Stateful MCP transport (`StreamableHTTPServerTransport`) — Cowork·Claude Desktop·MCP Inspector·Cursor 호환
- **WO-070**: ECOS multi-item handling — `KnownIndicatorMeta` interface (multi_item/default_item_code1/expected_range)
- Tool annotations on all 9 tools (Anthropic Connectors Directory required)
- `PRIVACY.md` (anonymized statistics only, 90-day retention)
- `SECURITY.md` (vulnerability reporting + response SLA)
- `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1)
- Fly.io deployment (NRT region, auto_stop_machines)

### Changed
- `src/http.ts`: `app.all('/mcp')` → `app.post/get/delete('/mcp')` 3-route split with session map
- `KNOWN_INDICATORS` 722Y001: `unit "%" → "연%"`, `cycle "D" → "M"` (WO-070 actual ECOS UNIT_NAME)
- README: added "external use not recommended (1-person operated)" warning + security item separation

### Fixed
- **WO-066**: `RTMSDataSvcAptTradeDev` → `RTMSDataSvcAptTrade` (production endpoint)
- **WO-076**: regression #1 hotfix (search_indicator.test.ts unit/cycle assertion)

### Security
- All API keys via `.env` + Fly.io secrets (5-layer defense verified)
- `git log -S "ECOS_API_KEY="` clean (no value leak in history)
- HTTPS enforced (Fly.io default)
- Stateful session UUIDs (cryptographically random)

## [0.1.0] — 2026-04-28 ~ 2026-05-15 🎉 v1.0 Macro 5/5 Complete

### Added
- **Macro 5 tools** (v1.0 complete):
  - `get_indicator` — Single ECOS indicator current value
  - `search_indicator` — Static dictionary lookup (anti-hallucination)
  - `get_timeseries` — Time series query
  - `compare_indicators` — Multi-indicator comparison (2~5)
  - `get_dashboard` — Curated KPI snapshot
- 71 regression tests + 5 e2e tests (real ECOS API)
- `KNOWN_INDICATORS` static dictionary (4 entries verified via ECOS StatisticTableList)
- CONTRIBUTING.md §8 14-step code-entry checklist
- Twin-repo strategy (Private + Public switch on D-day)
- 6-layer safety net (code throw + assertStandardResponse + regression + CI guard×2 + pre-push hook + e2e)
- Pre-locked decisions (real estate / stock data policy)

### Security
- `.gitignore` 4-pattern protection (`.env` / `.env.local` / `.env.*.local` / `*.env`)
- STANDARD_DISCLAIMER auto-attachment (all responses)
- Capital Markets Act compliance: 7 tools permanently excluded

---

[Unreleased]: https://github.com/emceeKim/korea-finance-mcp/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/emceeKim/korea-finance-mcp/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/emceeKim/korea-finance-mcp/releases/tag/v0.1.0
