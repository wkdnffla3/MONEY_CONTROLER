import { useState } from 'react';
import { THEMES, THEME_LABELS, getTheme, saveTheme, applyTheme } from '../lib/theme';
import { ANDROID_APK_URL, isInAndroidApp, showAndroidApp } from '../lib/androidApp';

const ITEMS = [
  ['share', '🏠', '가계부 공유', '각자 계정으로 같은 가계부 쓰기'],
  ['favorites', '⭐', '즐겨찾기', '자주 쓰는 내역 한 번에 입력'],
  ['history', '🕘', '변경 기록', '누가 언제 무엇을 바꿨는지 · 되살리기'],
  ['recurring', '🔁', '반복 내역', '월세·구독료·월급 자동 기록'],
  ['categories', '🏷️', '카테고리 편집', '추가·이름 변경·순서·삭제'],
  ['catBudgets', '🎯', '카테고리별 예산', '카테고리마다 한도 정하기'],
  ['cards', '💳', '신용카드', '결제일·이용 마감일, 할부'],
  ['search', '🔍', '상세 검색', '기간·금액·태그로 찾기'],
  ['notify', '🔔', '알림', '다른 사람이 추가하면 알려주기'],
  ['payDevices', '📲', '카드 알림 자동 저장', '안드로이드 앱 연결 기기 · 연결 끊기'],
  ['budget', '💰', '월 예산', '한 달 전체 예산'],
  ['members', '👥', '함께 쓰는 사람', '사람별로 나눠 보기'],
  ['backup', '🗄️', '백업·복원', '전체를 파일로 받기 · 되돌려 넣기'],
  ['export', '📄', 'CSV 내보내기', '엑셀·구글 시트에서 열기'],
  ['account', '👤', '계정·개인정보', '로그인 계정 · 개인정보 처리방침 · 회원 탈퇴'],
];

function ThemeRow() {
  const [theme, setTheme] = useState(getTheme);
  const pick = (t) => { setTheme(saveTheme(t)); applyTheme(t); };
  return (
    <div className="theme-row">
      <span className="tt" id="theme-label"><span className="mi" aria-hidden="true">🌓</span>화면 테마</span>
      <div className="seg mini" role="group" aria-labelledby="theme-label">
        {THEMES.map((t) => (
          <button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)}>{THEME_LABELS[t]}</button>
        ))}
      </div>
    </div>
  );
}

export default function SettingsMenu({ onOpen, counts = {}, shared = false, backupDue = false }) {
  return (
    <>
    <ThemeRow />
    <ul className="menu-list">
      {ITEMS.map(([kind, icon, title, desc]) => (
        <li key={kind}>
          <button type="button" onClick={() => onOpen(kind)}>
            <span className="mi">{icon}</span>
            <span className="mt"><b>{title}</b><small>{desc}</small></span>
            {kind === 'share' && shared ? <span className="share-badge">공유 중</span> : null}
            {kind === 'backup' && backupDue ? <span className="due-badge">백업 권장</span> : null}
            {counts[kind] ? <span className="mc">{counts[kind]}</span> : null}
            <span className="chev" aria-hidden="true">›</span>
          </button>
        </li>
      ))}
      {showAndroidApp(ANDROID_APK_URL, navigator.userAgent, isInAndroidApp()) ? (
        <li>
          <a className="menu-link" href={ANDROID_APK_URL} target="_blank" rel="noopener noreferrer">
            <span className="mi">📱</span>
            <span className="mt"><b>안드로이드 앱 받기</b><small>카드 결제 알림으로 바로 입력 · 설치 파일(APK)</small></span>
            <span className="chev" aria-hidden="true">↗</span>
          </a>
        </li>
      ) : null}
    </ul>
    </>
  );
}
