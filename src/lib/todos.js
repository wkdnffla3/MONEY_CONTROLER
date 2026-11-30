// 할 일(023) 도우미
import { pad } from './format.js';
import { SHARED } from './members.js';

/** 다음 날 (YYYY-MM-DD) */
export function nextDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  const n = new Date(y, m - 1, d + 1);
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

/** 마감일 표시: { text, state: 'late' | 'today' | 'soon' }, 마감일이 없으면 null */
export function dueLabel(due, today) {
  if (!due) return null;
  if (due === today) return { text: '오늘까지', state: 'today' };
  const [y, m, d] = due.split('-').map(Number);
  const day = `${y !== Number(today.slice(0, 4)) ? `${y}년 ` : ''}${m}월 ${d}일`;
  if (due < today) return { text: `${day} 지남`, state: 'late' };
  return { text: due === nextDay(today) ? '내일까지' : `${day}까지`, state: 'soon' };
}

/** 남은 것: 마감 빠른 순 → 마감 없는 것은 적은 순. 완료: 최근 완료 순 */
export function splitTodos(todos) {
  const list = Object.entries(todos).map(([id, t]) => ({ id, ...t }));
  const byCreated = (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
  return {
    open: list.filter((t) => !t.done).sort((a, b) => (a.due || '9999-99').localeCompare(b.due || '9999-99') || byCreated(a, b)),
    done: list.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0) || byCreated(a, b)),
  };
}

/** 탭 숫자: 오늘까지거나 지난, 아직 안 한 할 일 */
export const dueCount = (todos, today) => Object.values(todos).filter((t) => !t.done && t.due && t.due <= today).length;

/** 완료 ↔ 되돌리기 */
export const toggled = (t, now = Date.now()) => ({ ...t, done: !t.done, doneAt: t.done ? null : now });

/** 새 할 일 기본 담당: 사람으로 걸러 보는 중이면 그 사람, 아니면 공동 */
export const whoToMember = (who) => (who === 'all' || who === SHARED ? null : who);
