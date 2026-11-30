// 게시판(021) 순수 함수
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPostId, boardTime, groupComments, isBoardHash, postError, sortPosts, upsertRow } from '../../src/lib/board.js';

test('주소: #board, #board/<글ID>', () => {
  assert.equal(isBoardHash('#board'), true);
  assert.equal(isBoardHash('#board/abc-1'), true);
  assert.equal(isBoardHash('#boards'), false);
  assert.equal(boardPostId('#board/abc-1'), 'abc-1');
  assert.equal(boardPostId('#board'), null);
  assert.equal(boardPostId('#board/a/b'), null);
  assert.equal(boardPostId(`#board/${'a'.repeat(65)}`), null);
});

test('주제는 최신순, 의견은 쓴 순서 (시간대 표기가 달라도 시각 기준)', () => {
  const rows = [{ id: 'a', created_at: '2026-11-30T01:00:00Z' }, { id: 'b', created_at: '2026-11-30T09:30:00+09:00' }, { id: 'c', created_at: '2026-11-30T02:00:00+00:00' }];
  assert.deepEqual(sortPosts(rows).map((r) => r.id), ['c', 'a', 'b']);
  const g = groupComments(rows.map((r) => ({ ...r, post_id: r.id === 'c' ? 'p2' : 'p1' })));
  assert.deepEqual(g.p1.map((r) => r.id), ['b', 'a']);
  assert.deepEqual(g.p2.map((r) => r.id), ['c']);
});

test('upsertRow: 실시간 수정에서 빠진(null) 칸은 예전 값 유지, 모르는 줄의 수정은 무시', () => {
  const list = [{ id: 'a', title: '옛', body: '긴 글' }];
  assert.deepEqual(upsertRow(list, { id: 'a', title: '새', body: null }), [{ id: 'a', title: '새', body: '긴 글' }]);
  assert.deepEqual(upsertRow(list, { id: 'a', body: '' }), [{ id: 'a', title: '옛', body: '' }]);
  assert.equal(upsertRow(list, { id: 'x', title: 'x' }, false), list);
  assert.equal(upsertRow(list, { id: 'x', title: 'x' }).length, 2);
  assert.equal(upsertRow(list, null), list);
});

test('글 검사', () => {
  assert.match(postError({ title: '  ', body: '' }), /제목/);
  assert.match(postError({ title: 'ㄱ'.repeat(61), body: '' }), /60자/);
  assert.match(postError({ title: '제목', body: 'ㄱ'.repeat(2001) }), /2000자/);
  assert.equal(postError({ title: 'ㄱ'.repeat(60), body: 'ㄱ'.repeat(2000) }), '');
});

test('시각 표시', () => {
  const now = new Date(2026, 10, 30, 15, 0);
  assert.equal(boardTime(new Date(2026, 10, 30, 9, 5).toISOString(), now), '09:05');
  assert.equal(boardTime(new Date(2026, 0, 2, 9, 5).toISOString(), now), '1/2 09:05');
  assert.equal(boardTime(new Date(2025, 11, 31, 9, 5).toISOString(), now), '2025/12/31');
  assert.equal(boardTime('이상한 값', now), '');
});
