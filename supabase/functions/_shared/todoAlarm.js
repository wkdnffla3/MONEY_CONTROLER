// 할 일 알림(027·028): 시각 지정 알림, 담당 지정 알림 — 앱과 Edge Function 이 같은 파일을 씀
import { addDays, occurrencesOn, occView, statusOf } from './todoRepeat.js';

const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
/** 이만큼(분) 늦게까지는 보냄: 예약이 한두 번 빠져도 놓치지 않게 */
export const ALARM_LATE = 15;
export const BEFORES = [[0, '정각'], [10, '10분 전'], [30, '30분 전'], [60, '1시간 전'], [1440, '하루 전']];
const AT = /^([01]\d|2[0-3]):[0-5]\d$/;
export const timeText = (at) => {
  const h = Number(at.slice(0, 2)); const m = Number(at.slice(3));
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
};
const dayNo = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / 86400000;

/** 이 기기 사람에게 알릴 것인지: 사람을 정한 기기는 내 것과 공동(지워진 사람 포함)만 */
export function isMine(memberId, me, members = []) {
  const ids = new Set(members.map((m) => m?.id));
  return !me || !ids.has(me) || !memberId || !ids.has(memberId) || memberId === me;
}

/**
 * 지금 알릴 할 일. today·minutes = 그 기기 시간대의 오늘과 지금 시각(분)
 * → [{ key(보낸 기록용), note }]
 */
export function dueAlarms({ todos = {}, checks = {}, today, minutes, me = null, members = [] }) {
  const out = [];
  for (const [id, t] of Object.entries(todos)) {
    try {
      if (!t.opts || (!t.rule && t.done) || t.opts.goal) continue;
      for (let k = -1; k <= 1; k += 1) {
        const due = addDays(today, k);
        for (const occ of occurrencesOn(t, due)) {
          const v = occView(t, occ, due);
          if (!AT.test(v.at || '') || (t.rule && !t.rule.after && statusOf(checks, id, occ)) || !isMine(v.memberId, me, members)) continue;
          const before = Number(t.opts.before) || 0;
          const past = (dayNo(today) - dayNo(due)) * 1440 + minutes - (Number(v.at.slice(0, 2)) * 60 + Number(v.at.slice(3)) - before);
          if (past < 0 || past >= ALARM_LATE) continue;
          const day = due === today ? '오늘' : due > today ? '내일' : '어제';
          out.push({ key: `${id}|${occ}|${due}T${v.at}|${before}`,
            note: { kind: 'todoAt', title: `⏰ ${clip(v.title, 60)}`, body: `${day} ${timeText(v.at)}${v.memo ? ` · ${clip(v.memo, 60)}` : ''}`, tag: `todoat-${id}-${due}`, url: '/#todo' } });
        }
      }
    } catch { /* 값이 잘못된 할 일은 건너뜀 */ }
  }
  return out;
}

/** 이 할 일을 맡은 사람들 (담당, 번갈아, 이번 것만 바꾼 담당) */
export function assignees(t) {
  const ids = [t?.memberId, ...(Array.isArray(t?.opts?.turn) ? t.opts.turn : []), ...Object.values(t?.opts?.ex || {}).map((e) => e?.memberId)];
  return new Set(ids.filter((x) => typeof x === 'string' && x));
}
/** 새로 맡게 된 사람들. 맡긴 사람(opts.by) 자신과 이미 끝낸 할 일은 빼고 */
export function newAssignees(next, prev) {
  if (!next || (next.done && !next.rule)) return [];
  const had = prev ? assignees(prev) : new Set();
  return [...assignees(next)].filter((x) => !had.has(x) && x !== next.opts?.by);
}
export function buildAssignNote(id, t, members = []) {
  const by = members.find((m) => m?.id && m.id === t.opts?.by)?.name;
  return { kind: 'todoAssign', title: by ? `${clip(by, 12)}님이 할 일을 맡겼어요` : '새 할 일을 맡았어요', body: clip(t.title, 80), tag: `todoassign-${id}`, url: '/#todo' };
}
