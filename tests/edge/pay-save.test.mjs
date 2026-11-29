// pay-save Edge Function 테스트 (카드 알림 자동 저장, Deno 대신 Node, Supabase 는 가짜)
// 실행: npm run test:edge
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, 'tests/.build/edge/pay-save.mjs');
const mock = (f) => pathToFileURL(path.join(here, f)).href;
await build({
  entryPoints: [path.join(root, 'supabase/functions/pay-save/index.ts')], bundle: true, format: 'esm', outfile: out, logLevel: 'warning',
  plugins: [{ name: 'npm-alias', setup(b) {
    b.onResolve({ filter: /^npm:@supabase/ }, () => ({ path: mock('pay-mock.mjs'), external: true }));
  } }],
});
const env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' };
let handler;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
const { db, LIMIT } = await import(mock('pay-mock.mjs'));
await import(pathToFileURL(out).href);
// 서버 시계를 고정 (알림 시각이 7일 넘게 차이 나면 서버 시각을 쓰므로, 테스트를 언제 돌려도 같게)
Date.now = () => Date.UTC(2026, 10, 28, 4, 0);

const K = 'a'.repeat(64), K2 = 'b'.repeat(64), KX = 'c'.repeat(64);
const call = (body, token = K, method = 'POST') => handler(new Request('http://x/', {
  method, headers: token ? { 'x-pay-token': token, 'content-type': 'application/json' } : {}, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
})).then(async (r) => ({ status: r.status, body: await r.json() }));

const L = 'ledger-a';
db.pay_devices.push({ id: 'dev-1', token: K, account_id: L, person_id: 'm1', name: '민지 폰' }, { id: 'dev-2', token: K2, account_id: 'acct-b', person_id: 'gone', name: 'B 폰' });
db.ledger_members.push({ user_id: 'acct-b', ledger_id: L });
db.settings.push({ user_id: L, members: [{ id: 'm1', name: '민지' }], categories: null, cards: [{ id: 'c1', name: '신한카드' }] });
db.transactions.push({ id: 'old1', user_id: L, type: 'expense', memo: '스타벅스', category: '카페·간식', date: '2026-10-01', created_at: 1 });

// 1. 보안: 키 없음·형식 틀림·없는 키
assert.equal((await call({ action: 'ping' }, null)).status, 401);
assert.equal((await call({ action: 'ping' }, 'short')).status, 401);
assert.equal((await call({ action: 'ping' }, KX)).status, 401);
assert.equal((await call(null, K, 'GET')).status, 405);
assert.equal((await call('not json')).status, 400);
assert.equal((await call({ action: 'hack' })).status, 400);
assert.equal((await call({ action: 'save', text: 'x'.repeat(2001) })).status, 400);
console.log('ok 1. 키 없음·틀림 401, GET 405, 이상한 요청 400');

// 2. 연결 확인
let r = await call({ action: 'ping' });
assert.deepEqual(r.body, { status: 'ok', name: '민지 폰' });
assert.equal(db.calls.at(-1)[1].p_count, false); // 확인은 하루 횟수를 안 셈
console.log('ok 2. ping → 기기 이름');

// 3. 저장: 같은 가맹점의 예전 카테고리, 등록 카드·할부, 이 기기 사람, 알림 시각 기준 연도
const text = '[Web발신]\n신한카드(1234)승인\n홍*동\n45,000원 03개월\n11/27 14:23 스타벅스\n누적1,234,567원';
const at = Date.UTC(2026, 10, 28, 3, 0); // 2026-11-28 12:00 KST
r = await call({ action: 'save', text, tz: 'Asia/Seoul', at });
assert.equal(r.status, 200);
assert.equal(r.body.status, 'saved');
assert.match(r.body.id, /^pay-[0-9a-z]+$/);
const saved = db.transactions.find((t) => t.id === r.body.id);
assert.deepEqual(
  [saved.user_id, saved.type, saved.amount, saved.category, saved.memo, saved.date, saved.member_id, saved.card_id, saved.inst_months, saved.device_id],
  [L, 'expense', 45000, '카페·간식', '스타벅스', '2026-11-27', 'm1', 'c1', 3, 'pay:dev-1']);
assert.deepEqual(saved.tags, []);
console.log('ok 3. 저장: 예전 카테고리·카드·할부·사람·날짜 →', JSON.stringify(r.body));

// 4. 같은 글을 다시 보내면 한 건 (띄어쓰기 차이도)
const before = db.transactions.length;
r = await call({ action: 'save', text: text.replace(/\n/g, '  \n'), at });
assert.equal(r.body.status, 'exists');
assert.equal(db.transactions.length, before);
console.log('ok 4. 같은 결제 글은 한 건만 (exists)');

// 5. 공유 가계부 참여자 기기 → 그 가계부, 지운 사람이면 사람 없음, 처음 보는 가맹점 → 첫 지출 카테고리, 카드 이름 안 맞으면 카드 없음·일시불
r = await call({ action: 'save', text: '삼성카드 승인 12,000원 3개월 11/28 10:00 김밥나라', at }, K2);
const t2 = db.transactions.find((t) => t.id === r.body.id);
assert.deepEqual([r.body.status, t2.user_id, t2.member_id, t2.category, t2.card_id, t2.inst_months, t2.device_id], ['saved', L, null, '식비', null, 1, 'pay:dev-2']);
console.log('ok 5. 참여자 기기 → 공유 가계부, 처음 보는 가맹점 → 첫 지출 카테고리');

// 6. 취소·금액 없음은 저장 안 함
r = await call({ action: 'save', text: '신한카드 승인취소 12,000원 11/28 스타벅스', at });
assert.deepEqual(r.body, { status: 'skip', reason: 'cancel' });
r = await call({ action: 'save', text: '신한카드 결제 알림입니다', at });
assert.deepEqual(r.body, { status: 'skip', reason: 'no_amount' });
console.log('ok 6. 취소·금액 없음은 skip');

// 7. 되돌리기: 이 기기가 저장한 것만, 웹앱에서 고친 내역(device_id 바뀜)은 안 지움
r = await call({ action: 'undo', id: t2.id });
assert.deepEqual(r.body, { status: 'gone' }); // dev-1 이 dev-2 의 내역은 못 지움
assert.ok(db.transactions.some((t) => t.id === t2.id));
saved.device_id = 'web-device';
r = await call({ action: 'undo', id: saved.id });
assert.deepEqual(r.body, { status: 'gone' });
saved.device_id = 'pay:dev-1';
r = await call({ action: 'undo', id: saved.id });
assert.deepEqual(r.body, { status: 'undone' });
assert.ok(!db.transactions.some((t) => t.id === saved.id));
assert.equal((await call({ action: 'undo', id: 'old1' })).status, 400); // pay- 내역만
console.log('ok 7. 되돌리기: 이 기기가 저장했고 고치지 않은 것만');

// 8. 하루 한도 → 429
LIMIT.n = 0;
assert.equal((await call({ action: 'save', text, at })).status, 429);
LIMIT.n = 200;
console.log('ok 8. 하루 한도 → 429');

// 9. 시간대: 연도 없는 날짜는 알림 시각의 기기 시간대 기준 (1월 1일에 받은 12/31 결제 → 작년). 서버 시계도 그때로
const realNow = Date.now;
Date.now = () => Date.UTC(2026, 11, 31, 16, 0);
r = await call({ action: 'save', text: '신한카드 승인 5,000원 12/31 23:50 편의점', tz: 'Asia/Seoul', at: Date.UTC(2026, 11, 31, 15, 30) }); // 2027-01-01 00:30 KST
assert.equal(db.transactions.find((t) => t.id === r.body.id).date, '2026-12-31');
r = await call({ action: 'save', text: '신한카드 승인 6,000원 편의점2', tz: 'Not/AZone', at: Date.UTC(2026, 11, 31, 15, 30) }); // 날짜 없음 + 틀린 시간대 → 한국 오늘
assert.equal(db.transactions.find((t) => t.id === r.body.id).date, '2027-01-01');
r = await call({ action: 'save', text: '신한카드 승인 7,000원 편의점3', at: Date.UTC(2026, 0, 1) }); // 1년 전 시각 → 무시하고 서버 시각
assert.equal(db.transactions.find((t) => t.id === r.body.id).date, '2027-01-01');
Date.now = realNow;
console.log('ok 9. 날짜: 기기 시간대·알림 시각 기준');

// 10. 연결 끊기 → 그 키로는 더 못 씀
r = await call({ action: 'unlink' });
assert.deepEqual(r.body, { status: 'unlinked' });
assert.equal((await call({ action: 'ping' })).status, 401);
console.log('ok 10. 연결 끊기 → 401');

console.log('\npay-save 테스트 모두 통과');
