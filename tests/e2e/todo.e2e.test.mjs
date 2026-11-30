// 할 일(023): 추가·완료·수정·삭제, 담당·마감, 오프라인, 실시간, 충돌, 023 전 보관
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, tab, seedScript, settings, db, pending, norm, today, addTx, settle } from './helpers.mjs';

const env = setup();
const people = settings({ members: [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }] });
const row = (id, o = {}) => ({ id, user_id: 'u1', title: id, memo: '', due: null, member_id: null, done: false, done_at: null, created_at: 1, version: 1, ...o });
const seed = (todos = [], o = {}) => seedScript({ settingsRow: people, extra: { todos }, ...o });
const other = (page, fn) => page.evaluate((src) => {
  const d = JSON.parse(sessionStorage.getItem('__fakedb'));
  new Function('d', src)(d);
  sessionStorage.setItem('__fakedb', JSON.stringify(d));
}, fn);
const quick = async (page, t) => { await page.fill('input[aria-label="할 일 이름"]', t); await page.click('.quick-add button[type="submit"]'); await page.waitForTimeout(500); };
const titles = async (page, sel) => page.locator(`${sel} .nm`).allInnerTexts();
const toast = async (page) => norm(await page.innerText('.toast'));

describe('할 일', () => {
  test('추가 → 자세히 → 완료 → 수정 → 삭제·되돌리기', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed() });
    await tab(page, '할 일');
    assert.ok(page.url().endsWith('#todo'));
    assert.equal(await page.locator('.board-off').count(), 0);
    await quick(page, '  청소 ');
    assert.deepEqual(await titles(page, '.todo-open'), ['청소']);
    await page.fill('input[aria-label="할 일 이름"]', '관리비');
    await page.click('.quick-add button:has-text("자세히")');
    await page.waitForSelector('#td-title');
    assert.equal(await page.inputValue('#td-title'), '관리비');
    await page.click('.todo-due button:has-text("오늘")');
    await page.click('.sheet .chip:has-text("준호")');
    await page.fill('#td-memo', 'https://example.com/a');
    await page.click('.sheet button[type="submit"]');
    await page.waitForTimeout(500);
    assert.deepEqual(await titles(page, '.todo-open'), ['관리비', '청소']);
    assert.match(norm(await page.innerText('.todo-open li')), /준호.*오늘까지.*🔗/);
    assert.match(norm(await page.innerText('.nav-tabs button:has-text("할 일")')), /1/);
    let d = await db(page);
    const r = d.todos.find((t) => t.title === '관리비');
    assert.deepEqual([r.user_id, r.due, r.member_id, r.done, r.version], ['u1', today(), 'm2', false, 1]);

    await page.click('button[aria-label="관리비 완료"]');
    await page.waitForTimeout(500);
    assert.deepEqual(await titles(page, '.todo-done'), ['관리비']);
    d = await db(page);
    assert.ok(d.todos.find((t) => t.title === '관리비').done_at > 0);
    assert.equal(await page.locator('.nav-tabs button:has-text("할 일") .badge').count(), 0);

    await page.click('button[aria-label="청소 수정"]');
    await page.fill('#td-title', '');
    await page.click('.sheet button[type="submit"]');
    assert.match(await page.innerText('.sheet .err'), /입력해/);
    await page.fill('#td-title', '대청소');
    await page.click('.sheet button[type="submit"]');
    await page.waitForTimeout(500);
    assert.deepEqual(await titles(page, '.todo-open'), ['대청소']);

    await page.click('button[aria-label="대청소 수정"]');
    await page.click('.sheet button:has-text("삭제")');
    await page.waitForTimeout(500);
    assert.equal((await db(page)).todos.length, 1);
    await page.click('.toast button:has-text("되돌리기")');
    await page.waitForTimeout(500);
    assert.deepEqual(await titles(page, '.todo-open'), ['대청소']);

    await page.click('button:has-text("완료한 것 지우기")');
    await page.waitForTimeout(500);
    assert.deepEqual((await db(page)).todos.map((t) => t.title), ['대청소']);
    await page.click('.toast button:has-text("되돌리기")');
    await page.waitForTimeout(500);
    assert.deepEqual(await titles(page, '.todo-done'), ['관리비']);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('담당별 보기: 걸러 보고, 그 상태로 추가하면 그 사람 담당. + 버튼으로 추가', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a', { member_id: 'm1' }), row('b', { member_id: 'm2' }), row('c')]) });
    assert.equal((await titles(page, '.todo-open')).length, 3);
    await page.click('.who-filter .chip:has-text("민지")');
    assert.deepEqual(await titles(page, '.todo-open'), ['a']);
    await quick(page, 'd');
    assert.equal((await db(page)).todos.find((t) => t.title === 'd').member_id, 'm1');
    await page.click('button[aria-label="할 일 추가"]');
    await page.waitForSelector('#td-title');
    assert.equal(await page.getAttribute('.sheet .chip:has-text("민지")', 'aria-pressed'), 'true');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('오프라인에서 추가·완료 → 새로고침해도 남고, 연결되면 한 번만 올라감', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a')]) });
    await page.evaluate(() => sessionStorage.setItem('__down', '1'));
    await quick(page, '오프라인');
    await page.click('button[aria-label="오프라인 완료"]');
    await page.click('button[aria-label="a 완료"]');
    await page.waitForTimeout(300);
    assert.equal((await pending(page)).length, 2);
    await page.reload();
    await page.waitForSelector('.todo-done');
    await settle(page);
    assert.equal((await titles(page, '.todo-done')).length, 2);
    await page.evaluate(() => { sessionStorage.removeItem('__down'); window.dispatchEvent(new Event('offline')); });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(1500);
    const d = await db(page);
    assert.deepEqual(d.todos.map((t) => [t.title, t.done]).sort(), [['a', true], ['오프라인', true]]);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('저장됐는데 응답이 사라짐 → 다시 보내도 하나, 충돌 알림 없음', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed() });
    await page.evaluate(() => { window.__net = 'lost'; });
    await quick(page, '123');
    await page.waitForTimeout(4000);
    assert.equal((await db(page)).todos.length, 1);
    assert.equal((await pending(page)).length, 0);
    assert.doesNotMatch(await page.innerText('.toast'), /다른 기기/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('다른 기기의 추가·삭제가 실시간으로 반영', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a')]) });
    await other(page, `d.todos.push({ ...d.todos[0], id: 'n', title: '새것' });`);
    await page.evaluate(() => window.__rt('todos', { eventType: 'INSERT', new: { id: 'n' } }));
    await page.waitForTimeout(900);
    assert.deepEqual((await titles(page, '.todo-open')).sort(), ['a', '새것']);
    await other(page, `d.todos = d.todos.filter((t) => t.id !== 'a');`);
    await page.evaluate(() => window.__rt('todos', { eventType: 'DELETE', old: { id: 'a' } }));
    await page.waitForTimeout(900);
    assert.deepEqual(await titles(page, '.todo-open'), ['새것']);
    assert.equal(await page.locator('.notify-banner').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('수정 창을 연 사이 다른 기기가 고침 → 저장 안 함 → "내 것으로 저장"', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a')]) });
    await page.click('button[aria-label="a 수정"]');
    await other(page, `Object.assign(d.todos[0], { title: '남이 고침', version: 2 });`);
    await page.evaluate(() => window.__rt('todos', { eventType: 'UPDATE', new: { id: 'a' } }));
    await page.waitForTimeout(800);
    await page.fill('#td-title', '내 수정');
    await page.click('.sheet button[type="submit"]');
    await page.waitForTimeout(900);
    assert.match(await toast(page), /먼저 고친 할 일이라/);
    assert.equal((await db(page)).todos[0].title, '남이 고침');
    await page.click('.toast button:has-text("내 것으로 저장")');
    await page.waitForTimeout(900);
    assert.deepEqual((await db(page)).todos.map((t) => [t.title, t.version]), [['내 수정', 3]]);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('다른 기기가 고친 할 일은 지우지 않음 → "그래도 지우기"', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a'), row('b', { created_at: 2 })]) });
    await other(page, `Object.assign(d.todos[0], { memo: '메모', version: 2 }); d.todos = d.todos.filter((t) => t.id !== 'b');`);
    await page.click('button[aria-label="a 삭제"]');
    await page.waitForTimeout(900);
    assert.match(await toast(page), /고친 할 일이라 지우지 않았어요/);
    await page.click('.toast button:has-text("그래도 지우기")');
    await page.waitForTimeout(900);
    assert.equal((await db(page)).todos.length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  for (const no17 of [false, true]) {
    test(`023 전 DB${no17 ? ' (017도 없음)' : ''}: 안내 + 보관, 다른 저장은 정상 → 실행하면 올라감`, async () => {
      const init = [() => { if (!sessionStorage.getItem('__ran023')) sessionStorage.setItem('__no023', '1'); }];
      if (no17) init.push(() => sessionStorage.setItem('__no017', '1'));
      const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed(), init });
      assert.match(await page.innerText('.board-off'), /DB 업데이트\(023\)/);
      if (!no17) assert.equal(await page.locator('.notice.show').count(), 0);
      assert.equal(await page.evaluate(() => (window.__rtH || []).filter(([t]) => t === 'todos').length), 0); // 없는 테이블은 구독 안 함
      await quick(page, '미리 적음');
      assert.deepEqual(await titles(page, '.todo-open'), ['미리 적음']);
      await tab(page, '내역');
      await addTx(page, 1234, '점심');
      const d = await db(page);
      assert.equal(d.transactions.length, 1);
      assert.equal(d.todos?.length || 0, 0);
      assert.equal((await pending(page)).length, 1);
      if (!no17) assert.equal(await page.locator('.notice.show:has-text("DB 업데이트")').count(), 0);
      await tab(page, '할 일');
      await page.evaluate(() => { sessionStorage.removeItem('__no023'); sessionStorage.setItem('__ran023', '1'); });
      await page.click('button:has-text("다시 확인")');
      await page.waitForTimeout(1200);
      assert.deepEqual((await db(page)).todos.map((t) => t.title), ['미리 적음']);
      assert.equal((await pending(page)).length, 0);
      assert.equal(await page.locator('.board-off').count(), 0);
      assert.ok(await page.evaluate(() => window.__rtH.filter(([t]) => t === 'todos').length) >= 2);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }

  test('할 일만 못 받아도(일시 오류) 내역은 보이고, 있던 할 일과 안내는 그대로', async () => {
    const { ctx, page, errs } = await open(env, { path: '#todo', seed: seed([row('a')]) });
    await page.evaluate(() => { sessionStorage.setItem('__downRead', 'todos'); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(700);
    assert.deepEqual(await titles(page, '.todo-open'), ['a']);
    assert.equal(await page.locator('.board-off').count(), 0);
    await page.click('button[aria-label="a 완료"]');
    await page.waitForTimeout(600);
    assert.equal((await db(page)).todos[0].done, true); // 버전 표도 남아 있어 충돌 없이 저장
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('다른 가계부의 할 일은 안 보임, 공유 가계부면 주인의 할 일', async () => {
    const list = [row('내 것'), row('남의 것', { user_id: 'u2' })];
    const a = await open(env, { path: '#todo', seed: seed(list) });
    assert.deepEqual(await titles(a.page, '.todo-open'), ['내 것']);
    await a.ctx.close();
    const b = await open(env, { path: '#todo', seed: seed(list, { extra: { todos: list, ledger_members: [{ user_id: 'u2', ledger_id: 'u1', person_id: 'm2' }] } }),
      init: [() => sessionStorage.setItem('__uid', 'u2')] });
    assert.deepEqual(await titles(b.page, '.todo-open'), ['내 것']);
    await quick(b.page, '참여자가');
    assert.equal((await db(b.page)).todos.find((t) => t.title === '참여자가').user_id, 'u1');
    await b.ctx.close();
  });

  for (const width of [320, 360, 390]) {
    test(`${width}px: 긴 제목·메모·두 자리 숫자에도 옆으로 넘치지 않음`, async () => {
      const todos = Array.from({ length: 12 }, (_, i) => row(`t${i}`, { title: i ? `할 일 ${i}` : 'ㄱ'.repeat(100), memo: 'm'.repeat(200), due: '2026-01-01', member_id: 'm1', created_at: i }));
      const items = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, user_id: 'u1', name: `물품${i}`, qty: 1, price: 0, category: '식비', memo: '', member_id: null, checked: false, status: 'todo', paid: null, tx_id: null, bought_at: null, created_at: i }));
      const { ctx, page, errs } = await open(env, { width, path: '#todo', seed: seed(todos, { extra: { todos, shopping_items: items } }) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width);
      if (width >= 360) assert.ok(await page.evaluate(() => { const n = document.querySelector('.nav-tabs'); return n.scrollWidth <= n.clientWidth; }), '탭이 다 보임');
      const ys = new Set();
      for (let i = 0; i < 6; i++) ys.add(Math.round((await page.locator('.nav-tabs button').nth(i).boundingBox()).y));
      assert.equal(ys.size, 1);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/todo-${width}.png` });
      await page.click('button[aria-label="할 일 1 수정"]');
      await page.waitForSelector('#td-title');
      assert.ok(await page.evaluate(() => document.querySelector('.sheet').scrollWidth) <= width);
      if (process.env.SHOT && width === 360) await page.screenshot({ path: `${process.env.SHOT}/todo-form.png` });
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }
});
