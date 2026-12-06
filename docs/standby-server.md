# 대기 서버 (Supabase 장애 대비)

Supabase 클라우드가 멈추거나, 일시정지되거나, 무료 한도를 넘겼을 때를 대비해 **집 리눅스 컴퓨터에 같은 구성의 Supabase를 하나 더** 두는 방법이에요.

다른 방법(원래 주소로 전환, 앱 안 전환, 자동 전환, 유료 플랜)과의 비교는 [failover-options.md](failover-options.md)에 있어요.

```
평소:     가계부 앱(Vercel) ──▶ Supabase 클라우드 ──(몇 시간마다 복사: scripts/standby-sync.sh)──▶ 리눅스 Supabase (대기)
장애 때:  대기용 가계부 앱(리눅스) ──▶ 리눅스 Supabase
```

- 평소에는 클라우드만 써요. 리눅스 쪽은 **읽기 전용 복사본**이에요. 알림도 보내지 않아요.
- 장애가 나면 가족이 **대기용 앱 주소**로 들어가 같은 이메일·비밀번호로 로그인해요.
- 클라우드가 돌아오면 대기 서버에서 쓴 내용을 **백업 파일로 옮기고** 원래 앱으로 돌아가요.

| 잃을 수 있는 것 | 이유 |
|---|---|
| 마지막 복사 뒤 ~ 장애 사이에 클라우드에 저장된 것 | 복사 간격(예: 3시간)만큼. 클라우드가 살아나면 그대로 있어요 |
| 대기 서버에서 쓴 댓글·게시판·변경 기록 | 되돌릴 때 쓰는 백업 파일에 들어가지 않아요 (내역·장보기·할 일·설정만) |

원래 앱의 "보낼 목록"에 남은 입력은 사라지지 않아요. 클라우드가 살아나면 원래 앱에서 클라우드로 올라가요. 다만 대기용 앱은 주소가 달라서 그 목록이 보이지 않아요.

---

## 1. 준비물

- 리눅스 컴퓨터(Ubuntu 22.04·24.04 기준), **메모리 4GB 이상**, 디스크 여유 20GB
- Docker + Docker Compose, Git, Node.js 22, `postgresql-client`(psql), [Tailscale](https://tailscale.com)
- 가족 휴대폰·PC에도 Tailscale 앱 (대기 서버는 Tailscale 안에서만 보여요. 인터넷에 열지 않아요)

```bash
sudo apt install -y git postgresql-client
# Docker: https://docs.docker.com/engine/install/ubuntu/   Node 22: https://nodejs.org   Tailscale: https://tailscale.com/download/linux
```

Tailscale 관리 화면 → DNS에서 **MagicDNS**와 **HTTPS Certificates**를 켜요. 이 컴퓨터의 주소는 `이름.꼬리.ts.net` 꼴이에요. 아래에서는 `ledger.example.ts.net`으로 적을게요.

## 2. Supabase 셀프호스팅 설치

공식 안내: https://supabase.com/docs/guides/self-hosting/docker

```bash
git clone --depth 1 https://github.com/supabase/supabase ~/supabase-src
mkdir -p ~/supabase-standby
cp -rf ~/supabase-src/docker/* ~/supabase-standby/
cp ~/supabase-src/docker/.env.example ~/supabase-standby/.env
```

`~/supabase-standby/.env`에서 바꿀 것 (이름은 Supabase 예시 파일 기준, 버전에 따라 조금 다를 수 있어요):

| 항목 | 값 |
|---|---|
| `POSTGRES_PASSWORD` | 새 긴 비밀번호 |
| `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` | 공식 안내의 "Generate API keys"로 새로 만들기 (클라우드 값을 쓰지 않아요) |
| `DASHBOARD_USERNAME`, `DASHBOARD_PASSWORD` | Studio(관리 화면) 로그인 |
| `SITE_URL` | `https://ledger.example.ts.net` (대기용 앱 주소) |
| `API_EXTERNAL_URL`, `SUPABASE_PUBLIC_URL` | `https://ledger.example.ts.net:8443` |
| `DISABLE_SIGNUP` | `true` (계정은 클라우드에서 복사해 와요) |
| `FUNCTIONS_VERIFY_JWT` | `false` (push-notify·pay-save는 로그인 토큰 대신 비밀 값으로 확인) |

`.env` 맨 아래에 함수가 쓸 값을 더하고, `docker-compose.yml`의 `functions:` → `environment:`에도 같은 이름을 넣어요.

```bash
# .env 에 추가 — VAPID 키는 클라우드와 같은 값 (그래야 기존 푸시 구독으로도 보낼 수 있어요)
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:...
WEBHOOK_SECRET=...        # 새로 만들어도 됨: node scripts/gen-vapid.mjs
```

```yaml
# docker-compose.yml 의 functions: → environment: 아래에 추가
      VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY}
      VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY}
      VAPID_SUBJECT: ${VAPID_SUBJECT}
      WEBHOOK_SECRET: ${WEBHOOK_SECRET}
```

`.env`에는 비밀 값이 들어 있어요. `chmod 600 ~/supabase-standby/.env`로 권한을 막고, 깃허브·채팅에 올리지 마세요.

## 3. 가계부 코드 받기, 함수·DB 준비

```bash
git clone https://github.com/wkdnffla3/MONEY_CONTROLER ~/ledger-app
cp -r ~/ledger-app/supabase/functions/_shared ~/ledger-app/supabase/functions/push-notify ~/ledger-app/supabase/functions/pay-save \
      ~/supabase-standby/volumes/functions/          # 원래 있던 main 폴더는 그대로 두기
cd ~/supabase-standby && docker compose pull && docker compose up -d
sleep 60   # 처음엔 계정(auth) 테이블이 만들어질 때까지 1분쯤 기다려요
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < ~/ledger-app/supabase/schema.sql
```

- `schema.sql`에는 002~028의 DB 내용이 다 들어 있어요. **알림 예약 파일(009·018·026·028)과 웹훅은 지금 넣지 않아요.** 넣으면 대기 중에도 알림이 나가서 가족이 같은 알림을 두 번 받아요. 장애 때 켜요(6단계).
- **앞으로 클라우드에서 새 SQL 업데이트(`supabase/0NN_*.sql`)를 실행하면 대기 서버에도 같이 실행하세요.** 안 하면 복사 스크립트가 "대기 서버에 … 칸이 없어요"라며 멈춰요.
- 함수를 고치면(`git pull` 후) 위 `cp`를 다시 하고 `docker compose restart functions`를 실행해요.

## 4. HTTPS 주소 (Caddy)

PWA·서비스워커·웹 푸시는 HTTPS에서만 동작해요. [Caddy](https://caddyserver.com/docs/install)를 설치하면 `*.ts.net` 인증서를 Tailscale에서 자동으로 받아요.

```bash
echo 'TS_PERMIT_CERT_UID=caddy' | sudo tee -a /etc/default/tailscaled && sudo systemctl restart tailscaled
sudo mkdir -p /srv/ledger-standby && sudo chown "$USER" /srv/ledger-standby
```

`/etc/caddy/Caddyfile` (주소 두 곳을 내 것으로):

```caddyfile
# 대기용 가계부 앱 (5단계에서 만든 파일). 보안 헤더는 vercel.json 과 같게, 접속 허용 주소만 대기 서버로
ledger.example.ts.net {
	root * /srv/ledger-standby
	encode gzip
	header {
		Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://ledger.example.ts.net:8443 wss://ledger.example.ts.net:8443; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		Referrer-Policy strict-origin-when-cross-origin
		Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
	}
	@nocache path /sw.js /manifest.webmanifest /ledger-config.json /index.html /
	header @nocache Cache-Control "no-cache"
	file_server
}

# 대기 Supabase (Kong 8000 → HTTPS 8443)
ledger.example.ts.net:8443 {
	reverse_proxy localhost:8000
}
```

```bash
sudo systemctl reload caddy
```

## 5. 대기용 가계부 앱 만들기

```bash
cd ~/ledger-app
cat > .env.local <<'EOF'
VITE_SUPABASE_URL=https://ledger.example.ts.net:8443
VITE_SUPABASE_ANON_KEY=<2단계 ANON_KEY>
VITE_VAPID_PUBLIC_KEY=<클라우드와 같은 공개키>
VITE_PRIVACY_CONTACT=<Vercel 과 같은 값>
VITE_OPERATOR_NAME=<Vercel 과 같은 값>
VITE_DATA_REGION=<Vercel 과 같은 값>
EOF
chmod 600 .env.local
npm install && npm run build && rsync -a --delete dist/ /srv/ledger-standby/
```

앱을 업데이트할 때마다(깃허브 main이 바뀌면) `git pull && npm install && npm run build && rsync -a --delete dist/ /srv/ledger-standby/`를 다시 해요. 아래 cron에 넣어 두면 편해요.

## 6. 복사 설정 (클라우드 → 대기 서버)

**① 클라우드 DB 주소:** Supabase 대시보드 → 상단 **Connect** → **Session pooler**의 주소를 복사해요(IPv4, 5432 포트). `[YOUR-PASSWORD]` 자리에 DB 비밀번호를 넣어요. 비밀번호를 모르면 Project Settings → Database에서 다시 정할 수 있어요.

**② 설정 파일** (이 서버에만 두기):

```bash
mkdir -p ~/.config/ledger-standby
cat > ~/.config/ledger-standby/env <<'EOF'
CLOUD_DB_URL='postgresql://postgres.<프로젝트ID>:<DB 비밀번호>@<지역>.pooler.supabase.com:5432/postgres'
# LOCAL_PSQL="docker exec -i supabase-db psql -U supabase_admin -d postgres"   (기본값)
# KEEP=14   (보관할 복사본 수)
EOF
chmod 600 ~/.config/ledger-standby/env
```

**③ 처음 한 번 실행:**

```bash
~/ledger-app/scripts/standby-sync.sh
# [..] 완료: 테이블 17개, 1234줄 (클라우드 시각 ...)
```

**④ 자동 실행** (`crontab -e`):

```cron
0 */3 * * *  $HOME/ledger-app/scripts/standby-sync.sh >> $HOME/.local/share/ledger-standby/sync.log 2>&1
30 4 * * 1   cd $HOME/ledger-app && git pull -q && npm install --silent && npm run build --silent && rsync -a --delete dist/ /srv/ledger-standby/
```

스크립트가 하는 일:
- 클라우드의 `public` 스키마 모든 테이블과 계정(`auth.users`, `auth.identities`)을 **같은 순간의 모습으로** 읽어요. 클라우드는 읽기만 해요.
- 대기 서버는 **한 번에 비우고 다시 채워요.** 중간에 실패하면 이전 상태 그대로예요. 트리거를 끄고 넣어서 변경 기록·알림이 움직이지 않아요.
- 계정 ID와 비밀번호가 그대로라 **같은 이메일·비밀번호로 로그인**돼요. 로그인 상태(세션)는 복사하지 않아서 대기용 앱에서는 한 번 로그인해야 해요.
- 복사본을 `~/.local/share/ledger-standby/backups/`에 14개까지 보관해요. **비밀번호 해시와 가계부 전체가 들어 있으니** 이 서버 밖으로 옮기지 마세요.

**스스로 멈추는 경우:**

| 메시지 | 뜻, 할 일 |
|---|---|
| 대기 서버에 … 테이블/칸이 없어요 | 클라우드에서 실행한 SQL 업데이트를 대기 서버에도 실행 (3단계) |
| 지난 복사 뒤에 대기 서버에서 바뀐 내역·장보기가 N건 | 누군가 대기용 앱에서 썼어요. 덮어쓰면 사라지므로 멈춤. 일부러 쓴 거면 8단계처럼 옮긴 뒤 `deactivate --restored` |
| 전환된 상태예요 | `activate` 이후라 복사하지 않아요 (정상) |
| 클라우드 DB에 연결하지 못했어요 | 주소·비밀번호·인터넷. 클라우드 장애일 수도 있어요 |

`scripts/standby-sync.sh status`로 마지막 복사 시각을 볼 수 있어요.

**평소 점검 (한 달에 한 번쯤):** 대기용 앱 주소에서 로그인해 최근 내역이 보이는지만 보고, **입력은 하지 마세요.** 입력하면 다음 복사가 멈춰요.

---

## 7. 장애 때 전환

1. 클라우드에 아직 접속된다면 마지막으로 한 번 복사: `~/ledger-app/scripts/standby-sync.sh`
2. 전환 표시 (이후 복사가 대기 서버를 덮어쓰지 않게):
   ```bash
   ~/ledger-app/scripts/standby-sync.sh activate
   ```
3. 알림 켜기 (선택). Studio(`https://ledger.example.ts.net:8443`) → SQL Editor:
   - `supabase/009_report_schedule.sql`의 ① 주소를 **`http://kong:8000/functions/v1/push-notify`**로, ② 비밀 값을 2단계 `WEBHOOK_SECRET`으로 바꿔 실행
   - 이어서 `018_card_due_schedule.sql`, `026_todo_push_schedule.sql`, `028_todo_alarm_schedule.sql` 실행
   - Database → Webhooks에서 웹훅 5개(`transactions`, `shopping_items`, `tx_comments`, `board_posts`, `board_comments`, Insert만, 주소 `http://kong:8000/functions/v1/push-notify`, 헤더 `x-webhook-secret`)
4. 가족에게 알리기: Tailscale을 켜고 `https://ledger.example.ts.net`에 들어가 **같은 이메일·비밀번호로 로그인**, 홈 화면에 추가. 알림을 받으려면 대기용 앱에서 🔔 푸시를 다시 켜요.

장애 동안 안 되는 것:
- **안드로이드 앱(카드 알림 자동 저장·바로 기록):** 원래 주소로 열려서 동작하지 않아요. 휴대폰 브라우저로 대기용 앱을 쓰세요.
- **비밀번호 재설정 메일:** 대기 서버에 메일 설정(SMTP)을 하지 않았다면 오지 않아요.

## 8. 클라우드로 되돌리기

클라우드가 정상으로 돌아오면:

1. **대기용 앱**에서 ☰ → 백업·복원 → **백업 파일 받기**. 공유 가계부는 한 명만 받으면 돼요.
2. **원래 앱**(Vercel 주소)에서 ☰ → 백업·복원 → 그 파일 선택 → **백업 때로 덮어쓰기** → 복원하기.
   - 대기 서버에서 고친 내용이 클라우드에 반영돼요. 되돌린 내역·장보기는 변경 기록에서 다시 되돌릴 수 있어요.
   - 대기 서버에서 **지운** 것은 옮겨지지 않아요. 원래 앱에서 다시 지워 주세요.
   - 댓글·게시판은 옮겨지지 않아요.
3. 대기 서버의 알림 끄기 (7단계 3번을 했다면). Studio → SQL Editor:
   ```sql
   select cron.unschedule(jobname) from cron.job where jobname like 'ledger-%';
   delete from vault.secrets where name in ('push_notify_url', 'push_webhook_secret');
   ```
   Database → Webhooks의 웹훅 5개도 지워요. 그대로 두면 다음 복사 뒤 가족이 알림을 두 번 받아요.
4. 대기 상태로 되돌리고 바로 복사:
   ```bash
   ~/ledger-app/scripts/standby-sync.sh deactivate --restored
   ~/ledger-app/scripts/standby-sync.sh
   ```
5. 가족에게 원래 주소로 돌아가라고 알리기.

---

## 참고: 무료 플랜 한도

가족용 가계부는 DB 500MB, Edge Function 호출 같은 무료 한도를 넘기기 어려워요. 실제 사용량은 Supabase 대시보드 → Usage에서 볼 수 있어요. 일주일 넘게 안 쓰면 생기는 일시정지는 `.github/workflows/keepalive.yml`이 막고 있어요.
