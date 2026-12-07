// 골든 파일 만들기: 함께 쓰는 JS(_shared/*.js)를 Node 로 실행한 입력→결과 짝을 JSON 으로 저장.
// 자바(GraalJS) 테스트 SharedJsGoldenTest 가 같은 입력으로 같은 결과가 나오는지 비교한다.
// 실행: node server/src/test/js/make-golden.mjs   (결과: server/src/test/resources/golden/shared-js.json)
// _shared/*.js 를 고치면 다시 실행해서 골든 파일도 같이 커밋.
process.env.TZ = 'Asia/Seoul';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const shared = (f) => import(pathToFileURL(path.join(root, 'supabase/functions/_shared', f)).href);
const { payTxId, parsePayText } = await shared('payText.js');
const { pushTopic } = await shared('notifyMessage.js');

const SMS = [
  '[Web발신]\n신한카드(1234)승인 홍*동 12,000원(일시불)11/27 14:23 스타벅스 누적123,456원',
  '[Web발신]\n삼성1234승인 홍*동\n8,500원 일시불\n11/26 12:05 김밥천국 강남점\n누적1,234,000원',
  'KB국민카드1234승인\n홍*동님\n450,000원 03개월\n11/27 09:10\n쿠팡\n누적1,000,000원',
  '현대카드 M 승인\n홍*동\n33,000원 일시불\n2026.11.25 19:40 배달의민족\n누적 210,000원',
  '결제 완료\n스마일카페\n4,800원',
  '신한카드(1234)승인취소 홍*동 12,000원 11/27 14:23 스타벅스',
  '오늘 날씨가 좋네요',
  '삼성 승인 10,000원 12/31 23:50 편의점',
  '삼성 승인 10,000원 02/30 10:00 편의점',
  '[신한카드] 승인 45,000원 3개월 11/27 14:23 스타벅스',
  '롯데카드 승인 1,250원 11월 28일 GS25 잔액 50,000원',
  '[국외발신]\nNH농협카드 승인 99,999,999원 11/28 08:00 Amazon.com',
  '하나카드 결제 취소 5,000원 11/20',
  '토스뱅크 체크 3,300원 11/28 07:59 CU 역삼점',
  '카카오페이 결제 알림\n이디야커피\n2,500원',
];
const ODD = [
  '', ' ', '\n\n', 'a', 'A', '가', '가 나', '가  나', '가\n나', '가\t나', '  앞뒤 공백  ',
  '가 나',            // 줄바꿈 없는 공백(NBSP) — JS \s 에 포함
  '가　나',            // 전각 공백
  '가​나',            // 폭 없는 공백 — JS \s 에 미포함
  '😀 이모지 결제 1,000원', '𠀀𠀁 확장 한자', 'é (조합 전)', 'é (조합)', 'ㄱㄴㄷ 자모',
  '1234567890', '0', '-1', 'null', 'undefined', '\n 글자 그대로', '"따옴표"', "'작은따옴표'", '<script>alert(1)</script>',
  'x'.repeat(1999), 'y'.repeat(2000), 'z'.repeat(2001), ('가나다 ').repeat(700),
];
const TAGS = [
  'budget-2026-12-total-80', 'budget-2026-12-total-100', 'budget-2026-12-cat:식비-80', 'budget-2026-12-cat:교통-80',
  'budget-2026-12-cat:Food-100', 'card-c1-2026-12', 'card-abcdefghijklmnopqrstuvwxyz-2026-12', 'todo-2026-12-07',
  'at:t1-2026-12-07T09:00', 'weekly-2026-11-30', 'monthly-2026-11', 'tx-pay-abc123', 'comment-xyz', 'board-p1',
  '', 'note', 'a', 'A_B-c', 'a'.repeat(31), 'a'.repeat(32), 'a'.repeat(33), 'a'.repeat(100), '한글만', '식비',
  '😀', 'space here', 'slash/and:colon', 'x-'.repeat(20), 'budget-2026-12-cat:' + '가'.repeat(20) + '-100',
  'todoAssign-t123-m1', 'shop-i1', 'purchase-p9', 'cardDue-2026-12-09', 'todo-at-2026-12-07-0930-t9',
  'é', 'é', '𠀀', 'tab\there', 'line\nbreak', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456',
  '----', '____', '-_-', '0', '1234567890123456789012345678901234567890', 'MiXeD-CaSe_99', '%20', '..', 'budget-2026-12-cat:식비·외식-80',
];

const cases = [];
for (const s of [...SMS, ...ODD, null]) cases.push({ fn: 'payTxId', input: s, expected: payTxId(s) });
for (const t of [...TAGS, null]) cases.push({ fn: 'pushTopic', input: t, expected: pushTopic(t) });
// parsePayText: 오늘 날짜를 고정 (연도 없는 문자는 오늘 기준), 같은 시간대(Asia/Seoul) 낮 12시
for (const today of ['2026-11-28', '2027-01-02']) {
  for (const s of [...SMS, null, '']) {
    const [y, m, d] = today.split('-').map(Number);
    cases.push({ fn: 'parsePayText', input: s, today, expected: parsePayText(s, new Date(y, m - 1, d, 12)) });
  }
}

const out = path.join(root, 'server/src/test/resources/golden/shared-js.json');
fs.writeFileSync(out, JSON.stringify({ note: 'node server/src/test/js/make-golden.mjs 로 만듦 — 직접 고치지 마세요', tz: 'Asia/Seoul', cases }, null, 1) + '\n');
const count = (f) => cases.filter((c) => c.fn === f).length;
console.log(`골든 ${cases.length}개 (payTxId ${count('payTxId')}, pushTopic ${count('pushTopic')}, parsePayText ${count('parsePayText')}) →`, path.relative(root, out));
