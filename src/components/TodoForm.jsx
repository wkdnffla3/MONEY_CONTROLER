import { useState } from 'react';
import { isDateStr, MAX_MEMO, MAX_TODO } from '../lib/outbox';
import { SHARED_LABEL, memberColor } from '../lib/members';
import { nextDay } from '../lib/todos';
import MemoLinks from './MemoLinks';

/** 할 일 추가·수정. onSubmit({ title, due, memberId, memo }), onDelete() */
export default function TodoForm({ initial, prefill, members = [], defaultMemberId = null, today, onSubmit, onDelete }) {
  const validId = (id) => (id && members.some((m) => m.id === id) ? id : null);
  const [title, setTitle] = useState(initial?.title || prefill?.title || '');
  const [due, setDue] = useState(initial?.due || '');
  const [memberId, setMemberId] = useState(validId(initial ? initial.memberId : defaultMemberId));
  const [memo, setMemo] = useState(initial?.memo || '');
  const [error, setError] = useState('');

  const submit = (e) => {
    e.preventDefault();
    if (!title.trim()) { setError('할 일을 입력해 주세요.'); return; }
    if (due && !isDateStr(due)) { setError('마감일을 다시 확인해 주세요.'); return; }
    onSubmit({ title: title.trim(), due: due || null, memberId, memo: memo.trim() });
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="td-title">할 일</label>
        <input id="td-title" autoFocus maxLength={MAX_TODO} placeholder="예: 관리비 내기, 세탁소 들르기" value={title}
          onChange={(e) => { setTitle(e.target.value); setError(''); }} />
      </div>
      <div className="field">
        <label htmlFor="td-due">마감일 <span style={{ fontWeight: 400 }}>(없어도 돼요)</span></label>
        <input id="td-due" type="date" value={due} onChange={(e) => { setDue(e.target.value); setError(''); }} />
        <div className="chips todo-due">
          {[['오늘', today], ['내일', nextDay(today)], ['없음', '']].map(([label, v]) => (
            <button key={label} type="button" className="chip" aria-pressed={due === v} onClick={() => { setDue(v); setError(''); }}>{label}</button>
          ))}
        </div>
      </div>
      {members.length > 0 && (
        <div className="field">
          <label>담당</label>
          <div className="chips">
            {members.map((m) => (
              <button key={m.id} type="button" className="chip" aria-pressed={memberId === m.id} onClick={() => setMemberId(m.id)}>
                <span className="dot" style={{ background: memberColor(m) }} />{m.name}
              </button>
            ))}
            <button type="button" className="chip" aria-pressed={memberId === null} onClick={() => setMemberId(null)}>
              <span className="dot" style={{ background: memberColor(null) }} />{SHARED_LABEL}
            </button>
          </div>
        </div>
      )}
      <div className="field">
        <label htmlFor="td-memo">메모</label>
        <input id="td-memo" maxLength={MAX_MEMO} value={memo} onChange={(e) => setMemo(e.target.value)} />
        <MemoLinks text={memo} />
      </div>
      <div className="err" aria-live="polite">{error}</div>
      <div className="form-actions">
        {onDelete && <button type="button" className="btn danger" onClick={onDelete}>삭제</button>}
        <button type="submit" className="btn primary">{initial ? '수정 완료' : '추가'}</button>
      </div>
    </form>
  );
}
