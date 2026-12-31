# korea-finance-mcp

**클로드·챗GPT 같은 AI에게 한국 금융 데이터를 말로 물어볼 수 있게 해 주는 무료 MCP 서버입니다.**
금리·환율, 아파트 실거래가, 기업 공시, 주가, 수출입 실적을 공공 데이터에서 바로 가져옵니다. 회원가입도 API 키도 필요 없습니다.

*Ask your AI assistant about Korean interest rates, apartment prices, company filings, stock prices and trade data. Free, no sign-up, no API key.*

![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)
![Tools](https://img.shields.io/badge/tools-25-brightgreen)
![API key](https://img.shields.io/badge/API_key-not_required-blue)

**[무엇을 할 수 있나요](#무엇을-할-수-있나요)** · **[설치 방법](#설치-방법)** · [안 될 때](#안-될-때) · [도구 25개](#도구-25개) · [직접 서버 띄우기](docs/SELF_HOSTING.md)

---

## 무엇을 할 수 있나요

설치한 뒤 이렇게 물어보면 됩니다.

| 분야 | 이렇게 물어보세요 | 받는 답 |
|---|---|---|
| 금리·환율·물가 | "지금 한국 기준금리랑 원/달러 환율 알려줘" | 최신 값과 기준일 |
| 아파트 | "강남구 은마아파트 최근 1년 매매가 추이 보여줘" | 면적대별 월별 평균·최저·최고가, 거래 건수 |
| 전세 | "서울 전세가율이 올해 어떻게 바뀌었어?" | 월별 전세가율 |
| 기업 실적 | "삼성전자와 SK하이닉스 2025년 매출·영업이익 비교해줘" | 사업보고서 기준 금액 |
| 공시 | "삼성전자 최근 공시 보여줘" | 공시 제목·날짜·제출인 |
| 주가·ETF | "삼성전자 최근 한 달 주가", "KODEX 200 순자산가치(NAV)는?" | 일별 시세 (실시간 아님) |
| 수출입 | "최근 3개월 반도체 수출액을 나라별로 보여줘" | 품목·국가별 금액과 무게 |
| 함께 보기 | "기준금리와 서울 집값의 상관관계를 6개월 시차로 봐줘" | 상관계수와 원본 수치 |

모든 답에는 **출처와 기준일**이 붙습니다. 종목 추천, 가격 예측, 주문 기능은 없습니다. 상관관계는 함께 움직인 정도일 뿐, 원인이나 전망을 뜻하지 않습니다.

---

## 설치 방법

쓰는 앱을 골라 아래 주소를 등록하면 끝입니다.

```
https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
```

| 앱 | 가장 쉬운 방법 |
|---|---|
| **클로드 (웹·데스크톱)** | [커넥터 화면 열기](https://claude.ai/customize/connectors) → 주소 붙여넣기 ([자세히](#클로드-웹데스크톱)) |
| **Cursor** | **[클릭해서 설치](https://cursor.com/en/install-mcp?name=korea-finance&config=eyJ1cmwiOiJodHRwczovL2tvcmVhLWZpbmFuY2UtbWNwLWRpdmluZS1oaWxsc2lkZS04ODcyLmZseS5kZXYvbWNwIn0%3D)** |
| **VS Code** | **[클릭해서 설치](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522korea-finance%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fkorea-finance-mcp-divine-hillside-8872.fly.dev%252Fmcp%2522%257D)** |
| **Claude Code** | 명령 한 줄 ([자세히](#claude-code)) |
| **챗GPT** | 플러그인에서 주소 등록 ([자세히](#챗gpt)) |
| **Codex · Gemini CLI** | 명령 한 줄 ([자세히](#codex--gemini-cli)) |

### 클로드 (웹·데스크톱)

1. [커넥터 화면](https://claude.ai/customize/connectors)을 엽니다. (앱에서는 **Customize → Connectors**)
2. **Add → Add custom connector**를 누릅니다.
3. 위 주소를 붙여넣고 **Continue → Add**를 누릅니다. 로그인 방식을 물으면 **No sign-in**을 고릅니다.
4. 새 채팅에서 "한국 기준금리 알려줘"라고 물어봅니다.

무료 요금제도 됩니다(직접 추가하는 커넥터는 1개까지). 팀·기업 요금제는 관리자가 먼저 등록해야 합니다.

### Claude Code

```bash
claude mcp add --transport http korea-finance https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
```

플러그인으로 설치해도 됩니다. Claude Code 안에서 차례로 입력하세요.

```
/plugin marketplace add emceeKim/korea-finance-mcp
/plugin install korea-finance@korea-finance
```

### 챗GPT

웹에서 **Plugins → + → Add custom MCP server**를 누르고 위 주소를 넣습니다. OpenAI 안내로는 Business·Enterprise·Edu 요금제에서 쓸 수 있고, 휴대폰 앱에서는 등록할 수 없습니다.

### Codex · Gemini CLI

```bash
codex mcp add korea-finance --url https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
gemini mcp add --transport http korea-finance https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp
```

### 그 밖의 앱

원격 MCP 주소(Streamable HTTP)를 지원하면 연결할 수 있습니다. 설정 파일을 직접 고치는 앱은 이렇게 적습니다.

```json
{
  "mcpServers": {
    "korea-finance": {
      "type": "http",
      "url": "https://korea-finance-mcp-divine-hillside-8872.fly.dev/mcp"
    }
  }
}
```

---

## 안 될 때

| 증상 | 해결 |
|---|---|
| 첫 답이 느려요 | 서버는 쓰지 않을 때 쉬고 있어 처음 몇 초가 더 걸립니다. 다시 물어보세요. |
| AI가 이 도구를 쓰지 않아요 | 질문에 "korea-finance로"를 붙이고, 새 채팅에서 커넥터가 켜져 있는지 확인하세요. |
| 최근 아파트 거래가 적어요 | 신고 기한이 30일이라 최근 1~2개월은 아직 다 모이지 않았습니다. |
| 오늘 주가가 안 나와요 | 일별 시세만 제공하며, 장 마감 뒤 다음 영업일 이후에 나옵니다. |

그래도 안 되면 [이슈](https://github.com/emceeKim/korea-finance-mcp/issues)에 사용한 앱과 질문을 남겨 주세요.

---

## 도구 25개

AI가 알아서 고르므로 이름을 외울 필요는 없습니다.

<details>
<summary><b>전체 목록 펼치기</b></summary>

| 분야 | 도구 | 데이터 |
|---|---|---|
| 거시경제 (5) | `get_indicator` · `search_indicator` · `get_timeseries` · `compare_indicators` · `get_dashboard` | 한국은행 ECOS |
| 부동산 (4) | `get_realestate_price` · `track_apartment_trend` · `get_housing_index` · `get_jeonse_ratio` | 국토교통부 실거래가, 한국부동산원 R-ONE |
| 기업 (7) | `search_company` · `get_disclosure` · `get_financials` · `dart_single_account` · `dart_multi_account` · `get_major_holdings` · `get_executive_holdings` | 금융감독원 DART |
| 주식 (3) | `get_stock_price` · `get_etf_price` · `get_market_index` | KRX (공공데이터포털) |
| 수출입 (3) | `get_trade_by_hs` · `get_trade_unit_price` · `get_trade_by_sigungu` | 관세청 |
| 상관관계 (3) | `correlate_macro_realestate` · `correlate_macro_stock` · `correlate_stock_realestate` | 위 자료를 함께 계산 |

</details>

## 제공하지 않는 기능

주문, 종목 추천, 가격 예측, 목표주가, 포트폴리오 운용, 실시간 호가는 **일부러 넣지 않았습니다.** 공공 데이터를 조회해 사실만 보여 줍니다.

## 데이터 출처

[한국은행 ECOS](https://ecos.bok.or.kr/api/) · [국토교통부 실거래가·KRX 시세·관세청 수출입](https://www.data.go.kr) (공공데이터포털) · [한국부동산원 R-ONE](https://www.r-one.co.kr/) · [금융감독원 DART](https://opendart.fss.or.kr/)

## 개인정보

본 MCP 서버는 **호출 통계와 조회 조건**을 저장합니다 (도구명·시각·응답시간·결과코드·결과 건수·클라이언트 종류·세션 해시, 그리고 지역·단지명·종목·회사명·지표·HS 부호 등 입력한 조회 조건). 대화 내용·응답 본문·IP 주소는 저장하지 않습니다. *검색어에 개인정보를 넣지 마십시오.*

- 보관 기간: 90일 (자동 삭제)
- 사용 목적: 도구 개선 + Rate limit 정책 설계만

전체 정책: [PRIVACY.md](./PRIVACY.md) · 보안 신고: [SECURITY.md](./SECURITY.md) · 행동 강령: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) · 변경 이력: [CHANGELOG.md](./CHANGELOG.md)

⚠️ **자체 호스팅 시**: 본 정책은 기본 코드에서 *로깅 0건*을 가정합니다. 자체 배포 시 본인의 프라이버시 정책 필요.

## 면책조항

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

---

## 개발자용

- [직접 서버 띄우기 · 환경변수 · 배포](docs/SELF_HOSTING.md)
- [기여 안내](CONTRIBUTING.md) · [보안 신고](SECURITY.md) · [변경 이력](CHANGELOG.md)

<details>
<summary><b>버전별 변경 요약</b></summary>

- **v1.10 이후 수정** (2026-12-27) — 환율·주가·지수·부동산원 지수·개편된 지역 코드(광주·전남·강원·전북 등) 조회 오류 수정, 메모리 사용 절감. 상세는 [CHANGELOG](CHANGELOG.md).
- **v1.10** (2026-07-25) — `get_etf_price`: ETF 일별 시세 + NAV·기초지수. 25/25 도구.
- **v1.9** (2026-07-25) — 여러 지역·품목 한 번에 조회 (`region_codes`·`hs_codes` 2~5개), `get_indicator`의 직전 발표치 대비 변화(`include_delta`).
- **v1.8** (2026-07-16) — `get_trade_unit_price` 수입단가(`imports`).
- **v1.7** (2026-07-05) — `get_trade_by_sigungu`: 시군구별 품목별 수출입실적.
- **v1.6** (2026-07-05) — `dart_single_account`·`dart_multi_account`: 여러 회사의 매출액·영업이익을 한 번에 조회.
- **v1.5** (2026-07-04) — 관세청 수출입 2도구: `get_trade_by_hs`(품목·국가별 수출입실적) + `get_trade_unit_price`(수출단가).
- **v1.4** (2026-06-11) — `search_company`: 회사명 → DART corp_code 검색 (전체 ~10만 기업, 24h 캐시). 19/19 도구.
- **v1.3** (2026-06-11) — `track_apartment_trend`: 단지 실거래 추세 시계열 (면적대별 월별 집계 + 전월 대비 변동률) + RTMS 파서 근본 수정 + 세션 자동복구(404)·타임아웃 견고화.
- **v1.2** (2026-05-31) — 전국 250개 시군구 지원 + 지번·층 공개 (정부 RTMS 수준 정렬).
- **v1.1** (2026-05-31) — DART DS004 지분공시 2 도구 (5% 룰 + 임원·주요주주).
- **v1.0 Public** (2026-05-25) — Cowork · Claude Desktop · MCP Inspector · Cursor 호환 검증 완료.

</details>

## 라이선스

[MIT License](LICENSE) — Copyright (c) 2026 MC AI Labs
