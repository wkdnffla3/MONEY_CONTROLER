# server/ — 스프링 부트 서버 (0단계 시험판)

`docs/spring-boot-migration-plan.md` 5장 "0단계 시험"을 위해 만든 **시제품**이에요. 운영 앱·Supabase·안드로이드와는 아직 연결되지 않아요.

## 실행

Java 21이 없어도 됩니다. Gradle이 처음 한 번 받아 써요(`settings.gradle`의 foojay). Gradle 자체를 실행할 Java(17 이상)만 있으면 돼요.

```powershell
cd server
$env:JAVA_HOME = "$env:USERPROFILE\Android\jdk17"   # 이 PC 기준
.\gradlew.bat test                 # 서버 테스트 (Postgres 16 자동으로 띄움)
.\gradlew.bat test -Pe2e           # + 브라우저 테스트 하나를 스프링 상대로 (node, npm 패키지, Playwright 크로미움 필요)
node src/test/js/make-golden.mjs   # _shared/*.js 를 고친 뒤 골든 파일 다시 만들기 (저장소 루트에서도 됨)
```

테스트용 Postgres: Docker가 있으면 **Testcontainers**(`postgres:16-alpine`), 없으면 **내장 Postgres 16**(zonky)을 써요. 둘 다 `tests/sql/supabase-shim.sql` → `supabase/schema.sql`을 그대로 올려요(복사본 없음).

## 들어 있는 것

| 파일 | 하는 일 |
|---|---|
| `db/RlsJdbc.java` | DB로 가는 유일한 길. 트랜잭션 안에서만 `set_config('request.jwt.claim.sub', uid, true)` + `set local role authenticated` |
| `db/DbRoleGuard.java` | 접속 계정이 슈퍼유저·BYPASSRLS·테이블 주인·INHERIT이면 서버가 뜨지 않음 |
| `api/TransactionsController.java` | `GET /api/transactions?select=&order=id.asc&offset=&limit=` (PostgREST와 같은 뜻, 최대 1,000줄, 없는 칸은 42703) |
| `api/PgErrorAdvice.java` | DB 오류를 Postgres 코드 그대로 `{code, message, details, hint}`로 |
| `auth/CurrentUser.java` | **시험용** 사용자 확인(`Bearer poc:<UUID>`, 기본 꺼짐). 진짜 로그인 확인은 2단계 |
| `js/SharedJs.java` | GraalJS로 `supabase/functions/_shared/payText.js`·`notifyMessage.js`를 그대로 실행 |
| `realtime/PgChangeListener.java` | LISTEN/NOTIFY 최소 예제: 가계부별 구독자에게만 전달 |
| `../src/lib/backend.js` | 화면 쪽 어댑터 시제품(내역 읽기만 스프링으로, 나머지는 Supabase로). 아직 앱에서 쓰지 않음 |

## 접속 계정 (운영에 붙일 때)

스프링은 **테이블 주인이 아닌** 계정으로 접속해야 해요. 테스트가 쓰는 설정과 같아요.

```sql
create role ledger_api login noinherit password '…';   -- 비밀번호는 환경 변수로만
grant authenticated to ledger_api;
```

환경 변수: `LEDGER_DB_URL`, `LEDGER_DB_USER`(기본 `ledger_api`), `LEDGER_DB_PASSWORD`, `LEDGER_DB_POOL`.
