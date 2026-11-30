// 할 일(023)·일·주·월 보기·반복(024) 도우미
import { SHARED } from './members.js';
import { addDays, isOn, pendingDate, statusOf, streak } from './todoRepeat.js';

/** 다음 날 (YYYY-MM-DD) */
export const nextDay = (date) => addDays(date, 1);

/** 마감일 표시: { text, state: 'late' | 'today' | 'soon' }, 마감일이 없으면 null */
export function dueLabel(due, today) {
  if (!due) return null;
  if (due === today) return { text: '오늘까지', state: 'today' };
  const [y, m, d] = due.split('-').map(Number);
  const day = `${y !== Number(today.slice(0, 4)) ? `${y}년 ` : ''}${m}월 ${d}일`;
  if (due < today) return { text: `${day} 지남`, state: 'late' };
  return { text: due === nextDay(today) ? '내일까지' : `${day}까지`, state: 'soon' };
}

const byCreated = (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
const byDue = (a, b) => (a.due || '9999-99').localeCompare(b.due || '9999-99') || byCreated(a, b);
const byDone = (a, b) => (b.doneAt || 0) - (a.doneAt || 0) || byCreated(a, b);

/** 반복 할 일의 하루치 한 줄. due = 그 날짜, repeat = true */
function occurrence(id, t, checks, date) {
  const s = statusOf(checks, id, date);
  const c = s ? checks[`tc-${id}-${date}`] : null;
  return { ...t, id, key: `${id}@${date}`, due: date, repeat: true, done: !!s, skipped: s === 'skip', doneAt: c?.at ?? null, by: c?.by ?? null };
}

/**
 * 전체 보기. 남은 것: 마감 빠른 순 → 마감 없는 것은 적은 순(반복은 지금 할 차례만). 완료: 최근 완료 순(반복은 오늘 처리한 것)
 * rules: 반복 할 일 목록
 */
export function splitTodos(todos, checks = {}, today = '9999-12-31') {
  const open = []; const done = []; const rules = [];
  for (const [id, t] of Object.entries(todos)) {
    if (!t.rule) { (t.done ? done : open).push({ ...t, id, key: id }); continue; }
    rules.push({ ...t, id, key: id, streak: streak(id, t, checks, today) });
    const d = pendingDate(id, t, checks, today);
    if (d) open.push(occurrence(id, t, checks, d));
    if (statusOf(checks, id, today)) done.push(occurrence(id, t, checks, today));
  }
  return { open: open.sort(byDue), done: done.sort(byDone), rules: rules.sort(byCreated) };
}

/** 그 날짜의 할 일: 남은 것 먼저, 그다음 처리한 것 */
export function todosOn(todos, checks, date) {
  const list = [];
  for (const [id, t] of Object.entries(todos)) {
    if (!t.rule) { if (t.due === date) list.push({ ...t, id, key: id }); } else if (isOn(t, date) || statusOf(checks, id, date)) list.push(occurrence(id, t, checks, date));
  }
  return [...list.filter((t) => !t.done).sort(byCreated), ...list.filter((t) => t.done).sort(byDone)];
}

/** 지난 할 일: 마감이 지났는데 안 한 것 + 지난 차례가 남은 반복 */
export const lateTodos = (todos, checks, today) => splitTodos(todos, checks, today).open.filter((t) => t.due && t.due < today);

/** 달력 칸: 앞뒤 빈칸(null) 포함 7칸씩 (일요일부터) */
export function monthWeeks(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const last = new Date(y, m, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: last }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
/** 달 옮기기: 날짜는 그대로, 없는 날이면 그달 말일 */
export function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** 탭 숫자: 오늘까지거나 지난, 아직 안 한 할 일 (반복은 지금 할 차례) */
export const dueCount = (todos, today, checks = {}) => Object.entries(todos)
  .filter(([id, t]) => (t.rule ? pendingDate(id, t, checks, today) : !t.done && t.due && t.due <= today)).length;

/** 완료 ↔ 되돌리기 */
export const toggled = (t, now = Date.now()) => ({ ...t, done: !t.done, doneAt: t.done ? null : now });

/** 새 할 일 기본 담당: 사람으로 걸러 보는 중이면 그 사람, 아니면 공동 */
export const whoToMember = (who) => (who === 'all' || who === SHARED ? null : who);

// 보기 (기기마다 기억)
export const TODO_VIEWS = [['all', '전체'], ['day', '일'], ['week', '주'], ['month', '월']];
const VIEW_KEY = 'ledger.todoView';
export const readTodoView = () => { try { const v = localStorage.getItem(VIEW_KEY); return TODO_VIEWS.some(([k]) => k === v) ? v : 'all'; } catch { return 'all'; } };
export const writeTodoView = (v) => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* 무시 */ } };

// 납부일 함께 보기 (기기마다 기억, 처음엔 켜짐)
const MONEY_KEY = 'ledger.todoMoney';
export const readTodoMoney = () => { try { return localStorage.getItem(MONEY_KEY) !== '0'; } catch { return true; } };
export const writeTodoMoney = (v) => { try { localStorage.setItem(MONEY_KEY, v ? '1' : '0'); } catch { /* 무시 */ } };

/** 완료하면 기록되는 내역의 고정 ID (반복은 날짜마다) → 두 번 완료해도 한 건 */
export const payTxIdOf = (todoId, date) => `todo-${todoId}${date ? `-${date}` : ''}`.slice(0, 64);
