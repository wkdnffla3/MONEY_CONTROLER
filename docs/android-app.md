# 안드로이드 앱 (카드 알림으로 가계부 입력)

> 웹앱을 불러오지 않는 코틀린 전용 앱은 따로 있어요 → [android-native-app.md](android-native-app.md)

`android/` 폴더는 **지금 웹앱을 감싸는 안드로이드 앱**이에요.
화면과 기능은 웹앱(https://moneyc-nine.vercel.app) 그대로이고, 여기에 **카드 앱·문자 알림을 읽는 기능**만 붙였어요.

- 카드 결제 알림이 오면 → "가계부에 기록할까요?" 알림 → 누르면 금액·가맹점·날짜가 채워진 입력 창 → **저장은 직접**
- 알림 내용은 휴대폰 안에서만 읽어요. 앱은 웹앱 주소의 `#pay=` 뒤에 붙여 여는데, `#` 뒷부분은 서버로 전송되지 않아요
- **자동 저장(선택, 1.1.0~)**: 가계부와 한 번 연결해 두면 묻지 않고 바로 저장해요. 이때는 결제 알림 글을 가계부 서버 함수(`pay-save`)로 보내요 (아래 4-1)
- 웹앱을 Vercel에 배포하면 앱 화면도 바로 바뀌어요(앱을 다시 설치할 필요 없음). 앱을 다시 만들어야 하는 건 `android/` 폴더를 바꿨을 때뿐
- **아이폰은 지원하지 않아요** (iOS는 다른 앱의 알림을 읽을 수 없음). 아이폰은 웹앱의 "📋 결제 문자 붙여넣기"를 써 주세요

---

## 1. 처음 한 번: 개발 도구 설치

1. [Android Studio](https://developer.android.com/studio) 설치 (Java·안드로이드 SDK가 함께 설치돼요)
2. Android Studio 실행 → 처음 화면의 설치 마법사를 "Standard"로 끝까지
3. **Open** → 이 저장소의 `android` 폴더 선택 → 오른쪽 아래 "Gradle sync"가 끝날 때까지 기다리기
   - "Gradle wrapper가 없다"고 물으면 만들어 달라고(OK) 하면 돼요

### (Android Studio 없이) 명령줄로 빌드
이 PC에는 Java 17·Android SDK·Gradle이 `%USERPROFILE%\Android`에 설치돼 있어요(Android Studio 없이). PowerShell에서:
```powershell
$env:JAVA_HOME = "$env:USERPROFILE\Android\jdk17"; $env:ANDROID_HOME = "$env:USERPROFILE\Android\Sdk"; & .\android\gradlew.bat -p android testDebugUnitTest assembleDebug
```
- 테스트용 APK: `android/app/build/outputs/apk/debug/app-debug.apk` (서명이 테스트용이라 휴대폰에 설치해 확인하는 용도. 앱 위에 주소창이 보여요)
- `android/local.properties`(SDK 위치)는 PC마다 달라서 깃허브에 올리지 않아요. 없으면 Android Studio가 만들어 주거나, `sdk.dir=C\:\\Users\\나\\AppData\\Local\\Android\\Sdk` 한 줄로 직접 만들기

## 2. 앱 만들기 (APK)

### 서명 키 만들기 (처음 한 번)
앱을 업데이트할 때도 **같은 키**가 있어야 해요(키를 잃어버리면 앱을 지우고 새로 설치해야 함). 키 파일과 비밀번호는 안전한 곳에 따로 보관하고 **깃허브에 올리지 마세요**(`.gitignore`에 `*.jks`, `android/keystore.properties` 있음).

1. PowerShell에서 키 만들기 (비밀번호·이름은 물어보는 대로 직접 입력, 키 파일은 저장소 **밖**에):
   ```powershell
   & "$env:USERPROFILE\Android\jdk17\bin\keytool.exe" -genkeypair -v -keystore "$env:USERPROFILE\ledger-release.jks" -alias ledger -keyalg RSA -keysize 2048 -validity 10000
   ```
   (Android Studio가 있으면 `jdk17` 대신 `$env:ProgramFiles\Android\Android Studio\jbr`)
2. `android/keystore.properties` 파일을 만들어 아래 네 줄 (경로는 `/`로, 비밀번호는 내 것으로):
   ```
   storeFile=C:/Users/나/ledger-release.jks
   storePassword=비밀번호
   keyAlias=ledger
   keyPassword=비밀번호
   ```
3. 이제 `gradlew assembleRelease`로 서명된 `android/app/build/outputs/apk/release/app-release.apk`가 만들어져요
   - Android Studio 메뉴 **Build → Generate Signed App Bundle / APK…**로 만들어도 같은 키면 돼요

### 키 지문(SHA-256) 확인 → 웹앱에 등록 (주소창 없이 앱처럼 보이게)
이 단계를 안 하면 앱 위쪽에 주소창이 보여요. 기능은 똑같이 동작해요.

1. PowerShell에서 (경로·비밀번호는 내 것으로):
   ```powershell
   & "$env:USERPROFILE\Android\jdk17\bin\keytool.exe" -list -v -keystore "$env:USERPROFILE\ledger-release.jks"
   ```
2. 출력의 `SHA256:` 뒤 값(예: `AB:CD:…`)을 복사
3. `android/assetlinks.template.json`을 `public/.well-known/assetlinks.json`으로 복사하고, `여기에_서명_키_SHA256_지문`을 그 값으로 바꾸기
4. 커밋·배포 → 브라우저에서 https://moneyc-nine.vercel.app/.well-known/assetlinks.json 이 열리면 성공

### GitHub 릴리스로 올리기 → 웹앱 메뉴에서 받기
가족이 웹앱 **☰ 메뉴 → 📱 안드로이드 앱 받기**로 설치 파일을 받게 하는 방법이에요(안드로이드 휴대폰에서만 보이고, 앱 안에서 열었을 땐 숨김).

1. 위의 서명 키·`keystore.properties` 준비, GitHub CLI 로그인(`gh auth status`)
2. 저장소 폴더에서:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/release-android.ps1
   ```
   → 테스트·서명 빌드 후 태그 `android-v<versionName>` 릴리스에 `ledger.apk`를 올려요(설치 안내 포함)
3. **처음 한 번** Vercel → Project → Settings → Environment Variables에 추가 후 다시 배포:
   - `VITE_ANDROID_APK_URL` = `https://github.com/<계정>/<저장소>/releases/latest/download/ledger.apk`
   - `latest` 주소라 새 릴리스를 올리면 링크를 고치지 않아도 새 파일이 받아져요
4. 앱을 고쳐 다시 올릴 때: `android/app/build.gradle`의 `versionCode`(+1)·`versionName`을 올리고 2번 실행 (같은 버전이면 스크립트가 멈춤)

## 3. 휴대폰에 설치

1. 웹앱 메뉴의 **📱 안드로이드 앱 받기**로 받거나, `app-release.apk`를 휴대폰으로 옮기기(카카오톡 나에게 보내기, 구글 드라이브 등)
2. 휴대폰에서 파일 열기 → "출처를 알 수 없는 앱 설치"를 그 앱(파일 관리자 등)에 한 번 허용 → 설치
3. 가계부 앱 실행 → **카드 알림 설정** 화면이 먼저 나와요
   1. **알림 접근 설정 열기** → 목록에서 "가계부" 켜기 → 경고 확인
   2. (안드로이드 13 이상) **알림 허용하기**
   3. **배터리 최적화 설정 열기** → "가계부"를 "최적화 안 함"(삼성: 설정 → 애플리케이션 → 가계부 → 배터리 → **제한 없음**)
   4. **테스트 알림 보내기** → 알림을 눌러 입력 창이 채워져 열리면 성공
4. 이후에는 앱 아이콘을 누르면 바로 가계부가 열려요. 설정은 아이콘을 **길게 눌러 "카드 알림 설정"**

## 4. 쓰는 법

- 카드로 결제 → 카드 앱 알림 → 곧 "가계부에 기록할까요?" 알림 → 누르기 → 확인하고 **저장**
- 확인 없이 바로: 알림의 **바로 기록** 버튼 → 가계부가 열리며 바로 저장, 아래 안내의 **되돌리기**로 취소. 카테고리는 같은 가맹점에 예전에 쓴 것(없으면 첫 지출 카테고리) — 틀리면 내역을 눌러 고치기. 같은 알림을 두 번 눌러도 한 건만 저장
- 같은 결제가 카드 앱과 문자로 두 번 오면: 카드 알림 설정 → "알림을 읽을 앱"에서 하나 끄기
- 광고·청구 예정·입금 알림은 무시해요. 결제가 아닌데 물어보면 그 앱을 끄거나 알려 주세요

## 4-1. 자동 저장 (확인 없이 바로 저장)

준비 (관리자 한 번): SQL Editor에서 `supabase/020_pay_devices.sql` 실행 → `supabase functions deploy pay-save --no-verify-jwt` → Vercel 다시 배포(빌드 때 `/ledger-config.json`이 생김, 브라우저로 열어 `supabaseUrl`이 보이면 성공)

1. 가계부 앱 아이콘을 길게 눌러 **카드 알림 설정** → **5. 자동 저장** → **가계부와 연결하기**
2. 가계부 화면이 열리며 "이 휴대폰을 연결할까요?" → 기기 이름·누가 쓴 걸로 기록할지 고르고 **연결하기**
3. 뒤로 가서 카드 알림 설정으로 돌아오면 "✅ 가계부와 연결됨" (안 되면 **연결 확인**)
4. 이제 결제 알림이 오면 → 바로 저장 → "💳 가계부에 저장했어요" 알림. 누르면 수정 창, **되돌리기**는 서버에서 지움(이 휴대폰이 저장했고 아직 안 고친 것만)

- 비밀번호는 앱에 저장하지 않아요. 앱이 만든 연결 키만 쓰고, 서버에는 그 키의 해시만 남아요
- 휴대폰을 잃어버렸으면 다른 기기에서 **☰ → 카드 알림 자동 저장 → 연결 끊기**. 계정당 5대까지
- 인터넷이 없으면 "인터넷이 연결되면 저장할게요" → 연결되면 저장 알림으로 바뀌어요
- 같은 결제가 문자와 카드 앱으로 두 번 와도 한 건만 저장 (같은 글이면 같은 내역 ID, 글이 조금 다르면 두 건이 될 수 있어 4번처럼 앱 하나를 끄기 권장)
- 승인 취소·금액을 못 읽은 알림, 하루 200건 넘게 오면 예전처럼 "기록할까요?"로 물어봐요
- 공유 가계부에 참여 중이면 그 가계부에 저장돼요(참여·나가기를 따라감)

## 4-2. 푸시 알림 (1.1.1~)

새 내역·댓글·게시판 등의 웹 푸시가 크롬 대신 **"가계부" 앱 이름**으로 와요(알림 위임). 1.1.0까지는 크롬 알림으로 왔어요.

1. 1.1.1을 설치하고 **앱을 한 번 열기**
2. 휴대폰 설정 → 애플리케이션 → 가계부 → **알림 허용**
3. 앱의 ☰ → 🔔 알림 설정 → **푸시 켜기** (이미 켜짐이면 껐다 켜기)
4. 앱을 닫고 **다른 기기**에서 내역을 추가해 확인 ("테스트 알림"은 이 기기의 표시만 확인)

- 주소창 없이 열려야(assetlinks 등록) 동작해요. 크롬이 아닌 브라우저로 열리면 알림 위임이 안 될 수 있어요
- 기기에 설치한 크롬 홈 화면 앱(PWA)이나 크롬 화면과 구독을 함께 써서, 한쪽에서 끄면 같이 꺼져요

## 5. 잘 안 될 때

| 증상 | 확인 |
|---|---|
| "기록할까요?" 알림이 안 옴 | 알림 접근이 켜져 있는지, 절전 예외, 카드 알림 설정의 앱 목록에서 그 앱이 켜져 있는지 |
| 한동안 잘 되다가 멈춤 | 절전 예외(삼성 "제한 없음"), 휴대폰 재부팅 후 앱을 한 번 열기 |
| 입력 창이 비어 있음 | 그 카드 앱의 알림 문구를 아직 못 읽는 형식 → 카드번호·이름을 지우고 문구를 알려 주세요 (`supabase/functions/_shared/payText.js`에 추가, 자동 저장도 같은 파일을 씀 → 고치면 `pay-save` 재배포) |
| Play 프로텍트가 설치를 막음 | 알림 읽기 권한 때문. 차단 창의 "세부정보 → 무시하고 설치", 없으면 Play 스토어 → 프로필 → Play 프로텍트 → ⚙️ → "앱 검사" 잠깐 끄고 설치 후 **다시 켜기** |
| 알림 접근을 켤 수 없음("제한된 설정") | 설정 → 애플리케이션 → 가계부 → ⋮ → "제한된 설정 허용" 후 다시 켜기 (안드로이드 13+) |
| 자동 저장 "가계부 서버 주소를 받지 못했어요" | 웹앱을 다시 배포했는지(`/ledger-config.json`), 휴대폰 인터넷 |
| 자동 저장 "아직 연결되지 않았어요" | 가계부 화면에서 "연결하기"를 눌렀는지, 같은 계정으로 로그인했는지, 020 실행 여부 |
| 자동 저장이 안 되고 계속 "기록할까요?" | 연결이 끊겼거나(웹앱에서 끊음) `pay-save` 함수 배포 여부 → 대시보드 Edge Functions → pay-save → Logs |
| 푸시가 크롬 이름으로 오거나 안 옴 | 1.1.1 이상인지, 앱 위에 주소창이 없는지, 휴대폰 설정에서 가계부·크롬 알림 허용 → 앱을 열고 푸시 껐다 켜기 |
| 앱 위에 주소창이 보임 | 2단계의 assetlinks.json 등록, 배포 후 앱 삭제·재설치 |

## 개발 메모

- 구조: `MainActivity`(아이콘 → 처음엔 설정, 그다음 웹앱) · `LauncherActivity`(androidbrowserhelper, 웹앱을 Trusted Web Activity로) · `PayNotificationListener`(알림 읽기) · `PayDetector`(결제 알림 판별·주소 만들기, 단위 테스트 `app/src/test`) · `Notifier`("기록할까요?" 알림) · `SetupActivity`(설정 화면) · `Prefs`(앱별 켜기·끄기·자동 저장 연결 키, 기기에만 저장) · 자동 저장: `PayLink`(연결 키·주소 계산, 단위 테스트) · `PayApi`(서버 함수 호출) · `AutoSaver`(저장·보관·되돌리기·연결 확인) · `PayJobService`(인터넷 연결되면 보관분 전송) · `UndoReceiver`(되돌리기 버튼) · 푸시: 라이브러리의 `DelegationService`·`NotificationPermissionRequestActivity`(매니페스트에만 등록, 직접 만든 코드 없음)
- 웹앱 쪽: `src/lib/shareTarget.js` `payTextFromHash` → `App.openFromPayText` → `src/lib/payText.js` `parsePayText`
- 웹앱 주소·앱 ID: `android/gradle.properties`의 `LEDGER_HOST`, `LEDGER_APP_ID`
- 가계부(LauncherActivity)는 항상 `MainActivity.ledgerIntent`(NEW_TASK + 주소)로 연다. 그냥 `new Intent(this, LauncherActivity.class)`로 열면 라이브러리가 "이미 열려 있음"으로 보고 바로 닫아 아무 일도 안 일어남
- 앱을 고치면 `android/app/build.gradle`의 `versionCode`를 1씩 올린 뒤 같은 키로 다시 서명해서 설치(덮어쓰기)
- Play 스토어에 올리려면 개발자 등록(25달러), 알림 접근 권한 사용 설명·개인정보 처리방침 링크가 필요해요
