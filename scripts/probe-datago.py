#!/usr/bin/env python3
r"""data.go.kr 범용 진단 프로브 — 새 관세청/KOTRA API 활용신청 후 필드 확인용.

용도: 요청서 #1(시군구별)·#3(10일 잠정)·#4(관세환율)·#6(KOTRA 수입규제)는
      실제 응답의 파라미터명·필드명을 알아야 정확히 MCP 도구로 포팅할 수 있다.
      활용신청 승인 후 각 API의 '활용신청 상세'에 나오는 엔드포인트·파라미터를
      그대로 넣어 1회 호출하면, 이 스크립트가 resultCode + <item> 필드를 자동 덤프한다.
      그 출력을 Claude에 붙여주면 도구를 만든다.

★ 키: DATA_GO_KR_API_KEY (Decoding 일반 키). 우리 customs 도구와 동일 — 단일 인코딩.

사용 예:
  # 요청 #4 관세환율정보 (엔드포인트는 활용신청 상세에서 확인해 넣으세요)
  python scripts/probe-datago.py \
    --endpoint https://apis.data.go.kr/1220000/<서비스>/<오퍼레이션> \
    --param strtDt=20250505 --param endDt=20250511 --param imexTp=1

  # 요청 #1 시군구별 품목별 (밀양 kill-switch AT-1) — 파라미터명은 상세에서 확인
  python scripts/probe-datago.py \
    --endpoint https://apis.data.go.kr/1220000/<서비스>/<오퍼레이션> \
    --param strtYymm=202101 --param endYymm=202605 \
    --param hsSgn=1902301010 --param <시군구파라미터>=<경남코드>

출력을 그대로 복사해 Claude에 전달하세요. (필드명이 제 추측이 아니라 실측이어야 환각이 없습니다.)
"""
import os, sys, re, json, argparse, urllib.parse, urllib.request, urllib.error
from pathlib import Path

def load_key():
    for k in ("DATA_GO_KR_API_KEY", "DATA_GO_KR_KEY"):
        if os.environ.get(k):
            return os.environ[k].strip()
    here = Path(__file__).resolve().parent.parent
    for env in [here / ".env", here.parent / "korea-finance-mcp" / ".env"]:
        if env.exists():
            for line in env.read_text(encoding="utf-8", errors="ignore").splitlines():
                m = re.match(r"\s*DATA_GO_KR_(?:API_)?KEY\s*=\s*(.+)", line)
                if m:
                    return m.group(1).strip().strip('"').strip("'")
    sys.exit("[FAIL] DATA_GO_KR_API_KEY 없음 — .env에 Decoding(일반) 키를 넣으세요.")

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--endpoint", required=True, help="활용신청 상세의 요청 URL (serviceKey 제외)")
    ap.add_argument("--param", action="append", default=[], help="key=value (반복 가능)")
    ap.add_argument("--rows", default="10", help="numOfRows (기본 10 — 프로브는 소량)")
    ap.add_argument("--max", type=int, default=8, help="덤프할 item 최대 수")
    a = ap.parse_args()

    key = load_key()
    params = {"serviceKey": key, "numOfRows": a.rows, "pageNo": "1"}
    for kv in a.param:
        if "=" not in kv:
            sys.exit(f"[FAIL] --param 형식 오류(key=value): {kv}")
        k, v = kv.split("=", 1)
        params[k] = v
    # ★ 단일 인코딩 (customs 도구와 동일 규약). safe='%'로 이미 인코딩된 % 보존.
    url = a.endpoint + "?" + urllib.parse.urlencode(params, safe="%")
    shown = {k: (v if k != "serviceKey" else f"…{v[-4:]}(len {len(v)})") for k, v in params.items()}
    print(f"[CALL] {a.endpoint}\n[PARAM] {json.dumps(shown, ensure_ascii=False)}")

    req = urllib.request.Request(url, headers={"User-Agent": "kfm-probe/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        eb = ""
        try: eb = e.read().decode("utf-8", errors="replace")
        except Exception: pass
        print(f"[FAIL] HTTP {e.code} {e.reason}\n{eb[:800]}"); return 1
    except Exception as e:
        print(f"[FAIL] 호출 예외: {e}"); return 1

    is_json = body.lstrip().startswith("{") or body.lstrip().startswith("[")
    up = body.upper()
    if "LIMITED_NUMBER_OF_SERVICE_REQUESTS" in up:
        print("[LIMIT] 일일 트래픽 한도 초과 — 내일 재시도.\n" + body[:400]); return 2

    if is_json:
        print("[FORMAT] JSON (KOTRA 등)")
        try:
            obj = json.loads(body)
        except Exception:
            print(body[:1200]); return 0
        print(json.dumps(obj, ensure_ascii=False, indent=2)[:4000])
        print("\n[ACTION] 위 JSON 구조(키 이름)를 Claude에 붙여주세요.")
        return 0

    # XML (관세청 GW)
    code = re.search(r"<resultCode>([^<]*)</resultCode>", body)
    msg = re.search(r"<resultMsg>([^<]*)</resultMsg>", body)
    total = re.search(r"<totalCount>([^<]*)</totalCount>", body)
    print(f"[FORMAT] XML\n[RESULT] code={code.group(1) if code else '?'} "
          f"msg={msg.group(1) if msg else '?'} totalCount={total.group(1) if total else '?'}")
    items = re.findall(r"<item>(.*?)</item>", body, re.S)
    if not items:
        print("[WARN] <item> 없음 — 원문 앞부분:\n" + body[:800]); return 0
    print(f"[OK] item {len(items)}건 — 아래 필드명을 Claude에 붙여주세요:")
    for idx, it in enumerate(items[:a.max]):
        d = {t: v for t, v in re.findall(r"<(\w+)>([^<]*)</\1>", it)}
        print(f"  --- item[{idx}] {json.dumps(d, ensure_ascii=False)}")
    # 필드명 요약
    keys = sorted({k for it in items[:a.max] for k in re.findall(r"<(\w+)>", it)})
    print(f"\n[FIELDS] {keys}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
