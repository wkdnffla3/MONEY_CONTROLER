// 저축 목표: 만들기, 연결한 카테고리 지출이 자동으로 쌓임, 모은 돈 더하기, 지우기·되돌리기, 019 전 DB 보관
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, settings, tx, db, pending, settle } from './helpers.mjs';

const env = setup();

async function createGoal(page) {
  await page.click('.goals-card button:has-text("저축 목표 만들기")');
  await settle(page);
  await page.fill('#gl-name', '여행');
  await page.fill('#gl-target', '1000000');
  await page.fill('#gl-base', '100000');
  await page.click('.sheet .chip:has-text("식비")');
  await page.click('.sheet button[type="submit"]:has-text("만들기")');
  await page.waitForSelector('.goal-list li');
}

describe('저축 목표', () => {
  test('만들기 → 식비 지출이 자동으로 쌓임 → 모은 돈 더하기 → 지우고 되돌리기', async () => {
    const seed = seedScript({ settingsRow: settings(), transactions: [tx('a1', { amount: 9000 }), tx('a2', { amount: 5000, category: '교통' })] });
    const { ctx, page, errs } = await open(env, { seed });
    await createGoal(page);
    // 오늘 쓴 식비 9,000원이 더해짐 (교통은 아님)
    assert.match(await page.innerText('.goal-list li'), /109,000원[\s\S]*1,000,000원[\s\S]*10%/);
    await page.waitForTimeout(500);
    let d = await db(page);
    assert.equal(d.settings[0].goals.length, 1);
    assert.equal(d.settings[0].goals[0].cat, '식비');

    await page.click('.goal-list button:has-text("모은 돈 더하기")');
    await page.fill('.goal-add input', '50000');
    await page.click('.goal-add button[type="submit"]');
    await page.waitForFunction(() => /159,000원/.test(document.querySelector('.goal-list li')?.innerText || ''));
    await page.waitForTimeout(500);
    d = await db(page);
    assert.equal(d.settings[0].goals[0].base, 150000);

    // 지우기 → 되돌리기
    await page.click('.goal-list button:has-text("삭제")');
    await page.waitForFunction(() => !document.querySelector('.goal-list li'));
    await page.click('.toast button:has-text("되돌리기")');
    await page.waitForSelector('.goal-list li');

    // 가계부 화면 카드
    await page.keyboard.press('Escape');
    await page.waitForSelector('.goals-card .goal-rows li');
    assert.match(await page.innerText('.goals-card'), /여행[\s\S]*15%[\s\S]*159,000원/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('019 전 DB → 목표는 기기에 보관 + 업데이트 안내 → 019 실행하면 자동으로 올라감', async () => {
    const { ctx, page, errs } = await open(env, { init: [() => { if (!sessionStorage.getItem('__set019')) { sessionStorage.setItem('__set019', '1'); sessionStorage.setItem('__no019', '1'); } }] });
    await createGoal(page);
    await page.waitForTimeout(1200);
    let d = await db(page);
    assert.equal((d.settings[0].goals || []).length, 0);
    assert.equal((await pending(page)).filter((o) => o.kind === 'goals').length, 1);
    assert.match(await page.innerText('.notice:has-text("DB 업데이트")'), /019_\*\.sql/);
    await page.evaluate(() => sessionStorage.removeItem('__no019')); // = 019 실행
    await page.reload();
    await page.waitForSelector('.nav-tabs');
    await page.waitForTimeout(1500);
    d = await db(page);
    assert.equal(d.settings[0].goals.length, 1);
    assert.equal((await pending(page)).length, 0);
    assert.match(await page.innerText('.goals-card'), /여행/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
