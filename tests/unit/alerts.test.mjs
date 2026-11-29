// 예산 초과·카드 결제일 알림 (supabase/functions/_shared/alerts.js, src/lib/alertSeen.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, budgetCrossings, budgetUsage, buildBudgetNote, buildCardDueNote, cardDueToday, upcomingCardBills,
} from '../../supabase/functions/_shared/alerts.js';
import { cardBills, firstBillMonth, payDate } from '../../src/lib/cards.js';
import { pendingAlerts } from '../../src/lib/alertSeen.js';
import { pushTopic, normalizePrefs, shouldSend } from '../../supabase/functions/_shared/notifyMessage.js';

const e = (amount, category = '식비', extra = {}) => ({ type: 'expense', amount, category, date: '2026-11-10', ...extra });

test('budgetUsage: 전체·카테고리별 사용액과 넘은 단계, 수입·0원 예산 제외', () => {
  const u = budgetUsage({ txs: [e(50000), e(30000, '교통'), { type: 'income', amount: 999999, category: '월급' }], budget: 100000, catBudgets: { '식비': 50000, '교통': 0 } });
  assert.deepEqual(u.map((x) => [x.key, x.spent, x.limit, x.level]), [['total', 80000, 100000, 80], ['cat:식비', 50000, 50000, 100]]);
  assert.deepEqual(budgetUsage({ txs: [e(1)], budget: 0 }), []);
});

test('budgetCrossings: 이번 지출로 처음 넘은 가장 높은 단계만', () => {
  const opts = { budget: 100000, catBudgets: { '식비': 30000 } };
  // 70,000 → 85,000: 전체 80%
  let c = budgetCrossings({ ...opts, txs: [e(70000, '교통'), e(15000)], added: e(15000) });
  assert.deepEqual(c.map((x) => [x.key, x.level]), [['total', 80]]);
  // 85,000 → 105,000: 전체 100%, 식비 15,000 → 35,000 은 80%·100% 둘 다 넘음 → 100% 하나
  c = budgetCrossings({ ...opts, txs: [e(70000, '교통'), e(15000), e(20000)], added: e(20000) });
  assert.deepEqual(c.map((x) => [x.key, x.level]), [['total', 100], ['cat:식비', 100]]);
  // 이미 넘은 뒤 / 다른 카테고리 / 수입 / 0원
  assert.deepEqual(budgetCrossings({ ...opts, txs: [e(110000, '교통'), e(1000)], added: e(1000) }), []);
  assert.deepEqual(budgetCrossings({ ...opts, txs: [e(70000, '교통'), e(5000, '교통')], added: e(5000, '교통') }).map((x) => x.key), []);
  assert.deepEqual(budgetCrossings({ ...opts, txs: [e(90000)], added: { type: 'income', amount: 90000 } }), []);
  // 딱 80% 에 닿으면 넘은 것
  assert.deepEqual(budgetCrossings({ budget: 100000, txs: [e(80000)], added: e(80000) }).map((x) => x.level), [80]);
});

test('buildBudgetNote: 80%·100% 문구, 같은 달·단계는 같은 태그, 한글 카테고리끼리 topic 이 다름', () => {
  const [t80] = budgetUsage({ txs: [e(85000)], budget: 100000 });
  const n80 = buildBudgetNote(t80, '2026-11');
  assert.equal(n80.kind, 'budget');
  assert.equal(n80.title, '이번 달 예산의 80%를 썼어요');
  assert.equal(n80.body, '지출 85,000원 / 예산 100,000원 · 남은 돈 15,000원');
  assert.equal(n80.tag, 'budget-2026-11-total-80');
  const [, food] = budgetUsage({ txs: [e(33000)], budget: 1, catBudgets: { '식비': 30000 } });
  const n100 = buildBudgetNote(food, '2026-11');
  assert.equal(n100.title, '식비 예산을 넘었어요');
  assert.equal(n100.body, '지출 33,000원 / 예산 30,000원 (110%) · 3,000원 초과');
  const [, bus] = budgetUsage({ txs: [e(33000, '교통')], budget: 1, catBudgets: { '교통': 30000 } });
  assert.notEqual(pushTopic(n100.tag), pushTopic(buildBudgetNote(bus, '2026-11').tag));
  assert.match(pushTopic(n100.tag), /^[A-Za-z0-9_-]{1,32}$/);
});

const card = { id: 'k1', name: '신한', payDay: 14, closeDay: 31 };
test('카드 청구 계산은 예전과 같음 (cards.js 가 공용 파일을 다시 내보냄)', () => {
  assert.equal(firstBillMonth(card, '2026-11-30'), '2026-12');
  assert.equal(firstBillMonth({ ...card, closeDay: 15 }, '2026-11-16'), '2027-01');
  assert.equal(payDate({ ...card, payDay: 31 }, '2026-02'), '2026-02-28');
  const [b] = cardBills([{ id: 't', type: 'expense', amount: 10000, inst: 3, date: '2026-11-03', cardId: 'k1' }], [card], ['2026-12', '2027-01']);
  assert.deepEqual(b.bills.map((x) => x.total), [3334, 3333]);
  assert.equal(b.remaining, 3333);
});

test('upcomingCardBills·cardDueToday: 2일 안 결제일, 할부 몫·snake_case 칸, 0원 청구 제외', () => {
  const txs = [
    { type: 'expense', amount: 50000, date: '2026-11-05', card_id: 'k1', inst: 1 },
    { type: 'expense', amount: 30000, date: '2026-10-05', card_id: 'k1', inst_months: 3 },
    { type: 'income', amount: 1, date: '2026-11-05', cardId: 'k1' },
  ];
  const k2 = { id: 'k2', name: '빈카드', payDay: 13, closeDay: 31 };
  const up = upcomingCardBills({ cards: [card, k2], txs, today: '2026-12-12' });
  assert.deepEqual(up.map((b) => [b.card.id, b.date, b.total, b.count, b.daysLeft]), [['k1', '2026-12-14', 60000, 2, 2]]);
  assert.equal(cardDueToday({ cards: [card], txs, today: '2026-12-12' }).length, 1);
  assert.equal(cardDueToday({ cards: [card], txs, today: '2026-12-13' }).length, 0); // 하루 전은 매일 알림에선 빠짐
  assert.equal(upcomingCardBills({ cards: [card], txs, today: '2026-12-15' }).length, 0); // 지난 결제일
  // 달을 넘는 경우: 11월 30일에 다음 달 1일 결제
  const c1 = { id: 'k3', name: '월초', payDay: 1, closeDay: 31 };
  const up2 = upcomingCardBills({ cards: [c1], txs: [{ type: 'expense', amount: 7000, date: '2026-11-03', cardId: 'k3' }], today: '2026-11-30' });
  assert.deepEqual(up2.map((b) => [b.ym, b.date, b.daysLeft]), [['2026-12', '2026-12-01', 1]]);
  const n = buildCardDueNote(up[0]);
  assert.deepEqual(n, { kind: 'cardDue', title: '신한 결제일이 2일 뒤예요', body: '12월 14일 청구 예정 60,000원 (2건)', tag: 'card-k1-2026-12', url: '/' });
  assert.equal(buildCardDueNote({ ...up[0], daysLeft: 0 }).title, '신한 결제일이 오늘이에요');
  assert.equal(buildCardDueNote({ ...up[0], daysLeft: 1 }).title, '신한 결제일이 내일이에요');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('pendingAlerts: 처음 넘은 예산·다가오는 카드만, 기억한 건 다시 안 띄움, 100% 면 80% 는 건너뜀', () => {
  const txs = [e(105000, '식비', { date: '2026-12-02' }), e(999999, '식비', { date: '2026-11-02' }), { type: 'expense', amount: 5000, date: '2026-11-05', cardId: 'k1' }];
  const first = pendingAlerts({ txs, budget: 100000, cards: [card], today: '2026-12-12' });
  assert.deepEqual(first.notes.map((n) => n.tag), ['budget-2026-12-total-100', 'card-k1-2026-12']);
  assert.ok(first.seen.has('budget-2026-12-total-80'));
  const again = pendingAlerts({ txs, budget: 100000, cards: [card], today: '2026-12-12', seen: first.seen });
  assert.deepEqual(again.notes, []);
  // 다음 달이면 새로
  assert.deepEqual(pendingAlerts({ txs: [e(90000, '식비', { date: '2027-01-03' })], budget: 100000, today: '2027-01-05', seen: first.seen }).notes.map((n) => n.tag), ['budget-2027-01-total-80']);
});

test('알림 설정: 예산 초과·카드 결제일 기본 켜짐, 끌 수 있음', () => {
  const p = normalizePrefs({});
  assert.equal(p.budget, true);
  assert.equal(p.cardDue, true);
  assert.equal(normalizePrefs({ budget: false, cardDue: 'x' }).budget, false);
  assert.equal(normalizePrefs({ cardDue: 'x' }).cardDue, true);
  assert.equal(shouldSend('budget', { budget: false }), false);
  assert.equal(shouldSend('cardDue', {}), true);
});
