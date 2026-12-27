# korea-finance-mcp

> **한국 첫 자본시장법-안전 금융 MCP. 1인 운영. 25 도구. 시너지 2종 (한국 유일).**
> *The first Korea-finance MCP that's legally safe to deploy. 1-person operated. 25 tools. 2 Korea-unique synergy tools.*

![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![MCP](https://img.shields.io/badge/MCP-compatible-blue)
![Tools](https://img.shields.io/badge/tools-25-brightgreen)
![Korea Finance](https://img.shields.io/badge/data-Korea_Finance-red)
![Status](https://img.shields.io/badge/status-Public_v1.10-blue)

한국은행 ECOS · 국토부 RTMS · 한국부동산원 R-ONE · DART · KRX · 관세청 통합 + ⭐⭐ **시너지 도구 2종 (외국 MCP 진입 불가)** + *자본시장법 4종 미등록 영구 잠금* + 환각 방지 6중 안전망.

**🔧 v1.10 이후 수정** (2026-12-27) — 환율·주가·지수·부동산원 지수·개편된 지역 코드(광주·전남·강원·전북 등) 조회 오류 수정, 메모리 사용 절감. 상세는 [CHANGELOG](./CHANGELOG.md).
**🎉 v1.10** (2026-07-25) — `get_etf_price`: ETF 일별 시세 + NAV·기초지수. 25/25 도구.
**v1.9** (2026-07-25) — 여러 지역·품목 한 번에 조회 (`region_codes`·`hs_codes` 2~5개), `get_indicator`의 직전 발표치 대비 변화(`include_delta`).
**v1.8** (2026-07-16) — `get_trade_unit_price` 수입단가(`imports`).
**v1.7** (2026-07-05) — `get_trade_by_sigungu`: 시군구별 품목별 수출입실적.
**v1.6** (2026-07-05) — `dart_single_account`·`dart_multi_account`: 여러 회사의 매출액·영업이익을 한 번에 조회.
**v1.5** (2026-07-04) — 관세청 수출입 2도구: `get_trade_by_hs`(품목·국가별 수출입실적) + `get_trade_unit_price`(수출단가).
**v1.4** (2026-06-11) — `search_company`: 회사명 → DART corp_code 검색 (전체 ~10만 기업, 24h 캐시). 19/19 도구.
**v1.3** (2026-06-11) — `track_apartment_trend`: 단지 실거래 추세 시계열 (면적대별 월별 집계 + 전월 대비 변동률) + RTMS 파서 근본 수정 + 세션 자동복구(404)·타임아웃 견고화.
**v1.2** (2026-05-31) — 전국 250개 시군구 지원 + 지번·층 공개 (정부 RTMS 수준 정렬).
**v1.1** (2026-05-31) — DART DS004 지분공시 2 도구 (5% 룰 + 임원·주요주주).
**v1.0 Public** (2026-05-25) — Cowork · Claude Desktop · MCP Inspector · Cursor 호환 검증 완료.

---

## 무엇을 할 수 있나요

### 먼저, 이런 데이터를 조회할 수 있습니다

1. **거시경제 지표** (한국은행 ECOS) — 기준금리 · 환율 · 물가(CPI) · 통화량(M2) · GDP 등 6만+ 시계열
2. **부동산 데이터** (국토부 RTMS · 한국부동산원 R-ONE) — 아파트 · 빌라 · 단독주택 실거래가 · 지역별 주택가격지수 · 전세가율(한국 특화)
3. **기업 보고서** (DART · KRX) — 기업 공시 · 재무제표 · 종목 주가 · 시장지수(KOSPI/KOSDAQ)

### 그리고 이 데이터를 토대로 이런 분석을 해볼 수 있습니다

- **금리 ↔ 집값 상관관계** — 한국은행 기준금리와 지역별 아파트 매매가격지수를 *시차(예: 6개월)*를 두고 비교해, 금리 변동이 몇 개월 뒤 집값에 어떻게 반영되는지를 상관계수로 확인
- **환율·물가 ↔ 주가 상관관계** — 원/달러 환율이나 CPI가 개별 종목 주가와 어떻게 함께 움직였는지 시차를 두고 확인
- **기업 실적 ↔ 거시 환경** — DART 재무제표로 기업 실적을 보면서, 같은 기간의 금리·경기 지표를 나란히 놓고 해석
- **주식 ↔ 부동산 상관관계** (한국 유일) — 예를 들어 건설사 주가와 특정 지역 집값의 상관을 시차와 함께 분석
- **여러 지표 한 번에 비교** — 기준금리·환율·물가 등 최대 5개 지표를 같은 기간으로 정렬해 비교

> 모든 수치는 공공 데이터 원본에 **출처 · 기준일**이 함께 붙어 제공되며, "예측 · 추천"이 아닌 **사실 데이터와 상관관계**만 제공합니다.

---

## 5분 시작 가이드

### 🅰️ Cowork (Claude Desktop) — 가장 빠름

1. Cowork → **Customize** → **Connectors** → `+` 클릭
2. URL 등록:
   ```
   https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
   ```
3. 새 채팅 → `korea-finance MCP의 get_indicator로 722Y001 (한국 기준금리) 조회`
4. **한국은행 기준금리** 즉시 응답 ✅

### 🅱️ Claude Code / Cursor / 기타 MCP 클라이언트

Claude Code:
```bash
claude mcp add --transport http korea-finance https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
```

Cursor (`~/.cursor/mcp.json`) 등 원격 URL을 지원하는 클라이언트:
```json
{
  "mcpServers": {
    "korea-finance": {
      "url": "https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp"
    }
  }
}
```

> 서버는 쓰지 않을 때 꺼져 있어, 첫 응답은 몇 초 더 걸릴 수 있습니다.

### 🅲 자체 호스팅 (오픈소스 fork)

```bash
git clone https://github.com/emceeKim/korea-finance-mcp.git
cd korea-finance-mcp
npm install
cp .env.example .env  # 키 4개 등록 (줄 앞의 # 제거): ECOS_API_KEY, DATA_GO_KR_API_KEY, RONE_API_KEY, DART_API_KEY
npm run build
npm start  # 로컬(stdio). 원격 서버로 띄울 때는 npm run start:http
```

`DATA_GO_KR_API_KEY`는 [공공데이터포털](https://www.data.go.kr)에서 쓰려는 자료마다 활용신청이 필요합니다: 국토부 실거래가(아파트·연립다세대·단독다가구), KRX 시세([주식](https://www.data.go.kr/data/15094808/openapi.do)·[지수](https://www.data.go.kr/data/15094807/openapi.do)·[ETF](https://www.data.go.kr/data/15094806/openapi.do)), 관세청 수출입실적.

---

## 🎯 25 도구 (한 화면 요약)

| 카테고리 | 도구 | 데이터원 | 차별화 |
|---|---|---|---|
| **거시 (5)** | `get_indicator` / `search_indicator` / `get_timeseries` / `compare_indicators` / `get_dashboard` | 한국은행 ECOS | KNOWN_INDICATORS 정적 사전 (추측 금지) |
| **부동산 (5)** | `get_realestate_price` / `get_housing_index` / `get_jeonse_ratio` / **`track_apartment_trend`** 🆕 v1.3 / **`correlate_macro_realestate`** ⭐ | 국토부 RTMS + R-ONE | 정부 RTMS 공개 정책 준수 — 지번·층 공개, 동·호 마스킹 (정부 기준 동일) |
| **주식 (9)** | `get_disclosure` / `get_financials` / `dart_single_account` / `dart_multi_account` / `get_stock_price` / `get_etf_price` / `get_market_index` / **`correlate_macro_stock`** ⭐ / **`correlate_stock_realestate`** ⭐⭐ | DART + KRX | **한국 유일** 시너지 (외국 MCP 진입 불가) |
| **지분공시 (2)** v1.1 | `get_major_holdings` (5% 룰) / `get_executive_holdings` (임원·주요주주) | DART DS004 | 자본시장법 §147~149 *조회만*, 해석·예측 X |
| **수출입 (3)** | `get_trade_by_hs` / `get_trade_unit_price` / `get_trade_by_sigungu` | 관세청 수출입무역통계 | HS 부호 × 월 × 국가·시군구, 단위 명시 |
| **기업 검색 (1)** v1.4 | `search_company` — 회사명 → corp_code | DART corpCode (~10만 기업) | KNOWN_COMPANIES 한계 해소 — 에이전트 도구 체인 무단절 |

#### 🆕 v1.3 `track_apartment_trend` 사용 예
> "제주시(50110) 정원파인즈 단지의 최근 2년 매매 추이를 보여줘" → 면적대별 월별 {거래건수·평균가·최저/최고가(만원)} + 직전월 대비 변동률(%). 최근 1~2개월은 RTMS 신고기한(30일) 미경과 warning 자동 포함. *과거 실거래 집계만 — 예측·전망·추천 0건.*

#### 🆕 v1.4 `search_company` 사용 예
> "삼양식품 corp_code 찾아줘" → `{corp_code, corp_name, stock_code}` 상위 후보 반환 (상장 우선) → 그대로 `get_disclosure`·`get_financials`의 corp_code 입력으로 사용.

### ⭐⭐ 시너지 도구의 진짜 차별화

`correlate_stock_realestate`는 **한국 ECOS + 부동산 + 주식 데이터를 모두 통합한 후에만** 가능합니다. 외국 MCP는 한국 데이터에 접근 못해서 **구조적으로 진입 불가**. 4중 방벽 전략의 핵심 (자본시장법 + 시너지 + 6중 안전망 + 사전 잠금).

---

## 🛡 자본시장법 영구 금지 7건 (우리 차별화 = 안전 보장)

| 금지 도구 | 법적 근거 |
|---|---|
| `place_order` | 자본시장법 §11 투자중개업 미등록 |
| `recommend_stocks` | §101 유사투자자문업 미등록 |
| `predict_price` / `get_target_price` | §178 부정거래 회피 + 환각 |
| `optimize_portfolio` / `manage_portfolio` | §6 투자자문업 / §18 투자일임업 미등록 |
| `get_orderbook` (실시간 호가) | 한국거래소 라이선스 |

**경쟁자가 "왜 못하지?"라 묻는다면, 우리는 "처음부터 안 하기로 했다. 그래서 안전하다"라고 답합니다.** 이게 차별화입니다.

---

## ✅ 운영 중 보안 (v1.10 기준)

- ✅ Rate limit: 120 req/분/IP (`-32029` JSON-RPC 표준 에러, `RATE_LIMIT_PER_MIN`으로 조정)
- ✅ 일일 자동 점검: 모든 도구를 매일 1회 실제 호출해 오류·이상값 감지 (`.github/workflows/healthcheck.yml`)
- ✅ 세션 유휴 30분 자동 정리 (메모리 누수 방지)
- ✅ API 키 5중 방어 (.env + .gitignore + Fly.io secrets + grep 검증 + git history clean)
- ✅ HTTPS 강제 (Fly.io 기본)
- ✅ Stateful 세션 UUID (cryptographically random)
- ✅ Zod 입력 검증 (모든 도구)
- ✅ 환각 차단 (KNOWN_INDICATORS / REGIONS / COMPANIES / TICKERS 정적 사전 + 매일 자동 점검의 값 범위 검사)

## ⏳ 백로그

- DNS rebinding 보호 (ALLOWED_HOSTS, Fly 헬스체크 호환 검증 후)
- Cloudflare 프록시
- DART 증권신고서 (DS006)

---

## 한 줄 정의

ETF Insight의 "내부 두뇌"이자 한국 AI 금융 분석의 "외부 표준" — 12주 로드맵을 *1일 마라톤 + 9주 단축*으로 종결한 1인 기업의 첫 자본시장법-안전 금융 MCP.

## 기술 스택

- **언어**: TypeScript
- **MCP SDK**: `@modelcontextprotocol/sdk`
- **런타임**: Node.js
- **배포**: Fly.io
- **CI/CD**: GitHub Actions
- **검증**: Zod
- **데이터 누적**: Supabase (ETF Insight 공유)

## 데이터 소스 (공공 API만)

- 한국은행 ECOS — https://ecos.bok.or.kr/api/
- 국토교통부 실거래가 — https://www.data.go.kr
- 한국부동산원 R-ONE — https://www.r-one.co.kr/
- DART OpenDART — https://opendart.fss.or.kr/
- KRX 시세 — https://www.data.go.kr (공공데이터포털 경유)
- 관세청 수출입무역통계 — https://www.data.go.kr

## 라이선스

[MIT License](LICENSE) — Copyright (c) 2026 MC AI Labs

## 🔒 Privacy Policy (요약)

본 MCP 서버는 **호출 통계와 조회 조건**을 저장합니다 (도구명·시각·응답시간·결과코드·결과 건수·클라이언트 종류·세션 해시, 그리고 지역·단지명·종목·회사명·지표·HS 부호 등 입력한 조회 조건). 대화 내용·응답 본문·IP 주소는 저장하지 않습니다. *검색어에 개인정보를 넣지 마십시오.*

- 보관 기간: 90일 (자동 삭제)
- 사용 목적: 도구 개선 + Rate limit 정책 설계만

전체 정책: [PRIVACY.md](./PRIVACY.md) · 보안 신고: [SECURITY.md](./SECURITY.md) · 행동 강령: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) · 변경 이력: [CHANGELOG.md](./CHANGELOG.md)

⚠️ **자체 호스팅 시**: 본 정책은 기본 코드에서 *로깅 0건*을 가정합니다. 자체 배포 시 본인의 프라이버시 정책 필요.

## ⚠️ 면책조항 (Disclaimer) — v0.2 강화

본 서비스는 **한국은행 ECOS · 국토교통부 · DART · KRX 등 공공 데이터 조회 서비스**이며,
**투자 자문 · 권유 · 추천이 아닙니다**.

본 서비스 운영자(MC AI Labs)는 **자본시장법상 다음 업종 중 어느 것에도 등록된 사업자가 아닙니다**:
- 투자중개업
- 투자자문업
- 유사투자자문업
- 투자일임업

**모든 투자 · 재무 판단과 그에 따른 손익은 사용자 본인의 책임**입니다.
**법률 · 세무 · 투자 자문이 필요하시면 자격을 갖춘 전문가에게 문의하십시오.**
공식 사이트에서 최종 확인을 권장합니다.

### 추가 명시 사항

- 본 서비스는 **데이터의 정확성을 보장하지 않습니다** — 원천 API의 갱신 지연·오류·정정 가능성이 있습니다.
- 본 서비스는 **가격 예측 · 종목 추천 · 목표주가 · 포트폴리오 운용 도구를 제공하지 않습니다** (의도적 배제).
- 본 서비스 응답을 근거로 발생한 어떠한 손해에 대해서도 운영자는 책임지지 않습니다.
- 본 라이선스(MIT)는 사용·복제·수정·배포를 허용하나, **본 면책조항의 효력은 라이선스와 별개로 유지됩니다**.

## 운영 원칙 (양보 불가)

1. **법적 회색지대 절대 진입 금지** — 주문·추천·예측·목표주가 도구 없음
2. **환각 방지** — 모든 응답에 출처 + 기준일 표기, "아마도/보통은" 금지, 데이터 없으면 "데이터 없음"
3. **회귀 테스트 230개 이상** — 코드를 올릴 때마다 GitHub Actions에서 자동 실행, 환각 1건 발생 시 즉시 롤백
4. **도구는 빼는 결정이 우선** — 진입장벽 30개+ 명시적 배제

## 개발 가이드

### pre-push hook 활성화 (권장)

```bash
git config core.hooksPath .githooks
```

이후 `git push` 시 자동으로 `npm run typecheck` + `npm run test` 실행, 실패 시 push 차단. 상세는 [CONTRIBUTING.md §6](CONTRIBUTING.md) 참조.

## 배포 (Fly.io)

### 이중 entry 패턴

| Entry | Transport | 용도 |
|---|---|---|
| `src/index.ts` | stdio | 로컬 Claude Desktop / IDE (`npm start`) |
| `src/http.ts` | StreamableHTTP | 원격 (Fly.io 등, `npm run start:http`) |

→ stdio→HTTP *전환*이 아니라 **이중 entry**. 회귀 위험 0, 도구 25종 동일하게 노출.

### Fly.io 첫 배포 (5단계)

```bash
# 1) Fly CLI 설치 (Windows)
iwr https://fly.io/install.ps1 -useb | iex

# 2) 로그인
fly auth login

# 3) 앱 생성 (fly.toml 유지, --no-deploy로 secrets 먼저 설정)
fly launch --no-deploy --copy-config

# 4) Secrets 등록 (API 키 4종 + 허용 호스트)
fly secrets set ECOS_API_KEY=<발급받은_키> DATA_GO_KR_API_KEY=<발급받은_키> RONE_API_KEY=<발급받은_키> DART_API_KEY=<발급받은_키>
fly secrets set ALLOWED_HOSTS="<app-name>.fly.dev"

# 5) 배포
fly deploy
```

### 헬스체크 + uptime 측정

```bash
curl https://<app-name>.fly.dev/healthz
# → {"status":"ok","service":"korea-finance-mcp","version":"1.10.0","tools":25,...}
```

→ `min_machines_running = 0` (콜드 스타트 허용)으로 비용 최소화.

### 환경변수

| 변수 | 기본값 | 비고 |
|---|---|---|
| `PORT` | `8080` | Fly.io는 내부 8080 → 외부 443 (force_https) |
| `HOST` | `0.0.0.0` | Fly.io 필수 |
| `ALLOWED_HOSTS` | (없음) | DNS rebinding 방어. 콤마 구분. 비우면 자동 비활성 |
| `ECOS_API_KEY` | (필수) | 한국은행 ECOS 인증키 — 거시 지표·상관관계 도구 |
| `DATA_GO_KR_API_KEY` | (해당 도구 사용 시 필수) | 공공데이터포털 인증키 — 실거래가·KRX 시세·수출입 도구 |
| `RONE_API_KEY` | (해당 도구 사용 시 필수) | 한국부동산원 인증키 — 주택가격지수·전세가율 도구 |
| `DART_API_KEY` | (해당 도구 사용 시 필수) | DART 인증키 — 공시·재무제표·지분공시·회사 검색 도구 |
| `KRX_API_KEY` | (없음) | KRX 시세만 다른 공공데이터포털 키를 쓸 때. 비우면 `DATA_GO_KR_API_KEY` 사용 |
| `RATE_LIMIT_PER_MIN` | `120` | IP당 분당 요청 한도 |
| `CACHE_TTL_SECONDS` | `3600` | ECOS 응답 캐시 유지 시간(초) |
| `OPERATIONAL_METRICS_ENABLED` | (꺼짐) | `true`이고 `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`가 있으면 호출 통계 저장 |

## 운영자

**MC AI Labs** (1인 기업) — 유니콘 1인 기업 목표
- 본 프로젝트는 ETF Insight(웹 서비스)와 시너지 운영
- 핸드오프 문서: `wiki/korea-finance-mcp/handoff.md` (비공개 mywiki 저장소)

---

*Status*: Public repo · **v1.10.0** (도구 25종 · 회귀 테스트 230개 이상 · 매일 자동 점검) · 2026-12-27

## 차별화 (vs 경쟁 MCP)

| 항목 | korea-finance-mcp | 다른 한국 금융 MCP |
|---|---|---|
| ECOS 거시 (5종) | ✅ 6만+ 시계열, KNOWN_INDICATORS 정적 사전 | 없음 (단독) |
| 시너지 도구 2종 | ⭐⭐ correlate_macro_stock + **correlate_stock_realestate** | 없음 (한국 유일) |
| **자본시장법 4종 영구 잠금** | ✅ CI 코드 정적 차단 | 미확인 (B2B 리스크) |
| **응답 키워드 차단** (예측/추천/목표주가) | ✅ 회귀 st-10~13 (변경 불가) | 미확인 |
| 개인정보 dong/ho 자동 제거 | ✅ 국토부 RTMS 공식 마스킹 정책 준수 | 미확인 |
| 추측 금지 정적 사전 (KNOWN_*) | ✅ API 역검증 통과만 등록 | 직접 추정 케이스 다수 |

→ B2B 도입 시 *법무 검토 통과 가장 빠른 옵션*.

## 작업 흐름 안내 (운영자·후속 에이전트용)

`wiki/` 문서는 비공개 mywiki 저장소에 있습니다.

1. `wiki/sessions/2026-05-25-korea-finance-mcp-week1-marathon-digest.md` — **15분이면 전체 상태 파악**
2. `CONTRIBUTING.md §8` — 새 도구 추가 13단계 체크리스트
3. `wiki/korea-finance-mcp/handoff.md §11` — 진행 상태 (Living)
4. `wiki/korea-finance-mcp/work-orders.md` — 최상단 WO부터 역시간순
