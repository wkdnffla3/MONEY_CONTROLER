import { useCallback, useEffect, useRef, useState } from 'react';
import { buildNotification, getPrefs, shouldSend } from '../lib/notify';
import { hasPushSubscription, reconcilePush } from '../lib/push';

const SHOW_MS = 6000;
const MAX_BANNERS = 3;

/**
 * 앱 안 알림 (방법 1): 앱이 열려 있는 동안 다른 기기에서 추가한 내역을 알려줌.
 * - 화면을 보고 있으면 위쪽 배너
 * - 다른 탭/앱으로 가 있으면(화면 숨김) 시스템 알림. 단, 이 기기에 웹 푸시가 켜져 있으면
 *   서버가 푸시를 보내므로 겹치지 않게 생략
 */
export function useNotifier(uid, members) {
  const [banners, setBanners] = useState([]);
  const [prefs, setPrefsState] = useState(() => (uid ? getPrefs(uid) : null));
  const pushOn = useRef(false);
  const membersRef = useRef(members);
  membersRef.current = members;
  const timers = useRef(new Map());

  useEffect(() => {
    setPrefsState(uid ? getPrefs(uid) : null);
    if (!uid) return undefined;
    // 다른 탭에서 알림 설정을 바꾸면 이 탭도 따라감 (꺼 둔 종류의 배너가 계속 뜨지 않게)
    const onStorage = (e) => { if (e.key === null || e.key === `ledger.notify.${uid}`) setPrefsState(getPrefs(uid)); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [uid]);
  const refreshPush = useCallback(() => { hasPushSubscription().then((v) => { pushOn.current = v; }, () => {}); }, []);
  // 로그인한 계정이 바뀌면: 남의 계정 구독이 이 브라우저에 남아 있으면 정리한 뒤 상태 확인
  useEffect(() => {
    if (!uid) return;
    reconcilePush().catch(() => false).finally(refreshPush);
  }, [uid, refreshPush]);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setBanners((list) => list.filter((b) => b.id !== id));
  }, []);

  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t); }, []);

  // 이미 만든 알림 내용(예산 초과·카드 결제일 등)을 띄움. 그 종류를 껐으면 안 띄움
  const showNote = useCallback((n) => {
    const p = prefsRef.current;
    if (!p || !n || p[n.kind] === false) return;

    if (typeof document !== 'undefined' && document.hidden) {
      // 화면 숨김: 시스템 알림 (방해 금지 시간·웹 푸시 켜짐이면 생략)
      if (pushOn.current || !shouldSend(n.kind, p) || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const opts = { body: n.body, tag: n.tag, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: n.url } };
      (navigator.serviceWorker?.getRegistration?.() || Promise.resolve(null))
        .then((reg) => (reg ? reg.showNotification(n.title, opts) : new Notification(n.title, opts)))
        .catch(() => {});
      return;
    }
    if (!p.inapp) return;
    const id = n.tag;
    setBanners((list) => [{ id, ...n }, ...list.filter((b) => b.id !== id)].slice(0, MAX_BANNERS));
    clearTimeout(timers.current.get(id));
    timers.current.set(id, setTimeout(() => dismiss(id), SHOW_MS));
  }, [dismiss]);

  // 실시간으로 들어온 다른 기기의 새 줄 → 알림 내용을 만들어 띄움
  const notify = useCallback((event) => {
    showNote(buildNotification({ ...event, members: membersRef.current }));
  }, [showNote]);

  return { banners, dismiss, notify, showNote, prefs, setPrefs: setPrefsState, refreshPush };
}
