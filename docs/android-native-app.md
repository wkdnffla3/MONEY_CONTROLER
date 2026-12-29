# 안드로이드 전용 앱 (코틀린)

`android-native/`는 **웹앱을 불러오지 않고 자기 화면을 가진** 새 안드로이드 앱이에요. 기존 앱(`android/`, [안내](android-app.md))과는 **별도로** 개발해요.

| | 기존 앱 `android/` | 전용 앱 `android-native/` |
|---|---|---|
| 화면 | 웹앱을 크롬으로 엶 | 코틀린(Jetpack Compose) |
| 앱 ID | `app.moneyc.ledger` | `app.moneyc.ledger.kt` / 테스트 DB용 `app.moneyc.ledger.kt.dev` (나란히 설치됨) |
| 이름 | 가계부 | 가계부 시험 / 가계부 테스트DB |
| 카드 알림·푸시 | 있음 | 아직 없음 |

## 단계

1. **보기 (0.1.0, 지금)**: 로그인, 홈(요약·예산·카테고리), 내역 목록·이 달 검색·자세히, 인터넷 없을 때 마지막 내용. **가계부 데이터는 읽기만 해요**
2. 입력: 내역 추가·수정·삭제, 오프라인 보낼 목록, 카드 알림
3. 즐겨찾기, 장보기, 반복 내역
4. 할 일, 리포트, 게시판, 설정
5. 푸시(FCM)

아직 없는 기능은 "웹앱에서 …" 버튼이 기존 앱(없으면 브라우저)으로 열어요. 반복 내역의 자동 기록은 3단계 전까지 웹앱을 열어야 돼요.

## 빌드

Java 17·Android SDK는 기존 앱과 같은 것을 써요(최소 안드로이드 8.0). 저장소 폴더의 PowerShell에서:

```powershell
node scripts/native-config.mjs
```
배포된 웹앱에 공개돼 있는 서버 주소와 anon 키로 `android-native/ledger.properties`를 만들어요(한 번만, 깃허브에 안 올라감). 관리자 키를 넣으면 빌드가 멈춰요.

```powershell
$env:JAVA_HOME = "$env:USERPROFILE\Android\jdk17"; $env:ANDROID_HOME = "$env:USERPROFILE\Android\Sdk"; & .\android-native\gradlew.bat -p android-native testDevDebugUnitTest assembleDebug
```
- 실제 가계부에 연결: `android-native/app/build/outputs/apk/live/debug/app-live-debug.apk` ("가계부 시험")
- 테스트 DB에 연결: `android-native/app/build/outputs/apk/dev/debug/app-dev-debug.apk` ("가계부 테스트DB", 위에 노란 띠)
- 시험용 서명이라 **다른 컴퓨터에서 만든 APK로는 덮어 설치할 수 없어요**(지우고 다시 설치). 정식 서명은 아직 정하지 않았어요
- "Unable to delete directory"·`AccessDeniedException`이면(윈도우가 빈 폴더에 "읽기 전용"을 붙인 경우) `android-native/app/build` 폴더를 지우고 다시

## 테스트 DB

내역을 바꾸는 기능(2단계부터)은 실제 가계부가 아니라 **따로 만든 테스트용 Supabase 프로젝트**에서 먼저 확인해요.

1. 새 프로젝트 → SQL Editor에서 `supabase/schema.sql` 실행 (이미 예전 파일로 실행했다면 `supabase/030_table_grants.sql`만 추가로)
2. Authentication → Users → Add user로 테스트 계정 만들기(Auto Confirm 체크)
3. `android-native/ledger-dev.properties` 두 줄 (공개용 키만, 깃허브에 안 올라감):
   ```
   SUPABASE_URL=https://테스트프로젝트.supabase.co
   SUPABASE_ANON_KEY=테스트 프로젝트의 anon 또는 publishable 키
   ```
4. 웹앱도 테스트 DB로 띄우려면 같은 값을 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`로 저장소 폴더의 `.env.testdb.local`에 넣고 `npm run dev:testdb` → http://localhost:5174

실제 가계부 주소를 `ledger-dev.properties`에 넣으면 빌드가 멈춰요. 테스트DB 앱의 "웹앱에서 …" 버튼은 실제 가계부를 열지 않아요.

## 웹앱과 규칙 맞추기

금액 계산과 문구는 웹앱과 앱에 따로 있어서, 자동으로 비교해요.

1. `tests/native/golden.mjs`가 **진짜 웹앱 화면 코드**를 정해진 입력으로 돌려 결과를 `golden.json`에 적음
2. 코틀린 `GoldenTest`가 같은 입력으로 같은 결과를 내는지 확인

웹앱의 요약·예산·카테고리·내역 목록 규칙을 바꾸면 `npm run test:native`가 실패해요. `npm run test:native -- --write`로 다시 만들고 `core/Rules.kt`를 맞춘 뒤 코틀린 테스트를 돌리세요. 새 규칙을 옮길 때는 비교 항목도 추가하세요.

## 구조

- `core/`: 서버 JSON 읽기(`Model.kt`), 계산·문구(`Rules.kt`) — 안드로이드 없이 테스트됨
- `data/`: 서버와 주고받기는 `Backend` 인터페이스 하나로 모음(`SupabaseBackend`) → 서버를 바꾸면 구현만 교체. `LedgerRepository`가 로그인 갱신·사본 관리
- `ui/`: 화면. `ScreenTest`가 휴대폰 없이 그려서 `app/build/screens/`에 그림을 남김
- 로그인 정보는 휴대폰 보안 저장소(Keystore)의 키로 암호화, 비밀번호는 저장하지 않음. 가계부 사본은 앱 전용 폴더에 두고 로그아웃하면 지움. 둘 다 구글 백업에서 제외
- 가족에게 배포하기 전에 개인정보 처리방침(`PrivacyPolicy.jsx`)의 "브라우저 저장소" 부분에 이 앱의 저장 방식을 추가할 것
