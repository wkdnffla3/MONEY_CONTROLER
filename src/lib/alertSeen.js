// 예산 초과·카드 결제일 앱 안 알림: 이 기기에서 이미 보여 준 알림(태그)을 기억해 같은 알림을 다시 띄우지 않음.
// 기기에만 저장(localStorage `ledger.alertSeen.<가계부ID>`), 서버로 보내지 않음. 손상된 값은 빈 목록으로.
import { budgetUsage, buildBudgetNote, buildCardDueNote, upcomingCardBills, BUDGET_LEVELS } from '../../supabase/functions/_shared/alerts.js';

const MAX_SEEN = 300;
const key = (ledgerId) => `ledger.alertSeen.${ledgerId}`;

export function readSeen(ledgerId) {
  try {
    const v = JSON.parse(localStorage.getItem(key(ledgerId)) || '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length <= 200) : []);
  } catch {
    return new Set();
  }
}

export function writeSeen(ledgerId, seen) {
  try { localStorage.setItem(key(ledgerId), JSON.stringify([...seen].slice(-MAX_SEEN))); } catch { /* 이번 접속 동안만 */ }
}

/**
 * 지금 띄울 예산·카드 알림 목록과 새로 기억할 태그.
 * - 예산: 이번 달(today 의 달) 지출이 예산(전체·카테고리별)의 80%·100%를 넘은 것 중 처음인 것. 100%를 바로 넘으면 80%는 건너뜀
 * - 카드: 결제일이 오늘~cardDays 일 안이고 청구액이 있는 것 (청구마다 한 번)
 * 반환: { notes: [알림], seen: 새 Set }
 */
export function pendingAlerts({ txs = [], budget = 0, catBudgets = {}, cards = [], today, seen = new Set(), cardDays }) {
  const next = new Set(seen);
  const notes = [];
  const ym = today.slice(0, 7);
  const monthTx = txs.filter((t) => typeof t.date === 'string' && t.date.startsWith(ym));
  for (const u of budgetUsage({ txs: monthTx, budget, catBudgets })) {
    if (!u.level) continue;
    const note = buildBudgetNote(u, ym);
    if (!next.has(note.tag)) notes.push(note);
    // 넘은 단계 이하를 모두 기억 (100% 알림 뒤에 80% 알림이 오지 않게)
    for (const l of BUDGET_LEVELS) if (l <= u.level) next.add(buildBudgetNote({ ...u, level: l }, ym).tag);
  }
  for (const bill of upcomingCardBills({ cards, txs, today, ...(cardDays != null ? { days: cardDays } : {}) })) {
    const note = buildCardDueNote(bill);
    if (!next.has(note.tag)) { notes.push(note); next.add(note.tag); }
  }
  return { notes, seen: next };
}
