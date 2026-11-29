// 예산 초과 알림 · 카드 결제일 알림 — 앱(앱 안 알림)과 Edge Function(웹 푸시)이 같은 파일을 씀.
// 브라우저와 Deno 둘 다에서 돌아가도록 외부 라이브러리 없이 작성. 날짜는 'YYYY-MM-DD' 문자열.

const pad2 = (n) => String(n).padStart(2, '0');
const won = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const isExpense = (t) => t && t.type !== 'income';

// ===== 카드 청구 계산 (src/lib/cards.js 가 그대로 다시 내보냄) =====
// 카드 { id, name, payDay(결제일 1~31), closeDay(이용 마감일 1~31, 31=말일) }
// M월 1일 ~ 마감일 사용분 → M+1월 결제일, 마감일 다음 날 ~ 월말 → M+2월 결제일. 할부는 나머지 원을 첫 달에.
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toNum = (ym) => { const [y, m] = ym.split('-').map(Number); return y * 12 + (m - 1); };
const toYm = (n) => `${Math.floor(n / 12)}-${pad2((n % 12) + 1)}`;
export const addMonths = (ym, k) => toYm(toNum(ym) + k);

/** 첫 청구월 (YYYY-MM) */
export function firstBillMonth(card, date) {
  const [y, m, d] = date.split('-').map(Number);
  const close = Math.min(card.closeDay, daysInMonth(y, m));
  return addMonths(`${y}-${pad2(m)}`, d <= close ? 1 : 2);
}

/** 청구 날짜 (그 달에 결제일이 없으면 말일) */
export function payDate(card, ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad2(Math.min(card.payDay, daysInMonth(y, m)))}`;
}

/** 한 내역의 청구 일정 [{ ym, amount, index, of }] */
export function chargesOf(tx, card) {
  const n = Math.max(1, Number(tx.inst ?? tx.inst_months) || 1); // 앱은 inst, DB 줄은 inst_months
  const amount = Number(tx.amount) || 0;
  const base = Math.floor(amount / n);
  const first = amount - base * (n - 1);
  const start = firstBillMonth(card, tx.date);
  return Array.from({ length: n }, (_, i) => ({ ym: addMonths(start, i), amount: i === 0 ? first : base, index: i + 1, of: n }));
}

/** 'YYYY-MM-DD' + n일 */
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

// ===== 카드 결제일 알림 =====
export const CARD_DUE_DAYS = 2; // 결제일 며칠 전에 알릴지

/**
 * 오늘부터 days일 안(오늘 포함)에 결제일이 오는 카드 청구 목록. 청구액 0원은 뺌.
 * txs: [{ id?, type, amount, date, cardId|card_id, inst|inst_months }], cards: 카드 목록
 * 반환: [{ card, ym, date, total, count, daysLeft }] — 결제일 순
 */
export function upcomingCardBills({ cards = [], txs = [], today, days = CARD_DUE_DAYS }) {
  if (!today || !Array.isArray(cards)) return [];
  const last = addDays(today, days);
  const out = [];
  for (const card of cards) {
    if (!card || !card.id || !(card.payDay >= 1) || !(card.closeDay >= 1)) continue;
    const thisYm = today.slice(0, 7);
    for (const ym of [thisYm, addMonths(thisYm, 1)]) {
      const date = payDate(card, ym);
      if (date < today || date > last) continue;
      let total = 0, count = 0;
      for (const t of txs) {
        if (!isExpense(t) || (t.cardId ?? t.card_id) !== card.id || typeof t.date !== 'string') continue;
        const c = chargesOf(t, card).find((x) => x.ym === ym);
        if (c) { total += c.amount; count += 1; }
      }
      if (total > 0) out.push({ card, ym, date, total, count, daysLeft: daysBetween(today, date) });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function daysBetween(a, b) {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** 카드 청구 → 알림 내용 */
export function buildCardDueNote(bill) {
  const [, m, d] = bill.date.split('-').map(Number);
  const when = bill.daysLeft <= 0 ? '오늘이에요' : bill.daysLeft === 1 ? '내일이에요' : `${bill.daysLeft}일 뒤예요`;
  return {
    kind: 'cardDue',
    title: `${clip(bill.card.name, 16)} 결제일이 ${when}`,
    body: `${m}월 ${d}일 청구 예정 ${won(bill.total)} (${bill.count}건)`,
    tag: `card-${bill.card.id}-${bill.ym}`,
    url: '/',
  };
}

/** 카드 결제일 알림을 보낼 때(오전) 쓸 청구 목록: 결제일이 정확히 days일 뒤인 것만 (매일 보내도 한 번씩) */
export function cardDueToday({ cards, txs, today, days = CARD_DUE_DAYS }) {
  return upcomingCardBills({ cards, txs, today, days }).filter((b) => b.daysLeft === days);
}

// ===== 예산 초과 알림 =====
export const BUDGET_LEVELS = [80, 100];

/**
 * 이번 달 예산 사용 현황. txs: 그 달 내역들(수입은 무시), budget: 월 예산, catBudgets: { 카테고리: 한도 }
 * 반환: [{ key, label, cat, spent, limit, level }] — level = 넘은 가장 높은 단계(없으면 0)
 */
export function budgetUsage({ txs = [], budget = 0, catBudgets = {} }) {
  const out = [];
  const exp = txs.filter(isExpense);
  const levelOf = (spent, limit) => BUDGET_LEVELS.filter((l) => spent * 100 >= limit * l).pop() || 0;
  if (Number(budget) > 0) {
    const spent = exp.reduce((a, t) => a + (Number(t.amount) || 0), 0);
    out.push({ key: 'total', label: '이번 달 예산', cat: null, spent, limit: Number(budget), level: levelOf(spent, Number(budget)) });
  }
  for (const [cat, lim] of Object.entries(catBudgets && typeof catBudgets === 'object' ? catBudgets : {})) {
    const limit = Number(lim) || 0;
    if (limit <= 0) continue;
    const spent = exp.filter((t) => t.category === cat).reduce((a, t) => a + (Number(t.amount) || 0), 0);
    out.push({ key: `cat:${cat}`, label: `${clip(cat, 12)} 예산`, cat, spent, limit, level: levelOf(spent, limit) });
  }
  return out;
}

/**
 * 내역 하나가 더해지면서 새로 넘은 단계 (서버: 새 내역 웹훅 때). txs 에는 그 내역이 이미 들어 있음.
 * 반환: [{ ...usage, level }] — 묶음마다 이번에 넘은 가장 높은 단계 하나
 */
export function budgetCrossings({ txs = [], budget = 0, catBudgets = {}, added }) {
  if (!isExpense(added) || !(Number(added.amount) > 0)) return [];
  const after = budgetUsage({ txs, budget, catBudgets });
  const amt = Number(added.amount);
  const out = [];
  for (const u of after) {
    if (u.key !== 'total' && u.cat !== added.category) continue;
    const before = u.spent - amt;
    const crossed = BUDGET_LEVELS.filter((l) => before * 100 < u.limit * l && u.spent * 100 >= u.limit * l).pop();
    if (crossed) out.push({ ...u, level: crossed });
  }
  return out;
}

/** 예산 단계 → 알림 내용. ym: 'YYYY-MM' (같은 달·같은 단계는 같은 태그 → 겹치지 않음) */
export function buildBudgetNote(u, ym) {
  const pct = Math.round((u.spent / u.limit) * 100);
  const over = u.level >= 100;
  return {
    kind: 'budget',
    title: over ? `${u.label}을 넘었어요` : `${u.label}의 ${u.level}%를 썼어요`,
    body: over
      ? `지출 ${won(u.spent)} / 예산 ${won(u.limit)} (${pct}%) · ${won(u.spent - u.limit)} 초과`
      : `지출 ${won(u.spent)} / 예산 ${won(u.limit)} · 남은 돈 ${won(u.limit - u.spent)}`,
    tag: `budget-${ym}-${u.key}-${u.level}`,
    url: '/',
  };
}
