// 안드로이드 앱(android/) 설치 파일 받기 링크.
//  VITE_ANDROID_APK_URL : GitHub 릴리스의 APK 주소 (예: https://github.com/<계정>/<저장소>/releases/latest/download/ledger.apk)
//  비어 있거나 https 가 아니면 메뉴에 "안드로이드 앱 받기"를 보이지 않음
const env = import.meta.env || {};

/** https 주소만 (그 밖은 빈 값) */
export function safeApkUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}

export const ANDROID_APK_URL = safeApkUrl(env.VITE_ANDROID_APK_URL);

/** 받기 버튼을 보일지: 주소가 있고, 안드로이드 기기이고, 이미 안드로이드 앱 안(TWA)에서 연 게 아닐 때 */
export function showAndroidApp(url, ua, inApp) {
  return !!url && /Android/i.test(String(ua || '')) && !inApp;
}

const IN_APP_KEY = 'ledger.inAndroidApp';
/** 안드로이드 앱(TWA)으로 열렸는지: 처음 열 때 referrer 가 android-app:// 이면 이 탭이 끝날 때까지 기억 */
export function isInAndroidApp() {
  try {
    if (String(document.referrer || '').startsWith('android-app://')) sessionStorage.setItem(IN_APP_KEY, '1');
    return sessionStorage.getItem(IN_APP_KEY) === '1';
  } catch {
    return String(document.referrer || '').startsWith('android-app://');
  }
}
