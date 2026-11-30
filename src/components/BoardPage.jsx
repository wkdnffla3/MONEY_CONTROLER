import { useEffect, useRef, useState } from 'react';
import { koError } from '../lib/errors';
import { newId } from '../lib/outbox';
import { boardTime, MAX_BOARD_COMMENT } from '../lib/board';
import MemoLinks from './MemoLinks';

const PAGE = 20;

/**
 * 게시판: 주제 목록 ↔ 주제 하나(내용·의견). postId 가 있으면 그 주제 (주소 #board/<글ID>)
 * nameOf(글·의견) = 화면에 보일 쓴 사람 이름. 수정·삭제는 쓴 사람만
 */
export default function BoardPage({ board, uid, online, postId, nameOf, onOpen, onBack, onWrite, onEdit, actions }) {
  const [shown, setShown] = useState(PAGE);
  const { status, posts, commentsByPost } = board;

  if (status === 'unsupported') {
    return (
      <section className="card board-off" role="status">
        <h2>💬 게시판</h2>
        <p className="hint">게시판을 쓰려면 <b>DB 업데이트(021)가 필요해요.</b> Supabase SQL Editor에서 <code>supabase/021_board.sql</code>을 실행한 뒤 다시 확인해 주세요.</p>
        <button type="button" className="btn ghost sm" onClick={board.reload}>다시 확인</button>
      </section>
    );
  }
  if (status !== 'ok') {
    return (
      <section className="card board-off" role="status">
        <p className="hint">{!online ? '오프라인이라 게시판을 불러올 수 없어요. 연결되면 다시 보여 드릴게요.'
          : status === 'error' ? `게시판을 불러오지 못했어요 · ${koError(board.error)}` : '게시판을 불러오는 중…'}</p>
        {online && status === 'error' && <button type="button" className="btn ghost sm" onClick={board.reload}>다시 시도</button>}
      </section>
    );
  }
  if (postId) {
    const post = posts.find((p) => p.id === postId);
    return post
      ? <PostView key={post.id} post={post} comments={commentsByPost[post.id] || []} uid={uid} online={online} nameOf={nameOf} onBack={onBack} onEdit={onEdit} actions={actions} />
      : (
        <section className="card board-off">
          <p className="hint">지워졌거나 볼 수 없는 글이에요.</p>
          <button type="button" className="btn ghost sm" onClick={onBack}>← 목록으로</button>
        </section>
      );
  }
  return (
    <section className="board" aria-label="게시판">
      <div className="board-head">
        <h2>주제{posts.length ? ` ${posts.length}` : ''}</h2>
        <button type="button" className="btn primary sm" disabled={!online} onClick={onWrite}>✏️ 새 주제</button>
      </div>
      {posts.length === 0 ? (
        <div className="empty card"><div className="big">💬</div><p>함께 이야기할 주제를 올려 보세요.<br />가계부를 함께 쓰는 사람 모두가 보고 의견을 남길 수 있어요.</p></div>
      ) : (
        <ul className="board-list">
          {posts.slice(0, shown).map((p) => {
            const n = commentsByPost[p.id]?.length || 0;
            return (
              <li key={p.id}>
                <button type="button" className="board-row card" onClick={() => onOpen(p.id)}>
                  <span className="board-title">{p.title}</span>
                  {p.body && <span className="board-snippet">{p.body}</span>}
                  <span className="board-meta"><b>{nameOf(p)}</b><time>{boardTime(p.created_at)}</time><span className="board-count" aria-label={`의견 ${n}개`}>💬 {n}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {posts.length > shown && <button type="button" className="btn ghost board-more" onClick={() => setShown((n) => n + PAGE)}>더 보기 ({posts.length - shown})</button>}
    </section>
  );
}

const Edited = ({ row }) => (row.updated_at ? <span className="board-edited">(고침)</span> : null);

/** 지울지 한 번 묻기. 실패하면(상위에서 알림) 다시 누를 수 있게 */
function AskDelete({ text, online, onCancel, onDelete }) {
  const [busy, setBusy] = useState(false);
  const del = async () => {
    setBusy(true);
    try { await onDelete(); } catch { setBusy(false); }
  };
  return (
    <div className="leave-ask" role="alertdialog" aria-label={text}>
      <span>{text}</span>
      <button type="button" className="btn ghost sm" autoFocus onClick={onCancel}>취소</button>
      <button type="button" className="btn danger sm" disabled={busy || !online} onClick={del}>지우기</button>
    </div>
  );
}

function PostView({ post, comments, uid, online, nameOf, onBack, onEdit, actions }) {
  const [asking, setAsking] = useState(false);
  return (
    <article className="card board-post" aria-label="주제">
      <button type="button" className="btn ghost sm board-back" onClick={onBack}>← 목록</button>
      <h2>{post.title}</h2>
      <div className="board-meta"><b>{nameOf(post)}</b><time>{boardTime(post.created_at)}</time><Edited row={post} />
        {post.author === uid && (
          <span className="board-own">
            <button type="button" className="cm-del" aria-label="주제 수정" disabled={!online} onClick={() => onEdit(post.id)}>수정</button>
            <button type="button" className="cm-del" aria-label="주제 삭제" disabled={!online} onClick={() => setAsking(true)}>삭제</button>
          </span>
        )}
      </div>
      {asking && (
        <AskDelete online={online} onCancel={() => setAsking(false)} onDelete={() => actions.removePost(post.id)}
          text={`${comments.length ? `달린 의견 ${comments.length}개도 함께 지워져요.` : '이 주제를'} 지울까요? 되돌릴 수 없어요.`} />
      )}
      {post.body && <p className="board-body">{post.body}</p>}
      <MemoLinks text={post.body} />
      <section className="comments" aria-label="의견">
        <h4>💬 의견{comments.length ? ` ${comments.length}` : ''}</h4>
        {comments.length > 0 && (
          <ul className="comment-list board-comments">
            {comments.map((c) => <Comment key={c.id} c={c} mine={c.author === uid} name={nameOf(c)} online={online} actions={actions} />)}
          </ul>
        )}
        <CommentBox label="의견 입력" button="남기기" online={online} placeholder="의견을 남겨 주세요" onSend={(body, id) => actions.addComment(post.id, body, id)} />
      </section>
    </article>
  );
}

function Comment({ c, mine, name, online, actions }) {
  const [mode, setMode] = useState(''); // '' | edit | ask
  return (
    <li className={mine ? 'mine' : ''}>
      <div className="cm-head"><b>{name}</b><time>{boardTime(c.created_at)}</time><Edited row={c} />
        {mine && !mode && (
          <span className="board-own">
            <button type="button" className="cm-del" aria-label="의견 수정" disabled={!online} onClick={() => setMode('edit')}>수정</button>
            <button type="button" className="cm-del" aria-label="의견 삭제" disabled={!online} onClick={() => setMode('ask')}>삭제</button>
          </span>
        )}
      </div>
      {mode === 'edit' ? (
        <CommentBox label="의견 고치기" button="저장" initial={c.body} online={online} autoFocus onCancel={() => setMode('')}
          onSend={async (body) => { if (body !== c.body) await actions.editComment(c.id, body); setMode(''); }} />
      ) : <><p>{c.body}</p><MemoLinks text={c.body} /></>}
      {mode === 'ask' && <AskDelete text="이 의견을 지울까요?" online={online} onCancel={() => setMode('')} onDelete={() => actions.removeComment(c.id)} />}
    </li>
  );
}

function CommentBox({ label, button, initial = '', online, placeholder, autoFocus, onSend, onCancel }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const id = useRef(null); // 실패 뒤 다시 보내도 같은 의견
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    id.current = id.current || newId();
    try {
      await onSend(body, id.current);
      id.current = null;
      if (alive.current) setText('');
    } catch { /* 상위에서 알림, 쓴 글은 그대로 */ } finally { if (alive.current) setBusy(false); }
  };
  return (
    <form className="board-comment-form" onSubmit={send}>
      <textarea aria-label={label} rows={2} maxLength={MAX_BOARD_COMMENT} value={text} autoFocus={autoFocus} readOnly={busy} disabled={!online}
        placeholder={online ? placeholder : '오프라인에서는 의견을 쓸 수 없어요'} onChange={(e) => setText(e.target.value)} />
      <div className="board-comment-actions">
        {onCancel && <button type="button" className="btn ghost sm" onClick={onCancel}>취소</button>}
        <button type="submit" className="btn primary sm" disabled={!online || busy || !text.trim()}>{button}</button>
      </div>
    </form>
  );
}
