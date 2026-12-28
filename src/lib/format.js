export const pad = (n) => String(n).padStart(2, '0');
export const won = (n) => Math.round(n).toLocaleString('ko-KR') + '원';
export const signedWon = (n) => (n < 0 ? '-' : '') + won(Math.abs(n));
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 그 순간의 이 기기 날짜 YYYY-MM-DD */
export const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => dateStr(new Date());
export const ymKey = (y, m) => `${y}-${pad(m)}`;
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export const isCurrentMonth = ({ y, m }) => {
  const d = new Date();
  return y === d.getFullYear() && m === d.getMonth() + 1;
};
export const prevMonth = ({ y, m }) => (m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 });
export const nextMonth = ({ y, m }) => (m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 });

// "12,345" ↔ 12345
// 은행 앱·엑셀에서 복사한 "12,000.00" 의 소수 부분(.00, .5)은 버림 — 그냥 숫자만 남기면 1,200,000 이 됨
export const parseAmount = (s) => parseInt(String(s).replace(/\.\d{1,2}(?!\d)/g, '').replace(/[^\d]/g, ''), 10) || 0;
export const formatAmountInput = (n) => (n ? n.toLocaleString('ko-KR') : '');

export function sumByType(list) {
  let inc = 0, exp = 0;
  for (const t of list) {
    const a = Number(t.amount) || 0;
    if (t.type === 'income') inc += a; else exp += a;
  }
  return { inc, exp };
}

/**
 * 글자 수(UTF-16 단위)로 자르되 이모지를 반으로 자르지 않음.
 * 반쪽 이모지(짝 없는 서로게이트)는 서버(Postgres)가 거절해서 저장이 통째로 실패함
 */
export function clipText(s, max) {
  const t = String(s ?? '').slice(0, max);
  return /[\uD800-\uDBFF]$/.test(t) ? t.slice(0, -1) : t;
}
