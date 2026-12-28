// 카드 결제 문자·알림 글 → 내역 입력값. 앱(입력 창 채우기·바로 기록)과 Edge Function(pay-save, 안드로이드 앱 자동 저장)이 같은 파일을 씀
// 브라우저와 Deno 둘 다에서 돌아가도록 외부 라이브러리 없이 작성
// 카드사마다 문구가 달라서 "금액·날짜·가맹점·카드·할부"를 따로따로 찾음. 못 찾은 칸은 비워 둠(사람이 채움)
//   예) [Web발신] 신한카드(1234)승인 홍*동 12,000원(일시불)11/27 14:23 스타벅스 누적123,456원
//       삼성1234승인 홍*동 / 12,000원 일시불 / 11/27 14:23 스타벅스 / 누적123,456원
//       KB국민카드1234승인 / 홍*동님 / 45,000원 03개월 / 11/27 09:10 / 쿠팡 / 누적...

const pad = (n) => String(n).padStart(2, '0');

export const MAX_PAY_TEXT = 2000;

// 금액 앞에 이 말이 붙으면 결제 금액이 아님 (누적 사용액·누적사용금액, 잔액, 한도 등)
const NOT_AMOUNT = /(누적\S*|잔액|한도|남은|가용|포인트|적립|사용가능|이용가능|합계|총)\s*[:：]?\s*$/;
const CARD_RE = /(KB\s?국민|국민|신한|삼성|현대|롯데|우리|하나|비씨|BC|NH\s?농협|농협|씨티|IBK|기업|카카오뱅크|카카오페이|케이뱅크|토스뱅크|토스|네이버페이|수협|광주|전북|제주|SC제일|우체국|새마을)/i;
// 가맹점 줄로 보지 않을 말
const NOT_MERCHANT = /(Web발신|국외발신|국제발신|승인|누적|잔액|한도|일시불|개월|님\b|님$|원$|카드|\d{1,2}[/.-]\d{1,2}|^\(?\d+\)?$|체크|결제\s*완료|결제\s*알림)/;

const cleanLine = (s) => s.replace(/\[[^\]]*발신\]/g, '').replace(/\s+/g, ' ').trim();

/** 승인 문자 안의 결제 금액 (누적·잔액 금액은 건너뜀). 없으면 0 */
function findAmount(text) {
  for (const m of text.matchAll(/([\d,]{1,16})\s*원/g)) {
    const before = text.slice(Math.max(0, m.index - 8), m.index);
    if (NOT_AMOUNT.test(before)) continue;
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  return 0;
}

/** 문자 속 날짜 → YYYY-MM-DD. 연도가 없으면 오늘 기준(오늘보다 한참 뒤의 날짜면 작년) */
function findDate(text, today) {
  const full = text.match(/(20\d{2})[./-](\d{1,2})[./-](\d{1,2})/);
  if (full) return check(Number(full[1]), Number(full[2]), Number(full[3]));
  const md = text.match(/(?:^|[^\d])(\d{1,2})[/.-](\d{1,2})(?=\s|\(|$|[^\d/.-])/m) || text.match(/(\d{1,2})월\s*(\d{1,2})일/);
  if (!md) return null;
  const m = Number(md[1]), d = Number(md[2]);
  let y = today.getFullYear();
  // 12월 문자를 1월에 읽는 경우 등: 오늘보다 31일 넘게 미래면 작년
  if (new Date(y, m - 1, d) - today > 31 * 86400000) y -= 1;
  return check(y, m, d);
}
function check(y, m, d) {
  if (m < 1 || m > 12 || d < 1) return null;
  const last = new Date(y, m, 0).getDate();
  return d <= last ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** 문자 속 시각(14:23 또는 14:23:05) → 'HH:MM:SS'. 없으면 null */
function findTime(text) {
  const m = text.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?![\d:])/);
  return m ? `${pad(Number(m[1]))}:${m[2]}:${m[3] || '00'}` : null;
}

/** 그 순간의 시각 'HH:MM:SS' (tz 가 없으면 이 기기 시간대) */
export function clockTime(d = new Date(), tz) {
  if (!tz) return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}:${p.second}`;
}

/** 할부 개월 (일시불·없으면 1) */
function findInst(text) {
  const m = text.match(/(\d{1,2})\s*개월/);
  const n = m ? Number(m[1]) : 1;
  return n >= 2 && n <= 36 ? n : 1;
}

// 앞뒤의 구분 기호("/", "|", "·" 등)만 지움 (하나카드: "12/28 14:23 / 스타벅스 / 누적…")
const trimSep = (s) => s.replace(/^[\s/|·,:;>\-]+|[\s/|·,:;>\-]+$/g, '');
const hasLetter = (s) => /[가-힣A-Za-z]/.test(s);
const okLine = (s) => !!s && !NOT_MERCHANT.test(s) && hasLetter(s) && s.length <= 40;

/**
 * 가맹점: 시각(14:23) 뒤의 글자. 시각 뒤가 비었거나 구분 기호뿐이면 시각 앞을 "/" 로 나눈 첫 조각
 * (하나카드: "가맹점/카드 종류·번호/날짜 시각/누적사용금액"), 그다음 줄,
 * 그래도 없으면 금액·날짜·승인·누적이 아닌 줄 중 첫 번째
 */
function findMerchant(text) {
  const lines = text.split(/\r?\n/).map(cleanLine).filter(Boolean);
  for (let i = 0; i < lines.length; i += 1) {
    const after = lines[i].match(/\d{1,2}:\d{2}(?::\d{2})?(?!\d)(.*)$/);
    if (!after) continue;
    // " / " 로 나뉜 조각 중 글자가 있는 첫 조각 (누적·잔액 금액은 버림)
    const rest = after[1].replace(/\s*(누적|잔액).*$/, '');
    const part = rest.split(/\s+[/|]\s+|\s*[|]\s*|^\s*\/\s*|\s*\/\s*$/).map(trimSep).find((x) => x && hasLetter(x) && !/^[\d,]+\s*원/.test(x));
    if (part) return part;
    const head = lines[i].slice(0, after.index).split(/\s*\/\s*/).map(trimSep).find(okLine);
    if (head) return head;
    const next = lines.slice(i + 1).map(trimSep).find(okLine);
    if (next) return next;
  }
  for (const line of lines) {
    const l = trimSep(line);
    if (okLine(l)) return l;
  }
  return '';
}

/**
 * 결제 문자 읽기 → { ok, amount, date, time, inst, merchant, cardHint, cancel }
 *  ok: 금액을 찾았는지. cancel: 승인 취소 문자인지 (지출로 넣으면 안 됨)
 */
export function parsePayText(raw, today = new Date()) {
  const text = String(raw ?? '').slice(0, MAX_PAY_TEXT);
  const amount = findAmount(text);
  const card = text.match(CARD_RE);
  return {
    ok: amount > 0,
    amount,
    date: findDate(text, today),
    time: findTime(text),
    inst: findInst(text),
    merchant: findMerchant(text).slice(0, 40),
    cardHint: card ? card[1].replace(/\s/g, '') : '',
    cancel: /(승인\s*취소|취소\s*승인|결제\s*취소|취소되었|취소\s*완료)/.test(text),
  };
}

/** 문자 속 카드 이름 → 등록한 카드 (이름에 서로 포함되면 같은 카드로 봄). 없으면 null */
export function matchCard(cards, hint) {
  if (!hint || !Array.isArray(cards)) return null;
  const h = hint.replace(/\s/g, '').toLowerCase().replace(/^kb/, '');
  const hit = cards.find((c) => {
    const n = String(c.name || '').replace(/\s/g, '').toLowerCase().replace(/^kb/, '');
    return n && (n.includes(h) || h.includes(n));
  });
  return hit ? hit.id : null;
}

/** 지난 내역에서 같은 메모(가맹점)로 가장 최근에 쓴 지출 카테고리 → { 메모: 카테고리 } */
export function categoryByMemo(txList) {
  const out = {};
  const seen = {};
  for (const t of txList || []) {
    if (t.type === 'income' || !t.memo) continue;
    const k = t.memo.trim().toLowerCase();
    const at = `${t.date || ''}|${String(t.createdAt || 0).padStart(15, '0')}`;
    if (!seen[k] || at > seen[k]) { seen[k] = at; out[k] = t.category; }
  }
  return out;
}

/**
 * 같은 결제 글이면 항상 같은 내역 ID (안드로이드 앱 "바로 기록"을 두 번 눌러도 한 건만).
 * 띄어쓰기·줄바꿈 차이는 무시
 */
export function payTxId(text) {
  const s = String(text ?? '').slice(0, MAX_PAY_TEXT).replace(/\s+/g, ' ').trim();
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    b = (b ^ (b >>> 15)) >>> 0;
  }
  return `pay-${a.toString(36)}${b.toString(36)}`;
}

/**
 * 읽은 결제(parsePayText 결과) → 바로 저장할 지출 내역. 금액이 없거나 취소 문자면 null
 *  카테고리: 같은 가맹점에 예전에 쓴 것(지금 있는 카테고리일 때), 없으면 지출 카테고리 첫 번째
 *  카드: 등록한 카드와 이름이 맞으면 그 카드(할부 포함), 아니면 카드 없음·일시불
 */
export function payTxData(r, { cards = [], categoryFor = {}, expenseCats = [], memberId = null, today = '', now = Date.now(), nowTime = null } = {}) {
  if (!r || !r.ok || r.cancel) return null;
  const memo = String(r.merchant || '').trim();
  const known = memo ? categoryFor[memo.toLowerCase()] : undefined;
  const category = known && expenseCats.some((c) => c.name === known) ? known : expenseCats[0]?.name;
  const date = r.date || today;
  if (!category || !date) return null;
  const cardId = matchCard(cards, r.cardHint);
  // 시각: 문자에 적힌 시각, 없으면 알림이 온(저장하는) 시각
  return { type: 'expense', amount: r.amount, category, memo, date, memberId, tags: [], cardId, inst: cardId ? r.inst || 1 : 1, createdAt: now, time: r.time || nowTime || null };
}