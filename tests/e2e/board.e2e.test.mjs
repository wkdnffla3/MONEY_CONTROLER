// 게시판(021): 주제·의견 쓰기/고치기/지우기, 내 것만, 실시간·알림, 021 전 안내, 오프라인
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, tab, seedScript, settings, db, norm } from './helpers.mjs';

const env = setup();
const people = settings({ members: [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }] });
const post = (id, o = {}) => ({ id, user_id: 'u1', author: 'u2', author_name: '준호', title: `주제 ${id}`, body: '', created_at: '2026-11-01T00:00:00+00:00', updated_at: null, ...o });
const cmt = (id, postId, o = {}) => ({ id, user_id: 'u1', post_id: postId, author: 'u2', author_name: '준호', body: `의견 ${id}`, created_at: '2026-11-02T00:00:00+00:00', updated_at: null, ...o });
const seed = (extra = {}) => seedScript({ settingsRow: people, extra: { ledger_members: [{ user_id: 'u2', ledger_id: 'u1', person_id: 'm2' }], ...extra } });
const rt = (page, table, payload) => page.evaluate(([t, p]) => window.__rt(t, p), [table, payload]);
const text = async (page, sel) => norm(await page.innerText(sel));

describe('게시판', () => {
  test('새 주제 → 의견 → 고치기 → 지우기 (서버에도)', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed() });
    await tab(page, '게시판');
    assert.ok(page.url().endsWith('#board'));
    assert.match(await text(page, '.board'), /함께 이야기할 주제를 올려 보세요/);
    assert.equal(await page.locator('.fab').count(), 0);

    await page.click('.board-head button');
    await page.click('.board-form button[type="submit"]');
    assert.match(await text(page, '.board-form .err'), /제목을 입력/);
    await page.fill('#board-title', '  겨울 여행  ');
    await page.fill('#board-body', '어디로 갈까?\nhttps://example.com/a');
    await page.click('.board-form button[type="submit"]');
    await page.waitForSelector('.board-row');
    assert.equal(await page.locator('.sheet').count(), 0);
    let d = await db(page);
    assert.equal(d.board_posts.length, 1);
    assert.deepEqual([d.board_posts[0].title, d.board_posts[0].user_id, d.board_posts[0].author], ['겨울 여행', 'u1', 'u1']);

    await page.click('.board-row');
    await page.waitForSelector('.board-post');
    assert.ok(page.url().endsWith(`#board/${d.board_posts[0].id}`));
    assert.equal(await page.locator('.memo-link').count(), 1);
    await page.fill('textarea[aria-label="의견 입력"]', '바다 어때');
    await page.click('button:has-text("남기기")');
    await page.waitForSelector('.board-comments li');
    assert.equal(await page.inputValue('textarea[aria-label="의견 입력"]'), '');

    await page.click('button[aria-label="의견 수정"]');
    await page.fill('textarea[aria-label="의견 고치기"]', '산 어때');
    await page.click('.board-comments button:has-text("저장")');
    await page.waitForSelector('.board-comments p:has-text("산 어때")');
    assert.match(await text(page, '.board-comments'), /\(고침\)/);
    assert.equal((await db(page)).board_comments[0].body, '산 어때');

    await page.click('button[aria-label="주제 수정"]');
    await page.fill('#board-title', '여름 여행');
    await page.click('.board-form button[type="submit"]');
    await page.waitForSelector('.board-post h2:has-text("여름 여행")');
    await page.waitForTimeout(300);

    await page.click('.board-back');
    await page.waitForSelector('.board-row');
    assert.match(await text(page, '.board-row'), /여름 여행.*💬 1/);
    await page.click('.board-row');
    await page.click('button[aria-label="의견 삭제"]');
    await page.click('.board-comments button:has-text("지우기")');
    await page.waitForFunction(() => !document.querySelector('.board-comments'));
    assert.equal((await db(page)).board_comments.length, 0);

    await page.click('button[aria-label="주제 삭제"]');
    await page.click('.leave-ask button:has-text("취소")');
    await page.click('button[aria-label="주제 삭제"]');
    await page.click('.leave-ask button:has-text("지우기")');
    await page.waitForSelector('.board .empty');
    d = await db(page);
    assert.equal(d.board_posts.length, 0);
    assert.ok(page.url().endsWith('#board'));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('ledger.outbox.u1') || '[]')), []); // 보낼 목록을 거치지 않음
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('최신순·의견 수, 남의 글·의견에는 수정·삭제 없음, 이름은 계정 기준', async () => {
    const s = seed({
      board_posts: [post('old'), post('new', { title: '새 글', author_name: '민지', created_at: '2026-11-05T00:00:00+00:00' }), post('other', { user_id: 'u3', author: 'u3', title: '남의 가계부' })],
      board_comments: [cmt('c1', 'new', { author_name: '민지' }), cmt('c2', 'new', { author: 'u1', author_name: '민지', created_at: '2026-11-03T00:00:00+00:00' })],
    });
    const { ctx, page, errs } = await open(env, { seed: s, path: '#board' });
    await page.waitForSelector('.board-row');
    assert.deepEqual((await page.locator('.board-title').allInnerTexts()).map(norm), ['새 글', '주제 old']);
    assert.match(await text(page, '.board-row >> nth=0'), /준호.*💬 2/); // 민지라고 보냈어도 계정의 사람 이름
    assert.match(await text(page, '.board-row >> nth=1'), /💬 0/);
    await page.click('.board-row >> nth=0');
    await page.waitForSelector('.board-post');
    assert.equal(await page.locator('button[aria-label="주제 수정"], button[aria-label="주제 삭제"]').count(), 0);
    assert.equal(await page.locator('button[aria-label="의견 수정"]').count(), 1);
    assert.equal(await page.locator('button[aria-label="의견 삭제"]').count(), 1);
    assert.deepEqual((await page.locator('.board-comments .cm-head b').allInnerTexts()).map(norm), ['준호', '민지']);
    // 휴대폰 뒤로 가기 → 목록
    await page.goBack();
    await page.waitForSelector('.board-row');
    assert.equal(await page.locator('.board-post').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('실시간: 다른 사람의 새 글·의견 알림 → 누르면 그 주제, 수정·삭제 반영', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed() });
    const p = post('p1', { title: '여행지', author_name: '민지', body: '긴 글' });
    await page.evaluate((x) => { const d = JSON.parse(sessionStorage.getItem('__fakedb')); d.board_posts = [x]; sessionStorage.setItem('__fakedb', JSON.stringify(d)); }, p);
    await rt(page, 'board_posts', { eventType: 'INSERT', new: p }); // 게시판을 열지 않은 상태
    await page.waitForSelector('.notify-banner');
    assert.match(await text(page, '.notify-banner'), /준호님이 게시판에 주제를 올렸어요.*여행지/);
    await page.click('.notify-banner .nb-main');
    await page.waitForSelector('.board-post h2:has-text("여행지")');

    await rt(page, 'board_comments', { eventType: 'INSERT', new: cmt('c1', 'p1') });
    await page.waitForSelector('.board-comments li');
    assert.match(await text(page, '.notify-banner'), /준호님이 게시판에 의견을 남겼어요/);
    await page.click('.notify-banner .nb-close');
    await rt(page, 'board_comments', { eventType: 'INSERT', new: cmt('c2', 'p1', { author: 'u1', author_name: '민지' }) });
    await page.waitForFunction(() => document.querySelectorAll('.board-comments li').length === 2);
    assert.equal(await page.locator('.notify-banner').count(), 0); // 내 글은 알림 없음

    // 긴 글은 바뀌지 않으면 실시간 수정 이벤트에 빠져 옴 → 예전 내용 유지
    await rt(page, 'board_posts', { eventType: 'UPDATE', new: { ...p, title: '여행지 투표', body: null, updated_at: '2026-11-06T00:00:00+00:00' } });
    await page.waitForSelector('.board-post h2:has-text("여행지 투표")');
    assert.equal(await text(page, '.board-body'), '긴 글');
    await rt(page, 'board_comments', { eventType: 'DELETE', old: { id: 'c1' } });
    await page.waitForFunction(() => document.querySelectorAll('.board-comments li').length === 1);
    await rt(page, 'board_posts', { eventType: 'DELETE', old: { id: 'p1' } });
    await page.waitForSelector('.board-off:has-text("지워졌거나")');
    await page.click('button:has-text("목록으로")');
    await page.waitForSelector('.board .empty');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('022: 같은 계정이라도 다른 기기에서 쓴 글은 알림, 이 기기가 쓴 글은 알리지 않음', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed() });
    const here = await page.evaluate(() => localStorage.getItem('ledger.device') || (localStorage.setItem('ledger.device', 'd-test-here'), 'd-test-here'));
    await rt(page, 'board_posts', { eventType: 'INSERT', new: post('mine', { author: 'u1', author_name: '민지', device_id: here }) });
    await page.waitForTimeout(300);
    assert.doesNotMatch(await text(page, 'body'), /게시판에 주제를 올렸어요/);
    await rt(page, 'board_posts', { eventType: 'INSERT', new: post('other', { author: 'u1', author_name: '민지', device_id: 'd-other-phone' }) });
    await page.waitForFunction(() => /게시판에 주제를 올렸어요/.test(document.body.innerText));
    await tab(page, '게시판');
    await page.click('.board-head button');
    await page.fill('#board-title', '기기 저장');
    await page.click('.board-form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('.board-form'));
    assert.equal((await db(page)).board_posts.find((p) => p.title === '기기 저장').device_id, here);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('022 전 DB: 기기 칸 없이 저장되고 하나만 생김', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed(), init: ['sessionStorage.setItem("__no022", "1")'] });
    await tab(page, '게시판');
    await page.click('.board-head button');
    await page.fill('#board-title', '옛 DB');
    await page.click('.board-form button[type="submit"]');
    await page.waitForSelector('.board-row');
    await page.click('.board-row');
    await page.fill('textarea[aria-label="의견 입력"]', '의견');
    await page.click('button:has-text("남기기")');
    await page.waitForSelector('.board-comments li');
    const d = await db(page);
    assert.deepEqual([d.board_posts.length, d.board_comments.length], [1, 1]);
    assert.ok(!('device_id' in d.board_posts[0]) && !('device_id' in d.board_comments[0]));
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('이미 지워진 글에 의견 → 안내하고 쓴 글은 그대로, 응답만 못 받은 글은 다시 눌러도 하나', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed({ board_posts: [post('p1')] }), path: '#board/p1' });
    await page.waitForSelector('.board-post');
    await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__fakedb')); d.board_posts = []; sessionStorage.setItem('__fakedb', JSON.stringify(d)); });
    await page.fill('textarea[aria-label="의견 입력"]', '늦은 의견');
    await page.click('button:has-text("남기기")');
    await page.waitForSelector('.toast:has-text("주제가 지워져서")');
    assert.equal(await page.inputValue('textarea[aria-label="의견 입력"]'), '늦은 의견');

    await page.click('.board-back');
    await page.click('.board-head button');
    await page.fill('#board-title', '한 번만');
    await page.evaluate(() => { window.__net = 'lost'; });
    await page.click('.board-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.board-form .err')?.textContent);
    // 저장이 안 끝났으니 바깥을 눌러 닫으려 하면 물어봄
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.sheet .leave-ask').count(), 1);
    await page.click('.leave-ask button:has-text("계속 입력")');
    await page.fill('#board-title', '한 번만!');
    await page.click('.board-form button[type="submit"]');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
    await page.waitForSelector('.board-row:has-text("한 번만!")');
    assert.deepEqual((await db(page)).board_posts.map((x) => x.title), ['한 번만!']);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('공유 참여자 B도 같은 글을 보고 씀, 다른 가계부 사람은 못 봄', async () => {
    const s = seed({ board_posts: [post('p1', { author: 'u1', author_name: '민지', title: 'A의 주제' })] });
    for (const [uid, sees] of [['u2', 1], ['u3', 0]]) {
      const { ctx, page, errs } = await open(env, { seed: s, path: '#board', init: [`sessionStorage.setItem('__uid', '${uid}')`] });
      await page.waitForSelector('.board');
      assert.equal(await page.locator('.board-row').count(), sees);
      if (sees) {
        await page.click('.board-row');
        assert.equal(await page.locator('button[aria-label="주제 수정"]').count(), 0);
        await page.fill('textarea[aria-label="의견 입력"]', 'B의 의견');
        await page.click('button:has-text("남기기")');
        await page.waitForSelector('.board-comments li.mine');
        const c = (await db(page)).board_comments[0];
        assert.deepEqual([c.user_id, c.author, c.author_name], ['u1', 'u2', '준호']);
      }
      assert.deepEqual(errs, []);
      await ctx.close();
    }
  });

  test('021 전 DB: 안내만 보이고 다른 화면은 정상, 실행 뒤 "다시 확인"이면 열림', async () => {
    const { ctx, page, errs } = await open(env, { seed: seed(), init: ['if (!sessionStorage.getItem("__ran021")) sessionStorage.setItem("__no021", "1")'] });
    assert.equal(await page.locator('.notice.show:has-text("DB 업데이트")').count(), 0); // 선택 업데이트라 위쪽 안내는 없음
    assert.equal(await page.evaluate(() => window.__rtH.filter((x) => x[0].startsWith('board')).length), 0); // 없는 테이블은 구독 안 함
    await tab(page, '게시판');
    await page.waitForSelector('.board-off');
    assert.match(await text(page, '.board-off'), /DB 업데이트\(021\)가 필요해요/);
    assert.equal(await page.locator('.board-head, .fab').count(), 0);
    await page.evaluate(() => { sessionStorage.removeItem('__no021'); sessionStorage.setItem('__ran021', '1'); });
    await page.click('.board-off button');
    await page.waitForSelector('.board .empty');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('오프라인: 이미 본 글은 보이고 쓰기는 막힘, 처음이면 안내', async () => {
    const { ctx, page } = await open(env, { seed: seed({ board_posts: [post('p1')] }), path: '#board' });
    await page.waitForSelector('.board-row');
    await ctx.setOffline(true);
    await page.waitForFunction(() => document.querySelector('.board-head button').disabled);
    await page.click('.board-row');
    assert.ok(await page.isDisabled('textarea[aria-label="의견 입력"]'));
    await ctx.close();

    const b = await open(env, { seed: seed({ board_posts: [post('p1')] }) });
    await b.ctx.setOffline(true);
    await tab(b.page, '게시판');
    await b.page.waitForSelector('.board-off:has-text("오프라인이라")');
    await b.ctx.setOffline(false);
    await b.page.waitForSelector('.board-row');
    assert.deepEqual(b.errs, []);
    await b.ctx.close();
  });

  for (const width of [320, 1280]) {
    test(`긴 글자도 옆으로 넘치지 않음 (${width}px)`, async () => {
      const s = seed({
        board_posts: [post('p1', { author: 'u1', author_name: '가'.repeat(20), title: 'W'.repeat(60), body: 'x'.repeat(2000) })],
        board_comments: [cmt('c1', 'p1', { author: 'u1', author_name: 'W'.repeat(20), body: 'y'.repeat(500), updated_at: '2026-11-03T00:00:00Z' }), cmt('c2', 'p1')],
      });
      const { ctx, page, errs } = await open(env, { seed: s, path: '#board', width });
      const fits = async (where) => { const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(w <= 1, `${where}: ${w}px`); };
      await page.waitForSelector('.board-row');
      await fits('목록');
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/board-list-${width}.png` });
      await page.click('.board-row');
      await page.click('button[aria-label="주제 삭제"]');
      await fits('지우기 확인');
      await page.click('button[aria-label="의견 수정"]');
      await fits('의견 고치기');
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/board-post-${width}.png`, fullPage: true });
      await page.click('button[aria-label="주제 수정"]');
      await page.waitForSelector('.board-form');
      await fits('주제 수정');
      assert.ok(await page.evaluate(() => { const x = document.querySelector('.sheet'); return x.scrollWidth - x.clientWidth; }) <= 1);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }
});
