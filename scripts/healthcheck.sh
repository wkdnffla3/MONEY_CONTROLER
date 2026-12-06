#!/usr/bin/env bash
# 서비스 상태 확인: 앱 화면(Vercel)과 Supabase(DB·로그인·함수)가 응답하는지 봄
# .github/workflows/healthcheck.yml 이 한 시간마다 실행. 직접 실행도 가능:
#   APP_URL=https://moneyc-nine.vercel.app SUPABASE_URL=... SUPABASE_ANON_KEY=... scripts/healthcheck.sh
#
# 결과: 항목마다 한 줄 "OK|WARN|FAIL<TAB>이름<TAB>설명" 을 표준 출력에, 하나라도 FAIL 이면 종료 코드 1
# - 공개용 anon 키만 씀. 로그인하지 않은 요청이라 데이터는 돌아오지 않음 (keepalive 와 같은 방식)
# - 잠깐 끊긴 것은 재시도로 넘김 (항목마다 최대 3번, 15초 간격. RETRIES·DELAY 로 바꿀 수 있음)
# - 주소·키는 출력하지 않음 (공개 저장소의 Actions 기록·이슈에 남지 않게)
set -uo pipefail

APP_URL=${APP_URL:-https://moneyc-nine.vercel.app}
APP_URL=${APP_URL%/}
SUPABASE_URL=${SUPABASE_URL:-}
SUPABASE_URL=${SUPABASE_URL%/}
SUPABASE_ANON_KEY=${SUPABASE_ANON_KEY:-}
RETRIES=${RETRIES:-2}
DELAY=${DELAY:-15}

fail=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

out() { printf '%s\t%s\t%s\n' "$1" "$2" "$3"; [ "$1" = "FAIL" ] && fail=1; return 0; }

# fetch <이름> <주소> [curl 옵션...] → 전역 code(응답 코드, 연결 실패면 000), 본문은 $TMP/<이름>
# 5xx·연결 실패면 다시 시도
fetch() {
  local name=$1 url=$2; shift 2
  local i=0
  while :; do
    code=$(curl -sS -o "$TMP/$name" -w '%{http_code}' --max-time 15 "$@" "$url" 2>/dev/null) || code=000
    case "$code" in 000|5??) ;; *) return 0 ;; esac
    i=$((i + 1))
    [ "$i" -gt "$RETRIES" ] && return 0
    sleep "$DELAY"
  done
}

# 1. 앱 화면: 첫 화면이 열리는지 (<div id="root"> 가 있는 index.html)
fetch app "$APP_URL/"
if [ "$code" = "200" ] && grep -q 'id="root"' "$TMP/app"; then
  out OK "앱 화면 (Vercel)" "첫 화면 응답 정상"
else
  out FAIL "앱 화면 (Vercel)" "응답 $code. 이미 설치한 기기는 저장된 화면으로 열리지만 새 기기·업데이트는 안 돼요"
fi

if [ -z "$SUPABASE_URL" ] || [ -z "$SUPABASE_ANON_KEY" ]; then
  out FAIL "Supabase" "SUPABASE_URL / SUPABASE_ANON_KEY 비밀 값이 없어요 (저장소 Settings → Secrets and variables → Actions)"
  exit 1
fi
KEY=(-H "apikey: $SUPABASE_ANON_KEY")

# 2. DB: keepalive 와 같은 조회. 200 또는 권한 검사 거절(42501)이면 DB 까지 도달한 것
fetch db "$SUPABASE_URL/rest/v1/transactions?select=id&limit=1" "${KEY[@]}"
if [ "$code" = "200" ] || grep -q '"42501"' "$TMP/db" 2>/dev/null; then
  out OK "DB (Supabase)" "조회 응답 정상"
elif [ "$code" = "540" ] || grep -qi 'paused' "$TMP/db" 2>/dev/null; then
  out FAIL "DB (Supabase)" "프로젝트가 일시정지된 것 같아요 (응답 $code). 대시보드에서 Resume project"
else
  out FAIL "DB (Supabase)" "응답 $code. 저장·불러오기가 안 되고 입력은 기기에 쌓여요"
fi

# 3. 로그인 서버
fetch auth "$SUPABASE_URL/auth/v1/health" "${KEY[@]}"
if [ "$code" = "200" ]; then
  out OK "로그인 (Supabase Auth)" "응답 정상"
else
  out FAIL "로그인 (Supabase Auth)" "응답 $code. 새로 로그인할 수 없어요"
fi

# 4. 서버 함수: POST 만 받으므로 GET 에 405 가 오면 함수가 살아 있는 것. 404 = 배포 안 됨(경고만)
for fn in push-notify pay-save; do
  fetch "fn-$fn" "$SUPABASE_URL/functions/v1/$fn" "${KEY[@]}"
  case "$code" in
    405|401) out OK "함수 $fn" "응답 정상" ;;
    404) out WARN "함수 $fn" "배포되지 않은 것 같아요 (404)" ;;
    *) out FAIL "함수 $fn" "응답 $code. $([ "$fn" = push-notify ] && echo '웹 푸시 알림' || echo '카드 알림 자동 저장')이 안 돼요" ;;
  esac
done

exit "$fail"
