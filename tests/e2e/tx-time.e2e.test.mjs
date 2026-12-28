// 내역 시각(029): 새 내역은 지금 시각 자동, 고칠 수 있음, 목록은 시:분 + 같은 날은 시각 순, 029 전 DB는 시각만 빼고 저장
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, tx, db, pending, norm } from './helpers.mjs';

const env = setup();
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
const seed = seedScript({ transactions: [
  tx('m', { memo: '아침', tx_time: '08:10:00', created_at: 3 }),
  tx('e', { memo: '저녁', tx_time: '19:45:30', created_at: 1 }),
  tx('n', { memo: '시각없음', created_at: 2 }),
] });
const save = async (page) => { await page.click('.sheet button[type="submit"]'); await page.waitForTimeout(700); };

describe('내역 시각', () => {
  test('목록: 같은 날은 시각 늦은 순, 시:분만 보이고 시각 없는 내역은 아래', async () => {
    const { ctx, page, errs } = await open(env, { seed, path: '#list' });
    const rows = (await page.locator('.day-group').first().locator('.tx').allInnerTexts()).map(norm);
    assert.match(rows[0], /19:45.*저녁/);
    assert.ok(!rows[0].includes('19:45:30'));
    assert.match(rows[1], /08:10.*아침/);
    assert.match(rows[2], /시각없음/);
    assert.equal(await page.locator('.tx:has-text("시각없음") .tx-time').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('새 내역: 지금 시각이 채워져 저장, 고친 시각은 그대로 저장, 수정 창에서 초까지 보임', async () => {
    const { ctx, page, errs } = await open(env, { path: '#list' });
    await page.click('.fab');
    await page.waitForSelector('.sheet');
    const time = page.locator('.sheet input[type="time"]');
    assert.match(await time.inputValue(), TIME_RE);
    await page.fill('.sheet .amount-input input', '4100');
    await save(page);
    let row = (await db(page)).transactions.find((t) => t.amount === 4100);
    assert.match(row.tx_time, TIME_RE);
    // 직접 고친 시각
    await page.click('.fab');
    await page.waitForSelector('.sheet');
    await page.fill('.sheet .amount-input input', '5200');
    await page.fill('.sheet input[type="time"]', '07:08:09');
    await save(page);
    row = (await db(page)).transactions.find((t) => t.amount === 5200);
    assert.equal(row.tx_time, '07:08:09');
    assert.match(norm(await page.locator('.tx:has-text("5,200")').innerText()), /07:08/);
    // 수정: 시각 지우면 시각 없이 저장
    await page.click('.tx:has-text("5,200")');
    await page.waitForSelector('.sheet');
    assert.equal(await page.locator('.sheet input[type="time"]').inputValue(), '07:08:09');
    await page.fill('.sheet input[type="time"]', '');
    await save(page);
    row = (await db(page)).transactions.find((t) => t.amount === 5200);
    assert.equal(row.tx_time, null);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('029 전 DB: 시각만 빼고 저장되고 029 안내, 실행하면 시각과 함께 저장', async () => {
    const no029 = () => sessionStorage.setItem('__no029', '1');
    const { ctx, page, errs } = await open(env, { path: '#list', init: [no029] });
    assert.match(await page.innerText('.notice.show'), /029_\*\.sql/);
    await page.click('.fab');
    await page.waitForSelector('.sheet');
    await page.fill('.sheet .amount-input input', '6300');
    await save(page);
    const row = (await db(page)).transactions.find((t) => t.amount === 6300);
    assert.ok(row);
    assert.equal('tx_time' in row, false);
    assert.equal((await pending(page)).length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
