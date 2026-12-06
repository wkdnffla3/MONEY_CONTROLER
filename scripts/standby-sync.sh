#!/usr/bin/env bash
# 대기 서버 동기화: Supabase 클라우드(주 서버)의 데이터를 로컬 리눅스의 셀프호스팅 Supabase(대기 서버)에 그대로 복사
# 안내: docs/standby-server.md
#
#   scripts/standby-sync.sh            클라우드 → 대기 서버 복사 (cron 으로 몇 시간마다)
#   scripts/standby-sync.sh status     마지막 복사 시각, 전환 상태
#   scripts/standby-sync.sh activate   장애 때: 대기 서버를 주 서버로 (이후 복사를 막아 대기 서버 데이터를 지키기)
#   scripts/standby-sync.sh deactivate --restored
#                                      클라우드로 되돌린 뒤(백업 복원 완료): 다시 대기 상태로
#
# 설정: ~/.config/ledger-standby/env (권한 600, 깃허브에 올리지 않기). LEDGER_STANDBY_CONF 로 다른 파일 지정 가능
#   CLOUD_DB_URL=postgresql://postgres.<프로젝트ID>:<DB 비밀번호>@<지역>.pooler.supabase.com:5432/postgres
#   LOCAL_PSQL="docker exec -i supabase-db psql -U supabase_admin -d postgres"   (기본값, 공백으로 나뉘는 명령)
#   STATE_DIR=~/.local/share/ledger-standby   KEEP=14 (보관할 복사본 수)
#
# 복사하는 것: public 스키마의 모든 테이블 + auth.users, auth.identities (같은 계정 ID·비밀번호로 로그인하려면 필요)
# 복사하지 않는 것: Vault 비밀 값, pg_cron 예약, 웹훅, 로그인 세션 (대기 서버마다 따로)
# 대기 서버 쪽은 한 트랜잭션 안에서 비우고 다시 채움 → 중간에 실패하면 이전 상태 그대로.
# session_replication_role=replica 로 트리거를 끄고 넣으므로 변경 기록·버전·웹훅이 움직이지 않음 (푸시가 나가지 않음)
set -euo pipefail
umask 077

CONF=${LEDGER_STANDBY_CONF:-$HOME/.config/ledger-standby/env}
if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  . "$CONF"
fi
LOCAL_PSQL=${LOCAL_PSQL:-docker exec -i supabase-db psql -U supabase_admin -d postgres}
STATE_DIR=${STATE_DIR:-$HOME/.local/share/ledger-standby}
KEEP=${KEEP:-14}
ACTIVE="$STATE_DIR/ACTIVE"
SNAP="$STATE_DIR/last_snapshot"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() { log "중단: $*" >&2; exit 1; }
cloud_psql() { psql -d "$CLOUD_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@" < /dev/null; }
# shellcheck disable=SC2086
local_psql() { $LOCAL_PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }

mkdir -p "$STATE_DIR/backups"
chmod 700 "$STATE_DIR"

case "${1:-sync}" in
  status)
    if [ -f "$ACTIVE" ]; then echo "상태: 전환됨 (대기 서버가 주 서버, $(cat "$ACTIVE")) → 복사하지 않음"; else echo "상태: 대기 (클라우드 → 대기 서버 복사)"; fi
    if [ -f "$SNAP" ]; then echo "마지막 복사: $(cat "$SNAP") (클라우드 시각)"; else echo "마지막 복사: 기록 없음"; fi
    exit 0 ;;
  activate)
    date '+%Y-%m-%d %H:%M:%S' > "$ACTIVE"
    log "전환함: 이제 복사가 대기 서버를 덮어쓰지 않아요."
    echo "다음 할 일 (docs/standby-server.md '장애 때 전환'): 알림 예약 SQL·웹훅 켜기, 가족에게 대기 주소 알리기"
    exit 0 ;;
  deactivate)
    [ "${2:-}" = "--restored" ] || die "대기 서버에서 쓴 데이터를 클라우드에 되돌린 뒤에만 실행하세요: $0 deactivate --restored (다음 복사가 대기 서버를 클라우드 내용으로 덮어써요)"
    rm -f "$ACTIVE" "$SNAP"
    log "대기 상태로 돌아감: 다음 복사부터 클라우드 내용으로 덮어써요."
    exit 0 ;;
  sync) ;;
  *) die "알 수 없는 명령: $1 (sync | status | activate | deactivate --restored)" ;;
esac

: "${CLOUD_DB_URL:?CLOUD_DB_URL 이 없어요. $CONF 에 넣어 주세요 (docs/standby-server.md)}"
command -v psql >/dev/null || die "psql 이 없어요 (sudo apt install postgresql-client)"

# 두 번 동시에 돌지 않게
if command -v flock >/dev/null; then
  exec 9>"$STATE_DIR/lock"
  flock -n 9 || die "다른 복사가 실행 중이에요"
fi

[ -f "$ACTIVE" ] && die "전환된 상태예요 ($(cat "$ACTIVE")). 대기 서버의 데이터를 지키려고 복사하지 않아요. 되돌리는 법: docs/standby-server.md"

WORK=$(mktemp -d "$STATE_DIR/work.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

# 1. 지난 복사 뒤에 대기 서버에서 직접 바뀐 내역·장보기가 있으면 멈춤 (덮어쓰면 사라지므로)
if [ -f "$SNAP" ]; then
  changed=$(local_psql -At -c "select case when to_regclass('public.activity_log') is null then 0 else (select count(*) from public.activity_log where created_at > '$(cat "$SNAP")'::timestamptz) end" | tr -d '[:space:]') || die "대기 서버 DB에 연결하지 못했어요 (LOCAL_PSQL, docker 실행 여부 확인)"
  [ "$changed" = "0" ] || die "지난 복사($(cat "$SNAP")) 뒤에 대기 서버에서 바뀐 내역·장보기가 ${changed}건 있어요. 대기 서버를 쓴 적이 있다면 'activate' 후 되돌리기 절차를 따르세요."
fi

# 2. 테이블·칸 목록 (계산되는 칸 제외). 양쪽에서 같은 질의
COLS_SQL="select n.nspname || '.' || c.relname, string_agg(quote_ident(a.attname), ',' order by a.attnum)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
 where c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
   and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
 group by 1 order by (n.nspname || '.' || c.relname) <> 'auth.users', 1"
cloud_psql -At -F '|' -c "$COLS_SQL" > "$WORK/cloud.cols" || die "클라우드 DB에 연결하지 못했어요 (CLOUD_DB_URL·비밀번호·인터넷 확인)"
local_psql -At -F '|' -c "$COLS_SQL" < /dev/null > "$WORK/local.cols" || die "대기 서버 DB에 연결하지 못했어요 (LOCAL_PSQL, docker 실행 여부 확인)"
sed -i 's/\r$//' "$WORK/cloud.cols" "$WORK/local.cols" # Windows psql 의 줄 끝 정리
[ -s "$WORK/cloud.cols" ] || die "클라우드에서 테이블을 하나도 못 찾았어요"

# 3. 복사할 칸 = 양쪽에 다 있는 칸. public 테이블·칸이 대기 서버에 없으면 SQL 업데이트가 덜 된 것 → 멈춤
: > "$WORK/plan"
while IFS='|' read -r tbl ccols; do
  lcols=$(awk -F'|' -v t="$tbl" '$1 == t { print $2 }' "$WORK/local.cols")
  if [ -z "$lcols" ]; then
    case "$tbl" in
      public.*) die "대기 서버에 $tbl 테이블이 없어요. 클라우드에서 실행한 SQL 업데이트(supabase/0NN_*.sql)를 대기 서버에도 실행하세요" ;;
      *) log "건너뜀: 대기 서버에 $tbl 없음"; continue ;;
    esac
  fi
  keep=""
  IFS=',' read -r -a arr <<< "$ccols"
  for col in "${arr[@]}"; do
    if printf '%s\n' "$lcols" | tr ',' '\n' | grep -Fxq -- "$col"; then
      keep="${keep:+$keep,}$col"
    else
      case "$tbl" in
        public.*) die "대기 서버의 $tbl 에 $col 칸이 없어요. 클라우드에서 실행한 SQL 업데이트를 대기 서버에도 실행하세요" ;;
        *) log "참고: 대기 서버의 $tbl 에 $col 칸이 없어 빼고 복사해요 (Supabase 버전 차이)" ;;
      esac
    fi
  done
  printf '%s|%s\n' "$tbl" "$keep" >> "$WORK/plan"
done < "$WORK/cloud.cols"

# 4. 클라우드에서 읽기: 한 트랜잭션(같은 순간의 모습), 읽기 전용. 파일 이름은 작업 폴더 기준
{
  echo "begin transaction isolation level repeatable read read only;"
  echo "\\o snapshot"
  echo "select to_char(now() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"');"
  echo "\\o"
  i=0
  while IFS='|' read -r tbl cols; do
    i=$((i + 1))
    echo "\\copy (select $cols from $tbl) to '$i.copy'"
  done < "$WORK/plan"
  echo "commit;"
} > "$WORK/export.sql"
(cd "$WORK" && cloud_psql -At -f export.sql) || die "클라우드에서 데이터를 읽지 못했어요"
snapshot=$(tr -d '[:space:]' < "$WORK/snapshot")
[ -n "$snapshot" ] || die "클라우드 시각을 읽지 못했어요"

# 5. 대기 서버에 넣기: 한 트랜잭션, 트리거·외래 키 검사 끔, 비우고 다시 채움
tables=$(cut -d'|' -f1 "$WORK/plan" | paste -sd, -)
{
  echo "\\set ON_ERROR_STOP on"
  echo "begin;"
  echo "set local session_replication_role = replica;"
  echo "set local statement_timeout = 0;"
  echo "truncate table $tables cascade;"
  i=0
  while IFS='|' read -r tbl cols; do
    i=$((i + 1))
    echo "copy $tbl ($cols) from stdin;"
    cat "$WORK/$i.copy"
    echo '\.'
  done < "$WORK/plan"
  cat <<'SQL'
do $$
declare r record;
begin
  for r in
    select n.nspname, c.relname, a.attname, pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname) as seq
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  loop
    if r.seq is not null then
      execute format('select setval(%L, coalesce((select max(%I) from %I.%I), 0) + 1, false)', r.seq, r.attname, r.nspname, r.relname);
    end if;
  end loop;
end $$;
commit;
SQL
} > "$WORK/load.sql"
local_psql < "$WORK/load.sql" > "$WORK/load.out" || { cat "$WORK/load.out" >&2; die "대기 서버에 넣지 못했어요 (대기 서버는 이전 상태 그대로예요)"; }

# 6. 줄 수 확인
i=0; total=0; bad=0
while IFS='|' read -r tbl cols; do
  i=$((i + 1))
  want=$(wc -l < "$WORK/$i.copy" | tr -d ' ')
  got=$(local_psql -At -c "select count(*) from $tbl" < /dev/null | tr -d '[:space:]') # docker exec -i 가 반복문 입력을 먹지 않게
  total=$((total + want))
  if [ "$want" != "$got" ]; then log "줄 수 다름: $tbl 클라우드 $want, 대기 서버 $got"; bad=1; fi
done < "$WORK/plan"
[ "$bad" = "0" ] || die "줄 수가 맞지 않아요"

# 7. 기록·복사본 보관 (비밀번호 해시가 들어 있으니 권한 600, 이 서버 밖으로 옮기지 않기)
echo "$snapshot" > "$SNAP"
stamp=$(date '+%Y%m%d-%H%M%S')
tar -czf "$STATE_DIR/backups/cloud-$stamp.tar.gz" -C "$WORK" plan $(cd "$WORK" && ls ./*.copy)
ls -1t "$STATE_DIR"/backups/cloud-*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do rm -f -- "$old"; done
log "완료: 테이블 $(wc -l < "$WORK/plan" | tr -d ' ')개, ${total}줄 (클라우드 시각 $snapshot)"
