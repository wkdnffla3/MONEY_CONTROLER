// 반복 할 일(024): 규칙 하나에서 날짜를 계산. 처리한 날짜만 todoChecks 에 기록
// rule = { freq: 'day'|'week'|'month'|'year', every, days?(주: 0=일~6=토), day?(월: 1~31), nth?·dow?(월: n째 주 요일, 5=마지막),
//          end?, count?(n번까지 — 저장할 때 end 로 바꿔 둠), active, from?(이 날짜부터 다시 셈: 규칙을 고쳤거나 다시 시작한 날) }
// 시작일은 할 일의 due
// 앱과 Edge Function(아침 푸시)이 같은 파일을 씀 → 외부 import 없이
const pad = (n) => String(n).padStart(2, '0');

const DAY = 86400000;
const num = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / DAY;
const str = (n) => { const d = new Date(n * DAY); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const addDays = (s, n) => str(num(s) + n);
export const dowOf = (s) => (((num(s) + 4) % 7) + 7) % 7; // 0=일
/** 그 주의 월요일 */
export const mondayOf = (s) => addDays(s, -((dowOf(s) + 6) % 7));
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const LOOK_BACK = 3700; // 지난 날짜를 찾는 범위 (10년마다까지)

/** 규칙 모양만 보고 그 날짜가 반복일인지 (시작일·끝·일시정지는 따로) */
function fits(rule, start, date) {
  const every = rule.every;
  if (rule.freq === 'day') return (num(date) - num(start)) % every === 0;
  if (rule.freq === 'week') {
    return rule.days.includes(dowOf(date)) && ((num(mondayOf(date)) - num(mondayOf(start))) / 7) % every === 0;
  }
  const [y, m, d] = date.split('-').map(Number);
  const [sy, sm, sd] = start.split('-').map(Number);
  const end = lastDay(y, m);
  if (rule.freq === 'year') return m === sm && d === Math.min(sd, end) && (y - sy) % every === 0;
  if (((y - sy) * 12 + m - sm) % every !== 0) return false;
  if (rule.nth) return dowOf(date) === rule.dow && (rule.nth === 5 ? d + 7 > end : Math.ceil(d / 7) === rule.nth);
  return d === Math.min(rule.day, end);
}

/** 이 할 일이 그 날짜에 있는지 */
export function isOn(t, date) {
  const r = t.rule;
  if (!r || !r.active || !t.due || date < t.due || (r.from && date < r.from) || (r.end && date > r.end)) return false;
  return fits(r, t.due, date);
}

/** 그 날짜까지(포함) 가장 최근 반복일, 없으면 null */
export function lastOn(t, date) {
  const r = t.rule;
  if (!r?.active || !t.due) return null;
  const floor = r.from && r.from > t.due ? r.from : t.due;
  let d = r.end && r.end < date ? r.end : date;
  for (let i = 0; i <= LOOK_BACK && d >= floor; i += 1, d = addDays(d, -1)) if (isOn(t, d)) return d;
  return null;
}

/** 그 날짜부터(포함) 다음 반복일, 없으면 null */
export function nextOn(t, date) {
  const r = t.rule;
  if (!r?.active || !t.due) return null;
  let d = [date, t.due, r.from || ''].sort().pop();
  for (let i = 0; i <= LOOK_BACK && !(r.end && d > r.end); i += 1, d = addDays(d, 1)) if (isOn(t, d)) return d;
  return null;
}

/** "n번까지" → 마지막 날짜. 못 찾으면 null */
export function endOfCount(rule, start, count) {
  const t = { due: start, rule: { ...rule, active: true, end: null, from: null } };
  let d = start;
  for (let i = 0; i < count; i += 1) {
    const n = nextOn(t, d);
    if (!n) return null;
    if (i === count - 1) return n;
    d = addDays(n, 1);
  }
  return null;
}

/** 일정(날짜 계산)이 같은지: 이름·담당·메모만 고친 것과 구분 */
export const sameSchedule = (a, b) => !!a?.rule && !!b?.rule && a.due === b.due
  && ['freq', 'every', 'day', 'nth', 'dow'].every((k) => (a.rule[k] ?? null) === (b.rule[k] ?? null))
  && String(a.rule.days || '') === String(b.rule.days || '');

/** 기록 ID: 고정 → 두 기기가 같은 날짜를 눌러도 한 줄 */
export const checkId = (todoId, date) => `tc-${todoId}-${date}`;

/** 그 날짜의 상태: 'done' | 'skip' | null */
export const statusOf = (checks, id, date) => checks[checkId(id, date)]?.status || null;

/** 지금 할 차례: 오늘까지의 가장 최근 반복일이 아직이면 그 날짜 (지난 것이 쌓이지 않게 하나만) */
export function pendingDate(id, t, checks, today) {
  const d = lastOn(t, today);
  // 기록은 최근 400일 것만 받으므로, 그보다 오래된 차례는 했는지 알 수 없어 묻지 않음
  return d && d > addDays(today, -395) && !statusOf(checks, id, d) ? d : null;
}

/** 연속 달성: 오늘(아직이면 그 전)부터 거꾸로, 건너뛴 날은 빼고 셈. 기록을 받은 범위(400일) 안에서 */
export function streak(id, t, checks, today) {
  let d = lastOn(t, today);
  if (d === today && !statusOf(checks, id, d)) d = lastOn(t, addDays(d, -1));
  let n = 0;
  for (let i = 0; i < 400 && d; i += 1) {
    const s = statusOf(checks, id, d);
    if (!s) break;
    if (s === 'done') n += 1;
    d = lastOn(t, addDays(d, -1));
  }
  return n;
}

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const NTH = ['', '첫째', '둘째', '셋째', '넷째', '마지막'];
/** 규칙 설명: "매주 월·수", "2달마다 말일" … */
export function ruleText(rule, due) {
  const n = rule.every;
  let s;
  if (rule.freq === 'day') s = n === 1 ? '매일' : `${n}일마다`;
  else if (rule.freq === 'week') {
    const key = [...rule.days].sort().join('');
    const days = key === '12345' ? '평일' : key === '06' ? '주말' : [1, 2, 3, 4, 5, 6, 0].filter((d) => rule.days.includes(d)).map((d) => DOW[d]).join('·');
    s = `${n === 1 ? '매주' : `${n}주마다`} ${days}`;
  } else if (rule.freq === 'month') {
    const when = rule.nth ? `${NTH[rule.nth]} 주 ${DOW[rule.dow]}요일` : rule.day === 31 ? '말일' : `${rule.day}일`;
    s = `${n === 1 ? '매달' : `${n}달마다`} ${rule.nth === 5 ? `마지막 ${DOW[rule.dow]}요일` : when}`;
  } else s = `${n === 1 ? '매년' : `${n}년마다`} ${Number(due.slice(5, 7))}월 ${Number(due.slice(8))}일`;
  if (rule.count) s += ` · ${rule.count}번`;
  else if (rule.end) s += ` · ${rule.end.replace(/-/g, '.')}까지`;
  return s;
}

/** 최근 기록 (새 날짜부터) */
export const historyOf = (id, checks) => Object.values(checks).filter((c) => c.todoId === id).sort((a, b) => b.date.localeCompare(a.date));
