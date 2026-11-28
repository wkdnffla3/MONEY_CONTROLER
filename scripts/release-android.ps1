# 안드로이드 앱 정식 APK를 만들어 GitHub 릴리스로 올리기
#   준비: 서명 키 + android/keystore.properties (docs/android-app.md 2단계), gh 로그인
#   실행: 저장소 폴더에서  powershell -ExecutionPolicy Bypass -File scripts/release-android.ps1
#   결과: 태그 android-v<versionName> 릴리스에 ledger.apk
#         → 웹앱 메뉴 링크(VITE_ANDROID_APK_URL = .../releases/latest/download/ledger.apk)가 이 파일을 받음
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$android = Join-Path $root 'android'

if (-not $env:JAVA_HOME -and (Test-Path "$env:USERPROFILE\Android\jdk17")) { $env:JAVA_HOME = "$env:USERPROFILE\Android\jdk17" }
if (-not $env:ANDROID_HOME -and (Test-Path "$env:USERPROFILE\Android\Sdk")) { $env:ANDROID_HOME = "$env:USERPROFILE\Android\Sdk" }

if (-not (Test-Path (Join-Path $android 'keystore.properties')) -and -not $env:LEDGER_KEYSTORE) {
  throw 'android/keystore.properties 가 없어요. docs/android-app.md 2단계대로 서명 키를 먼저 만들어 주세요.'
}

$gradle = Get-Content (Join-Path $android 'app\build.gradle') -Raw
if ($gradle -notmatch "versionName\s+'([^']+)'") { throw 'build.gradle 에서 versionName 을 못 찾았어요.' }
$version = $Matches[1]
$tag = "android-v$version"

$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
if (-not (Test-Path $gh)) { throw 'GitHub CLI(gh)가 없어요.' }

$ErrorActionPreference = 'Continue'
& $gh release view $tag 2>&1 | Out-Null
$exists = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if ($exists) { throw "릴리스 $tag 가 이미 있어요. android/app/build.gradle 의 versionCode·versionName 을 올려 주세요." }

Push-Location $android
try {
  & .\gradlew.bat --no-daemon testReleaseUnitTest assembleRelease
  if ($LASTEXITCODE -ne 0) { throw '빌드에 실패했어요.' }
} finally { Pop-Location }

$apk = Join-Path $android 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path $apk)) { throw '서명된 APK가 없어요 (app-release.apk). keystore.properties 를 확인해 주세요.' }

$out = Join-Path $android 'app\build\ledger.apk'
Copy-Item $apk $out -Force

$notes = Join-Path $android 'app\build\release-notes.md'
@"
가계부 안드로이드 앱 $version

카드 앱·문자 결제 알림이 오면 "가계부에 기록할까요?" 알림을 띄우고, 누르면 금액·가맹점·날짜가 채워진 입력 창이 열려요 (저장은 직접).

**설치**
1. 아래 ``ledger.apk`` 를 휴대폰에서 받기
2. 파일 열기 → "출처를 알 수 없는 앱 설치"를 한 번 허용 → 설치
   - Play 프로텍트 경고가 나오면 "무시하고 설치" (스토어 밖 앱이 알림 읽기 권한을 써서 나오는 경고)
3. 앱 실행 → 카드 알림 설정에서 알림 접근·알림 허용·절전 예외 → 테스트 알림

업데이트는 새 ``ledger.apk`` 를 받아 그대로 설치하면 돼요 (데이터 유지). 아이폰은 지원하지 않아요.
"@ | ForEach-Object { [IO.File]::WriteAllText($notes, $_, (New-Object Text.UTF8Encoding $false)) }

$branch = (git -C $root rev-parse --abbrev-ref HEAD).Trim()
& $gh release create $tag $out --target $branch --title "안드로이드 앱 $version" --notes-file $notes --latest
if ($LASTEXITCODE -ne 0) { throw '릴리스를 만들지 못했어요.' }
Write-Host "완료: $tag (ledger.apk)"
