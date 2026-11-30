// 게시판(021) 순수 함수·상수
export const MAX_POST_TITLE = 60;
export const MAX_POST_BODY = 2000;
export const MAX_BOARD_COMMENT = 500;

/** 주소 #board/<글ID> → 글 ID (목록이거나 다른 화면이면 null) */
export function boardPostId(hash) {
  const m = /^#board\/([A-Za-z0-9_-]{1,64})$/.exec(String(hash || ''));
  return m ? m[1] : null;
}
/** 주소 #board 또는 #board/<글ID> */
export const isBoardHash = (hash) => /^#board(\/|$)/.test(String(hash || ''));

const at = (r) => Date.parse(r.created_at) || 0;
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** 주제: 최신순 */
export const sortPosts = (list) => [...list].sort((a, b) => at(b) - at(a) || byId(b, a));
/** 의견: 쓴 순서 */
export const sortComments = (list) => [...list].sort((a, b) => at(a) - at(b) || byId(a, b));

/**
 * 줄 하나 추가·갱신. 실시간 수정 이벤트에는 긴 글(바뀌지 않은 칸)이 빠져 올 수 있어
 * 값이 있는 칸만 덮어씀. addNew=false 면 목록에 없는 줄은 무시
 */
export function upsertRow(list, row, addNew = true) {
  if (!row?.id) return list;
  const i = list.findIndex((r) => r.id === row.id);
  if (i < 0) return addNew ? [...list, row] : list;
  const next = { ...list[i] };
  for (const [k, v] of Object.entries(row)) if (v !== undefined && v !== null) next[k] = v;
  return list.map((r, j) => (j === i ? next : r));
}

/** 글마다 의견 묶음 (쓴 순서) */
export function groupComments(list) {
  const out = {};
  for (const c of sortComments(list)) (out[c.post_id] = out[c.post_id] || []).push(c);
  return out;
}

/** 쓰기 전 값 검사. 문제가 있으면 안내 문구, 괜찮으면 '' */
export function postError({ title, body }) {
  const t = String(title ?? '').trim();
  if (!t) return '제목을 입력해 주세요.';
  if (t.length > MAX_POST_TITLE) return `제목은 ${MAX_POST_TITLE}자까지 쓸 수 있어요.`;
  if (String(body ?? '').trim().length > MAX_POST_BODY) return `내용은 ${MAX_POST_BODY}자까지 쓸 수 있어요.`;
  return '';
}

/** 쓴 시각: 오늘이면 시각, 올해면 월/일 시각, 아니면 연도까지 (기기 시간) */
export function boardTime(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === now.getFullYear() ? `${md} ${hm}` : `${d.getFullYear()}/${md}`;
}
