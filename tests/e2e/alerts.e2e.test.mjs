// 예산 초과·카드 결제일 앱 안 알림 (화면 위 배너, 이 기기에서 한 번씩)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, settings, tx, today } from './helpers.mjs';
import { addDays, addMonths } from '../../supabase/functions/_shared/alerts.js';

const env = setup();

describe('예산 초과·카드 결제일 알림', () => {
  test('열면 예산 80%·카드 결제일 2일 전 배너 → 다시 열면 안 뜸 → 더 써서 100% 넘으면 새 배너', async () => {
    const target = addDays(today(), 2);
    const ym = target.slice(0, 7);
    const seed = seedScript({
      settingsRow: settings({ budget: 10000, cards: [{ id: 'k1', name: '신한', payDay: Number(target.slice(8)), closeDay: 31, color: 0 }] }),
      transactions: [
        tx('a1', { amount: 9000, memo: '장보기' }),
        // 두 달 전 할부 2개월 → 결제월에 2회차 10,000원 (이번 달 예산에는 안 들어감)
        tx('c1', { amount: 20000, date: addMonths(ym, -2) + '-05', card_id: 'k1', inst_months: 2, memo: '가전' }),
      ],
    });
    const { ctx, page, errs } = await open(env, { seed });
    await page.waitForSelector('.notify-banner.nb-budget');
    assert.match(await page.innerText('.notify-banner.nb-budget'), /이번 달 예산의 80%를 썼어요[\s\S]*9,000원/);
    await page.waitForSelector('.notify-banner.nb-cardDue');
    assert.match(await page.innerText('.notify-banner.nb-cardDue'), /신한 결제일이 2일 뒤예요[\s\S]*10,000원/);

    // 다시 열어도 같은 알림은 안 뜸 (이 기기에서 이미 보여 줌)
    await page.reload();
    await page.waitForSelector('.summary, .budget-card, main');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('.notify-banner.nb-budget, .notify-banner.nb-cardDue').count(), 0);

    // 2,000원 더 써서 100% 넘음 → "예산을 넘었어요"
    await page.click('button.fab');
    await page.fill('.sheet .amount-input input', '2000');
    await page.click('.sheet button[type="submit"]');
    await page.waitForSelector('.notify-banner.nb-budget');
    assert.match(await page.innerText('.notify-banner.nb-budget'), /이번 달 예산을 넘었어요[\s\S]*11,000원/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('알림 설정에서 끄면 안 뜸', async () => {
    const seed = seedScript({ settingsRow: settings({ budget: 10000 }), transactions: [tx('a1', { amount: 9500 })] });
    const off = `localStorage.setItem('ledger.notify.u1', JSON.stringify({ budget: false, cardDue: false }))`;
    const { ctx, page, errs } = await open(env, { seed, init: [off] });
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('.notify-banner.nb-budget').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
