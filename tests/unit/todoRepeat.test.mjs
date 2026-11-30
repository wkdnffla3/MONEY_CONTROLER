import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, checkId, dowOf, endOfCount, isOn, lastOn, mondayOf, nextOn, pendingDate, ruleText, sameSchedule, streak } from '../../src/lib/todoRepeat.js';
import { addMonths, dueCount, lateTodos, monthWeeks, splitTodos, todosOn } from '../../src/lib/todos.js';
import { EMPTY_STATE, applyQueue, coalesce, isValidOp, isValidTodo, isValidTodoCheck, isValidTodoRule, readCache, sameTarget, withBase, writeCache } from '../../src/lib/outbox.js';

const R = (o) => ({ freq: 'day', every: 1, active: true, end: null, count: null, from: null, ...o });
const T = (rule, due = '2026-11-02', o = {}) => ({ title: 't', memo: '', due, memberId: null, done: false, doneAt: null, createdAt: 1, rule, ...o });
const days = (t, from, n) => Array.from({ length: n }, (_, i) => addDays(from, i)).filter((d) => isOn(t, d));
const chk = (id, ...dates) => Object.fromEntries(dates.map((d) => [checkId(id, d), { todoId: id, date: d, status: 'done', by: null, at: 1 }]));
const skip = (id, d) => ({ [checkId(id, d)]: { todoId: id, date: d, status: 'skip', by: null, at: 1 } });

test('날짜 계산', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(dowOf('2026-11-30'), 1);
  assert.equal(mondayOf('2026-11-29'), '2026-11-23');
  assert.equal(mondayOf('2026-11-30'), '2026-11-30');
  assert.equal(dowOf('1969-12-28'), 0);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
  const w = monthWeeks('2026-11');
  assert.equal(w.length, 5);
  assert.deepEqual([w[0][0], w[4][1], w[4][2]], ['2026-11-01', '2026-11-30', null]);
});

test('매일·N일마다: 시작 전·끝난 뒤·멈춤', () => {
  assert.deepEqual(days(T(R({ every: 3 })), '2026-10-30', 12), ['2026-11-02', '2026-11-05', '2026-11-08']);
  assert.deepEqual(days(T(R({ end: '2026-11-03' })), '2026-11-01', 5), ['2026-11-02', '2026-11-03']);
  assert.deepEqual(days(T(R({ active: false })), '2026-11-01', 5), []);
  assert.deepEqual(days(T(R({ from: '2026-11-04' })), '2026-11-01', 5), ['2026-11-04', '2026-11-05']);
});

test('매주: 요일, 격주는 시작한 주 기준(월~일)', () => {
  assert.deepEqual(days(T(R({ freq: 'week', days: [1, 3] })), '2026-11-02', 10), ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11']);
  // 수요일 시작, 격주 월·일: 같은 주의 일요일은 있고 다음 월요일은 쉬는 주
  assert.deepEqual(days(T(R({ freq: 'week', every: 2, days: [0, 1] }), '2026-11-04'), '2026-11-02', 22), ['2026-11-08', '2026-11-16', '2026-11-22']);
});

test('매달: 31일 = 말일, 30일은 2월에 말일, n째 주·마지막 요일', () => {
  assert.deepEqual(days(T(R({ freq: 'month', day: 31 }), '2027-01-31'), '2027-01-01', 120), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.ok(isOn(T(R({ freq: 'month', day: 30 }), '2028-01-30'), '2028-02-29'));
  assert.deepEqual(days(T(R({ freq: 'month', every: 2, day: 2 })), '2026-11-01', 70), ['2026-11-02', '2027-01-02']);
  assert.deepEqual(days(T(R({ freq: 'month', nth: 2, dow: 6 }), '2026-11-01'), '2026-11-01', 45), ['2026-11-14', '2026-12-12']);
  assert.deepEqual(days(T(R({ freq: 'month', nth: 5, dow: 1 }), '2026-11-01'), '2026-11-01', 60), ['2026-11-30', '2026-12-28']);
});

test('매년: 2월 29일은 평년엔 28일', () => {
  const t = T(R({ freq: 'year' }), '2028-02-29');
  assert.ok(isOn(t, '2029-02-28') && isOn(t, '2032-02-29') && !isOn(t, '2032-02-28'));
  assert.equal(nextOn(T(R({ freq: 'year', every: 2 }), '2026-03-01'), '2026-03-02'), '2028-03-01');
});

test('앞뒤 날짜 찾기, 횟수 → 마지막 날짜', () => {
  const t = T(R({ freq: 'week', days: [1] }));
  assert.equal(lastOn(t, '2026-11-08'), '2026-11-02');
  assert.equal(lastOn(t, '2026-11-01'), null);
  assert.equal(nextOn(t, '2026-11-03'), '2026-11-09');
  assert.equal(nextOn(T(R({ end: '2026-11-03' })), '2026-11-04'), null);
  assert.equal(endOfCount(R({ freq: 'week', days: [1, 3] }), '2026-11-02', 3), '2026-11-09');
  assert.equal(endOfCount(R({ freq: 'month', day: 31 }), '2026-11-02', 1), '2026-11-30');
});

test('지금 할 차례는 하나만: 안 하고 지나가도 쌓이지 않음', () => {
  const t = T(R());
  assert.equal(pendingDate('a', t, {}, '2026-11-10'), '2026-11-10');
  assert.equal(pendingDate('a', t, chk('a', '2026-11-10'), '2026-11-10'), null);
  const m = T(R({ freq: 'month', day: 25 }));
  assert.equal(pendingDate('a', m, {}, '2026-11-30'), '2026-11-25'); // 다음 차례까지 지난 할 일로 남음
  assert.equal(pendingDate('a', m, skip('a', '2026-11-25'), '2026-11-30'), null);
  assert.equal(pendingDate('a', T(R({ end: '2026-11-02' }), '2026-11-02'), {}, '2028-01-01'), null); // 기록 범위 밖
});

test('연속 달성: 오늘 아직이어도 유지, 건너뛴 날은 세지 않고 이어짐, 빠지면 끊김', () => {
  const t = T(R());
  const c = { ...chk('a', '2026-11-06', '2026-11-08', '2026-11-09'), ...skip('a', '2026-11-07') };
  assert.equal(streak('a', t, c, '2026-11-10'), 3);
  assert.equal(streak('a', t, { ...c, ...chk('a', '2026-11-10') }, '2026-11-10'), 4);
  assert.equal(streak('a', t, c, '2026-11-11'), 0);
  assert.equal(streak('b', t, c, '2026-11-10'), 0);
});

test('목록: 전체·하루·지난 것·탭 숫자', () => {
  const todos = { a: T(R()), m: T(R({ freq: 'month', day: 25 })), n: T(undefined, '2026-11-30'), x: T(undefined, null), p: T(R({ active: false })) };
  const s = splitTodos(todos, {}, '2026-11-30');
  assert.deepEqual(s.open.map((t) => t.key), ['m@2026-11-25', 'a@2026-11-30', 'n', 'x']);
  assert.deepEqual(s.rules.map((t) => t.id), ['a', 'm', 'p']);
  assert.equal(dueCount(todos, '2026-11-30', {}), 3);
  assert.deepEqual(lateTodos(todos, {}, '2026-11-30').map((t) => t.id), ['m']);
  const c = chk('a', '2026-11-30');
  assert.equal(dueCount(todos, '2026-11-30', c), 2);
  assert.deepEqual(splitTodos(todos, c, '2026-11-30').done.map((t) => t.key), ['a@2026-11-30']);
  assert.deepEqual(todosOn(todos, c, '2026-11-30').map((t) => [t.key, t.done]), [['n', false], ['a@2026-11-30', true]]);
  // 규칙에 없는 날짜라도 기록이 있으면 보임 (규칙을 고친 뒤의 옛 기록, 멈춘 규칙)
  assert.deepEqual(todosOn(todos, chk('p', '2026-11-10'), '2026-11-10').map((t) => t.id), ['a', 'p']);
});

test('설명 글', () => {
  assert.equal(ruleText(R({ freq: 'week', days: [5, 1, 2, 3, 4] }), '2026-11-02'), '매주 평일');
  assert.equal(ruleText(R({ freq: 'week', every: 2, days: [0, 3] }), '2026-11-02'), '2주마다 수·일');
  assert.equal(ruleText(R({ freq: 'month', day: 31 }), '2026-11-02'), '매달 말일');
  assert.equal(ruleText(R({ freq: 'month', nth: 5, dow: 6 }), '2026-11-02'), '매달 마지막 토요일');
  assert.equal(ruleText(R({ freq: 'year', end: '2030-01-01' }), '2026-11-02'), '매년 11월 2일 · 2030.01.01까지');
  assert.ok(sameSchedule(T(R()), T(R({ end: '2027-01-01', active: false }))));
  assert.ok(!sameSchedule(T(R()), T(R({ every: 2 }))));
});

test('값 검사: 규칙·기록', () => {
  for (const ok of [R(), R({ freq: 'week', days: [0] }), R({ freq: 'month', day: 31 }), R({ freq: 'month', nth: 5, dow: 0 }), R({ freq: 'year', count: 200, end: '2030-01-01' })]) assert.ok(isValidTodoRule(ok));
  for (const bad of [null, [], R({ freq: 'x' }), R({ freq: 'toString' }), R({ every: 0 }), R({ every: 100 }), R({ freq: 'week', days: [] }), R({ freq: 'week', days: [7] }), R({ freq: 'week', days: [1, 1] }),
    R({ freq: 'week' }), R({ freq: 'month' }), R({ freq: 'month', day: 32 }), R({ freq: 'month', nth: 6, dow: 0 }), R({ active: 1 }), R({ end: 'x' }), R({ count: 0 }), R({ from: '2026-02-30' })]) assert.equal(isValidTodoRule(bad), false, JSON.stringify(bad));
  assert.ok(isValidTodo(T(R())));
  assert.equal(isValidTodo(T(R(), null)), false); // 시작일 없는 반복
  const c = chk('a', '2026-11-02')['tc-a-2026-11-02'];
  assert.ok(isValidTodoCheck(c));
  assert.equal(isValidTodoCheck({ ...c, status: 'x' }), false);
  assert.ok(isValidOp({ opId: '1', kind: 'todoCheck', id: 'tc-a-2026-11-02', data: c }));
});

test('보낼 목록·캐시: 같은 날짜 기록은 하나로, 버전 확인 없음', () => {
  const id = checkId('a', '2026-11-02');
  const on = { opId: '1', kind: 'todoCheck', id, data: chk('a', '2026-11-02')[id] };
  const off = { opId: '2', kind: 'todoCheckDel', id };
  assert.deepEqual(coalesce([on], off), [off]);
  assert.equal(sameTarget(on, { kind: 'todo', id }), false);
  assert.equal(withBase(on, [], {}, EMPTY_STATE).base, undefined);
  assert.deepEqual(Object.keys(applyQueue(EMPTY_STATE, [on]).todoChecks), [id]);
  assert.deepEqual(applyQueue(applyQueue(EMPTY_STATE, [on]), [off]).todoChecks, {});
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
  writeCache('u', { ...EMPTY_STATE, todos: { a: T(R()), b: T({ freq: 'week' }) }, todoChecks: { [id]: on.data, x: {} } }, true);
  assert.deepEqual(Object.keys(readCache('u').todoChecks), [id]);
  assert.deepEqual(Object.keys(readCache('u').todos), ['a']);
});
