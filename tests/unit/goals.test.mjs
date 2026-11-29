// 저축 목표 (src/lib/goals.js, outbox isValidGoals, 백업·합치기)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalHint, goalMatches, goalProgress, sortGoals } from '../../src/lib/goals.js';
import { isValidGoals, SETTINGS } from '../../src/lib/outbox.js';
import { planSettings } from '../../src/lib/backup.js';
import { mergeSetting } from '../../src/lib/merge.js';

const g = (o = {}) => ({ id: 'g1', name: '여행', target: 1000000, base: 100000, since: '2026-10-01', cat: '저축', tag: null, due: null, ...o });
const e = (amount, date, category = '저축', extra = {}) => ({ type: 'expense', amount, category, date, ...extra });

test('isValidGoals: 형식 검사', () => {
  assert.ok(isValidGoals([]));
  assert.ok(isValidGoals([g(), g({ id: 'g2', cat: null, tag: '여행', due: '2027-03' })]));
  assert.ok(isValidGoals([{ id: 'g3', name: '비상금', target: 1, since: '2026-11-01' }])); // base·cat·tag·due 없어도 됨
  assert.equal(isValidGoals([g(), g()]), false); // 같은 ID
  assert.equal(isValidGoals([g({ name: '  ' })]), false);
  assert.equal(isValidGoals([g({ name: 'a'.repeat(21) })]), false);
  assert.equal(isValidGoals([g({ target: 0 })]), false);
  assert.equal(isValidGoals([g({ base: -1 })]), false);
  assert.equal(isValidGoals([g({ since: '2026-02-30' })]), false);
  assert.equal(isValidGoals([g({ due: '2027-13' })]), false);
  assert.equal(isValidGoals([g({ tag: 'a'.repeat(13) })]), false);
  assert.equal(isValidGoals(Array.from({ length: 21 }, (_, i) => g({ id: `g${i}` }))), false);
  assert.equal(SETTINGS.goals.column, 'goals');
});

test('goalMatches: 만든 날 이후의 지출 중 연결한 카테고리 또는 태그', () => {
  assert.ok(goalMatches(g(), e(1, '2026-10-01')));
  assert.equal(goalMatches(g(), e(1, '2026-09-30')), false); // 만들기 전
  assert.equal(goalMatches(g(), { ...e(1, '2026-10-05'), type: 'income' }), false);
  assert.equal(goalMatches(g(), e(1, '2026-10-05', '식비')), false);
  assert.ok(goalMatches(g({ cat: null, tag: '여행' }), e(1, '2026-10-05', '교통', { tags: ['여행'] })));
  assert.equal(goalMatches(g({ cat: null }), e(1, '2026-10-05')), false); // 연결 없음
});

test('goalProgress: 모은 돈·남은 돈·이번 달·매달 모을 돈', () => {
  const txs = [e(200000, '2026-10-10'), e(300000, '2026-11-02'), e(50000, '2026-11-03', '식비')];
  let p = goalProgress(g({ due: '2027-01' }), txs, '2026-11-15');
  assert.deepEqual([p.saved, p.left, p.pct, p.thisMonth, p.monthsLeft, p.perMonth, p.reached, p.overdue], [600000, 400000, 60, 300000, 3, 133334, false, false]);
  assert.equal(goalHint(p, g({ due: '2027-01' })), '2027년 1월까지 매달 133,334원씩');
  // 목표 달이 이번 달
  p = goalProgress(g({ due: '2026-11' }), txs, '2026-11-15');
  assert.equal(goalHint(p, g({ due: '2026-11' })), '이번 달 안에 400,000원 더 모으면 돼요');
  // 목표 달이 지남
  p = goalProgress(g({ due: '2026-10' }), txs, '2026-11-15');
  assert.ok(p.overdue);
  assert.match(goalHint(p, g({ due: '2026-10' })), /목표 달이 지났어요 · 400,000원 남음/);
  // 목표 달 없음
  p = goalProgress(g(), txs, '2026-11-15');
  assert.equal(goalHint(p, g()), '400,000원 남았어요');
  // 달성 (넘쳐도 100%)
  p = goalProgress(g({ target: 500000, due: '2026-10' }), txs, '2026-11-15');
  assert.deepEqual([p.reached, p.pct, p.left, p.overdue, p.perMonth], [true, 100, 0, false, null]);
  assert.equal(goalHint(p, g()), '🎉 목표를 이뤘어요!');
});

test('sortGoals: 진행 중(목표 달 가까운 순, 없으면 뒤) → 달성', () => {
  const goals = [g({ id: 'a', due: null }), g({ id: 'b', target: 1 }), g({ id: 'c', due: '2027-05' }), g({ id: 'd', due: '2026-12' })];
  assert.deepEqual(sortGoals(goals, [], '2026-11-15').map((x) => x.goal.id), ['d', 'c', 'a', 'b']);
});

test('백업 복원·충돌 합치기: 목표는 ID 기준', () => {
  const cur = { goals: [g({ id: 'a' })] };
  assert.deepEqual(planSettings(cur, { goals: [g({ id: 'a', name: '바뀜' }), g({ id: 'b' })] }).map((x) => [x.kind, x.value.map((v) => v.id + v.name)]),
    [['goals', ['a여행', 'b여행']]]);
  const base = [g({ id: 'a' })];
  const m = mergeSetting('goals', base, [...base, g({ id: 'b' })], [...base, g({ id: 'c' })]);
  assert.ok(m.ok);
  assert.deepEqual(m.value.map((x) => x.id).sort(), ['a', 'b', 'c']);
});
