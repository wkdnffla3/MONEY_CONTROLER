import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { isSchemaError, newId } from '../lib/outbox';
import { getDeviceId, isOwn, markOwn } from '../lib/device';
import { groupComments, sortPosts, upsertRow } from '../lib/board';

const COLS = {
  board_posts: 'id,author,author_name,title,body,created_at,updated_at',
  board_comments: 'id,post_id,author,author_name,body,created_at,updated_at',
};
const EMPTY = { posts: [], comments: [] };
const keyOf = (table) => (table === 'board_posts' ? 'posts' : 'comments');
// 이 기기에서 쓴 것인지. 022 전(device_id 없음)이면 어느 기기인지 몰라 내 계정이 쓴 것은 모두 내 것으로 봄
const fromHere = (r, uid) => isOwn(r.id) || (r.device_id ? r.device_id === getDeviceId() : r.author === uid);
const gone = (table) => new Error(table === 'board_posts' ? '이미 지워진 글이에요.' : '이미 지워진 의견이에요.');

/**
 * 게시판(021) — 온라인 전용, 보낼 목록(outbox)을 거치지 않음. 글 전체는 게시판을 열었을 때(active)만 불러옴.
 * 021 전이면 status 'unsupported' 이고 실시간 구독도 하지 않음.
 * 다른 기기에서 쓴 새 글·의견은 (같은 계정이어도) onRemote 로 알림에 넘김.
 */
export function useBoard(ledgerId, uid, { active = false, onRemote } = {}) {
  const [data, setData] = useState(EMPTY);
  const [status, setStatus] = useState('loading'); // loading | ok | error | unsupported
  const [error, setError] = useState(null);
  const [live, setLive] = useState(false); // 테이블이 있는 것을 확인 → 실시간 구독
  const onRemoteRef = useRef(onRemote);
  onRemoteRef.current = onRemote;
  const activeRef = useRef(active);
  activeRef.current = active;
  const cur = useRef(null); // 지금 보는 가계부 { id, loading, again, loaded }. 바뀐 뒤 늦게 온 응답은 무시

  const load = useCallback(async () => {
    const my = cur.current;
    if (!my || !supabase) return;
    // again: 불러오는 사이 바뀐 게 있음 → 한 번 더 (그사이 쓴 글이 사라지지 않게)
    if (my.loading) { my.again = true; return; }
    my.loading = true;
    const get = (t) => fetchAll(() => supabase.from(t).select(COLS[t]).eq('user_id', my.id));
    try {
      do {
        my.again = false;
        const [p, c] = await Promise.all([get('board_posts'), get('board_comments')]);
        if (cur.current !== my) return;
        const err = p.error || c.error;
        if (err) throw err;
        setLive(true);
        if (my.again) continue;
        my.loaded = true;
        setData({ posts: p.data, comments: c.data });
        setError(null);
        setStatus('ok');
      } while (my.again);
    } catch (err) {
      if (cur.current !== my) return;
      if (isSchemaError(err)) { setStatus('unsupported'); setLive(false); } else { setError(err); setStatus((s) => (s === 'ok' ? s : 'error')); }
    } finally { my.loading = false; }
  }, []);

  // 가계부가 바뀌면 비우고, 테이블이 있는지만 가볍게 확인 (알림용 실시간 구독을 할지)
  useEffect(() => {
    const my = ledgerId ? { id: ledgerId, loading: false, again: false, loaded: false } : null;
    cur.current = my;
    setData(EMPTY); setStatus('loading'); setError(null); setLive(false);
    if (!my || !supabase) return undefined;
    const check = () => {
      if (activeRef.current) { load(); return; }
      supabase.from('board_posts').select('id').eq('user_id', my.id).limit(1).then(({ error: e }) => {
        if (cur.current === my && !e) setLive(true);
      }, () => {});
    };
    check();
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible); // 끊겼다 다시 연결되면 그사이 놓친 것도
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      if (cur.current === my) cur.current = null;
    };
  }, [ledgerId, load]);

  // 게시판을 열 때마다 최신으로 (가계부가 바뀐 때는 위 효과가 이미 불러옴)
  useEffect(() => { if (active) load(); }, [active, load]);

  const change = useCallback((table, fn) => {
    if (cur.current?.loading) cur.current.again = true;
    const k = keyOf(table);
    setData((d) => { const next = fn(d[k]); return next === d[k] ? d : { ...d, [k]: next }; });
  }, []);
  const drop = useCallback((table, id) => {
    change(table, (l) => (l.some((r) => r.id === id) ? l.filter((r) => r.id !== id) : l));
    // 글이 지워지면 달린 의견도 (DB 도 함께 지움)
    if (table === 'board_posts') change('board_comments', (l) => (l.some((c) => c.post_id === id) ? l.filter((c) => c.post_id !== id) : l));
  }, [change]);

  useEffect(() => {
    if (!ledgerId || !supabase || !live) return undefined;
    let channel = supabase.channel(`board-${ledgerId}`);
    for (const table of Object.keys(COLS)) {
      channel = channel
        .on('postgres_changes', { event: '*', schema: 'public', table, filter: `user_id=eq.${ledgerId}` }, (p) => {
          const ev = p?.eventType;
          if ((ev !== 'INSERT' && ev !== 'UPDATE') || !p.new?.id) return;
          // 아직 안 불러왔으면 게시판을 열 때 한꺼번에 받음
          if (cur.current?.loaded) change(table, (l) => upsertRow(l, p.new, ev === 'INSERT'));
          else if (cur.current?.loading) cur.current.again = true;
          if (ev === 'INSERT' && !fromHere(p.new, uid)) { try { onRemoteRef.current?.({ table, type: 'INSERT', record: p.new }); } catch { /* 무시 */ } }
        })
        // 삭제 알림은 id만 실려 와서 user_id 필터 구독엔 오지 않음 → 필터 없이 따로 받아 내 목록에 있으면 뺌
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (p) => { if (p?.old?.id) drop(table, p.old.id); });
    }
    channel.subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [ledgerId, uid, live, change, drop]);

  const commentsByPost = useMemo(() => groupComments(data.comments), [data.comments]);
  const posts = useMemo(() => sortPosts(data.posts), [data.posts]);

  // 서버에 저장된 뒤 화면에 반영 (실패하면 입력칸에 쓴 글이 그대로 남음)
  const update = async (table, id, patch) => {
    const my = cur.current;
    const { data: rows, error: e } = await supabase.from(table).update(patch).eq('id', id).select(COLS[table]);
    if (e) throw e;
    if (cur.current !== my) return;
    if (!rows?.length) { drop(table, id); throw gone(table); }
    change(table, (l) => upsertRow(l, rows[0]));
  };
  const insert = async (table, row, patch) => {
    const my = cur.current;
    if (!my || my.id !== ledgerId) throw new Error('가계부를 불러온 뒤 다시 시도해 주세요.');
    markOwn([row.id]); // 실시간이 응답보다 먼저 와도 이 기기에는 알리지 않게
    const full = { ...row, ...patch, user_id: ledgerId };
    const send = (r) => supabase.from(table).insert(r).select(COLS[table]);
    let { data: rows, error: e } = await send({ ...full, device_id: getDeviceId() });
    // 022 전이라 device_id 칸만 없으면 빼고 다시 (알림만 덜 정확)
    if (e && isSchemaError(e) && /device_id/.test(String(e.message || ''))) ({ data: rows, error: e } = await send(full));
    // 앞서 저장됐는데 응답만 못 받은 경우: 같은 ID 라 두 번 생기지 않음 → 지금 쓴 내용으로 맞춤
    if (e?.code === '23505') { await update(table, row.id, patch); return; }
    if (e?.code === '23503') throw new Error('주제가 지워져서 의견을 남길 수 없어요.');
    if (e) throw e;
    if (cur.current === my) change(table, (l) => upsertRow(l, rows?.[0]));
  };
  const remove = async (table, id) => {
    const my = cur.current;
    const { error: e } = await supabase.from(table).delete().eq('id', id);
    if (e) throw e;
    if (cur.current === my) drop(table, id);
  };
  const name = (s) => String(s || '나').slice(0, 20);
  const post = (d) => ({ title: d.title.trim(), body: (d.body || '').trim() });

  return {
    status, error, posts, commentsByPost, reload: load,
    addPost: (d, authorName) => insert('board_posts', { id: d.id || newId(), author_name: name(authorName) }, post(d)),
    editPost: (id, d) => update('board_posts', id, post(d)),
    removePost: (id) => remove('board_posts', id),
    addComment: (d, authorName) => insert('board_comments', { id: d.id || newId(), post_id: d.postId, author_name: name(authorName) }, { body: d.body.trim() }),
    editComment: (id, body) => update('board_comments', id, { body: body.trim() }),
    removeComment: (id) => remove('board_comments', id),
  };
}
