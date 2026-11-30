import { useMemo, useRef, useState } from 'react';
import { MAX_TODO } from '../lib/outbox';
import { filterByOwner, findMember, memberColor, SHARED_LABEL } from '../lib/members';
import { hasLink } from '../lib/links';
import { dueLabel, splitTodos, whoToMember } from '../lib/todos';
import WhoFilter from './WhoFilter';

const DONE_PAGE = 10;

/**
 * 할 일 페이지 (023).
 * ready: false 면 023 전 DB (안내만 보이고 적은 것은 기기에 보관)
 * actions: { add(data), openNew(prefill), open(id), toggle(id), remove(id), clearDone(ids), recheck() }
 */
export default function TodoPage({ todos, members, today, ready, who, onWho, actions }) {
  const [title, setTitle] = useState('');
  const [shown, setShown] = useState(DONE_PAGE);
  const [showDone, setShowDone] = useState(true);
  const inputRef = useRef(null);
  const all = useMemo(() => splitTodos(todos), [todos]);
  const open = filterByOwner(all.open, members, who);
  const done = filterByOwner(all.done, members, who);

  const quickAdd = (e) => {
    e.preventDefault();
    const t = title.trim();
    if (t) { actions.add({ title: t, due: null, memberId: whoToMember(who), memo: '' }); setTitle(''); }
    inputRef.current?.focus();
  };

  const renderRow = (t) => {
    const m = findMember(members, t.memberId);
    const due = t.done ? null : dueLabel(t.due, today);
    return (
      <li key={t.id} className={`shop-row todo-row ${t.done ? 'in-cart' : ''}`}>
        <button type="button" className="check" role="checkbox" aria-checked={t.done}
          aria-label={`${t.title} ${t.done ? '다시 할 일로' : '완료'}`} onClick={() => actions.toggle(t.id)}>
          {t.done && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
        </button>
        <button type="button" className="body" onClick={() => actions.open(t.id)} aria-label={`${t.title} 수정`}>
          <span className="nm">{t.title}</span>
          <span className="sub">
            {members.length > 0 && <span className="who-badge"><span className="dot" style={{ background: memberColor(m) }} />{m ? m.name : SHARED_LABEL}</span>}
            {due && <span className={`todo-when ${due.state}`}>{due.text}</span>}
            {t.memo && <span className="todo-memo">{hasLink(t.memo) ? '🔗 ' : ''}{t.memo}</span>}
          </span>
        </button>
        <button type="button" className="iconbtn sm del" onClick={() => actions.remove(t.id)} aria-label={`${t.title} 삭제`}>✕</button>
      </li>
    );
  };

  return (
    <div className="shop todo">
      {ready === false && (
        <section className="card board-off" role="status">
          <p className="hint">할 일을 함께 쓰려면 <b>DB 업데이트(023)가 필요해요.</b> Supabase SQL Editor에서 <code>supabase/023_todos.sql</code>을
            실행해 주세요. 그 전에 적은 할 일은 이 기기에 보관됐다가 자동으로 올라가요.</p>
          <button type="button" className="btn ghost sm" onClick={actions.recheck}>다시 확인</button>
        </section>
      )}
      <WhoFilter members={members} who={who} onChange={onWho} />

      <form className="quick-add card" onSubmit={quickAdd} noValidate>
        <input ref={inputRef} value={title} maxLength={MAX_TODO} placeholder="할 일 (예: 관리비 내기)" aria-label="할 일 이름"
          onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn primary sm">추가</button>
        <button type="button" className="btn ghost sm" title="마감일·담당·메모까지 입력"
          onClick={() => { actions.openNew({ title: title.trim() }); setTitle(''); }}>자세히</button>
      </form>

      <section className="card">
        <h2>할 일 <span style={{ fontWeight: 500, fontSize: 12.5 }}>{open.length ? `${open.length}개` : ''}</span></h2>
        {open.length === 0
          ? <div className="empty-mini">{done.length ? '할 일을 모두 끝냈어요.' : '할 일을 위에서 추가해 보세요.'}</div>
          : <ul className="shop-list todo-open">{open.map(renderRow)}</ul>}
      </section>

      {done.length > 0 && (
        <section className="card">
          <h2>
            <button type="button" className="linkbtn todo-fold" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
              {showDone ? '▾' : '▸'} 완료 {done.length}개
            </button>
            <button type="button" className="linkbtn danger-text" onClick={() => actions.clearDone(done.map((t) => t.id))}>완료한 것 지우기</button>
          </h2>
          {showDone && (
            <>
              <ul className="shop-list todo-done">{done.slice(0, shown).map(renderRow)}</ul>
              {done.length > shown && (
                <button type="button" className="linkbtn" onClick={() => setShown((n) => n + DONE_PAGE)}>{done.length - shown}개 더 보기</button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
