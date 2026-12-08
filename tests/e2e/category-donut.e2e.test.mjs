// 가계부 탭 카테고리별 지출: "그 외"로 묶지 않고 카테고리 전체를 큰 순으로 보여 줌
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, tx, norm } from './helpers.mjs';

const env = setup();
const cats = ['식비', '카페·간식', '교통', '쇼핑', '주거·통신', '의료·건강', '문화·여가', '교육'];
// 금액: 식비 8000 … 교육 1000
const seed = seedScript({ transactions: cats.map((c, i) => tx('d' + i, { category: c, amount: (8 - i) * 1000 })) });

describe('카테고리별 지출 도넛', () => {
  test('카테고리 8개 모두 범례·그래프에 보이고 "그 외"는 없음', async () => {
    const { ctx, page, errs } = await open(env, { seed });
    const card = page.locator('.card', { has: page.locator('h2:has-text("카테고리별 지출")') });
    const rows = (await card.locator('.legend li').allInnerTexts()).map(norm);
    assert.equal(rows.length, 8);
    cats.forEach((c, i) => assert.ok(rows[i].startsWith(c + ' '), rows[i]));
    assert.match(rows[7], /교육 3%.*1,000원/);
    assert.equal(rows.filter((r) => r.includes('그 외')).length, 0);
    assert.equal(await card.locator('.donut circle').count(), 8);
    const sum = rows.reduce((s, r) => s + Number(r.match(/(\d+)%/)[1]), 0);
    assert.equal(sum, 100);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
