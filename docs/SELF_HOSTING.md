# 직접 서버 띄우기

그냥 쓰기만 하려면 이 문서는 필요 없습니다. [README의 설치 방법](../README.md#설치-방법)을 보세요.
사용량이 많거나 자기 API 키로 쓰고 싶을 때 이 방법을 씁니다.

## 내 컴퓨터에서 실행

```bash
git clone https://github.com/emceeKim/korea-finance-mcp.git
cd korea-finance-mcp
npm install
cp .env.example .env  # 키 4개 등록 (줄 앞의 # 제거): ECOS_API_KEY, DATA_GO_KR_API_KEY, RONE_API_KEY, DART_API_KEY
npm run build
npm start  # 로컬(stdio). 원격 서버로 띄울 때는 npm run start:http
```

`DATA_GO_KR_API_KEY`는 [공공데이터포털](https://www.data.go.kr)에서 쓰려는 자료마다 활용신청이 필요합니다: 국토부 실거래가(아파트·연립다세대·단독다가구), KRX 시세([주식](https://www.data.go.kr/data/15094808/openapi.do)·[지수](https://www.data.go.kr/data/15094807/openapi.do)·[ETF](https://www.data.go.kr/data/15094806/openapi.do)), 관세청 수출입실적.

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

## 기술 스택

- **언어**: TypeScript
- **MCP SDK**: `@modelcontextprotocol/sdk`
- **런타임**: Node.js
- **배포**: Fly.io
- **CI/CD**: GitHub Actions
- **검증**: Zod
- **데이터 누적**: Supabase (ETF Insight 공유)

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

이후 `git push` 시 자동으로 `npm run typecheck` + `npm run test` 실행, 실패 시 push 차단. 상세는 [CONTRIBUTING.md §6](../CONTRIBUTING.md) 참조.
