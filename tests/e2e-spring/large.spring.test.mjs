// tests/e2e/large.e2e.test.mjs 를 스프링 상대로: 내역 1,205건을 스프링(GET /api/transactions)에서 1,000줄씩 받음
// 가짜 Supabase 에는 내역이 하나도 없음 → 화면에 보이는 1,205건은 모두 스프링(→ Postgres RLS)에서 온 것.
// 혼자 실행하지 않음: server/ 의 SpringE2ETest 가 Postgres·스프링을 띄우고 SPRING_URL 을 넘겨 실행
//   (cd server && ./gradlew test --tests '*SpringE2ETest' -Pe2e)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, menu, seedScript } from '../e2e/helpers.mjs';
import { OUT_SPRING } from './build.mjs';

const SPRING = process.env.SPRING_URL;
const env = setup(OUT_SPRING);

// 브라우저 안에서 실행: 기기 캐시에 들어간 내역 수 (없으면 -1)
const CACHE_COUNT = `(() => {
  const c = localStorage.getItem('ledger.cache.u1') || sessionStorage.getItem('ledger.cache.u1');
  return c ? Object.keys(JSON.parse(c).tx || {}).length : -1;
})()`;

test('내역 1,205건 → 스프링에서 모두 불러오고, 백업에도 전부 들어감', { skip: !SPRING && 'SPRING_URL 없음' }, async () => {
  const calls = [];
  const logs = [];
  const { ctx, page, errs } = await open(env, {
    seed: seedScript({ transactions: [] }),
    init: [`window.__springUrl = ${JSON.stringify(SPRING)};`],
    beforeGoto: (p) => {
      p.on('request', (r) => { if (r.url().startsWith(SPRING)) calls.push(r.url()); });
      p.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
    },
  });
  // 진짜 HTTP 라 가짜 서버(40ms)보다 늦을 수 있음 → 캐시에 내역이 생길 때까지 기다림
  try {
    await page.waitForFunction(`${CACHE_COUNT} > 0`, null, { timeout: 15000 });
  } catch (e) {
    throw new Error(`${e.message}\n요청:\n${calls.join('\n')}\n콘솔:\n${logs.join('\n')}`);
  }
  assert.equal(await page.evaluate(CACHE_COUNT), 1205);
  await menu(page, '백업·복원');
  assert.match(await page.innerText('.backup .hint'), /내역 1,205건/);
  assert.deepEqual(errs, []);
  const gets = calls.filter((u) => u.includes('/api/transactions?'));
  assert.ok(gets.some((u) => u.includes('offset=1000')), `두 번째 1,000줄을 받았어야 함: ${gets.join(' ')}`);
  await ctx.close();
});
