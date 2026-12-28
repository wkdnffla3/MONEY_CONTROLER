// 안드로이드 "공유 → 가계부"로 받은 글 (manifest 의 share_target → 서비스워커가 받음)
// 서비스워커(public/sw.js)가 공유 글을 이 기기의 캐시에 잠깐 넣고 "/?share=1" 로 앱을 열면,
// 앱이 여기서 읽고 바로 지움. 서버로는 보내지 않음 (sw.js 의 SHARE_CACHE·SHARE_KEY 와 같은 값)
export const SHARE_CACHE = 'ledger-share';
export const SHARE_KEY = '/__shared-text';
export const SHARE_PARAM = 'share';

/** 공유로 열렸는지 (주소에 ?share=1) */
export const openedFromShare = (search = window.location.search) => new URLSearchParams(search).has(SHARE_PARAM);

// 안드로이드 앱(android/)이 카드 앱 알림을 읽어 "https://…/#pay=<알림 글>" 로 열 때.
// 주소의 # 뒷부분은 브라우저가 서버로 보내지 않아서 알림 글이 기기 밖으로 나가지 않음
export const PAY_HASH = '#pay=';
// 알림의 "바로 기록" 버튼: 입력 창 없이 바로 저장 (되돌리기 가능)
export const PAY_SAVE_HASH = '#paysave=';

// 안드로이드 앱 1.1.2부터 카드 알림이 온 시각을 "&at=<밀리초>" 로 붙임 (글 안의 & 는 %26 이라 겹치지 않음)
const AT_RE = /&at=(\d{1,15})$/;
const AT_RANGE_MS = 7 * 86400000; // 이상한 값(7일 넘게 차이)은 무시하고 지금 시각으로

/** 알림 시각 → 쓸 수 있으면 밀리초, 아니면 null */
export function validPayAt(at, now = Date.now()) {
  return Number.isSafeInteger(at) && at > 0 && Math.abs(now - at) < AT_RANGE_MS ? at : null;
}

/** 주소의 결제 글 → { text, save, at }. #pay= 는 입력 창 채우기, #paysave= 는 바로 저장. 없으면 text ''. at: 카드 알림 시각(없으면 null) */
export function payFromHash(hash = window.location.hash, now = Date.now()) {
  const none = { text: '', save: false, at: null };
  if (typeof hash !== 'string') return none;
  const save = hash.startsWith(PAY_SAVE_HASH);
  const prefix = save ? PAY_SAVE_HASH : hash.startsWith(PAY_HASH) ? PAY_HASH : '';
  if (!prefix) return none;
  let body = hash.slice(prefix.length);
  const m = body.match(AT_RE);
  const at = m ? validPayAt(Number(m[1]), now) : null;
  if (m) body = body.slice(0, m.index);
  try { return { text: decodeURIComponent(body).slice(0, 2000), save, at }; } catch { return none; }
}

/** 주소의 #pay=·#paysave= 글 (없으면 '') */
export const payTextFromHash = (hash = window.location.hash) => payFromHash(hash).text;

/** 받아 둔 공유 글을 꺼내고 지움. 없거나 읽을 수 없으면 '' */
export async function takeSharedText() {
  try {
    if (typeof caches === 'undefined') return '';
    const cache = await caches.open(SHARE_CACHE);
    const res = await cache.match(SHARE_KEY);
    if (!res) return '';
    const text = await res.text();
    await cache.delete(SHARE_KEY);
    return text.slice(0, 2000);
  } catch {
    return '';
  }
}
