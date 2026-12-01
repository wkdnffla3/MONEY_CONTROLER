// 할 일: 앱 안 알림, 납부일 함께 보기, 완료하면 가계부 기록(025), 백업·복원
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, open, tab, menu, seedScript, settings, tx, db, pending, norm, today, settle } from './helpers.mjs';

const env = setup();
const T0 = '2026-12-02';
const clock = async (page) => { await page.clock.install({ time: new Date(2026, 11, 2, 10, 0, 0) }); };
const members = [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }];
const card = { id: 'k1', name: '신한', payDay: 14, closeDay: 31, color: 0 };
const rent = { id: 'r1', type: 'expense', amount: 500000, category: '교통', memo: '월세', memberId: 'm1', day: 20, start: '2026-01', end: null, last: '2026-11', active: true };
const row = (id, o = {}) => ({ id, user_id: 'u1', title: id, memo: '', due: null, member_id: null, done: false, done_at: null, created_at: 1, version: 1, rule: null, pay: null, ...o });
const daily = { freq: 'day', every: 1, active: true, end: null, count: null, from: null };
const seed = (todos = [], o = {}, extra = {}) => seedScript({ settingsRow: settings({ members, ...o }), transactions: extra.transactions || [], extra: { todos, ...extra } });
const wait = (page, ms = 500) => page.waitForTimeout(ms);
const banner = (page) => page.locator('.notify-banner.nb-todo');

describe('앱 안 알림', () => {
  test('앱을 열면 하루 한 번, 누르면 할 일 탭. 새로고침하면 다시 안 뜸', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed([row('우유 사기', { due: today() }), row('지남', { due: '2020-01-01' }), row('나중')]) });
    assert.match(norm(await banner(page).innerText()), /오늘 할 일 1개 · 지난 할 일 1개 우유 사기, 지남/);
    await banner(page).locator('.nb-main').click();
    await settle(page);
    assert.ok(page.url().endsWith('#todo'));
    await page.reload();
    await page.waitForSelector('.todo');
    await wait(page, 800);
    assert.equal(await banner(page).count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('이 기기 사람이 있으면 내 것과 공동만, 종류를 끄면 안 뜸, 할 일이 없으면 안 뜸', async () => {
    const list = [row('내것', { due: today(), member_id: 'm1' }), row('남것', { due: today(), member_id: 'm2' }), row('공동', { due: today() })];
    const a = await open(env, { seed: seed(list), init: [() => localStorage.setItem('ledger.me.u1', 'm1')] });
    assert.match(norm(await banner(a.page).innerText()), /오늘 할 일 2개 공동, 내것/);
    await wait(a.page, 300);
    assert.equal(await a.page.evaluate(() => JSON.parse(localStorage.getItem('ledger.notify.u1')).todoMe), 'm1');
    await a.ctx.close();
    const b = await open(env, { seed: seed(list), init: [() => localStorage.setItem('ledger.notify.u1', JSON.stringify({ todo: false }))] });
    assert.equal(await banner(b.page).count(), 0);
    await b.ctx.close();
    const c = await open(env, { seed: seed([row('끝', { due: today(), done: true })]) });
    assert.equal(await banner(c.page).count(), 0);
    assert.deepEqual([...a.errs, ...b.errs, ...c.errs], []);
    await c.ctx.close();
  });

  test('알림 설정: 할 일 끄기·시각 고르기', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed() });
    await menu(page, '알림');
    await page.selectOption('select[aria-label="할 일 푸시 시각"]', '21');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('ledger.notify.u1')).todoHour), 21);
    await page.click('.ns-kinds label:has-text("할 일")');
    assert.equal(await page.locator('select[aria-label="할 일 푸시 시각"]').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('납부일 함께 보기', () => {
  const s = () => seed([row('a', { due: T0 })], { cards: [card], recurring: [rent] }, { transactions: [tx('t1', { date: '2026-11-05', card_id: 'k1', amount: 30000 })] });
  test('월 달력 표시와 그날 목록, 주 보기, 끄면 사라지고 기억, 할 일 개수에는 안 들어감', async () => {
    const { ctx, page, errs } = await open(env, { seed: s(), path: '#todo', beforeGoto: clock });
    await page.click('.todo-views button:has-text("월")');
    assert.equal(await page.locator('.todo-cell .pay').count(), 2);
    await page.click('.todo-cell[aria-label^="12월 14일"]');
    assert.match(norm(await page.innerText('.todo-day')), /신한 결제일 30,000원/);
    assert.equal(await page.locator('.todo-cell[aria-label^="12월 14일"] .n').count(), 0);
    await page.click('.todo-cell[aria-label^="12월 20일"]');
    assert.match(norm(await page.innerText('.todo-day')), /월세 500,000원/);
    await page.click('.who-filter .chip:has-text("준호")'); // 민지 것인 월세는 빠지고 카드는 남음
    assert.equal(await page.locator('.todo-cell .pay').count(), 1);
    await page.click('.who-filter .chip:has-text("전체")');
    await page.click('.todo-pays button');
    await page.waitForSelector('.sheet[class], .sheet');
    assert.match(await page.innerText('.sheet h3'), /반복/);
    await page.click('.sheet button[aria-label="닫기"]');
    await page.click('.todo-views button:has-text("주")');
    assert.match(norm(await page.innerText('[data-date="2026-12-20"]')), /월세/);
    await page.click('.todo-money');
    assert.equal(await page.locator('.todo-pays').count(), 0);
    await page.reload();
    await page.waitForSelector('.todo-weekday');
    assert.equal(await page.getAttribute('.todo-money', 'aria-pressed'), 'false');
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});

describe('완료하면 가계부에 기록', () => {
  const pay = { amount: 150000, category: '교통', cardId: 'k1' };
  const start = (todos, o = {}) => open(env, { seed: seed(todos, { cards: [card] }), path: '#todo', beforeGoto: clock, ...o });
  test('입력 → 완료 → 채워진 지출창 → 저장, 되돌렸다 다시 완료해도 한 건', async () => {
    const { ctx, page, errs } = await start([]);
    await page.click('button[aria-label="할 일 추가"]');
    await page.fill('#td-title', '관리비');
    await page.click('.todo-pay .check');
    await page.fill('input[aria-label="기록할 금액"]', '150000');
    await page.selectOption('select[aria-label="기록할 카테고리"]', '교통');
    await page.selectOption('select[aria-label="기록할 결제수단"]', 'k1');
    await page.click('.sheet button[type="submit"]');
    await wait(page);
    let d = await db(page);
    assert.deepEqual(d.todos[0].pay, pay);
    assert.match(await page.innerText('.todo-open'), /150,000원/);
    await page.click('button[aria-label="관리비 완료"]');
    await page.waitForSelector('.sheet .amount-input input');
    assert.equal(await page.inputValue('.sheet .amount-input input'), '150,000');
    await wait(page);
    assert.equal((await db(page)).todos[0].done, true); // 완료는 바로
    await page.click('.sheet button[type="submit"]');
    await wait(page, 800);
    d = await db(page);
    assert.deepEqual(d.transactions.map((t) => [t.id, t.amount, t.category, t.memo, t.card_id, t.date]), [[`todo-${d.todos[0].id}`, 150000, '교통', '관리비', 'k1', T0]]);
    await page.click('button[aria-label="관리비 다시 할 일로"]');
    await wait(page);
    await page.click('button[aria-label="관리비 완료"]');
    await wait(page);
    assert.equal(await page.locator('.sheet').count(), 0);
    assert.match(await page.innerText('.toast'), /이미 기록했어요/);
    assert.equal((await db(page)).transactions.length, 1);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('반복은 날짜마다 따로, 금액을 비워 두면 그때 입력, 닫으면 완료만', async () => {
    const { ctx, page, errs } = await start([row('용돈', { due: '2026-12-01', rule: daily, pay: { amount: 0, category: '식비', cardId: null } })]);
    await page.click('button[aria-label="용돈 완료"]');
    await page.waitForSelector('.sheet .amount-input input');
    assert.equal(await page.inputValue('.sheet .amount-input input'), '');
    await page.fill('.sheet .amount-input input', '3000');
    await page.click('.sheet button[type="submit"]');
    await wait(page, 800);
    assert.deepEqual((await db(page)).transactions.map((t) => [t.id, t.amount]), [[`todo-용돈-${T0}`, 3000]]);
    await page.click('.todo-views button:has-text("일")');
    await page.click('.todo-nav button[aria-label="이전"]');
    await page.click('button[aria-label="용돈 완료"]');
    await page.waitForSelector('.sheet');
    await page.click('.sheet button[aria-label="닫기"]');
    await wait(page);
    const d = await db(page);
    assert.equal(d.transactions.length, 1);
    assert.equal(d.todo_checks.length, 2);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('카테고리 이름을 바꾸면 할 일의 기록 카테고리도 바뀜', async () => {
    const { ctx, page, errs } = await start([row('관리비', { pay: { ...pay, category: '식비' } })]);
    await menu(page, '카테고리');
    const input = page.locator('.sheet input').filter({ hasNot: page.locator('[type="hidden"]') });
    const n = await input.count();
    for (let i = 0; i < n; i += 1) if (await input.nth(i).inputValue() === '식비') { await input.nth(i).fill('밥값'); break; }
    await page.locator('.sheet button:has-text("저장")').last().click();
    await wait(page, 900);
    assert.equal((await db(page)).todos[0].pay.category, '밥값');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  for (const flag of ['__no025', '__no024']) {
    test(`${flag} DB: 보통 할 일은 저장, 기록을 켠 할 일만 보관 + 안내 → 실행하면 올라감`, async () => {
      const init = [`if (!sessionStorage.getItem('__ran')) sessionStorage.setItem('${flag}', '1');`];
      const plain = row('보통'); delete plain.pay; delete plain.rule;
      const { ctx, page, errs } = await start([plain], { beforeGoto: async (p) => { await clock(p); for (const s of init) await p.addInitScript(s); } });
      assert.equal(await page.locator('.board-off').count(), 0);
      await page.click('button[aria-label="보통 완료"]');
      await wait(page);
      assert.equal((await db(page)).todos[0].done, true);
      await page.click('button[aria-label="할 일 추가"]');
      await page.fill('#td-title', '기록');
      await page.click('.todo-pay .check');
      await page.click('.sheet button[type="submit"]');
      await wait(page, 700);
      assert.match(await page.innerText('.board-off'), /DB 업데이트\(025\)/);
      assert.equal((await pending(page)).length, 1);
      assert.equal(await page.locator('.notice.show:has-text("DB 업데이트")').count(), 0);
      await page.evaluate((f) => { sessionStorage.removeItem(f); sessionStorage.setItem('__ran', '1'); }, flag);
      await page.click('button:has-text("다시 확인")');
      await wait(page, 1000);
      assert.equal((await db(page)).todos.find((t) => t.title === '기록').pay.amount, 0);
      assert.equal((await pending(page)).length, 0);
      assert.equal(await page.locator('.board-off').count(), 0);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }
});

describe('백업·복원', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-bk-'));
  const todos = [row('a', { due: '2026-11-01', rule: daily }), row('b', { pay: { amount: 5, category: '식비', cardId: null } })];
  const checks = [{ id: `tc-a-${T0}`, user_id: 'u1', todo_id: 'a', date: T0, status: 'done', member_id: 'm1', checked_at: 5 }];
  const edit = (page, fn) => page.evaluate((src) => { const d = JSON.parse(sessionStorage.getItem('__fakedb')); new Function('d', src)(d); sessionStorage.setItem('__fakedb', JSON.stringify(d)); }, fn);

  for (const no025 of [false, true]) {
    test(`받은 파일로 할 일과 기록을 되살림${no025 ? ' (025 전이면 나머지만, 실행 후 다시)' : ''}`, async () => {
      const { ctx, page, errs } = await open(env, { seed: seed(todos, {}, { todo_checks: checks, transactions: [tx('t1')] }), path: '#todo', beforeGoto: clock });
      await menu(page, '백업');
      assert.match(await page.innerText('.backup'), /할 일 2개/);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("백업 파일 받기")')]);
      const file = path.join(dir, `b${no025}.json`);
      await dl.saveAs(file);
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.deepEqual([j.version, j.todos.length, j.todoChecks.length], [3, 2, 1]);
      await page.click('.sheet button[aria-label="닫기"]');
      await edit(page, 'd.todos = []; d.todo_checks = []; d.transactions = [];');
      if (no025) await page.evaluate(() => sessionStorage.setItem('__no025', '1'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await wait(page, 800);
      await menu(page, '백업');
      await page.setInputFiles('input[aria-label="백업 파일 고르기"]', file);
      await page.waitForSelector('.bk-preview');
      assert.match(norm(await page.innerText('.bk-counts')), /할 일: 새로 추가 2개/);
      await page.click('button:has-text("복원하기")');
      await wait(page, 900);
      if (no025) {
        assert.match(await page.innerText('.backup .err'), /025/);
        assert.equal((await db(page)).transactions.length, 1);
        assert.equal((await db(page)).todos.length, 0);
        await page.evaluate(() => sessionStorage.removeItem('__no025'));
        await page.click('button:has-text("복원하기")');
        await wait(page, 900);
      }
      assert.match(norm(await page.innerText('.bk-done')), /할 일 2개 추가/);
      const d = await db(page);
      assert.deepEqual(d.todos.map((t) => [t.id, t.user_id, !!t.rule, t.pay?.amount ?? null]), [['a', 'u1', true, null], ['b', 'u1', false, 5]]);
      assert.deepEqual(d.todo_checks.map((c) => [c.id, c.member_id]), [[`tc-a-${T0}`, 'm1']]);
      assert.equal(d.transactions.length, 1);
      await page.click('.sheet button[aria-label="닫기"]');
      await tab(page, '할 일');
      assert.equal(await page.locator('.todo-done .todo-row').count(), 1);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }
});

for (const width of [320, 360]) {
  test(`${width}px: 납부일·가계부 기록이 옆으로 넘치지 않음`, async () => {
    const { ctx, page, errs } = await open(env, { width, path: '#todo', beforeGoto: clock,
      seed: seed([row('긴이름'.repeat(15), { due: T0, member_id: 'm1', pay: { amount: 9999999999, category: '식비', cardId: null } })], { cards: [card], recurring: [{ ...rent, memo: '아주긴메모'.repeat(20), amount: 9999999999, day: 3 }] }) });
    for (const v of ['전체', '일', '주', '월']) {
      await page.click(`.todo-views button:has-text("${v}")`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, v);
    }
    await page.click('.todo-cell[aria-label^="12월 3일"]');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, '납부일');
    if (process.env.SHOT && width === 360) await page.screenshot({ path: `${process.env.SHOT}/w-month.png`, fullPage: true });
    await page.click('.quick-add button:has-text("자세히")');
    await page.click('.todo-pay .check');
    assert.ok(await page.evaluate(() => { const s = document.querySelector('.sheet'); return s.scrollWidth <= s.clientWidth; }));
    if (process.env.SHOT && width === 360) { await page.locator('.todo-pay').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOT}/w-form.png` }); }
    assert.deepEqual(errs, []);
    await ctx.close();
  });
}
