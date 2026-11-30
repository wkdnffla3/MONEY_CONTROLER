import { useRef, useState } from 'react';
import { newId } from '../lib/outbox';
import { koError } from '../lib/errors';
import { MAX_POST_BODY, MAX_POST_TITLE, postError } from '../lib/board';

/** 새 주제 쓰기 / 내 주제 고치기. 저장이 끝나야 닫힘(온라인 전용) → 실패해도 쓴 글이 남음 */
export default function BoardPostForm({ initial, online, onSubmit }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [body, setBody] = useState(initial?.body || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useRef(initial?.id || newId()); // 다시 눌러도 같은 글 (응답을 못 받았을 때 두 번 생기지 않게)

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    // 저장이 끝나기 전에 닫으려 하면 물어보게 (Sheet 는 submit 하면 저장된 것으로 봄)
    e.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
    const bad = postError({ title, body });
    if (bad) { setErr(bad); return; }
    setErr('');
    setBusy(true);
    try { await onSubmit({ id: id.current, title, body }); } catch (x) { setErr(koError(x)); setBusy(false); }
  };
  return (
    <form className="form board-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="board-title">제목</label>
        <input id="board-title" value={title} maxLength={MAX_POST_TITLE} autoFocus readOnly={busy} placeholder="예: 겨울 여행 어디로 갈까?" onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="board-body">내용 (선택)</label>
        <textarea id="board-body" rows={7} value={body} maxLength={MAX_POST_BODY} readOnly={busy} placeholder="함께 이야기할 내용을 적어 주세요" onChange={(e) => setBody(e.target.value)} />
      </div>
      <div className="err" role="alert">{err}</div>
      {!online && <p className="hint">오프라인에서는 글을 올릴 수 없어요. 연결되면 다시 눌러 주세요.</p>}
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={!online || busy}>{busy ? '올리는 중…' : initial ? '수정 저장' : '올리기'}</button>
      </div>
    </form>
  );
}
