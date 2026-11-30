// 알림 문구·방해 금지 시간·VAPID 키 생성 단위 테스트:  node tests/notify.test.mjs
import assert from 'node:assert/strict';
import { createECDH, createSign, createPublicKey, createVerify } from 'node:crypto';
import {
  buildNotification, inQuietHours, normalizePrefs, shouldSend, whoText, DEFAULT_PREFS,
} from '../../supabase/functions/_shared/notifyMessage.js';
import { generateVapidKeys } from '../../scripts/gen-vapid.mjs';

const members = [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }];
const tx = (o) => ({ id: 'abc', user_id: 'u', type: 'expense', amount: 12000, category: '식비', memo: '점심', member_id: 'm1', ...o });

// 1. 내역 추가
let n = buildNotification({ table: 'transactions', record: tx(), members });
assert.equal(n.kind, 'tx');
assert.equal(n.title, '민지님이 지출을 추가했어요');
assert.equal(n.body, '식비 12,000원 · 점심');
assert.equal(n.url, '/');
assert.equal(n.tag, 'tx-abc');
n = buildNotification({ table: 'transactions', record: tx({ type: 'income', member_id: null, memo: '', amount: 3000000, category: '월급' }), members });
assert.equal(n.title, '다른 기기에서 수입을 추가했어요');
assert.equal(n.body, '월급 3,000,000원');
// 삭제된 사람 id → 다른 기기
assert.equal(whoText(members, 'gone'), '다른 기기에서');

// 2. 반복 내역·수정·삭제는 알리지 않음
assert.equal(buildNotification({ table: 'transactions', record: tx({ id: 'rec-r1-2026-11' }), members }), null);
assert.equal(buildNotification({ table: 'transactions', type: 'UPDATE', record: tx(), members }), null);
assert.equal(buildNotification({ table: 'transactions', type: 'DELETE', record: tx(), members }), null);
assert.equal(buildNotification({ table: 'settings', record: { id: 'x' } }), null);
assert.equal(buildNotification({ table: 'transactions', record: null }), null);
assert.equal(buildNotification({ table: 'transactions', record: { id: 5 } }), null);

// 3. 장보기 결제 확정 (shop- 내역)
n = buildNotification({ table: 'transactions', record: tx({ id: 'shop-p1', member_id: 'm2', memo: '장보기 · 우유 외 2개', amount: 15800 }), members });
assert.equal(n.kind, 'purchase');
assert.equal(n.title, '준호님이 장보기 결제를 확정했어요');
assert.equal(n.url, '/#shopping');
// 물품별로 나누기(물품마다 내역): 같은 결제는 같은 태그 → 휴대폰에 알림 하나로
{
  const t0 = Date.UTC(2026, 10, 26, 3, 0, 10);
  const a = buildNotification({ table: 'transactions', record: tx({ id: 'shop-i1', member_id: 'm2', date: '2026-11-26', created_at: t0 }), members });
  const b = buildNotification({ table: 'transactions', record: tx({ id: 'shop-i2', member_id: 'm2', date: '2026-11-26', created_at: t0 + 1 }), members });
  const c = buildNotification({ table: 'transactions', record: tx({ id: 'shop-i3', member_id: 'm2', date: '2026-11-26', created_at: t0 + 3600e3 }), members });
  assert.equal(a.tag, b.tag);
  assert.notEqual(a.tag, c.tag); // 한 시간 뒤 다른 결제는 따로
}

// 4. 장보기 물품 추가 / 구매완료 줄은 무시
n = buildNotification({ table: 'shopping_items', record: { id: 'i1', name: '우유', qty: 2, price: 2400, status: 'todo', member_id: 'm1' }, members });
assert.equal(n.kind, 'shop');
assert.equal(n.title, '민지님이 장보기에 추가했어요');
assert.equal(n.body, '우유 ×2 · 약 4,800원');
n = buildNotification({ table: 'shopping_items', record: { id: 'i2', name: '두부', qty: 1, price: 0, status: 'todo' }, members });
assert.equal(n.body, '두부');
assert.equal(buildNotification({ table: 'shopping_items', record: { id: 'i3', name: 'x', status: 'bought' } }), null);

// 5. 긴 메모·이름 자르기, 줄바꿈 정리
n = buildNotification({ table: 'transactions', record: tx({ memo: `가${'나'.repeat(80)}\n줄` }), members });
assert.ok(n.body.length < 70 && n.body.endsWith('…'));

// 5-1. 게시판 (021)
n = buildNotification({ table: 'board_posts', record: { id: 'p1', author_name: '준호', title: '여행지', body: '내용' }, members });
assert.deepEqual(n, { kind: 'board', title: '준호님이 게시판에 주제를 올렸어요', body: '여행지', tag: 'bpost-p1', url: '/#board/p1' });
n = buildNotification({ table: 'board_comments', record: { id: 'c1', post_id: 'p1', author_name: '준호', body: '바다!' }, members });
assert.deepEqual(n, { kind: 'board', title: '준호님이 게시판에 의견을 남겼어요', body: '바다!', tag: 'bcomment-c1', url: '/#board/p1' });
assert.equal(buildNotification({ table: 'board_comments', record: { id: 'c1', author_name: '준호', body: '글 없음' } }), null);
assert.equal(buildNotification({ table: 'board_posts', type: 'UPDATE', record: { id: 'p1', title: '고침' } }), null);
assert.equal(shouldSend('board', { board: false }), false);

// 6. 설정 정리
const p = normalizePrefs({ tx: false, quiet: true, quietStart: '25:00', quietEnd: '06:30', tz: 'Mars/Base', inapp: 'yes' });
assert.equal(p.tx, false); assert.equal(p.quiet, true);
assert.equal(p.quietStart, DEFAULT_PREFS.quietStart); assert.equal(p.quietEnd, '06:30');
assert.equal(p.tz, 'Asia/Seoul'); assert.equal(p.inapp, true);
assert.deepEqual(normalizePrefs(null), { ...DEFAULT_PREFS });

// 7. 방해 금지 시간 (서울 기준, 자정 넘김)
const at = (h, m = 0) => new Date(Date.UTC(2026, 10, 14, h - 9, m)); // KST h:m
const q = { quiet: true, quietStart: '23:00', quietEnd: '07:00', tz: 'Asia/Seoul' };
assert.equal(inQuietHours(q, at(23, 30)), true);
assert.equal(inQuietHours(q, at(3)), true);
assert.equal(inQuietHours(q, at(7)), false);
assert.equal(inQuietHours(q, at(12)), false);
assert.equal(inQuietHours({ ...q, quietStart: '13:00', quietEnd: '14:00' }, at(13, 30)), true);
assert.equal(inQuietHours({ ...q, quiet: false }, at(3)), false);
// 시간대: 서울 낮 12시 = 뉴욕 밤 10시(방해 금지 전), 서울 13:30 = 뉴욕 23:30(방해 금지)
assert.equal(inQuietHours({ ...q, tz: 'America/New_York' }, at(12)), false);
assert.equal(inQuietHours({ ...q, tz: 'America/New_York' }, at(13, 30)), true);

// 8. 보낼지 결정
assert.equal(shouldSend('tx', {}, at(12)), true);
assert.equal(shouldSend('tx', { tx: false }, at(12)), false);
assert.equal(shouldSend('shop', { tx: false }, at(12)), true);
assert.equal(shouldSend('tx', q, at(2)), false);
assert.equal(shouldSend('weird', {}, at(12)), false);

// 9. VAPID 키: 공개키 65바이트(0x04로 시작), 비밀키 32바이트, 실제로 한 쌍이라 서명·검증이 됨
for (let i = 0; i < 30; i += 1) {
  const { publicKey, privateKey } = generateVapidKeys();
  const pub = Buffer.from(publicKey, 'base64url'), priv = Buffer.from(privateKey, 'base64url');
  assert.equal(pub.length, 65); assert.equal(pub[0], 4); assert.equal(priv.length, 32);
  assert.match(publicKey, /^[A-Za-z0-9_-]+$/);
  const ecdh = createECDH('prime256v1'); ecdh.setPrivateKey(priv);
  assert.ok(ecdh.getPublicKey().equals(pub));
}
// JWK 로 만들어 ES256 서명 검증 (web-push 가 하는 일과 같음)
{
  const { publicKey, privateKey } = generateVapidKeys();
  const pub = Buffer.from(publicKey, 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url'), d: privateKey };
  const sig = createSign('SHA256').update('hello').sign({ key: jwk, format: 'jwk' });
  const { d, ...pubJwk } = jwk;
  assert.ok(createVerify('SHA256').update('hello').verify(createPublicKey({ key: pubJwk, format: 'jwk' }), sig));
}



// 10. 리포트 기간 (서울 기준)
{
  const { reportRange, buildReport } = await import('../../supabase/functions/_shared/notifyMessage.js');
  // 2026-11-16(월) 오전 9시 KST = 00:00 UTC
  const mon = new Date(Date.UTC(2026, 10, 16, 0, 0));
  assert.deepEqual(reportRange('week', mon), { cur: { start: '2026-11-09', end: '2026-11-15' }, prev: { start: '2026-11-02', end: '2026-11-08' } });
  // 일요일 밤 11시 KST 에 돌려도 "지난주"는 그 전 주
  assert.equal(reportRange('week', new Date(Date.UTC(2026, 10, 15, 14, 0))).cur.start, '2026-11-02');
  // UTC로는 아직 일요일(15일 23:30)이지만 서울은 월요일 08:30 → 지난주 = 9~15일
  assert.equal(reportRange('week', new Date(Date.UTC(2026, 10, 15, 23, 30))).cur.start, '2026-11-09');
  const dec1 = new Date(Date.UTC(2026, 11, 1, 0, 0));
  assert.deepEqual(reportRange('month', dec1), { cur: { start: '2026-11-01', end: '2026-11-30', month: 11 }, prev: { start: '2026-10-01', end: '2026-10-31' } });
  const jan1 = new Date(Date.UTC(2027, 0, 1, 0, 0));
  assert.deepEqual(reportRange('month', jan1).cur, { start: '2026-12-01', end: '2026-12-31', month: 12 });
  assert.equal(reportRange('month', new Date(Date.UTC(2028, 2, 1, 0, 0))).cur.end, '2028-02-29'); // 윤년
  assert.throws(() => reportRange('day', mon));

  // 11. 리포트 문구
  const r = reportRange('week', mon);
  const txs = [
    { type: 'expense', amount: 120000, category: '식비', date: '2026-11-10' },
    { type: 'expense', amount: 80000, category: '교통', date: '2026-11-15' },
    { type: 'income', amount: 50000, category: '용돈', date: '2026-11-12' },
    { type: 'expense', amount: 250000, category: '식비', date: '2026-11-03' }, // 그 전주
    { type: 'expense', amount: 999999, category: '쇼핑', date: '2026-11-16' }, // 이번 주 → 제외
  ];
  let w = buildReport({ period: 'week', range: r, txs });
  assert.equal(w.kind, 'weekly');
  assert.equal(w.title, '지난주 지출 200,000원');
  assert.equal(w.body, '그 전주보다 20% 줄었어요 · 가장 많이 쓴 곳 식비 120,000원');
  assert.equal(w.tag, 'weekly-2026-11-09');
  assert.equal(buildReport({ period: 'week', range: r, txs: txs.slice(3) }), null); // 지난주 내역 없음 → 안 보냄
  w = buildReport({ period: 'week', range: r, txs: txs.slice(0, 2) }); // 비교 대상 없음
  assert.equal(w.body, '가장 많이 쓴 곳 식비 120,000원');
  const mr = reportRange('month', dec1);
  const m = buildReport({ period: 'month', range: mr, budget: 400000, txs: [
    { type: 'expense', amount: 300000, category: '식비', date: '2026-11-05' },
    { type: 'income', amount: 3000000, category: '월급', date: '2026-11-25' },
    { type: 'expense', amount: 300000, category: '식비', date: '2026-10-05' },
  ] });
  assert.equal(m.title, '11월 지출 300,000원');
  assert.equal(m.body, '그 전달과 비슷해요 · 수입 3,000,000원 · 예산의 75% · 가장 많이 쓴 곳 식비 300,000원');
  assert.equal(m.url, '/#report');
  assert.equal(shouldSend('weekly', { weekly: false }), false);
  assert.equal(shouldSend('monthly', {}), true);
  console.log('report unit tests: all passed');
}
// 백업 복원(014)으로 들어온 줄 (기기 ID 칸이 비어 있음) → 알림 없음. 007 전 DB(칸 없음)·앱 입력(기기 ID 있음)은 그대로
assert.equal(buildNotification({ table: 'transactions', record: tx({ device_id: null }), members }), null);
assert.equal(buildNotification({ table: 'shopping_items', record: { id: 'i1', user_id: 'u', name: '우유', qty: 1, price: 0, status: 'todo', device_id: null }, members }), null);
assert.ok(buildNotification({ table: 'transactions', record: tx({ device_id: 'dev1' }), members }));
assert.ok(buildNotification({ table: 'transactions', record: tx(), members }));
assert.ok(buildNotification({ table: 'tx_comments', record: { id: 'c1', user_id: 'u', tx_id: 'abc', author: 'a', author_name: '준호', body: '안녕' }, members }));
console.log('notify unit tests: all passed');
// 12. 댓글 알림
{
  const c = buildNotification({ table: 'tx_comments', record: { id: 'c1', user_id: 'L', tx_id: 'tx 1', author: 'u2', author_name: '준호', body: '이거 뭐 산 거야?' } });
  assert.equal(c.kind, 'comment');
  assert.equal(c.title, '준호님이 댓글을 남겼어요');
  assert.equal(c.body, '이거 뭐 산 거야?');
  assert.equal(c.url, '/?tx=tx%201');
  assert.equal(buildNotification({ table: 'tx_comments', record: { id: 'c2', tx_id: 't', body: '  ' } }), null);
  assert.equal(buildNotification({ table: 'tx_comments', type: 'DELETE', record: { id: 'c3', tx_id: 't', body: 'x' } }), null);
  assert.equal(shouldSend('comment', { comment: false }), false);
  console.log('comment unit tests: all passed');
}

// 웹 푸시 topic: 32자 안, 허용 글자만, 태그가 다르면 topic 도 다름 (긴 태그를 잘라서 합쳐지지 않게)
{
  const { pushTopic } = await import('../../supabase/functions/_shared/notifyMessage.js');
  const ok = (t) => assert.match(t, /^[A-Za-z0-9_-]{1,32}$/);
  assert.equal(pushTopic('tx-abc'), 'tx-abc');
  assert.equal(pushTopic('weekly-2026-11-17'), 'weekly-2026-11-17');
  const m = '3f2b8c1e-9a7d-4e21-b6c0-5d8e7f9a1b2c';
  const a = pushTopic(`purchase-2026-11-27-${m}-29384756`);
  const b = pushTopic(`purchase-2026-11-27-${m}-29384790`);
  ok(a); ok(b);
  assert.notEqual(a, b); // 같은 사람·같은 날이라도 다른 결제(다른 분)는 따로
  assert.equal(a, pushTopic(`purchase-2026-11-27-${m}-29384756`)); // 같은 결제는 같은 topic
  ok(pushTopic('한글만')); ok(pushTopic('')); ok(pushTopic(null));
  console.log('push topic tests: all passed');
}
