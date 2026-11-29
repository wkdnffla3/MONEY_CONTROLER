// 카드 알림 자동 저장: 안드로이드 앱이 #paylink=<연결 키> 로 열면 확인 후 연결, 목록·연결 끊기, 020 전 DB 안내
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, seedScript, settings, db, menu, settle } from './helpers.mjs';

const env = setup();
const KEY = 'ab'.repeat(32);

describe('카드 알림 자동 저장 기기', () => {
  test('#paylink= 로 열면 확인 양식 → 연결 → 목록에 보이고 끊을 수 있음', async () => {
    const seed = seedScript({ settingsRow: settings({ members: [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }] }) });
    const { ctx, page, errs } = await open(env, { seed, path: `#paylink=${KEY}` });
    await page.waitForSelector('.pay-link');
    await settle(page);
    // 주소에서 키를 바로 지움
    assert.equal(await page.evaluate(() => window.location.hash), '');
    await page.fill('#pd-name', '민지 갤럭시');
    await page.click('.pay-link .chip:has-text("준호")');
    await page.click('.pay-link button[type="submit"]');
    await page.waitForSelector('.pay-linked');
    await page.waitForSelector('.pay-device-list li');
    assert.match(await page.innerText('.pay-device-list li'), /민지 갤럭시[\s\S]*아직 저장한 적 없음[\s\S]*준호/);
    let d = await db(page);
    assert.deepEqual(d.pay_devices.map((x) => [x.token, x.name, x.person_id]), [[KEY, '민지 갤럭시', 'm2']]);

    // 연결 끊기
    page.once('dialog', (dlg) => dlg.accept());
    await page.click('.pay-device-list button:has-text("연결 끊기")');
    await page.waitForSelector('.pay-devices .empty');
    d = await db(page);
    assert.equal(d.pay_devices.length, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  test('형식이 틀린 키는 무시, 메뉴에서 열면 목록만, 020 전 DB면 안내', async () => {
    const { ctx, page, errs } = await open(env, { path: '#paylink=zzzz', init: [() => sessionStorage.setItem('__no020', '1')] });
    await page.waitForTimeout(300);
    assert.equal(await page.$('.pay-link'), null);
    await menu(page, '카드 알림 자동 저장');
    await page.waitForSelector('.pay-devices .notice');
    assert.match(await page.innerText('.pay-devices .notice'), /020_pay_devices\.sql/);
    assert.equal(await page.$('.pay-link'), null);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
});
