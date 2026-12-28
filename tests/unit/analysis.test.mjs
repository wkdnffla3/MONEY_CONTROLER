import assert from 'node:assert/strict';
import { firstBillMonth, payDate, chargesOf, cardBills } from '../../src/lib/cards.js';
import { compareMonths, yearReport, searchTx, allTags, calendarMonth, lastPrices, normalizeName } from '../../src/lib/analysis.js';
import { isValidTx, isValidTags, isValidCards } from '../../src/lib/outbox.js';

// ---------- 카드 ----------
const card = { id: 'c1', name: '신한', payDay: 14, closeDay: 31, color: 0 };    // 말일 마감, 14일 결제
const card2 = { id: 'c2', name: '국민', payDay: 25, closeDay: 10, color: 1 };   // 10일 마감, 25일 결제
assert.equal(firstBillMonth(card, '2026-11-30'), '2026-12');   // 11월 사용 → 12월
assert.equal(firstBillMonth(card, '2026-02-28'), '2026-03');   // 말일 마감은 2월 28일도 포함
assert.equal(firstBillMonth(card2, '2026-11-10'), '2026-12');  // 마감일 당일 → 다음 달
assert.equal(firstBillMonth(card2, '2026-11-11'), '2027-01');  // 마감 다음 날 → 다다음 달 (연도 넘어감)
assert.equal(payDate({ ...card, payDay: 31 }, '2027-02'), '2027-02-28');
// 할부: 100,000원 3개월 → 33,334 / 33,333 / 33,333 (합 = 원금)
const ch = chargesOf({ amount: 100000, inst: 3, date: '2026-11-05' }, card);
assert.deepEqual(ch.map((c) => [c.ym, c.amount, c.index]), [['2026-12', 33334, 1], ['2027-01', 33333, 2], ['2027-02', 33333, 3]]);
assert.equal(ch.reduce((a, c) => a + c.amount, 0), 100000);
assert.equal(chargesOf({ amount: 5000, date: '2026-11-05' }, card).length, 1); // 일시불
const txs = [
  { id: 't1', type: 'expense', amount: 100000, inst: 3, date: '2026-11-05', cardId: 'c1' },
  { id: 't2', type: 'expense', amount: 20000, inst: 1, date: '2026-11-20', cardId: 'c1' },
  { id: 't3', type: 'expense', amount: 7000, inst: 1, date: '2026-11-20', cardId: null },     // 현금 → 제외
  { id: 't4', type: 'income', amount: 9, date: '2026-11-20', cardId: 'c1' },                  // 수입 → 제외
  { id: 't5', type: 'expense', amount: 60000, inst: 2, date: '2026-10-15', cardId: 'c1' },    // 10월 2개월 할부
];
const [b] = cardBills(txs, [card], ['2026-12', '2027-01']);
assert.equal(b.bills[0].date, '2026-12-14');
assert.equal(b.bills[0].total, 33334 + 20000 + 30000);   // t1 1회차 + t2 + t5 2회차
assert.equal(b.bills[1].total, 33333);                   // t1 2회차
assert.equal(b.remaining, 33333);                        // t1 3회차
assert.deepEqual(b.bills[0].items.map((i) => `${i.id}:${i.index}/${i.of}`).sort(), ['t1:1/3', 't2:1/1', 't5:2/2']);

// ---------- 지난달 대비 (진행 중인 달은 같은 날짜까지) ----------
const T = (date, amount, category, extra = {}) => ({ id: date + amount + category, type: 'expense', amount, category, date, ...extra });
const tx2 = [
  T('2026-10-03', 10000, '카페'), T('2026-10-12', 30000, '식비'), T('2026-10-25', 999999, '쇼핑'),  // 10/25는 비교 밖
  T('2026-11-02', 25000, '카페'), T('2026-11-10', 20000, '식비'), T('2026-11-20', 5000, '교통'),   // 11/20은 아직 미래
];
const c = compareMonths(tx2, { y: 2026, m: 11 }, new Date('2026-11-13T12:00:00'));
assert.equal(c.partial, true); assert.equal(c.cutoffDay, 13);
assert.equal(c.curTotal, 45000); assert.equal(c.prevTotal, 40000); assert.equal(c.diff, 5000); assert.equal(c.pct, 13);
assert.deepEqual(c.up.map((x) => [x.name, x.diff, x.pct]), [['카페', 15000, 150]]);
assert.deepEqual(c.down.map((x) => [x.name, x.diff]), [['식비', -10000]]);
const full = compareMonths(tx2, { y: 2026, m: 11 }, new Date('2026-12-20T12:00:00')); // 지난 달을 볼 땐 전체 비교
assert.equal(full.partial, false); assert.equal(full.prevTotal, 1039999); assert.equal(full.curTotal, 50000);
// 3월 31일 기준 → 2월은 28일까지
assert.equal(compareMonths([], { y: 2027, m: 3 }, new Date('2027-03-31T12:00:00')).cutoffDay, 31);
// 2월 말일 → 1월도 31일까지 전부
{
  const jf = [T('2027-01-30', 70000, '식비'), T('2027-02-10', 10000, '식비')];
  assert.equal(compareMonths(jf, { y: 2027, m: 2 }, new Date('2027-02-28T12:00:00')).prevTotal, 70000);
  assert.equal(compareMonths(jf, { y: 2027, m: 2 }, new Date('2027-02-27T12:00:00')).prevTotal, 0);
}

// ---------- 연간 리포트 ----------
const yr = [
  T('2026-01-10', 100000, '식비', { tags: ['명절'] }), T('2026-03-05', 300000, '쇼핑', { cardId: 'c1' }),
  T('2026-03-20', 50000, '식비', { memberId: 'm1', tags: ['명절', '여행'] }),
  { id: 'i1', type: 'income', amount: 1000000, category: '월급', date: '2026-03-25' },
  T('2025-05-01', 200000, '식비'), { id: 'i0', type: 'income', amount: 500000, category: '월급', date: '2025-05-25' },
];
const R = yearReport(yr, 2026, { members: [{ id: 'm1', name: '엄마' }], cards: [card] });
assert.equal(R.exp, 450000); assert.equal(R.inc, 1000000); assert.equal(R.net, 550000); assert.equal(R.rate, 55);
assert.equal(R.months[2].exp, 350000); assert.equal(R.maxMonth.m, 3);
assert.equal(R.expPct, 125); assert.equal(R.incPct, 100);
assert.deepEqual(R.categories.map((x) => [x.name, x.amount]), [['쇼핑', 300000], ['식비', 150000]]);
assert.equal(R.top[0].amount, 300000);
assert.deepEqual(R.byTag.map((x) => [x.name, x.amount]), [['명절', 150000], ['여행', 50000]]);
assert.deepEqual(R.byMember.map((x) => [x.name, x.amount]), [['공동', 400000], ['엄마', 50000]]);
assert.deepEqual(R.byCard.map((x) => [x.name, x.amount]), [['신한', 300000], ['현금·기타', 150000]]);
assert.equal(R.count, 4);
// 월평균: 기록 있는 달(1월·3월)로만, 12로 나누지 않음
assert.deepEqual([R.avg.months, R.avg.exp, R.avg.inc], [2, 225000, 500000]);
// 올해 이번 달(3월)은 덜 끝났으니 빼고
const R2 = yearReport(yr, 2026, { today: new Date('2026-03-28T12:00:00') });
assert.deepEqual([R2.avg.months, R2.avg.exp, R2.avg.excludesCurrent], [1, 100000, true]);
// 기록이 이번 달뿐이면 그 달로
const R3 = yearReport(yr.filter((t) => t.date >= '2026-03'), 2026, { today: new Date('2026-03-28T12:00:00') });
assert.deepEqual([R3.avg.months, R3.avg.excludesCurrent], [1, false]);

// ---------- 검색 ----------
const S = searchTx(yr, { from: '2026-01-01', to: '2026-12-31', type: 'expense', tags: ['명절'] });
assert.equal(S.count, 2); assert.equal(S.exp, 150000); assert.equal(S.list[0].date, '2026-03-20'); // 최신순
assert.equal(searchTx(yr, { min: 100000, max: 300000, type: 'expense' }).count, 3);
assert.equal(searchTx(yr, { card: 'c1' }).count, 1);
assert.equal(searchTx(yr, { card: 'cash', type: 'expense' }).count, 3);
assert.equal(searchTx(yr, { who: 'm1' }, [{ id: 'm1', name: '엄마' }]).count, 1);
assert.equal(searchTx(yr, { q: '엄마' }, [{ id: 'm1', name: '엄마' }]).count, 1);   // 사람 이름으로도
assert.equal(searchTx(yr, { q: '공동', type: 'expense' }, [{ id: 'm1', name: '엄마' }]).count, 3); // 공동도
assert.equal(searchTx(yr, { q: '신한' }, [], [card]).count, 1);                       // 카드 이름으로도
// '현금·기타' 검색: 지운 카드로 낸 내역도 포함 (리포트 카드별과 같게)
{
  const withGone = [...yr, { id: 'g1', type: 'expense', amount: 7000, category: '식비', memo: '', date: '2026-03-05', cardId: 'gone' }];
  const cashAll = searchTx(withGone, { card: 'cash', type: 'expense' }, [], [card]).count;
  assert.equal(cashAll, searchTx(yr, { card: 'cash', type: 'expense' }, [], [card]).count + 1);
}
assert.equal(searchTx(yr, { q: '여행' }).count, 1);                                 // 태그로도
assert.equal(searchTx(yr, { categories: ['식비', '쇼핑'], from: '2026-03-01' }).count, 2);
assert.deepEqual(allTags(yr), ['명절', '여행']);

// ---------- 달력 ----------
const cal = calendarMonth([T('2026-11-01', 5000, '식비'), T('2026-11-01', 3000, '카페'), T('2026-11-30', 1, '기타')], { y: 2026, m: 11 });
assert.equal(cal.weeks[0][0].day, 1);              // 2026-11-01은 일요일 → 첫 칸
assert.equal(cal.weeks[0][0].exp, 8000); assert.equal(cal.weeks[0][0].count, 2);
assert.equal(cal.maxExp, 8000);
assert.ok(cal.weeks.every((w) => w.length === 7));
const cal2 = calendarMonth([], { y: 2026, m: 12 });   // 12/1은 화요일 → 앞에 빈칸 2개
assert.equal(cal2.weeks[0][0], null); assert.equal(cal2.weeks[0][2].day, 1);

// ---------- 지난 구매가 ----------
const bought = (name, paid, qty, boughtAt, status = 'bought') => ({ name, paid, qty, boughtAt, status });
const LP = lastPrices([bought('우유', 5000, 2, '2026-10-01'), bought(' 우 유', 2800, 1, '2026-11-02'), bought('계란', 7900, 1, '2026-11-01'), bought('빵', 3000, 1, '2026-11-05', 'todo')]);
assert.deepEqual(LP[normalizeName('우유')].unit, 2800);   // 띄어쓰기 달라도 같은 물품, 최근 것
assert.equal(LP[normalizeName('계란')].unit, 7900);
assert.equal(LP[normalizeName('빵')], undefined);         // 아직 안 산 건 제외
assert.equal(lastPrices([bought('휴지', 25000, 2, '2026-11-01')])['휴지'].unit, 12500); // 단가 = 결제액/수량

// ---------- 검증 ----------
const good = { type: 'expense', amount: 1000, category: '식비', memo: '', date: '2026-11-12' };
assert.equal(isValidTx({ ...good, tags: ['여행'], cardId: 'c1', inst: 3 }), true);
for (const bad of [{ tags: ['a', 'a'] }, { tags: ['1', '2', '3', '4', '5', '6'] }, { tags: ['x'.repeat(13)] }, { tags: [''] }, { inst: 0 }, { inst: 37 }, { inst: 1.5 }, { cardId: 3 }])
  assert.equal(isValidTx({ ...good, ...bad }), false, JSON.stringify(bad));
assert.equal(isValidTags([]), true);
assert.equal(isValidCards([card, card2]), true);
for (const bad of [[card, card], [{ ...card, payDay: 0 }], [{ ...card, closeDay: 32 }], [{ ...card, name: '' }], [{ ...card, name: 'x'.repeat(17) }]])
  assert.equal(isValidCards(bad), false);
console.log('analysis unit tests: all passed');

// ===== 구독 자동 발견 =====
{
  const { detectSubscriptions, ruleFromSuggestion, subscriptionKey } = await import('../../src/lib/subscriptions.js');
  const { isValidRecurring } = await import('../../src/lib/outbox.js');
  const { dueMonths } = await import('../../src/lib/recurring.js');
  const today = new Date(2026, 10, 20); // 2026-11-20
  const tx = (id, date, amount, category, memo = '', type = 'expense') => ({ id, date, amount, category, memo, type, memberId: null });
  const list = [
    // 넷플릭스: 4달 연속, 15일 근처
    tx('n1', '2026-08-15', 13500, '구독', '넷플릭스'), tx('n2', '2026-09-14', 13500, '구독', '넷플릭스 '), tx('n3', '2026-10-16', 13500, '구독', ' 넷플 릭스'),
    tx('n4', '2026-11-15', 13500, '구독', '넷플릭스'), tx('n3b', '2026-10-15', 13500, '구독', '넷플릭스'),
    // 통신비: 메모 없이 같은 카테고리·금액, 3달 (마지막이 지난달)
    tx('p1', '2026-08-25', 55000, '통신'), tx('p2', '2026-09-25', 55000, '통신'), tx('p3', '2026-10-24', 55000, '통신'),
    // 커피: 한 달에 여러 번 → 제외
    tx('c1', '2026-09-01', 4500, '카페', '커피'), tx('c2', '2026-09-03', 4500, '카페', '커피'), tx('c3', '2026-10-01', 4500, '카페', '커피'), tx('c4', '2026-11-01', 4500, '카페', '커피'),
    // 2달만 → 제외
    tx('g1', '2026-10-05', 30000, '운동', '헬스'), tx('g2', '2026-11-05', 30000, '운동', '헬스'),
    // 끊긴 것 (마지막 8월) → 제외
    tx('o1', '2026-06-10', 9900, '구독', '음악'), tx('o2', '2026-07-10', 9900, '구독', '음악'), tx('o3', '2026-08-10', 9900, '구독', '음악'),
    // 날짜가 들쭉날쭉 → 제외
    tx('d1', '2026-09-01', 20000, '기타', '모임'), tx('d2', '2026-10-20', 20000, '기타', '모임'), tx('d3', '2026-11-10', 20000, '기타', '모임'),
    // 금액 차이 큼 → 제외
    tx('e1', '2026-09-03', 30000, '공과금', '전기'), tx('e2', '2026-10-03', 52000, '공과금', '전기'), tx('e3', '2026-11-03', 41000, '공과금', '전기'),
    // 월급(수입)
    tx('s1', '2026-09-25', 3000000, '월급', '급여', 'income'), tx('s2', '2026-10-25', 3000000, '월급', '급여', 'income'), tx('s3', '2026-11-25', 3000000, '월급', '급여', 'income'),
    // 이미 반복 내역으로 등록된 것은 제외
    tx('rec-r1-2026-09', '2026-09-01', 500000, '주거', '월세'),
  ];
  // 넷플릭스는 10월에 두 번 → 제외되므로, 10월 중복 하나 빼고 테스트
  let r = detectSubscriptions(list.filter((t) => t.id !== 'n3b'), [], [], today);
  const labels = r.map((x) => x.label);
  assert.deepEqual(labels, ['급여', '통신', '넷플릭스'], JSON.stringify(labels));
  const nf = r.find((x) => x.label === '넷플릭스');
  assert.equal(nf.months, 4); assert.equal(nf.day, 15); assert.equal(nf.amount, 13500);
  assert.equal(r.find((x) => x.label === '급여').type, 'income');
  // 같은 달 두 번이면 제외
  assert.ok(!detectSubscriptions(list, [], [], today).some((x) => x.label === '넷플릭스'));
  // 무시 목록
  r = detectSubscriptions(list.filter((t) => t.id !== 'n3b'), [], [subscriptionKey(tx('', '', 13500, '구독', '넷플릭스'))], today);
  assert.ok(!r.some((x) => x.label === '넷플릭스'));
  // 이미 비슷한 반복 규칙 있음
  r = detectSubscriptions(list.filter((t) => t.id !== 'n3b'), [{ active: true, type: 'expense', category: '통신', amount: 56000, memo: '' }], [], today);
  assert.ok(!r.some((x) => x.label === '통신'));
  // 일시정지한 규칙도 이미 있는 것으로 (다시 등록하라고 제안 X)
  r = detectSubscriptions(list.filter((t) => t.id !== 'n3b'), [{ active: false, type: 'expense', category: '통신', amount: 56000, memo: '' }], [], today);
  assert.ok(!r.some((x) => x.label === '통신'));
  // 규칙 만들기: 형식 OK, 이번 달은 다시 안 만들고 다음 달부터
  const rule = ruleFromSuggestion(nf, 'r-new', today);
  assert.ok(isValidRecurring([rule]));
  assert.deepEqual(dueMonths(rule, today), []);
  assert.deepEqual(dueMonths(rule, new Date(2026, 11, 16)).map((x) => x.date), ['2026-12-15']);
  // 이번 달 결제일이 아직 안 온 구독(마지막 = 지난달): 이번 달 결제일에 기록돼야 함 (건너뛰면 안 됨)
  {
    const late = [tx('y1', '2026-08-25', 14900, '구독', '유튜브'), tx('y2', '2026-09-25', 14900, '구독', '유튜브'), tx('y3', '2026-10-25', 14900, '구독', '유튜브')];
    const [sg] = detectSubscriptions(late, [], [], today); // 오늘 11월 20일
    assert.equal(sg.label, '유튜브');
    const r2 = ruleFromSuggestion(sg, 'r-yt', today);
    assert.deepEqual(dueMonths(r2, today), []); // 20일: 아직
    assert.deepEqual(dueMonths(r2, new Date(2026, 10, 25)).map((x) => x.date), ['2026-11-25']);
  }
  console.log('subscription unit tests: all passed');
}
// CSV 내보내기: 지운 카드의 할부 내역은 현금·기타, 할부 칸 비움
{
  const { buildTxCsv } = await import('../../src/lib/exportTx.js');
  const rows = [
    { id: 'a', date: '2026-11-01', type: 'expense', category: '쇼핑', amount: 600000, memo: '=SUM(A1)', cardId: 'gone', inst: 6, tags: [] },
    { id: 'b', date: '2026-11-02', type: 'expense', category: '쇼핑', amount: 300000, memo: '', cardId: 'k1', inst: 3, tags: [] },
  ];
  const csv = buildTxCsv(rows, { cards: [{ id: 'k1', name: '삼성' }] }).split('\r\n');
  assert.equal(csv[1], "2026-11-01,지출,쇼핑,600000,'=SUM(A1),현금·기타,,");
  assert.equal(csv[2], '2026-11-02,지출,쇼핑,300000,,삼성,3개월,');
  // 시각이 하나라도 있으면 날짜 옆에 시각 열 (없는 내역은 빈칸)
  const t2 = buildTxCsv([{ ...rows[1], time: '14:23:05' }, { ...rows[0], cardId: null }]).split('\r\n');
  assert.equal(t2[0].replace(/^\uFEFF/, '').split(',').slice(0, 3).join(','), '날짜,시각,구분');
  assert.equal(t2[1].split(',').slice(0, 3).join(','), '2026-11-02,14:23:05,지출');
  assert.equal(t2[2].split(',').slice(0, 3).join(','), '2026-11-01,,지출');
  console.log('csv unit tests: all passed');
}

// 구독 제안 등록 안내: 언제부터 기록되는지 (마지막 결제가 지난달 + 결제일 지남 → 이번 달 몫 바로 기록)
{
  const { ruleFromSuggestion, suggestionStartText } = await import('../../src/lib/subscriptions.js');
  const today = new Date(2026, 10, 20); // 2026-11-20
  const sg = (lastYm, day) => ({ type: 'expense', amount: 13900, category: '구독', memo: '넷플릭스', day, lastYm });
  assert.equal(suggestionStartText(ruleFromSuggestion(sg('2026-11', 5), 'r1', today), today), '12월 5일부터 자동 기록');
  assert.equal(suggestionStartText(ruleFromSuggestion(sg('2026-10', 5), 'r2', today), today), '이번 달 5일 몫은 바로 기록돼요');
  assert.equal(suggestionStartText(ruleFromSuggestion(sg('2026-10', 20), 'r3', today), today), '이번 달 20일 몫은 바로 기록돼요');
  assert.equal(suggestionStartText(ruleFromSuggestion(sg('2026-10', 25), 'r4', today), today), '11월 25일부터 자동 기록');
  assert.equal(suggestionStartText(ruleFromSuggestion(sg('2026-11', 31), 'r5', today), today), '12월 31일부터 자동 기록');
  console.log('subscription start text tests: all passed');
}

// 말일 결제가 다음 달 1일로 밀림 → 그 반복 내역의 자동 기록을 멈춤
{
  const { findMonthEndSlips, pauseForSlip, sameSubscription } = await import('../../src/lib/subscriptions.js');
  const { resumeRule } = await import('../../src/lib/recurring.js');
  const { isValidRecurring } = await import('../../src/lib/outbox.js');
  const today = new Date(2026, 11, 2); // 2026-12-02
  const rule = (o = {}) => ({ id: 'r1', type: 'expense', amount: 13900, category: '구독', memo: '넷플릭스', memberId: null, day: 31, start: '2026-01', end: null, last: '2026-11', active: true, ...o });
  const t = (id, date, o = {}) => ({ id, type: 'expense', amount: 13900, category: '구독', memo: '넷플릭스', date, ...o });
  const txs = [t('rec-r1-2026-11', '2026-11-30'), t('m1', '2026-12-01')];
  // 감지: 11월 몫 자동 기록됨 + 12월 1일에 직접 입력한 같은 결제
  let s = findMonthEndSlips([rule()], txs, today);
  assert.equal(s.length, 1); assert.equal(s[0].tx.id, 'm1');
  // 감지 안 함: 결제일이 말일 근처가 아님 / 일시정지 중 / 4일 이후 / 자동 기록(rec-) / 다른 구독 / 전달 몫 미기록 / 이미 알린 내역
  assert.equal(findMonthEndSlips([rule({ day: 15 })], txs, today).length, 0);
  assert.equal(findMonthEndSlips([rule({ active: false })], txs, today).length, 0);
  assert.equal(findMonthEndSlips([rule()], [t('m2', '2026-12-04')], today).length, 0);
  assert.equal(findMonthEndSlips([rule()], [t('rec-r1-2026-12', '2026-12-01')], today).length, 0);
  assert.equal(findMonthEndSlips([rule()], [t('m3', '2026-12-01', { memo: '유튜브' })], today).length, 0);
  assert.equal(findMonthEndSlips([rule({ last: '2026-09' })], [t('m4', '2026-12-01')], today).length, 0);
  assert.equal(findMonthEndSlips([rule({ slipTx: 'm1' })], txs, today).length, 0);
  assert.equal(findMonthEndSlips([rule()], [t('m5', '2026-10-01')], today).length, 0); // 오래된 결제
  // 메모 없는 규칙: 같은 카테고리 + 금액 10% 이내
  assert.equal(sameSubscription(rule({ memo: '' }), t('x', '2026-12-01', { memo: '', amount: 14500 })), true);
  assert.equal(sameSubscription(rule({ memo: '' }), t('x', '2026-12-01', { memo: '', amount: 20000 })), false);
  // 멈춤 → 이유·내역 기억, 검사 통과 / 다시 시작하면 이유만 지우고 같은 내역으로는 다시 안 멈춤
  const paused = pauseForSlip(rule(), s[0].tx);
  assert.equal(paused.active, false); assert.equal(paused.pausedReason, 'slip'); assert.equal(paused.slipTx, 'm1');
  assert.equal(isValidRecurring([paused]), true);
  assert.equal(isValidRecurring([{ ...paused, pausedReason: 'other' }]), false);
  const resumed = resumeRule(paused, today);
  assert.equal(resumed.active, true); assert.equal('pausedReason' in resumed, false); assert.equal(resumed.slipTx, 'm1');
  assert.equal(findMonthEndSlips([resumed], txs, today).length, 0);
  console.log('month-end slip tests: all passed');
}
