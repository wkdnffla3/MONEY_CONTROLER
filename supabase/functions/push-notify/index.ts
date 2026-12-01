// 웹 푸시 발송 (방법 2) — Supabase Edge Function (Deno)
//
// 흐름 1: 내역/장보기 물품이 DB에 새로 들어옴 → Database Webhook 이 이 함수를 호출
//         → 같은 가계부의 다른 기기들(push_subscriptions)에 푸시 발송
// 흐름 2: pg_cron 이 매주/매월 { type: 'REPORT', period } 로 호출 (supabase/009_report_schedule.sql)
//         → 가계부마다 지난주/지난달 요약을 푸시
// 흐름 3: 새 지출이 이번 달 예산(전체·카테고리별)의 80%·100%를 처음 넘기면 → 같은 가계부의 모든 기기에 푸시 (예산 초과 알림)
// 흐름 4: pg_cron 이 매일 { type: 'CARD_DUE' } 로 호출 (supabase/018_card_due_schedule.sql)
//         → 결제일이 2일 남은 카드 청구액을 푸시
// 흐름 5: pg_cron 이 매시간 { type: 'TODO' } 로 호출 (supabase/026_todo_push_schedule.sql)
//         → 지금이 할 일 알림 시각인 기기에 오늘·지난 할 일을 모아 푸시
// 흐름 6: pg_cron 이 5분마다 { type: 'TODO_AT' } (028) → 할 일에 정한 시각이 된 것을 푸시
// 흐름 7: 할 일 담당이 정해지면 DB 트리거가 { type: 'TODO_ASSIGN' } (028) → 맡은 사람의 기기에 푸시
//
// 필요한 비밀 값 (supabase secrets set ...): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, WEBHOOK_SECRET
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase 가 자동으로 넣어줌 (service_role 키는 이 서버 함수 안에만 있음)
// 배포: supabase functions deploy push-notify --no-verify-jwt   (대신 WEBHOOK_SECRET 헤더로 확인)
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildNotification, buildReport, normalizePrefs, reportRange, shouldSend, isPushEndpoint, pushTopic, localToday, localMinutes } from '../_shared/notifyMessage.js';
import { addDays, budgetCrossings, buildBudgetNote, buildCardDueNote, cardDueToday, daysInMonth } from '../_shared/alerts.js';
import { buildAssignNote, dueAlarms, newAssignees } from '../_shared/todoAlarm.js';
import { buildTodoNote } from '../_shared/todoNote.js';

const env = (k: string) => (Deno.env.get(k) || '').trim();
const VAPID_PUBLIC_KEY = env('VAPID_PUBLIC_KEY');
const VAPID_PRIVATE_KEY = env('VAPID_PRIVATE_KEY');
const VAPID_SUBJECT = env('VAPID_SUBJECT') || 'mailto:admin@example.com';
const WEBHOOK_SECRET = env('WEBHOOK_SECRET');
// 사람이 쓴 글(댓글·게시판): 쓴 사람 이름은 계정 기준, 쓴 사람 계정의 모든 기기 제외
const AUTHORED = new Set(['tx_comments', 'board_posts', 'board_comments']);
const TABLES = new Set(['transactions', 'shopping_items', ...AUTHORED]);

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// 비밀 값 비교: 길이·내용에 따라 걸리는 시간이 달라지지 않게
function safeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  if (!WEBHOOK_SECRET || !safeEqual(req.headers.get('x-webhook-secret') || '', WEBHOOK_SECRET)) {
    return json(401, { error: 'unauthorized' });
  }
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return json(500, { error: 'VAPID keys not set' });

  let payload: { type?: string; table?: string; record?: Record<string, unknown>; old_record?: Record<string, unknown> | null; period?: string };
  try { payload = await req.json(); } catch { return json(400, { error: 'bad json' }); }
  if (payload.type === 'REPORT') return sendReports(payload.period);
  if (payload.type === 'CARD_DUE') return sendCardDue();
  if (payload.type === 'TODO') return sendTodos();
  if (payload.type === 'TODO_AT') return sendAlarms();
  if (payload.type === 'TODO_ASSIGN') return sendAssign(payload.record, payload.old_record);
  const { type, table, record } = payload;
  if (!table || !TABLES.has(table) || type !== 'INSERT' || !record || typeof record.user_id !== 'string') {
    return json(200, { skipped: 'not a new entry' });
  }
  const userId = record.user_id as string;

  // "누가" 표시용 사람 목록 (003 전이면 칸이 없을 수 있음 → 없이 진행)
  const { data: st } = await admin.from('settings').select('members').eq('user_id', userId).maybeSingle();
  const members = Array.isArray(st?.members) ? st.members : [];

  // 댓글·게시판 글 쓴 사람 이름: 보낸 값(author_name)은 바꿔 보낼 수 있으므로, 공유 참여자는 계정에 연결된 "사람" 이름으로
  // (가계부 주인이 쓴 댓글만 보낸 이름 그대로 — 주인이 정한 자기 이름)
  let rec = record;
  if (AUTHORED.has(table) && typeof record.author === 'string' && record.author !== userId) {
    const { data: m } = await admin.from('ledger_members').select('person_id')
      .eq('user_id', record.author).eq('ledger_id', userId).maybeSingle();
    const person = m?.person_id ? members.find((x: { id?: string; name?: string }) => x?.id === m.person_id)?.name : null;
    rec = { ...record, author_name: person || '참여자' };
  }

  const note = buildNotification({ table, type, record: rec, members });
  // 예산 초과는 반복 내역(rec-)·장보기 결제(shop-)도 지출이라 따로 확인 (백업 복원 줄은 note 와 같이 건너뜀)
  const restored = Object.prototype.hasOwnProperty.call(record, 'device_id') && record.device_id == null;
  const checkBudget = table === 'transactions' && !restored;
  if (!note && !checkBudget) return json(200, { skipped: 'no notification for this entry' });

  // 댓글은 쓴 사람 계정의 모든 기기 제외(account_id, 008 이후), 나머지는 입력한 기기만 제외.
  // 게시판은 쓴 기기만 제외(022) — 쓴 사람 계정의 기기일 때만 인정(남의 기기 ID를 보내 그 사람 알림을 막지 못하게).
  // 쓴 기기를 모르면(022 전·예전 앱) 댓글처럼 계정의 모든 기기 제외
  const isComment = AUTHORED.has(table);
  const boardDevice = table !== 'tx_comments' && typeof record.device_id === 'string' ? record.device_id : '';
  const { data: subs, error } = await admin
    .from('push_subscriptions')
    .select(isComment ? 'id, account_id, device_id, endpoint, p256dh, auth, prefs' : 'id, device_id, endpoint, p256dh, auth, prefs')
    .eq('user_id', userId);
  if (error) return json(500, { error: error.message });

  const result = note
    ? await pushTo(subs || [], note, (s) => (isComment
      ? !!record.author && s.account_id === record.author && (!boardDevice || s.device_id === boardDevice)
      : !!record.device_id && s.device_id === record.device_id))
    : { skipped: 'no notification for this entry' };
  // 만료·잘못된 구독은 위 pushTo 에서 지워졌을 수 있음 → 남은 것만
  const live = ((subs || []) as Sub[]).filter((s) => isPushEndpoint(s.endpoint));
  const budget = checkBudget && live.length ? await sendBudgetAlerts(userId, record, live) : { checked: false };
  return json(200, budget.checked ? { ...result, budget } : result);
});

// 예산 초과 알림: 이 지출로 이번 달 예산(전체·카테고리별)의 80%·100%를 처음 넘겼으면 모든 기기에 (입력한 기기도 — 앱이 보이면 서비스워커가 생략)
// "이번 달"은 기기마다 알림 설정의 시간대 기준 → 지난달 내역을 늦게 넣은 건 알리지 않음
async function sendBudgetAlerts(ledgerId: string, record: Record<string, unknown>, subs: Sub[]) {
  const date = typeof record.date === 'string' ? record.date : '';
  if (record.type === 'income' || !(Number(record.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { checked: false };
  const ym = date.slice(0, 7);
  const now = new Date();
  const targets = subs.filter((s) => {
    const tz = normalizePrefs(s.prefs).tz;
    const t = localToday(now, tz);
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}` === ym;
  });
  if (!targets.length) return { checked: false };

  // 예산: 004 전이면 cat_budgets 칸이 없음 → 전체 예산만
  let st = (await admin.from('settings').select('budget, cat_budgets').eq('user_id', ledgerId).maybeSingle()).data;
  if (!st) st = (await admin.from('settings').select('budget').eq('user_id', ledgerId).maybeSingle()).data;
  const budget = Number(st?.budget) || 0;
  const catBudgets = st?.cat_budgets && typeof st.cat_budgets === 'object' ? st.cat_budgets : {};
  if (budget <= 0 && !Object.keys(catBudgets).length) return { checked: false };

  const [y, m] = ym.split('-').map(Number);
  const { data: txs, error } = await fetchAllRows<{ type: string; amount: number; category: string }>(() => admin
    .from('transactions')
    .select('type, amount, category')
    .eq('user_id', ledgerId)
    .gte('date', `${ym}-01`)
    .lte('date', `${ym}-${String(daysInMonth(y, m)).padStart(2, '0')}`));
  if (error) { console.error('budget tx load failed', ledgerId, error.message); return { checked: false }; }
  const crossings = budgetCrossings({ txs: txs || [], budget, catBudgets, added: record });
  const total = { checked: true, alerts: crossings.length, sent: 0, skipped: 0, removed: 0 };
  for (const c of crossings) {
    const r = await pushTo(targets, buildBudgetNote(c, ym));
    total.sent += r.sent; total.skipped += r.skipped; total.removed += r.removed;
  }
  return total;
}

type Sub = { id: string; user_id?: string; account_id?: string; device_id: string; endpoint: string; p256dh: string; auth: string; prefs: unknown };
type Note = { kind: string; title: string; body: string; tag: string; url: string };

// 기기 목록에 알림 보내기. exclude(s) 가 true 인 기기, 그 종류를 껐거나 방해 금지 시간인 기기는 제외
async function pushTo(subs: Sub[], note: Note, exclude: (s: Sub) => boolean = () => false) {
  const message = JSON.stringify({ title: note.title, body: note.body, tag: note.tag, url: note.url });
  const now = new Date();
  let sent = 0, skipped = 0, removed = 0;
  await Promise.all(subs.map(async (s) => {
    // 실제 푸시 서비스가 아닌 주소(012 이전에 저장됐거나 조작된 값)는 보내지 않고 지움
    if (!isPushEndpoint(s.endpoint)) {
      await admin.from('push_subscriptions').delete().eq('id', s.id);
      removed += 1;
      return;
    }
    if (exclude(s) || !shouldSend(note.kind, s.prefs, now)) { skipped += 1; return; }
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        message,
        { TTL: 60 * 60, urgency: 'normal', topic: pushTopic(note.tag) },
      );
      sent += 1;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // 앱 삭제·권한 해제 등으로 더는 유효하지 않은 구독 → 지움
      if (code === 404 || code === 410) {
        await admin.from('push_subscriptions').delete().eq('id', s.id);
        removed += 1;
      } else {
        console.error('push failed', code, (e as Error).message);
      }
    }
  }));
  return { sent, skipped, removed };
}

// Supabase 는 한 번에 최대 1000줄만 돌려줌(넘으면 말없이 잘림) → 1000줄씩 나눠 모두 받기
// (내역이 많은 가계부의 월간 리포트가 덜 더해지거나, 구독 기기가 많으면 일부만 받는 일 방지)
async function fetchAllRows<T>(build: () => any): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().order('id').range(from, from + 999);
    if (error) return { data: null, error };
    out.push(...((data || []) as T[]));
    if (!data || data.length < 1000) return { data: out, error: null };
  }
}

// 주간·월간 리포트: 리포트를 받겠다는 기기가 있는 가계부만 계산.
// 날짜는 기기 시간 기준 → "지난주·지난달"을 기기마다 알림 설정의 시간대(prefs.tz, 처음엔 기기 시간대, 없으면 한국)로 계산
async function sendReports(period?: string) {
  if (period !== 'week' && period !== 'month') return json(400, { error: 'period must be week or month' });
  const kind = period === 'week' ? 'weekly' : 'monthly';
  const now = new Date();
  const range = reportRange(period, now, 'Asia/Seoul'); // 응답 표시용 기본값 (예전과 같은 칸)
  const ranges: Record<string, ReturnType<typeof reportRange>> = {};
  const rangeOf = (tz: string) => (ranges[tz] ??= reportRange(period, now, tz));
  const { data: subs, error } = await fetchAllRows<Sub>(() => admin
    .from('push_subscriptions')
    .select('id, user_id, device_id, endpoint, p256dh, auth, prefs'));
  if (error) return json(500, { error: error.message });

  // 가계부 → 시간대 → 기기 목록
  const byLedger = new Map<string, Map<string, Sub[]>>();
  for (const s of (subs || []) as Sub[]) {
    if (!s.user_id || !shouldSend(kind, s.prefs)) continue;
    const tz = normalizePrefs(s.prefs).tz;
    rangeOf(tz);
    const byTz = byLedger.get(s.user_id) || new Map<string, Sub[]>();
    byTz.set(tz, [...(byTz.get(tz) || []), s]);
    byLedger.set(s.user_id, byTz);
  }

  const total = { ledgers: 0, sent: 0, skipped: 0, removed: 0, empty: 0 };
  for (const [ledgerId, byTz] of byLedger) {
    // 이 가계부의 모든 시간대 기간을 덮는 범위를 한 번에 받음
    const rs = [...byTz.keys()].map(rangeOf);
    const from = rs.map((r) => r.prev.start).sort()[0];
    const to = rs.map((r) => r.cur.end).sort().slice(-1)[0];
    const { data: txs, error: e1 } = await fetchAllRows<{ type: string; amount: number; category: string; date: string }>(() => admin
      .from('transactions')
      .select('type, amount, category, date')
      .eq('user_id', ledgerId)
      .gte('date', from)
      .lte('date', to));
    if (e1) { console.error('report tx load failed', ledgerId, e1.message); continue; }
    let budget = 0;
    if (period === 'month') {
      const { data: st } = await admin.from('settings').select('budget').eq('user_id', ledgerId).maybeSingle();
      budget = Number(st?.budget) || 0;
    }
    let sentAny = false;
    for (const [tz, list] of byTz) {
      const note = buildReport({ period, range: rangeOf(tz), txs: txs || [], budget });
      if (!note) continue; // 그 기간 내역이 없으면 보내지 않음
      const r = await pushTo(list, note);
      sentAny = true; total.sent += r.sent; total.skipped += r.skipped; total.removed += r.removed;
    }
    if (sentAny) total.ledgers += 1; else total.empty += 1;
  }
  return json(200, { period, range, ranges, ...total });
}

// 카드 결제일 알림 (매일 오전, 018): 카드 알림을 켠 기기가 있는 가계부만. 결제일이 정확히 2일 남은 청구가 있으면 그 기기들에
// 할부는 최대 36개월이라 3년 남짓 전 내역까지 봄. 오늘은 기기마다 알림 설정의 시간대 기준
async function sendCardDue() {
  const now = new Date();
  const { data: subs, error } = await fetchAllRows<Sub>(() => admin
    .from('push_subscriptions')
    .select('id, user_id, device_id, endpoint, p256dh, auth, prefs'));
  if (error) return json(500, { error: error.message });

  const byLedger = new Map<string, Map<string, Sub[]>>();
  for (const s of (subs || []) as Sub[]) {
    if (!s.user_id || normalizePrefs(s.prefs).cardDue === false) continue;
    const tz = normalizePrefs(s.prefs).tz;
    const byTz = byLedger.get(s.user_id) || new Map<string, Sub[]>();
    byTz.set(tz, [...(byTz.get(tz) || []), s]);
    byLedger.set(s.user_id, byTz);
  }

  const total = { ledgers: 0, bills: 0, sent: 0, skipped: 0, removed: 0 };
  for (const [ledgerId, byTz] of byLedger) {
    const { data: st } = await admin.from('settings').select('cards').eq('user_id', ledgerId).maybeSingle();
    const cards = Array.isArray(st?.cards) ? st.cards : [];
    if (!cards.length) continue;
    const todays = [...byTz.keys()].map((tz) => {
      const t = localToday(now, tz);
      return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
    });
    const from = addDays(todays.slice().sort()[0], -40 * 31);
    const { data: txs, error: e1 } = await fetchAllRows<{ type: string; amount: number; date: string; card_id: string; inst_months: number }>(() => admin
      .from('transactions')
      .select('type, amount, date, card_id, inst_months')
      .eq('user_id', ledgerId)
      .not('card_id', 'is', null)
      .gte('date', from));
    if (e1) { console.error('card due tx load failed', ledgerId, e1.message); continue; }
    let any = false;
    for (const [tz, list] of byTz) {
      const t = localToday(now, tz);
      const today = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
      for (const bill of cardDueToday({ cards, txs: txs || [], today })) {
        const r = await pushTo(list, buildCardDueNote(bill));
        any = true; total.bills += 1; total.sent += r.sent; total.skipped += r.skipped; total.removed += r.removed;
      }
    }
    if (any) total.ledgers += 1;
  }
  return json(200, { type: 'CARD_DUE', ...total });
}
// 할 일 아침 푸시 (매시간, 026): 지금이 알림 시각(prefs.todoHour, 기기 시간대)인 기기만. 오늘·지난 할 일이 없으면 안 보냄
// 사람을 정해 둔 기기(prefs.todoMe)는 자기 것과 공동만
async function sendTodos() {
  const now = new Date();
  const { data: subs, error } = await fetchAllRows<Sub>(() => admin
    .from('push_subscriptions')
    .select('id, user_id, device_id, endpoint, p256dh, auth, prefs'));
  if (error) return json(500, { error: error.message });
  const byLedger = new Map<string, Sub[]>();
  for (const s of (subs || []) as Sub[]) {
    const p = normalizePrefs(s.prefs);
    if (!s.user_id || !shouldSend('todo', s.prefs, now) || Math.floor(localMinutes(now, p.tz) / 60) !== p.todoHour) continue;
    byLedger.set(s.user_id, [...(byLedger.get(s.user_id) || []), s]);
  }

  const total = { ledgers: 0, sent: 0, skipped: 0, removed: 0, empty: 0 };
  for (const [ledgerId, list] of byLedger) {
    type Row = { id: string; title: string; due: string | null; member_id: string | null; done: boolean; rule?: unknown; opts?: unknown };
    const load0 = (cols: string) => fetchAllRows<Row>(() => admin.from('todos').select(cols).eq('user_id', ledgerId));
    // 027·024 전이면 opts·rule 칸이 없음 → 빼고 다시 (023 전이면 모두 실패 → 건너뜀)
    let r = await load0('id, title, due, member_id, done, rule, opts');
    if (r.error) r = await load0('id, title, due, member_id, done, rule');
    if (r.error) r = await load0('id, title, due, member_id, done');
    if (r.error) { console.error('todo load failed', ledgerId, r.error.message); continue; }
    const todos = Object.fromEntries((r.data || []).map((t) => [t.id, { title: t.title, due: t.due, memberId: t.member_id, done: t.done, rule: t.rule, opts: t.opts }]));
    const checks: Record<string, unknown> = {};
    if ((r.data || []).some((t) => t.rule)) {
      const since = addDays(ymdOf(localToday(now, 'UTC')), -400);
      const c = await fetchAllRows<{ id: string; status: string }>(() => admin
        .from('todo_checks').select('id, status').eq('user_id', ledgerId).gte('date', since));
      // 기록을 못 받으면 이미 끝낸 것을 안 했다고 알리게 되므로 보내지 않음
      if (c.error) { console.error('todo checks load failed', ledgerId, c.error.message); continue; }
      for (const x of c.data || []) checks[x.id] = x;
    }
    const { data: st } = await admin.from('settings').select('members').eq('user_id', ledgerId).maybeSingle();
    const members = Array.isArray(st?.members) ? st.members : [];
    let any = false;
    for (const s of list) {
      const p = normalizePrefs(s.prefs);
      const note = buildTodoNote({ todos, checks, today: ymdOf(localToday(now, p.tz)), me: p.todoMe, members });
      if (!note) continue;
      const x = await pushTo([s], note);
      any = true; total.sent += x.sent; total.skipped += x.skipped; total.removed += x.removed;
    }
    if (any) total.ledgers += 1; else total.empty += 1;
  }
  return json(200, { type: 'TODO', ...total });
}

type TodoRow = { id: string; title: string; memo?: string; due: string | null; member_id: string | null; done: boolean; rule?: unknown; opts?: unknown };
// deno-lint-ignore no-explicit-any
const todoOf = (t: any) => ({ title: t.title, memo: t.memo, due: t.due, memberId: t.member_id, done: t.done, rule: t.rule, opts: t.opts });

// 시각 지정 푸시 (5분마다, 028): 기기 시간대로 정한 시각이 된 것(15분 늦은 것까지). 보낸 기록을 먼저 남겨 두 번 보내지 않음
async function sendAlarms() {
  const now = new Date();
  const { data: subs, error } = await fetchAllRows<Sub>(() => admin
    .from('push_subscriptions')
    .select('id, user_id, device_id, endpoint, p256dh, auth, prefs'));
  if (error) return json(500, { error: error.message });
  const byLedger = new Map<string, Sub[]>();
  for (const s of (subs || []) as Sub[]) {
    if (s.user_id && shouldSend('todoAt', s.prefs, now)) byLedger.set(s.user_id, [...(byLedger.get(s.user_id) || []), s]);
  }
  const total = { due: 0, sent: 0, skipped: 0, removed: 0 };
  for (const [ledgerId, list] of byLedger) {
    const r = await fetchAllRows<TodoRow>(() => admin.from('todos').select('id, title, memo, due, member_id, done, rule, opts').eq('user_id', ledgerId).not('opts', 'is', null));
    if (r.error) { console.error('todo load failed', ledgerId, r.error.message); continue; }
    const rows = r.data || [];
    if (!rows.length) continue;
    const todos = Object.fromEntries(rows.map((t) => [t.id, todoOf(t)]));
    const { data: st } = await admin.from('settings').select('members').eq('user_id', ledgerId).maybeSingle();
    const members = Array.isArray(st?.members) ? st.members : [];
    const alarms = (s: Sub, checks: unknown) => {
      const p = normalizePrefs(s.prefs);
      return dueAlarms({ todos, checks, today: ymdOf(localToday(now, p.tz)), minutes: localMinutes(now, p.tz), me: p.todoMe, members });
    };
    // 알릴 것이 있을 때만 완료 기록을 읽음
    if (!list.some((s) => alarms(s, {}).length)) continue;
    const since = addDays(ymdOf(localToday(now, 'UTC')), -400);
    const c = await fetchAllRows<{ id: string; status: string }>(() => admin.from('todo_checks').select('id, status').eq('user_id', ledgerId).gte('date', since));
    if (c.error) { console.error('todo checks load failed', ledgerId, c.error.message); continue; }
    const checks = Object.fromEntries((c.data || []).map((x) => [x.id, x]));
    for (const s of list) {
      for (const a of alarms(s, checks)) {
        total.due += 1;
        const id = `${a.key}|${s.id}`;
        const { data: got, error: e } = await admin.from('todo_push_log').upsert({ id, user_id: ledgerId }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
        if (e) { console.error('todo push log failed', e.message); continue; }
        if (!got?.length) continue; // 이미 보냄
        const x = await pushTo([s], a.note);
        total.sent += x.sent; total.skipped += x.skipped; total.removed += x.removed;
        if (!x.sent && !x.removed) await admin.from('todo_push_log').delete().eq('id', id); // 못 보냈으면 다음 번에 다시
      }
    }
  }
  return json(200, { type: 'TODO_AT', ...total });
}

// 담당 지정 푸시: 새로 맡은 사람을 "이 기기를 쓰는 사람"으로 정한 기기에만. 맡긴 사람 자신(opts.by)은 빼고
async function sendAssign(record?: Record<string, unknown>, old?: Record<string, unknown> | null) {
  if (!record || typeof record.user_id !== 'string' || typeof record.id !== 'string') return json(400, { error: 'bad record' });
  const t = todoOf(record);
  const to = newAssignees(t, old ? todoOf(old) : null);
  if (!to.length) return json(200, { type: 'TODO_ASSIGN', skipped: 'no new assignee' });
  const ledgerId = record.user_id;
  const { data: subs, error } = await admin.from('push_subscriptions').select('id, device_id, endpoint, p256dh, auth, prefs').eq('user_id', ledgerId);
  if (error) return json(500, { error: error.message });
  const { data: st } = await admin.from('settings').select('members').eq('user_id', ledgerId).maybeSingle();
  const members = Array.isArray(st?.members) ? st.members : [];
  const x = await pushTo(((subs || []) as Sub[]).filter((s) => to.includes(normalizePrefs(s.prefs).todoMe)), buildAssignNote(record.id, t, members));
  return json(200, { type: 'TODO_ASSIGN', ...x });
}

function ymdOf(t: Date) {
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}
