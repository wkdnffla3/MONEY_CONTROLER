// 저축 목표: 목표 금액, 이미 모은 돈(base), 연결한 지출 카테고리·태그로 자동으로 쌓이는 금액, 목표 달(due)
// 목표 = { id, name, target, base, since(YYYY-MM-DD), cat?, tag?, due?(YYYY-MM) } — 검사는 outbox.js isValidGoals

import { won } from './format.js';

export const MAX_GOALS = 20;
export const GOAL_NAME_MAX = 20;

/** 이 내역이 목표에 쌓이는지: 목표를 만든 날(since) 이후의 지출 중 연결한 카테고리 또는 태그 */
export function goalMatches(goal, tx) {
  if (!tx || tx.type !== 'expense' || !(tx.date >= goal.since)) return false;
  return (!!goal.cat && tx.category === goal.cat) || (!!goal.tag && Array.isArray(tx.tags) && tx.tags.includes(goal.tag));
}

const ymOf = (s) => s.slice(0, 7);
const monthIndex = (ym) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m - 1; };

/**
 * 목표 진행 상황
 * saved: 모은 돈(이미 모은 돈 + 연결한 내역), left: 남은 돈, pct: 0~100,
 * thisMonth: 이번 달 연결한 내역 합계, monthsLeft: 목표 달까지 남은 달(이번 달 포함, 없으면 null),
 * perMonth: 목표 달까지 매달 모아야 할 돈, reached: 달성, overdue: 목표 달이 지났는데 못 채움
 */
export function goalProgress(goal, txs, today) {
  let linked = 0;
  let thisMonth = 0;
  const cur = ymOf(today);
  for (const t of txs) {
    if (!goalMatches(goal, t)) continue;
    linked += t.amount;
    if (ymOf(t.date) === cur) thisMonth += t.amount;
  }
  const saved = (goal.base || 0) + linked;
  const left = Math.max(0, goal.target - saved);
  const reached = left === 0;
  const pct = Math.min(100, Math.floor((saved / goal.target) * 100));
  let monthsLeft = null;
  let perMonth = null;
  let overdue = false;
  if (goal.due) {
    monthsLeft = monthIndex(goal.due) - monthIndex(cur) + 1;
    if (monthsLeft <= 0) { monthsLeft = 0; overdue = !reached; }
    else if (!reached) perMonth = Math.ceil(left / monthsLeft);
  }
  return { saved, linked, left, pct, reached, thisMonth, monthsLeft, perMonth, overdue };
}

/** 카드·화면에 보일 순서: 진행 중(목표 달 가까운 순, 없으면 뒤) → 달성 */
export function sortGoals(goals, txs, today) {
  return goals
    .map((g, i) => ({ goal: g, p: goalProgress(g, txs, today), i }))
    .sort((a, b) => (a.p.reached - b.p.reached)
      || ((a.goal.due || '9999-99') < (b.goal.due || '9999-99') ? -1 : (a.goal.due || '9999-99') > (b.goal.due || '9999-99') ? 1 : 0)
      || a.i - b.i);
}

/** 한 줄 안내 문구 */
export function goalHint(p, goal) {
  if (p.reached) return '🎉 목표를 이뤘어요!';
  if (p.overdue) return `목표 달이 지났어요 · ${won(p.left)} 남음`;
  if (p.perMonth != null) {
    const [y, m] = goal.due.split('-').map(Number);
    return p.monthsLeft === 1 ? `이번 달 안에 ${won(p.left)} 더 모으면 돼요` : `${y}년 ${m}월까지 매달 ${won(p.perMonth)}씩`;
  }
  return `${won(p.left)} 남았어요`;
}
