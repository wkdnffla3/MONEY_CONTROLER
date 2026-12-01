// push-notify Edge Function 테스트 (Deno 대신 Node, web-push·Supabase 는 가짜)
// 실행: npm run test:edge
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, 'tests/.build/edge/fn.mjs');
const mock = (f) => pathToFileURL(path.join(here, f)).href;
await build({
  entryPoints: [path.join(root, 'supabase/functions/push-notify/index.ts')], bundle: true, format: 'esm', outfile: out, logLevel: 'warning',
  plugins: [{ name: 'npm-alias', setup(b) {
    b.onResolve({ filter: /^npm:web-push/ }, () => ({ path: mock('webpush-mock.mjs'), external: true }));
    b.onResolve({ filter: /^npm:@supabase/ }, () => ({ path: mock('supa-mock.mjs'), external: true }));
  } }],
});
const env = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:a@b.c', WEBHOOK_SECRET: 's3cret', SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' };
let handler;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
const { db } = await import(mock('supa-mock.mjs'));
const { sent } = await import(mock('webpush-mock.mjs'));
await import(pathToFileURL(out).href);
const call = (body, secret = 's3cret', method = 'POST') => handler(new Request('http://x/', { method, headers: secret ? { 'x-webhook-secret': secret } : {}, body: method === 'POST' ? JSON.stringify(body) : undefined })).then(async (r) => ({ status: r.status, body: await r.json() }));
const L = 'ledger-a', L2 = 'ledger-b';
db.settings.push({ user_id: L, members: [{ id: 'm1', name: '민지', color: 0 }, { id: 'm2', name: '준호', color: 1 }], budget: 400000 });
db.ledger_members.push({ user_id: 'acct-writer', ledger_id: L, person_id: 'm2' }, { user_id: 'acct-noperson', ledger_id: L, person_id: null });
const sub = (id, ledger, dev, prefs = {}) => ({ id, user_id: ledger, device_id: dev, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: 'p', auth: 'a', prefs });
db.push_subscriptions.push(sub('s1', L, 'dev1'), sub('s2', L, 'dev2'), sub('s3', L, 'dev3', { tx: false }), sub('gone1', L, 'dev4'), sub('s5', L2, 'dev5'));
const rec = { id: 't1', user_id: L, type: 'expense', amount: 12000, category: '식비', memo: '점심', member_id: 'm1', device_id: 'dev1' };

// 보안
assert.equal((await call({}, null)).status, 401);
assert.equal((await call({}, 's3cre')).status, 401);
assert.equal((await call({}, 's3cret-x')).status, 401);
assert.equal((await call(null, 's3cret', 'GET')).status, 405);
console.log('ok 1. 비밀 값 없거나 틀리면 401, GET 405');

// 새 내역 → 같은 가계부 다른 기기만, 꺼둔 기기 제외, 만료 구독 삭제
let r = await call({ type: 'INSERT', table: 'transactions', record: rec });
assert.equal(r.status, 200);
assert.deepEqual(r.body, { sent: 1, skipped: 2, removed: 1 });
assert.equal(sent.length, 1);
assert.equal(sent[0].endpoint, 'https://fcm.googleapis.com/fcm/send/s2');
assert.equal(sent[0].msg.title, '민지님이 지출을 추가했어요');
assert.equal(sent[0].msg.body, '식비 12,000원 · 점심');
assert.ok(!db.push_subscriptions.some((s) => s.id === 'gone1'));
assert.match(sent[0].opts.topic, /^[A-Za-z0-9_-]{1,32}$/);
console.log('ok 2. 새 내역: 입력 기기·꺼둔 기기 제외, 다른 가계부 제외, 만료 구독 삭제 →', JSON.stringify(r.body));

// 무시해야 하는 것
for (const body of [
  { type: 'UPDATE', table: 'transactions', record: rec },
  { type: 'INSERT', table: 'settings', record: { id: 'x', user_id: L } },
  { type: 'INSERT', table: 'transactions', record: { ...rec, id: 'rec-r-2026-11' } },
  { type: 'INSERT', table: 'transactions', record: { ...rec, user_id: 5 } },
]) { r = await call(body); assert.equal(r.status, 200); assert.ok(r.body.skipped); }
assert.equal((await call('not json')).status, 200); // 문자열 JSON → 무시
console.log('ok 3. 수정·다른 테이블·반복 내역·이상한 값은 보내지 않음');

// 장보기 물품
sent.length = 0;
r = await call({ type: 'INSERT', table: 'shopping_items', record: { id: 'i1', user_id: L, name: '우유', qty: 1, price: 0, status: 'todo', device_id: 'dev9' } });
assert.deepEqual(r.body, { sent: 3, skipped: 0, removed: 0 });
assert.equal(sent[0].msg.title, '다른 기기에서 장보기에 추가했어요');
console.log('ok 4. 장보기 물품 추가 → 같은 가계부 기기 전체 (내역 알림 끈 기기도 받음)');

// 리포트
sent.length = 0;
const today = new Date();
const kst = new Date(today.getTime() + 9 * 3600e3);
const dow = (kst.getUTCDay() + 6) % 7;
const d = (n) => { const x = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - dow - n)); return x.toISOString().slice(0, 10); };
db.transactions.push(
  { user_id: L, type: 'expense', amount: 30000, category: '식비', date: d(3) },   // 지난주
  { user_id: L, type: 'expense', amount: 10000, category: '교통', date: d(5) },   // 지난주
  { user_id: L, type: 'expense', amount: 80000, category: '식비', date: d(10) },  // 그 전주
  { user_id: L2, type: 'expense', amount: 1, category: 'x', date: d(30) },        // 다른 가계부, 지난주 없음
);
db.push_subscriptions.push(sub('s6', L, 'dev6', { weekly: false }));
r = await call({ type: 'REPORT', period: 'week' });
assert.equal(r.status, 200);
assert.equal(r.body.ledgers, 1); assert.equal(r.body.empty, 1);
assert.equal(r.body.sent, 3); // s1 s2 s3 (s6은 주간 끔)
assert.equal(sent[0].msg.title, '지난주 지출 40,000원');
assert.equal(sent[0].msg.body, '그 전주보다 50% 줄었어요 · 가장 많이 쓴 곳 식비 30,000원');
console.log('ok 5. 주간 리포트: 가계부별 계산, 끈 기기·내역 없는 가계부 제외 →', JSON.stringify({ ...r.body, range: undefined }));
r = await call({ type: 'REPORT', period: 'month' });
assert.equal(r.status, 200);
console.log('ok 6. 월간 리포트 호출 →', JSON.stringify({ ...r.body, range: r.body.range.cur }));
{
  // 내역이 1000건을 넘어도 리포트 합계가 잘리지 않음 (지난주 1500건 × 100원)
  const before = db.transactions.length;
  for (let i = 0; i < 1500; i++) db.transactions.push({ id: `big${String(i).padStart(5, '0')}`, user_id: L, type: 'expense', amount: 100, category: '간식', date: d(4) });
  sent.length = 0;
  const rb = await call({ type: 'REPORT', period: 'week' });
  assert.equal(rb.status, 200);
  assert.equal(sent[0].msg.title, '지난주 지출 190,000원'); // 40,000 + 150,000
  db.transactions.length = before;
  console.log('ok 6b. 내역 1000건 넘어도 리포트 합계 전부');
}
{
  // 기기 시간 기준: 알림 설정의 시간대(prefs.tz)마다 "지난주"를 따로 계산, 같은 가계부는 한 번만 셈
  const { reportRange } = await import('../../supabase/functions/_shared/notifyMessage.js');
  db.push_subscriptions.push(sub('s7', L, 'dev7', { tz: 'America/Los_Angeles' }));
  sent.length = 0;
  const rt = await call({ type: 'REPORT', period: 'week' });
  assert.equal(rt.status, 200);
  assert.deepEqual(Object.keys(rt.body.ranges).sort(), ['America/Los_Angeles', 'Asia/Seoul']);
  assert.deepEqual(rt.body.ranges['America/Los_Angeles'], JSON.parse(JSON.stringify(reportRange('week', new Date(), 'America/Los_Angeles'))));
  assert.equal(rt.body.ledgers, 1); // 시간대가 둘이어도 가계부는 하나
  assert.ok(sent.some((x) => x.endpoint.endsWith('/s7')), 'LA 기기도 받음');
  db.push_subscriptions.splice(db.push_subscriptions.findIndex((x) => x.id === 's7'), 1);
  console.log('ok 6c. 리포트 기간은 기기 시간대(prefs.tz)별로');
}
assert.equal((await call({ type: 'REPORT', period: 'year' })).status, 400);
console.log('ok 7. 잘못된 period → 400');
assert.deepEqual(globalThis.__vapid, ['mailto:a@b.c', 'pub', 'priv']);
// 댓글: 쓴 사람 계정의 모든 기기 제외
sent.length = 0;
db.push_subscriptions.forEach((x) => { x.account_id = x.id === 's1' || x.id === 's2' ? 'acct-writer' : 'acct-other'; });
r = await call({ type: 'INSERT', table: 'tx_comments', record: { id: 'c1', user_id: L, tx_id: 't1', author: 'acct-writer', author_name: '준호', body: '이거 뭐야?' } });
assert.equal(r.status, 200);
assert.ok(sent.every((x) => !['https://fcm.googleapis.com/fcm/send/s1', 'https://fcm.googleapis.com/fcm/send/s2'].includes(x.endpoint)), JSON.stringify(sent.map((x) => x.endpoint)));
assert.ok(sent.length >= 1);
assert.equal(sent[0].msg.title, '준호님이 댓글을 남겼어요');
assert.equal(sent[0].msg.url, '/?tx=t1');
console.log('ok 8. 댓글: 쓴 사람 계정의 기기 모두 제외 →', JSON.stringify(r.body));
// 댓글 쓴 사람 이름은 계정 기준: 다른 이름을 보내도 그 계정의 "사람" 이름으로, 사람 연결이 없으면 "참여자", 주인은 보낸 이름
for (const [author, sentName, want] of [['acct-writer', '민지', '준호'], ['acct-noperson', '민지', '참여자'], [L, '엄마', '엄마'], ['acct-stranger', '민지', '참여자']]) {
  sent.length = 0;
  await call({ type: 'INSERT', table: 'tx_comments', record: { id: `c-${author}`, user_id: L, tx_id: 't1', author, author_name: sentName, body: '확인' } });
  assert.ok(sent.length >= 1);
  assert.equal(sent[0].msg.title, `${want}님이 댓글을 남겼어요`, author);
}
console.log('ok 8-1. 댓글 이름 바꿔치기 막음 (계정에 연결된 사람 이름 사용)');
// 게시판(021): 댓글과 같은 규칙 (쓴 사람 계정의 기기 제외, 이름은 계정 기준, 끄면 안 감)
for (const [table, extra, title] of [['board_posts', { title: '여행지', body: '' }, '준호님이 게시판에 주제를 올렸어요'], ['board_comments', { post_id: 'p1', body: '바다' }, '준호님이 게시판에 의견을 남겼어요']]) {
  sent.length = 0;
  await call({ type: 'INSERT', table, record: { id: 'p1', user_id: L, author: 'acct-writer', author_name: '민지', ...extra } });
  assert.ok(sent.length >= 1);
  assert.ok(sent.every((x) => !/send\/s[12]$/.test(x.endpoint)));
  assert.equal(sent[0].msg.title, title);
  assert.equal(sent[0].msg.url, '/#board/p1');
}
// 022: 쓴 기기(dev1)만 제외, 같은 계정의 다른 기기(dev2)는 받음. 남의 기기 ID를 보내도 그 사람 알림은 못 막음
for (const [table, extra] of [['board_posts', { title: '여행지' }], ['board_comments', { post_id: 'p1', body: '바다' }]]) {
  const to = async (device_id) => {
    sent.length = 0;
    await call({ type: 'INSERT', table, record: { id: 'p1', user_id: L, author: 'acct-writer', author_name: '준호', ...extra, device_id } });
    return sent.map((x) => x.endpoint.split('/').pop());
  };
  const mine = await to('dev1');
  assert.ok(!mine.includes('s1') && mine.includes('s2') && mine.includes('s3'), String(mine));
  const spoof = await to('dev3');
  assert.ok(spoof.includes('s3'), String(spoof));
  const none = await to(null); // 예전 앱: 계정의 모든 기기 제외
  assert.ok(!none.includes('s1') && !none.includes('s2') && none.includes('s3'), String(none));
}
// 댓글은 그대로: 기기 ID가 있어도 쓴 계정의 모든 기기 제외
sent.length = 0;
await call({ type: 'INSERT', table: 'tx_comments', record: { id: 'c9', user_id: L, tx_id: 't1', author: 'acct-writer', author_name: '준호', body: 'x', device_id: 'dev1' } });
assert.ok(sent.length >= 1 && sent.every((x) => !/send\/s[12]$/.test(x.endpoint)));
console.log('ok 8-3. 게시판은 쓴 기기만 제외 (022)');
console.log('ok 8-2. 게시판 새 주제·의견 푸시');
// 실제 푸시 서비스가 아닌 주소: 보내지 않고 지움 (012 이전에 저장됐거나 조작된 값)
sent.length = 0;
for (const [id, endpoint] of [['evil1', 'https://attacker.example/collect'], ['evil2', 'https://fcm.googleapis.com.evil.io/x'], ['evil3', 'http://fcm.googleapis.com/fcm/send/x'], ['evil4', 'https://169.254.169.254/latest']]) {
  db.push_subscriptions.push({ ...sub(id, L, 'dev-' + id), endpoint, account_id: 'acct-other' });
}
db.push_subscriptions.push({ ...sub('apple1', L, 'dev-apple'), endpoint: 'https://web.push.apple.com/QGuQ', account_id: 'acct-other' });
r = await call({ type: 'INSERT', table: 'transactions', record: { ...rec, id: 't9' } });
assert.equal(r.status, 200);
assert.ok(sent.every((x) => !/attacker|evil|169\.254|^http:/.test(x.endpoint)), JSON.stringify(sent.map((x) => x.endpoint)));
assert.ok(sent.some((x) => x.endpoint.startsWith('https://web.push.apple.com/')));
assert.ok(!db.push_subscriptions.some((x) => x.id.startsWith('evil')));
assert.equal(r.body.removed, 4);
console.log('ok 9. 푸시 서비스가 아닌 주소는 보내지 않고 삭제 →', JSON.stringify(r.body));
{
  // 예산 초과: 이번 달 예산(전체·카테고리별)의 80%·100%를 이 지출로 처음 넘길 때만, 그 알림을 켠 기기 모두(입력한 기기 포함)
  const { addDays, addMonths } = await import('../../supabase/functions/_shared/alerts.js');
  const kstNow = new Date(Date.now() + 9 * 3600e3);
  const todayK = kstNow.toISOString().slice(0, 10);
  const L3 = 'ledger-budget';
  db.settings.push({ user_id: L3, budget: 100000, cat_budgets: { '식비': 30000 } });
  db.push_subscriptions.push(sub('b1', L3, 'bdev1'), sub('b2', L3, 'bdev2', { budget: false }));
  db.transactions.push({ id: 'bx0', user_id: L3, type: 'expense', amount: 70000, category: '교통', date: todayK });
  const insert = async (row) => { const full = { user_id: L3, device_id: 'bdev1', ...row }; db.transactions.push(full); sent.length = 0; return call({ type: 'INSERT', table: 'transactions', record: full }); };
  let rb = await insert({ id: 'bx1', type: 'expense', amount: 15000, category: '식비', date: todayK });
  assert.equal(rb.body.budget.alerts, 1, JSON.stringify(rb.body));
  const bn = sent.find((x) => /예산/.test(x.msg.title));
  assert.equal(bn.msg.title, '이번 달 예산의 80%를 썼어요');
  assert.equal(bn.msg.body, '지출 85,000원 / 예산 100,000원 · 남은 돈 15,000원');
  assert.ok(sent.filter((x) => /예산/.test(x.msg.title)).every((x) => x.endpoint.endsWith('/b1')), '알림 끈 b2 제외, 입력한 기기 b1 은 받음');
  rb = await insert({ id: 'bx2', type: 'expense', amount: 20000, category: '식비', date: todayK });
  assert.equal(rb.body.budget.alerts, 2); // 전체 100%, 식비 100%(80%는 건너뜀)
  const titles = sent.filter((x) => /예산/.test(x.msg.title)).map((x) => x.msg.title).sort();
  assert.deepEqual(titles, ['식비 예산을 넘었어요', '이번 달 예산을 넘었어요']);
  assert.notEqual(sent[0].opts.topic, sent[1].opts.topic);
  rb = await insert({ id: 'bx3', type: 'expense', amount: 1000, category: '식비', date: todayK });
  assert.equal(rb.body.budget.alerts, 0); // 이미 넘은 단계는 다시 안 보냄
  rb = await insert({ id: 'bx4', type: 'income', amount: 500000, category: '월급', date: todayK });
  assert.equal(rb.body.budget, undefined);
  rb = await insert({ id: 'bx5', type: 'expense', amount: 900000, category: '식비', date: addMonths(todayK.slice(0, 7), -1) + '-10' });
  assert.equal(rb.body.budget, undefined); // 지난달 내역은 알리지 않음
  console.log('ok 10. 예산 초과: 80%·100% 처음 넘을 때만, 끈 기기 제외, 수입·지난달 제외');

  // 카드 결제일: 매일 호출 → 결제일이 정확히 2일 남은 청구만 (할부 몫 포함), 알림 끈 기기 제외
  const L4 = 'ledger-card';
  const target = addDays(todayK, 2), ym = target.slice(0, 7);
  const tomorrow = addDays(todayK, 1);
  db.settings.push({ user_id: L4, cards: [
    { id: 'k1', name: '신한', payDay: Number(target.slice(8)), closeDay: 31, color: 0 },
    { id: 'k2', name: '국민', payDay: Number(tomorrow.slice(8)), closeDay: 31, color: 1 },
  ] });
  db.push_subscriptions.push(sub('c1', L4, 'cdev1'), sub('c2', L4, 'cdev2', { cardDue: false }));
  db.transactions.push(
    { id: 'cx1', user_id: L4, type: 'expense', amount: 50000, date: addMonths(ym, -1) + '-05', card_id: 'k1', inst_months: 1 },
    { id: 'cx2', user_id: L4, type: 'expense', amount: 30000, date: addMonths(ym, -2) + '-05', card_id: 'k1', inst_months: 3 },
    { id: 'cx3', user_id: L4, type: 'expense', amount: 7000, date: addMonths(tomorrow.slice(0, 7), -1) + '-05', card_id: 'k2', inst_months: 1 },
    { id: 'cx4', user_id: L4, type: 'expense', amount: 99000, date: addMonths(ym, -1) + '-06', card_id: null, inst_months: 1 },
  );
  sent.length = 0;
  const rc = await call({ type: 'CARD_DUE' });
  assert.equal(rc.status, 200);
  const cn = sent.filter((x) => x.msg.tag.startsWith('card-'));
  assert.equal(cn.length, 1, JSON.stringify(rc.body));
  assert.ok(cn[0].endpoint.endsWith('/c1'));
  assert.equal(cn[0].msg.title, '신한 결제일이 2일 뒤예요');
  const [, tm, td] = target.split('-').map(Number);
  assert.equal(cn[0].msg.body, `${tm}월 ${td}일 청구 예정 60,000원 (2건)`); // 50,000 + 할부 2회차 10,000
  console.log('ok 11. 카드 결제일: 2일 전 청구만, 할부 몫 포함, 끈 기기 제외 →', JSON.stringify(rc.body));
}
console.log('edge function tests: all passed');
{
  // 할 일 아침 푸시: 지금 시각이 알림 시각인 기기만, 사람 정한 기기는 내 것과 공동, 할 일 없으면 안 보냄
  const L5 = 'ledger-todo', L6 = 'ledger-todo-empty';
  const hourIn = (tz) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const dayIn = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const h = hourIn('Asia/Seoul'), d0 = dayIn('Asia/Seoul');
  const rule = { freq: 'day', every: 1, active: true };
  db.todos = [
    { id: 'a', user_id: L5, title: '약 먹기', due: '2020-01-01', member_id: null, done: false, rule },
    { id: 'b', user_id: L5, title: '민지 것', due: d0, member_id: 'm1', done: false, rule: null },
    { id: 'c', user_id: L5, title: '준호 것', due: d0, member_id: 'm2', done: false, rule: null },
    { id: 'd', user_id: L5, title: '끝낸 것', due: d0, member_id: null, done: true, rule: null },
    { id: 'e', user_id: L5, title: '망가진 규칙', due: d0, member_id: null, done: false, rule: { freq: 'week', every: 1, active: true } },
    { id: 'f', user_id: L6, title: '나중', due: null, member_id: null, done: false, rule: null },
  ];
  db.todo_checks = [];
  db.settings.push({ user_id: L5, members: [{ id: 'm1', name: '민지' }, { id: 'm2', name: '준호' }] });
  db.push_subscriptions.push(sub('td1', L5, 'x1', { todoHour: h }), sub('td2', L5, 'x2', { todoHour: h, todoMe: 'm1' }), sub('td3', L5, 'x3', { todoHour: (h + 1) % 24 }),
    sub('td4', L5, 'x4', { todoHour: h, todo: false }), sub('td5', L6, 'x5', { todoHour: h }), sub('td6', L5, 'x6', { todoHour: hourIn('America/New_York'), tz: 'America/New_York' }));
  const run = async () => { sent.length = 0; const r = await call({ type: 'TODO' }); assert.equal(r.status, 200); return Object.fromEntries(sent.filter((x) => x.msg.tag.startsWith('todo-')).map((x) => [x.endpoint.split('/').pop(), x.msg])); };
  let m = await run();
  const got = (k) => k in m;
  assert.ok(got('td1') && got('td2') && got('td6'), JSON.stringify(Object.keys(m)));
  assert.ok(!got('td3') && !got('td4') && !got('td5'));
  assert.equal(m.td1.title, '오늘 할 일 3개'); assert.equal(m.td1.body, '약 먹기, 민지 것, 준호 것'); assert.equal(m.td1.url, '/#todo');
  assert.equal(m.td2.title, '오늘 할 일 2개'); assert.equal(m.td2.body, '약 먹기, 민지 것');
  assert.equal(m.td6.tag, `todo-${dayIn('America/New_York')}`);
  db.todo_checks.push({ id: `tc-a-${d0}`, user_id: L5, todo_id: 'a', date: d0, status: 'skip' });
  m = await run();
  assert.equal(m.td2.body, '민지 것'); // 건너뛴 반복은 빠짐
  assert.equal((await call({ type: 'TODO' }, 'wrong')).status, 401);
  console.log('ok 12. 할 일 푸시: 알림 시각·시간대, 끈 기기·할 일 없는 가계부 제외, 내 것과 공동, 처리한 반복 제외');
}
{
  // 시각 지정 푸시(TODO_AT): 정한 시각이 된 것만, 한 번만, 내 것과 공동, 끈 기기·방해 금지 제외, 시간대별
  const L7 = 'ledger-at';
  const iso = (tz, ms = 0) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(Date.now() + ms)).split(' ');
  const [day, at] = iso('Asia/Seoul');
  const [, later] = iso('Asia/Seoul', 3 * 3600e3);
  const t = (id, o = {}) => ({ id, user_id: L7, title: id, memo: '', due: day, member_id: null, done: false, rule: null, opts: { at }, ...o });
  db.todos.push(t('now'), t('m2것', { member_id: 'm2' }), t('done', { done: true }), t('later', { opts: { at: later } }), t('none', { opts: null }));
  db.settings.push({ user_id: L7, members: [{ id: 'm1', name: '민지' }, { id: 'm2', name: '준호' }] });
  db.push_subscriptions.push(sub('at1', L7, 'y1'), sub('at2', L7, 'y2', { todoMe: 'm1' }), sub('at3', L7, 'y3', { todoAt: false }),
    sub('at4', L7, 'y4', { quiet: true, quietStart: '00:00', quietEnd: '23:59' }), sub('at5', L7, 'y5', { tz: 'America/New_York' }));
  const run = async () => { sent.length = 0; const r = await call({ type: 'TODO_AT' }); assert.equal(r.status, 200); return sent.map((x) => `${x.endpoint.split('/').pop()}:${x.msg.title}`).sort(); };
  assert.deepEqual(await run(), ['at1:⏰ m2것', 'at1:⏰ now', 'at2:⏰ now']);
  assert.equal(db.todo_push_log.length, 3);
  assert.deepEqual(await run(), [], '두 번 보내지 않음');
  // 이미 끝낸 반복은 안 감, 완료 기록을 읽어 확인
  db.todos.push(t('rep', { rule: { freq: 'day', every: 1, active: true } }));
  db.todo_checks.push({ id: `tc-rep-${day}`, user_id: L7, todo_id: 'rep', date: day, status: 'done' });
  assert.deepEqual(await run(), []);
  db.todo_checks = db.todo_checks.filter((c) => c.todo_id !== 'rep');
  assert.deepEqual(await run(), ['at1:⏰ rep', 'at2:⏰ rep']);
  assert.equal((await call({ type: 'TODO_AT' }, 'wrong')).status, 401);
  console.log('ok 13. 할 일 시각 푸시: 정한 시각만, 한 번만, 내 것과 공동, 끈 기기·방해 금지·다른 시간대 제외');

  // 담당 지정 푸시(TODO_ASSIGN): 새로 맡은 사람의 기기에만
  db.push_subscriptions.push(sub('as1', L7, 'z1', { todoMe: 'm2' }), sub('as2', L7, 'z2', { todoMe: 'm2', todoAssign: false }));
  const assign = async (record, old_record = null) => { sent.length = 0; await call({ type: 'TODO_ASSIGN', record, old_record }); return sent.map((x) => `${x.endpoint.split('/').pop()}:${x.msg.title}:${x.msg.body}`); };
  const rec2 = t('청소', { member_id: 'm2', opts: { by: 'm1' } });
  assert.deepEqual(await assign(rec2), ['as1:민지님이 할 일을 맡겼어요:청소']);
  assert.deepEqual(await assign({ ...rec2, title: '대청소' }, rec2), []);
  assert.deepEqual(await assign({ ...rec2, opts: { by: 'm2' } }), []);
  assert.deepEqual(await assign(rec2, { ...rec2, member_id: 'm1' }), ['as1:민지님이 할 일을 맡겼어요:청소']);
  assert.equal((await call({ type: 'TODO_ASSIGN' })).status, 400);
  console.log('ok 14. 할 일 담당 푸시: 새로 맡은 사람의 기기만, 맡긴 사람·그대로인 담당·끈 기기 제외');
}
