# AGENTS.md — 가계부 프로젝트 공용 지침

AI 코딩 도우미(Claude, Gemini 등)와 사람이 함께 보는 프로젝트 설명서입니다.
**결정이 바뀌면 이 파일도 같이 고치세요.** 다음에 작업하는 도우미가 예전 정보로 일하지 않게 하기 위해서예요.
`CLAUDE.md`, `GEMINI.md`는 이 파일을 불러오기만 합니다. 공통 내용은 여기에만 쓰세요.

## 1. 한눈에 보기

- 개인·가족용 가계부 반응형 웹앱(PWA). 한국어 UI. **날짜는 기기 시간 기준**(오늘·이번 달·반복 내역 기록일·예산·리포트 기간). 서버의 주간·월간 리포트도 기기마다 알림 설정의 시간대(`prefs.tz`, 처음엔 기기 시간대, 없으면 Asia/Seoul)로 기간을 계산.
- 스택: React 19 + Vite 7 (자바스크립트, 타입스크립트 아님), `@supabase/supabase-js` 2.x
- 배포: 앱 = Vercel (`vercel.json`에 보안 헤더·CSP), DB·로그인·실시간·함수 = Supabase 무료 플랜
- 대기 서버(장애 대비): 리눅스의 셀프호스팅 Supabase + Caddy + Tailscale에 `scripts/standby-sync.sh`가 몇 시간마다 클라우드 데이터(public 전체 + `auth.users`·`auth.identities`)를 복사, 같은 코드를 대기 서버 주소로 빌드한 "대기용 앱"을 따로 둠. 안내: `docs/standby-server.md`. 앱 코드는 두 환경에서 같고, 빌드할 때 넣는 주소와 키만 다름
- 사용자와는 **한국어로**, 쉬운 말로 대화. 바뀐 결과물은 GitHub PR로 전달 (예전의 전체 zip 전달은 하지 않음). 작업 방식은 10장

## 2. 명령어

```bash
npm install          # 의존성
npm run dev          # 개발 서버 (서비스워커 꺼짐)
npm run build        # 배포용 빌드 → dist/
npm test             # 단위 테스트 (tests/unit, node만으로 실행)
npm run test:edge    # push-notify·pay-save Edge Function (가짜 web-push·DB)
npm run test:e2e     # 브라우저 테스트 (가짜 Supabase + Playwright 크로미움, 처음 한 번 npm run test:e2e:setup)
npm run test:sql     # SQL·RLS 테스트 (로컬 Postgres 16 + psql 필요)
npm run test:native  # 웹앱 규칙 ↔ 코틀린 앱 비교 자료(golden.json) 확인, -- --write 로 다시 만들기
npm run test:all     # 위 전부
node scripts/gen-vapid.mjs   # 웹 푸시 VAPID 키 한 쌍 + 웹훅 비밀 값 예시 출력
```

환경 변수(`.env.local`, Vercel): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`(선택), `VITE_ANDROID_APK_URL`(선택, GitHub 릴리스 APK 주소 → 안드로이드 기기 메뉴에 "📱 안드로이드 앱 받기", `lib/androidApp.js`, 앱 안(TWA, referrer `android-app://`)에선 숨김). 안드로이드 정식 APK는 `scripts/release-android.ps1`(서명 키 `android/keystore.properties`, 깃허브에 안 올림)로 만들어 태그 `android-v<versionName>` 릴리스에 `ledger.apk`로 올린다.
`VITE_`로 시작하는 값은 빌드 결과에 그대로 들어가므로 **공개돼도 되는 값만** 넣는다. service_role 키, VAPID 비밀키, 웹훅 비밀 값은 절대 넣지 않는다.

## 3. 폴더 구조

```
src/
  App.jsx                화면 조립, 시트(하단 패널) 열고 닫기, 각 기능 연결
  hooks/useLedger.js     데이터 핵심: 불러오기, 오프라인 보낼 목록(outbox), 전송, 실시간, DB 단계 감지
  hooks/useHousehold.js  지금 보는 가계부 ID (공유 가계부 참여 중이면 그 가계부)
  hooks/useComments.js   내역 댓글 (온라인 전용, 실시간)
  hooks/useBoard.js      게시판 글·의견 (021, 온라인 전용, 실시간, 게시판을 열었을 때만 불러옴)
  hooks/useNotifier.js   앱 안 알림 배너 / 화면 숨김 시 시스템 알림
  lib/outbox.js          값 검사(isValid*), 설정 종류 SETTINGS, 보낼 목록 합치기, 캐시
  lib/backup.js          전체 백업 파일 만들기·검사(parseBackup)·복원 계획(planRestore·planSettings)
  lib/*.js               기능별 순수 함수 (recurring, shopping, cards, analysis, subscriptions, activity, household, push, device …)
  components/*.jsx       화면 조각
public/sw.js             서비스워커: 화면 network-first, 빌드 파일 cache-first(설치 때 나뉜 화면 파일까지 import를 따라가 모두 저장), push / notificationclick
src/lib/lazyScreens.js   첫 화면에 필요 없는 화면 목록(React.lazy) + 한가할 때 미리 받기
src/components/ScreenBoundary.jsx  나뉜 화면 불러오는 중 표시 / 실패 시 "새 버전·새로고침" 안내
supabase/schema.sql      새 프로젝트용 전체 스키마 (002~017, 019~025, 027, 029, 030 내용 포함 · 009·018·026·028 예약은 따로)
supabase/00N_*.sql       기존 DB용 업데이트 (번호 순서대로, 여러 번 실행해도 안전하게 작성)
supabase/functions/push-notify/index.ts   웹 푸시 발송 Edge Function (Deno)
supabase/functions/pay-save/index.ts      안드로이드 카드 알림 자동 저장 Edge Function (연결 키 x-pay-token, --no-verify-jwt)
supabase/functions/_shared/payText.js     결제 문자 읽기 — src/lib/payText.js 가 다시 내보냄 (앱·pay-save 공용). 기본 카테고리는 _shared/defaultCategories.js
supabase/functions/_shared/notifyMessage.js  알림·리포트 문구 — 앱과 함수가 같은 파일을 import
supabase/functions/_shared/alerts.js  예산 초과·카드 결제일 계산과 문구 + 카드 청구 기본 계산(src/lib/cards.js가 다시 내보냄) — 앱과 함수 공용
android/                  안드로이드 앱 (웹앱을 감싸는 TWA + 카드 알림 읽기). 안내: docs/android-app.md
android-native/           안드로이드 전용 앱 (코틀린·Compose, 앱 ID app.moneyc.ledger.kt, android/ 와 별도 개발). 안내: docs/android-native-app.md
scripts/standby-sync.sh   대기 서버 복사 (bash, 리눅스). 안내: docs/standby-server.md
```

## 4. 꼭 지켜야 할 설계 원칙

### 4.1 오프라인 우선 + 중복 없음
- 모든 저장은 먼저 기기의 "보낼 목록"(localStorage `ledger.outbox.<가계부ID>`)에 들어가고 화면에 바로 보인 뒤, 온라인이면 즉시·아니면 연결되는 순간 순서대로 전송한다.
- **ID는 클라이언트가 만든다** → 같은 작업을 여러 번 보내도 upsert라 서버에 한 줄만 남는다.
- 고정 ID 규칙: 반복 내역 `rec-<규칙ID>-<YYYY-MM>`, 장보기 결제 `shop-<구매ID>` 또는 `shop-<물품ID>`. 이 접두어는 알림·변경 기록·구독 발견에서 구분하는 데도 쓰인다.
- 같은 대상에 대한 작업은 목록에서 합쳐진다(`coalesce`). 단 카테고리 이름 변경(`renameCat`)은 순서대로 모두 실행돼야 해서 합치지 않는다.
- 카테고리 이름 변경은 내역마다 보내지 않고 `renameCat` 작업 하나 → 013 이후 DB 함수 `rename_category`(변경 기록에 내역마다 남기지 않음), 013 전이면 `update ... where user_id·type·category` 한 번 + 013 안내. 아직 못 보낸 내역 저장도 새 이름으로 고쳐 둔다.
- 맞바꾸기·이어 바꾸기(식비↔교통, 교통→버스+식비→교통)는 순서대로 실행하면 합쳐지므로 `renameOps`(outbox.js)가 임시 이름(`~임시N-…`)을 거쳐 두 단계로 만든다.
- 새 이름이 지운 카테고리의 옛 내역(📦) 이름과 같으면 합쳐져 나눌 수 없으므로 `CategoryEditor`가 "합쳐서 저장" 확인을 받는다.
- 실시간 변경이 한꺼번에 와도 다시 불러오기는 400ms 모아서 한 번만 한다. 탭이 여러 개면 `navigator.locks`로 한 탭만 전송한다.
- 일시적 오류(네트워크, 타임아웃 10초, 권한 오류 42501)는 3/10/30/60초 간격으로 재시도하고, 영구 오류만 목록에서 빼고 알린다.
- 기기 저장소에서 읽는 값은 손상·조작될 수 있으므로 항상 `isValid*`로 검사한다.

### 4.2 DB 업데이트 전에도 앱이 동작해야 함
- 사용자가 SQL을 늦게 실행해도 앱이 깨지지 않게 한다. `useLedger`가 칸 묶음(TX_COL_SETS, SETTINGS_COL_SETS)을 최신부터 시도하고, 없는 칸 오류(`isSchemaError`)면 한 단계 아래로 내려간다.
- 업데이트 전에 저장한 새 기능 데이터는 보낼 목록에 남아 있다가 업데이트 후 자동으로 올라간다.
- 상단 안내는 **가장 앞 번호의 빠진 업데이트**를 알려 준다(`schemaNeed`). 새 업데이트 파일을 추가하면 이 감지 로직과 테스트 스텁도 같이 고친다.

### 4.3 보안
- 데이터 보호는 RLS가 담당한다. 008부터 모든 데이터 테이블의 규칙은 `user_id = (select public.current_ledger())`.
- `user_id` 칸의 의미 = **"어느 가계부인지"**(가계부 = 만든 사람의 계정 ID). 로그인 계정 ID와 다를 수 있다.
- 참여자·초대 테이블(`ledger_members`, `ledger_invites`)은 직접 읽기·쓰기 금지. 검사 로직이 들어 있는 `security definer` 함수로만 바꾼다. 새 함수는 `anon` 실행 권한을 빼고 `authenticated`에만 준다.
- CSV 내보내기는 수식 주입 방지(`csvCell`)를 거친다.

## 5. 기능별 결정 사항

| 기능 | 결정 |
|---|---|
| 화면 구성 | 탭 6개: 가계부(요약·차트·즐겨찾기, **내역 목록 없음**) / 내역(`#list`, 목록·달력, 검색) / 장보기(`#shopping`) / 할 일(`#todo`, 숫자 = 오늘까지이거나 지난 것) / 리포트(`#report`) / 게시판(`#board`, 주제 하나는 `#board/<글ID>`). 새 내역·댓글 알림을 누르면 내역 탭으로 |
| 메모 길이 | 내역·장보기·반복·즐겨찾기 메모 **최대 200자**(`MAX_MEMO`, 링크 저장용). DB는 011부터. 011 전 DB에 100자 넘는 메모를 보내면 버리지 않고 보관 + 011 안내(`isMemoLimitError`) |
| 함께 쓰는 사람(members) | 계정 하나를 여러 명이 쓸 때의 "누가" 목록. 공유 가계부에서도 그대로 씀. 기기마다 "나는 누구"를 저장(`getMe`), 참여할 때 고른 사람은 서버에도 저장 |
| 가계부 공유 (008) | 각자 계정으로 같은 가계부. **공유 가계부 하나만** 보임(참여 중엔 내 원래 데이터 숨김, 나가면 다시 보임). **참여자 모두 같은 권한**(초대·내보내기 가능), 만든 사람만 내보낼 수 없음. 초대 코드 10자리, 48시간, 1회용. 한 가계부 최대 10명. 보낼 목록이 남아 있으면 참여·나가기 불가 |
| 반복 내역 | 그 달에 처음 연 기기가 생성. 등록 후 규칙의 `last`를 올려 지워도 다시 안 생김. 앱을 켜 둔 채 자정이 지나면 자정+5초에 날짜를 갱신(최대 1시간 단위로 다시 맞춤 + 앱으로 돌아올 때 확인) |
| 메모 링크 | 메모 속 http/https 주소만 버튼으로(`lib/links.js`, 최대 5개), 새 탭 + `noopener noreferrer`. 목록에는 🔗 표시만 (행을 누르면 수정 화면) |
| 장보기 | 결제 확정 시 고정 ID 내역 생성 → 두 번 눌러도 한 번만 기록 |
| 신용카드 | 마감일까지 사용분은 다음 달, 이후는 다다음 달 청구. 할부 나머지는 첫 달에 |
| 즐겨찾기 (008) | 금액 있으면 한 번 누르면 오늘 날짜로 즉시 저장 + 되돌리기, 금액 0이면 입력창을 채워 열기. 최대 20개, 공유 가계부 공용 |
| 알림 방법 1 | 앱 안 알림: 실시간 INSERT 중 다른 기기에서 온 것만 배너. 내 기기 판별 = `device_id` 칸(007) + 최근 저장 ID 기록(007 전 대비) |
| 알림 방법 2 | 웹 푸시: DB 웹훅(transactions, shopping_items, tx_comments, board_posts, board_comments의 INSERT) → `push-notify` → 같은 가계부의 다른 기기. 함수는 `--no-verify-jwt`로 배포하고 `x-webhook-secret` 헤더로 확인. 404/410 구독은 삭제. 앱이 보이는 상태면 서비스워커가 시스템 알림을 생략 |
| 안드로이드 푸시 (앱 1.1.1) | 알림 위임: 매니페스트에 androidbrowserhelper `DelegationService`(크롬이 부르므로 exported=true, 호출자는 라이브러리가 저장한 브라우저 토큰으로 확인)와 `NotificationPermissionRequestActivity` 등록 → 웹 푸시가 앱 이름으로 표시. 구독은 크롬 것 그대로(서버·DB 변경 없음). `PayNotificationListener`는 자기 앱 알림을 읽지 않으므로 푸시가 결제로 잡히지 않음 |
| 알림 설정 | 기기마다 저장 + 푸시 구독의 `prefs`. 종류별 끄기, 방해 금지 시간(푸시·시스템 알림만, 배너는 보임) |
| 예산 초과 알림 | `_shared/alerts.js`: 이번 달(전체 `budget`·카테고리별 `cat_budgets`) 지출이 80%·100%(`BUDGET_LEVELS`)를 넘으면. 서버: 내역 INSERT 웹훅에서 `budgetCrossings`(이 지출을 빼면 안 넘고 더하면 넘음 → 상태 저장 없음), 반복(rec-)·장보기(shop-)도 포함, 복원 줄(device_id null) 제외, 그 달이 기기 `prefs.tz` 기준 이번 달인 기기에만, 입력한 기기 포함(앱이 보이면 sw가 생략). 앱: `lib/alertSeen.js` `pendingAlerts`가 데이터 준비(`ledger.status` ok) 뒤 처음 넘은 단계만 `notifier.showNote`, 보여 준 태그는 localStorage `ledger.alertSeen.<가계부ID>`(100%면 80%도 기억). 태그 `budget-<YYYY-MM>-<total|cat:이름>-<단계>`. 수정·삭제는 다시 계산 안 함 |
| 카드 결제일 알림 (018) | 서버: pg_cron 매일 UTC 0시 `{ type: 'CARD_DUE' }` → `sendCardDue`: 알림 켠 기기의 가계부·시간대별로 `cardDueToday`(결제일이 정확히 `CARD_DUE_DAYS`=2일 뒤) 청구액(할부 몫 포함, `inst_months`, 40개월 전까지 조회) > 0이면 푸시. 앱: 열 때 `upcomingCardBills`(오늘~2일 안)를 청구마다 한 번 배너. 태그 `card-<카드ID>-<YYYY-MM>` |
| 주간·월간 리포트 (009) | pg_cron이 UTC 0시(= 한국 9시)에 함수 호출. 주간 = 지난주 월~일, 월간 = 지난달. 기간은 기기(구독)마다 `prefs.tz` 기준(`sendReports`가 가계부·시간대별로 묶어 계산, 내역은 가계부당 한 번 조회). 그 기간 내역 없으면 안 보냄 |
| 변경 기록 (010) | DB 트리거가 기록(앱에서 수정·삭제 불가), 90일 보관. 같은 내용 재저장은 기록 안 함. 되살리기 = 같은 ID로 upsert. 장바구니 담기·빼기는 화면에서 숨김 |
| 내역 댓글 (010) | 온라인 전용, 보낼 목록을 거치지 않음. 내 댓글만 삭제, 수정 없음. 내역을 지워도 댓글은 남아서 되살리면 다시 붙음. 푸시는 쓴 사람 계정의 모든 기기 제외 |
| 즐겨찾기 보기 | `lib/favorites.js` `groupFavorites`(= `lib/members.js` `groupByMember`, 반복 내역과 공용): "누가"(memberId) 기준 묶음, 이 기기 사람(meId) 먼저 → 사람 목록 순 → 공동(없음·지워진 사람). 묶음이 2개 이상일 때만 탭·묶음 이름. 펼치기·탭은 기기별 localStorage `ledger.favView`. 순서 바꾸기는 `moveInGroup`(같은 묶음 안에서만) |
| 반복 내역 보기 | `RecurringManager`가 `groupByMember`로 "누가" 기준 묶음(나 먼저 → 사람 순 → 공동). 사람 목록이 있고 묶음이 2개 이상일 때만 묶음 이름·개수·매달 합계(`monthlyTotals`: 일시정지·끝난 규칙 제외), 이때 줄마다 이름표는 숨김. 새 규칙의 "누가" 기본값 = 이 기기 사람(meId) |
| 구독 제안 → 규칙 | `ruleFromSuggestion`: `last`·`start` = 제안의 `lastYm`(마지막 결제 달). 지난달이면 이번 달 결제일에 기록됨 |
| 반복 다시 시작 | `resumeRule`(lib/recurring): 일시정지 → 다시 시작 때 `last`를 "이번 달 그날이 지났으면 이번 달, 아니면 지난달"로 올려서 멈춘 달을 채우지 않음 |
| 새 내역 → 매달 반복 | `TxForm`의 "🔁 매달 반복"(새 내역만) → `App.addTx`가 `ruleFromTx`(lib/recurring)로 규칙을 만들고 `last`=그 달, 입력한 내역의 ID는 `recurringTxId(규칙ID, 그 달)` → 같은 달 중복 없음. 지난달 날짜면 자동 등록 효과가 빠진 달을 채움. 할부(inst>1)·규칙 100개(`MAX_RECURRING`)면 꺼짐. 규칙엔 카드·태그 없음 |
| 리포트 펼쳐 보기 | `yearReport`의 묶음(categories·byMember·byTag·byCard)마다 `items`(큰 금액 순 지출 내역), 전체 지출 `expenses`(큰 순). `ReportPage`의 `ShareList` 줄을 누르면 `ItemList`(10개씩 더 보기), 내역 → `onOpenTx`(수정 화면) |
| 댓글 쓴 사람 이름 | `author_name`은 클라이언트가 보낸 값이라 믿지 않는다. 화면(`App.commentAuthor`)·앱 안 배너·푸시(push-notify가 `ledger_members.person_id`로 조회) 모두 공유 참여자는 계정에 연결된 사람 이름(없으면 이메일 앞부분/"참여자"), 가계부 주인만 보낸 이름 |
| 서비스 워커 정리 | `syncAssets`: 새 index.html을 받으면 필요한 빌드 파일을 모두 확보한 뒤에만 나머지 `/assets/` 캐시를 지움(sw.js가 안 바뀌어 재설치되지 않으므로 여기서 정리) |
| 보관 목록 안전장치 | `enqueue`·`enqueueMany`는 `isValidOp`로 검사해 틀리면 `invalid_op` 오류(조용히 버리지 않음). 가계부 전환 시 `activeLedger` ref로 이전 가계부의 늦은 `updateServer`·`load` 결과를 무시, 반복 자동 등록은 `loadedFor === userId`일 때만  설정을 못 받은 불러오기(`stRes.error`)는 빈 설정으로 덮지 않고 현재 상태 유지 |
| 화면 테마 | `lib/theme.js`: 기기별 localStorage `ledger.theme`(system·light·dark, 서버에 안 보냄, 잘못된 값은 system). `main.jsx`가 첫 그리기 전에 `<html data-theme>` 적용 + 다른 탭 변경 따라감. CSS는 어두운 색 변수를 `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])`와 `:root[data-theme="dark"]` 두 곳에 같은 값으로 둠(바꿀 때 둘 다). 강조색 위 글자는 `--on-accent`. 설정 메뉴 맨 위 `.theme-row` |
| 말일 결제 밀림 | `findMonthEndSlips`(lib/subscriptions): 진행 중·결제일 28일 이후(`SLIP_MIN_DAY`)·전달 몫 자동 기록됨(`last` ≥ 전달)인 반복 내역과 같은 구독(`sameSubscription`: 메모 같음, 메모 없으면 카테고리 같고 금액 10% 이내)을 이번 달·지난달 1~3일(`SLIP_MAX_DAY`)에 직접 입력(rec-·shop- 아님)했으면 → App이 서버에서 받은 뒤 `pauseForSlip`(active=false, `pausedReason:slip`, `slipTx`=그 내역)으로 저장 + 알림("반복 내역 보기"). 반복 내역 화면에 이유 표시. `resumeRule`은 이유만 지우고 `slipTx`는 남겨 같은 결제로 다시 멈추지 않음, 수정 화면도 둘 다 유지 |
| 결제 문자로 입력 | `lib/payText.js` `parsePayText`: 카드 승인 문자·알림 글에서 금액(누적·누적사용금액·잔액 제외)·날짜(연도 없으면 오늘 기준, 31일 넘게 미래면 작년)·할부·가맹점(시각 뒤 글자 — " / " 등 구분 기호는 건너뜀, 비면 시각 앞을 "/"로 나눈 첫 조각(하나카드 "가맹점/카드/날짜 시각/누적사용금액") → 다음 줄 — 또는 첫 글자 줄)·카드 이름·취소 여부를 읽음. `matchCard`로 등록 카드와 맞추고 `categoryByMemo`(FormData `categoryFor`)로 같은 가맹점에 예전에 쓴 카테고리. **저장은 사람이 직접**(자동 저장 안 함). 입구 ① 새 내역 창 "📋 결제 문자 붙여넣기"(클립보드, 못 읽으면 붙여 넣는 칸) ② 안드로이드 설치 앱 "공유 → 가계부": manifest `share_target`(POST `/share-target`) → sw.js가 글을 캐시 `ledger-share`의 `/__shared-text`에 넣고 `/?share=1`로 리다이렉트 → App이 `takeSharedText`로 읽고 바로 지움. 서버로 보내지 않음. 취소 문자·금액 없는 글은 채우지 않고 안내  ③ 안드로이드 앱(`android/`): `PayNotificationListener`가 결제처럼 보이는 알림(`PayDetector`)만 골라 "기록할까요?" 알림 → `https://주소/#pay=<글>`로 웹앱을 엶 → App `payFromHash`(hashchange도). 앱 1.1.2부터 주소 끝에 카드 알림이 온 시각 `&at=<밀리초>`(글 안의 &는 %26, 7일 넘게 차이 나면 무시 `validPayAt`) → 문자에 날짜·시각이 없으면 그 시각으로(`openFromPayText`·`savePayText`의 `at`). # 뒤는 서버로 안 감. 알림의 "바로 기록" 버튼(사람이 누름) = `OpenPayActivity`(알림 지움) → `#paysave=<글>` → App `savePayText`: 기기 캐시·서버 데이터가 준비된 뒤(`ledger.status` ok/error) `payTxData`(예전 카테고리 → 없으면 첫 지출 카테고리, 등록 카드·할부, 이 기기 사람)로 바로 저장 + 되돌리기, ID는 `payTxId(글)` = `pay-`+해시 → 같은 알림 두 번이면 수정 창. 취소·금액 없음은 저장 안 하고 `openFromPayText` 안내 |
| 저축 목표 (019) | 설정 `goals`(최대 20개, 공유 가계부 공용) `{ id, name(20자), target, base(이미 모은 돈·직접 더한 돈), since, cat?, tag?, due?(YYYY-MM) }`, 검사 `isValidGoals`(outbox). 모은 돈 = `base` + `since` 이후 지출 중 `cat` 카테고리 또는 `tag` 태그(`lib/goals.js` `goalProgress`, 매달 모을 돈 = 남은 돈 ÷ 목표 달까지 남은 달(이번 달 포함)). 가계부 화면 `SavingsGoalsCard`(진행 중·목표 달 가까운 순 3개) → 시트 `GoalManager`(lazy, "모은 돈 더하기" = `base` 증가, 삭제 되돌리기 `withUndo`). 카테고리 이름 변경 시 `cat`도 바꿈. 019 전 DB면 `goals` 작업을 보관하고 019 안내(칸 없음 오류 또는 `save_setting`의 22023) |
| 카드 알림 자동 저장 (020) | 안드로이드 앱이 무작위 연결 키(64자 16진수, `PayLink.newToken`)를 만들어 웹앱을 `#paylink=<키>`로 엶 → App이 키를 주소에서 지우고 시트 `PayDevices`(lazy) 확인 양식(기기 이름·누가) → `create_pay_device`(서버엔 sha256 해시만, 계정당 5대) → 앱이 `ping`으로 확인하면 연결 완료. 결제 알림 → `AutoSaver` → Edge Function `pay-save`(`x-pay-token`, `pay_device_auth`는 service_role 전용·하루 200건, 가계부는 그때 계정의 지금 가계부) → `_shared/payText.js`로 읽고 `payTxId`(웹앱 "바로 기록"과 같은 ID)로 insert, `device_id`=`pay:<기기ID>`, 예전 카테고리·카드·기기의 사람. `exists`면 조용히, `skip`(취소·금액 없음)·429·오류면 "기록할까요?"로, 401이면 연결 지우고 안내, 인터넷 없음은 보관 후 `PayJobService`. 되돌리기 = `undo`(그 기기 `device_id`인 줄만 → 웹앱에서 고친 내역은 안 지움). 서버 함수 주소는 웹앱 빌드가 만드는 `/ledger-config.json`(`vite.config.js`, 공개 `VITE_SUPABASE_URL`만). 변경 기록의 actor 없음 + `pay-` = "카드 알림 자동 저장". 020은 선택(schemaNeed 대상 아님, `PayDevices`가 안내) |
| 게시판 알림 대상 (022) | **쓴 기기만 제외**(댓글은 예전처럼 쓴 계정의 모든 기기 제외). push-notify: `device_id`가 같고 그 구독의 계정이 쓴 사람일 때만 제외(남의 기기 ID로 알림을 막지 못하게). 앱 안 배너: `useBoard` `fromHere`(`isOwn` 또는 `device_id` 같음, 값이 없으면 내 계정 글 전부) |
| 할 일 (023) | 장보기처럼 오프라인 우선: 작업 `todo`·`todoDel`(대상 키 `todo:ID`, `isValidTodo`), 상태 `ledger.todos` `{ title(100자), memo, due, memberId(담당), done, doneAt, createdAt }`. 버전 확인은 017 방식(`base`, 충돌 알림), 트리거는 023이 따로 가짐(`bump_todo_version`, 017 없이도 실행됨). 023 전이면 `todosTable` false → 할 일 화면에만 안내(schemaNeed 대상 아님), 작업은 보관했다가 올림. 실시간은 테이블이 있는 걸 확인한 뒤 **별도 채널**로 구독(없는 테이블을 구독하면 같은 채널이 모두 실패). 완료한 것은 아래 따로, 삭제·완료한 것 지우기는 되돌리기. 변경 기록에 안 들어감. 정렬·마감 표시는 `lib/todos.js` |
| 할 일 보기·반복 (024) | 보기 전체/일/주/월(기기별 localStorage `ledger.todoView`, 주는 월~일, 월 달력은 일요일부터). 보고 있는 날짜가 새 할 일의 마감일. 반복은 **날짜마다 줄을 만들지 않고** `todos.rule`(jsonb, 시작일 = `due`) 하나 + 처리한 날짜만 `todo_checks`(고정 ID `tc-<할 일ID>-<날짜>`, done/skip, 작업 `todoCheck`·`todoCheckDel`, 버전 확인 없이 upsert, 최근 400일만 받음). 날짜 계산은 `lib/todoRepeat.js`. "지금 할 차례"는 오늘까지의 가장 최근 반복일 하나(`pendingDate`) → 안 해도 쌓이지 않음. 횟수까지는 저장할 때 `end`로 바꿈. 다시 시작하거나 날짜 규칙을 고치면 `rule.from`=오늘(지난날이 밀린 것으로 안 보이게). 규칙 줄의 `done`은 안 씀. 할 일을 지워도 기록은 남겨 되돌리면 이어지고, 30일 지나면 DB 트리거가 가끔 정리. 024 전이면 `repeatReady` false → 반복이 있을 때만 화면에 안내, 작업은 보관(보통 할 일은 rule 칸을 빼고 저장). 실시간은 별도 채널 |
| 할 일 알림 (026) | `_shared/todoNote.js` `buildTodoNote`(앱·함수 공용): 오늘까지·지난 할 일을 하나로. 앱: 하루 한 번(`alertSeen` 태그 `todo-<날짜>`), 서버 데이터를 받은 뒤. 푸시: cron `ledger-todo` 매시 → `{ type: 'TODO' }` → 지금이 `prefs.todoHour`(기기 시간대, 처음 8시)인 기기만. `prefs.todoMe`(이 기기 사람, App이 자동으로 맞춤)가 있으면 내 것과 공동만. 종류 `todo`, 반복 날짜 계산은 `_shared/todoRepeat.js`(`src/lib/todoRepeat.js`가 다시 내보냄). 기록을 못 받으면 보내지 않음 |
| 할 일 추가 설정 (027·028) | `todos.opts`(jsonb, `isValidTodoOpts`) `{ goal, at, before, turn, ex, by }`. **목표** `goal` week/month: `due` = 그 주 일요일/말일(`goalEnd`), 반복과 함께 못 씀. **끝낸 날부터** `rule.after`: `due` 가 곧 다음 차례, 완료·건너뛰기 = 오늘 날짜로 기록 + `rolled`(`rule.prev` 로 되돌리기 `unrolled`). **번갈아** `turn`: 차례 번호(`occIndex`, 시작일·`from` 부터)로 정함, after 는 `turn[0]`·완료 때 돌림, 다시 셀 때 `keepTurn`. **이번 것만** `ex[원래 날짜]`(20개): 기록 ID는 늘 원래 날짜(`occ`), 화면 날짜는 `due`. 날짜·내용은 `occurrencesOn`·`occView`·`pending` 으로 읽기(`isOn` 은 규칙만). 담당 필터는 할 일이 아니라 **줄**마다. **달성률** `achievement`(오늘 전 + 끝낸 것). **시각 알림** `_shared/todoAlarm.js` `dueAlarms`(15분까지 늦게): cron 5분 → `TODO_AT` → `todo_push_log` 에 먼저 적어 한 번만. 앱은 30초마다(`alertSeen` `at:<key>`). **담당 알림** `newAssignees`(`opts.by` = 저장한 사람은 제외): DB 트리거 `notify_todo_assign` → `TODO_ASSIGN`, `prefs.todoMe` 가 그 사람인 기기만. 복원(`ledger.skip_log`)은 알리지 않음. 027 전이면 `by` 만 있는 것은 빼고 저장(`needsOpts`), 나머지는 보관 |
| 할 일과 가계부 (025) | 납부일 함께 보기: `lib/todoMoney.js`(카드 청구일, 오늘 이후·아직 기록 전인 반복 지출), 일·주·월 보기에 보기만, 개수에 안 들어감, 기기별 `ledger.todoMoney`. 완료하면 기록: `todos.pay` `{ amount(0=그때 입력), category, cardId? }` → 완료를 먼저 저장한 뒤 채워진 지출창(저장은 사람이), 내역 ID 고정 `payTxIdOf` = `todo-<할 일ID>[-<날짜>]` → 이미 있으면 다시 열지 않음. 없는 칸(rule·pay)은 `todoMiss`로 하나씩 빼고 다시 보냄 |
| 게시판 (021) | 온라인 전용(보낼 목록 안 거침, 백업·변경 기록 제외). `useBoard`: 글 전체는 게시판을 열었을 때만 `fetchAll`, 그 밖엔 테이블이 있는지 한 줄만 조회해 있으면 실시간 구독(021 전이면 구독 안 함). 서버 저장 뒤 화면 반영 → 실패하면 쓴 글이 입력칸에 남음, ID는 클라이언트가 만들어 다시 눌러도 하나(23505면 update). 글·의견 수정·삭제는 쓴 사람만(RLS `author = auth.uid()`), 고칠 수 있는 칸은 title·body만(칸 권한), 시각은 트리거 `board_stamp`. 주제 삭제 시 의견도 삭제(FK cascade, `(post_id, user_id)`로 같은 가계부만). 쓴 사람 이름은 댓글과 같음(`App.commentAuthor`, push-notify `AUTHORED`). 실시간 UPDATE는 바뀌지 않은 긴 칸이 null로 올 수 있어 `upsertRow`가 값 있는 칸만 덮어씀. 알림 종류 `board`(앱 안 배너 + 웹훅 `board_posts`·`board_comments`를 추가하면 푸시), 누르면 `/#board/<글ID>`. 선택 업데이트(schemaNeed 대상 아님, `BoardPage`가 안내). 게시판에선 FAB 없음(목록 위 "새 주제") |
| 내역 시각 (029) | 날짜(`date`)는 그대로 두고 시각만 따로 `tx_time`(time(0), 앱은 `time` 'HH:MM:SS' 또는 null, 검사 `isTimeStr`). 새 내역 입력 창은 지금 시각이 1초마다 흘러가다가 사람이 고치면 멈춤, 안 고쳤으면 저장하는 순간의 시각(`clockTime`). 수정 창은 그 내역 시각(지우면 null). 결제 문자는 `parsePayText` `time`(14:23 → 14:23:00), 없으면 저장하는 시각(`payTxData` `nowTime`, pay-save는 알림 시각·기기 시간대). 즐겨찾기 바로 저장·장보기 결제는 지금 시각, **반복 내역은 시각 없음**(기기마다 같은 내용이어야 함). 목록은 시:분(`.tx-time`), 같은 날은 시각 늦은 순 → 시각 없는 것 → 입력 순. CSV는 시각이 하나라도 있으면 "시각" 열. 029 전 DB면 `timeColRef` false로 시각만 빼고 저장 + 029 안내(schemaNeed 대상), pay-save도 칸 없음 오류면 빼고 다시. 029가 예전 내역을 입력한 순간(`created_at`, 한국 시간)으로 채움(변경 기록·버전 트리거를 잠시 끄고) |
| 안드로이드 전용 앱 | `android-native/` 코틀린 앱은 기존 앱(`android/`)과 **별도**로 단계별 개발(1 보기 → 2 입력 → 3 즐겨찾기·장보기·반복 → 4 나머지 → 5 푸시). 빌드는 둘: `live`(실제 가계부, `ledger.properties`)와 `dev`(테스트 DB, `ledger-dev.properties`, 노란 띠). 웹앱은 `npm run dev:testdb`로 테스트 DB 연결. 데이터를 바꾸는 기능은 테스트 DB에서 먼저 확인. 지금은 1단계: 가계부 데이터는 읽기만, 없는 기능은 웹앱 주소로 엶. 요약·예산·카테고리·내역 목록의 계산·문구를 웹에서 바꾸면 `core/Rules.kt`도 같이 고친다(`npm run test:native`가 알려 줌). 서버 통신은 `data/Backend` 한곳. 목록 설정(반복·즐겨찾기 등)을 저장하게 되면 모르는 칸을 지우지 않고 돌려보낼 것 |
| 구독 자동 발견 | 3달 이상 연속, 한 달 1회, 금액 차 10% 이내, 날짜 차 6일 이내, 마지막이 이번 달·지난달. 등록하면 `last`=마지막 결제 달(`ruleFromSuggestion`), 안내 문구는 `suggestionStartText`(이번 달 몫이 바로 기록되는지). 무시 목록은 공유 설정(`dismissed_subs`) |

### 4.4 전체 백업·복원
- 백업 파일(JSON, `format: 'ledger-backup'`, `version: 4` — 2에서 할 일 `todos`·`todoChecks`, 3에서 할 일 `opts`, 4에서 내역 `time` 추가, 1~3도 읽음. 시각 없는 예전 백업은 시각을 비교하지 않고, 복원해도 새 줄은 입력한 순간·덮어쓰기는 지금 시각 유지. 027 전 DB에 opts 가 있는 백업을 복원하면 할 일만 빼고 `need027`)은 이 기기 화면 기준(보관 목록 반영) 내역·장보기·할 일·설정 전체. 할 일은 맨 뒤에 `restore_todos`(025)로 300건씩, 025 전이면 나머지를 복원한 뒤 `need025` 안내. 계정 ID는 넣지 않고 가계부 ID만. 댓글·게시판·변경 기록은 제외. 형식을 바꾸면 `version`을 올리고 `parseBackup`이 예전 버전도 읽게 한다.
- 복원 파일은 신뢰하지 않는다: `parseBackup`이 줄마다 `isValidTx`/`isValidItem`/`SETTINGS[k].valid`로 검사하고 알려진 칸만 남긴다.
- 내역·장보기는 보관 목록을 거치지 않고 `restoreBackup`이 `restore_backup` RPC로 300건씩 보낸다(온라인 전용, 다시 눌러도 같은 결과). 설정은 보관 목록으로.
- "빠진 것만"(기본)은 없는 ID만 추가, 설정은 빠진 항목만 더함(예산은 0일 때만). "덮어쓰기"는 내용이 다른 줄·설정을 백업 값으로.
- 다른 가계부의 백업이면 `rb-` + 해시로 새 ID를 만든다(같은 파일을 두 번 넣어도 같은 ID → 중복 없음). 장보기의 `txId`도 같이 바꾼다.
- 내역 20건 이상인데 이 기기에서 30일 넘게 백업을 안 받았으면 메뉴에 "백업 권장"(`backupDue`, localStorage `ledger.lastBackup.<가계부ID>`).

### 4.5 첫 화면 속도
- 가계부 요약 화면에 쓰이는 것만 처음에 받고, 나머지 화면(내역 목록, 장보기, 리포트, 설정 시트들, 로그인 화면)은 `lib/lazyScreens.js`의 `Lazy`로 필요할 때 불러온다. 새 화면을 추가하면 이 목록에 넣고, **App 등 첫 화면 모듈에서 직접 import하지 않는다**(직접 import하면 분할이 깨짐). 시트 안은 `Sheet`가, 페이지는 `ScreenBoundary key={page}`가 감싼다.
- 첫 화면 모듈이 상수만 필요하면 상수를 lib으로 옮긴다 (예: `lib/searchFilters.js`).
- 웹폰트는 `main.jsx`에서 첫 그리기 뒤에 불러온다(그 전엔 시스템 글꼴). `vite.config.js`에서 react·supabase를 별도 파일로 묶어 앱만 바뀌면 그 파일은 다시 받지 않게 한다.
- 서비스워커 캐시 구조를 바꾸면 `sw.js`의 `VERSION`을 올린다 (현재 v2).

## 6. DB 업데이트 파일

| 파일 | 내용 | 필요 조건 |
|---|---|---|
| 002_hardening | 값 범위 제한 | schema.sql |
| 003_members | `member_id`, `settings.members` | 002 |
| 004_features | 반복 내역, 카테고리, 카테고리 예산 | 003 |
| 005_shopping | `shopping_items` + RLS + 실시간 | 004 |
| 006_tags_cards | 태그, 카드, 할부, `settings.cards` | 005 |
| 007_notifications | `device_id`, `push_subscriptions` | 006 |
| 008_sharing_favorites | 공유(참여자·초대·RLS 변경·함수), `favorites`, 푸시 구독 `account_id` | 007 |
| 009_report_schedule | 리포트 예약 (선택, 프로젝트ID·비밀 값을 채워서 실행) | 008, 함수 배포 |
| 030_table_grants | 테이블 접근 권한(GRANT). **2026-05-30 이후 만든 Supabase 프로젝트는 새 테이블에 권한을 자동으로 주지 않음** → 로그인해도 42501. 새 프로젝트만 필요(예전 프로젝트엔 이미 있음, schemaNeed 대상 아님). 앞으로 새 테이블을 만들 때는 그 파일에서 `authenticated`·`service_role`에 직접 grant 할 것 | 010 |
| 029_tx_time | 내역 시각 `transactions.tx_time`(time(0)) + 예전 내역을 `created_at`(한국 시간)으로 채움(변경 기록·버전 트리거 잠시 끔) + `restore_backup`에 `tx_time` 추가 | 014·017 |
| 028_todo_alarm_schedule | 시각 푸시 예약(선택) `send_todo_alarms()` + cron `ledger-todo-at` 5분(알릴 만한 할 일과 푸시 기기가 있을 때만 호출), 담당 푸시 트리거. schema.sql 에는 넣지 않음 | 009·027, 함수 재배포 |
| 027_todo_options | `todos.opts`, `todo_push_log`(service_role 전용), `restore_todos` 에 opts 추가(025를 다시 실행하면 027도 다시 실행해야 함). 선택(schemaNeed 대상 아님, `TodoPage`가 안내) | 025 |
| 026_todo_push_schedule | 할 일 아침 푸시 예약 (선택) `send_todo_push()` + cron `ledger-todo` 매시. 018처럼 009의 Vault 값을 씀, schema.sql 에는 넣지 않음 | 009·023, 함수 재배포 |
| 025_todo_pay_backup | `todos.pay`(완료하면 가계부 기록), `restore_todos(p_todos, p_checks, p_overwrite)`(security invoker, 1000건 한도). 선택(schemaNeed 대상 아님) | 024 |
| 024_todo_repeat | 반복 할 일: `todos.rule`, `todo_checks` + RLS + 정리 트리거 + 실시간. 선택(schemaNeed 대상 아님, `TodoPage`가 안내) | 023 |
| 023_todos | 할 일 `todos`(제목 100·메모 200자) + RLS(`current_ledger()`) + 자체 버전 트리거 + 실시간. 선택(schemaNeed 대상 아님, `TodoPage`가 안내) | 008 |
| 022_board_device | 게시판 글·의견의 쓴 기기 `device_id`(쓴 뒤 못 바꿈). 알림에서 쓴 기기만 빼기. 선택(schemaNeed 대상 아님): 앱은 칸이 없으면 빼고 저장, 함수는 값이 없으면 쓴 계정의 모든 기기 제외 | 021 |
| 021_board | 게시판 `board_posts`(제목 60·내용 2000자)·`board_comments`(500자) + RLS(읽기·쓰기 = `current_ledger()`, 수정·삭제 = 쓴 사람) + 칸 권한 + `board_stamp` 트리거 + 실시간. 선택(schemaNeed 대상 아님) | 008 |
| 020_pay_devices | 카드 알림 자동 저장 연결 기기 `pay_devices`(앱 직접 접근 금지, 키는 해시만) + `create_pay_device`·`list_pay_devices`·`delete_pay_device`(authenticated) · `pay_device_auth`(service_role 전용, 하루 한도) | 008 |
| 019_savings_goals | 저축 목표 `settings.goals`(배열 20개, 16KB) + 017의 `bump_settings_ver`·`save_setting` 칸 목록에 `goals` 추가 | 017 |
| 018_card_due_schedule | 카드 결제일 알림 예약 (선택) `send_card_due_push()` + cron `ledger-card-due` 매일 UTC 0시. 009의 Vault 값(`push_notify_url`·`push_webhook_secret`)을 씀, 없으면 안내 오류. 009처럼 schema.sql 에는 넣지 않음, 앱은 이 파일 없이도 동작(schemaNeed 대상 아님) | 009, 함수 재배포 |
| 010_history_comments | `activity_log` 트리거, `tx_comments`, `dismissed_subs` | 008 |
| 011_memo_200 | 메모 200자, 반복·즐겨찾기 설정 크기 한도 상향 (예전 설치마다 다른 제약 이름을 정의로 찾아 교체) | 008 |
| 017_versions | 동시에 고칠 때 덮어쓰기 방지. `transactions`·`shopping_items.version`(트리거 `bump_version`: 내용이 바뀔 때만 +1, 앱이 못 바꿈, `rename_category` 안의 카테고리만 변경은 그대로), `settings.ver` 칸별 버전(트리거 `bump_settings_ver`), `save_setting(col, value, base)`(security invoker, 다르면 `LV409 version_conflict`). `log_activity`는 `version` 제외. 앱: 작업에 `base`(본 버전, `withBase`) → 내역·물품은 `insert`(base null)/`update…eq(version)`/`delete…eq(version)`, 설정은 `save_setting`. 0줄·23505·LV409면 서버 줄을 다시 읽어 내용이 같으면 성공(응답 유실), 다르면 충돌 → 작업을 빼고 다시 불러온 뒤 `onConflict`(App 알림 "내 것으로 저장"·"다시 살리기"·"그래도 지우기" → `retryConflict`). 자동 작업(반복 내역 기록)은 `soft`로 조용히 뺌. 설정 칸 충돌은 `op.prev`(바꾸기 전 본 값)로 3방향 자동 합치기(`lib/merge.js`: id 목록은 항목·칸별, 문자열 목록은 집합, 객체는 키별) 후 성공하면 합친 값을 다시 `save_setting`. 버전 표는 서버 상태 `_ver`(캐시에도 보관). 017 전이면 예전처럼 upsert | 016 |
| 016_delete_account | `delete_account()` 회원 탈퇴(security definer, `auth.users`에서 본인 삭제 → cascade). 내 가계부에 다른 참여자가 있으면 `ledger_has_members`로 거절. `tx_comments.author`는 cascade, `activity_log.actor`는 set null | 008 |
| 015_recurring_100 | 반복 내역 최대 100개(가계부 하나당). 반복 내역 검사 제약을 정의로 찾아 교체. 015 전 DB에 51개 이상을 보내면 앱이 `recurring` 작업을 보관하고 015 안내(`recurBlockedRef`). 011도 100으로 맞춰 다시 실행해도 안전 | 011 |
| 014_restore_backup | `restore_backup(p_tx, p_items, p_overwrite)` 백업 복원(security invoker, 1000건 한도, 앱은 300건씩). 가계부 ID는 항상 `current_ledger()`. 새로 넣는 줄은 `ledger.skip_log='restore'`로 기록 생략, 덮어쓰기(UPDATE)는 기록. 넣는 줄의 `device_id`는 비어 있어 푸시 함수가 알리지 않음 | 013 |
| 013_rename_category | `rename_category(type, from, to)` 이름 일괄 변경(security invoker, 바뀐 건수 반환). 그 안에서만 `ledger.skip_log`를 켜서 `log_activity`가 카테고리만 바뀐 줄을 기록하지 않음 | 010 |
| 012_push_endpoint_hosts | 푸시 주소를 실제 푸시 서비스(FCM·모질라·WNS·애플)로만 제한 `is_push_endpoint`. 앱(`push.js`)·Edge Function도 같은 규칙(`isPushEndpoint`, `_shared/notifyMessage.js`). 앱은 012 없이도 동작 | 007 |

대기 서버: 새 SQL 파일은 대기 서버에도 실행해야 한다(안 하면 `standby-sync.sh`가 없는 테이블·칸을 알리고 멈춤). **알림 예약(009·018·026·028)과 웹훅은 대기 서버에 평소엔 넣지 않는다**(복사된 푸시 구독으로 알림이 두 번 감). 복사는 `session_replication_role=replica`로 트리거를 끄고 한 트랜잭션에서 비우고 채우며, 지난 복사 뒤 대기 서버 `activity_log`에 새 줄이 있거나 `activate` 상태면 멈춘다. 새 테이블은 public이면 자동으로 복사된다. `net.http_post`를 부르는 새 예약·트리거를 만들면 `docs/standby-server.md`의 켜기·끄기 목록에 추가한다.

규칙: 새 파일은 **여러 번 실행해도 안전하게**(`if not exists`, `drop … if exists` 후 생성), 끝에 `notify pgrst, 'reload schema';`, 같은 내용을 `schema.sql` 끝에도 붙인다.

## 7. 테스트

자세한 내용: `tests/README.md`. 패키지 업데이트는 Dependabot(`.github/dependabot.yml`)이 매주 minor·patch 를 PR 하나로 올린다. 메이저는 자동 PR을 막아 두었으니, 올릴 때는 함께 쓰는 패키지(예: vite ↔ @vitejs/plugin-react)를 같이 올리고 전체 테스트를 돌린다. 실제 Supabase·비밀 키는 쓰지 않는다. GitHub Actions(`.github/workflows/test.yml`)가 push·PR마다 실행한다.

- `tests/unit`: 순수 함수.
- `tests/edge`: Edge Function을 esbuild로 묶어 Node에서 가짜 web-push·DB로 실행.
- `tests/e2e`: `src/`를 esbuild로 묶되 `@supabase/supabase-js`만 `fake-supabase.js`로 바꾼 앱을 Playwright(크로미움)로 조작. 화면 구성, 메모·링크·자정, 오프라인·재전송·중복 방지, 카테고리 이름 변경, 011 전 DB 보관, 공유 참여, 댓글, 게시판, 할 일, 변경 기록·되살리기, 서비스 워커 오프라인.
- `tests/sql`: 테스트마다 빈 DB에 `supabase-shim.sql`(역할, `auth.uid()`, Vault·pg_cron·pg_net 흉내) → `schema.sql` → 테스트. 보안·공유·기록·되살리기·메모 200·011 업그레이드·푸시 주소 제한(012)·이름 일괄 변경(013)·백업 복원(014)·반복 100개(015)·회원 탈퇴(016)·버전 확인(017)·리포트 예약·카드 결제일 예약(018)·저축 목표(019)·자동 저장 연결 기기(020)·게시판(021·022)·할 일(023·024·025·026)·내역 시각(029).
- 바꿀 때 같이 고칠 것: 새 DB 칸·테이블 → `fake-supabase.js`의 `MISSING`/`tableMissing`와 SQL 테스트. 화면 문구·클래스 이름 → e2e 선택자. 새 마이그레이션 → `run.mjs`의 `SUITES`.
- **아직 실제 Supabase 클라우드 위에서의 통합 점검은 자동화하지 않았다.** 크게 바꾼 뒤에는 `docs/integration-checklist.md`(계정 두 개·기기 두 대로 공유·댓글·푸시·오프라인 입력 등)를 직접 확인하길 권한다. 새 기능을 만들면 이 체크리스트에도 확인 항목을 추가한다.

## 서버에서 여러 줄 읽기 (필수)

Supabase(PostgREST)는 한 번에 최대 1,000줄만 돌려주고 오류를 내지 않는다. 개수가 정해지지 않은 목록(내역·장보기·댓글 등)은 반드시 `lib/fetchAll.js`의 `fetchAll(() => supabase.from(...).select(...).eq(...))`로 읽는다(ID 순 1,000줄씩). 변경 기록처럼 화면에서 쪽 단위로 보는 것은 `limit` + 커서로.

## 카테고리 이름을 저장하는 곳 (이름 변경 시 함께 바꿔야 함)

내역(`renameCat` → 서버 일괄), 반복 내역, 카테고리별 예산, 즐겨찾기, 저축 목표(`cat`), 장보기 물품, 할 일(`pay.category`), 아직 못 보낸 내역(새 이름으로 고쳐 이름 변경 작업 **뒤로** 옮김 — 앞에 두면 맞바꾸기 때 다시 바뀜). 카테고리 이름을 저장하는 새 기능을 만들면 `useLedger.saveCategories`에 추가한다.

## 개인정보 처리방침 (필수)

새로 수집·저장하는 개인정보(새 칸·새 테이블·기기에 저장하는 값)나 새 외부 서비스(API·글꼴·분석 도구 등)를 추가하면 `src/components/PrivacyPolicy.jsx`의 해당 표를 고치고 `src/lib/privacy.js`의 `PRIVACY_EFFECTIVE`(시행일)를 바꾼다. 운영자 연락처·이름·데이터 지역은 환경 변수(`VITE_PRIVACY_CONTACT`, `VITE_OPERATOR_NAME`, `VITE_DATA_REGION`)로만 넣고 코드에 적지 않는다. 회원가입에 필수 동의 체크박스는 두지 않는다(계약 이행에 필요한 정보만 처리).

## 변경 내역 기록 (필수)

코드·DB·설정을 바꾸면 **README.md 맨 아래 "## 변경 내역"의 맨 위에** 그날 날짜(`### YYYY-MM-DD`, 한국 시간) 항목을 추가하거나, 같은 날짜가 있으면 그 아래에 이어 쓴다.
- 한 줄에 하나씩, 사용자가 알아듣는 말로: `**추가**` / `**변경**` / `**수정**`(버그) / `**보안**` / `**개선**` / `**문서**` 중 하나로 시작.
- 사용자가 따로 해야 할 일이 있으면 마지막 줄에 `**할 일**`: 실행할 SQL 파일 번호, 함수 재배포, 환경 변수·웹훅 설정 등. 없으면 생략(push만 하면 됨).
- 내부 리팩터링·테스트만 바뀐 것은 적지 않아도 되지만, 동작이 바뀌면 적는다.

## 8. 하지 말 것

- 서버 응답을 기다린 뒤에야 화면을 바꾸는 저장 방식으로 바꾸지 않기 (오프라인 우선 깨짐)
- 서버가 ID를 만들게 바꾸지 않기 (재전송 시 중복 생김)
- 기존 업데이트 SQL 파일의 의미를 바꾸지 않기. 바꿀 일이 있으면 새 번호 파일을 추가
- RLS를 `user_id = auth.uid()`로 되돌리지 않기 (공유 가계부가 깨짐)
- 비밀 값(service_role, VAPID 비밀키, 웹훅 비밀 값)을 코드나 `VITE_` 변수에 넣지 않기

## 9. 다음 후보 (사용자와 논의된 것)

정산하기, 장보기 리마인더, 연말정산 도우미, CSV 가져오기, 앱 잠금(PIN), 실제 Supabase 통합 점검.

백엔드를 스프링 부트로 옮기는 계획(초안, 아직 시작 전): `docs/spring-boot-migration-plan.md`.

안드로이드: 자동 저장의 "저장했어요" 알림을 앱 아이콘 숫자에 세지 않고 하루쯤 뒤 저절로 사라지게 하기 (제안만 함, 사용자가 아직 요청하지 않음).

## 10. 작업 방식

- 커밋·푸시·PR·머지·릴리스는 **사용자가 요청할 때만**. 한 번의 허락을 다음 작업에 이어 쓰지 않는다. PR 자동 수정(Auto-fix)은 권하지 않는다.
- `supabase/.temp/cli-latest`는 Supabase CLI가 저절로 바꾸는 파일 → 커밋하지 않는다.
- 저장소는 **공개**. 서명 키(`*.jks`)와 `android/keystore.properties`는 커밋하지도, 내용을 읽지도 않는다. 사용자가 다른 컴퓨터로 옮길 파일은 이 두 개뿐(나머지는 GitHub에서 받음, `android/local.properties`·`node_modules`는 컴퓨터마다 새로 생김).
- 확인한 것과 못 한 것(실제 휴대폰, SQL 테스트 등)을 나눠서 알린다.
- 동시에 두 작업을 하면 폴더·브랜치와 DB 업데이트 번호가 겹치지 않게 나눈다.
- 안드로이드 릴리스 순서: `versionCode`·`versionName` 올리기 → 커밋·푸시 → `scripts/release-android.ps1` → 올라간 APK의 버전·서명 지문 확인. **푸시를 먼저** 해야 한다(APK는 이 컴퓨터의 파일로 만들고, 태그는 GitHub에 있는 현재 브랜치의 마지막 커밋에 붙음).
- 릴리스 스크립트는 기본 설명으로 올린다 → 새 기능·업데이트 후 할 일·자동 저장 안내는 `gh release edit <태그> --notes-file <파일>`로 따로 넣는다.

### 개발 컴퓨터(Windows)에서 막힐 때

- PowerShell에서 node를 못 찾으면: `$env:Path = "$env:ProgramFiles\nodejs;$env:Path"`. gh는 `& "$env:ProgramFiles\GitHub CLI\gh.exe"`.
- git이 github.com 주소를 못 찾으면(DNS): 공용 DNS(예: Cloudflare DNS over HTTPS)에서 github.com의 IP를 받아 `git -c "http.curloptResolve=github.com:443:<IP>" push`. 인증서 검사는 끄지 않는다.
- PowerShell의 .NET 파일 함수(`[IO.File]` 등)는 현재 폴더가 다를 수 있어 절대 경로를 쓴다.
- SQL 테스트는 로컬에 Postgres가 없으면 실행할 수 없다 → GitHub Actions 결과로 확인.

## 11. 알려진 문제와 남은 확인 (2026-11-30 기준, 해결되면 지우기)

- **알림 두 번**: 자동 저장하면 "저장했어요" 알림과 새 내역 푸시가 같은 휴대폰에 함께 올 수 있음(내역의 `device_id`는 `pay:<기기ID>`, 푸시 구독의 `device_id`는 웹앱 것이라 같은 기기로 못 알아봄). 아직 고치지 않음.
- **푸시를 결제로 읽음**: 앱 1.1.0 이하에서는 크롬 이름으로 온 카드 결제일 푸시를 결제 알림으로 읽을 수 있음. 1.1.1은 앱 자신의 알림이라 읽지 않지만, 알림 위임이 안 되어 브라우저 이름으로 오면 남아 있음.
- **휴대폰에서 아직 확인하지 못함**: 실제 카드 결제의 자동 저장, 1.1.1 푸시가 "가계부" 이름으로 오는지, 게시판 푸시. 카드 알림 설정의 "테스트 알림 보내기"는 자동 저장을 거치지 않고, 알림 설정의 "테스트 알림"은 서버 발송을 거치지 않으므로 이것들로는 확인되지 않는다. 절차는 `docs/integration-checklist.md`.

## 2026-11-24 추가
- `hooks/useAppUpdate.js`: 서버 `/`(index.html)를 `x-update-check` 헤더로 받아 메인 빌드 파일(`/assets/...`) 이름을 지금 문서와 비교 → 다르면 `.update-bar`. 화면 복귀(5분 간격 제한)·30분마다·시작 1분 뒤. 개발 서버(빌드 파일 없음)에선 꺼짐
- 장보기 결제: `PurchaseConfirm` 결제 카드 칩 → `planPurchase(opts.cardId)` → 내역 `cardId`, `inst: 1`. 마지막 카드 `localStorage['ledger.shopCard']`
- 반복 규칙 선택 칸 `cardId`(지출만, 일시불)·`tags` (`isValidRecurring`). `planRecurring`이 내역에 넣음, `ruleFromTx`·`ruleFromSuggestion`이 이어감. DB 변경 없음(설정 jsonb)
- 시트 입력 보호: `<Sheet guard>`(입력 양식 시트). 입력이 생긴 `form`을 기억 → 바깥·Esc·✕·뒤로 가기(`sheetGuard.blocked`, App popstate)면 `.leave-ask` 확인. submit하면 그 양식은 빠지고(제출 뒤 양식의 `.err`에 검사 오류가 보이면 다시 입력 중), 취소로 양식이 사라지면(isConnected) 입력 중 아님
- 목록 설정 삭제 되돌리기: `onSave(list, msg, { item, index })` → App `withUndo(kind)`가 알림에 되돌리기(최신 목록의 원래 자리에 다시 넣음). 반복 내역·즐겨찾기
- 예산 카드 `planned`: `upcomingThisMonth(rules, today)`(이번 달 남은 날의 활성 반복 지출) 합계를 미리 뺌. 카테고리별 예산은 카테고리별 합계
- '공동' 묶음 즐겨찾기(사람 없음·지운 사람)는 공동(null)으로 기록. 장보기 빠른 추가는 같은 이름(normalizeName)의 살 것이 있으면 수량 +1
- 실시간: Supabase 삭제(DELETE) 이벤트는 기본 키만 실려 `user_id=eq` 필터 구독에 오지 않음 → transactions·shopping_items·tx_comments는 DELETE만 필터 없이 따로 구독하고, 내 가계부에 있는 id일 때만 반영 (가짜 서버 `__rt`도 같은 규칙)
- `.github/workflows/keepalive.yml`: Supabase 무료 일시정지 방지. 3일마다 anon 키로 `/rest/v1/transactions?select=id&limit=1` 조회(RLS로 빈 결과, 200이면 성공). Secrets `SUPABASE_URL`·`SUPABASE_ANON_KEY`. service_role 키 금지
- `.github/workflows/healthcheck.yml` + `scripts/healthcheck.sh`: 매시 앱 `/`(`id="root"`)·REST(200 또는 42501)·`/auth/v1/health`·함수 GET(405/401 정상, 404는 경고) 확인. 처음 실패하면 `service-down` 라벨 이슈를 열고 작업 실패(메일), 계속되면 본문만 고침(알림 없음), 복구되면 닫음. 공개 저장소라 출력·이슈에 주소·키를 쓰지 않는다. 새 Edge Function을 추가하면 `healthcheck.sh`의 함수 목록에도 넣는다
