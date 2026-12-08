// 가계부 탭 카테고리별 지출: 6개 넘으면 5개 + "그 외", "그 외"를 누르면 들어간 카테고리를 펼쳐 보기
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, tx, norm } from './helpers.mjs';

const env = setup();
const cats = ['식비', '카페·간식', '교통', '쇼핑', '주거·통신', '의료·건강', '문화·여가', '교육'];
// 금액: 식비 8000 … 교육 1000 → 위 5개 + 그 외(의료·건강 3000, 문화·여가 2000, 교육 1000)
const seed = seedScript({ transactions: cats.map((c, i) => tx('d' + i, { category: c, amount: (8 - i) * 1000 })) });

describe('카테고리별 지출 도넛', () => {
  test('"그 외"를 누르면 세부 카테고리, 다시 누르면 접힘', async () => {
    const { ctx, page, errs } = await open(env, { seed });
    const card = page.locator('.card', { has: page.locator('h2:has-text("카테고리별 지출")') });
    const rest = card.locator('.legend-rest button');
    assert.match(norm(await rest.innerText()), /그 외 3개 17%.*6,000원/);
    assert.equal(await rest.getAttribute('aria-expanded'), 'false');
    assert.equal(await card.locator('.legend-more').count(), 0);
    await rest.click();
    assert.equal(await rest.getAttribute('aria-expanded'), 'true');
    const more = (await card.locator('.legend-more li').allInnerTexts()).map(norm);
    assert.equal(more.length, 3);
    assert.match(more[0], /의료·건강 8%.*3,000원/);
    assert.match(more[1], /문화·여가 6%.*2,000원/);
    assert.match(more[2], /교육 3%.*1,000원/);
    await rest.click();
    assert.equal(await card.locator('.legend-more').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
