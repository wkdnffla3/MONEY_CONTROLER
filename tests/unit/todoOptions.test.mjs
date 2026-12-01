// 할 일 추가 설정(027): 완료한 날 기준, 번갈아, 이번 것만, 주·월 목표, 달성률, 시각·담당 알림
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addUnits, assigneeOf, checkId, keepTurn, nextDue, occurrencesOn, occView, pending, rolled, ruleText, streak, unrolled } from '../../src/lib/todoRepeat.js';
import { achievement, dueCount, goalEnd, goalsOn, splitTodos, todosOn } from '../../src/lib/todos.js';
import { ALARM_LATE, dueAlarms, newAssignees, buildAssignNote, timeText } from '../../supabase/functions/_shared/todoAlarm.js';
import { buildTodoNote } from '../../supabase/functions/_shared/todoNote.js';
import { isValidTodo, isValidTodoOpts, needsOpts } from '../../src/lib/outbox.js';

const R = (o) => ({ freq: 'day', every: 1, active: true, end: null, count: null, from: null, ...o });
const T = (o = {}) => ({ title: 't', memo: '', due: null, memberId: null, done: false, doneAt: null, createdAt: 1, ...o });
const chk = (id, date, o = {}) => ({ [checkId(id, date)]: { todoId: id, date, status: 'done', by: null, at: 1, ...o } });
const D = '2026-12-02'; // 수

test('완료한 날 기준: 완료일부터 다시 셈, 되돌리기, 말일, 한 번에 하나', () => {
  assert.equal(addUnits('2026-01-31', 'month', 1), '2026-02-28');
  assert.equal(addUnits('2028-02-29', 'year', 1), '2029-02-28');
  assert.equal(addUnits('2026-12-31', 'month', 2), '2027-02-28');
  const t = T({ due: '2026-11-20', rule: R({ every: 30, after: true }), opts: { turn: ['a', 'b'] } });
  assert.deepEqual(pending('x', t, {}, D), [{ occ: '2026-11-20', due: '2026-11-20' }]);
  const n = rolled(t, D);
  assert.equal(n.due, '2027-01-01');
  assert.deepEqual([assigneeOf(t, t.due), assigneeOf(n, n.due)], ['a', 'b']);
  assert.deepEqual(pending('x', n, chk('x', D), D), []);
  const back = unrolled(n, D);
  assert.deepEqual([back.due, back.opts.turn], ['2026-11-20', ['a', 'b']]);
  assert.equal(unrolled(n, '2026-12-01'), null);
  assert.equal(ruleText(t.rule, t.due), '끝낸 날부터 30일 뒤');
  assert.deepEqual(todosOn({ x: n }, chk('x', D), D).map((r) => [r.occ, r.done]), [[D, true]]);
  assert.deepEqual(todosOn({ x: n }, {}, '2027-01-01').map((r) => r.done), [false]);
  assert.deepEqual(pending('x', { ...t, rule: { ...t.rule, active: false } }, {}, D), []);
  assert.deepEqual(pending('x', { ...t, rule: { ...t.rule, end: '2026-11-19' } }, {}, D), []);
  assert.ok(isValidTodo(n));
  assert.equal(isValidTodo({ ...t, rule: R({ after: true, count: 3 }) }), false);
});

test('번갈아: 차례마다 돌아감, 간격·요일, 다시 시작해도 다음 사람부터', () => {
  const t = T({ due: '2026-12-01', rule: R(), opts: { turn: ['a', 'b', 'c'] } });
  assert.deepEqual([0, 1, 2, 3].map((k) => assigneeOf(t, addDays('2026-12-01', k))), ['a', 'b', 'c', 'a']);
  const w = T({ due: '2026-11-30', rule: R({ freq: 'week', days: [1, 3] }), opts: { turn: ['a', 'b'] } });
  assert.deepEqual(['2026-11-30', '2026-12-02', '2026-12-07'].map((d) => assigneeOf(w, d)), ['a', 'b', 'a']);
  const e = T({ due: '2026-12-01', rule: R({ every: 3, from: '2026-12-05' }), opts: { turn: ['a', 'b'] } });
  assert.deepEqual(['2026-12-07', '2026-12-10'].map((d) => assigneeOf(e, d)), ['a', 'b']);
  assert.deepEqual(keepTurn('x', t, chk('x', '2026-12-02')).turn, ['c', 'a', 'b']);
  assert.deepEqual(keepTurn('x', t, {}).turn, ['a', 'b', 'c']);
  // 순서가 바뀌어도 이미 한 것은 한 사람 것으로
  const r = { ...t, rule: R({ from: D }) };
  assert.equal(todosOn({ x: r }, chk('x', '2026-12-01', { by: 'b' }), '2026-12-01')[0].memberId, 'b');
});

test('이번 것만: 옮긴 날에 보이고 원래 날에선 빠짐, 다른 날은 그대로, 탭 숫자·연속', () => {
  const t = T({ due: '2026-11-30', rule: R(), opts: { ex: { [D]: { title: '바꿈', memberId: 'b' }, '2026-12-01': { date: D }, '2026-12-03': { date: '2026-12-10' }, '2020-01-01': { date: D } } } });
  assert.deepEqual(occurrencesOn(t, '2026-12-01'), []);
  assert.deepEqual(occurrencesOn(t, D), [D, '2026-12-01']);
  assert.deepEqual([occView(t, D).title, occView(t, D).memberId, occView(t, '2026-12-04').title], ['바꿈', 'b', 't']);
  assert.deepEqual(pending('x', t, {}, D).map((p) => p.occ), [D, '2026-12-01']);
  assert.equal(dueCount({ x: t }, D, {}), 2);
  assert.deepEqual(pending('x', t, chk('x', '2026-12-01'), D).map((p) => p.occ), [D]);
  assert.deepEqual(pending('x', t, {}, '2026-12-03').map((p) => p.occ), [D, '2026-12-01']); // 3일 차례를 뒤로 옮겼으므로 2일 것들이 남음
  assert.deepEqual(pending('x', t, {}, '2026-12-04').map((p) => p.occ), ['2026-12-04']); // 다음 차례가 오면 옮긴 것도 쌓이지 않음
  assert.equal(nextDue(t, '2026-12-03'), '2026-12-04');
  const s = splitTodos({ x: t }, {}, D);
  assert.deepEqual(s.open.map((r) => [r.occ, r.due]), [[D, D], ['2026-12-01', D]]);
  const c = { ...chk('x', '2026-11-30'), ...chk('x', '2026-12-01'), ...chk('x', D) };
  assert.equal(streak('x', t, c, '2026-12-03'), 3); // 뒤로 옮긴 차례는 끊긴 게 아님
  assert.deepEqual(todosOn({ x: t }, chk('x', '2026-12-01'), '2026-12-01'), []);
});

test('주·월 목표: 그 주·달의 끝이 마감, 날짜별 목록에는 안 나옴', () => {
  assert.deepEqual([goalEnd('week', D), goalEnd('month', D), goalEnd('month', '2028-02-10')], ['2026-12-06', '2026-12-31', '2028-02-29']);
  const todos = { w: T({ due: '2026-12-06', opts: { goal: 'week' } }), m: T({ due: '2026-12-31', opts: { goal: 'month' } }), p: T({ due: '2026-12-06' }) };
  assert.deepEqual(goalsOn(todos, D).map((t) => t.id), ['m', 'w']);
  assert.deepEqual(todosOn(todos, {}, '2026-12-06').map((t) => t.id), ['p']);
  assert.equal(isValidTodo(T({ opts: { goal: 'week' } })), false);
  assert.equal(isValidTodo(T({ due: D, rule: R(), opts: { goal: 'week' } })), false);
});

test('달성률: 오늘 전 것과 끝낸 것만, 건너뛴 것 제외, 담당별', () => {
  const todos = { a: T({ due: '2026-12-01', memberId: 'a', done: true }), b: T({ due: D, memberId: 'b' }), c: T({ due: '2026-12-01', memberId: 'b' }),
    r: T({ due: '2026-11-30', rule: R(), opts: { turn: ['a', 'b'] } }), f: T({ due: '2026-12-05', done: true }) };
  const checks = { ...chk('r', '2026-11-30'), ...chk('r', '2026-12-01', { status: 'skip' }) };
  const r = achievement(todos, checks, '2026-11-30', '2026-12-06', D);
  assert.deepEqual([r.done, r.total], [3, 4]); // a, 30일 반복, f 완료 / c 안 함
  assert.deepEqual(r.by, { a: { total: 2, done: 2 }, b: { total: 1, done: 0 }, '': { total: 1, done: 1 } });
  assert.equal(achievement(todos, checks, '2025-10-01', '2025-10-31', D), null);
});

test('시각 알림: 15분 안, 미리 알림, 완료·건너뛴 것·목표·남의 것 제외, 이번 것만', () => {
  const at = (h, m = 0) => h * 60 + m;
  const todos = { a: T({ title: '약', due: D, opts: { at: '19:00' } }), b: T({ due: '2026-12-03', opts: { at: '00:05', before: 10 } }), c: T({ due: '2026-12-03', opts: { at: '19:00', before: 1440 } }),
    d: T({ due: D, done: true, opts: { at: '19:00' } }), g: T({ due: D, opts: { at: '19:00', goal: 'week' } }), o: T({ due: D, memberId: 'm2', opts: { at: '19:00' } }),
    bad: T({ due: D, rule: { freq: 'week', every: 1, active: true }, opts: { at: '19:00' } }), bad2: T({ due: D, opts: { at: 'x' } }) };
  const run = (minutes, o = {}) => dueAlarms({ todos, today: D, minutes, ...o }).map((x) => x.key.split('|')[0]);
  assert.deepEqual(run(at(18, 59)), []);
  assert.deepEqual(run(at(19)), ['a', 'c', 'o']);
  assert.deepEqual(run(at(19) + ALARM_LATE), []);
  assert.deepEqual(run(at(23, 55)), ['b']);
  assert.deepEqual(run(at(19), { me: 'm1', members: [{ id: 'm1' }, { id: 'm2' }] }), ['a', 'c']);
  const [n] = dueAlarms({ todos, today: D, minutes: at(19) });
  assert.deepEqual([n.note.title, n.note.body, n.note.kind, n.note.url], ['⏰ 약', '오늘 오후 7시', 'todoAt', '/#todo']);
  // 자정을 넘겨 늦게 확인해도
  assert.equal(dueAlarms({ todos: { a: T({ due: D, opts: { at: '23:55' } }) }, today: '2026-12-03', minutes: 5 }).length, 1);
  const r = { r: T({ due: '2026-12-01', rule: R(), opts: { at: '08:00', ex: { [D]: { at: '09:30' }, '2026-12-03': { at: null } } } }) };
  const on = (today, m, checks = {}) => dueAlarms({ todos: r, checks, today, minutes: m }).length;
  assert.deepEqual([on('2026-12-01', at(8)), on(D, at(8)), on(D, at(9, 30)), on('2026-12-03', at(8))], [1, 0, 1, 0]);
  assert.equal(on(D, at(9, 30), chk('r', D, { status: 'skip' })), 0);
  assert.deepEqual(['00:00', '12:00', '21:30'].map(timeText), ['오전 12시', '오후 12시', '오후 9시 30분']);
});

test('담당 알림: 새로 맡은 사람만, 맡긴 사람·끝낸 것 제외', () => {
  const t = T({ title: '청소', memberId: 'b', opts: { by: 'a' } });
  assert.deepEqual(newAssignees(t, null), ['b']);
  assert.deepEqual(newAssignees(t, { ...t, title: 'x' }), []);
  assert.deepEqual(newAssignees({ ...t, opts: { by: 'b' } }, null), []);
  assert.deepEqual(newAssignees({ ...t, done: true }, null), []);
  assert.deepEqual(newAssignees(T({ due: D, rule: R(), opts: { turn: ['a', 'b', 'c'], by: 'a' } }), null), ['b', 'c']);
  assert.deepEqual(newAssignees(T({ due: D, rule: R(), memberId: 'a', opts: { by: 'a', ex: { [D]: { memberId: 'c' } } } }), T({ memberId: 'a' })), ['c']);
  assert.equal(buildAssignNote('x', t, [{ id: 'a', name: '민지' }]).title, '민지님이 할 일을 맡겼어요');
  assert.equal(buildAssignNote('x', t, []).title, '새 할 일을 맡았어요');
});

test('모아 보내는 알림: 번갈아·이번 것만 반영', () => {
  const members = [{ id: 'a' }, { id: 'b' }];
  const todos = { r: T({ title: '설거지', due: '2026-12-01', rule: R(), opts: { turn: ['a', 'b'], ex: { '2026-12-03': { title: '대청소', memberId: 'b' } } } }) };
  assert.equal(buildTodoNote({ todos, today: D, me: 'a', members }), null);
  assert.equal(buildTodoNote({ todos, today: D, me: 'b', members }).body, '설거지');
  assert.equal(buildTodoNote({ todos, today: '2026-12-03', me: 'b', members }).body, '대청소');
});

test('값 검사', () => {
  for (const ok of [{}, { goal: 'month' }, { at: '00:00', before: 1440 }, { turn: ['a', 'b'] }, { ex: { [D]: { title: 'x', date: D, at: null, memberId: null } } }, { by: null }]) assert.ok(isValidTodoOpts(ok), JSON.stringify(ok));
  for (const bad of [null, [], { goal: 'x' }, { at: '24:00' }, { at: 9 }, { before: 5 }, { turn: ['a'] }, { turn: ['a', 'a'] }, { turn: 'ab' }, { ex: [] }, { ex: { x: {} } }, { ex: { [D]: { title: ' ' } } }, { ex: { [D]: { date: 'x' } } }, { ex: { [D]: null } },
    { ex: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [addDays(D, i), {}])) }]) assert.equal(isValidTodoOpts(bad), false, JSON.stringify(bad));
  assert.deepEqual([needsOpts(null), needsOpts({ by: 'a' }), needsOpts({ by: 'a', at: '09:00' })], [false, false, true]);
});
