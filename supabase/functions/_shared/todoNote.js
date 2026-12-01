// 오늘·지난 할 일 알림 — 앱(앱 안 알림)과 Edge Function(아침 푸시)이 같은 파일을 씀
import { occView, pending } from './todoRepeat.js';

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/**
 * 오늘까지 할 일·지난 할 일 → 알림 내용, 없으면 null.
 * todos: { id: { title, due, memberId, done, rule } }, checks: { 'tc-…': { status } }
 * me: 이 기기를 쓰는 사람(members 에 있을 때만) → 내 것과 공동(없는 사람 포함)만. 없으면 모두
 */
export function buildTodoNote({ todos = {}, checks = {}, today, me = null, members = [] }) {
  const ids = new Set(members.map((m) => m?.id));
  const mine = me && ids.has(me) ? me : null;
  const late = []; const now = [];
  for (const [id, t] of Object.entries(todos)) {
    let rows = [];
    // 서버에서는 규칙 값이 잘못됐을 수 있음 → 그 할 일만 건너뜀
    try { rows = t.rule ? pending(id, t, checks, today).map((p) => occView(t, p.occ, p.due)) : !t.done && t.due && t.due <= today ? [t] : []; } catch { continue; }
    for (const x of rows) {
      if (mine && x.memberId && ids.has(x.memberId) && x.memberId !== mine) continue;
      (x.due < today ? late : now).push({ title: x.title, due: x.due });
    }
  }
  if (!late.length && !now.length) return null;
  const order = [...now, ...late.sort((a, b) => b.due.localeCompare(a.due))];
  const names = order.slice(0, 3).map((t) => clip(t.title, 20)).join(', ');
  return {
    kind: 'todo',
    title: [now.length && `오늘 할 일 ${now.length}개`, late.length && `지난 할 일 ${late.length}개`].filter(Boolean).join(' · '),
    body: names + (order.length > 3 ? ` 외 ${order.length - 3}개` : ''),
    tag: `todo-${today}`,
    url: '/#todo',
  };
}
