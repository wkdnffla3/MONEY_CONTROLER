// 할 일 알림·납부일·가계부 기록·백업 (025·026)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTodoNote } from '../../supabase/functions/_shared/todoNote.js';
import { normalizePrefs, shouldSend } from '../../supabase/functions/_shared/notifyMessage.js';
import { moneyDays } from '../../src/lib/todoMoney.js';
import { payTxIdOf } from '../../src/lib/todos.js';
import { buildBackup, parseBackup, planRestore } from '../../src/lib/backup.js';
import { EMPTY_STATE, isValidTodo, isValidTodoPay } from '../../src/lib/outbox.js';

const T = (o = {}) => ({ title: 't', memo: '', due: null, memberId: null, done: false, doneAt: null, createdAt: 1, ...o });
const rule = { freq: 'day', every: 1, active: true, end: null, count: null, from: null };
const today = '2026-12-02';

test('알림 내용: 오늘·지난 것, 세 개까지 이름, 없으면 안 보냄', () => {
  assert.equal(buildTodoNote({ todos: { a: T(), b: T({ due: '2026-12-03' }), c: T({ due: today, done: true }) }, today }), null);
  const n = buildTodoNote({ todos: { a: T({ title: '가', due: today }), b: T({ title: '나', due: '2026-12-01' }), c: T({ title: '다', due: '2026-11-01' }), r: T({ title: '라', due: '2026-11-01', rule }) }, today });
  assert.deepEqual([n.title, n.body, n.tag, n.url, n.kind], ['오늘 할 일 2개 · 지난 할 일 2개', '가, 라, 나 외 1개', 'todo-2026-12-02', '/#todo', 'todo']);
  assert.equal(buildTodoNote({ todos: { r: T({ due: '2026-11-01', rule }) }, checks: { 'tc-r-2026-12-02': { status: 'done' } }, today }), null);
});

test('알림 대상: 사람을 정한 기기는 내 것과 공동, 지운 사람은 무시, 잘못된 규칙은 건너뜀', () => {
  const todos = { a: T({ title: '내것', due: today, memberId: 'm1' }), b: T({ title: '남것', due: today, memberId: 'm2' }), c: T({ title: '공동', due: today }), d: T({ title: '지운사람', due: today, memberId: 'x' }),
    bad: T({ due: today, rule: { freq: 'week', every: 1, active: true } }) };
  const members = [{ id: 'm1' }, { id: 'm2' }];
  assert.equal(buildTodoNote({ todos, today, me: 'm1', members }).body, '내것, 공동, 지운사람');
  assert.equal(buildTodoNote({ todos, today, me: 'gone', members }).title, '오늘 할 일 4개');
  assert.equal(buildTodoNote({ todos, today }).title, '오늘 할 일 4개');
});

test('알림 설정값', () => {
  const d = normalizePrefs({});
  assert.deepEqual([d.todo, d.todoHour, d.todoMe], [true, 8, null]);
  const p = normalizePrefs({ todo: false, todoHour: 21, todoMe: 'm1' });
  assert.deepEqual([p.todo, p.todoHour, p.todoMe], [false, 21, 'm1']);
  for (const h of [24, -1, 1.5, '8']) assert.equal(normalizePrefs({ todoHour: h }).todoHour, 8);
  assert.equal(normalizePrefs({ todoMe: 'x'.repeat(65) }).todoMe, null);
  assert.equal(shouldSend('todo', { todo: false }), false);
});

test('납부일: 카드 청구액이 있는 달만, 반복 지출은 오늘 이후·아직 기록 전인 것만', () => {
  const card = { id: 'k', name: '신한', payDay: 14, closeDay: 31, color: 0 };
  const tx = (o) => ({ id: 'x', type: 'expense', amount: 30000, date: '2026-11-05', cardId: 'k', inst: 1, ...o });
  const r = (o) => ({ id: 'r', type: 'expense', amount: 50000, category: '주거', memo: '월세', memberId: 'm1', day: 31, start: '2026-01', end: null, last: '2026-11', active: true, ...o });
  const m = moneyDays({ txs: [tx()], cards: [card], recurring: [r(), r({ id: 'p', active: false }), r({ id: 'i', type: 'income' }), r({ id: 'late', day: 1, last: null })], from: '2026-12-01', to: '2027-01-31', today });
  assert.deepEqual(Object.keys(m).sort(), ['2026-12-14', '2026-12-31', '2027-01-01', '2027-01-31']);
  assert.deepEqual([m['2026-12-14'][0].label, m['2026-12-14'][0].amount], ['신한 결제일', 30000]);
  assert.deepEqual([m['2026-12-31'][0].label, m['2026-12-31'][0].memberId], ['월세', 'm1']);
  assert.deepEqual(moneyDays({ txs: [tx()], cards: [card], recurring: [r({ last: '2026-12' })], from: '2026-12-15', to: '2026-12-31', today }), {});
  assert.deepEqual(Object.keys(moneyDays({ recurring: [r({ end: '2026-12' })], from: '2026-12-01', to: '2027-02-28', today })), ['2026-12-31']);
});

test('가계부 기록 값 검사, 고정 ID', () => {
  assert.ok(isValidTodoPay({ amount: 0, category: '식비', cardId: null }));
  for (const bad of [{ amount: -1, category: '식비' }, { amount: 1.5, category: '식비' }, { amount: 1, category: '' }, { amount: 1, category: 'ㄱ'.repeat(21) }, { amount: 1, category: '식비', cardId: 3 }, [], 'x']) assert.equal(isValidTodoPay(bad), false);
  assert.equal(isValidTodo(T({ pay: { amount: -1, category: 'x' } })), false);
  const id = '88305d2a-3852-4ebc-ac8e-59d857dff768';
  assert.equal(payTxIdOf(id, null), `todo-${id}`);
  assert.ok(payTxIdOf(id, today).endsWith(today) && payTxIdOf(id, today).length <= 64);
});

test('백업·복원: 할 일과 기록, 예전(1) 백업, 망가진 줄, 다른 가계부', () => {
  const pay = { amount: 1000, category: '식비', cardId: null };
  const view = { ...EMPTY_STATE, todos: { a: T({ due: '2026-11-01', rule }), b: T({ pay }) },
    todoChecks: { 'tc-a-2026-12-01': { todoId: 'a', date: '2026-12-01', status: 'done', by: 'm1', at: 5 }, 'tc-gone-2026-12-01': { todoId: 'gone', date: '2026-12-01', status: 'done', by: null, at: 5 } } };
  const json = JSON.stringify(buildBackup(view, { ledgerId: 'L1' }));
  const p = parseBackup(json);
  assert.ok(p.ok);
  assert.equal(p.backup.todos.length, 2);
  assert.deepEqual(p.backup.todoChecks.map(([id]) => id), ['tc-a-2026-12-01']); // 지운 할 일의 기록은 빼고
  const same = planRestore(p.backup, view);
  assert.deepEqual([same.todos, same.todoChecks, same.count.todosSame], [[], [], 2]); // 빈 칸(rule·pay 없음)도 같은 것으로
  const empty = planRestore(p.backup, EMPTY_STATE);
  assert.deepEqual([empty.todos.length, empty.todoChecks.length, empty.count.todosNew], [2, 1, 2]);
  const changed = { ...view, todos: { ...view.todos, b: T({ title: '바뀜' }) }, todoChecks: { 'tc-a-2026-12-01': { todoId: 'a', date: '2026-12-01', status: 'skip', by: null, at: 9 } } };
  assert.deepEqual([planRestore(p.backup, changed).todos.length, planRestore(p.backup, changed).todoChecks.length], [0, 0]);
  const over = planRestore(p.backup, changed, { overwrite: true });
  assert.deepEqual([over.todos.map(([id]) => id), over.todoChecks.length], [['b'], 1]);
  const other = planRestore(p.backup, EMPTY_STATE, { sameLedger: false, ledgerId: 'L2' });
  const newId = other.todos[0][0];
  assert.match(newId, /^rb-/);
  assert.deepEqual([other.todoChecks[0][0], other.todoChecks[0][1].todoId], [`tc-${newId}-2026-12-01`, newId]);
  assert.deepEqual(planRestore(p.backup, EMPTY_STATE, { sameLedger: false, ledgerId: 'L2' }).todos[0][0], newId);
  const old = parseBackup('{"format":"ledger-backup","version":1,"transactions":[],"items":[],"settings":{}}');
  assert.deepEqual([old.ok, old.backup.todos, planRestore(old.backup, view).todos], [true, [], []]);
  const evil = parseBackup(JSON.stringify({ format: 'ledger-backup', version: 2, todos: [{ id: 'x', ...T({ title: '' }) }, { id: 'y', ...T(), hacked: 1 }, null], todoChecks: [{ todoId: 'zz', date: '2026-12-01', status: 'done', at: 1 }, { todoId: 'y', date: 'bad', status: 'done', at: 1 }] }));
  assert.equal(evil.invalid.todos, 2);
  assert.equal('hacked' in evil.backup.todos[0][1], false);
  assert.deepEqual(evil.backup.todoChecks, []);
});
