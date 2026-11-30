import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueCount, dueLabel, nextDay, splitTodos, toggled, whoToMember } from '../../src/lib/todos.js';
import { applyQueue, coalesce, isValidOp, isValidTodo, readCache, setVer, withBase, writeCache, EMPTY_STATE } from '../../src/lib/outbox.js';

const T = (o = {}) => ({ title: '청소', memo: '', due: null, memberId: null, done: false, doneAt: null, createdAt: 1, ...o });

test('값 검사', () => {
  assert.ok(isValidTodo(T({ due: '2028-02-29', memberId: 'm1', done: true, doneAt: 5 })));
  for (const bad of [{ title: ' ' }, { title: 'ㄱ'.repeat(101) }, { memo: 'ㄱ'.repeat(201) }, { due: '2026-02-30' }, { due: '' }, { memberId: '' },
    { done: 1 }, { doneAt: -1 }, { doneAt: 1.5 }, { createdAt: '1' }, { createdAt: undefined }]) assert.equal(isValidTodo(T(bad)), false, JSON.stringify(bad));
  assert.ok(isValidOp({ opId: 'o', kind: 'todo', id: 'a', data: T() }));
  assert.ok(isValidOp({ opId: 'o', kind: 'todoDel', id: 'a', base: 2 }));
  assert.equal(isValidOp({ opId: 'o', kind: 'todo', id: '', data: T() }), false);
  assert.equal(isValidOp({ opId: 'o', kind: 'todo', id: 'a', data: T({ title: '' }) }), false);
});

test('보낼 목록: 같은 할 일만 합치고 같은 ID의 내역·물품과 섞이지 않음, 본 버전을 이어받음', () => {
  const st = { ...EMPTY_STATE, todos: { a: T() }, _ver: { 'todo:a': 3, 'item:a': 7 } };
  let q = [{ opId: '1', kind: 'itemDel', id: 'a', base: 7 }];
  q = coalesce(q, withBase({ opId: '2', kind: 'todo', id: 'a', data: T({ title: 'b' }) }, q, st._ver, st));
  assert.equal(q[1].base, 3);
  q = coalesce(q, withBase({ opId: '3', kind: 'todoDel', id: 'a' }, q, { 'todo:a': 9 }, st));
  assert.deepEqual(q.map((o) => [o.opId, o.base]), [['1', 7], ['3', 3]]);
  assert.deepEqual(applyQueue(st, q).todos, {});
  assert.deepEqual(st.todos, { a: T() });
  assert.equal(withBase({ opId: '4', kind: 'todo', id: 'n', data: T() }, [], st._ver, st).base, null);
  assert.equal('todo:a' in setVer(st, { kind: 'todoDel', id: 'a' }, null)._ver, false);
});

test('기기 캐시: 할 일도 보관하고, 망가진 것은 버림', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
  writeCache('u', { ...EMPTY_STATE, todos: { a: T(), bad: T({ title: '' }) } }, true);
  assert.deepEqual(readCache('u').todos, { a: T() });
  localStorage.setItem('ledger.cache.u', JSON.stringify({ tx: {} })); // 예전 캐시
  assert.deepEqual(readCache('u').todos, {});
});

test('순서·마감 표시', () => {
  const s = splitTodos({ a: T({ createdAt: 2 }), b: T({ createdAt: 1 }), c: T({ due: '2026-12-05' }), d: T({ due: '2026-11-01' }),
    e: T({ done: true, doneAt: 1 }), f: T({ done: true, doneAt: 2 }) });
  assert.deepEqual(s.open.map((x) => x.id), ['d', 'c', 'b', 'a']);
  assert.deepEqual(s.done.map((x) => x.id), ['f', 'e']);
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
  assert.deepEqual(dueLabel('2026-11-30', '2026-11-30'), { text: '오늘까지', state: 'today' });
  assert.deepEqual(dueLabel('2026-12-01', '2026-11-30'), { text: '내일까지', state: 'soon' });
  assert.deepEqual(dueLabel('2025-11-29', '2026-11-30'), { text: '2025년 11월 29일 지남', state: 'late' });
  assert.equal(dueLabel(null, '2026-11-30'), null);
  assert.equal(dueCount({ a: T({ due: '2026-11-30' }), b: T({ due: '2026-11-01' }), c: T({ due: '2026-12-01' }), d: T(), e: T({ due: '2026-11-01', done: true }) }, '2026-11-30'), 2);
});

test('완료 전환·담당', () => {
  assert.deepEqual(toggled(T(), 9), T({ done: true, doneAt: 9 }));
  assert.deepEqual(toggled(toggled(T(), 9), 10), T());
  assert.deepEqual(['all', 'shared', 'm1'].map(whoToMember), [null, null, 'm1']);
});
