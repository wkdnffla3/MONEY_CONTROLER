// 할 일 추가 설정(027): 주·월 목표, 완료한 날 기준, 번갈아, 이번 것만, 달성률, 시각·담당 알림, 027 전 보관
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, settings, db, pending, norm } from './helpers.mjs';

const env = setup();
const T0 = '2026-12-02'; // 수
const clock = async (page) => { await page.clock.install({ time: new Date(2026, 11, 2, 10, 0, 0) }); };
const members = [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }];
const row = (id, o = {}) => ({ id, user_id: 'u1', title: id, memo: '', due: null, member_id: null, done: false, done_at: null, created_at: 1, version: 1, rule: null, pay: null, opts: null, ...o });
const daily = { freq: 'day', every: 1, active: true, end: null, count: null, from: null };
const check = (id, date, o = {}) => ({ id: `tc-${id}-${date}`, user_id: 'u1', todo_id: id, date, status: 'done', member_id: null, checked_at: 1, ...o });
const me = () => localStorage.setItem('ledger.me.u1', 'm1');
const start = (todos = [], todo_checks = [], o = {}) => open(env, { path: '#todo', seed: seedScript({ settingsRow: settings({ members }), extra: { todos, todo_checks } }), beforeGoto: clock, ...o });
const view = async (page, label) => { await page.click(`.todo-views button:has-text("${label}")`); await page.waitForTimeout(150); };
const names = async (page, sel) => (await page.locator(`${sel} .nm`).allInnerTexts()).map((s) => norm(s).replace('🔁 ', ''));
const wait = (page, ms = 500) => page.waitForTimeout(ms);
const chip = (page, t) => page.click(`.sheet .chip:text-is("${t}")`);
const submit = async (page) => { await page.click('.sheet button[type="submit"]'); await wait(page); };
const todo = async (page, title) => (await db(page)).todos.find((t) => t.title === title);

describe('주·월 목표', () => {
  test('주 보기에서 추가, 이번 주 안에 표시, 다음 주로 미루기, 날짜 목록에는 없음', async () => {
    const { ctx, page, errs } = await start();
    await view(page, '주');
    await page.click('button[aria-label="이번 주 목표 추가"]');
    await page.fill('#td-title', '대청소');
    await submit(page);
    const t = await todo(page, '대청소');
    assert.deepEqual([t.due, t.opts.goal, t.rule], ['2026-12-06', 'week', null]);
    assert.deepEqual(await names(page, '[data-goal="week"]'), ['대청소']);
    assert.deepEqual(await names(page, '[data-date="2026-12-06"]'), []);
    assert.match(norm(await page.innerText('[data-goal="week"]')), /이번 주 목표 · 1개 남음.*이번 주 안에/);
    await page.click('button[aria-label="대청소 미루기"]');
    await page.click('button:has-text("다음 주로")');
    await wait(page);
    assert.equal((await todo(page, '대청소')).due, '2026-12-13');
    assert.deepEqual(errs, []);
    await ctx.close();
  });
  test('입력창에서 이번 달 안에, 월 보기·일 보기에 보이고 완료, 시각 칸은 없음', async () => {
    const { ctx, page, errs } = await start();
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '책 읽기');
    await chip(page, '이번 달 안에');
    assert.equal(await page.locator('#td-at').count(), 0);
    await submit(page);
    assert.equal((await todo(page, '책 읽기')).due, '2026-12-31');
    await view(page, '월');
    assert.deepEqual(await names(page, '[data-goal="month"]'), ['책 읽기']);
    await view(page, '일');
    await page.click('[role="checkbox"][aria-label="책 읽기 완료"]');
    await wait(page);
    assert.equal((await todo(page, '책 읽기')).done, true);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('완료한 날 기준 반복', () => {
  test('만들기 → 완료하면 오늘부터 다시 셈 → 되돌리기 → 건너뛰기', async () => {
    const { ctx, page, errs } = await start([], [], { init: [me] });
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '필터 청소');
    await page.fill('#td-due', '2026-11-25');
    await chip(page, '매일');
    await chip(page, '끝낸 날부터');
    await page.fill('input[aria-label="반복 간격"]', '30');
    assert.equal(await page.locator('.sheet .chip:text-is("횟수까지")').count(), 0);
    assert.match(await page.innerText('.todo-repeat .hint'), /끝낸 날부터 30일 뒤/);
    await submit(page);
    await page.click('[role="checkbox"][aria-label="필터 청소 완료"]');
    await wait(page);
    let t = await todo(page, '필터 청소');
    assert.deepEqual([t.due, t.rule.after, t.rule.prev], ['2027-01-01', true, '2026-11-25']);
    assert.deepEqual((await db(page)).todo_checks.map((c) => [c.date, c.status, c.member_id]), [[T0, 'done', 'm1']]);
    await page.click('[role="checkbox"][aria-label="필터 청소 다시 할 일로"]');
    await wait(page);
    t = await todo(page, '필터 청소');
    assert.equal(t.due, '2026-11-25');
    assert.equal((await db(page)).todo_checks.length, 0);
    await page.click('button[aria-label="필터 청소 건너뛰기"]');
    await wait(page);
    assert.equal((await todo(page, '필터 청소')).due, '2027-01-01');
    await page.click('.toast button:has-text("되돌리기")');
    await wait(page);
    assert.equal((await todo(page, '필터 청소')).due, '2026-11-25');
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('담당 번갈아', () => {
  test('만들기, 날짜마다 담당이 바뀌고 담당 필터도 따라감', async () => {
    const { ctx, page, errs } = await start();
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '설거지');
    await chip(page, '오늘');
    await chip(page, '매일');
    await page.check('.todo-turn input');
    await page.click('[aria-label="번갈아 맡을 사람"] .chip:has-text("준호")');
    await page.click('.sheet button[type="submit"]');
    assert.match(await page.innerText('.sheet .err'), /두 명 이상/);
    await page.click('[aria-label="번갈아 맡을 사람"] .chip:has-text("준호")');
    await submit(page);
    const t = await todo(page, '설거지');
    assert.deepEqual([t.opts.turn, t.member_id], [['m1', 'm2'], null]);
    await view(page, '주');
    assert.match(await page.innerText(`[data-date="${T0}"] .sub`), /민지/);
    assert.match(await page.innerText('[data-date="2026-12-03"] .sub'), /준호/);
    await page.click('.who-filter button:has-text("준호")');
    assert.deepEqual(await names(page, `[data-date="${T0}"]`), []);
    assert.deepEqual(await names(page, '[data-date="2026-12-03"]'), ['설거지']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('이번 것만 고치기', () => {
  test('이름·날짜만 이번에 바꾸고 다른 날은 그대로, 완료는 원래 날짜로 기록, 원래대로', async () => {
    const { ctx, page, errs } = await start([row('운동', { due: '2026-12-01', rule: daily })]);
    await view(page, '주');
    await page.click('[data-date="2026-12-03"] button[aria-label="운동 수정"]');
    await chip(page, '이번 것만');
    await page.fill('#to-title', '수영');
    await page.fill('#to-date', '2026-12-04');
    await submit(page);
    const t = await todo(page, '운동');
    assert.deepEqual(t.opts.ex, { '2026-12-03': { title: '수영', date: '2026-12-04' } });
    assert.deepEqual(await names(page, '[data-date="2026-12-03"]'), []);
    assert.deepEqual((await names(page, '[data-date="2026-12-04"]')).sort(), ['수영', '운동']);
    assert.deepEqual(await names(page, '[data-date="2026-12-05"]'), ['운동']);
    await page.click('[role="checkbox"][aria-label="수영 완료"]');
    await wait(page);
    assert.deepEqual((await db(page)).todo_checks.map((c) => c.id), ['tc-운동-2026-12-03']);
    await page.click('button[aria-label="수영 수정"]');
    await chip(page, '이번 것만');
    await page.click('.sheet button:has-text("원래대로")');
    await wait(page);
    assert.deepEqual((await todo(page, '운동')).opts.ex, {});
    assert.deepEqual(await names(page, '[data-date="2026-12-03"]'), ['운동']);
    // 앞으로 모두
    await page.click('[data-date="2026-12-05"] button[aria-label="운동 수정"]');
    await page.fill('#td-title', '산책');
    await submit(page);
    assert.deepEqual(await names(page, '[data-date="2026-12-05"]'), ['산책']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('달성률', () => {
  test('주·월 보기에 전체와 사람별, 사람으로 거르면 그 사람 것', async () => {
    const list = [row('a', { due: '2026-11-30', member_id: 'm1', done: true, done_at: 1 }), row('b', { due: '2026-12-01', member_id: 'm2' }), row('r', { due: '2026-11-30', rule: daily, member_id: 'm1' }), row('c', { due: '2026-12-05' })];
    const { ctx, page, errs } = await start(list, [check('r', '2026-11-30'), check('r', '2026-12-01', { status: 'skip' })]);
    assert.equal(await page.locator('.todo-rate').count(), 0);
    await view(page, '주');
    const text = norm(await page.innerText('.todo-rate'));
    assert.match(text, /주 달성률 67% ?2\/3/);
    assert.match(text, /민지 100% \(2\/2\)/);
    assert.match(text, /준호 0% \(0\/1\)/);
    await page.click('.who-filter button:has-text("준호")');
    assert.match(norm(await page.innerText('.todo-rate')), /0% ?0\/1/);
    await page.click('.who-filter button:has-text("전체")');
    await view(page, '월');
    assert.match(norm(await page.innerText('.todo-rate')), /월 달성률 0% ?0\/1/);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 700 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), String(width));
    }
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('시각·담당 알림', () => {
  test('시각 저장·표시, 그 시각이 되면 앱 안 알림 한 번', async () => {
    const { ctx, page, errs } = await start();
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '약 먹기');
    await chip(page, '오늘');
    await page.fill('#td-at', '10:30');
    await page.selectOption('select[aria-label="미리 알림"]', '10');
    await submit(page);
    const t = await todo(page, '약 먹기');
    assert.deepEqual([t.opts.at, t.opts.before], ['10:30', 10]);
    assert.match(await page.innerText('.todo-atmark'), /오전 10시 30분/);
    assert.equal(await page.locator('.nb-todoAt').count(), 0);
    await page.clock.setSystemTime(new Date(2026, 11, 2, 10, 20, 5));
    await page.clock.runFor(31000);
    await page.waitForSelector('.nb-todoAt');
    assert.match(norm(await page.innerText('.nb-todoAt')), /약 먹기 오늘 오전 10시 30분/);
    await page.click('.nb-todoAt .nb-close');
    await page.clock.runFor(61000);
    assert.equal(await page.locator('.nb-todoAt').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('다른 기기에서 나에게 맡기면 앱 안 알림, 처음부터 있던 것·내가 맡은 것은 안 뜸', async () => {
    const { ctx, page, errs } = await start([row('원래', { member_id: 'm1', opts: { by: 'm2' } })], [], { init: [me] });
    assert.equal(await page.locator('.nb-todoAssign').count(), 0);
    const add = async (r) => { await page.evaluate((x) => { const k = Object.keys(sessionStorage).find((y) => (sessionStorage.getItem(y) || '').includes('"transactions"')); const d = JSON.parse(sessionStorage.getItem(k)); d.todos.push(x); sessionStorage.setItem(k, JSON.stringify(d)); window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); window.__rt?.('todos', { eventType: 'INSERT', new: x }); }, r); await page.clock.runFor(1500); await wait(page); };
    await add(row('내가 맡음', { member_id: 'm1', opts: { by: 'm1' } }));
    assert.equal(await page.locator('.nb-todoAssign').count(), 0);
    await add(row('분리수거', { member_id: 'm1', opts: { by: 'm2' } }));
    assert.match(norm(await page.innerText('.nb-todoAssign')), /준호님이 할 일을 맡겼어요 분리수거/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('저장한 사람이 남고, 알림 설정에서 끌 수 있음', async () => {
    const { ctx, page, errs } = await start([], [], { init: [me] });
    await page.fill('input[aria-label="할 일 이름"]', '우유');
    await page.click('.quick-add button[type="submit"]');
    await wait(page);
    assert.equal((await todo(page, '우유')).opts.by, 'm1');
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('027 전 DB', () => {
  const no027 = () => sessionStorage.setItem('__no027', '1');
  test('보통 할 일은 저장되고, 추가 설정을 쓴 것은 보관했다가 실행 후 올라감', async () => {
    const { ctx, page, errs } = await start([], [], { init: [me, no027] });
    await page.fill('input[aria-label="할 일 이름"]', '우유');
    await page.click('.quick-add button[type="submit"]');
    await wait(page);
    assert.ok(await todo(page, '우유'));
    assert.equal(await page.locator('.board-off').count(), 0);
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '약');
    await chip(page, '오늘');
    await page.fill('#td-at', '19:00');
    await submit(page);
    assert.equal(await todo(page, '약'), undefined);
    assert.equal((await pending(page)).length, 1);
    assert.match(await page.innerText('.board-off'), /027_todo_options/);
    await page.evaluate(() => sessionStorage.removeItem('__no027'));
    await page.click('.board-off button');
    await wait(page, 800);
    assert.equal((await todo(page, '약')).opts.at, '19:00');
    assert.equal(await page.locator('.board-off').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('오프라인', () => {
  test('완료한 날 기준을 오프라인에서 끝내도 한 번만 올라감', async () => {
    const { ctx, page, errs } = await start([row('필터', { due: T0, rule: { ...daily, every: 10, after: true } })]);
    await ctx.setOffline(true);
    await page.click('[role="checkbox"][aria-label="필터 완료"]');
    await wait(page);
    assert.equal((await todo(page, '필터')).due, T0);
    await ctx.setOffline(false);
    await wait(page, 1000);
    assert.equal((await todo(page, '필터')).due, '2026-12-12');
    assert.equal((await db(page)).todo_checks.length, 1);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs.filter((e) => !/ERR_INTERNET/.test(e)), []);
    await ctx.close();
  });
});
