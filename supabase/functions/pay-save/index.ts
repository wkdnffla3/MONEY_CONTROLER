// 카드 알림 자동 저장 — Supabase Edge Function (Deno)
//
// 안드로이드 앱(android/)이 카드 결제 알림을 읽으면 연결 키(x-pay-token)와 알림 글을 보냄
//  → 키로 기기·가계부 확인(020 pay_device_auth) → 알림 글 읽기(_shared/payText.js, 앱의 "바로 기록"과 같은 규칙) → 내역 저장
// 같은 알림 글은 항상 같은 내역 ID(payTxId) → 여러 번 보내도(재전송·두 앱에서 같은 결제) 한 건만
// 알림 글은 내역을 만드는 데만 쓰고 저장하지 않음 (내역의 금액·가맹점·날짜만 남음)
//
// 요청: POST { action: 'save', text, tz?, at? } | { action: 'undo', id } | { action: 'ping' } | { action: 'unlink' }
// 응답: save → { status: 'saved' | 'exists', id, amount, memo, category, date } 또는 { status: 'skip', reason: 'cancel' | 'no_amount' | 'no_category' }
//       undo → { status: 'undone' | 'gone' }, ping → { status: 'ok', name }, unlink → { status: 'unlinked' }
//       틀린·끊긴 키 401, 하루 한도 429
//
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 Supabase 가 자동으로 넣어줌 (service_role 키는 이 서버 함수 안에만 있음)
// 배포: supabase functions deploy pay-save --no-verify-jwt   (로그인 토큰 대신 연결 키로 확인)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parsePayText, payTxData, payTxId, categoryByMemo, clockTime, MAX_PAY_TEXT } from '../_shared/payText.js';
import { localToday } from '../_shared/notifyMessage.js';
import { DEFAULT_CATEGORIES } from '../_shared/defaultCategories.js';

const env = (k: string) => (Deno.env.get(k) || '').trim();
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const TOKEN_RE = /^[0-9a-f]{64}$/;
const ID_RE = /^pay-[0-9a-z]{1,40}$/;
const devTag = (id: string) => `pay:${id}`; // 내역의 device_id: 어느 연결 기기가 저장했는지 (되돌리기는 그 기기 것만)

type Device = { device_id: string; account_id: string; ledger_id: string; person_id: string | null; name: string };

/** 기기 시간대 (틀리면 한국 시간) */
function safeTz(tz: unknown) {
  if (typeof tz !== 'string' || tz.length > 64) return 'Asia/Seoul';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return tz; } catch { return 'Asia/Seoul'; }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const token = (req.headers.get('x-pay-token') || '').trim();
  if (!TOKEN_RE.test(token)) return json(401, { error: 'unauthorized' });

  let body: { action?: string; text?: unknown; tz?: unknown; at?: unknown; id?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'bad json' }); }
  if (!body || typeof body !== 'object') return json(400, { error: 'bad body' });
  const action = body.action || 'save';
  if (!['save', 'undo', 'ping', 'unlink'].includes(action)) return json(400, { error: 'bad action' });
  if (action === 'save' && (typeof body.text !== 'string' || !body.text.trim() || body.text.length > MAX_PAY_TEXT)) {
    return json(400, { error: 'bad text' });
  }

  // 키 확인 (저장만 하루 횟수를 셈)
  const { data: rows, error: authErr } = await admin.rpc('pay_device_auth', { p_token: token, p_count: action === 'save' });
  if (authErr) {
    if (/rate_limited/.test(String(authErr.message))) return json(429, { error: 'rate_limited' });
    return json(500, { error: 'auth failed' });
  }
  const dev: Device | undefined = Array.isArray(rows) ? rows[0] : rows || undefined;
  if (!dev?.device_id) return json(401, { error: 'unauthorized' });

  if (action === 'ping') return json(200, { status: 'ok', name: dev.name });
  if (action === 'unlink') {
    const { error } = await admin.from('pay_devices').delete().eq('id', dev.device_id);
    return error ? json(500, { error: 'unlink failed' }) : json(200, { status: 'unlinked' });
  }
  if (action === 'undo') return undo(dev, body.id);
  return save(dev, String(body.text), safeTz(body.tz), Number(body.at));
});

async function save(dev: Device, text: string, tz: string, at: number) {
  const ledger = dev.ledger_id;
  // 알림이 온 때(없거나 이상하면 지금) 기준 기기 시간대의 오늘
  const now = Date.now();
  const when = Number.isFinite(at) && Math.abs(now - at) < 7 * 86400000 ? new Date(at) : new Date(now);
  const todayDate = localToday(when, tz);
  const today = todayDate.toISOString().slice(0, 10);

  const r = parsePayText(text, todayDate);
  if (r.cancel) return json(200, { status: 'skip', reason: 'cancel' });
  if (!r.ok) return json(200, { status: 'skip', reason: 'no_amount' });

  const id = payTxId(text);
  const { data: had } = await admin.from('transactions').select('id,amount,memo,category,date')
    .eq('id', id).eq('user_id', ledger).maybeSingle();
  if (had) return json(200, { status: 'exists', ...had });

  // 카테고리·카드·사람 (칸이 없는 옛 DB도 있어 * 로 읽음)
  const { data: st } = await admin.from('settings').select('*').eq('user_id', ledger).maybeSingle();
  const cats = st?.categories && Array.isArray(st.categories.expense) ? st.categories : DEFAULT_CATEGORIES;
  const members = Array.isArray(st?.members) ? st.members : [];
  const memberId = dev.person_id && members.some((m: { id?: string }) => m?.id === dev.person_id) ? dev.person_id : null;

  // 같은 가맹점에 예전에 쓴 카테고리
  let categoryFor = {};
  const memo = String(r.merchant || '').trim();
  if (memo) {
    const { data: past } = await admin.from('transactions').select('type,memo,category,date,created_at')
      .eq('user_id', ledger).eq('memo', memo).order('date', { ascending: false }).limit(50);
    categoryFor = categoryByMemo((past || []).map((t: Record<string, unknown>) => ({ ...t, createdAt: Number(t.created_at) || 0 })));
  }

  const data = payTxData(r, { cards: Array.isArray(st?.cards) ? st.cards : [], categoryFor, expenseCats: cats.expense, memberId, today, now, nowTime: clockTime(when, tz) });
  if (!data) return json(200, { status: 'skip', reason: 'no_category' });

  const row = {
    id, user_id: ledger, type: data.type, amount: data.amount, category: data.category, memo: data.memo, date: data.date,
    member_id: data.memberId, tags: [], card_id: data.cardId, inst_months: data.inst, created_at: data.createdAt, device_id: devTag(dev.device_id),
    tx_time: data.time,
  };
  let { error } = await admin.from('transactions').insert(row);
  // 029 전 DB(시각 칸 없음): 시각만 빼고 다시 저장 — 029를 실행하면 입력한 순간으로 채워짐
  if (error && /tx_time/.test(String(error.message || ''))) {
    const { tx_time: _t, ...noTime } = row;
    ({ error } = await admin.from('transactions').insert(noTime));
  }
  const out = { id, amount: data.amount, memo: data.memo, category: data.category, date: data.date };
  if (error) {
    // 같은 순간 두 번 보낸 경우 (이미 저장됨)
    if (String(error.code) === '23505') return json(200, { status: 'exists', ...out });
    return json(500, { error: 'save failed' });
  }
  return json(200, { status: 'saved', ...out });
}

/** 되돌리기: 이 기기가 저장한 내역만 (웹앱에서 고친 내역은 device_id 가 바뀌어서 지우지 않음) */
async function undo(dev: Device, id: unknown) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return json(400, { error: 'bad id' });
  const { data, error } = await admin.from('transactions').delete()
    .eq('id', id).eq('user_id', dev.ledger_id).eq('device_id', devTag(dev.device_id)).select('id');
  if (error) return json(500, { error: 'undo failed' });
  return json(200, { status: Array.isArray(data) && data.length ? 'undone' : 'gone' });
}
