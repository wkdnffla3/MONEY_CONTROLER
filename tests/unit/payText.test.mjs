// 카드 결제 문자 읽기 (lib/payText.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePayText, matchCard, categoryByMemo } from '../../src/lib/payText.js';

const today = new Date(2026, 10, 28); // 2026-11-28

test('신한: 한 줄 문자', () => {
  const r = parsePayText('[Web발신]\n신한카드(1234)승인 홍*동 12,000원(일시불)11/27 14:23 스타벅스 누적123,456원', today);
  assert.deepEqual(r, { ok: true, amount: 12000, date: '2026-11-27', time: '14:23:00', inst: 1, merchant: '스타벅스', cardHint: '신한', cancel: false });
});

test('삼성: 여러 줄, 누적 금액은 건너뜀', () => {
  const r = parsePayText('[Web발신]\n삼성1234승인 홍*동\n8,500원 일시불\n11/26 12:05 김밥천국 강남점\n누적1,234,000원', today);
  assert.equal(r.amount, 8500);
  assert.equal(r.date, '2026-11-26');
  assert.equal(r.merchant, '김밥천국 강남점');
  assert.equal(r.cardHint, '삼성');
});

test('KB국민: 할부, 가맹점이 따로 한 줄', () => {
  const r = parsePayText('KB국민카드1234승인\n홍*동님\n450,000원 03개월\n11/27 09:10\n쿠팡\n누적1,000,000원', today);
  assert.equal(r.amount, 450000);
  assert.equal(r.inst, 3);
  assert.equal(r.merchant, '쿠팡');
  assert.equal(r.cardHint, 'KB국민');
});

test('현대: 누적 앞 공백, 연도 있는 날짜', () => {
  const r = parsePayText('현대카드 M 승인\n홍*동\n33,000원 일시불\n2026.11.25 19:40 배달의민족\n누적 210,000원', today);
  assert.equal(r.amount, 33000);
  assert.equal(r.date, '2026-11-25');
  assert.equal(r.merchant, '배달의민족');
});

test('간편결제 알림 (날짜 없음 → null, 가맹점은 글자 줄)', () => {
  const r = parsePayText('결제 완료\n스마일카페\n4,800원', today);
  assert.equal(r.ok, true);
  assert.equal(r.amount, 4800);
  assert.equal(r.date, null);
  assert.equal(r.merchant, '스마일카페');
});

test('취소 문자 표시, 금액 없는 글은 ok=false', () => {
  assert.equal(parsePayText('신한카드(1234)승인취소 홍*동 12,000원 11/27 14:23 스타벅스', today).cancel, true);
  const none = parsePayText('오늘 날씨가 좋네요', today);
  assert.equal(none.ok, false);
  assert.equal(none.amount, 0);
  assert.equal(parsePayText(null, today).ok, false);
});

test('연말 문자를 연초에 읽으면 작년 날짜, 없는 날짜는 null', () => {
  assert.equal(parsePayText('삼성 승인 10,000원 12/31 23:50 편의점', new Date(2027, 0, 2)).date, '2026-12-31');
  assert.equal(parsePayText('삼성 승인 10,000원 02/30 10:00 편의점', today).date, null);
});

test('등록한 카드와 맞추기, 지난 내역으로 카테고리 추천', () => {
  const cards = [{ id: 'k1', name: '삼성 taptap' }, { id: 'k2', name: 'KB 국민' }, { id: 'k3', name: '신한' }];
  assert.equal(matchCard(cards, '삼성'), 'k1');
  assert.equal(matchCard(cards, 'KB국민'), 'k2');
  assert.equal(matchCard(cards, '신한'), 'k3');
  assert.equal(matchCard(cards, '롯데'), null);
  assert.equal(matchCard(cards, ''), null);
  const by = categoryByMemo([
    { type: 'expense', memo: '스타벅스', category: '식비', date: '2026-10-01', createdAt: 1 },
    { type: 'expense', memo: '스타벅스', category: '카페·간식', date: '2026-11-01', createdAt: 2 },
    { type: 'income', memo: '월급', category: '월급', date: '2026-11-01' },
  ]);
  assert.equal(by['스타벅스'], '카페·간식');
  assert.equal(by['월급'], undefined);
});

test('안드로이드 앱이 넘긴 #pay= 글 읽기', async () => {
  globalThis.window = globalThis.window || { location: { hash: '' } };
  const { payTextFromHash } = await import('../../src/lib/shareTarget.js');
  const text = '[신한카드] 승인 12,000원 스타벅스';
  assert.equal(payTextFromHash('#pay=' + encodeURIComponent(text)), text);
  assert.equal(payTextFromHash('#list'), '');
  assert.equal(payTextFromHash('#pay=%E0%A4%A'), ''); // 깨진 글자
  assert.equal(payTextFromHash('#pay=' + 'a'.repeat(3000)).length, 2000);
});

test('#paysave= 는 바로 저장, #pay= 는 입력 창', async () => {
  globalThis.window = globalThis.window || { location: { hash: '' } };
  const { payFromHash, payTextFromHash } = await import('../../src/lib/shareTarget.js');
  const text = '[신한카드] 승인 12,000원 스타벅스';
  assert.deepEqual(payFromHash('#paysave=' + encodeURIComponent(text)), { text, save: true, at: null });
  assert.deepEqual(payFromHash('#pay=' + encodeURIComponent(text)), { text, save: false, at: null });
  assert.deepEqual(payFromHash('#paysave=%E0%A4%A'), { text: '', save: false, at: null });
  assert.deepEqual(payFromHash('#payment'), { text: '', save: false, at: null });
  assert.equal(payTextFromHash('#paysave=' + encodeURIComponent(text)), text);
});

test('payTxId: 같은 글이면 같은 ID, 띄어쓰기 차이 무시, 다른 글은 다른 ID', async () => {
  const { payTxId } = await import('../../src/lib/payText.js');
  const a = payTxId('신한카드 승인\n12,000원 스타벅스');
  assert.match(a, /^pay-[0-9a-z]+$/);
  assert.ok(a.length <= 64);
  assert.equal(payTxId('  신한카드  승인 12,000원\n스타벅스 '), a);
  assert.notEqual(payTxId('신한카드 승인\n13,000원 스타벅스'), a);
});

test('payTxData: 예전 카테고리·카드·할부, 없으면 첫 카테고리·카드 없음', async () => {
  const { payTxData, parsePayText } = await import('../../src/lib/payText.js');
  const expenseCats = [{ name: '식비' }, { name: '카페' }];
  const cards = [{ id: 'c1', name: '신한카드' }];
  const r = parsePayText('[신한카드] 승인 45,000원 3개월 11/27 14:23 스타벅스', today);
  const d = payTxData(r, { cards, categoryFor: { '스타벅스': '카페' }, expenseCats, memberId: 'm1', today: '2026-11-28', now: 5 });
  assert.deepEqual(d, { type: 'expense', amount: 45000, category: '카페', memo: '스타벅스', date: '2026-11-27', memberId: 'm1', tags: [], cardId: 'c1', inst: 3, createdAt: 5, time: '14:23:00' });
  // 문자에 시각이 없으면 저장하는 시각
  assert.equal(payTxData(parsePayText('신한카드 승인 5,000원 11/27 커피', today), { expenseCats, today: '2026-11-28', nowTime: '08:01:02' }).time, '08:01:02');
  // 지운 카테고리·모르는 카드 → 첫 카테고리, 카드 없음·일시불
  const d2 = payTxData(r, { cards: [], categoryFor: { '스타벅스': '없는것' }, expenseCats, today: '2026-11-28' });
  assert.equal(d2.category, '식비');
  assert.equal(d2.cardId, null);
  assert.equal(d2.inst, 1);
  // 취소·금액 없음·카테고리 없음 → 바로 저장 안 함
  assert.equal(payTxData(parsePayText('신한카드 승인취소 12,000원', today), { expenseCats }), null);
  assert.equal(payTxData(parsePayText('카드 승인 완료', today), { expenseCats }), null);
  assert.equal(payTxData(r, { expenseCats: [] }), null);
});
test('시각: 14:23 → 14:23:00, 초까지 있으면 그대로, 없으면 null, clockTime 은 시간대 기준', async () => {
  assert.equal(parsePayText('신한카드 승인 5,000원 11/27 09:05:07 편의점', today).time, '09:05:07');
  assert.equal(parsePayText('삼성 승인 5,000원 11/27 9:05 편의점', today).time, '09:05:00');
  assert.equal(parsePayText('삼성 승인 5,000원 11/27 편의점', today).time, null);
  assert.equal(parsePayText('삼성 승인 5,000원 11/27 25:10 편의점', today).time, null);
  const { clockTime } = await import('../../src/lib/payText.js');
  const d = new Date(Date.UTC(2026, 11, 28, 15, 4, 5));
  assert.equal(clockTime(d, 'Asia/Seoul'), '00:04:05');
  assert.equal(clockTime(d, 'UTC'), '15:04:05');
  assert.match(clockTime(), /^\d{2}:\d{2}:\d{2}$/);
});

test('하나카드: 시각 뒤 " / " 구분 기호는 가맹점이 아님 (같은 줄·다음 줄·누적 뒤 줄)', () => {
  const m = (s) => parsePayText(s, today).merchant;
  assert.equal(m('하나카드 승인\n홍*동님 12,000원 일시불\n11/27 14:23 /\n스타벅스 강남점\n누적 123,456원'), '스타벅스 강남점');
  assert.equal(m('[하나카드] 홍*동님 12,000원 일시불 승인 11/27 14:23 / 스타벅스 / 누적 123,456원'), '스타벅스');
  assert.equal(m('하나(1234)승인 홍*동 12,000원 일시불 11/27 14:23 / 누적123,456원\n스타벅스'), '스타벅스');
  assert.equal(m('하나카드\n12,000원 승인\n11/27 14:23\n/ 스타벅스'), '스타벅스');
  assert.equal(m('신한카드 승인 5,000원 11/27 14:23:05 GS25 역삼점'), 'GS25 역삼점');
  assert.equal(m('하나카드 승인 12,000원 11/27 14:23 /'), '');
});

test('하나카드 실제 형식: 가맹점/카드 종류·번호/날짜 시각/누적사용금액', () => {
  const r = parsePayText('하나카드 승인 12,000원\n스타벅스 강남점/하나체크(1*2*)/11/27 14:23/누적사용금액 123,456원', today);
  assert.deepEqual([r.merchant, r.amount, r.date, r.time, r.cardHint], ['스타벅스 강남점', 12000, '2026-11-27', '14:23:00', '하나']);
  assert.equal(parsePayText('스타벅스 강남점 / 하나카드 1234 / 11/27 14:23 / 누적사용금액 123,456원\n12,000원 승인', today).merchant, '스타벅스 강남점');
  // 누적사용금액은 결제 금액이 아님 (금액이 없으면 0 → 바로 저장하지 않고 물어봄)
  assert.equal(parsePayText('스타벅스강남점/하나신용(1234)/11/27 14:23/누적사용금액 123,456원\n12,000원 일시불 승인', today).amount, 12000);
  assert.equal(parsePayText('하나카드\n스타벅스 강남점/하나 1*2*/11/27 14:23/누적사용금액 123,456원', today).amount, 0);
});

test('카드 알림 시각(&at=): 글과 나눠 읽고, 7일 넘게 차이 나면 버림', async () => {
  const { payFromHash } = await import('../../src/lib/shareTarget.js');
  const now = 1798434245000;
  const text = '하나카드 승인 12,000원 a&at=1';
  assert.deepEqual(payFromHash('#paysave=' + encodeURIComponent(text) + '&at=' + (now - 3600000), now), { text, save: true, at: now - 3600000 });
  assert.deepEqual(payFromHash('#pay=' + encodeURIComponent(text) + '&at=5', now), { text, save: false, at: null });
  assert.equal(payFromHash('#pay=abc&at=' + (now + 8 * 86400000), now).at, null);
});
