// 할 일: 일·주·월 보기, 미루기, 반복(024), 완료 기록·건너뛰기, 024 전 보관
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, tab, seedScript, settings, db, pending, norm, settle } from './helpers.mjs';
import { addDays, dowOf, mondayOf } from '../../src/lib/todoRepeat.js';

const env = setup();
// 2026-12-02 수요일로 고정
const T0 = '2026-12-02';
const clock = async (page) => { await page.clock.install({ time: new Date(2026, 11, 2, 10, 0, 0) }); };
const people = settings({ members: [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }] });
const row = (id, o = {}) => ({ id, user_id: 'u1', title: id, memo: '', due: null, member_id: null, done: false, done_at: null, created_at: 1, version: 1, rule: null, ...o });
const rule = (o = {}) => ({ freq: 'day', every: 1, active: true, end: null, count: null, from: null, ...o });
const check = (id, date, o = {}) => ({ id: `tc-${id}-${date}`, user_id: 'u1', todo_id: id, date, status: 'done', member_id: null, checked_at: 1, ...o });
const seed = (todos = [], todo_checks = []) => seedScript({ settingsRow: people, extra: { todos, todo_checks } });
const start = (s, o = {}) => open(env, { path: '#todo', seed: s, beforeGoto: clock, ...o });
const view = async (page, label) => { await page.click(`.todo-views button:has-text("${label}")`); await page.waitForTimeout(150); };
const names = async (page, sel) => (await page.locator(`${sel} .nm`).allInnerTexts()).map((s) => norm(s).replace('🔁 ', ''));
const wait = (page, ms = 500) => page.waitForTimeout(ms);

test('기준 날짜 확인', () => { assert.equal(dowOf(T0), 3); assert.equal(mondayOf(T0), '2026-11-30'); assert.equal(addDays(T0, 1), '2026-12-03'); });

describe('일·주·월 보기', () => {
  const todos = [row('늦음', { due: '2026-12-01' }), row('오늘것', { due: T0 }), row('내일것', { due: '2026-12-03' }), row('다음주', { due: '2026-12-08' }), row('날짜없음')];

  test('일: 지난 것은 위에 모으고, 날짜 이동, 그 날짜로 추가, 새로고침해도 보기 기억', async () => {
    const { ctx, page, errs } = await start(seed(todos));
    await view(page, '일');
    assert.deepEqual(await names(page, '.todo-late'), ['늦음']);
    assert.deepEqual(await names(page, '.todo-day'), ['오늘것']);
    assert.match(await page.innerText('.todo-nodue'), /날짜 없는 할 일 1개/);
    await page.click('.todo-nav button[aria-label="다음"]');
    assert.equal(await page.locator('.todo-late').count(), 0);
    assert.deepEqual(await names(page, '.todo-day'), ['내일것']);
    await page.fill('input[aria-label="할 일 이름"]', '빨래');
    await page.click('.quick-add button[type="submit"]');
    await wait(page);
    assert.equal((await db(page)).todos.find((t) => t.title === '빨래').due, '2026-12-03');
    await page.click('button[aria-label="할 일 추가"]');
    await page.waitForSelector('#td-due');
    assert.equal(await page.inputValue('#td-due'), '2026-12-03');
    await page.click('.sheet button[aria-label="닫기"]');
    await page.click('.todo-nav button:has-text("오늘")');
    assert.deepEqual(await names(page, '.todo-day'), ['오늘것']);
    await page.reload();
    await page.waitForSelector('.todo-day');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('주: 월~일로 묶고 다음 주로 이동, 요일별 추가', async () => {
    const { ctx, page, errs } = await start(seed(todos));
    await view(page, '주');
    assert.deepEqual(await page.locator('.todo-weekday').evaluateAll((l) => l.map((e) => e.dataset.date)), Array.from({ length: 7 }, (_, i) => addDays('2026-11-30', i)));
    assert.deepEqual(await names(page, '[data-date="2026-12-01"]'), ['늦음']);
    assert.match(norm(await page.innerText(`[data-date="${T0}"] h2`)), /수 · 12월 2일 \(오늘\) · 1개 남음/);
    await page.click('button[aria-label="12월 5일 할 일 추가"]');
    assert.equal(await page.inputValue('#td-due'), '2026-12-05');
    await page.click('.sheet button[aria-label="닫기"]');
    await page.click('.todo-nav button[aria-label="다음"]');
    assert.deepEqual(await names(page, '[data-date="2026-12-08"]'), ['다음주']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('월: 달력의 남은 개수·완료 표시, 날짜를 누르면 그날 목록, 달 이동', async () => {
    const { ctx, page, errs } = await start(seed([...todos, row('끝', { due: '2026-12-10', done: true, done_at: 5 })]));
    await view(page, '월');
    assert.equal(await page.locator('.todo-cell').count(), 31);
    assert.equal(await page.innerText('.todo-cell[aria-label^="12월 8일"] .n'), '1');
    assert.equal(await page.locator('.todo-cell[aria-label^="12월 10일"] .ok').count(), 1);
    await page.click('.todo-cell[aria-label^="12월 8일"]');
    assert.deepEqual(await names(page, '.todo-day'), ['다음주']);
    await page.click('.todo-nav button[aria-label="이전"]');
    assert.match(await page.innerText('.todo-nav b'), /2026년 11월/);
    assert.equal(await page.locator('.todo-cell').count(), 30);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('미루기: 내일로·모두 오늘로, 되돌리기', async () => {
    const { ctx, page, errs } = await start(seed([...todos, row('늦음2', { due: '2026-11-20' })]));
    await view(page, '일');
    await page.click('button[aria-label="오늘것 미루기"]');
    await page.click('.todo-move button:has-text("내일로")');
    await wait(page);
    assert.equal((await db(page)).todos.find((t) => t.id === '오늘것').due, '2026-12-03');
    await page.click('button:has-text("모두 오늘로")');
    await wait(page);
    assert.deepEqual((await names(page, '.todo-day')).sort(), ['늦음', '늦음2']);
    await page.click('.toast button:has-text("되돌리기")');
    await wait(page);
    const d = await db(page);
    assert.deepEqual(['늦음', '늦음2'].map((id) => d.todos.find((t) => t.id === id).due), ['2026-12-01', '2026-11-20']);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('반복 할 일', () => {
  const add = async (page, title) => { await page.click('button[aria-label="할 일 추가"]'); await page.waitForSelector('#td-title'); await page.fill('#td-title', title); };
  const save = async (page) => { await page.click('.sheet button[type="submit"]'); await wait(page); };
  const freq = (page, t) => page.click(`.todo-repeat .chip:has-text("${t}")`);

  test('매일: 만들기 → 완료(기록 한 줄) → 되돌리기 → 건너뛰기 → 삭제·되돌리기하면 기록도 이어짐', async () => {
    const { ctx, page, errs } = await start(seed());
    await add(page, '약 먹기');
    await freq(page, '매일');
    assert.equal(await page.inputValue('#td-due'), T0);
    await save(page);
    let d = await db(page);
    const id = d.todos[0].id;
    assert.deepEqual([d.todos[0].due, d.todos[0].rule.freq, d.todos[0].rule.every], [T0, 'day', 1]);
    assert.deepEqual(await names(page, '.todo-open'), ['약 먹기']);
    assert.match(norm(await page.innerText('.todo-rules')), /매일 · 다음 12월 3일/);
    await page.click('button[aria-label="약 먹기 완료"]');
    await wait(page);
    d = await db(page);
    assert.deepEqual(d.todo_checks.map((c) => [c.id, c.user_id, c.date, c.status]), [[`tc-${id}-${T0}`, 'u1', T0, 'done']]);
    assert.equal(d.todos[0].version, 1); // 규칙 줄은 그대로
    assert.deepEqual(await names(page, '.todo-done'), ['약 먹기']);
    assert.equal(await page.locator('.nav-tabs button:has-text("할 일") .badge').count(), 0);
    await page.click('button[aria-label="약 먹기 다시 할 일로"]');
    await wait(page);
    assert.equal((await db(page)).todo_checks.length, 0);
    await page.click('button[aria-label="약 먹기 건너뛰기"]');
    await wait(page);
    assert.equal((await db(page)).todo_checks[0].status, 'skip');
    assert.match(await page.innerText('.todo-done'), /건너뜀/);
    await page.click('button[aria-label="약 먹기 반복 수정"]');
    assert.match(norm(await page.innerText('.todo-history')), /2026\.12\.02 건너뜀/);
    await page.click('.sheet button:has-text("삭제")');
    await wait(page);
    assert.equal((await db(page)).todos.length, 0);
    await page.click('.toast button:has-text("되돌리기")');
    await wait(page);
    assert.match(await page.innerText('.todo-done'), /건너뜀/);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('매주 평일·격주, 매달 말일·n째 주, 횟수까지: 저장되는 규칙과 주 보기', async () => {
    const { ctx, page, errs } = await start(seed());
    await add(page, '운동');
    await freq(page, '매주');
    assert.equal(await page.getAttribute('button[aria-label="수요일"]', 'aria-pressed'), 'true');
    await page.click('.todo-repeat .chip:text-is("평일")');
    await page.fill('input[aria-label="반복 간격"]', '2');
    await save(page);
    await add(page, '월세');
    await freq(page, '매달');
    await page.click('.todo-repeat .chip:text-is("말일")');
    await page.click('.todo-repeat .chip:text-is("횟수까지")');
    await page.fill('input[aria-label="반복 횟수"]', '3');
    await save(page);
    await add(page, '모임');
    await freq(page, '매달');
    await page.click('.todo-repeat .chip:text-is("첫째 주 수요일")');
    await save(page);
    const d = await db(page);
    const by = (t) => d.todos.find((x) => x.title === t).rule;
    assert.deepEqual([by('운동').freq, by('운동').every, by('운동').days], ['week', 2, [1, 2, 3, 4, 5]]);
    assert.deepEqual([by('월세').day, by('월세').count, by('월세').end], [31, 3, '2027-02-28']);
    assert.deepEqual([by('모임').nth, by('모임').dow], [1, 3]);
    await view(page, '주');
    assert.deepEqual((await names(page, `[data-date="${T0}"]`)).sort(), ['모임', '운동']);
    assert.deepEqual(await names(page, '[data-date="2026-12-04"]'), ['운동']);
    assert.deepEqual(await names(page, '[data-date="2026-12-01"]'), []); // 시작 전
    await page.click('.todo-nav button[aria-label="다음"]');
    assert.equal(await page.locator('.todo-weekday .todo-row').count(), 0); // 격주
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('입력 검사: 요일 없음, 간격 0, 끝이 시작보다 앞', async () => {
    const { ctx, page, errs } = await start(seed());
    await add(page, 'x');
    await freq(page, '매주');
    await page.click('button[aria-label="수요일"]');
    await save(page);
    assert.match(await page.innerText('.sheet .err'), /요일/);
    await page.click('button[aria-label="금요일"]');
    await page.fill('input[aria-label="반복 간격"]', '0');
    await save(page);
    assert.match(await page.innerText('.sheet .err'), /간격/);
    await page.fill('input[aria-label="반복 간격"]', '1');
    await page.click('.todo-repeat .chip:text-is("날짜까지")');
    await page.fill('input[aria-label="반복 끝나는 날"]', T0); // 첫 금요일(4일) 전
    await save(page);
    assert.match(await page.innerText('.sheet .err'), /반복되는 날이 없어요/);
    await freq(page, '안 함');
    await save(page);
    assert.equal((await db(page)).todos[0].rule ?? null, null);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('밀린 매달 할 일은 하나만 지난 것으로, 매일은 쌓이지 않음, 연속 기록·누가 했는지', async () => {
    const todos = [row('a', { title: '물 주기', due: '2026-11-01', rule: rule() }), row('b', { title: '관리비', due: '2026-09-25', rule: rule({ freq: 'month', day: 25 }) })];
    const { ctx, page, errs } = await start(seed(todos, ['2026-11-29', '2026-11-30', '2026-12-01'].map((x) => check('a', x, { member_id: 'm2' }))));
    assert.deepEqual(await names(page, '.todo-open'), ['관리비', '물 주기']);
    assert.match(norm(await page.innerText('.todo-open')), /11월 25일 지남/);
    assert.equal(await page.innerText('.nav-tabs button:has-text("할 일") .badge'), '2');
    assert.match(norm(await page.innerText('.todo-rules')), /🔥 3번 연속/);
    await view(page, '월');
    assert.deepEqual(await names(page, '.todo-late'), ['관리비']);
    await page.click('.todo-cell[aria-label^="12월 1일"]');
    assert.match(norm(await page.innerText('.todo-day')), /준호 완료/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('멈추기 → 다시 시작하면 오늘부터, 날짜 규칙을 고쳐도 지난날이 밀린 것으로 안 나옴', async () => {
    const { ctx, page, errs } = await start(seed([row('a', { title: '청소', due: '2026-11-01', rule: rule({ freq: 'week', days: [1] }) })]));
    assert.deepEqual(await names(page, '.todo-open'), ['청소']);
    await page.click('.todo-rules button:has-text("멈추기")');
    await wait(page);
    assert.equal(await page.locator('.todo-open').count(), 0);
    await page.click('.todo-rules button:has-text("다시 시작")');
    await wait(page);
    assert.equal((await db(page)).todos[0].rule.from, T0);
    assert.equal(await page.locator('.todo-open').count(), 0); // 지난 월요일 것은 묻지 않음
    await page.click('button[aria-label="청소 반복 수정"]');
    await page.click('button[aria-label="화요일"]');
    await save(page);
    assert.equal(await page.locator('.todo-open').count(), 0);
    await page.click('button[aria-label="청소 반복 수정"]');
    await freq(page, '안 함');
    await save(page);
    assert.equal((await db(page)).todos[0].rule, null);
    assert.deepEqual(await names(page, '.todo-open'), ['청소']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('오프라인 완료 → 다른 기기도 완료해도 한 줄, 실시간 반영', async () => {
    const { ctx, page, errs } = await start(seed([row('a', { due: T0, rule: rule() }), row('b', { due: T0, rule: rule() })]));
    await page.evaluate(() => sessionStorage.setItem('__down', '1'));
    await page.click('button[aria-label="a 완료"]');
    await wait(page, 300);
    assert.equal((await pending(page)).length, 1);
    await page.evaluate((c) => { const d = JSON.parse(sessionStorage.getItem('__fakedb')); d.todo_checks.push(...c); sessionStorage.setItem('__fakedb', JSON.stringify(d)); sessionStorage.removeItem('__down'); },
      [check('a', T0), check('b', T0)]);
    await page.clock.runFor(5000);
    await page.evaluate(() => window.__rt('todo_checks', { eventType: 'INSERT', new: { id: 'x' } }));
    await page.clock.runFor(1000);
    await wait(page, 600);
    assert.equal((await db(page)).todo_checks.length, 2);
    assert.equal((await pending(page)).length, 0);
    assert.equal(await page.locator('.todo-done .todo-row').count(), 2);
    await page.evaluate((id) => { const d = JSON.parse(sessionStorage.getItem('__fakedb')); d.todo_checks = d.todo_checks.filter((c) => c.id !== id); sessionStorage.setItem('__fakedb', JSON.stringify(d)); window.__rt('todo_checks', { eventType: 'DELETE', old: { id } }); }, `tc-b-${T0}`);
    await page.clock.runFor(1000);
    await wait(page, 600);
    assert.deepEqual(await names(page, '.todo-open'), ['b']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('024 전 DB: 보통 할 일은 그대로 저장, 반복·완료 기록은 보관 + 안내 → 실행하면 올라감', async () => {
    const init = [() => { if (!sessionStorage.getItem('__ran024')) sessionStorage.setItem('__no024', '1'); }];
    const { ctx, page, errs } = await start(seed([row('보통')].map(({ rule: _r, ...x }) => x)), { init });
    assert.equal(await page.locator('.board-off').count(), 0); // 반복을 안 쓰면 안내 없음
    await page.click('button[aria-label="보통 완료"]');
    await wait(page);
    assert.equal((await db(page)).todos[0].done, true);
    assert.equal(await page.evaluate(() => (window.__rtH || []).filter(([t]) => t === 'todo_checks').length), 0);
    await add(page, '반복');
    await freq(page, '매일');
    await save(page);
    await page.click('button[aria-label="반복 완료"]');
    await wait(page);
    assert.match(await page.innerText('.board-off'), /DB 업데이트\(024\)/);
    assert.equal((await pending(page)).length, 2);
    assert.equal(await page.locator('.notice.show:has-text("DB 업데이트")').count(), 0);
    await tab(page, '가계부');
    await tab(page, '할 일');
    await page.evaluate(() => { sessionStorage.removeItem('__no024'); sessionStorage.setItem('__ran024', '1'); });
    await page.click('button:has-text("다시 확인")');
    await wait(page, 1000);
    const d = await db(page);
    assert.deepEqual(d.todos.map((t) => t.title), ['보통', '반복']);
    assert.equal(d.todo_checks.length, 1);
    assert.equal((await pending(page)).length, 0);
    assert.equal(await page.locator('.board-off').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

for (const width of [320, 360, 1280]) {
  test(`${width}px: 일·주·월·반복 입력이 옆으로 넘치지 않음`, async () => {
    const todos = [row('a', { title: '긴이름'.repeat(20), due: T0, memo: 'm'.repeat(200), member_id: 'm1', rule: rule() }), row('b', { due: '2026-12-01', member_id: 'm2' }), row('c', { due: T0 }),
      row('d', { title: '분리수거', due: '2026-11-01', rule: rule({ freq: 'week', days: [2, 5] }) })];
    const { ctx, page, errs } = await start(seed(todos), { width });
    for (const v of ['전체', '일', '주', '월']) {
      await view(page, v);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, v);
      if (process.env.SHOT && width === 360) await page.screenshot({ path: `${process.env.SHOT}/v-${v}.png`, fullPage: true });
    }
    await page.click('.quick-add button:has-text("자세히")');
    await page.waitForSelector('#td-title');
    for (const f of ['매일', '매주', '매달', '매년']) {
      await page.click(`.todo-repeat .chip:has-text("${f}")`);
      assert.ok(await page.evaluate(() => { const s = document.querySelector('.sheet'); return s.scrollWidth <= s.clientWidth; }), f);
      if (process.env.SHOT && width === 360 && f === '매주') await page.screenshot({ path: `${process.env.SHOT}/v-form.png` });
    }
    await settle(page, 50);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
}
