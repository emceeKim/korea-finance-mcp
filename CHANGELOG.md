# Changelog

All notable changes to this project will be documented in this file.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versioning by [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Planned
- ⏳ DS005 주요사항보고서 도구 2종 — CB/BW 발행결정 + 유상·무상증자 결정 (발행가·전환가액·증자비율 정형 조회)
- ⏳ Cloudflare proxy + ALLOWED_HOSTS 활성화 (uptime 7일 후)
- ⏳ 시너지 도구 정밀화 (lag 자동 탐지, 3 도구)
- ⏳ Anthropic MCP Directory 제출 (후순위)

## [1.10.0] — 2026-07-25 🆕 v1.10 — get_etf_price 신규 (도구 24 → 25)

### 배경 — 코드 갭 (승인 문제 아님)
`get_stock_price`(GetStockSecuritiesInfoService)에 ETF 티커(KODEX 200 069500)를 넣으면 에러 없이 **0건**만 반환됨을 실측(2026-07-25). 원인은 승인 상태가 아니라 **코드 자체가 ETF를 다루지 않음** — ETF/ETN/ELW는 완전히 별개 서비스(GetSecuritiesProductInfoService)이고 krx.ts에 그 클라이언트가 없었다.

### Added
- **`get_etf_price`** (25번째 도구) — KRX ETF 일별 시세. `src/lib/krx.ts`에 `fetchKrxEtfPrice` + `KrxEtfPriceItem` 추가.
  - 엔드포인트·파라미터·응답필드는 **추측 없이 Swagger UI 실측**(data.go.kr/data/15094806, Base `GetSecuritiesProductInfoService`, 3 오퍼레이션 중 ETF만 구현). 응답 필드에 개별주식과 동일한 8종(basDt·srtnCd·isinCd·itmsNm·clpr·vs·fltRt·mkp·hipr·lopr·trqu·trPrc·mrktTotAmt) + **ETF 고유 5종**(nav·nPptTotAmt·stLstgCnt·bssIdxIdxNm·bssIdxClpr).
  - 응답 meta에 `tracking_index`(기초지수명) 추가 — ETF의 핵심 식별 정보.
  - 새 API 키 불필요 — 기존 `DATA_GO_KR_API_KEY`/`KRX_API_KEY` 재사용(동일 서비스그룹 1160100).
- 회귀 5건(etf-01~05). 전체 **21파일 157건 통과**, typecheck·build exit 0.

### ⚠️ 알려진 제약 — 계정 승인 대기 (코드와 무관)
이 서비스(15094806 증권상품시세정보)는 주인님 data.go.kr 계정에서 **활용신청 전**이라, 코드는 완성됐지만 신청 완료 전까지 라이브 호출은 실패한다(심의유형은 자동승인이라 신청 클릭만으로 즉시 활성화). 응답 envelope(`response.header`/`body`)는 자매 서비스(주식시세정보)와 동일 공공데이터 표준을 따른다고 보고 구현했으며, **신청 완료 후 첫 라이브 호출로 재검증 필요**(상세: `wiki/korea-finance-mcp/upgrade-request-2026-07-25-triage.md`).

같은 날 실측된 다른 서비스 상태(참고, 코드 변경 불필요 — 전부 승인 대기 문제):
- 🔴 `금융위원회_지수시세정보`(15094807, `get_market_index`) — 코드는 이미 존재, 미신청이 오늘 403 원인.
- ✅ `금융위원회_주식시세정보`(15094808, `get_stock_price`) — 신청 완료(삼성전자 실조회 확인).

## [1.9.0] — 2026-07-25 📦 v1.9 — 배치 조회 2종 + include_delta (도구 24 유지)

### 근거 — 텔레메트리 실측 (`kfin_tool_calls`, 최근 30일 ~5,155콜)
업그레이드 요청서(2026-07-25)는 `get_trade_by_hs`·`get_stock_price` 배치를 P0로 요청했으나, 실측 호출 분포는 달랐다:
`get_realestate_price` 1,693(33%·최다) · `get_trade_by_sigungu` 582 · `track_apartment_trend` 506 · `get_market_index` 495 — **요청서 대상 2종은 합계 8.8%(453콜)에 불과**.
→ 요청서의 *패턴*(엔티티 순회)은 옳으나 *대상*이 틀렸다고 판단, 실측 상위 2종에 먼저 적용.

### Added
- **`get_realestate_price` + `region_codes[]`** (2~5개) — 지역 순회를 1콜로 축약. 이 도구는 기간 범위가 없어 "시군구 × 월" 이중 순회가 발생했고(7/12 하루 1,386콜), 그중 **지역 축**을 배치화. 월 축은 기존대로 `track_apartment_trend` 담당(역할 분리 유지).
  - 배치 응답은 `regions[{region_code, region_name, data_count, trades[]}]`로 **지역별 분리 보존** — 어느 지역이 0건인지 식별 가능해야 환각을 막는다.
  - 지역별 INFO-200은 경고로 흡수하고 계속, 그 외 에러는 전파(WO-024 패턴 유지).
- **`get_trade_by_sigungu` + `hs_codes[]`** (2~5개) — HS 순회를 1콜로 축약(7/19 하루 477콜).
  - 일일 한도는 **계정 단위**이므로 도달 시 남은 HS를 시도하지 않고 즉시 전체 중단 + 부분 반환. `meta.per_hs`로 HS별 `months_queried`·`row_count`를 분리 노출(전역 `limit_reached` 하나로는 어느 HS가 완전한지 알 수 없음).
  - **총 호출수 가드** `SIGUNGU_MAX_TOTAL_CALLS=60` — (HS×월)이 곱으로 늘어 타임아웃·한도 소진을 유발하므로 사전 거부.
- **`get_indicator` + `include_delta`** — 직전 발표치 대비 `previous_value`·`change_abs`·`change_pct`를 meta에 포함. 이미 조회하는 12개월 윈도의 행을 재사용하므로 **추가 API 호출 0**.
  - ⚠️ 요청서의 "임계치 미만이면 미반환(`no_change`)" 설계는 **채택하지 않음** — 값이 존재하는데 서버가 숨기면 `buildNoData()`(데이터 없음)의 의미를 오염시키고 환각방지 §6("사용자가 진실을 알아야 함")과 충돌. healthcheck_warning과 동일하게 **meta 플래그로만** 싣고 값은 항상 반환한다. 임계치 게이팅은 호출 측(cron) 몫.

### 설계 노트 (양보 불가)
- **상호배타를 최상위 `z.refine()`으로 걸지 않았다** — `index.ts`의 간이 `zodToJsonSchema`는 `instanceof z.ZodObject`만 처리하므로 `.refine()`을 쓰면 스키마가 `ZodEffects`가 되어 **파라미터가 통째로 광고되지 않는다**(v1.6.1 배열 버그와 동일 계열). 스키마는 평범한 ZodObject로 두고 런타임에서 검증.
- 도구 수 **24 유지** — 신규 도구 아닌 스키마 확장("89개 실패 교훈" 준수). 단일 모드 응답 형태는 100% 불변(기존 회귀 전부 통과).

### Tests
회귀 11건 추가(re-20~23 · sg-08~11 · include_delta #6~8). 전체 **20파일 152건 통과**(141 → 152), typecheck·build exit 0.

### 미채택 / 보류 (요청서 대비)
- §3.4 `get_dashboard` categories 필터 — 보류. `KNOWN_INDICATORS`가 **4건뿐**이라(4개 카테고리에 1:1 분산) 필터링할 대상이 없다. 선행 과제는 필터가 아니라 **지표 사전 4→12 확장(ECOS 실측 검증 필요)**.
- §3.5 해외 매크로(`get_global_indicator`) — 미채택. FRED 연동은 `spread_invest/upgrade-request-export-spread-v2.md` §6(P4)에 이미 계획되어 중복이며(겹치는 시리즈는 WTI 하나), 범용 해외 거시는 기존 공개 FRED MCP 재사용이 합리적.
- §3.6 수급(`get_investor_trend`) — 현재 형태 미채택. `excluded-tools.md` §3.3에 `get_investor_flow`로 이미 v3.1 보류 등재됨. 순매수만 분리하고 공매도·신용잔고는 `-api-research.md` 작성 후 재상정.

### Known (미수정, 별건)
- `src/lib/krx.ts`에 관세청 `CustomsLimitError`에 해당하는 **일일 한도 타입 에러가 없다**. 현재는 단일 호출이라 잘 드러나지 않으나, 종목 배치(§3.2)를 도입하면 부분 반환이 불가능해 전량 실패한다 → 배치 전 선행 보완 필요.

## [1.8.0] — 2026-07-16 📈 v1.8 — 수출단가 → 수입단가 대칭화 (수출 스프레드 입력 레그)

### Added
- **`get_trade_unit_price` + `imports`** — 기존 수출단가 도구에 `imports?:boolean`(기본 false) 추가. `imports=true`면 단가 = 총계행 **impDlr ÷ impWgt**(원재료 수입단가). 수출 스프레드(마진)의 **입력 레그**를 대칭으로 확보 — output(수출)단가 − Σw·input(수입)단가 계산의 전제.
  - 데이터 이미 확보: `lib/customs.ts`가 `imp_dlr`·`imp_wgt`를 파싱 중이라 추가 소스·키 불필요(기존 관세청 Decoding 키 재사용).
  - meta에 `direction`(수출/수입)·`basis`(방향별 산식) 노출. 중량=0 월은 ÷0 회피·경고(추측 금지 유지).
  - 도구 수 불변(**24 유지**) — 신규 도구 아닌 기존 확장("89개 실패 교훈" 준수).
- 회귀 2건(cu-12 수입단가·cu-13 수입중량0). 전체 20파일 141건 통과. 금지어 스캔 0건.

### 관련 (미포함 — 후속 P0)
- `get_commodity_price`·`compute_spread`·`get_sector_template`은 FRED/EIA 무료키·sector_template seed 미확보로 **보류**. 상세: `spread_invest/upgrade-request-export-spread-v2.md`.
- Supabase `exim_0003_spread_rebuild` 적용됨(signal_ledger 재생성 + company_hs·sector_template + fin.cogs·spine.sector). ※ MCP는 DB리스라 이 스키마와 직접 결합 없음.

## [1.7.0] — 2026-07-05 🏭 v1.7 — 시군구별 품목별 수출입 (24, 요청 #1) · 밀양 kill-switch 통과

### Added
- **`get_trade_by_sigungu` (24번째)** — 관세청 시군구별 품목별 수출입 (data.go.kr #15134343, sigunguperprlstperacrs/getSigunguPerPrlstPerAcrs).
  시도(sido) 지정→시군구별 분해, 월별 순회, sigungu 필터. ★수출=제조장소 기준→공장 소재 시군구 귀속.
  **kill-switch 통과(실측)**: 경남 190230 2025.05 밀양=32,451천USD, 마스킹 없음·경남 1위(삼양 밀양공장).
- lib/customs.ts: fetchSigunguTrade + resolveSidoCode(시도 이름/코드) + KNOWN_SIDO.
- 회귀 12건(sg·rs). 전체 20파일 통과.

### 제약 (요청서 대비 — 중요)
- HS **6단위만**(10자리 불가) → 10자리 입력은 앞 6자리 롤업(190230). #0.2 '10자리' 미충족.
- **중량 없음**(금액·건수만) → #0.3 'weight' 미충족. 물량 3분해는 get_trade_by_hs(전국 raw USD+kg)로 보완.
- 금액 단위 **천USD 추정** — 절대금액은 get_trade_by_hs와 교차검증 권장.
## [1.6.2] — 2026-07-05 📐 v1.6.2 — DART 누계(cumulative_krw) 노출 (나우캐스트 정합)

### Fixed
- **의미 오류(라이브 발견)**: DART 주요계정은 분기·반기 손익에서 thstrm_amount에 *해당 분기(3M)*를 준다. 나우캐스트는 *누계*가 핵심인데 도구가 분기값만 노출 → 삼양 2025 3분기 632B(분기)만 나오고 AT-1 누계 1,714,106,512,699 미충족.
- 검산: 삼양 2024 연간(11011)=1,728,015,003,746(정상) / 2025 3분기(11014) 분기 632B + 반기누계 ≈ 9개월 누계 1,714B.
- 수정: DartAccountItem에 thstrm_add_amount·frmtrm_add_amount 추가. 두 도구가 amount_krw(당기)와 **cumulative_krw(누계)** + prev_cumulative_krw(전기 누계) 동시 반환. 연간·재무상태표는 cumulative_krw=null.
- AT-1 회귀를 cumulative_krw=1,714,106,512,699로 갱신. 전체 19파일 통과.
## [1.6.1] — 2026-07-05 🐛 v1.6.1 — 배열 입력 도구 복구 (zodToJsonSchema)

### Fixed
- **치명 버그**: 간이 zodToJsonSchema가 `z.array()`를 'string'으로 광고 → 클라이언트가 배열 인자를 문자열로 전송 → 모든 배열 입력 도구(dart_single_account·dart_multi_account·compare_indicators)가 'Expected array, received string'으로 실패.
  실측: dart_single_account 라이브 호출 시 재현.
- zodToJsonSchema에 ZodArray→{type:'array',items} + ZodEffects/Default/Optional unwrap 추가. 배열 필드 정상 광고 확인(dist 검증).
- DART 도구 corp_codes·accounts를 z.preprocess로 **문자열/배열 양쪽 수용**(콤마·공백 분리) — 클라이언트 강제 문자열에도 강건.
- 회귀 +3(da-07a/b/c). 전체 19파일/129 통과.
## [1.6.0] — 2026-07-05 📊 v1.6 — DART 주요계정 배치/다중 (22·23) + 나우캐스트 대비

### Added
- **`dart_single_account` (22번째)** — 단일회사 '주요계정'(fnlttSinglAcnt)을 corp_codes[] 배치로 순회, 매출액·영업이익만 슬림 반환. fnlttSinglAcntAll(전체계정 수백행) 토큰 폭발 회피. consolidated(연결/개별) fs_div 필터.
- **`dart_multi_account` (23번째)** — 다중회사(fnlttMultiAcnt) 1회 호출 동시 비교. 라면 3사·화장품 N사 업종 비교용.
- `src/lib/dart.ts`: fetchDartSingleAccount·fetchDartMultiAccount + DartAccountItem + parseKrwAmount(콤마→number, 빈/'-'→null).
- `tests/regression/18-dart-accounts.test.ts` — 회귀 12건(da·dm·pk). AT-1: 삼양 매출 1,714,106,512,699 파싱 검증.
- `scripts/probe-datago.py` — data.go.kr 범용 진단 프로브(관세청/KOTRA 신규 API 필드 확인용, 승인 후 실행).

### Notes
- DART는 기존 DART_API_KEY로 동작 — 신규 활용신청 0건. 관세청 시군구/10일잠정/관세환율 + KOTRA 수입규제는 별도 활용신청 필요(샘플 응답 확보 후 포팅).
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
